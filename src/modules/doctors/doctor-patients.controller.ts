import {
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  AuthenticatedUser,
  CurrentUser,
} from '@common/decorators/current-user.decorator';
import { Roles } from '@common/decorators/roles.decorator';
import { RequireDoctorStatus } from '@common/guards/doctor-status.guard';
import { DoctorStatus, UserRole } from '@common/enums/role.enum';
import { ConsentsService } from '@modules/consents/consents.service';
import {
  PatientDisease,
  PatientDiseaseDocument,
} from '@modules/patient-diseases/schemas/patient-disease.schema';
import {
  Treatment,
  TreatmentDocument,
} from '@modules/treatments/schemas/treatment.schema';
import {
  RehabSession,
  RehabSessionDocument,
  RehabSessionStatus,
} from '@modules/rehab/schemas/rehab-session.schema';
import { User, UserDocument } from '@modules/users/schemas/user.schema';

/**
 * Vue agrégée d'un patient pour le médecin référent.
 * Tous les champs sont filtrés par le consent scope.
 */
@ApiTags('Doctors')
@ApiBearerAuth('bearerAuth')
@Roles(UserRole.MEDECIN)
@RequireDoctorStatus(DoctorStatus.VERIFIED)
@Controller('doctor/patients')
export class DoctorPatientsController {
  constructor(
    @InjectModel(User.name)
    private readonly userModel: Model<UserDocument>,
    @InjectModel(PatientDisease.name)
    private readonly patientDiseaseModel: Model<PatientDiseaseDocument>,
    @InjectModel(Treatment.name)
    private readonly treatmentModel: Model<TreatmentDocument>,
    @InjectModel(RehabSession.name)
    private readonly sessionModel: Model<RehabSessionDocument>,
    private readonly consents: ConsentsService,
  ) {}

  @Get(':patientId/summary')
  @ApiOperation({
    summary:
      'Fiche patient agrégée (maladies, traitements, sessions récentes), filtrée par scope de consentement.',
  })
  async summary(
    @CurrentUser() user: AuthenticatedUser,
    @Param('patientId') patientId: string,
  ) {
    // 1. Vérifie qu'un consent GRANTED existe entre les deux
    const scope = await this.consents.getScope(user.userId, patientId);
    const anyTrue = Object.values(scope).some((v) => v === true);
    if (!anyTrue) {
      throw new ForbiddenException({
        code: 'no_active_consent',
        message:
          'Aucun consentement actif. Le patient n\'a pas autorisé le partage de ses données avec vous.',
      });
    }

    // 2. Patient public info (toujours disponible avec un consent quelconque)
    const patient = await this.userModel
      .findOne({ _id: patientId, role: UserRole.PATIENT })
      .select('firstName lastName phoneE164 email country city preferredLanguage avatarUrl')
      .lean();
    if (!patient) {
      throw new NotFoundException({
        code: 'patient_not_found',
        message: 'Patient introuvable.',
      });
    }

    // 3. Diseases (si scope autorisé)
    const diseases = scope.diseases
      ? await this.patientDiseaseModel
          .find({ patientId, status: 'active' }, null, { bypassTenant: true })
          .populate('diseaseId', 'code patientLabel category')
          .lean()
      : [];

    // 4. Treatments (si scope autorisé)
    const treatments = scope.treatments
      ? await this.treatmentModel
          .find({ patientId, isActive: true }, null, { bypassTenant: true })
          .populate('medicationId', 'inn name brandName safetyFlags')
          .lean()
      : [];

    // 5. Sessions récentes (si scope autorisé)
    const recentSessions = scope.rehabSessions
      ? await this.sessionModel
          .find(
            {
              patientId,
              status: RehabSessionStatus.COMPLETED,
            },
            null,
            { bypassTenant: true },
          )
          .sort({ completedAt: -1 })
          .limit(10)
          .populate('exerciseId', 'code title category')
          .lean()
      : [];

    // 6. Statistiques agrégées simples
    const stats = scope.rehabSessions
      ? {
          completedLast30Days: await this.sessionModel.countDocuments(
            {
              patientId,
              status: RehabSessionStatus.COMPLETED,
              completedAt: { $gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) },
            },
            { bypassTenant: true } as any,
          ),
          abandonedLast30Days: await this.sessionModel.countDocuments(
            {
              patientId,
              status: RehabSessionStatus.ABANDONED,
              completedAt: { $gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) },
            },
            { bypassTenant: true } as any,
          ),
        }
      : null;

    return {
      patient: {
        id: patient._id,
        firstName: patient.firstName,
        lastName: patient.lastName,
        phoneE164: patient.phoneE164,
        email: patient.email,
        country: patient.country,
        city: patient.city,
        preferredLanguage: patient.preferredLanguage,
        avatarUrl: patient.avatarUrl,
      },
      consentScope: scope,
      diseases,
      treatments,
      recentSessions: scope.vrDetails
        ? recentSessions
        : recentSessions.map((s) => ({ ...s, vrData: null })),
      stats,
      // Liste explicite des champs masqués par consent (utile au front pour afficher un badge)
      restrictedFields: Object.entries(scope)
        .filter(([, v]) => !v)
        .map(([k]) => k),
    };
  }
}
