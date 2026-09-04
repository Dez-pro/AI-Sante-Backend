import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { InjectModel } from '@nestjs/mongoose';
import { createHash, randomBytes } from 'node:crypto';
import { Model, Types } from 'mongoose';
import { UserRole } from '@common/enums/role.enum';
import { JwtPayload } from '@common/strategies/jwt.strategy';
import {
  RefreshToken,
  RefreshTokenDocument,
} from '../schemas/refresh-token.schema';

const REFRESH_TOKEN_BYTES = 48;

export interface TokenIssueInput {
  userId: Types.ObjectId | string;
  role: UserRole | string;
  organizationId: Types.ObjectId | string;
  phoneE164: string;
  email?: string | null;
  doctorStatus?: string;
  device?: { userAgent?: string; ipAddress?: string; deviceId?: string };
}

export interface IssuedTokens {
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresAt: Date;
  refreshTokenExpiresAt: Date;
}

@Injectable()
export class TokensService {
  private readonly logger = new Logger(TokensService.name);

  constructor(
    private readonly config: ConfigService,
    private readonly jwt: JwtService,
    @InjectModel(RefreshToken.name)
    private readonly refreshModel: Model<RefreshTokenDocument>,
  ) {}

  // ─── Issue ─────────────────────────────────────────────────
  async issueTokens(input: TokenIssueInput): Promise<IssuedTokens> {
    const isSuperAdmin = input.role === UserRole.SUPER_ADMIN;
    const accessSecret = this.config.getOrThrow<string>('jwt.accessSecret');
    const accessExp = isSuperAdmin
      ? this.config.getOrThrow<string>('jwt.superAdminAccessExpiresIn')
      : this.config.getOrThrow<string>('jwt.accessExpiresIn');
    const refreshExp = isSuperAdmin
      ? this.config.getOrThrow<string>('jwt.superAdminRefreshExpiresIn')
      : this.config.getOrThrow<string>('jwt.refreshExpiresIn');

    const payload: JwtPayload = {
      sub: String(input.userId),
      role: input.role,
      organizationId: String(input.organizationId),
      phoneE164: input.phoneE164,
      email: input.email ?? undefined,
      doctorStatus: input.doctorStatus,
    };

    const accessToken = await this.jwt.signAsync(payload, {
      secret: accessSecret,
      expiresIn: accessExp,
    });

    const refreshTokenRaw = randomBytes(REFRESH_TOKEN_BYTES).toString('base64url');
    const refreshTokenHash = this.hash(refreshTokenRaw);

    const refreshExpiresAt = this.computeExpiry(refreshExp);
    await this.refreshModel.create({
      userId: input.userId,
      tokenHash: refreshTokenHash,
      deviceInfo: input.device ?? {},
      expiresAt: refreshExpiresAt,
    });

    return {
      accessToken,
      refreshToken: refreshTokenRaw,
      accessTokenExpiresAt: this.computeExpiry(accessExp),
      refreshTokenExpiresAt: refreshExpiresAt,
    };
  }

  // ─── Refresh rotation ──────────────────────────────────────
  async rotate(refreshTokenRaw: string, input: Omit<TokenIssueInput, 'device'> & { device?: TokenIssueInput['device'] }) {
    const tokenHash = this.hash(refreshTokenRaw);
    const stored = await this.refreshModel.findOne({ tokenHash }).exec();

    if (!stored) {
      throw new UnauthorizedException({
        code: 'invalid_refresh_token',
        message: 'Refresh token invalide.',
      });
    }

    // Détection de réutilisation : un token déjà révoqué qui revient → tout révoquer pour ce user
    if (stored.revokedAt) {
      this.logger.warn(
        `Possible refresh token theft for userId=${stored.userId}. Revoking all tokens.`,
      );
      await this.refreshModel.updateMany(
        { userId: stored.userId, revokedAt: null },
        { revokedAt: new Date() },
      );
      throw new UnauthorizedException({
        code: 'refresh_token_reused',
        message: 'Activité suspecte détectée. Veuillez vous reconnecter.',
      });
    }

    if (stored.expiresAt < new Date()) {
      throw new UnauthorizedException({
        code: 'refresh_token_expired',
        message: 'Refresh token expiré.',
      });
    }

    // Émet de nouveaux tokens
    const newTokens = await this.issueTokens(input);

    // Marque l'ancien comme révoqué et le lie au nouveau
    const newHash = this.hash(newTokens.refreshToken);
    const newDoc = await this.refreshModel.findOne({ tokenHash: newHash }).exec();
    await this.refreshModel.updateOne(
      { _id: stored._id },
      { revokedAt: new Date(), replacedBy: newDoc?._id ?? null },
    );

    return newTokens;
  }

  async findStoredByRaw(refreshTokenRaw: string) {
    const tokenHash = this.hash(refreshTokenRaw);
    return this.refreshModel.findOne({ tokenHash }).exec();
  }

  async revokeByRawToken(refreshTokenRaw: string): Promise<void> {
    const tokenHash = this.hash(refreshTokenRaw);
    await this.refreshModel.updateOne(
      { tokenHash, revokedAt: null },
      { revokedAt: new Date() },
    );
  }

  async revokeAllForUser(userId: Types.ObjectId | string): Promise<void> {
    await this.refreshModel.updateMany(
      { userId, revokedAt: null },
      { revokedAt: new Date() },
    );
  }

  // ─── Helpers ──────────────────────────────────────────────
  private hash(value: string): string {
    return createHash('sha256').update(value).digest('hex');
  }

  /** Convertit '15m', '24h', '30d' en Date. */
  private computeExpiry(spec: string): Date {
    const match = /^(\d+)([smhd])$/.exec(spec.trim());
    if (!match) {
      // fallback : 1h
      return new Date(Date.now() + 60 * 60 * 1000);
    }
    const n = parseInt(match[1], 10);
    const unit = match[2];
    const multipliers: Record<string, number> = {
      s: 1000,
      m: 60 * 1000,
      h: 60 * 60 * 1000,
      d: 24 * 60 * 60 * 1000,
    };
    return new Date(Date.now() + n * multipliers[unit]);
  }
}
