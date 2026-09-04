import { Types } from 'mongoose';
import { MessagingService } from './messaging.service';
import {
  MessageTranscriptionStatus,
  MessageType,
} from './schemas/message.schema';

const createQuery = (value: unknown): any => {
  const query: any = {
    sort: jest.fn(),
    limit: jest.fn(),
    populate: jest.fn(),
    exec: jest.fn().mockResolvedValue(value),
  };
  query.sort.mockReturnValue(query);
  query.limit.mockReturnValue(query);
  query.populate.mockReturnValue(query);
  return query;
};

const createService = (
  threadModel: Record<string, unknown>,
  messageModel: Record<string, unknown> = {},
  overrides: Record<string, any> = {},
): MessagingService =>
  new MessagingService(
    threadModel as any,
    messageModel as any,
    {} as any,
    (overrides.notifications ?? { send: jest.fn() }) as any,
    (overrides.consents ?? { canDoctorSee: jest.fn().mockResolvedValue(true) }) as any,
    (overrides.audit ?? { log: jest.fn() }) as any,
    (overrides.plans ?? { isWithinLimit: jest.fn() }) as any,
    (overrides.storage ?? {}) as any,
    (overrides.transcription ?? {}) as any,
    (overrides.gateway ?? {
      emitNewMessage: jest.fn(),
      emitMessageUpdated: jest.fn(),
      emitThreadRead: jest.fn(),
      emitThreadUpdated: jest.fn(),
    }) as any,
  );

describe('MessagingService tenant bypass', () => {
  it('bypasses tenant scope when listing threads for a participant', async () => {
    const threadModel = {
      find: jest.fn().mockReturnValue(createQuery([])),
    };
    const userId = new Types.ObjectId();
    const service = createService(threadModel);

    await service.listThreads(userId);

    const [filter, projection, options] = threadModel.find.mock.calls[0];
    expect(String(filter.participantIds)).toBe(String(userId));
    expect(filter.isArchived).toBe(false);
    expect(projection).toBeNull();
    expect(options).toEqual({ bypassTenant: true });
  });

  it('bypasses tenant scope when reading messages from an authorized thread', async () => {
    const userId = new Types.ObjectId();
    const threadId = new Types.ObjectId();
    const thread = {
      _id: threadId,
      participantIds: [userId, new Types.ObjectId()],
    };
    const threadModel = {
      findOne: jest.fn().mockReturnValue(createQuery(thread)),
    };
    const messageModel = {
      find: jest.fn().mockReturnValue(createQuery([])),
    };
    const service = createService(threadModel, messageModel);

    await service.listMessages(String(threadId), userId);

    expect(threadModel.findOne.mock.calls[0][2]).toEqual({
      bypassTenant: true,
    });
    expect(messageModel.find.mock.calls[0][2]).toEqual({
      bypassTenant: true,
    });
  });

  it('stores voice messages privately and updates the thread preview', async () => {
    const userId = new Types.ObjectId();
    const otherUserId = new Types.ObjectId();
    const threadId = new Types.ObjectId();
    const messageId = new Types.ObjectId();
    const thread: any = {
      _id: threadId,
      participantIds: [userId, otherUserId],
      unreadCount: {} as Record<string, number>,
      markModified: jest.fn(),
      save: jest.fn().mockResolvedValue(undefined),
    };
    const threadModel = {
      findOne: jest.fn().mockReturnValue(createQuery(thread)),
    };
    const messageModel = {
      create: jest.fn().mockResolvedValue({
        _id: messageId,
        type: MessageType.VOICE,
        voice: {
          storageKey: 'private/voice.webm',
          fileName: 'note.webm',
          mimeType: 'audio/webm',
          size: 42,
          durationSeconds: 12,
        },
        toObject: jest.fn().mockReturnValue({
          _id: messageId,
          type: MessageType.VOICE,
          voice: {
            storageKey: 'private/voice.webm',
            fileName: 'note.webm',
            mimeType: 'audio/webm',
            size: 42,
            durationSeconds: 12,
          },
        }),
      }),
    };
    const storage = {
      upload: jest.fn().mockResolvedValue({ storageKey: 'private/voice.webm' }),
      delete: jest.fn(),
    };
    const service = createService(threadModel, messageModel, { storage });

    const result = await service.sendVoice(
      String(threadId),
      userId,
      {
        buffer: Buffer.from('voice'),
        originalname: 'note.webm',
        mimetype: 'audio/webm',
        size: 42,
      },
      12,
    );

    expect(storage.upload).toHaveBeenCalledWith(
      expect.objectContaining({
        bucket: 'private',
        mimeType: 'audio/webm',
        pathPrefix: `message-voices/${threadId}/${userId}`,
      }),
    );
    expect(messageModel.create).toHaveBeenCalledWith(
      expect.objectContaining({
        type: MessageType.VOICE,
        content: '',
        voice: expect.objectContaining({
          storageKey: 'private/voice.webm',
          durationSeconds: 12,
        }),
      }),
    );
    expect(thread.lastMessagePreview).toBe('Message vocal (0:12)');
    expect(thread.unreadCount[String(otherUserId)]).toBe(1);
    expect((result as any).voice.storageKey).toBeUndefined();
  });

  it('transcribes a voice message on demand and stores the shared transcript', async () => {
    const userId = new Types.ObjectId();
    const otherUserId = new Types.ObjectId();
    const threadId = new Types.ObjectId();
    const messageId = new Types.ObjectId();
    const thread = {
      _id: threadId,
      participantIds: [userId, otherUserId],
    };
    const message = {
      _id: messageId,
      type: MessageType.VOICE,
      voice: {
        storageKey: 'private/voice.webm',
        fileName: 'note.webm',
        mimeType: 'audio/webm',
      },
      markModified: jest.fn(),
      save: jest.fn().mockResolvedValue(undefined),
    };
    const threadModel = {
      findOne: jest.fn().mockReturnValue(createQuery(thread)),
    };
    const messageModel = {
      findOne: jest.fn().mockReturnValue(createQuery(message)),
    };
    const storage = {
      read: jest.fn().mockResolvedValue({ buffer: Buffer.from('voice') }),
    };
    const transcription = {
      transcribe: jest.fn().mockResolvedValue({
        text: 'Bonjour docteur',
        provider: 'openai',
        model: 'gpt-4o-mini-transcribe',
        language: 'fr',
      }),
    };
    const service = createService(threadModel, messageModel, {
      storage,
      transcription,
    });

    const result = await service.transcribeVoice(
      String(threadId),
      String(messageId),
      userId,
    );

    expect(storage.read).toHaveBeenCalledWith('private/voice.webm');
    expect(transcription.transcribe).toHaveBeenCalledWith({
      buffer: expect.any(Buffer),
      fileName: 'note.webm',
      mimeType: 'audio/webm',
    });
    expect(result).toMatchObject({
      status: MessageTranscriptionStatus.COMPLETED,
      text: 'Bonjour docteur',
      provider: 'openai',
      model: 'gpt-4o-mini-transcribe',
    });
    expect(message.save).toHaveBeenCalledTimes(2);
  });

  it('allows the sender to edit a text message during the 10 minute window', async () => {
    const userId = new Types.ObjectId();
    const otherUserId = new Types.ObjectId();
    const threadId = new Types.ObjectId();
    const messageId = new Types.ObjectId();
    const sentAt = new Date(Date.now() - 60_000);
    const thread: any = {
      _id: threadId,
      participantIds: [userId, otherUserId],
      lastMessagePreview: 'Ancien message',
      save: jest.fn().mockResolvedValue(undefined),
    };
    const message: any = {
      _id: messageId,
      threadId,
      senderId: userId,
      type: MessageType.TEXT,
      content: 'Ancien message',
      sentAt,
      deletedAt: null,
      save: jest.fn().mockResolvedValue(undefined),
      toObject: jest.fn(() => ({
        _id: messageId,
        threadId,
        senderId: userId,
        type: MessageType.TEXT,
        content: message.content,
        sentAt,
        editedAt: message.editedAt,
      })),
    };
    const threadModel = {
      findOne: jest.fn().mockReturnValue(createQuery(thread)),
    };
    const messageModel = {
      findOne: jest
        .fn()
        .mockReturnValueOnce(createQuery(message))
        .mockReturnValueOnce(createQuery(message)),
    };
    const gateway = {
      emitNewMessage: jest.fn(),
      emitMessageUpdated: jest.fn(),
      emitThreadRead: jest.fn(),
      emitThreadUpdated: jest.fn(),
    };
    const audit = { log: jest.fn() };
    const service = createService(threadModel, messageModel, { gateway, audit });

    const result = await service.editTextMessage(
      String(threadId),
      String(messageId),
      userId,
      'Message corrige',
    );

    expect(message.content).toBe('Message corrige');
    expect(message.editedAt).toBeInstanceOf(Date);
    expect(message.save).toHaveBeenCalledTimes(1);
    expect(thread.lastMessagePreview).toBe('Message corrige');
    expect(thread.save).toHaveBeenCalledTimes(1);
    expect(gateway.emitMessageUpdated).toHaveBeenCalledWith(
      [String(userId), String(otherUserId)],
      { threadId: String(threadId), messageId: String(messageId) },
    );
    expect(gateway.emitThreadUpdated).toHaveBeenCalledWith(
      [String(userId), String(otherUserId)],
      { threadId: String(threadId) },
    );
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'message.edit' }),
    );
    expect(result).toMatchObject({ content: 'Message corrige' });
  });

  it('rejects text message edits after 10 minutes', async () => {
    const userId = new Types.ObjectId();
    const threadId = new Types.ObjectId();
    const messageId = new Types.ObjectId();
    const thread = {
      _id: threadId,
      participantIds: [userId, new Types.ObjectId()],
    };
    const message = {
      _id: messageId,
      threadId,
      senderId: userId,
      type: MessageType.TEXT,
      content: 'Trop tard',
      sentAt: new Date(Date.now() - 11 * 60_000),
      deletedAt: null,
      save: jest.fn(),
    };
    const threadModel = {
      findOne: jest.fn().mockReturnValue(createQuery(thread)),
    };
    const messageModel = {
      findOne: jest.fn().mockReturnValue(createQuery(message)),
    };
    const service = createService(threadModel, messageModel);

    await expect(
      service.editTextMessage(
        String(threadId),
        String(messageId),
        userId,
        'Nouvelle version',
      ),
    ).rejects.toMatchObject({
      response: expect.objectContaining({
        code: 'message_edit_window_expired',
      }),
    });
    expect(message.save).not.toHaveBeenCalled();
  });
});
