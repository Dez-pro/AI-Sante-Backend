import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Cron } from '@nestjs/schedule';
import { Model, Types } from 'mongoose';
import { AuditService } from '@modules/audit/audit.service';
import { ConsentsService } from '@modules/consents/consents.service';
import { NotificationsService } from '@modules/notifications/notifications.service';
import {
  NotificationChannel,
  NotificationSeverity,
} from '@modules/notifications/schemas/notification.schema';
import {
  AvailabilitySlotDto,
  RequestAppointmentDto,
  RescheduleAppointmentDto,
  UpdateAppointmentStatusDto,
} from './dto/appointment.dto';
import {
  Appointment,
  AppointmentDocument,
  AppointmentMode,
  AppointmentStatus,
} from './schemas/appointment.schema';
import {
  DoctorAvailability,
  DoctorAvailabilityDocument,
} from './schemas/doctor-availability.schema';

export interface AvailableSlot {
  startAt: Date;
  endAt: Date;
  modes: AppointmentMode[];
  available: boolean;
}

@Injectable()
export class AppointmentsService {
  private readonly logger = new Logger(AppointmentsService.name);

  constructor(
    @InjectModel(Appointment.name)
    private readonly apptModel: Model<AppointmentDocument>,
    @InjectModel(DoctorAvailability.name)
    private readonly availModel: Model<DoctorAvailabilityDocument>,
    private readonly notifications: NotificationsService,
    private readonly consents: ConsentsService,
    private readonly audit: AuditService,
  ) {}

  // ─── Disponibilités (médecin gère ses créneaux récurrents) ──
  async listAvailabilitiesForDoctor(doctorId: string | Types.ObjectId) {
    return this.availModel
      .find({ doctorId, isActive: true })
      .sort({ weekday: 1, startTime: 1 })
      .exec();
  }

  async upsertAvailability(
    doctorId: string | Types.ObjectId,
    dto: AvailabilitySlotDto,
  ) {
    if (dto.startTime >= dto.endTime) {
      throw new BadRequestException({
        code: 'invalid_time_range',
        message: 'L\'heure de début doit être avant l\'heure de fin.',
      });
    }
    const created = await this.availModel.create({
      doctorId: new Types.ObjectId(String(doctorId)),
      weekday: dto.weekday,
      startTime: dto.startTime,
      endTime: dto.endTime,
      slotDurationMinutes: dto.slotDurationMinutes ?? 30,
      modes: dto.modes ?? [AppointmentMode.IN_PERSON],
      isActive: dto.isActive ?? true,
    });
    await this.audit.log({
      action: 'doctor.availability.create',
      targetType: 'doctorAvailability',
      targetId: created._id as Types.ObjectId,
      payload: { weekday: dto.weekday, startTime: dto.startTime, endTime: dto.endTime },
    });
    return created;
  }

  async deleteAvailability(
    doctorId: string | Types.ObjectId,
    availabilityId: string,
  ) {
    const result = await this.availModel.deleteOne({
      _id: availabilityId,
      doctorId,
    });
    if (result.deletedCount === 0) {
      throw new NotFoundException({
        code: 'availability_not_found',
        message: 'Disponibilité introuvable.',
      });
    }
    await this.audit.log({
      action: 'doctor.availability.delete',
      targetType: 'doctorAvailability',
      targetId: availabilityId,
    });
  }

  // ─── Calcul des slots disponibles entre deux dates ─────────
  /**
   * Combine les disponibilités récurrentes + les RDV déjà bookés pour produire
   * la liste des créneaux libres entre `from` et `to`.
   */
  async getAvailableSlots(
    doctorId: string,
    from: Date,
    to: Date,
  ): Promise<AvailableSlot[]> {
    if (to.getTime() - from.getTime() > 31 * 24 * 60 * 60 * 1000) {
      throw new BadRequestException({
        code: 'date_range_too_wide',
        message: 'Plage de dates trop large (max 31 jours).',
      });
    }

    const availabilities = await this.availModel
      .find({
        doctorId,
        isActive: true,
        validFrom: { $lte: to },
        $or: [{ validUntil: null }, { validUntil: { $gte: from } }],
      })
      .exec();
    if (availabilities.length === 0) return [];

    // Booked appointments dans la plage (CONFIRMED ou REQUESTED occupent le créneau)
    const bookings = await this.apptModel
      .find(
        {
          doctorId,
          scheduledAt: { $gte: from, $lte: to },
          status: {
            $in: [AppointmentStatus.REQUESTED, AppointmentStatus.CONFIRMED],
          },
        },
        null,
        { bypassTenant: true },
      )
      .select('scheduledAt durationMinutes')
      .lean()
      .exec();

    const bookedRanges = bookings.map((b) => ({
      start: new Date(b.scheduledAt).getTime(),
      end:
        new Date(b.scheduledAt).getTime() +
        (b.durationMinutes ?? 30) * 60 * 1000,
    }));

    const slots: AvailableSlot[] = [];
    const cursor = new Date(from);
    cursor.setUTCHours(0, 0, 0, 0);

    while (cursor < to) {
      const weekday = cursor.getUTCDay();
      const dayAvails = availabilities.filter((a) => a.weekday === weekday);
      for (const avail of dayAvails) {
        const [sh, sm] = avail.startTime.split(':').map(Number);
        const [eh, em] = avail.endTime.split(':').map(Number);
        const dayStart = new Date(cursor);
        dayStart.setUTCHours(sh, sm, 0, 0);
        const dayEnd = new Date(cursor);
        dayEnd.setUTCHours(eh, em, 0, 0);

        for (
          let s = new Date(dayStart);
          s.getTime() + avail.slotDurationMinutes * 60 * 1000 <= dayEnd.getTime();
          s = new Date(s.getTime() + avail.slotDurationMinutes * 60 * 1000)
        ) {
          // Skip slots dans le passé
          if (s.getTime() < Date.now()) continue;
          // Skip slots hors de la plage demandée
          if (s.getTime() < from.getTime() || s.getTime() > to.getTime()) continue;

          const slotEnd = new Date(s.getTime() + avail.slotDurationMinutes * 60 * 1000);
          const collides = bookedRanges.some(
            (b) => s.getTime() < b.end && slotEnd.getTime() > b.start,
          );
          slots.push({
            startAt: new Date(s),
            endAt: slotEnd,
            modes: avail.modes,
            available: !collides,
          });
        }
      }
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }

    return slots;
  }

  // ─── Création d'un RDV (par le patient) ──────────────────
  async request(
    patientId: string | Types.ObjectId,
    dto: RequestAppointmentDto,
  ): Promise<AppointmentDocument> {
    const scheduledAt = new Date(dto.scheduledAt);
    if (scheduledAt.getTime() < Date.now()) {
      throw new BadRequestException({
        code: 'past_appointment',
        message: 'Vous ne pouvez pas réserver un créneau passé.',
      });
    }

    const duration = dto.durationMinutes ?? 30;
    const endAt = new Date(scheduledAt.getTime() + duration * 60 * 1000);

    // Vérifie que le créneau tombe dans une disponibilité active du médecin
    const inSlot = await this.isWithinDoctorAvailability(
      dto.doctorId,
      scheduledAt,
      endAt,
      dto.mode,
    );
    if (!inSlot) {
      throw new BadRequestException({
        code: 'slot_not_in_doctor_hours',
        message:
          'Ce créneau n\'est pas dans les disponibilités du médecin. Consultez ses créneaux libres.',
      });
    }

    // Vérifie collision avec d'autres RDV du médecin (CONFIRMED/REQUESTED)
    const collision = await this.apptModel.findOne(
      {
        doctorId: new Types.ObjectId(dto.doctorId),
        status: { $in: [AppointmentStatus.REQUESTED, AppointmentStatus.CONFIRMED] },
        scheduledAt: { $lt: endAt },
        $expr: {
          $gt: [
            {
              $add: [
                '$scheduledAt',
                { $multiply: ['$durationMinutes', 60 * 1000] },
              ],
            },
            scheduledAt,
          ],
        },
      },
      null,
      { bypassTenant: true },
    );
    if (collision) {
      throw new ConflictException({
        code: 'slot_taken',
        message: 'Ce créneau est déjà pris. Veuillez en choisir un autre.',
      });
    }

    const appointment = await this.apptModel.create({
      patientId: new Types.ObjectId(String(patientId)),
      doctorId: new Types.ObjectId(dto.doctorId),
      scheduledAt,
      durationMinutes: duration,
      mode: dto.mode,
      status: AppointmentStatus.REQUESTED,
      reason: dto.reason ?? null,
    });

    // S'assure qu'un consent (pending) existe entre ce patient et ce médecin
    await this.consents.ensurePending(patientId, dto.doctorId);

    // Notifie le médecin
    await this.notifications.send({
      userId: dto.doctorId,
      type: 'doctor.appointment.requested',
      severity: NotificationSeverity.INFO,
      channels: [NotificationChannel.IN_APP, NotificationChannel.EMAIL],
      title: { fr: 'Nouvelle demande de rendez-vous' },
      body: {
        fr: `Un patient vous a demandé un rendez-vous le ${scheduledAt.toLocaleString('fr-FR')}.`,
      },
      data: {
        appointmentId: String(appointment._id),
        patientId: String(patientId),
        scheduledAt: scheduledAt.toISOString(),
      },
    });

    await this.audit.log({
      action: 'appointment.request',
      targetType: 'appointment',
      targetId: appointment._id as Types.ObjectId,
      payload: {
        doctorId: dto.doctorId,
        scheduledAt: scheduledAt.toISOString(),
        mode: dto.mode,
      },
    });
    return appointment;
  }

  // ─── Liste des RDV (patient) ─────────────────────────────
  async listForPatient(
    patientId: string | Types.ObjectId,
    filters: { status?: string; from?: string } = {},
  ) {
    const filter: any = { patientId };
    if (filters.status) filter.status = filters.status;
    if (filters.from) filter.scheduledAt = { $gte: new Date(filters.from) };
    return this.apptModel
      .find(filter)
      .sort({ scheduledAt: 1 })
      .populate('doctorId', 'firstName lastName')
      .exec();
  }

  async listForDoctor(
    doctorId: string | Types.ObjectId,
    filters: { status?: string; from?: string } = {},
  ) {
    const filter: any = { doctorId };
    if (filters.status) filter.status = filters.status;
    if (filters.from) filter.scheduledAt = { $gte: new Date(filters.from) };
    return this.apptModel
      .find(filter, null, { bypassTenant: true })
      .sort({ scheduledAt: 1 })
      .populate('patientId', 'firstName lastName phoneE164')
      .exec();
  }

  // ─── Mise à jour de statut ───────────────────────────────
  async updateStatus(
    userId: string | Types.ObjectId,
    userRole: 'patient' | 'doctor',
    appointmentId: string,
    dto: UpdateAppointmentStatusDto,
  ): Promise<AppointmentDocument> {
    const filter: any = { _id: appointmentId };
    if (userRole === 'patient') filter.patientId = userId;
    else filter.doctorId = userId;

    const appt = await this.apptModel.findOne(filter, null, { bypassTenant: true });
    if (!appt) {
      throw new NotFoundException({
        code: 'appointment_not_found',
        message: 'Rendez-vous introuvable.',
      });
    }

    // Transitions valides
    if (dto.status === 'confirmed') {
      if (userRole !== 'doctor') {
        throw new ForbiddenException({
          code: 'confirm_doctor_only',
          message: 'Seul le médecin peut confirmer un rendez-vous.',
        });
      }
      if (appt.status !== AppointmentStatus.REQUESTED) {
        throw new ConflictException({
          code: 'invalid_transition',
          message: 'Seules les demandes en attente peuvent être confirmées.',
        });
      }
      appt.status = AppointmentStatus.CONFIRMED;
      appt.confirmedAt = new Date();
      await this.notifyPatientStatus(appt, 'confirmed');
    } else if (dto.status === 'cancelled') {
      if (
        appt.status === AppointmentStatus.COMPLETED ||
        appt.status === AppointmentStatus.CANCELLED
      ) {
        throw new ConflictException({
          code: 'invalid_transition',
          message: 'Ce rendez-vous ne peut plus être annulé.',
        });
      }
      appt.status = AppointmentStatus.CANCELLED;
      appt.cancelledBy = userRole;
      appt.cancellationReason = dto.cancellationReason ?? null;
      appt.cancelledAt = new Date();
      await this.notifyOtherPartyCancellation(appt, userRole);
    } else if (dto.status === 'completed') {
      if (userRole !== 'doctor') {
        throw new ForbiddenException({
          code: 'complete_doctor_only',
          message: 'Seul le médecin peut marquer un rendez-vous comme effectué.',
        });
      }
      if (appt.status !== AppointmentStatus.CONFIRMED) {
        throw new ConflictException({
          code: 'invalid_transition',
          message: 'Seuls les rendez-vous confirmés peuvent être marqués effectués.',
        });
      }
      appt.status = AppointmentStatus.COMPLETED;
      appt.completedAt = new Date();
      if (dto.doctorNotes) appt.doctorNotes = dto.doctorNotes;
    } else if (dto.status === 'no_show') {
      if (userRole !== 'doctor') {
        throw new ForbiddenException({
          code: 'no_show_doctor_only',
          message: 'Seul le médecin peut marquer une absence.',
        });
      }
      appt.status = AppointmentStatus.NO_SHOW;
    }

    await appt.save();

    await this.audit.log({
      action: `appointment.${dto.status}`,
      actorId: userId,
      targetType: 'appointment',
      targetId: appt._id as Types.ObjectId,
      payload: { actorRole: userRole, reason: dto.cancellationReason },
    });
    return appt;
  }

  // ─── Reschedule ──────────────────────────────────────────
  async reschedule(
    userId: string | Types.ObjectId,
    userRole: 'patient' | 'doctor',
    appointmentId: string,
    dto: RescheduleAppointmentDto,
  ): Promise<AppointmentDocument> {
    const filter: any = { _id: appointmentId };
    if (userRole === 'patient') filter.patientId = userId;
    else filter.doctorId = userId;

    const appt = await this.apptModel.findOne(filter, null, { bypassTenant: true });
    if (!appt) {
      throw new NotFoundException({
        code: 'appointment_not_found',
        message: 'Rendez-vous introuvable.',
      });
    }
    if (
      appt.status !== AppointmentStatus.REQUESTED &&
      appt.status !== AppointmentStatus.CONFIRMED
    ) {
      throw new ConflictException({
        code: 'invalid_transition',
        message: 'Seuls les rendez-vous demandés ou confirmés peuvent être reprogrammés.',
      });
    }
    const newDate = new Date(dto.scheduledAt);
    if (newDate.getTime() < Date.now()) {
      throw new BadRequestException({
        code: 'past_appointment',
        message: 'La nouvelle date doit être future.',
      });
    }
    appt.scheduledAt = newDate;
    // Repasse en REQUESTED si la modif vient du patient
    if (userRole === 'patient') {
      appt.status = AppointmentStatus.REQUESTED;
      appt.confirmedAt = null;
    }
    await appt.save();

    // Notifie l'autre partie
    const targetUserId = userRole === 'patient' ? appt.doctorId : appt.patientId;
    await this.notifications.send({
      userId: targetUserId,
      type:
        userRole === 'patient'
          ? 'doctor.appointment.rescheduled_by_patient'
          : 'patient.appointment.rescheduled_by_doctor',
      severity: NotificationSeverity.INFO,
      channels: [NotificationChannel.IN_APP, NotificationChannel.EMAIL],
      title: { fr: 'Rendez-vous reprogrammé' },
      body: {
        fr: `La date du rendez-vous a été modifiée pour le ${newDate.toLocaleString('fr-FR')}.`,
      },
      data: { appointmentId: String(appt._id) },
    });

    await this.audit.log({
      action: 'appointment.reschedule',
      actorId: userId,
      targetType: 'appointment',
      targetId: appt._id as Types.ObjectId,
      payload: { actorRole: userRole, newScheduledAt: newDate.toISOString() },
    });
    return appt;
  }

  // ─── Cron rappels (24h + 1h avant le RDV) ───────────────
  /**
   * Toutes les 15 minutes, on cherche les RDV CONFIRMED dont l'échéance
   * est dans [24h, 24h15min] ou [1h, 1h15min] pour envoyer le rappel.
   */
  @Cron('0 */15 * * * *', {
    name: 'appointments-reminders',
    timeZone: 'UTC',
  })
  async runReminders(): Promise<void> {
    const now = Date.now();
    const min = 15 * 60 * 1000;
    const hour = 60 * 60 * 1000;

    // Fenêtre 24h (RDV scheduledAt dans [now+24h, now+24h+15min])
    await this.sendReminderWindow(
      '24h',
      new Date(now + 24 * hour),
      new Date(now + 24 * hour + min),
    );
    // Fenêtre 1h (RDV scheduledAt dans [now+1h, now+1h+15min])
    await this.sendReminderWindow(
      '1h',
      new Date(now + hour),
      new Date(now + hour + min),
    );
  }

  private async sendReminderWindow(
    tier: '24h' | '1h',
    from: Date,
    to: Date,
  ): Promise<void> {
    const key = `remindersSent.${tier}`;
    const appts = await this.apptModel
      .find(
        {
          status: AppointmentStatus.CONFIRMED,
          scheduledAt: { $gte: from, $lt: to },
          [key]: { $exists: false },
        },
        null,
        { bypassTenant: true },
      )
      .exec();

    if (appts.length === 0) return;
    this.logger.log(`Reminder cron ${tier}: ${appts.length} RDV à notifier.`);

    for (const appt of appts) {
      try {
        // Notif patient
        await this.notifications.send({
          userId: appt.patientId,
          type: `patient.appointment.reminder_${tier}`,
          severity: NotificationSeverity.INFO,
          channels:
            tier === '1h'
              ? [
                  NotificationChannel.IN_APP,
                  NotificationChannel.PUSH,
                  NotificationChannel.SMS,
                ]
              : [NotificationChannel.IN_APP, NotificationChannel.EMAIL],
          title: {
            fr:
              tier === '24h'
                ? 'Rappel : votre rendez-vous demain'
                : 'Rappel : votre rendez-vous dans 1 heure',
          },
          body: {
            fr: `Votre rendez-vous est prévu ${this.formatDateTimeFr(appt.scheduledAt)}.`,
          },
          data: { appointmentId: String(appt._id), tier },
        });

        // Notif médecin (1h seulement, pour qu'il prépare)
        if (tier === '1h') {
          await this.notifications.send({
            userId: appt.doctorId,
            type: `doctor.appointment.reminder_1h`,
            severity: NotificationSeverity.INFO,
            channels: [NotificationChannel.IN_APP, NotificationChannel.PUSH],
            title: { fr: 'Prochain rendez-vous dans 1 heure' },
            body: {
              fr: `Rendez-vous patient à ${this.formatDateTimeFr(appt.scheduledAt)}.`,
            },
            data: { appointmentId: String(appt._id), tier },
          });
        }

        appt.remindersSent = { ...(appt.remindersSent ?? {}), [tier]: new Date() };
        appt.markModified('remindersSent');
        await appt.save();
      } catch (err) {
        this.logger.error(
          `Reminder ${tier} failed for appt=${appt._id}: ${
            err instanceof Error ? err.message : err
          }`,
        );
      }
    }
  }

  private formatDateTimeFr(d: Date): string {
    return d.toLocaleString('fr-FR', {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  // ─── Validation slot ↔ disponibilité ────────────────────
  /**
   * Vérifie que la plage [start, end] tombe entièrement dans une `DoctorAvailability`
   * active pour le bon weekday + couvre le bon mode.
   */
  private async isWithinDoctorAvailability(
    doctorId: string,
    start: Date,
    end: Date,
    mode: AppointmentMode,
  ): Promise<boolean> {
    const weekday = start.getUTCDay();
    const availabilities = await this.availModel
      .find({
        doctorId: new Types.ObjectId(doctorId),
        weekday,
        isActive: true,
        validFrom: { $lte: start },
        $or: [{ validUntil: null }, { validUntil: { $gte: start } }],
      })
      .exec();
    if (availabilities.length === 0) return false;

    const startMinutes = start.getUTCHours() * 60 + start.getUTCMinutes();
    const endMinutes = end.getUTCHours() * 60 + end.getUTCMinutes();

    return availabilities.some((a) => {
      const [sh, sm] = a.startTime.split(':').map(Number);
      const [eh, em] = a.endTime.split(':').map(Number);
      const availStart = sh * 60 + sm;
      const availEnd = eh * 60 + em;
      const modeOk =
        !a.modes || a.modes.length === 0 || a.modes.includes(mode);
      return modeOk && startMinutes >= availStart && endMinutes <= availEnd;
    });
  }

  // ─── Helpers ─────────────────────────────────────────────
  private async notifyPatientStatus(
    appt: AppointmentDocument,
    newStatus: 'confirmed',
  ) {
    await this.notifications.send({
      userId: appt.patientId,
      type: `patient.appointment.${newStatus}`,
      severity: NotificationSeverity.INFO,
      channels: [NotificationChannel.IN_APP, NotificationChannel.EMAIL],
      title: { fr: 'Rendez-vous confirmé' },
      body: {
        fr: `Votre médecin a confirmé votre rendez-vous du ${appt.scheduledAt.toLocaleString('fr-FR')}.`,
      },
      data: { appointmentId: String(appt._id) },
    });
  }

  private async notifyOtherPartyCancellation(
    appt: AppointmentDocument,
    cancelledByRole: 'patient' | 'doctor',
  ) {
    const targetUserId =
      cancelledByRole === 'patient' ? appt.doctorId : appt.patientId;
    await this.notifications.send({
      userId: targetUserId,
      type: 'appointment.cancelled',
      severity: NotificationSeverity.WARNING,
      channels: [NotificationChannel.IN_APP, NotificationChannel.EMAIL],
      title: { fr: 'Rendez-vous annulé' },
      body: {
        fr:
          cancelledByRole === 'patient'
            ? `Votre patient a annulé le rendez-vous du ${appt.scheduledAt.toLocaleString('fr-FR')}.`
            : `Votre médecin a annulé le rendez-vous du ${appt.scheduledAt.toLocaleString('fr-FR')}.`,
      },
      data: { appointmentId: String(appt._id) },
    });
  }
}
