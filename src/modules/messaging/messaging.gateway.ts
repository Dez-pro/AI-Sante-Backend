import { Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { InjectModel } from '@nestjs/mongoose';
import {
  ConnectedSocket,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Model, Types } from 'mongoose';
import { Server, Socket } from 'socket.io';
import {
  MessageThread,
  MessageThreadDocument,
} from './schemas/message-thread.schema';

interface JwtPayload {
  sub: string;
  role?: string;
  organizationId?: string;
}

/**
 * Gateway WebSocket de la messagerie.
 *
 * Authentification : JWT envoyé via `socket.handshake.auth.token`.
 * Sur connexion réussie, le socket rejoint un room `user-<userId>` qui
 * permet d'émettre des évènements ciblés sur tous les onglets/devices d'un
 * utilisateur sans broadcast global.
 *
 * Events émis (server → client) :
 *   - `message.new`     : nouveau message reçu (pour invalider la query)
 *   - `message.updated` : message texte modifie
 *   - `thread.read`     : un message a été lu par le destinataire
 *   - `thread.updated`  : meta du thread modifiée (last message, unread...)
 *   - `typing`          : l'autre participant est en train d'ecrire
 */
@WebSocketGateway({
  namespace: '/messaging',
  cors: { origin: true, credentials: true },
})
export class MessagingGateway
  implements OnGatewayConnection, OnGatewayDisconnect, OnModuleInit
{
  private readonly logger = new Logger(MessagingGateway.name);

  @WebSocketServer()
  server!: Server;

  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    @InjectModel(MessageThread.name)
    private readonly threadModel: Model<MessageThreadDocument>,
  ) {}

  onModuleInit(): void {
    this.logger.log('MessagingGateway prêt — namespace /messaging');
  }

  async handleConnection(socket: Socket): Promise<void> {
    try {
      const token = this.extractToken(socket);
      if (!token) {
        socket.emit('error', { code: 'missing_token' });
        socket.disconnect(true);
        return;
      }
      const payload = await this.jwt.verifyAsync<JwtPayload>(token, {
        secret: this.config.getOrThrow<string>('jwt.accessSecret'),
      });
      if (!payload?.sub) {
        socket.emit('error', { code: 'invalid_token' });
        socket.disconnect(true);
        return;
      }
      socket.data.userId = payload.sub;
      socket.data.role = payload.role;
      await socket.join(this.userRoom(payload.sub));
      this.logger.debug?.(
        `connect socket=${socket.id} user=${payload.sub} role=${payload.role ?? '?'}`,
      );
      socket.emit('connected', { userId: payload.sub });
    } catch (err) {
      this.logger.warn(
        `socket auth fail: ${err instanceof Error ? err.message : String(err)}`,
      );
      socket.emit('error', { code: 'unauthorized' });
      socket.disconnect(true);
    }
  }

  handleDisconnect(socket: Socket): void {
    if (socket.data?.userId) {
      this.logger.debug?.(
        `disconnect socket=${socket.id} user=${socket.data.userId}`,
      );
    }
  }

  /**
   * Indicateur "en train d'écrire" — relayé en temps réel sans persistance DB.
   * Le client envoie `typing` avec `{ threadId, typing: boolean, recipientId }`,
   * le serveur ré-émet uniquement vers le destinataire.
   */
  @SubscribeMessage('typing')
  async handleTyping(
    @ConnectedSocket() socket: Socket,
    payload: { threadId?: string; recipientId?: string; typing?: boolean },
  ): Promise<void> {
    const senderUserId = String(socket.data?.userId ?? '');
    if (!payload?.threadId || !senderUserId) return;
    if (!Types.ObjectId.isValid(senderUserId)) return;
    if (!Types.ObjectId.isValid(payload.threadId)) return;

    const thread = (await this.threadModel
      .findOne(
        { _id: payload.threadId, participantIds: senderUserId },
        { participantIds: 1 },
        { bypassTenant: true } as any,
      )
      .lean()
      .exec()) as Pick<MessageThread, 'participantIds'> | null;
    if (!thread) return;

    const recipientUserId = thread.participantIds
      .map((participantId) => String(participantId))
      .find((participantId) => participantId !== senderUserId);
    if (!recipientUserId) return;

    if (payload.recipientId && payload.recipientId !== recipientUserId) return;

    this.server.to(this.userRoom(recipientUserId)).emit('typing', {
      threadId: payload.threadId,
      userId: senderUserId,
      typing: Boolean(payload.typing),
    });
  }

  // ─── API publique appelée par MessagingService ──────────────

  emitNewMessage(
    recipientUserId: string,
    payload: { threadId: string; messageId: string },
  ): void {
    this.server.to(this.userRoom(recipientUserId)).emit('message.new', payload);
  }

  emitMessageUpdated(
    userIds: Array<string>,
    payload: { threadId: string; messageId: string },
  ): void {
    for (const uid of userIds) {
      this.server.to(this.userRoom(uid)).emit('message.updated', payload);
    }
  }

  emitThreadRead(
    senderUserId: string,
    payload: { threadId: string; byUserId: string },
  ): void {
    this.server.to(this.userRoom(senderUserId)).emit('thread.read', payload);
  }

  emitThreadUpdated(
    userIds: Array<string>,
    payload: { threadId: string },
  ): void {
    for (const uid of userIds) {
      this.server.to(this.userRoom(uid)).emit('thread.updated', payload);
    }
  }

  private userRoom(userId: string): string {
    return `user-${userId}`;
  }

  private extractToken(socket: Socket): string | null {
    const fromAuth = (socket.handshake.auth as { token?: string } | undefined)
      ?.token;
    if (typeof fromAuth === 'string' && fromAuth.length > 0) return fromAuth;
    const authHeader =
      (socket.handshake.headers.authorization as string | undefined) ?? '';
    if (authHeader.toLowerCase().startsWith('bearer ')) {
      return authHeader.slice(7).trim();
    }
    return null;
  }
}
