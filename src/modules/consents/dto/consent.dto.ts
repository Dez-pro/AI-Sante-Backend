import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsBoolean, IsOptional, ValidateNested } from 'class-validator';

export class ConsentScopeDto {
  @ApiPropertyOptional() @IsOptional() @IsBoolean() rehabSessions?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() treatments?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() diseases?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() vrDetails?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() messages?: boolean;
}

export class GrantConsentDto {
  @ApiProperty({ type: ConsentScopeDto })
  @ValidateNested()
  @Type(() => ConsentScopeDto)
  scope!: ConsentScopeDto;
}
