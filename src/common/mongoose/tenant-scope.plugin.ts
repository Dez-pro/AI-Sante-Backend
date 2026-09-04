import type { Schema } from 'mongoose';
import { getRequestContext } from '../context/request-context';

/**
 * Plugin Mongoose `tenantScope` — applique automatiquement un filtre
 * `{ organizationId: <currentOrg> }` sur toutes les requêtes find/update/delete.
 *
 * Usage :
 *   userSchema.plugin(tenantScopePlugin);
 *
 * Bypass :
 *   - via RequestContext.bypassTenant = true (super_admin, seed scripts, jobs cron)
 *   - via options Mongoose : Model.find({}, null, { bypassTenant: true })
 *
 * IMPORTANT : ne JAMAIS appliquer ce plugin sur :
 *   - organizations (le tenant lui-même)
 *   - diseases, medications, exercises, plans (catalogues globaux)
 *   - auditLogs (consultable cross-org par super_admin via bypass)
 *   - verificationTokens, refreshTokens (pré-auth, pas de contexte)
 */
export function tenantScopePlugin(schema: Schema): void {
  // S'assure que le champ organizationId existe sur le schéma
  if (!schema.path('organizationId')) {
    throw new Error(
      'tenantScopePlugin requires schema to define `organizationId` field.',
    );
  }

  // Helper : retourne l'orgId courant, ou null si bypass
  const getOrgFilter = (queryOpts: Record<string, unknown> | undefined) => {
    if (queryOpts?.bypassTenant === true) return null;
    const ctx = getRequestContext();
    if (ctx?.bypassTenant === true) return null;
    return ctx?.organizationId ?? null;
  };

  // Pre-hook sur toutes les opérations de lecture/écriture
  const hooks = [
    'find',
    'findOne',
    'findOneAndUpdate',
    'findOneAndDelete',
    'findOneAndReplace',
    'count',
    'countDocuments',
    'updateOne',
    'updateMany',
    'deleteOne',
    'deleteMany',
  ];

  for (const hook of hooks) {
    schema.pre(hook as any, function (this: any) {
      const opts = this.getOptions() as Record<string, unknown>;
      const orgId = getOrgFilter(opts);
      if (orgId === null) return; // bypass actif

      const currentFilter = this.getFilter() ?? {};
      if (!('organizationId' in currentFilter)) {
        this.setQuery({ ...currentFilter, organizationId: orgId });
      }
    });
  }

  // Sur validate() : si organizationId non fourni, le forcer depuis le contexte.
  // ATTENTION : doit être `pre('validate')` et NON `pre('save')`, car
  // Mongoose valide AVANT pre('save') → un hook 'save' ne pourrait pas
  // empêcher l'erreur "Path `organizationId` is required".
  schema.pre('validate', function (next) {
    const doc = this as any;
    if (!doc.organizationId) {
      const ctx = getRequestContext();
      if (ctx?.bypassTenant !== true && ctx?.organizationId) {
        doc.organizationId = ctx.organizationId;
      }
    }
    next();
  });

  // Aggregate : injecte un $match en première position si pas de bypass
  schema.pre('aggregate', function (this: any) {
    const opts = (this.options ?? {}) as Record<string, unknown>;
    const orgId = getOrgFilter(opts);
    if (orgId === null) return;
    this.pipeline().unshift({ $match: { organizationId: orgId } });
  });
}
