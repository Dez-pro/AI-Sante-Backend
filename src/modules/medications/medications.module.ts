import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { MedicationsController } from './medications.controller';
import { MedicationsService } from './medications.service';
import { Medication, MedicationSchema } from './schemas/medication.schema';
import { MedicalNarrativeService } from './services/medical-narrative.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Medication.name, schema: MedicationSchema },
    ]),
  ],
  controllers: [MedicationsController],
  providers: [MedicationsService, MedicalNarrativeService],
  exports: [MedicationsService, MedicalNarrativeService, MongooseModule],
})
export class MedicationsModule {}
