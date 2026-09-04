import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import * as bcrypt from 'bcrypt';
import { createHash, randomBytes, randomInt } from 'node:crypto';
import { Connection, FilterQuery, Model, Types } from 'mongoose';
import { OrganizationType, UserRole, UserStatus } from '@common/enums/role.enum';
import { AuditService } from '@modules/audit/audit.service';
import {
  DoctorProfile,
  DoctorProfileDocument,
} from '@modules/doctors/schemas/doctor-profile.schema';
import { NotificationsService } from '@modules/notifications/notifications.service';
import {
  NotificationChannel,
  NotificationSeverity,
} from '@modules/notifications/schemas/notification.schema';
import { User, UserDocument } from '@modules/users/schemas/user.schema';
import {
  CreateInvitationDto,
  CreateOrganizationDto,
  SuspendOrganizationDto,
  UpdateOrganizationDto,
} from './dto/super-admin-organizations.dto';
import {
  OrganizationInvitation,
  OrganizationInvitationDocument,
  OrganizationInvitationStatus,
  OrganizationInvitationTargetRole,
} from './schemas/organization-invitation.schema';
import {
  Organization,
  OrganizationDocument,
} from './schemas/organization.schema';

const INVITATION_TTL_DAYS = 7;
const TEMP_PASSWORD_LENGTH = 16;

@Injectable()
export class SuperAdminOrganizationsService {
  private readonly logger = new Logger(SuperAdminOrganizationsService.name);

  constructor(
    @InjectModel(Organization.name)
    private readonly orgModel: Model<OrganizationDocument>,
    @InjectModel(User.name)
    private readonly userModel: Model<UserDocument>,
    @InjectModel(OrganizationInvitation.name)
    private readonly invitationModel: Model<OrganizationInvitationDocument>,
    @InjectModel(DoctorProfile.name)
    private readonly doctorProfileModel: Model<DoctorProfileDocument>,
    @InjectConnection() private readonly connection: Connection,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly config: ConfigService,
  ) {}

  // ─── Liste / Recherche ─────────────────────────────────
  async list(filters: {
    type?: OrganizationType;
    country?: string;
    q?: string;
    page?: number;
    limit?: number;
  }) {
    const filter: FilterQuery<OrganizationDocument> = {};
    if (filters.type) filter.type = filters.type;
    if (filters.country) filter.country = filters.country.toUpperCase();
    if (filters.q) {
      filter.$or = [
        { name: { $regex: filters.q, $options: 'i' } },
        { slug: { $regex: filters.q, $options: 'i' } },
        { city: { $regex: filters.q, $options: 'i' } },
      ];
    }
    const page = filters.page ?? 1;
    const limit = Math.min(filters.limit ?? 20, 100);
    const skip = (page - 1) * limit;
    const [items, total] = await Promise.all([
      this.orgModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).exec(),
      this.orgModel.countDocuments(filter),
    ]);
    return { items, total, page, limit };
  }

  async findById(id: string) {
    const org = await this.orgModel.findById(id).exec();
    if (!org) {
      throw new NotFoundException({
        code: 'organization_not_found',
        message: 'Organisation introuvable.',
      });
    }
    return org;
  }

  // ─── Création (super_admin uniquement) ─────────────────
  async create(
    dto: CreateOrganizationDto,
    superAdminId: string | Types.ObjectId,
  ): Promise<{
    organization: OrganizationDocument;
    adminUser: UserDocument;
    temporaryPassword: string;
  }> {
    // Vérifie qu'aucun user existe déjà avec ce phone/email
    const phoneClash = await this.userModel.exists({
      phoneE164: dto.adminPhoneE164,
    });
    if (phoneClash) {
      throw new ConflictException({
        code: 'admin_phone_already_used',
        message: 'Ce numéro est déjà utilisé par un autre compte.',
      });
    }
    if (dto.adminEmail) {
      const emailClash = await this.userModel.exists({ email: dto.adminEmail });
      if (emailClash) {
        throw new ConflictException({
          code: 'admin_email_already_used',
          message: 'Cet email est déjà utilisé par un autre compte.',
        });
      }
    }

    // Vérifie unicité du slug
    if (dto.slug) {
      const slugClash = await this.orgModel.exists({ slug: dto.slug });
      if (slugClash) {
        throw new ConflictException({
          code: 'slug_already_used',
          message: 'Ce slug est déjà utilisé.',
        });
      }
    }

    // Génère un password temporaire fort
    const temporaryPassword = this.generateTempPassword();
    const passwordHash = await bcrypt.hash(
      temporaryPassword,
      this.config.get<number>('security.bcryptCost') ?? 12,
    );

    // Transaction : crée org + admin user en atomique
    let organization!: OrganizationDocument;
    let adminUser!: UserDocument;

    const session = await this.connection.startSession();
    try {
      await session.withTransaction(async () => {
        const orgs = await this.orgModel.create(
          [
            {
              type: dto.type,
              name: dto.name,
              slug: dto.slug ?? null,
              country: dto.country,
              city: dto.city,
              plan: dto.plan,
              isActive: true,
              settings: { defaultLanguage: 'fr', timezone: 'UTC' },
              createdByAdminId: new Types.ObjectId(String(superAdminId)),
              adminIds: [],
            },
          ],
          { session },
        );
        organization = orgs[0];

        // Extrait l'indicatif et le numéro local
        const phoneE164 = dto.adminPhoneE164;
        const phoneCountryCode = phoneE164.slice(0, phoneE164.length - 8); // approximation simple
        const phoneLocal = phoneE164.slice(phoneCountryCode.length);

        const users = await this.userModel.create(
          [
            {
              organizationId: organization._id,
              firstName: dto.adminFirstName,
              lastName: dto.adminLastName,
              country: dto.country,
              city: dto.city,
              phoneCountryCode,
              phone: phoneLocal,
              phoneE164,
              email: dto.adminEmail ?? null,
              passwordHash,
              role: UserRole.ADMIN,
              status: UserStatus.ACTIVE,
              preferredLanguage: 'fr',
              phoneVerifiedAt: new Date(), // admin créé par super_admin → considéré vérifié
              emailVerifiedAt: dto.adminEmail ? new Date() : null,
              mustChangePassword: true,
            },
          ],
          { session },
        );
        adminUser = users[0];

        // Met à jour ownerId + adminIds de l'org
        organization.ownerId = adminUser._id;
        organization.adminIds = [adminUser._id];
        await organization.save({ session });
      });
    } finally {
      await session.endSession();
    }

    await this.audit.log({
      action: 'super_admin.organization.create',
      actorId: superAdminId,
      targetType: 'organization',
      targetId: organization._id as Types.ObjectId,
      payload: {
        type: dto.type,
        plan: dto.plan,
        country: dto.country,
        adminUserId: adminUser._id,
      },
    });

    // Notification au nouvel admin (in-app à sa première connexion + email/SMS stubs)
    await this.notifications.send({
      userId: adminUser._id,
      type: 'admin.organization.created',
      severity: NotificationSeverity.INFO,
      channels: [
        NotificationChannel.IN_APP,
        NotificationChannel.EMAIL,
        NotificationChannel.SMS,
      ],
      title: { fr: 'Votre espace administrateur est prêt' },
      body: {
        fr: `Bienvenue sur AI-Sante. Vous êtes administrateur de "${organization.name}". Connectez-vous avec votre numéro de téléphone et le mot de passe temporaire reçu.`,
      },
      data: {
        organizationId: String(organization._id),
        adminUserId: String(adminUser._id),
      },
    });

    this.logger.log(
      `Organization created: ${organization.name} (${organization.type}) by super_admin=${superAdminId}, admin=${adminUser._id}`,
    );

    return { organization, adminUser, temporaryPassword };
  }

  // ─── Update (super_admin) ──────────────────────────────
  async update(
    id: string,
    dto: UpdateOrganizationDto,
    superAdminId: string | Types.ObjectId,
  ) {
    const org = await this.findById(id);
    if (dto.name !== undefined) org.name = dto.name;
    if (dto.city !== undefined) org.city = dto.city;
    if (dto.plan !== undefined) org.plan = dto.plan;
    if (dto.isActive !== undefined) org.isActive = dto.isActive;
    await org.save();

    await this.audit.log({
      action: 'super_admin.organization.update',
      actorId: superAdminId,
      targetType: 'organization',
      targetId: org._id as Types.ObjectId,
      payload: { fields: Object.keys(dto) },
    });
    return org;
  }

  async suspend(
    id: string,
    dto: SuspendOrganizationDto,
    superAdminId: string | Types.ObjectId,
  ) {
    const org = await this.findById(id);
    org.isActive = false;
    await org.save();

    await this.audit.log({
      action: 'super_admin.organization.suspend',
      actorId: superAdminId,
      targetType: 'organization',
      targetId: org._id as Types.ObjectId,
      payload: { reason: dto.reason ?? null },
    });

    // Notifie l'owner
    if (org.ownerId) {
      await this.notifications.send({
        userId: org.ownerId,
        type: 'admin.organization.suspended',
        severity: NotificationSeverity.WARNING,
        channels: [NotificationChannel.IN_APP, NotificationChannel.EMAIL],
        title: { fr: 'Votre organisation a été suspendue' },
        body: {
          fr:
            dto.reason ??
            'Votre organisation a été suspendue par la plateforme. Contactez le support.',
        },
        data: { organizationId: String(org._id) },
      });
    }
    return org;
  }

  async listMembers(orgId: string, page = 1, limit = 20) {
    const skip = (page - 1) * limit;
    const filter: FilterQuery<UserDocument> = {
      organizationId: new Types.ObjectId(orgId),
      deletedAt: null,
    };
    const [items, total] = await Promise.all([
      this.userModel.find(filter).sort({ role: 1, createdAt: -1 }).skip(skip).limit(limit).exec(),
      this.userModel.countDocuments(filter),
    ]);
    return { items, total, page, limit };
  }

  // ─── Invitations (admin org ou super_admin) ────────────
  /**
   * Crée une invitation et retourne le token EN CLAIR (à transmettre au destinataire).
   * Le hash seul est stocké en DB.
   */
  async createInvitation(
    organizationId: string | Types.ObjectId,
    invitedBy: string | Types.ObjectId,
    dto: CreateInvitationDto,
  ): Promise<{ invitation: OrganizationInvitationDocument; token: string }> {
    if (!dto.targetEmail && !dto.targetPhoneE164) {
      throw new BadRequestException({
        code: 'missing_target',
        message: 'Fournissez au moins un email ou un téléphone.',
      });
    }

    const token = randomBytes(32).toString('base64url');
    const tokenHash = this.hashToken(token);
    const expiresAt = new Date(Date.now() + INVITATION_TTL_DAYS * 24 * 60 * 60 * 1000);

    const invitation = await this.invitationModel.create({
      organizationId: new Types.ObjectId(String(organizationId)),
      invitedBy: new Types.ObjectId(String(invitedBy)),
      targetEmail: dto.targetEmail ?? null,
      targetPhoneE164: dto.targetPhoneE164 ?? null,
      targetRole: OrganizationInvitationTargetRole.MEDECIN,
      tokenHash,
      status: OrganizationInvitationStatus.PENDING,
      expiresAt,
      message: dto.message ?? null,
    });

    await this.audit.log({
      action: 'organization.invitation.create',
      actorId: invitedBy,
      organizationId,
      targetType: 'organizationInvitation',
      targetId: invitation._id as Types.ObjectId,
      payload: {
        targetEmail: dto.targetEmail,
        targetPhoneE164: dto.targetPhoneE164,
      },
    });

    // Log stub d'envoi (le vrai SMS/email viendra avec l'intégration Twilio/SendGrid V2)
    this.logger.warn(
      `[INVITATION STUB] À envoyer à ${dto.targetEmail ?? dto.targetPhoneE164} : token=${token.slice(0, 8)}... expiresAt=${expiresAt.toISOString()}`,
    );

    return { invitation, token };
  }

  async listInvitations(organizationId: string | Types.ObjectId) {
    return this.invitationModel
      .find({ organizationId })
      .sort({ createdAt: -1 })
      .exec();
  }

  async cancelInvitation(
    organizationId: string | Types.ObjectId,
    invitationId: string,
    actorId: string | Types.ObjectId,
  ) {
    const invitation = await this.invitationModel.findOne({
      _id: invitationId,
      organizationId,
    });
    if (!invitation) {
      throw new NotFoundException({
        code: 'invitation_not_found',
        message: 'Invitation introuvable.',
      });
    }
    if (invitation.status !== OrganizationInvitationStatus.PENDING) {
      throw new ConflictException({
        code: 'invitation_not_pending',
        message: 'Cette invitation ne peut plus être annulée.',
      });
    }
    invitation.status = OrganizationInvitationStatus.CANCELLED;
    await invitation.save();

    await this.audit.log({
      action: 'organization.invitation.cancel',
      actorId,
      organizationId,
      targetType: 'organizationInvitation',
      targetId: invitation._id as Types.ObjectId,
    });
  }

  /**
   * Accepter une invitation depuis un compte existant (médecin déjà inscrit).
   * Migre l'utilisateur vers la nouvelle organisation.
   */
  async acceptInvitation(
    token: string,
    userId: string | Types.ObjectId,
  ): Promise<{ organization: OrganizationDocument }> {
    const tokenHash = this.hashToken(token);
    const invitation = await this.invitationModel.findOne({ tokenHash });
    if (!invitation) {
      throw new NotFoundException({
        code: 'invitation_not_found',
        message: 'Lien d\'invitation invalide.',
      });
    }
    if (invitation.status !== OrganizationInvitationStatus.PENDING) {
      throw new ConflictException({
        code: 'invitation_not_pending',
        message: 'Cette invitation a déjà été utilisée ou annulée.',
      });
    }
    if (invitation.expiresAt < new Date()) {
      invitation.status = OrganizationInvitationStatus.EXPIRED;
      await invitation.save();
      throw new ConflictException({
        code: 'invitation_expired',
        message: 'Cette invitation a expiré. Demandez-en une nouvelle.',
      });
    }

    const user = await this.userModel.findById(userId);
    if (!user) {
      throw new NotFoundException({
        code: 'user_not_found',
        message: 'Utilisateur introuvable.',
      });
    }
    if (user.role !== UserRole.MEDECIN) {
      throw new ConflictException({
        code: 'role_mismatch',
        message: 'Seuls les médecins peuvent rejoindre une organisation.',
      });
    }

    const previousOrgId = user.organizationId;
    let migratedDoctorProfile = false;
    let disabledPreviousPersonalOrg = false;

    const session = await this.connection.startSession();
    try {
      await session.withTransaction(async () => {
        user.organizationId = invitation.organizationId;
        await user.save({ session });

        const profileUpdate = await this.doctorProfileModel.updateOne(
          { userId: user._id },
          { organizationId: invitation.organizationId },
          { session },
        );
        migratedDoctorProfile =
          (profileUpdate.matchedCount ?? profileUpdate.modifiedCount ?? 0) > 0;

        invitation.status = OrganizationInvitationStatus.ACCEPTED;
        invitation.acceptedAt = new Date();
        invitation.acceptedByUserId = user._id;
        await invitation.save({ session });

        // Si l'ancienne org etait `personal`, on la marque inactive (orpheline)
        const previousOrg = await this.orgModel
          .findById(previousOrgId)
          .session(session);
        if (previousOrg?.type === OrganizationType.PERSONAL) {
          previousOrg.isActive = false;
          await previousOrg.save({ session });
          disabledPreviousPersonalOrg = true;
        }
      });
    } finally {
      await session.endSession();
    }

    const org = await this.orgModel.findById(invitation.organizationId);
    if (!org) {
      throw new NotFoundException({
        code: 'organization_not_found',
        message: 'Organisation introuvable.',
      });
    }

    await this.audit.log({
      action: 'organization.invitation.accept',
      actorId: userId,
      organizationId: invitation.organizationId,
      targetType: 'organizationInvitation',
      targetId: invitation._id as Types.ObjectId,
      payload: {
        previousOrgId,
        migratedDoctorProfile,
        disabledPreviousPersonalOrg,
      },
    });

    // Notifie l'admin de l'org
    if (org.ownerId) {
      await this.notifications.send({
        userId: org.ownerId,
        type: 'admin.invitation.accepted',
        severity: NotificationSeverity.INFO,
        channels: [NotificationChannel.IN_APP],
        title: { fr: 'Invitation acceptée' },
        body: {
          fr: `${user.firstName} ${user.lastName} a rejoint votre organisation.`,
        },
        data: {
          newMemberUserId: String(user._id),
          organizationId: String(org._id),
        },
      });
    }

    return { organization: org };
  }

  // ─── Helpers ───────────────────────────────────────────
  private hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  private generateTempPassword(): string {
    // Génère un password fort respectant la règle : 1 maj, 1 min, 1 chiffre, 1 spécial
    const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    const lower = 'abcdefghjkmnpqrstuvwxyz';
    const digit = '23456789';
    const special = '!@#$%^&*-_+=';
    const all = upper + lower + digit + special;
    const pick = (s: string) => s[randomInt(0, s.length)];
    const chars = [
      pick(upper),
      pick(lower),
      pick(digit),
      pick(special),
      ...Array.from({ length: TEMP_PASSWORD_LENGTH - 4 }, () => pick(all)),
    ];

    for (let i = chars.length - 1; i > 0; i--) {
      const j = randomInt(0, i + 1);
      [chars[i], chars[j]] = [chars[j], chars[i]];
    }
    return chars.join('');
  }
}
