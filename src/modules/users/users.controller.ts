import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Patch,
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  AuthenticatedUser,
  CurrentUser,
} from '@common/decorators/current-user.decorator';
import { AuditService } from '@modules/audit/audit.service';
import { ConsentsService } from '@modules/consents/consents.service';
import { SetReferringDoctorDto } from './dto/referring-doctor.dto';
import { UpdateLanguageDto, UpdateUserDto } from './dto/update-user.dto';
import { UsersService } from './users.service';

@ApiTags('Users')
@ApiBearerAuth('bearerAuth')
@Controller('users')
export class UsersController {
  constructor(
    private readonly users: UsersService,
    private readonly audit: AuditService,
    private readonly consents: ConsentsService,
  ) {}

  @Get('me')
  @ApiOperation({ summary: 'Profil de l’utilisateur courant.' })
  async me(@CurrentUser() user: AuthenticatedUser) {
    const found = await this.users.findById(user.userId);
    if (!found) throw new NotFoundException('Utilisateur introuvable.');
    return this.toPublic(found);
  }

  @Patch('me')
  @ApiOperation({ summary: 'Mise à jour du profil courant.' })
  async update(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateUserDto,
  ) {
    const updated = await this.users.updateProfile(user.userId, dto);
    await this.audit.log({
      action: 'user.update',
      targetType: 'user',
      targetId: user.userId,
      payload: { fields: Object.keys(dto) },
    });
    return this.toPublic(updated);
  }

  @Put('me/language')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Changement de langue préférée.' })
  async setLanguage(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateLanguageDto,
  ) {
    await this.users.updateLanguage(user.userId, dto.language);
  }

  @Put('me/referring-doctor')
  @ApiOperation({
    summary:
      'Assigne ou retire mon médecin référent. Crée automatiquement un consent en statut PENDING (le patient doit ensuite définir le scope via /consents/with-doctor/:doctorId).',
  })
  async setReferringDoctor(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: SetReferringDoctorDto,
  ) {
    const updated = await this.users.setReferringDoctor(
      user.userId,
      dto.doctorId ?? null,
    );

    // Initialise un consent pending si on assigne un nouveau médecin
    if (dto.doctorId) {
      await this.consents.ensurePending(user.userId, dto.doctorId);
    }

    await this.audit.log({
      action: dto.doctorId
        ? 'user.referring_doctor.assign'
        : 'user.referring_doctor.unassign',
      targetType: 'user',
      targetId: user.userId,
      payload: { doctorId: dto.doctorId ?? null },
    });
    return {
      referringDoctorId: updated.referringDoctorId,
      consentPending: !!dto.doctorId,
    };
  }

  private toPublic(user: any) {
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
      mustChangePassword: user.mustChangePassword,
      referringDoctorId: user.referringDoctorId ?? null,
      createdAt: user.createdAt,
    };
  }
}
