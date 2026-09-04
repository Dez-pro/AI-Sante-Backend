import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  AuthenticatedUser,
  CurrentUser,
} from '@common/decorators/current-user.decorator';
import { Roles } from '@common/decorators/roles.decorator';
import { RequireDoctorStatus } from '@common/guards/doctor-status.guard';
import { DoctorStatus, UserRole } from '@common/enums/role.enum';
import { AppointmentsService } from './appointments.service';
import {
  AvailabilitySlotDto,
  RequestAppointmentDto,
  RescheduleAppointmentDto,
  UpdateAppointmentStatusDto,
} from './dto/appointment.dto';

@ApiTags('Appointments')
@ApiBearerAuth('bearerAuth')
@Controller()
export class AppointmentsController {
  constructor(private readonly appointments: AppointmentsService) {}

  // ─── Côté patient ────────────────────────────────────────
  @Get('appointments')
  @Roles(UserRole.PATIENT)
  @ApiOperation({ summary: 'Mes rendez-vous (patient).' })
  listPatient(
    @CurrentUser() user: AuthenticatedUser,
    @Query('status') status?: string,
    @Query('from') from?: string,
  ) {
    return this.appointments.listForPatient(user.userId, { status, from });
  }

  @Post('appointments')
  @Roles(UserRole.PATIENT)
  @ApiOperation({ summary: 'Demander un rendez-vous (statut: requested).' })
  request(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: RequestAppointmentDto,
  ) {
    return this.appointments.request(user.userId, dto);
  }

  @Patch('appointments/:id')
  @Roles(UserRole.PATIENT, UserRole.MEDECIN)
  @ApiOperation({
    summary:
      'Mettre à jour le statut (confirm/cancel/complete/no_show selon le rôle).',
  })
  updateStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateAppointmentStatusDto,
  ) {
    const role = user.role === UserRole.MEDECIN ? 'doctor' : 'patient';
    return this.appointments.updateStatus(user.userId, role, id, dto);
  }

  @Patch('appointments/:id/reschedule')
  @Roles(UserRole.PATIENT, UserRole.MEDECIN)
  @ApiOperation({ summary: 'Reprogrammer un rendez-vous.' })
  reschedule(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: RescheduleAppointmentDto,
  ) {
    const role = user.role === UserRole.MEDECIN ? 'doctor' : 'patient';
    return this.appointments.reschedule(user.userId, role, id, dto);
  }

  // ─── Slots disponibles (pour le patient avant booking) ───
  @Get('doctors/:doctorId/availabilities')
  @ApiOperation({
    summary:
      'Slots horaires disponibles pour ce médecin entre from et to (max 31 jours).',
  })
  async getSlots(
    @Param('doctorId') doctorId: string,
    @Query('from') from: string,
    @Query('to') to: string,
  ) {
    if (!from || !to) {
      throw new BadRequestException({
        code: 'missing_dates',
        message: 'Paramètres from et to obligatoires (ISO date).',
      });
    }
    return this.appointments.getAvailableSlots(
      doctorId,
      new Date(from),
      new Date(to),
    );
  }

  // ─── Côté médecin : gestion de ses disponibilités ────────
  @Get('doctor/availabilities')
  @Roles(UserRole.MEDECIN)
  @RequireDoctorStatus(DoctorStatus.VERIFIED)
  @ApiOperation({ summary: 'Mes créneaux récurrents.' })
  listMyAvailabilities(@CurrentUser() user: AuthenticatedUser) {
    return this.appointments.listAvailabilitiesForDoctor(user.userId);
  }

  @Post('doctor/availabilities')
  @Roles(UserRole.MEDECIN)
  @RequireDoctorStatus(DoctorStatus.VERIFIED)
  @ApiOperation({ summary: 'Ajouter un créneau récurrent.' })
  addAvailability(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: AvailabilitySlotDto,
  ) {
    return this.appointments.upsertAvailability(user.userId, dto);
  }

  @Delete('doctor/availabilities/:id')
  @Roles(UserRole.MEDECIN)
  @RequireDoctorStatus(DoctorStatus.VERIFIED)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Supprimer un créneau.' })
  async deleteAvailability(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    await this.appointments.deleteAvailability(user.userId, id);
  }

  // ─── Côté médecin : mes RDV ──────────────────────────────
  @Get('doctor/appointments')
  @Roles(UserRole.MEDECIN)
  @RequireDoctorStatus(DoctorStatus.VERIFIED)
  @ApiOperation({ summary: 'Mes rendez-vous (médecin).' })
  listDoctor(
    @CurrentUser() user: AuthenticatedUser,
    @Query('status') status?: string,
    @Query('from') from?: string,
  ) {
    return this.appointments.listForDoctor(user.userId, { status, from });
  }
}
