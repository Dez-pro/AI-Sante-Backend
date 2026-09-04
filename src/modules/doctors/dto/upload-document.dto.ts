import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional } from 'class-validator';
import {
  DoctorDocumentSide,
  DoctorDocumentType,
} from '../schemas/doctor-profile.schema';

export class UploadDoctorDocumentDto {
  @ApiProperty({ enum: DoctorDocumentType })
  @IsEnum(DoctorDocumentType)
  type!: DoctorDocumentType;

  @ApiPropertyOptional({
    enum: DoctorDocumentSide,
    description:
      "Recto/verso pour une pièce d'identité photographiée. Laisser vide pour un PDF unique.",
  })
  @IsOptional()
  @IsEnum(DoctorDocumentSide)
  side?: DoctorDocumentSide;
}
