import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { getRequestContext } from '@common/context/request-context';
import { UserRole } from '@common/enums/role.enum';
import { AuditService } from '@modules/audit/audit.service';
import { ConsentsService } from '@modules/consents/consents.service';
import { NotificationsService } from '@modules/notifications/notifications.service';
import { PlansService } from '@modules/plans/plans.service';
import {
  NotificationChannel,
  NotificationSeverity,
} from '@modules/notifications/schemas/notification.schema';
import {
  STORAGE_PROVIDER,
  StorageProvider,
} from '@modules/storage/storage.interface';
import { User, UserDocument } from '@modules/users/schemas/user.schema';
import { AudioTranscriptionService } from './audio-transcription.service';
import { MessagingGateway } from './messaging.gateway';
import {
  Message,
  MessageDocument,
  MessageTranscriptionStatus,
  MessageType,
} from './schemas/message.schema';
import {
  MessageThread,
  MessageThreadDocument,
} from './schemas/message-thread.schema';

const ALLOWED_VOICE_MIME_TYPES = new Set([
  'audio/mpeg',
  'audio/mp3',
  'audio/mp4',
  'audio/x-m4a',
  'audio/wav',
  'audio/x-wav',
  'audio/webm',
]);
const MAX_VOICE_BYTES = 15 * 1024 * 1024;
const MAX_VOICE_DURATION_SECONDS = 600;
const MESSAGE_EDIT_WINDOW_MS = 10 * 60 * 1000;

function normalizeAudioMimeType(mimeType: string): string {
  return mimeType.split(';')[0]?.trim().toLowerCase() || mimeType;
}

interface VoiceUploadInput {
  buffer: Buffer;
  originalname: string;
  mimetype: string;
  size: number;
}

interface SendContext {
  thread: MessageThreadDocument;
  otherUserId?: Types.ObjectId;
}

@Injectable()
export class MessagingService {
  constructor(
    @InjectModel(MessageThread.name)
    private readonly threadModel: Model<MessageThreadDocument>,
    @InjectModel(Message.name)
    private readonly messageModel: Model<MessageDocument>,
    @InjectModel(User.name)
    private readonly userModel: Model<UserDocument>,
    private readonly notifications: NotificationsService,
    private readonly consents: ConsentsService,
    private readonly audit: AuditService,
    private readonly plans: PlansService,
    @Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider,
    private readonly transcription: AudioTranscriptionService,
    private readonly gateway: MessagingGateway,
  ) {}

  async listThreads(userId: string | Types.ObjectId) {
    const userIdObj = new Types.ObjectId(String(userId));
    return this.threadModel
      .find(
        { participantIds: userIdObj, isArchived: false },
        null,
        { bypassTenant: true } as any,
      )
      .sort({ lastMessageAt: -1 })
      .populate('participantIds', 'firstName lastName role avatarUrl')
      .exec();
  }

  async getOrCreateThread(
    currentUserId: string | Types.ObjectId,
    currentUserRole: UserRole | string,
    recipientId: string,
  ): Promise<MessageThreadDocument> {
    if (String(currentUserId) === recipientId) {
      throw new ForbiddenException({
        code: 'self_messaging_forbidden',
        message: 'Vous ne pouvez pas vous envoyer un message a vous-meme.',
      });
    }

    const recipient = await this.userModel.findById(recipientId).lean();
    if (!recipient) {
      throw new NotFoundException({
        code: 'recipient_not_found',
        message: 'Destinataire introuvable.',
      });
    }

    const isPatientToDoctor =
      currentUserRole === UserRole.PATIENT && recipient.role === UserRole.MEDECIN;
    const isDoctorToPatient =
      currentUserRole === UserRole.MEDECIN && recipient.role === UserRole.PATIENT;
    if (!isPatientToDoctor && !isDoctorToPatient) {
      throw new ForbiddenException({
        code: 'messaging_pair_not_allowed',
        message:
          'La messagerie est ouverte uniquement entre un patient et un medecin.',
      });
    }

    const patientId = isPatientToDoctor ? currentUserId : recipientId;
    const doctorId = isPatientToDoctor ? recipientId : currentUserId;
    const allowed = await this.consents.canDoctorSee(
      doctorId,
      patientId,
      'messages',
    );
    if (!allowed) {
      throw new ForbiddenException({
        code: 'messaging_consent_required',
        message: isPatientToDoctor
          ? 'Vous devez activer le partage Messagerie avec ce medecin avant de lui ecrire.'
          : 'Ce patient n a pas active le partage Messagerie avec vous.',
      });
    }

    const recipientUser = await this.userModel
      .findById(recipientId)
      .select('organizationId')
      .lean();
    const currentOrgId = (await this.userModel
      .findById(currentUserId)
      .select('organizationId')
      .lean())?.organizationId;
    if (currentOrgId) {
      const senderHasFeature = await this.plans.canAccess(currentOrgId, 'messaging');
      if (!senderHasFeature) {
        throw new ForbiddenException({
          code: 'plan_feature_required',
          message:
            'La messagerie necessite un plan Premium. Mettez a niveau votre compte.',
          details: [{ code: 'feature_messaging', field: 'plan' }],
        });
      }
    }
    if (recipientUser?.organizationId) {
      const recipientHasFeature = await this.plans.canAccess(
        recipientUser.organizationId,
        'messaging',
      );
      if (!recipientHasFeature) {
        throw new ForbiddenException({
          code: 'recipient_plan_feature_missing',
          message: "Le destinataire n'a pas de plan permettant la messagerie.",
        });
      }
    }

    const a = new Types.ObjectId(String(currentUserId));
    const b = new Types.ObjectId(recipientId);
    const existing = (await this.threadModel
      .findOne(
        { participantIds: { $all: [a, b] } },
        null,
        { bypassTenant: true } as any,
      )
      .exec()) as MessageThreadDocument | null;
    if (existing) return existing;

    return this.threadModel.create({
      participantIds: [a, b],
      lastMessageAt: new Date(),
      lastMessagePreview: '',
      unreadCount: { [String(a)]: 0, [String(b)]: 0 },
      isArchived: false,
    });
  }

  async listMessages(
    threadId: string,
    userId: string | Types.ObjectId,
    options: { before?: string; limit?: number } = {},
  ) {
    await this.findThreadForParticipant(threadId, userId);
    const filter: any = {
      threadId: new Types.ObjectId(String(threadId)),
      deletedAt: null,
    };
    if (options.before) filter.sentAt = { $lt: new Date(options.before) };
    const messages = await this.messageModel
      .find(filter, null, { bypassTenant: true } as any)
      .sort({ sentAt: -1 })
      .limit(options.limit ?? 50)
      .exec();
    return messages.map((message) =>
      this.toClientMessage(message as MessageDocument),
    );
  }

  async send(
    threadId: string,
    userId: string | Types.ObjectId,
    content: string,
  ): Promise<MessageDocument> {
    const { thread, otherUserId } = await this.prepareSend(threadId, userId);
    const message = await this.messageModel.create({
      threadId: thread._id,
      senderId: new Types.ObjectId(String(userId)),
      type: MessageType.TEXT,
      content,
      readBy: { [String(userId)]: new Date() },
    });

    await this.updateThreadAfterSend(thread, userId, content.slice(0, 100));
    await this.notifyRecipient(thread, message, otherUserId, content.slice(0, 140));
    this.emitMessageEvents(thread, message);

    await this.audit.log({
      action: 'message.send',
      targetType: 'message',
      targetId: message._id as Types.ObjectId,
      payload: {
        threadId: String(thread._id),
        contentLength: content.length,
      },
    });

    return message;
  }

  async editTextMessage(
    threadId: string,
    messageId: string,
    userId: string | Types.ObjectId,
    content: string,
  ): Promise<Record<string, unknown>> {
    const nextContent = content.trim();
    if (!nextContent) {
      throw new BadRequestException({
        code: 'message_empty',
        message: 'Le message ne peut pas etre vide.',
      });
    }

    const thread = await this.findThreadForParticipant(threadId, userId);
    const message = (await this.messageModel
      .findOne(
        {
          _id: messageId,
          threadId: thread._id,
          deletedAt: null,
        },
        null,
        { bypassTenant: true } as any,
      )
      .exec()) as MessageDocument | null;
    if (!message) {
      throw new NotFoundException({
        code: 'message_not_found',
        message: 'Message introuvable.',
      });
    }
    if (String(message.senderId) !== String(userId)) {
      throw new ForbiddenException({
        code: 'message_edit_forbidden',
        message: 'Vous ne pouvez modifier que vos propres messages.',
      });
    }
    if (message.type !== MessageType.TEXT) {
      throw new BadRequestException({
        code: 'message_edit_text_only',
        message: 'Seuls les messages texte peuvent etre modifies.',
      });
    }

    const sentAt = new Date((message as any).sentAt ?? Date.now());
    if (Date.now() - sentAt.getTime() > MESSAGE_EDIT_WINDOW_MS) {
      throw new ForbiddenException({
        code: 'message_edit_window_expired',
        message: 'Un message ne peut etre modifie que dans les 10 minutes.',
      });
    }

    const previousLength = message.content?.length ?? 0;
    message.content = nextContent;
    message.editedAt = new Date();
    await message.save();

    await this.updateThreadPreviewIfLatest(thread, message);
    this.emitMessageUpdated(thread, message);

    await this.audit.log({
      action: 'message.edit',
      targetType: 'message',
      targetId: message._id as Types.ObjectId,
      payload: {
        threadId: String(thread._id),
        previousLength,
        contentLength: nextContent.length,
      },
    });

    return this.toClientMessage(message);
  }

  async sendVoice(
    threadId: string,
    userId: string | Types.ObjectId,
    file: VoiceUploadInput,
    durationSeconds = 0,
  ): Promise<Record<string, unknown>> {
    this.validateVoiceFile(file, durationSeconds);
    const mimeType = normalizeAudioMimeType(file.mimetype);
    const { thread, otherUserId } = await this.prepareSend(threadId, userId);

    const uploaded = await this.storage.upload({
      buffer: file.buffer,
      fileName: file.originalname,
      mimeType,
      size: file.size,
      bucket: 'private',
      pathPrefix: `message-voices/${thread._id}/${userId}`,
    });

    try {
      const message = await this.messageModel.create({
        threadId: thread._id,
        senderId: new Types.ObjectId(String(userId)),
        type: MessageType.VOICE,
        content: '',
        voice: {
          storageKey: uploaded.storageKey,
          fileName: file.originalname,
          mimeType,
          size: file.size,
          durationSeconds,
        },
        readBy: { [String(userId)]: new Date() },
      });

      const preview = durationSeconds
        ? `Message vocal (${this.formatDuration(durationSeconds)})`
        : 'Message vocal';
      await this.updateThreadAfterSend(thread, userId, preview);
      await this.notifyRecipient(thread, message, otherUserId, preview);
      this.emitMessageEvents(thread, message);

      await this.audit.log({
        action: 'message.voice.send',
        targetType: 'message',
        targetId: message._id as Types.ObjectId,
        payload: {
          threadId: String(thread._id),
          size: file.size,
          mimeType: file.mimetype,
          durationSeconds,
        },
      });

      return this.toClientMessage(message);
    } catch (err) {
      await this.storage.delete(uploaded.storageKey).catch(() => undefined);
      throw err;
    }
  }

  async getVoiceSignedUrl(
    threadId: string,
    messageId: string,
    userId: string | Types.ObjectId,
  ) {
    const message = await this.findVoiceMessageForParticipant(
      threadId,
      messageId,
      userId,
    );
    return this.storage.getSignedUrl({
      storageKey: message.voice!.storageKey,
      expiresInSeconds: 5 * 60,
    });
  }

  async transcribeVoice(
    threadId: string,
    messageId: string,
    userId: string | Types.ObjectId,
  ) {
    const message = await this.findVoiceMessageForParticipant(
      threadId,
      messageId,
      userId,
    );
    if (message.transcription?.status === MessageTranscriptionStatus.COMPLETED) {
      return this.toTranscriptionResponse(message.transcription);
    }

    const requestedAt = new Date();
    message.transcription = {
      status: MessageTranscriptionStatus.PENDING,
      requestedBy: new Types.ObjectId(String(userId)),
      requestedAt,
    } as any;
    message.markModified('transcription');
    await message.save();

    try {
      const { buffer } = await this.storage.read(message.voice!.storageKey);
      const result = await this.transcription.transcribe({
        buffer,
        fileName: message.voice!.fileName,
        mimeType: message.voice!.mimeType,
      });
      message.transcription = {
        status: MessageTranscriptionStatus.COMPLETED,
        text: result.text,
        language: result.language ?? null,
        provider: result.provider,
        model: result.model,
        requestedBy: new Types.ObjectId(String(userId)),
        requestedAt,
        completedAt: new Date(),
      } as any;
      message.markModified('transcription');
      await message.save();

      await this.audit.log({
        action: 'message.voice.transcribe',
        targetType: 'message',
        targetId: message._id as Types.ObjectId,
        payload: {
          threadId,
          provider: result.provider,
          model: result.model,
          textLength: result.text.length,
        },
      });

      return this.toTranscriptionResponse(message.transcription);
    } catch (err) {
      message.transcription = {
        status: MessageTranscriptionStatus.FAILED,
        requestedBy: new Types.ObjectId(String(userId)),
        requestedAt,
        completedAt: new Date(),
        errorCode:
          err instanceof HttpException
            ? ((err.getResponse() as any)?.code ?? 'transcription_failed')
            : 'transcription_failed',
      } as any;
      message.markModified('transcription');
      await message.save();
      throw err;
    }
  }

  async markThreadRead(
    threadId: string,
    userId: string | Types.ObjectId,
  ): Promise<void> {
    const thread = await this.findThreadForParticipant(threadId, userId);
    const unread = { ...(thread.unreadCount ?? {}) };
    unread[String(userId)] = 0;
    thread.unreadCount = unread;
    thread.markModified('unreadCount');
    await thread.save();

    await this.messageModel.updateMany(
      {
        threadId: thread._id,
        [`readBy.${String(userId)}`]: { $exists: false },
      },
      { $set: { [`readBy.${String(userId)}`]: new Date() } },
      { bypassTenant: true } as any,
    );

    // Notifie l'autre participant (expéditeur) que ses messages ont été lus
    const otherUserId = thread.participantIds.find(
      (p) => String(p) !== String(userId),
    );
    if (otherUserId) {
      this.gateway.emitThreadRead(String(otherUserId), {
        threadId: String(thread._id),
        byUserId: String(userId),
      });
    }
    // Refresh de la liste threads pour tous les participants (badge à 0)
    const participantIds = thread.participantIds.map((p) => String(p));
    this.gateway.emitThreadUpdated(participantIds, {
      threadId: String(thread._id),
    });
  }

  /**
   * Émet les events WebSocket pour un nouveau message :
   * - `message.new` aux participants → invalidation des messages du thread
   * - `thread.updated` à tous les participants → refresh de la liste threads
   */
  private emitMessageEvents(
    thread: MessageThreadDocument,
    message: MessageDocument,
  ): void {
    const threadId = String(thread._id);
    const messageId = String(message._id);
    const participantIds = thread.participantIds.map((p) => String(p));
    for (const participantId of participantIds) {
      this.gateway.emitNewMessage(participantId, { threadId, messageId });
    }
    this.gateway.emitThreadUpdated(participantIds, { threadId });
  }

  private emitMessageUpdated(
    thread: MessageThreadDocument,
    message: MessageDocument,
  ): void {
    const threadId = String(thread._id);
    const messageId = String(message._id);
    const participantIds = thread.participantIds.map((p) => String(p));
    this.gateway.emitMessageUpdated(participantIds, { threadId, messageId });
    this.gateway.emitThreadUpdated(participantIds, { threadId });
  }

  private async prepareSend(
    threadId: string,
    userId: string | Types.ObjectId,
  ): Promise<SendContext> {
    const thread = await this.findThreadForParticipant(threadId, userId);
    const otherUserId = thread.participantIds.find(
      (p) => String(p) !== String(userId),
    );

    if (otherUserId) {
      const ctx = getRequestContext();
      const role = ctx?.role;
      const patientId = role === UserRole.PATIENT ? userId : otherUserId;
      const doctorId = role === UserRole.PATIENT ? otherUserId : userId;
      const ok = await this.consents.canDoctorSee(doctorId, patientId, 'messages');
      if (!ok) {
        throw new ForbiddenException({
          code: 'messaging_consent_revoked',
          message:
            'Le partage Messagerie a ete revoque. Cette conversation est suspendue.',
        });
      }
    }

    const orgId = getRequestContext()?.organizationId;
    if (orgId) {
      const monthStart = new Date();
      monthStart.setDate(1);
      monthStart.setHours(0, 0, 0, 0);
      const sentThisMonth = await this.messageModel.countDocuments(
        {
          senderId: new Types.ObjectId(String(userId)),
          sentAt: { $gte: monthStart },
        },
        { bypassTenant: true } as any,
      );
      const quota = await this.plans.isWithinLimit(
        orgId,
        'maxMessagesPerMonth',
        sentThisMonth,
      );
      if (!quota.ok) {
        throw new HttpException(
          {
            statusCode: HttpStatus.TOO_MANY_REQUESTS,
            code: 'messaging_quota_exceeded',
            message: `Vous avez atteint votre limite de ${quota.limit} messages ce mois-ci.`,
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    }

    return { thread, otherUserId };
  }

  private async findThreadForParticipant(
    threadId: string,
    userId: string | Types.ObjectId,
  ): Promise<MessageThreadDocument> {
    const thread = (await this.threadModel
      .findOne({ _id: threadId }, null, { bypassTenant: true } as any)
      .exec()) as MessageThreadDocument | null;
    if (!thread || !this.isParticipant(thread, userId)) {
      throw new NotFoundException({
        code: 'thread_not_found',
        message: 'Conversation introuvable.',
      });
    }
    return thread;
  }

  private async findVoiceMessageForParticipant(
    threadId: string,
    messageId: string,
    userId: string | Types.ObjectId,
  ): Promise<MessageDocument> {
    const thread = await this.findThreadForParticipant(threadId, userId);
    const message = (await this.messageModel
      .findOne(
        {
          _id: messageId,
          threadId: thread._id,
          deletedAt: null,
        },
        null,
        { bypassTenant: true } as any,
      )
      .exec()) as MessageDocument | null;
    if (
      !message ||
      message.type !== MessageType.VOICE ||
      !message.voice?.storageKey
    ) {
      throw new NotFoundException({
        code: 'voice_message_not_found',
        message: 'Message vocal introuvable.',
      });
    }
    return message;
  }

  private async updateThreadAfterSend(
    thread: MessageThreadDocument,
    userId: string | Types.ObjectId,
    preview: string,
  ): Promise<void> {
    thread.lastMessageAt = new Date();
    thread.lastMessagePreview = preview.slice(0, 100);
    const unread = { ...(thread.unreadCount ?? {}) };
    for (const pid of thread.participantIds) {
      if (String(pid) !== String(userId)) {
        unread[String(pid)] = (unread[String(pid)] ?? 0) + 1;
      }
    }
    thread.unreadCount = unread;
    thread.markModified('unreadCount');
    await thread.save();
  }

  private async updateThreadPreviewIfLatest(
    thread: MessageThreadDocument,
    message: MessageDocument,
  ): Promise<void> {
    const latest = (await this.messageModel
      .findOne(
        { threadId: thread._id, deletedAt: null },
        null,
        { bypassTenant: true } as any,
      )
      .sort({ sentAt: -1 })
      .exec()) as MessageDocument | null;
    if (!latest || String(latest._id) !== String(message._id)) return;

    thread.lastMessagePreview = message.content.slice(0, 100);
    await thread.save();
  }

  private async notifyRecipient(
    thread: MessageThreadDocument,
    message: MessageDocument,
    otherUserId: Types.ObjectId | undefined,
    body: string,
  ): Promise<void> {
    if (!otherUserId) return;
    await this.notifications.send({
      userId: otherUserId,
      type: 'messaging.new_message',
      severity: NotificationSeverity.INFO,
      channels: [NotificationChannel.IN_APP, NotificationChannel.PUSH],
      title: { fr: 'Nouveau message' },
      body: { fr: body },
      data: {
        threadId: String(thread._id),
        messageId: String(message._id),
      },
    });
  }

  private validateVoiceFile(file: VoiceUploadInput, durationSeconds: number): void {
    const mimeType = normalizeAudioMimeType(file.mimetype);
    if (!ALLOWED_VOICE_MIME_TYPES.has(mimeType)) {
      throw new BadRequestException({
        code: 'invalid_voice_type',
        message: 'Type audio non supporte.',
      });
    }
    if (file.size > MAX_VOICE_BYTES) {
      throw new BadRequestException({
        code: 'voice_file_too_large',
        message: 'Message vocal trop volumineux.',
      });
    }
    if (durationSeconds < 0 || durationSeconds > MAX_VOICE_DURATION_SECONDS) {
      throw new BadRequestException({
        code: 'voice_duration_invalid',
        message: 'Duree du message vocal invalide.',
      });
    }
  }

  private formatDuration(totalSeconds: number): string {
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${minutes}:${String(seconds).padStart(2, '0')}`;
  }

  private toClientMessage(message: MessageDocument) {
    const obj =
      typeof (message as any).toObject === 'function'
        ? (message as any).toObject()
        : { ...(message as any) };
    if (obj.voice) {
      delete obj.voice.storageKey;
    }
    delete obj.transcription;
    if (Array.isArray(obj.attachments)) {
      obj.attachments = obj.attachments.map((attachment: any) => {
        const { storageKey: _storageKey, ...safeAttachment } = attachment;
        return safeAttachment;
      });
    }
    return obj;
  }

  private toTranscriptionResponse(transcription: any) {
    return {
      status: transcription.status,
      text: transcription.text ?? null,
      language: transcription.language ?? null,
      provider: transcription.provider ?? null,
      model: transcription.model ?? null,
      completedAt: transcription.completedAt ?? null,
    };
  }

  private isParticipant(
    thread: MessageThreadDocument,
    userId: string | Types.ObjectId,
  ): boolean {
    return thread.participantIds.some((p) => String(p) === String(userId));
  }
}
