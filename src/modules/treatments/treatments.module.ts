import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { MedicationsModule } from '@modules/medications/medications.module';
import {
  MedicationLog,
  MedicationLogSchema,
} from './schemas/medication-log.schema';
import { Treatment, TreatmentSchema } from './schemas/treatment.schema';
import { TreatmentsController } from './treatments.controller';
import { TreatmentsService } from './treatments.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Treatment.name, schema: TreatmentSchema },
      { name: MedicationLog.name, schema: MedicationLogSchema },
    ]),
    MedicationsModule,
  ],
  controllers: [TreatmentsController],
  providers: [TreatmentsService],
  exports: [TreatmentsService],
})
export class TreatmentsModule {}
