# AI-Sante — Documentation backend

> Pack de conception backend AI-Sante — V1.0
> Public : équipe de développement (front Codex/ChatGPT, back Claude), product owner, partenaires techniques.

Ce dossier contient la **conception technique complète** du backend AI-Sante avant implémentation. Tout ce qui s'y trouve constitue la **source unique de vérité** pour le front et le back.

---

## Documents inclus

| Fichier | Contenu | Public |
|---|---|---|
| [01-mongodb-schema.md](./01-mongodb-schema.md) | 23 collections MongoDB, champs, types, index, relations, règles de chiffrement et de soft-delete | Backend |
| [02-openapi.yaml](./02-openapi.yaml) | Contrat API REST complet (OpenAPI 3.0.3) — ~60 endpoints, DTO, schémas, codes d'erreur | **Front + Back** |
| [03-workflows.md](./03-workflows.md) | 8 workflows critiques en pseudo-diagrammes (inscription, validation médecin, consentement RGPD, SafetyGate VR, multi-tenant, etc.) | Tous |

---

## Stack technique cible

| Couche | Choix |
|---|---|
| Backend | NestJS (TypeScript, modulaire) |
| ORM | Mongoose |
| Base de données | MongoDB Atlas |
| Auth | JWT (access 15min) + Refresh token rotation (30j) + OTP SMS |
| 2FA | Obligatoire médecin/admin |
| Chiffrement champs sensibles | MongoDB CSFLE (Client-Side Field Level Encryption) |
| Stockage médias | Cloudflare R2 (vidéos, documents pro) + Cloudinary (avatars) |
| SMS | Twilio Verify (ou équivalent par marché) |
| i18n | `nestjs-i18n`, FR par défaut, structure prête EN+ |
| Multi-tenant | `organizationId` + plugin Mongoose `tenantScope` |
| Audit | AuditLog global via interceptor, rétention 7 ans |

---

## Décisions de conception (validées)

| # | Sujet | Décision |
|---|---|---|
| 1 | Multi-tenant | ✅ `organizationId` sur toutes les collections métier |
| 2 | i18n | ✅ FR V1, contenus multilingues `{fr, en?}`, header `Accept-Language` honoré |
| 3 | Stockage médias | ✅ Hybride R2 (vidéos/docs sensibles) + Cloudinary (avatars) |
| 4 | Validation médecin | ✅ Admin humain V1, dossier complet (license + ID + diplôme), re-soumission possible |
| 5 | Données VR + RGPD | ✅ Minimal V1, partage médecin avec consentement explicite granulaire, pseudonymisation BI |
| 6 | Multi-tenant UX | ✅ V1 Option A : orgs `personal` auto-créées (invisibles), `clinic`/`ngo`/`hospital` créées uniquement par super_admin |
| 7 | Architecture front | ✅ 2 apps séparées : `ai-sante.com` (patient/médecin/admin) + `ops.ai-sante.com` (super_admin isolé) |
| 8 | Bootstrap super_admin | ✅ Seed script CLI + 2FA TOTP obligatoire + sécurités renforcées (IP allowlist optionnelle, sessions courtes, audit notifié) |

---

## Architecture front/back

Conformément au CDC (section 9), **frontend et backend sont des projets séparés** déployés indépendamment.

```
                            ┌─────────────────────────────┐
                            │  Backend NestJS             │
                            │  api.ai-sante.com           │
                            │  → Render / Railway / Fly   │
                            └─────────────┬───────────────┘
                                          │
                       ┌──────────────────┴──────────────────┐
                       │                                     │
                       ▼ CORS                                ▼ CORS
   ┌──────────────────────────────────┐    ┌──────────────────────────────────┐
   │ ai-sante-frontend                │    │ ai-sante-frontend-ops            │
   │ ai-sante.com                     │    │ ops.ai-sante.com                 │
   │ → Vercel                         │    │ → Vercel (IP allowlist optional) │
   │                                  │    │                                  │
   │ Rôles servis :                   │    │ Rôle servi :                     │
   │  • Visiteur (landing, /auth)     │    │  • super_admin uniquement        │
   │  • patient                       │    │                                  │
   │  • medecin (solo ou membre)      │    │ Fonctions :                      │
   │  • admin (centre/ONG/hôpital)    │    │  • Créer/suspendre orgs          │
   │                                  │    │  • Gérer plans SaaS              │
   │ React + Tailwind v4 + RR         │    │  • Voir audit logs globaux       │
   └──────────────────────────────────┘    └──────────────────────────────────┘
```

**Pourquoi cette séparation ?**
- Le `super_admin` est le rôle le plus puissant : isoler son interface réduit drastiquement la surface d'attaque.
- L'app `ops` peut être protégée par IP allowlist Cloudflare ou VPN.
- Bundle de l'app publique allégé (pas de code super_admin dedans).
- Standard de l'industrie SaaS (Stripe, Doctolib, Notion).

---

## Modèle de rôles × organisations

| Rôle | Organisation | Qui peut créer | Interface |
|---|---|---|---|
| `super_admin` | (transverse) | bootstrap dev | back-office global, voit toutes les orgs |
| `admin` | `clinic` / `ngo` / `hospital` | super_admin | back-office scopé à son org |
| `medecin` (owner) | `clinic` (cabinet) | V2 self-service | dashboard médecin + gestion cabinet |
| `medecin` (membre) | héritée du cabinet/centre | invité par admin | dashboard médecin |
| `patient` | `personal` (auto) ou centre | auto à l'inscription | dashboard patient |

---

## Pour le front (Codex/ChatGPT)

Le fichier [02-openapi.yaml](./02-openapi.yaml) est la **source unique de vérité** pour générer :
- Les types TypeScript (`openapi-typescript`)
- Les hooks React Query / SWR (`orval`, `kubb`)
- La visualisation Swagger UI (`swagger-ui` local ou `redocly`)

**Conventions importantes** :
- Toutes les routes hors `Public` exigent un header `Authorization: Bearer <accessToken>`.
- Les codes d'erreur côté API ont un champ `code` stable (ex: `password_too_weak`, `consent_required`) → utilisable pour la traduction front.
- Les champs multilingues retournent un objet `{ fr: "...", en?: "..." }` — le front choisit la langue selon `preferredLanguage` user ou `Accept-Language`.
- Pagination standardisée : `?page=1&limit=20` → réponse `{ items, total, page, limit }`.

---

## Principes éthiques (non-négociables)

1. **Aucun diagnostic automatique.** Les messages sont des tendances, alertes prudentes, conseils — jamais des affirmations médicales.
2. **Base de médicaments vérifiée**, pas alimentée par IA générative libre.
3. **Privacy by design** : consentement explicite et granulaire pour tout partage de données.
4. **Audit log** de toute action sensible, rétention 7 ans.
5. **Soft delete** + droit à l'effacement RGPD.

---

## Méthodologie

SCOMM en Agile (Spécification → Conception → Organisation → Mise en œuvre → Maintenance), validation à chaque étape.

**Definition of Done** d'une fonctionnalité backend :
- DTO + validation `class-validator`
- Guards (JWT, Roles, DoctorStatus, Tenant) appliqués
- AuditLog pour actions sensibles
- Tests unitaires service (happy + edge + tenant isolation)
- Au moins un test E2E (supertest)
- OpenAPI à jour
- Aucun champ sensible retourné sans contrôle
- Documenté dans le backlog SCOMM

---

## Roadmap d'implémentation (priorités CDC)

- **Sprint 0** — Bootstrap NestJS, structure, config, healthcheck, Swagger auto-généré
- **Sprint 1** (P0) — Auth (register, OTP, login, refresh, me) + Users + Organizations personal auto
- **Sprint 2** (P0) — Doctors (profil, documents, submit) + Admin (validation médecin)
- **Sprint 3** (P1) — Diseases + PatientDiseases + Medications + Treatments + MedicationLogs
- **Sprint 4** (P1) — Exercises + Rehab Sessions + SafetyGate + VR
- **Sprint 5** (P1) — Consents (RGPD) + Appointments + Doctor Availabilities
- **Sprint 6** (P2) — Messaging + Notifications + AdviceMessages (moteur de règles)
- **Sprint 7** (P2) — Analytics patient/médecin/admin + Plans SaaS
- **Sprint 8** — SuperAdmin (gestion orgs) + Org Invitations + finitions

---

## Comment utiliser cette doc

1. **Lecture intégrale du README** (vous y êtes).
2. Si vous codez le front → ouvrez `02-openapi.yaml` dans Swagger UI ou Redoc.
3. Si vous codez le back → commencez par `01-mongodb-schema.md` puis `03-workflows.md`.
4. Si vous êtes décideur produit → `03-workflows.md` suffit pour comprendre les parcours.

---

*Version 1.0 — Conception validée le 2026-05-13.*
*Ajustements ultérieurs possibles dans le cadre SCOMM (étape Spécification de chaque feature).*
