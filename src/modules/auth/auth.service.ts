import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectConnection } from '@nestjs/mongoose';
import * as bcrypt from 'bcrypt';
import { Connection, Types } from 'mongoose';
import { DoctorStatus, UserRole, UserStatus } from '@common/enums/role.enum';
import { AuditService } from '@modules/audit/audit.service';
import { DoctorsService } from '@modules/doctors/doctors.service';
import { OrganizationsService } from '@modules/organizations/organizations.service';
import { UsersService } from '@modules/users/users.service';
import { RegisterDto } from './dto/register.dto';
import {
  VerificationChannel,
  VerificationPurpose,
} from './schemas/verification-token.schema';
import { OtpService } from './services/otp.service';
import { PhoneService } from './services/phone.service';
import { TokensService } from './services/tokens.service';

export type RedirectTarget =
  | 'verify_phone'
  | 'patient_dashboard'
  | 'doctor_onboarding'
  | 'doctor_pending'
  | 'doctor_dashboard'
  | 'admin_dashboard'
  | 'super_admin_dashboard';

interface DeviceInfo {
  userAgent?: string;
  ipAddress?: string;
  deviceId?: string;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly config: ConfigService,
    @InjectConnection() private readonly connection: Connection,
    private readonly users: UsersService,
    private readonly orgs: OrganizationsService,
    private readonly doctors: DoctorsService,
    private readonly tokens: TokensService,
    private readonly otp: OtpService,
    private readonly phone: PhoneService,
    private readonly audit: AuditService,
  ) {}

  // ─── Register ──────────────────────────────────────────────
  async register(dto: RegisterDto) {
    // Normalisation E.164
    const phoneE164 = this.phone.normalizeE164(
      dto.phoneCountryCode,
      dto.phone,
      dto.country,
    );

    // Pré-vérif unicité (rapide, hors transaction)
    const existing = await this.users.findByPhone(phoneE164);
    if (existing) {
      throw new BadRequestException({
        code: 'phone_already_used',
        message: 'Ce numéro de téléphone est déjà utilisé.',
      });
    }
    if (dto.email) {
      const existingEmail = await this.users.findByEmail(dto.email);
      if (existingEmail) {
        throw new BadRequestException({
          code: 'email_already_used',
          message: 'Cette adresse email est déjà utilisée.',
        });
      }
    }

    // Hash password
    const cost = this.config.get<number>('security.bcryptCost') ?? 12;
    const passwordHash = await bcrypt.hash(dto.password, cost);

    // Transaction : org + user
    let userId: Types.ObjectId;
    let organizationId: Types.ObjectId;

    const session = await this.connection.startSession();
    try {
      await session.withTransaction(async () => {
        const org = await this.orgs.createPersonal(
          {
            firstName: dto.firstName,
            lastName: dto.lastName,
            country: dto.country,
            city: dto.city,
            preferredLanguage: dto.preferredLanguage,
          },
          session,
        );
        organizationId = org._id as Types.ObjectId;

        const user = await this.users.createUser(
          {
            organizationId,
            firstName: dto.firstName,
            lastName: dto.lastName,
            country: dto.country,
            city: dto.city,
            phoneCountryCode: dto.phoneCountryCode,
            phone: dto.phone,
            phoneE164,
            email: dto.email ?? null,
            passwordHash,
            role: dto.role,
            preferredLanguage: dto.preferredLanguage ?? 'fr',
            status: UserStatus.ACTIVE,
          },
          session,
        );
        userId = user._id as Types.ObjectId;

        // Si médecin, crée le DoctorProfile initial (status=incomplete_profile)
        if (dto.role === UserRole.MEDECIN) {
          await this.doctors.ensureProfile(userId, organizationId);
        }
      });
    } finally {
      await session.endSession();
    }

    // OTP de vérification du téléphone (hors transaction)
    const otpResult = await this.otp.generateAndSend(
      phoneE164,
      VerificationPurpose.PHONE_VERIFICATION,
      VerificationChannel.SMS,
      userId!,
    );

    await this.audit.log({
      action: 'auth.register',
      actorId: userId!,
      actorRole: dto.role,
      organizationId: organizationId!,
      targetType: 'user',
      targetId: userId!,
      payload: { role: dto.role, country: dto.country },
    });

    return {
      userId: String(userId!),
      phoneE164,
      verificationRequired: true,
      nextStep: 'verify_phone' as RedirectTarget,
      // En dev, on renvoie l'OTP pour faciliter le test sans SMS
      devOtp: otpResult.devOtp,
      otpExpiresAt: otpResult.expiresAt,
    };
  }

  // ─── Verify phone ──────────────────────────────────────────
  async verifyPhone(phoneE164: string, code: string, device: DeviceInfo) {
    await this.otp.verify(phoneE164, VerificationPurpose.PHONE_VERIFICATION, code);

    const user = await this.users.findByPhoneWithSecrets(phoneE164);
    if (!user) {
      throw new BadRequestException({
        code: 'user_not_found',
        message: 'Aucun compte associé à ce numéro.',
      });
    }

    // Marque le téléphone vérifié
    await this.users.setPhoneVerified(user._id);

    const tokens = await this.tokens.issueTokens({
      userId: user._id,
      role: user.role,
      organizationId: user.organizationId,
      phoneE164: user.phoneE164,
      email: user.email ?? undefined,
      device,
    });

    await this.audit.log({
      action: 'auth.phone_verified',
      actorId: user._id,
      actorRole: user.role,
      organizationId: user.organizationId,
      targetType: 'user',
      targetId: user._id,
    });

    const doctorStatus =
      user.role === UserRole.MEDECIN
        ? await this.doctors.getStatus(user._id)
        : null;

    return {
      ...tokens,
      user: this.toPublicUser(user),
      doctorStatus,
      redirect: this.computeRedirect(user.role, doctorStatus),
    };
  }

  // ─── Login ────────────────────────────────────────────────
  async login(identifier: string, password: string, device: DeviceInfo) {
    const user = await this.users.findByIdentifierWithSecrets(identifier);
    if (!user) {
      throw new UnauthorizedException({
        code: 'invalid_credentials',
        message: 'Identifiants incorrects.',
      });
    }

    if (user.status === UserStatus.SUSPENDED) {
      throw new ForbiddenException({
        code: 'account_suspended',
        message: 'Votre compte est suspendu. Contactez le support.',
      });
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      throw new UnauthorizedException({
        code: 'invalid_credentials',
        message: 'Identifiants incorrects.',
      });
    }

    // Téléphone non vérifié : on renvoie un challenge plutôt que des tokens
    if (!user.phoneVerifiedAt) {
      // Renvoie un nouvel OTP automatiquement
      const otp = await this.otp.generateAndSend(
        user.phoneE164,
        VerificationPurpose.PHONE_VERIFICATION,
        VerificationChannel.SMS,
        user._id,
      );
      throw new ForbiddenException({
        code: 'phone_not_verified',
        message:
          'Votre numéro doit être vérifié. Un nouveau code vient de vous être envoyé.',
        details: [{ code: 'phone_not_verified', message: `OTP envoyé à ${user.phoneE164}` }],
        devOtp: otp.devOtp,
      });
    }

    const doctorStatus =
      user.role === UserRole.MEDECIN
        ? await this.doctors.getStatus(user._id)
        : null;

    const tokens = await this.tokens.issueTokens({
      userId: user._id,
      role: user.role,
      organizationId: user.organizationId,
      phoneE164: user.phoneE164,
      email: user.email ?? undefined,
      doctorStatus: doctorStatus ?? undefined,
      device,
    });

    await this.users.setLastLogin(user._id);

    await this.audit.log({
      action: 'auth.login',
      actorId: user._id,
      actorRole: user.role,
      organizationId: user.organizationId,
      targetType: 'user',
      targetId: user._id,
    });

    return {
      ...tokens,
      user: this.toPublicUser(user),
      doctorStatus,
      redirect: this.computeRedirect(user.role, doctorStatus),
    };
  }

  // ─── Refresh ──────────────────────────────────────────────
  async refresh(refreshToken: string, device: DeviceInfo) {
    const stored = await this.tokens.findStoredByRaw(refreshToken);
    if (!stored) {
      throw new UnauthorizedException({
        code: 'invalid_refresh_token',
        message: 'Refresh token invalide.',
      });
    }

    const user = await this.users.findByIdWithSecrets(stored.userId);
    if (!user) {
      throw new UnauthorizedException({
        code: 'invalid_refresh_token',
        message: 'Refresh token invalide.',
      });
    }

    const doctorStatus =
      user.role === UserRole.MEDECIN
        ? await this.doctors.getStatus(user._id)
        : null;

    const newTokens = await this.tokens.rotate(refreshToken, {
      userId: user._id,
      role: user.role,
      organizationId: user.organizationId,
      phoneE164: user.phoneE164,
      email: user.email ?? undefined,
      doctorStatus: doctorStatus ?? undefined,
      device,
    });

    return {
      ...newTokens,
      user: this.toPublicUser(user),
      doctorStatus,
      redirect: this.computeRedirect(user.role, doctorStatus),
    };
  }

  // ─── Logout ───────────────────────────────────────────────
  async logout(refreshToken: string) {
    await this.tokens.revokeByRawToken(refreshToken);
  }

  // ─── Me ───────────────────────────────────────────────────
  async me(userId: string | Types.ObjectId) {
    const user = await this.users.findById(userId);
    if (!user) {
      throw new UnauthorizedException({
        code: 'user_not_found',
        message: 'Utilisateur introuvable.',
      });
    }
    const doctorStatus =
      user.role === UserRole.MEDECIN
        ? await this.doctors.getStatus(user._id)
        : null;

    return {
      ...this.toPublicUser(user),
      doctorStatus,
      redirect: this.computeRedirect(user.role, doctorStatus),
    };
  }

  // ─── Helpers ──────────────────────────────────────────────
  private computeRedirect(
    role: UserRole | string,
    doctorStatus: DoctorStatus | string | null,
  ): RedirectTarget {
    switch (role) {
      case UserRole.PATIENT:
        return 'patient_dashboard';
      case UserRole.MEDECIN:
        if (
          doctorStatus === DoctorStatus.INCOMPLETE_PROFILE ||
          doctorStatus === DoctorStatus.REJECTED ||
          doctorStatus === null
        ) {
          return 'doctor_onboarding';
        }
        if (doctorStatus === DoctorStatus.PENDING) return 'doctor_pending';
        return 'doctor_dashboard';
      case UserRole.ADMIN:
        return 'admin_dashboard';
      case UserRole.SUPER_ADMIN:
        return 'super_admin_dashboard';
      default:
        return 'patient_dashboard';
    }
  }

  private toPublicUser(user: any) {
    return {
      id: user._id,
      organizationId: user.organizationId,
      firstName: user.firstName,
      lastName: user.lastName,
      country: user.country,
      city: user.city,
      phoneE164: user.phoneE164,
      email: user.email,
      role: user.role,
      status: user.status,
      preferredLanguage: user.preferredLanguage,
      avatarUrl: user.avatarUrl,
      phoneVerifiedAt: user.phoneVerifiedAt,
      emailVerifiedAt: user.emailVerifiedAt,
      twoFactorEnabled: user.twoFactorEnabled,
      createdAt: user.createdAt,
    };
  }
}
