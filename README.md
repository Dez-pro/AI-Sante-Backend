# AI-Sante Backend

Backend NestJS + MongoDB de la plateforme SaaS médicale **AI-Sante**.

> Plateforme de suivi patient multi-maladies, rééducation assistée (standard + VR), accompagnement professionnel.
> Multi-tenant, RGPD-friendly, internationalisable.

## 📚 Documentation

Toute la doc de conception est dans [`docs/`](./docs/) :

- [`docs/README.md`](./docs/README.md) — Vue d'ensemble du projet
- [`docs/01-mongodb-schema.md`](./docs/01-mongodb-schema.md) — Schéma MongoDB (23 collections)
- [`docs/02-openapi.yaml`](./docs/02-openapi.yaml) — Contrat API (source de vérité front/back)
- [`docs/03-workflows.md`](./docs/03-workflows.md) — Workflows métier critiques
- [`docs/BRIEF-FOR-CODEX.md`](./docs/BRIEF-FOR-CODEX.md) — Brief frontend pour Codex

## 🛠️ Stack

- **Runtime** : Node.js 20+
- **Framework** : NestJS 10
- **DB** : MongoDB Atlas (Mongoose 8)
- **Auth** : JWT + Refresh rotation, OTP SMS (Twilio Verify), 2FA TOTP (super_admin)
- **i18n** : nestjs-i18n (FR par défaut)
- **Multi-tenant** : plugin Mongoose `tenantScope` + AsyncLocalStorage
- **API docs** : Swagger auto-généré à `/v1/docs`
- **Tests** : Jest + Supertest

## 🚀 Démarrage rapide

### 1. Prérequis

```bash
node --version   # >= 20
pnpm --version   # >= 8
```

Compte **MongoDB Atlas** prêt (cluster M0 free tier suffit). Récupérez votre **connection string**.

### 2. Installation

```bash
pnpm install
```

### 3. Configuration

```bash
cp .env.example .env
# Éditez .env avec votre connection string MongoDB et générez des JWT secrets
```

Génération de secrets JWT forts :

```bash
node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"
```

À coller dans `JWT_ACCESS_SECRET` et `JWT_REFRESH_SECRET` (deux valeurs différentes).

### 4. Lancement

```bash
pnpm start:dev
```

L'API est disponible sur `http://localhost:3000/v1`.

- Healthcheck : `http://localhost:3000/v1/health`
- Swagger : `http://localhost:3000/v1/docs`

### 5. Bootstrap du super_admin (une seule fois)

Renseignez dans `.env` :

```
SUPER_ADMIN_FIRST_NAME=Cedrick
SUPER_ADMIN_LAST_NAME=Kone
SUPER_ADMIN_PHONE_E164=+22912345678
SUPER_ADMIN_EMAIL=admin@ai-sante.example
SUPER_ADMIN_PASSWORD=<mot de passe FORT, 12+ chars, mixte>
```

Puis exécutez :

```bash
pnpm seed:super-admin
```

Le script affichera un **QR code TOTP** à scanner avec Google Authenticator / Authy.

⚠️ **Après seed**, supprimez la ligne `SUPER_ADMIN_PASSWORD` du `.env`.

## 📂 Structure du projet

```
ai-sante-backend/
├── docs/                          # Documentation de conception
├── scripts/
│   └── seed-super-admin.ts        # Bootstrap super_admin
├── src/
│   ├── common/                    # Couche transverse
│   │   ├── context/               # RequestContext (AsyncLocalStorage)
│   │   ├── decorators/            # @Public, @Roles, @CurrentUser
│   │   ├── enums/                 # UserRole, DoctorStatus, ...
│   │   ├── filters/               # HttpExceptionFilter (format API homogène)
│   │   ├── guards/                # JwtAuthGuard, RolesGuard, DoctorStatusGuard
│   │   ├── interceptors/          # LoggingInterceptor
│   │   ├── middleware/            # RequestContextMiddleware
│   │   ├── mongoose/              # Plugin tenantScope (multi-tenant)
│   │   └── strategies/            # Passport JWT strategy
│   ├── config/
│   │   ├── configuration.ts       # Typage de la config
│   │   └── env.validation.ts      # Validation Joi des .env
│   ├── i18n/
│   │   ├── fr/                    # Messages français
│   │   └── en/                    # Messages anglais
│   ├── modules/                   # Modules métier
│   │   ├── health/                # Healthcheck (DB ping)
│   │   ├── auth/                  # (Sprint 1)
│   │   ├── users/                 # (Sprint 1)
│   │   ├── doctors/               # (Sprint 2)
│   │   └── ...
│   ├── app.module.ts
│   └── main.ts
├── test/                          # Tests E2E
├── .env.example
├── .gitignore
├── nest-cli.json
├── package.json
├── tsconfig.json
└── tsconfig.build.json
```

## 🔒 Sécurité

- **Helmet** (headers HTTP sécurisés)
- **Throttler** (rate limiting : 120 req/min par défaut)
- **bcrypt cost 12** pour hash de password
- **JWT short-lived** (15 min access, 30j refresh avec rotation)
- **Super_admin** : 2FA TOTP obligatoire, sessions courtes (5 min access, 24h refresh), IP allowlist optionnelle
- **Multi-tenant strict** : plugin Mongoose `tenantScope` injecte `organizationId` sur toute requête
- **Soft-delete** sur entités sensibles
- **Audit log** systématique sur actions sensibles

## 🌍 Multi-tenant

Chaque utilisateur appartient à une `organization`. Le plugin `tenantScopePlugin` injecte automatiquement `{ organizationId: <currentOrg> }` dans toutes les requêtes Mongoose.

**Bypass légitime** uniquement via `RequestContext.bypassTenant=true` (super_admin, seed scripts).

**Collections globales** (catalogues partagés, pas de tenantScope) :
- `organizations`, `diseases`, `medications`, `exercises`, `plans`
- `verificationTokens`, `refreshTokens`, `auditLogs`

## 🧪 Tests

```bash
pnpm test           # Unit tests
pnpm test:watch     # Watch mode
pnpm test:cov       # Couverture
pnpm test:e2e       # End-to-end
```

## 📦 Scripts utiles

| Commande | Description |
|---|---|
| `pnpm start:dev` | Dev avec watch |
| `pnpm start:debug` | Dev avec debugger |
| `pnpm build` | Build production |
| `pnpm start:prod` | Run production build |
| `pnpm lint` | ESLint fix |
| `pnpm format` | Prettier format |
| `pnpm seed:super-admin` | Création super_admin initial |

## 🚢 Déploiement

Cible : **Render** / **Railway** / **Fly.io**.

Variables d'env à provisionner sur l'hébergeur (toutes celles du `.env.example` sauf les `SUPER_ADMIN_*`).

Le seed super_admin se lance **une seule fois** depuis un shell SSH ou un Job one-off.

## 📜 Licence

Propriétaire — AI-Sante / Snedai. Tous droits réservés.

---

**Mainteneur** : Cedrick KONE (porteur projet) — backend assisté par Claude.
