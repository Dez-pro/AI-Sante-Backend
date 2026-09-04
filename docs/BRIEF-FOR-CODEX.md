# Brief frontend AI-Sante — pour Codex / ChatGPT

> Document à donner à Codex au démarrage du projet front.
> **Backend V1 100% prêt** au moment de ce brief.

---

## 1. Contexte du projet

**AI-Sante** est une plateforme SaaS médicale internationale pour l'Afrique francophone (cible initiale : Bénin).
Mission : rendre la **rééducation accessible** aux personnes n'ayant pas les moyens d'un suivi clinique privé.

Le projet est développé par deux agents IA en parallèle :
- **Backend (NestJS + MongoDB)** : géré par Claude — V1 terminée (Sprints 0 à 8)
- **Frontend (React + Tailwind v4 + React Router)** : ton périmètre

---

## 2. Ton périmètre

Tu construis **deux applications React séparées** :

### App 1 — `ai-sante-frontend` (publique)
**Domaine prod** : `ai-sante.com`
**Rôles servis** : visiteur, patient, médecin, admin de centre/ONG.

### App 2 — `ai-sante-frontend-ops` (super_admin)
**Domaine prod** : `ops.ai-sante.com` (IP allowlist possible)
**Rôle servi** : super_admin uniquement. **Prévu en dernier** (l'admin peut tout faire via API en attendant).

---

## 3. Stack technique imposée

| Couche | Choix |
|---|---|
| Framework | **React 18+** |
| Bundler | **Vite** |
| Styling | **Tailwind CSS v4** |
| Routing | **React Router v6+** |
| Langage | **TypeScript** |
| API client | **TanStack Query + Axios** (recommandé) |
| Formulaires | **react-hook-form + zod** |
| i18n | **react-i18next** (FR par défaut) |
| Génération types | **openapi-typescript** ou **orval** depuis `02-openapi.json` |

---

## 4. Contrat API (le plus important)

### 📄 Source unique de vérité

**`docs/02-openapi.json`** + **`docs/02-openapi.yaml`** — **générés automatiquement** à partir du code backend via `pnpm openapi:generate`. Tu peux les utiliser tels quels avec :

- **openapi-typescript** pour générer les types TypeScript
- **orval** pour générer les hooks React Query
- **Swagger UI / Redoc** pour visualisation

**Tu ne dois JAMAIS deviner un endpoint ou un payload — tu lis l'OpenAPI.**

### Volume V1
- **109 endpoints** dans **90 chemins**
- **37 schémas** (DTO, modèles)
- **22 modules métier**

### Conventions API

| Aspect | Convention |
|---|---|
| Base URL dev | `http://localhost:3000` |
| Base URL prod | `https://api.ai-sante.example.com` |
| Auth | Header `Authorization: Bearer <accessToken>` |
| Auth obtention | `POST /auth/register` puis `POST /auth/verify-phone` (OTP) → renvoie tokens |
| Format date | ISO 8601 (`2026-05-16T10:30:00.000Z`) |
| Pagination | `?page=1&limit=20` → `{ items, total, page, limit }` |
| Erreur | `{ statusCode, code, message, requestId, path, timestamp, details? }` |
| Multilingue | Header `Accept-Language: fr` ou `?lang=fr` |
| Champs catalogue multilingues | `{ fr: "...", en?: "..." }` |

### Refresh token

Le `accessToken` expire en 15 min. Implémente un **interceptor Axios** :
1. Sur erreur `401` avec code `unauthorized` → appelle `POST /auth/refresh { refreshToken }`
2. Met à jour le store, rejoue la requête
3. Si refresh échoue → déconnecte + redirect `/auth?mode=login`

### Codes d'erreur stables (exemples)

Le champ `code` est stable pour la traduction côté front :
- `phone_already_used`, `invalid_credentials`, `password_too_weak`
- `consent_required_rehab_sessions`, `consent_required`
- `safety_gate_blocked`, `slot_taken`, `slot_not_in_doctor_hours`
- `messaging_consent_required`, `messaging_consent_revoked`
- `narrative_quota_exceeded`, `messaging_quota_exceeded`
- `doctor_status_required`, `phone_not_verified`
- `forbidden`, `unauthorized`, `not_found`, `validation_error`

---

## 5. Décisions de conception validées

| # | Sujet | Décision |
|---|---|---|
| 1 | Multi-tenant | Transparent côté UI patient/médecin solo, visible dans le back-office admin |
| 2 | i18n | FR par défaut V1, EN structurellement prêt |
| 3 | Stockage médias | R2 (vidéos/docs privés) + Cloudinary (avatars) en V2. V1 = local + URL signées HMAC. |
| 4 | Validation médecin | Admin humain V1, dossier complet, re-soumission possible |
| 5 | Consentement RGPD | **Modale obligatoire** quand le patient assigne un médecin référent ou demande un RDV. Cases granulaires : `rehabSessions`, `treatments`, `diseases`, `vrDetails`, `messages` |
| 6 | Multi-tenant UX | Centres/ONG créés uniquement par super_admin. Médecins invités via lien token. |
| 7 | Front | 2 apps séparées (publique + ops) |
| 8 | Super_admin | Bootstrap via script CLI + 2FA TOTP prévu |
| 9 | **Modèle économique** | **V1 = patient gratuit, pas de paiement intégré**. Kill-switch `PAYMENT_ENFORCEMENT_ENABLED=false` désactive tous les checks de plan. V2 = marketplace + B2B2C + commission. |

---

## 6. Workflows critiques

Lire **`docs/03-workflows.md`** + nouvelles spécificités V1 :

### Workflow 1 — Inscription patient
1. `POST /auth/register` (role=patient)
2. OTP SMS reçu (en dev : visible dans la réponse `devOtp` + logs backend)
3. `POST /auth/verify-phone` → tokens
4. `/auth/me` → `redirect: "patient_dashboard"`

### Workflow 2 — Inscription médecin + validation
1. `POST /auth/register` (role=medecin) → statut `incomplete_profile`
2. `POST /doctor/profile` (compléter)
3. `POST /doctor/documents` x2 (license + id_card obligatoires)
4. `POST /doctor/profile/submit` → statut `pending`
5. Admin valide → notif → statut `verified` → accès dashboard

### Workflow 3 — Consentement RGPD (déclenché automatiquement)
Quand le patient **assigne un médecin référent** (`PUT /users/me/referring-doctor`) :
- Backend crée auto un consent `pending` avec scope tout false
- **Le front DOIT afficher une modale immédiatement** :
  ```
  ┌────────────────────────────────────────────┐
  │  Que souhaitez-vous partager avec Dr X ?  │
  │                                            │
  │  ☐ Sessions de rééducation                │
  │  ☐ Traitements                            │
  │  ☐ Maladies                               │
  │  ☐ Données VR détaillées                  │
  │  ☐ Messagerie                             │
  │                                            │
  │  [Refuser tout]    [Valider]              │
  └────────────────────────────────────────────┘
  ```
- Au clic : `POST /consents/with-doctor/:doctorId { scope: {...} }`
- Sans ce consent, **les autres features patient-médecin ne marchent pas** :
  - Pas de messagerie (`scope.messages` requis)
  - Pas de soumission de session au médecin (`scope.rehabSessions` requis)
  - Le médecin ne voit pas les données du patient

### Workflow 4 — Rééducation avec SafetyGate
Avant chaque session :
1. (Optionnel) `POST /rehab/safety-check { exerciseId }` → vérifie sans démarrer
2. `POST /rehab/sessions { exerciseId, diseaseId, ... }` → le SafetyGate est **ré-évalué côté serveur**
3. Si bloqué → `409 safety_gate_blocked` avec `alternativeExerciseIds[]`
4. Sinon → session démarrée
5. À la fin : `POST /rehab/sessions/:id/complete` avec ressentis (douleur, fatigue, satisfaction, question médecin)
6. **Si insatisfait** : `POST /rehab/sessions/:id/retry` → max 3/jour/exercice
7. **Soumission au médecin** (optionnelle) : `POST /rehab/sessions/:id/submit-to-doctor` (nécessite consent.rehabSessions)
8. **Auto-soumission** déclenchée si douleur ≥8, 2 abandons consécutifs, question patient explicite

### Workflow 5 — Programme par étapes débloquables (Duolingo médical)
- `GET /rehab/programs?diseaseId=...` → mes programmes
- `GET /rehab/programs/:id/progress` → étapes avec `isUnlocked`/`isComplete`/`percentage` → **affiche un parcours visuel** comme Duolingo

### Workflow 6 — Vidéo enregistrée par patient
1. Patient termine sa session
2. (Optionnel) `POST /rehab/sessions/:id/video` (multipart, MP4/WebM, max 50 Mo)
3. (Optionnel) `POST /rehab/sessions/:id/submit-to-doctor` → médecin reçoit
4. Médecin : `GET /doctor/sessions/pending-review` (triée par priorité urgent/important/standard)
5. Médecin : `GET /doctor/sessions/:id/video/url` → URL signée 10 min
6. Médecin : `POST /doctor/sessions/:id/verdict { status, comment, nextRecommendation }`
7. Patient reçoit notif "Votre médecin a examiné votre session"

---

## 7. Modules backend disponibles (22)

| Module | Endpoints | Rôle cible |
|---|---|---|
| `Auth` | register, verify-phone, login, refresh, logout, me, password-reset | Tous |
| `Users` | me (CRUD), language, avatar, referring-doctor | Tous |
| `Organizations` | me, members, invitations (admin centre) | Admin / Médecin |
| `Doctors` | profile, documents, submit, patients/:id/summary | Médecin |
| `Diseases` | catalogue + search (avec ICD-11) | Tous |
| `PatientDiseases` | mes maladies | Patient |
| `Medications` | search + détail + narrative IA en FR | Tous |
| `Treatments` | mes traitements + logs prises | Patient |
| `Rehab` (Exercises, Programs, Sessions) | catalogue, safety-check, sessions, retry, video, submit-to-doctor | Patient |
| `Doctor inbox` (`/doctor/sessions/...`) | pending-review, verdict | Médecin |
| `Appointments` | RDV avec disponibilités, rappels auto | Patient / Médecin |
| `Messaging` | threads, messages, gating consent | Patient / Médecin |
| `Notifications` | liste, unread-count, mark-read | Tous |
| `Coach` | messages IA (boîte personnelle) | Patient |
| `Consents` | grant/revoke par scope, mes consents | Patient / Médecin |
| `Analytics` | dashboards patient/doctor/org/platform | Selon rôle |
| `Plans` | catalogue public + mon plan | Tous |
| `Admin` | doctors validation, catalog activation | Admin / Super_admin |
| `SuperAdmin` | organizations CRUD, invitations | Super_admin |
| `Storage` | URL signée locale (V1) | Interne |
| `Health` | healthcheck | Public |

---

## 8. Exigences UX/UI (CDC + ajouts produit)

### Responsive obligatoire
Mobile d'abord. Tester systématiquement 375px (iPhone SE) et 1440px (desktop).

### Page Auth
- Route `/auth?mode=login|register`
- Desktop : split screen 50/50 (panneau vert + formulaire)
- Mobile : une colonne, formulaire prioritaire

### Champs register (ordre imposé CDC)
`nom`, `prenom`, `pays`, `indicatif`, `telephone`, `email` (optionnel), `ville`, `motDePasse`, `RoleSelector`

### États UI obligatoires
Chaque écran : `loading` / `success` / `error` / `empty`. Messages humains en FR, sans jargon.

### Design system
- Couleur primaire : vert (santé)
- Bordures arrondies douces
- Ombres légères
- Contrastes WCAG AA min

### Spécificités V1 ajoutées

#### Coach IA (boîte de messages)
- `GET /coach/messages` retourne des messages bienveillants générés par IA
- Badge `unacknowledged-count` (= notifs non lues)
- Au clic : `POST /coach/messages/:id/acknowledge`

#### Module rééducation
- Avatar/vidéo qui montre le geste (en V1 : que des instructions textuelles)
- Bouton "Activer ma caméra" optionnel pour enregistrer
- Auto-évaluation après session :
  - **Satisfaction** émoji 😊/😐/😞
  - Douleur 0-10, Fatigue 0-10, Satisfaction 0-10
  - Difficulté (easy/medium/hard)
  - Reproduction (yes/partial/no)
  - Question optionnelle pour médecin
- Si "😞 Non, je veux refaire" → `POST .../retry`

#### Espace médecin
- Inbox de sessions soumises **triée par priorité visuelle** :
  - 🔴 urgent (douleur ≥8, abandons)
  - 🟠 important (question patient, difficulté hard)
  - 🟢 standard
- Player vidéo pour visionner
- Formulaire de verdict + commentaire

---

## 9. Méthodologie SCOMM

Spécification → Conception → Organisation → Mise en œuvre → Maintenance.

**Definition of Done frontend** :
- ✅ Responsive vérifié (375/1440)
- ✅ États UI gérés (loading/error/empty)
- ✅ Pas d'erreur console
- ✅ Compatible avec les DTO backend (types depuis OpenAPI)
- ✅ Accessibility AA (contraste, navigation clavier)

---

## 10. Configuration de démarrage

### Variables d'env (`.env`)
```
VITE_API_URL=http://localhost:3000
VITE_ENV=development
```

### CORS
Le backend autorise par défaut `http://localhost:5173`. Si autre port, demander.

---

## 11. Principes éthiques non-négociables

1. **Aucun diagnostic médical automatique affiché.** Les messages sont des "tendances", "conseils prudents".
2. **Affichage RGPD transparent** : le patient sait toujours ce qu'il partage.
3. **Pas de tracking analytics tiers** sur les écrans contenant des données médicales.
4. **Disclaimer obligatoire** sur les notices médicaments : "Source : openFDA. Consultez votre médecin."

---

## 12. Fichiers fournis

1. **`README.md`** — Vue d'ensemble du projet
2. **`01-mongodb-schema.md`** — Schéma DB (référence)
3. **`02-openapi.json`** — **Contrat API, source de vérité — à consommer**
4. **`02-openapi.yaml`** — Même chose lisible humain
5. **`03-workflows.md`** — Parcours métier
6. **`AUDIT-V1.md`** — Rapport d'audit qualité backend
7. **`BRIEF-FOR-CODEX.md`** — Ce document

---

## 13. Première action attendue de toi

1. **Lis intégralement** ce brief + `02-openapi.json`
2. **Confirme** ta compréhension de l'architecture (2 apps séparées, OpenAPI comme source de vérité, multi-tenant transparent, consentement RGPD obligatoire au flow référent)
3. **Propose un Sprint 1 front** : structure projet React, dépendances, premiers écrans (landing + /auth + OTP)
4. **Pose toutes tes questions** avant d'écrire la moindre ligne de code

Backend prêt à appuyer. Bonne route.

— Brief mis à jour le 2026-05-16, après audit qualité V1 complet
