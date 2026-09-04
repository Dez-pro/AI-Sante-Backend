import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model, Types } from 'mongoose';
import { UpdateUserDto } from './dto/update-user.dto';
import { User, UserDocument } from './schemas/user.schema';

@Injectable()
export class UsersService {
  constructor(
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
  ) {}

  // ─── Lookups ───────────────────────────────────────────────
  findById(id: string | Types.ObjectId) {
    return this.userModel.findById(id).exec();
  }

  findByIdWithSecrets(id: string | Types.ObjectId) {
    return this.userModel.findById(id).select('+passwordHash +twoFactorSecret').exec();
  }

  findByPhone(phoneE164: string) {
    return this.userModel.findOne({ phoneE164 }).exec();
  }

  findByPhoneWithSecrets(phoneE164: string) {
    return this.userModel.findOne({ phoneE164 }).select('+passwordHash +twoFactorSecret').exec();
  }

  findByEmail(email: string) {
    return this.userModel.findOne({ email }).exec();
  }

  findByEmailWithSecrets(email: string) {
    return this.userModel.findOne({ email }).select('+passwordHash +twoFactorSecret').exec();
  }

  findByIdentifierWithSecrets(identifier: string) {
    // Heuristique simple : un identifiant commençant par '+' est un téléphone
    if (identifier.startsWith('+')) {
      return this.findByPhoneWithSecrets(identifier);
    }
    return this.findByEmailWithSecrets(identifier);
  }

  // ─── Création (utilisée par AuthService.register) ──────────
  async createUser(
    data: Partial<User> & { phoneE164: string; passwordHash: string },
    session?: ClientSession,
  ): Promise<UserDocument> {
    // Vérifie unicité phoneE164
    const phoneClash = await this.userModel.exists({ phoneE164: data.phoneE164 }).session(session ?? null);
    if (phoneClash) {
      throw new ConflictException({
        code: 'phone_already_used',
        message: 'Ce numéro de téléphone est déjà utilisé.',
      });
    }
    // Vérifie unicité email si fourni
    if (data.email) {
      const emailClash = await this.userModel.exists({ email: data.email }).session(session ?? null);
      if (emailClash) {
        throw new ConflictException({
          code: 'email_already_used',
          message: 'Cette adresse email est déjà utilisée.',
        });
      }
    }
    const docs = await this.userModel.create([data], { session });
    return docs[0];
  }

  // ─── Mises à jour ──────────────────────────────────────────
  async updateProfile(userId: string | Types.ObjectId, dto: UpdateUserDto) {
    const update: Record<string, unknown> = { ...dto };

    // Si email modifié, vérifier l'unicité
    if (dto.email) {
      const existing = await this.userModel.findOne({
        email: dto.email,
        _id: { $ne: userId },
      });
      if (existing) {
        throw new ConflictException({
          code: 'email_already_used',
          message: 'Cette adresse email est déjà utilisée.',
        });
      }
      // L'email a changé : on remet la vérification à zéro
      update.emailVerifiedAt = null;
    }

    const updated = await this.userModel
      .findByIdAndUpdate(userId, update, { new: true })
      .exec();
    if (!updated) {
      throw new NotFoundException({
        code: 'user_not_found',
        message: 'Utilisateur introuvable.',
      });
    }
    return updated;
  }

  async updateLanguage(userId: string | Types.ObjectId, language: string) {
    const updated = await this.userModel
      .findByIdAndUpdate(userId, { preferredLanguage: language }, { new: true })
      .exec();
    if (!updated) {
      throw new NotFoundException({
        code: 'user_not_found',
        message: 'Utilisateur introuvable.',
      });
    }
    return updated;
  }

  async setPhoneVerified(userId: string | Types.ObjectId, session?: ClientSession) {
    await this.userModel.updateOne(
      { _id: userId },
      { phoneVerifiedAt: new Date() },
      { session },
    );
  }

  async setLastLogin(userId: string | Types.ObjectId) {
    await this.userModel.updateOne(
      { _id: userId },
      { lastLoginAt: new Date() },
    );
  }

  async setReferringDoctor(
    patientId: string | Types.ObjectId,
    doctorId: string | Types.ObjectId | null,
  ) {
    const updated = await this.userModel
      .findByIdAndUpdate(
        patientId,
        { referringDoctorId: doctorId ? new Types.ObjectId(String(doctorId)) : null },
        { new: true },
      )
      .exec();
    if (!updated) {
      throw new NotFoundException({
        code: 'user_not_found',
        message: 'Utilisateur introuvable.',
      });
    }
    return updated;
  }

  async getReferringDoctorId(
    patientId: string | Types.ObjectId,
  ): Promise<Types.ObjectId | null> {
    const u = await this.userModel
      .findById(patientId)
      .select('referringDoctorId')
      .lean()
      .exec();
    return u?.referringDoctorId ?? null;
  }
}
