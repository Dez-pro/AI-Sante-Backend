import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import {
  SignedUrlInput,
  SignedUrlResult,
  StorageProvider,
  UploadInput,
  UploadResult,
} from '../storage.interface';

/**
 * Fournisseur de stockage local — pour DEV uniquement.
 * Les fichiers sont écrits dans ./uploads/{bucket}/{pathPrefix}/{uuid-fileName}.
 * Les "signed URLs" sont en réalité des liens vers /storage/local?key=...&sig=...&exp=...
 * (route HTTP côté backend qui vérifie HMAC + expiration).
 */
@Injectable()
export class LocalStorageProvider implements StorageProvider {
  private readonly logger = new Logger(LocalStorageProvider.name);
  private readonly baseDir: string;
  private readonly hmacSecret: string;
  private readonly appUrl: string;

  constructor(private readonly config: ConfigService) {
    this.baseDir = path.resolve(process.cwd(), 'uploads');
    this.hmacSecret =
      this.config.get<string>('jwt.accessSecret') ?? 'local-storage-fallback-secret';
    this.appUrl = this.config.get<string>('app.appUrl') ?? 'http://localhost:3000';
  }

  async upload(input: UploadInput): Promise<UploadResult> {
    const safeFileName = `${randomUUID()}-${input.fileName.replace(/[^\w.\-]/g, '_')}`;
    const relativePath = path
      .join(input.bucket, input.pathPrefix, safeFileName)
      .replace(/\\/g, '/');
    const absolutePath = path.join(this.baseDir, relativePath);

    await fs.mkdir(path.dirname(absolutePath), { recursive: true });
    await fs.writeFile(absolutePath, input.buffer);
    this.logger.debug(`stored ${relativePath} (${input.size} bytes)`);

    return { storageKey: relativePath };
  }

  async getSignedUrl(input: SignedUrlInput): Promise<SignedUrlResult> {
    const ttlSec = input.expiresInSeconds ?? 5 * 60;
    const expiresAt = new Date(Date.now() + ttlSec * 1000);
    const exp = Math.floor(expiresAt.getTime() / 1000);
    const sig = this.sign(input.storageKey, exp);
    const url =
      `${this.appUrl}/storage/local?key=${encodeURIComponent(input.storageKey)}` +
      `&exp=${exp}&sig=${sig}`;
    return { url, expiresAt };
  }

  async read(storageKey: string): Promise<{ buffer: Buffer }> {
    const { buffer } = await this.readFile(storageKey);
    return { buffer };
  }

  async delete(storageKey: string): Promise<void> {
    const absolutePath = path.join(this.baseDir, storageKey);
    try {
      await fs.unlink(absolutePath);
    } catch (err: any) {
      if (err?.code !== 'ENOENT') throw err;
    }
  }

  // ─── Internal: HMAC pour signed URL ────────────────────────
  sign(key: string, expUnixSec: number): string {
    return createHmac('sha256', this.hmacSecret)
      .update(`${key}|${expUnixSec}`)
      .digest('hex');
  }

  verifySignature(key: string, expUnixSec: number, sig: string): boolean {
    if (Date.now() / 1000 > expUnixSec) return false;
    const expected = this.sign(key, expUnixSec);
    return expected === sig;
  }

  async readFile(storageKey: string): Promise<{ buffer: Buffer; absolutePath: string }> {
    const absolutePath = path.join(this.baseDir, storageKey);
    try {
      const buffer = await fs.readFile(absolutePath);
      return { buffer, absolutePath };
    } catch {
      throw new NotFoundException({
        code: 'storage_file_not_found',
        message: 'Fichier introuvable.',
      });
    }
  }
}
