import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
  Length,
  Matches,
  ValidateNested,
} from 'class-validator';
import { DoctorStructureType } from '../schemas/doctor-profile.schema';

export class LocalizedStringDto {
  @ApiPropertyOptional() @IsOptional() @IsString() fr?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() en?: string;
}

export class DoctorProfileDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(3, 50)
  licenseNumber?: string;

  @ApiPropertyOptional({ example: 'BJ' })
  @IsOptional()
  @IsString()
  @Matches(/^[A-Z]{2}$/, { message: 'licenseCountry must be ISO 3166-1 alpha-2 (uppercase)' })
  licenseCountry?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  specialty?: string;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  subSpecialties?: string[];

  @ApiPropertyOptional({ enum: DoctorStructureType })
  @IsOptional()
  @IsEnum(DoctorStructureType)
  structureType?: DoctorStructureType;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  structureName?: string;

  @ApiPropertyOptional({ type: LocalizedStringDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => LocalizedStringDto)
  bio?: LocalizedStringDto;

  @ApiPropertyOptional({ type: [String], example: ['fr', 'en'] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  languagesSpoken?: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  acceptingNewPatients?: boolean;
}
