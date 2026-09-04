import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import {
  PatientDisease,
  PatientDiseaseSchema,
} from '@modules/patient-diseases/schemas/patient-disease.schema';
import {
  RehabSession,
  RehabSessionSchema,
} from '@modules/rehab/schemas/rehab-session.schema';
import {
  Treatment,
  TreatmentSchema,
} from '@modules/treatments/schemas/treatment.schema';
import { User, UserSchema } from '@modules/users/schemas/user.schema';
import { DoctorDirectoryController } from './doctor-directory.controller';
import { DoctorPatientsController } from './doctor-patients.controller';
import { DoctorsController } from './doctors.controller';
import { DoctorsService } from './doctors.service';
import {
  DoctorProfile,
  DoctorProfileSchema,
} from './schemas/doctor-profile.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: DoctorProfile.name, schema: DoctorProfileSchema },
      { name: User.name, schema: UserSchema },
      { name: PatientDisease.name, schema: PatientDiseaseSchema },
      { name: Treatment.name, schema: TreatmentSchema },
      { name: RehabSession.name, schema: RehabSessionSchema },
    ]),
  ],
  controllers: [
    DoctorsController,
    DoctorPatientsController,
    DoctorDirectoryController,
  ],
  providers: [DoctorsService],
  exports: [DoctorsService],
})
export class DoctorsModule {}
