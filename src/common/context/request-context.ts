import { AsyncLocalStorage } from 'node:async_hooks';

export interface RequestContextStore {
  userId?: string;
  organizationId?: string;
  role?: string;
  /** Permet à un service privilégié (super_admin, seed) de bypasser tenantScope */
  bypassTenant?: boolean;
  ipAddress?: string;
  userAgent?: string;
  requestId?: string;
  locale?: string;
}

/**
 * Contexte de requête transverse, basé sur AsyncLocalStorage.
 * Permet aux plugins Mongoose (tenantScope) et aux interceptors
 * d'accéder à l'utilisateur courant sans drilling explicite.
 */
export const requestContext = new AsyncLocalStorage<RequestContextStore>();

export function getRequestContext(): RequestContextStore | undefined {
  return requestContext.getStore();
}

export function runWithRequestContext<T>(
  store: RequestContextStore,
  callback: () => T,
): T {
  return requestContext.run(store, callback);
}
