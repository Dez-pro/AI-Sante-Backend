import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsArray,
  IsBoolean,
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
} from 'class-validator';
import { AppointmentMode } from '../schemas/appointment.schema';

export class RequestAppointmentDto {
  @ApiProperty()
  @IsMongoId()
  doctorId!: string;

  @ApiProperty({ example: '2026-06-15T10:00:00.000Z' })
  @IsDateString()
  scheduledAt!: string;

  @ApiPropertyOptional({ default: 30 })
  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(240)
  durationMinutes?: number;

  @ApiProperty({ enum: AppointmentMode })
  @IsEnum(AppointmentMode)
  mode!: AppointmentMode;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(1, 1000)
  reason?: string;
}

export class UpdateAppointmentStatusDto {
  @ApiProperty({
    enum: ['confirmed', 'cancelled', 'completed', 'no_show'],
  })
  @IsEnum(['confirmed', 'cancelled', 'completed', 'no_show'] as const)
  status!: 'confirmed' | 'cancelled' | 'completed' | 'no_show';

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(1, 500)
  cancellationReason?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(1, 2000)
  doctorNotes?: string;
}

export class RescheduleAppointmentDto {
  @ApiProperty()
  @IsDateString()
  scheduledAt!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(1, 500)
  reason?: string;
}

export class AvailabilitySlotDto {
  @ApiProperty({ minimum: 0, maximum: 6 })
  @IsInt()
  @Min(0)
  @Max(6)
  weekday!: number;

  @ApiProperty({ example: '08:00' })
  @IsString()
  @Matches(/^\d{2}:\d{2}$/)
  startTime!: string;

  @ApiProperty({ example: '17:00' })
  @IsString()
  @Matches(/^\d{2}:\d{2}$/)
  endTime!: string;

  @ApiPropertyOptional({ default: 30 })
  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(240)
  slotDurationMinutes?: number;

  @ApiPropertyOptional({ type: [String], enum: AppointmentMode })
  @IsOptional()
  @IsArray()
  @IsEnum(AppointmentMode, { each: true })
  modes?: AppointmentMode[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
