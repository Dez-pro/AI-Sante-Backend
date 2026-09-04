import { Global, Module } from '@nestjs/common';
import { LocalStorageProvider } from './providers/local-storage.provider';
import { StorageController } from './storage.controller';
import { STORAGE_PROVIDER } from './storage.interface';

/**
 * Module de stockage.
 * V1 : LocalStorageProvider uniquement (dev).
 * V2 : ajouter R2StorageProvider et choisir dynamiquement via ConfigService.
 */
@Global()
@Module({
  controllers: [StorageController],
  providers: [
    LocalStorageProvider,
    {
      provide: STORAGE_PROVIDER,
      useExisting: LocalStorageProvider,
    },
  ],
  exports: [STORAGE_PROVIDER, LocalStorageProvider],
})
export class StorageModule {}
