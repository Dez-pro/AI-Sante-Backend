import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { MongooseModule } from '@nestjs/mongoose';
import { User, UserSchema } from '@modules/users/schemas/user.schema';
import { AudioTranscriptionService } from './audio-transcription.service';
import { MessagingController } from './messaging.controller';
import { MessagingGateway } from './messaging.gateway';
import { MessagingService } from './messaging.service';
import {
  MessageThread,
  MessageThreadSchema,
} from './schemas/message-thread.schema';
import { Message, MessageSchema } from './schemas/message.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: MessageThread.name, schema: MessageThreadSchema },
      { name: Message.name, schema: MessageSchema },
      { name: User.name, schema: UserSchema },
    ]),
    // JwtModule local pour la gateway (vérification du token de handshake).
    // Secret lu depuis ConfigService au moment de la vérif (pas de register
    // statique avec secret car la rotation est gérée dans TokensService).
    JwtModule.register({}),
  ],
  controllers: [MessagingController],
  providers: [MessagingService, AudioTranscriptionService, MessagingGateway],
  exports: [MessagingService, MessagingGateway],
})
export class MessagingModule {}
