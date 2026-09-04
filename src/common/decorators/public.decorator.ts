import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';

/**
 * Marque une route comme publique (pas de JWT requis).
 * Utilisé pour /auth/login, /auth/register, /health, etc.
 */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
