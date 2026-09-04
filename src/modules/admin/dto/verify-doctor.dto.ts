import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsString, Length, ValidateIf } from 'class-validator';
import { DoctorStatus } from '@common/enums/role.enum';

export class VerifyDoctorDto {
  @ApiProperty({
    enum: [DoctorStatus.VERIFIED, DoctorStatus.REJECTED, DoctorStatus.SUSPENDED],
  })
  @IsEnum([
    DoctorStatus.VERIFIED,
    DoctorStatus.REJECTED,
    DoctorStatus.SUSPENDED,
  ] as DoctorStatus[])
  decision!: DoctorStatus.VERIFIED | DoctorStatus.REJECTED | DoctorStatus.SUSPENDED;

  @ApiPropertyOptional({
    description: 'Motif obligatoire en cas de rejet ou suspension.',
  })
  @ValidateIf((o: VerifyDoctorDto) =>
    o.decision === DoctorStatus.REJECTED || o.decision === DoctorStatus.SUSPENDED,
  )
  @IsString()
  @Length(5, 500)
  rejectionReason?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  rejectionReasonOptional?: string;
}
