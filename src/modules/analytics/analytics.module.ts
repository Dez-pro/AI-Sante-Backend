import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import {
  Appointment,
  AppointmentSchema,
} from '@modules/appointments/schemas/appointment.schema';
import {
  DataSharingConsent,
  DataSharingConsentSchema,
} from '@modules/consents/schemas/data-sharing-consent.schema';
import {
  DoctorProfile,
  DoctorProfileSchema,
} from '@modules/doctors/schemas/doctor-profile.schema';
import {
  Organization,
  OrganizationSchema,
} from '@modules/organizations/schemas/organization.schema';
import {
  PatientDisease,
  PatientDiseaseSchema,
} from '@modules/patient-diseases/schemas/patient-disease.schema';
import {
  RehabSession,
  RehabSessionSchema,
} from '@modules/rehab/schemas/rehab-session.schema';
import {
  MedicationLog,
  MedicationLogSchema,
} from '@modules/treatments/schemas/medication-log.schema';
import { User, UserSchema } from '@modules/users/schemas/user.schema';
import { AnalyticsController } from './analytics.controller';
import { AnalyticsService } from './analytics.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: RehabSession.name, schema: RehabSessionSchema },
      { name: MedicationLog.name, schema: MedicationLogSchema },
      { name: PatientDisease.name, schema: PatientDiseaseSchema },
      { name: Appointment.name, schema: AppointmentSchema },
      { name: DataSharingConsent.name, schema: DataSharingConsentSchema },
      { name: User.name, schema: UserSchema },
      { name: Organization.name, schema: OrganizationSchema },
      { name: DoctorProfile.name, schema: DoctorProfileSchema },
    ]),
  ],
  controllers: [AnalyticsController],
  providers: [AnalyticsService],
  exports: [AnalyticsService],
})
export class AnalyticsModule {}
