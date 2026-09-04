import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsDateString,
  IsEnum,
  IsMongoId,
  IsOptional,
  IsString,
  Length,
} from 'class-validator';
import { PatientDiseaseStatus } from '../schemas/patient-disease.schema';

export class AddPatientDiseaseDto {
  @ApiProperty({ example: '65a1...' })
  @IsMongoId()
  diseaseId!: string;

  @ApiPropertyOptional({ example: 'moderate' })
  @IsOptional()
  @IsString()
  @Length(1, 50)
  severity?: string;

  @ApiPropertyOptional({ example: '2024-01-15' })
  @IsOptional()
  @IsDateString()
  diagnosedAt?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(1, 2000)
  notes?: string;
}

export class UpdatePatientDiseaseDto {
  @ApiPropertyOptional({ enum: PatientDiseaseStatus })
  @IsOptional()
  @IsEnum(PatientDiseaseStatus)
  status?: PatientDiseaseStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(1, 50)
  severity?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(1, 2000)
  notes?: string;
}
