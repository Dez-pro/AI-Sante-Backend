import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsDateString,
  IsEnum,
  IsInt,
  IsMongoId,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { MedicationLogStatus } from '../schemas/medication-log.schema';

export class TreatmentFrequencyDto {
  @ApiProperty({ example: 2 })
  @IsInt()
  @Min(1)
  @Max(24)
  timesPerDay!: number;

  @ApiPropertyOptional({ example: 12 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(48)
  intervalHours?: number;
}

export class CreateTreatmentDto {
  @ApiProperty()
  @IsMongoId()
  medicationId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsMongoId()
  relatedDiseaseId?: string;

  @ApiProperty({ example: '500mg' })
  @IsString()
  @Length(1, 50)
  dosage!: string;

  @ApiProperty({ type: TreatmentFrequencyDto })
  @ValidateNested()
  @Type(() => TreatmentFrequencyDto)
  frequency!: TreatmentFrequencyDto;

  @ApiPropertyOptional({ type: [String], example: ['08:00', '20:00'] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @Matches(/^\d{2}:\d{2}$/, { each: true })
  intakeTimes?: string[];

  @ApiProperty({ example: '2026-05-15' })
  @IsDateString()
  startDate!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  endDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(1, 200)
  prescribedBy?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(1, 2000)
  notes?: string;
}

export class UpdateTreatmentDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(1, 50)
  dosage?: string;

  @ApiPropertyOptional({ type: TreatmentFrequencyDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => TreatmentFrequencyDto)
  frequency?: TreatmentFrequencyDto;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @Matches(/^\d{2}:\d{2}$/, { each: true })
  intakeTimes?: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  endDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(1, 2000)
  notes?: string;
}

export class LogMedicationDto {
  @ApiProperty({ enum: MedicationLogStatus })
  @IsEnum(MedicationLogStatus)
  status!: MedicationLogStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  takenAt?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(1, 500)
  notes?: string;
}
