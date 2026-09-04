import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsMongoId, IsOptional } from 'class-validator';

export class SetReferringDoctorDto {
  @ApiPropertyOptional({
    description: 'ID du médecin à assigner. Laisser vide pour retirer l\'assignation.',
  })
  @IsOptional()
  @IsMongoId()
  doctorId?: string | null;
}
