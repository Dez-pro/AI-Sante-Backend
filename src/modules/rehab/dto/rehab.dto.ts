import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsMongoId,
  IsOptional,
  IsString,
  Length,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  DoctorVerdictStatus,
  SatisfactionLevel,
} from '../schemas/rehab-session.schema';

export class StartSessionDto {
  @ApiProperty()
  @IsMongoId()
  exerciseId!: string;

  @ApiProperty()
  @IsMongoId()
  diseaseId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsMongoId()
  programId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsMongoId()
  stageId?: string;
}

export class VrDataDto {
  @ApiPropertyOptional({ example: 'Quest 3' })
  @IsOptional() @IsString() device?: string;

  @ApiPropertyOptional()
  @IsOptional() @IsString() appVersion?: string;

  @ApiPropertyOptional({ default: true })
  @IsOptional() @IsBoolean() immersiveMode?: boolean;

  @ApiPropertyOptional()
  @IsOptional() @IsInt() @Min(0)
  vrSessionDurationSeconds?: number;

  @ApiPropertyOptional({ minimum: 0, maximum: 10 })
  @IsOptional() @IsInt() @Min(0) @Max(10)
  vrSelfScore?: number;
}

export class CompleteSessionDto {
  @ApiProperty({ example: 600 })
  @IsInt() @Min(1)
  durationSeconds!: number;

  @ApiPropertyOptional({ minimum: 0, maximum: 10 })
  @IsOptional() @IsInt() @Min(0) @Max(10)
  painLevel?: number;

  @ApiPropertyOptional({ minimum: 0, maximum: 10 })
  @IsOptional() @IsInt() @Min(0) @Max(10)
  fatigueLevel?: number;

  @ApiPropertyOptional({ minimum: 0, maximum: 10 })
  @IsOptional() @IsInt() @Min(0) @Max(10)
  satisfactionLevel?: number;

  @ApiPropertyOptional({ enum: SatisfactionLevel })
  @IsOptional()
  @IsEnum(SatisfactionLevel)
  satisfaction?: SatisfactionLevel;

  @ApiPropertyOptional({ enum: ['easy', 'medium', 'hard'] })
  @IsOptional()
  @IsEnum(['easy', 'medium', 'hard'] as const)
  difficulty?: 'easy' | 'medium' | 'hard';

  @ApiPropertyOptional({ enum: ['yes', 'partial', 'no'] })
  @IsOptional()
  @IsEnum(['yes', 'partial', 'no'] as const)
  gestureReproduction?: 'yes' | 'partial' | 'no';

  @ApiPropertyOptional()
  @IsOptional() @IsString() @Length(1, 2000)
  patientComment?: string;

  @ApiPropertyOptional({
    description:
      'Question explicite pour le médecin (déclenche une soumission automatique).',
  })
  @IsOptional() @IsString() @Length(1, 1000)
  patientQuestion?: string;

  @ApiPropertyOptional({ type: VrDataDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => VrDataDto)
  vrData?: VrDataDto;
}

export class SafetyCheckDto {
  @ApiProperty()
  @IsMongoId()
  exerciseId!: string;
}

export class RetrySessionDto {
  @ApiPropertyOptional({ description: 'Raison de la reprise.' })
  @IsOptional() @IsString() @Length(1, 500)
  reason?: string;
}

export class SubmitToDoctorDto {
  @ApiPropertyOptional({
    description: 'Question ou contexte pour le médecin.',
  })
  @IsOptional() @IsString() @Length(1, 1000)
  patientQuestion?: string;
}

export class DoctorVerdictDto {
  @ApiProperty({ enum: DoctorVerdictStatus })
  @IsEnum(DoctorVerdictStatus)
  status!: DoctorVerdictStatus;

  @ApiPropertyOptional()
  @IsOptional() @IsString() @Length(1, 2000)
  comment?: string;

  @ApiPropertyOptional({
    description: 'Recommandation pour la suite (ex: "Refaire 3 fois cette semaine").',
  })
  @IsOptional() @IsString() @Length(1, 1000)
  nextRecommendation?: string;
}
