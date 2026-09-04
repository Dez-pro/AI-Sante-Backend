import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Patch,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  AuthenticatedUser,
  CurrentUser,
} from '@common/decorators/current-user.decorator';
import { Roles } from '@common/decorators/roles.decorator';
import { DoctorStatus, UserRole } from '@common/enums/role.enum';
import { DoctorsService } from '@modules/doctors/doctors.service';
import { VerifyDoctorDto } from './dto/verify-doctor.dto';

@ApiTags('Admin')
@ApiBearerAuth('bearerAuth')
@Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)
@Controller('admin/doctors')
export class AdminDoctorsController {
  constructor(private readonly doctors: DoctorsService) {}

  @Get()
  @ApiOperation({ summary: 'Liste les medecins par statut (defaut: pending).' })
  async list(
    @CurrentUser() admin: AuthenticatedUser,
    @Query('status') status?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    const s = (status as DoctorStatus) ?? DoctorStatus.PENDING;
    return this.doctors.listByStatus(
      s,
      page ? parseInt(page, 10) : 1,
      limit ? parseInt(limit, 10) : 20,
      this.organizationScope(admin),
    );
  }

  @Get(':doctorUserId')
  @ApiOperation({ summary: 'Detail d un profil medecin avec user associe.' })
  async getOne(
    @Param('doctorUserId') doctorUserId: string,
    @CurrentUser() admin: AuthenticatedUser,
  ) {
    const p = await this.doctors.getByUserIdPopulated(
      doctorUserId,
      this.organizationScope(admin),
    );
    if (!p) throw new NotFoundException('Profil medecin introuvable.');
    return p;
  }

  @Get(':doctorUserId/documents/:docId/url')
  @ApiOperation({
    summary: 'URL signee temporaire (5 min) pour consulter un document.',
  })
  async getDocUrl(
    @Param('doctorUserId') doctorUserId: string,
    @Param('docId') docId: string,
    @CurrentUser() admin: AuthenticatedUser,
  ) {
    return this.doctors.getDocumentSignedUrl(
      doctorUserId,
      docId,
      this.organizationScope(admin),
    );
  }

  @Patch(':doctorUserId/verify')
  @ApiOperation({ summary: 'Valider / rejeter / suspendre un medecin.' })
  async verify(
    @Param('doctorUserId') doctorUserId: string,
    @Body() dto: VerifyDoctorDto,
    @CurrentUser() admin: AuthenticatedUser,
  ) {
    const p = await this.doctors.adminVerify(
      doctorUserId,
      dto.decision,
      admin.userId,
      dto.rejectionReason,
      this.organizationScope(admin),
    );
    return {
      doctorUserId,
      doctorStatus: p.doctorStatus,
      reviewedAt: p.reviewedAt,
      rejectionReason: p.rejectionReason,
    };
  }

  private organizationScope(admin: AuthenticatedUser): string | undefined {
    return admin.role === UserRole.SUPER_ADMIN
      ? undefined
      : admin.organizationId;
  }
}
