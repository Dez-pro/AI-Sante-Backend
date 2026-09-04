import {
  BadRequestException,
  GoneException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import * as bcrypt from 'bcrypt';
import { randomInt } from 'node:crypto';
import { Model, Types } from 'mongoose';
import {
  VerificationChannel,
  VerificationPurpose,
  VerificationToken,
  VerificationTokenDocument,
} from '../schemas/verification-token.schema';

const OTP_TTL_MINUTES = 10;
const MAX_ATTEMPTS = 5;

@Injectable()
export class OtpService {
  private readonly logger = new Logger(OtpService.name);

  constructor(
    private readonly config: ConfigService,
    @InjectModel(VerificationToken.name)
    private readonly tokenModel: Model<VerificationTokenDocument>,
  ) {}

  /**
   * Génère un OTP 6 chiffres, le hash, l'enregistre en DB, et l'envoie au canal.
   * En mode dev (OTP_DEV_MODE=true), le code est loggé en console et renvoyé pour
   * faciliter les tests sans SMS réel.
   */
  async generateAndSend(
    target: string,
    purpose: VerificationPurpose,
    channel: VerificationChannel = VerificationChannel.SMS,
    userId?: string | Types.ObjectId | null,
  ): Promise<{ devOtp?: string; expiresAt: Date }> {
    // Génération cryptographiquement sûre d'un code 6 chiffres
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const codeHash = await bcrypt.hash(code, 10);
    const expiresAt = new Date(Date.now() + OTP_TTL_MINUTES * 60 * 1000);

    // On invalide les anciens tokens non consommés pour le même target+purpose
    await this.tokenModel.updateMany(
      { target, purpose, consumedAt: null },
      { consumedAt: new Date() },
    );

    await this.tokenModel.create({
      userId: userId ?? null,
      channel,
      purpose,
      target,
      codeHash,
      attempts: 0,
      expiresAt,
    });

    const devMode = this.config.get<boolean>('otp.devMode') === true;
    if (devMode) {
      this.logger.warn(
        `🔓 [OTP DEV MODE] code=${code} target=${target} purpose=${purpose} (TTL ${OTP_TTL_MINUTES}min)`,
      );
      return { devOtp: code, expiresAt };
    }

    // TODO: intégrer Twilio Verify (channel sms) ou nodemailer (channel email)
    this.logger.log(`OTP envoyé via ${channel} à ${target}`);
    return { expiresAt };
  }

  /**
   * Vérifie un code OTP. Consomme le token si succès.
   * Throw 400 si invalide, 410 si expiré ou trop d'essais.
   */
  async verify(
    target: string,
    purpose: VerificationPurpose,
    code: string,
  ): Promise<{ userId?: Types.ObjectId | null }> {
    const token = await this.tokenModel
      .findOne({
        target,
        purpose,
        consumedAt: null,
      })
      .sort({ createdAt: -1 })
      .exec();

    if (!token) {
      throw new BadRequestException({
        code: 'otp_invalid',
        message: 'Code de vérification introuvable. Demandez un nouveau code.',
      });
    }

    if (token.expiresAt < new Date()) {
      throw new GoneException({
        code: 'otp_expired',
        message: 'Code de vérification expiré.',
      });
    }

    if (token.attempts >= MAX_ATTEMPTS) {
      throw new GoneException({
        code: 'otp_max_attempts',
        message: 'Trop de tentatives. Demandez un nouveau code.',
      });
    }

    const valid = await bcrypt.compare(code, token.codeHash);
    if (!valid) {
      await this.tokenModel.updateOne(
        { _id: token._id },
        { $inc: { attempts: 1 } },
      );
      throw new BadRequestException({
        code: 'otp_invalid',
        message: 'Code incorrect.',
      });
    }

    await this.tokenModel.updateOne(
      { _id: token._id },
      { consumedAt: new Date() },
    );

    return { userId: token.userId };
  }
}
