import { Module } from '@nestjs/common';
import { DiseasesModule } from '@modules/diseases/diseases.module';
import { DoctorsModule } from '@modules/doctors/doctors.module';
import { MedicationsModule } from '@modules/medications/medications.module';
import { AdminCatalogController } from './admin-catalog.controller';
import { AdminDoctorsController } from './admin-doctors.controller';

@Module({
  imports: [DoctorsModule, DiseasesModule, MedicationsModule],
  controllers: [AdminDoctorsController, AdminCatalogController],
})
export class AdminModule {}
