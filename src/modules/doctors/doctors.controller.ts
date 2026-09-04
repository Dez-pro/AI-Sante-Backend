import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  MaxFileSizeValidator,
  ParseFilePipe,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import {
  AuthenticatedUser,
  CurrentUser,
} from '@common/decorators/current-user.decorator';
import { Roles } from '@common/decorators/roles.decorator';
import { UserRole } from '@common/enums/role.enum';
import { DoctorProfileDto } from './dto/doctor-profile.dto';
import { UploadDoctorDocumentDto } from './dto/upload-document.dto';
import { DoctorsService } from './doctors.service';

@ApiTags('Doctors')
@ApiBearerAuth('bearerAuth')
@Roles(UserRole.MEDECIN)
@Controller('doctor')
export class DoctorsController {
  constructor(private readonly doctors: DoctorsService) {}

  @Get('profile')
  @ApiOperation({ summary: 'Profil pro du médecin courant.' })
  async getProfile(@CurrentUser() user: AuthenticatedUser) {
    const profile = await this.doctors.getByUserId(user.userId);
    return profile;
  }

  @Post('profile')
  @ApiOperation({ summary: 'Crée/met à jour le profil pro.' })
  async upsertProfile(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: DoctorProfileDto,
  ) {
    // S'assure que le profil existe (devrait toujours être le cas via register, mais filet de sécurité)
    await this.doctors.ensureProfile(user.userId, user.organizationId);
    return this.doctors.updateProfile(user.userId, dto);
  }

  @Post('profile/submit')
  @ApiOperation({
    summary: 'Soumet le profil pour validation (incomplete → pending).',
  })
  async submit(@CurrentUser() user: AuthenticatedUser) {
    const profile = await this.doctors.submitForReview(user.userId);
    return {
      doctorStatus: profile.doctorStatus,
      submittedAt: profile.submittedAt,
    };
  }

  @Get('documents')
  @ApiOperation({ summary: 'Liste mes documents.' })
  async listDocs(@CurrentUser() user: AuthenticatedUser) {
    return this.doctors.listDocuments(user.userId);
  }

  @Post('documents')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Upload d’un document justificatif (PDF/image).' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['type', 'file'],
      properties: {
        type: { type: 'string', enum: ['license', 'diploma', 'id_card', 'other'] },
        side: {
          type: 'string',
          enum: ['recto', 'verso'],
          description:
            "Pour une pièce d'identité photographiée uniquement (laisser vide pour PDF).",
        },
        file: { type: 'string', format: 'binary' },
      },
    },
  })
  @UseInterceptors(FileInterceptor('file'))
  async uploadDoc(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UploadDoctorDocumentDto,
    @UploadedFile(
      new ParseFilePipe({
        validators: [
          new MaxFileSizeValidator({ maxSize: 10 * 1024 * 1024 }),
        ],
      }),
    )
    file: Express.Multer.File,
  ) {
    return this.doctors.addDocument(
      user.userId,
      dto.type,
      {
        buffer: file.buffer,
        originalname: file.originalname,
        mimetype: file.mimetype,
        size: file.size,
      },
      dto.side ?? null,
    );
  }
}
