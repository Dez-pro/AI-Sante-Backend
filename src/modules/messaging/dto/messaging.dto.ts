import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsMongoId, IsOptional, IsString, Length, Max, Min } from 'class-validator';

export class CreateThreadDto {
  @ApiProperty()
  @IsMongoId()
  recipientId!: string;
}

export class SendMessageDto {
  @ApiProperty()
  @IsString()
  @Length(1, 4000)
  content!: string;
}

export class EditMessageDto {
  @ApiProperty()
  @IsString()
  @Length(1, 4000)
  content!: string;
}

export class SendVoiceMessageDto {
  @ApiProperty({
    required: false,
    description: 'Duree du vocal en secondes, fournie par le client si disponible.',
    minimum: 1,
    maximum: 600,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(600)
  durationSeconds?: number;
}
