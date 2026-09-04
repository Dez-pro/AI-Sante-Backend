export interface UploadInput {
  buffer: Buffer;
  fileName: string;
  mimeType: string;
  size: number;
  /** Logical bucket : 'private' (R2 privé, signed URL) ou 'public' (R2/Cloudinary, URL directe) */
  bucket: 'private' | 'public';
  /** Sous-chemin logique, ex: 'doctor-documents/{userId}/license' */
  pathPrefix: string;
}

export interface UploadResult {
  /** Clé interne (stockée en DB). Ne jamais exposer directement à un client. */
  storageKey: string;
  /** URL publique directe (uniquement pour le bucket 'public'). */
  publicUrl?: string;
}

export interface SignedUrlInput {
  storageKey: string;
  /** Durée de validité en secondes. Défaut 5 min. */
  expiresInSeconds?: number;
}

export interface SignedUrlResult {
  url: string;
  expiresAt: Date;
}

export interface ReadResult {
  buffer: Buffer;
}

/**
 * Contrat de fournisseur de stockage. Implémentations :
 *  - LocalStorageProvider : disque local (dev uniquement)
 *  - R2StorageProvider    : Cloudflare R2 (prod) — à implémenter le moment venu
 *  - CloudinaryStorageProvider : avatars/photos publiques — à implémenter
 */
export interface StorageProvider {
  upload(input: UploadInput): Promise<UploadResult>;
  getSignedUrl(input: SignedUrlInput): Promise<SignedUrlResult>;
  read(storageKey: string): Promise<ReadResult>;
  delete(storageKey: string): Promise<void>;
}

export const STORAGE_PROVIDER = Symbol('STORAGE_PROVIDER');
