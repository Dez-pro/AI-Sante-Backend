import { Controller, Get, NotFoundException, Param, Query } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '@common/decorators/roles.decorator';
import { DoctorStatus, UserRole } from '@common/enums/role.enum';
import { User, UserDocument } from '@modules/users/schemas/user.schema';
import {
  DoctorProfile,
  DoctorProfileDocument,
} from './schemas/doctor-profile.schema';

/**
 * Annuaire public des médecins vérifiés — accessible aux patients pour
 * choisir leur médecin référent. Retourne uniquement les champs publics
 * (jamais d'email/téléphone du médecin, jamais de documents).
 */
@ApiTags('DoctorDirectory')
@ApiBearerAuth('bearerAuth')
@Roles(UserRole.PATIENT)
@Controller('doctor-directory')
export class DoctorDirectoryController {
  constructor(
    @InjectModel(DoctorProfile.name)
    private readonly profileModel: Model<DoctorProfileDocument>,
    @InjectModel(User.name)
    private readonly userModel: Model<UserDocument>,
  ) {}

  @Get()
  @ApiOperation({
    summary:
      'Liste des médecins vérifiés acceptant des patients. Filtrable par recherche ' +
      '(nom/spécialité) et spécialité.',
  })
  async list(
    @Query('q') q?: string,
    @Query('specialty') specialty?: string,
    @Query('limit') limit?: string,
  ) {
    const parsedLimit = Math.min(Math.max(parseInt(limit ?? '50', 10) || 50, 1), 100);

    const profileFilter: Record<string, unknown> = {
      doctorStatus: DoctorStatus.VERIFIED,
      acceptingNewPatients: true,
    };
    if (specialty) profileFilter.specialty = specialty;

    const profiles = await this.profileModel
      .find(profileFilter, null, { bypassTenant: true } as any)
      .lean()
      .exec();

    if (profiles.length === 0) return [];

    const userIds = profiles.map((p) => p.userId);
    const userFilter: Record<string, unknown> = {
      _id: { $in: userIds },
      role: UserRole.MEDECIN,
    };
    if (q && q.trim().length >= 2) {
      const re = new RegExp(q.trim(), 'i');
      userFilter.$or = [{ firstName: re }, { lastName: re }];
    }

    const users = await this.userModel
      .find(userFilter, null, { bypassTenant: true } as any)
      .select('firstName lastName city country avatarUrl preferredLanguage')
      .lean()
      .exec();

    const usersById = new Map(users.map((u) => [String(u._id), u]));

    return profiles
      .map((p) => {
        const u = usersById.get(String(p.userId));
        if (!u) return null;
        return {
          userId: String(p.userId),
          firstName: u.firstName,
          lastName: u.lastName,
          city: u.city,
          country: u.country,
          avatarUrl: u.avatarUrl ?? null,
          specialty: p.specialty ?? null,
          subSpecialties: p.subSpecialties ?? [],
          structureType: p.structureType ?? null,
          structureName: p.structureName ?? null,
          bio: p.bio ?? {},
          languagesSpoken: p.languagesSpoken ?? [],
          verifiedAt: p.verifiedAt ?? null,
        };
      })
      .filter((d): d is NonNullable<typeof d> => d !== null)
      .slice(0, parsedLimit);
  }

  @Get(':userId')
  @ApiOperation({ summary: 'Fiche publique d\'un médecin vérifié.' })
  async findOne(@Param('userId') userId: string) {
    const profile = await this.profileModel
      .findOne(
        { userId, doctorStatus: DoctorStatus.VERIFIED },
        null,
        { bypassTenant: true } as any,
      )
      .lean()
      .exec();
    if (!profile) {
      throw new NotFoundException({
        code: 'doctor_not_available',
        message: 'Ce médecin n\'est pas disponible.',
      });
    }

    const user = await this.userModel
      .findOne(
        { _id: userId, role: UserRole.MEDECIN },
        null,
        { bypassTenant: true } as any,
      )
      .select('firstName lastName city country avatarUrl preferredLanguage')
      .lean()
      .exec();
    if (!user) {
      throw new NotFoundException({
        code: 'doctor_not_available',
        message: 'Ce médecin n\'est pas disponible.',
      });
    }

    return {
      userId,
      firstName: user.firstName,
      lastName: user.lastName,
      city: user.city,
      country: user.country,
      avatarUrl: user.avatarUrl ?? null,
      specialty: profile.specialty ?? null,
      subSpecialties: profile.subSpecialties ?? [],
      structureType: profile.structureType ?? null,
      structureName: profile.structureName ?? null,
      bio: profile.bio ?? {},
      languagesSpoken: profile.languagesSpoken ?? [],
      verifiedAt: profile.verifiedAt ?? null,
      acceptingNewPatients: profile.acceptingNewPatients,
    };
  }
}
