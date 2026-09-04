import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { DiseasesModule } from '@modules/diseases/diseases.module';
import { PatientDiseasesController } from './patient-diseases.controller';
import { PatientDiseasesService } from './patient-diseases.service';
import {
  PatientDisease,
  PatientDiseaseSchema,
} from './schemas/patient-disease.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: PatientDisease.name, schema: PatientDiseaseSchema },
    ]),
    DiseasesModule,
  ],
  controllers: [PatientDiseasesController],
  providers: [PatientDiseasesService],
  exports: [PatientDiseasesService],
})
export class PatientDiseasesModule {}
