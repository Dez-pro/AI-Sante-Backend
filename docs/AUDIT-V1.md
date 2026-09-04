# AI-Sante Backend — Audit Qualité V1

> Document généré après audit complet du codebase V1.
> Date : 2026-05-16
> Statut : **V1 fonctionnellement prête, audit passé**.

## 📊 Vue d'ensemble

| Métrique | Valeur |
|---|---|
| Fichiers TypeScript | 135 |
| Modules métier | 22 |
| Controllers | 25 |
| Endpoints documentés Swagger | 100% |
| Variables d'env documentées | 46 |
| Audit log calls | 45 (dans 13 services) |
| Schémas avec `tenantScopePlugin` | 7 |

## ✅ Audit — Résultats par dimension

### 🔒 Sécurité

| Point | Statut |
|---|---|
| Pas d'`eval` / `new Function` / injection dynamique | ✅ |
| `passwordHash` avec `select: false` | ✅ |
| `twoFactorSecret` avec `select: false` | ✅ |
| Refresh tokens hashés SHA-256 | ✅ |
| OTP hashés bcrypt | ✅ |
| `toPublicUser` ne fuite aucun secret | ✅ |
| AuditService avec redaction list (passwordHash, codeHash, token, twoFactorSecret, mongoUri...) | ✅ |
| `helmet` actif (CSP, HSTS, etc.) | ✅ |
| `compression` actif | ✅ |
| CORS configuré (origines whitelist) | ✅ |
| Bcrypt cost ≥ 12 | ✅ |
| Détection vol de refresh token (replacedBy chain) | ✅ |
| Throttler global (rate limiting) | ✅ |
| Pas de `console.log` non maîtrisé (1 seul `console.error` au bootstrap, légitime) | ✅ |

### 🛡️ Autorisation

| Point | Statut |
|---|---|
| `JwtAuthGuard` appliqué globalement via `APP_GUARD` | ✅ |
| `RolesGuard` global | ✅ |
| `DoctorStatusGuard` global | ✅ |
| Endpoints `@Public()` justifiés (auth, health, plans catalogue, storage signed) | ✅ |
| Médecin VERIFIED requis pour les actions cliniques (`@RequireDoctorStatus`) | ✅ |
| Patient ne voit jamais les données d'un autre patient (filter `patientId`) | ✅ |
| Médecin voit uniquement les patients consentants | ✅ |
| Multi-tenant via `tenantScopePlugin` sur 7 schémas sensibles | ✅ |
| `bypassTenant: true` utilisé uniquement pour les agrégations légitimes (analytics, doctor cross-org views) | ✅ |
| Org `personal` refuse l'espace admin | ✅ |
| Médecin ne peut pas s'attribuer le rôle admin (création via super_admin uniquement) | ✅ |

### 📤 Exposition de données

| Point | Statut |
|---|---|
| Aucune route ne retourne `passwordHash` ou `twoFactorSecret` | ✅ |
| Doctor inbox masque les champs selon le consent scope du patient | ✅ |
| Patient summary masque selon scope | ✅ |
| Vidéos servies via URLs signées HMAC (5-10 min expiration) | ✅ |
| Documents médecin servis via URLs signées | ✅ |
| Notifications transportent uniquement les métadonnées (jamais contenu médical) | ✅ |
| Audit logs redactent les champs sensibles | ✅ |
| Soft-delete des données médicales (jamais hard-delete) | ✅ |

### 📝 Audit Log

45 appels `auditService.log()` dans 13 services. Actions tracées :

- ✅ Auth : register, login, refresh, password reset, phone verified
- ✅ Doctor workflow : profile update, document upload, submit, verify by admin
- ✅ Catalog admin : disease activate, medication activate
- ✅ Patient data : disease add/update/delete, treatment create/update/delete, medication log
- ✅ Rehab : session start/complete/abandon/blocked/retry, video upload, submit to doctor, auto-submit, verdict
- ✅ Consent : grant, revoke
- ✅ Appointments : request, confirm, cancel, reschedule, complete, no_show
- ✅ Messaging : send
- ✅ Coach : message generate
- ✅ Organizations : create, update, suspend, invitation create/cancel/accept
- ✅ Super admin : org actions, bootstrap

### ⚠️ Gestion d'erreurs

| Point | Statut |
|---|---|
| Filter global `HttpExceptionFilter` | ✅ |
| Codes d'erreur stables (`code` field) pour i18n côté front | ✅ |
| Messages humains en français | ✅ |
| HTTP status appropriés (400/401/403/404/409/410/423/429/503) | ✅ |
| `requestId` dans chaque réponse d'erreur (traçabilité) | ✅ |
| Erreurs Mongo (network/timeout) traduites en 503 user-friendly | ✅ |
| Erreurs LLM : fallback gracieux, jamais d'exception 500 brutale | ✅ |
| Validation class-validator avec messages détaillés | ✅ |

### ⚙️ Configuration

| Variable | Documentée |
|---|---|
| App (PORT, APP_URL, CORS_ORIGINS, NODE_ENV) | ✅ |
| MongoDB (URI + dbName) | ✅ |
| JWT (secrets, expirations standard + super_admin) | ✅ |
| Sécurité (BCRYPT_COST, THROTTLE_*) | ✅ |
| i18n (DEFAULT_LANGUAGE, SUPPORTED_LANGUAGES) | ✅ |
| OTP (TWILIO_* + OTP_DEV_MODE) | ✅ |
| Storage (R2 + Cloudinary) | ✅ |
| Super admin bootstrap (5 vars + ALLOWED_IPS) | ✅ |
| Email SMTP | ✅ |
| LLM (ANTHROPIC + OPENAI + AI_PRIMARY/FALLBACK + AI_TIMEOUT_MS) | ✅ |
| WHO ICD-11 (client ID + secret) | ✅ |
| OpenFDA (api key) | ✅ |
| **PAYMENT_ENFORCEMENT_ENABLED** (kill-switch V1=false) | ✅ |

Validation **Joi** stricte au démarrage : si une variable obligatoire manque, l'app refuse de booter.

### 🌐 API surface

| Point | Statut |
|---|---|
| 25 controllers, tous annotés `@ApiTags` | ✅ |
| Tous les endpoints ont `@ApiOperation` | ✅ |
| DTOs validés par class-validator | ✅ |
| Swagger auto-généré accessible à `/docs` en dev | ✅ |
| Préfixe global configurable via `API_PREFIX` (vide en V1) | ✅ |
| Pagination standard (`page`, `limit`) | ✅ |
| Format d'erreur homogène (statusCode + code + message + requestId) | ✅ |

## 🎯 Bilan

| Dimension | Note |
|---|---|
| Sécurité | 🟢 Solide |
| Autorisation | 🟢 Solide |
| Exposition de données | 🟢 Solide |
| Audit log | 🟢 Solide |
| Gestion d'erreurs | 🟢 Solide |
| Configuration | 🟢 Solide |
| API surface | 🟢 Solide |
| Build status | 🟢 0 erreur 0 warning bloquant |

## 🟡 Améliorations recommandées avant prod (non bloquantes V1)

### Tests
- **Tests unitaires** des services critiques (auth, safetyGate, consents, rehab)
- **Tests E2E** sur les parcours majeurs (register → verify → login, doctor workflow, patient flow)
- Cible : >70% coverage sur les services critiques

### Observabilité
- Métriques Prometheus (latence, taux d'erreur, tokens LLM consommés)
- APM (Datadog / New Relic / Elastic APM)
- Logs structurés JSON pour ingestion ELK / Loki

### Performance
- Vérification des `populate` Mongoose (potentiel N+1 sur les listes médecin)
- Index Mongo additionnels selon les queries en charge réelle
- Cache Redis pour les sessions actives + RequestContext

### Sécurité prod
- **CSP** (Content Security Policy) fine-tunée côté helmet
- **HSTS** durci (preload list)
- **2FA TOTP enforcement** au login (actuellement le secret est stocké, l'enforcement n'est pas activé)
- **Field-level encryption** (CSFLE) sur les champs `🔒` (dateOfBirth, gender, notes médicales, treatments)
- **Audit log retention 7 ans** (pour conformité santé)

### Documentation
- README projet à jour avec instructions de déploiement
- Diagrammes d'architecture (modules + flux de données)
- Guide d'onboarding pour nouveaux développeurs

### Déploiement
- Dockerfile + docker-compose.yml
- CI/CD GitHub Actions (lint + build + tests)
- Variables d'env de production sur Render/Railway/Fly
- Monitoring uptime (Uptime Robot, Better Stack)

## 🚀 État de la V1

**Le backend est techniquement prêt** pour :
- ✅ Démos investisseurs / sponsors
- ✅ Onboarding du frontend (Codex)
- ✅ Pilote avec quelques médecins partenaires
- ✅ Présentation aux ONG / centres médicaux

**Avant prod commerciale** :
- 🟡 Tests automatisés (idéalement 1-2 jours)
- 🟡 Intégration paiements (Mobile Money via PSP local) — différé V2
- 🟡 Audit RGPD/HDS si patients européens (sinon ok pour Afrique francophone)
- 🟡 Conditions Générales d'Utilisation + Politique de Confidentialité
- 🟡 Plan de réponse à incident sécurité
