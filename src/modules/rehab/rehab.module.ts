import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { CoachModule } from '@modules/coach/coach.module';
import { MedicationsModule } from '@modules/medications/medications.module';
import { TreatmentsModule } from '@modules/treatments/treatments.module';
import {
  MedicationLog,
  MedicationLogSchema,
} from '@modules/treatments/schemas/medication-log.schema';
import {
  Treatment,
  TreatmentSchema,
} from '@modules/treatments/schemas/treatment.schema';
import {
  Medication,
  MedicationSchema,
} from '@modules/medications/schemas/medication.schema';
import { UsersModule } from '@modules/users/users.module';
import { DoctorRehabController } from './doctor-rehab.controller';
import { RehabController } from './rehab.controller';
import { Exercise, ExerciseSchema } from './schemas/exercise.schema';
import {
  RehabProgram,
  RehabProgramSchema,
} from './schemas/rehab-program.schema';
import {
  RehabSession,
  RehabSessionSchema,
} from './schemas/rehab-session.schema';
import { RehabService } from './services/rehab.service';
import { SafetyGateService } from './services/safety-gate.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Exercise.name, schema: ExerciseSchema },
      { name: RehabProgram.name, schema: RehabProgramSchema },
      { name: RehabSession.name, schema: RehabSessionSchema },
      { name: Treatment.name, schema: TreatmentSchema },
      { name: MedicationLog.name, schema: MedicationLogSchema },
      { name: Medication.name, schema: MedicationSchema },
    ]),
    MedicationsModule,
    TreatmentsModule,
    UsersModule,
    CoachModule,
  ],
  controllers: [RehabController, DoctorRehabController],
  providers: [RehabService, SafetyGateService],
  exports: [RehabService, SafetyGateService],
})
export class RehabModule {}
