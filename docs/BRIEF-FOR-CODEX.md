# Brief frontend AI-Sante — pour Codex / ChatGPT

> Document à donner à Codex au démarrage du projet front. Tout ce dont il a besoin pour aligner son travail sur le backend NestJS.

---

## 1. Contexte du projet

**AI-Sante** est une plateforme SaaS médicale internationale (suivi patient multi-maladies, rééducation assistée standard + VR, accompagnement professionnel). Le projet est développé par deux agents IA en parallèle :
- **Backend (NestJS + MongoDB)** : géré par Claude. Source de vérité de l'API.
- **Frontend (React + Tailwind v4 + React Router)** : ton périmètre.

Tu travailles avec un cahier des charges (CDC) et des spécifications fonctionnelles détaillées (SFD) déjà validés. Toutes les décisions d'architecture sont arrêtées et listées plus bas.

---

## 2. Ton périmètre

Tu construis **deux applications React séparées** :

### App 1 — `ai-sante-frontend` (publique)
**Domaine prod** : `ai-sante.com`
**Rôles servis** : visiteur, patient, médecin, admin de centre/ONG.

Écrans à livrer :
- **Landing** (CDC priorité P0)
- **/auth** unique avec mode login/register pilotés par query string (`?mode=login` ou `?mode=register`)
- **Onboarding patient** + dashboard patient (maladies, traitements, rééducation, KPI, RDV, messagerie)
- **Onboarding médecin** (profil pro + upload documents) + dashboard médecin + écran "pending"
- **Back-office admin centre/ONG** (membres, statistiques, invitations médecin)

### App 2 — `ai-sante-frontend-ops` (super_admin)
**Domaine prod** : `ops.ai-sante.com` (peut être protégé par IP allowlist Cloudflare)
**Rôle servi** : super_admin uniquement.

Écrans à livrer (Sprint 8, après le reste) :
- Login + 2FA TOTP
- Liste/création/suspension des organisations (centre/ONG/hôpital)
- Gestion plans SaaS
- Audit logs globaux

**Note** : tu peux retarder entièrement l'app ops à la fin. En attendant, les actions super_admin se font via Swagger UI + Postman.

---

## 3. Stack technique imposée (CDC)

| Couche | Choix |
|---|---|
| Framework | **React 18+** |
| Bundler | **Vite** |
| Styling | **Tailwind CSS v4** |
| Routing | **React Router v6+** |
| Langage | **TypeScript** |
| Appels API | **TanStack Query (React Query) + Axios** ou **fetch** |
| Formulaires | **react-hook-form + zod** (recommandé) |
| i18n | **react-i18next** (FR par défaut) |
| State | Local + React Query suffit pour V1. Pas de Redux. |

---

## 4. Contrat avec le backend

### Source unique de vérité : `02-openapi.yaml`

Tout le contrat API est défini dans le fichier **`02-openapi.yaml`** joint à ce brief. **Tu ne devines jamais un endpoint, un payload ou un type — tu lis le YAML.**

### Comment l'utiliser

1. **Visualiser** : ouvre [editor.swagger.io](https://editor.swagger.io/) et colle le YAML, ou utilise l'extension VS Code "OpenAPI (Swagger) Editor".
2. **Générer les types TypeScript** :
   ```bash
   npm install -D openapi-typescript
   npx openapi-typescript ./openapi.yaml -o ./src/types/api.ts
   ```
3. **Générer les hooks React Query** (optionnel mais recommandé) :
   ```bash
   npm install -D orval
   # Crée orval.config.ts puis :
   npx orval
   ```

### Conventions API

- **Base URL dev** : `http://localhost:3000/v1`
- **Base URL prod** : `https://api.ai-sante.com/v1`
- **Auth** : header `Authorization: Bearer <accessToken>` sur toutes les routes sauf celles marquées `security: []`.
- **Pagination** : `?page=1&limit=20` → réponse `{ items, total, page, limit }`.
- **Erreurs** : format `{ statusCode, code, message, details? }`. Le champ `code` est **stable** (ex: `password_too_weak`, `consent_required`, `phone_already_used`) → utilise-le pour la traduction des messages.
- **Multilingue** : les contenus catalogue (maladies, exercices, médicaments) retournent `{ fr: "...", en?: "..." }`. Affiche selon `user.preferredLanguage` ou header `Accept-Language`.

### Refresh token

Le `accessToken` expire en 15 min. Implémente un **interceptor Axios** qui :
1. Sur erreur `401` avec code `token_expired`, appelle `POST /auth/refresh` avec le `refreshToken`.
2. Met à jour le store de tokens.
3. Rejoue la requête originale.
4. Si le refresh échoue → déconnexion + redirection `/auth?mode=login`.

---

## 5. Décisions de conception (validées)

| # | Décision | Impact côté front |
|---|---|---|
| 1 | Multi-tenant DB | Aucun impact UI patient/médecin. Visible uniquement dans le back-office admin/super_admin. |
| 2 | i18n FR V1 | Mets en place la structure `react-i18next` avec FR par défaut. EN sera ajouté plus tard. |
| 3 | Stockage médias hybride (R2 + Cloudinary) | Upload via URL signée demandée au backend (`POST /media/upload-url`). Jamais d'upload direct sans signature. |
| 4 | Validation médecin par admin humain | Médecin avec statut `pending` → écran "En cours de vérification" non bloquant. Statut `rejected` → écran rejet + bouton re-soumission. |
| 5 | Consentement RGPD granulaire | **Modale obligatoire** quand patient crée une relation avec un médecin (RDV, premier message). Cases à cocher pour scope. Voir Workflow 3 dans `03-workflows.md`. |
| 6 | Multi-tenant UX Option A | Pas de self-service "créer un cabinet" pour médecin. Médecin solo reste solo. Médecin invité par un centre rejoint via lien token. |
| 7 | 2 apps front séparées | Tu construis 2 projets distincts (voir section 2). |
| 8 | Super_admin avec 2FA TOTP | L'app `ops` exige TOTP au login (pas SMS). Utilise `otplib` ou équivalent côté front pour la partie UI du setup QR code. |

---

## 6. Workflows à respecter strictement

Lire le document **`03-workflows.md`** joint, en particulier :

- **Workflow 1** — Inscription patient avec OTP SMS (écran de saisie code 6 chiffres après register)
- **Workflow 2** — Inscription médecin : statut `incomplete_profile` → `pending` → `verified`/`rejected`. **Le médecin est bloqué hors de `/doctor/dashboard` tant que statut ≠ `verified`.** Le front honore `auth/me` → `redirect` qui indique où aller.
- **Workflow 3** — Consentement RGPD : modale obligatoire avec cases à cocher granulaires.
- **Workflow 4** — SafetyGate : avant chaque session de rééducation, appel `POST /rehab/safety-check`. Si `decision=block` → modale bloquante + suggestions alternatives. Si `decision=warn` → modale d'avertissement avec confirmation explicite.

---

## 7. Exigences UX/UI (CDC section 5)

### Responsive obligatoire
Chaque composant pensé **mobile d'abord**. Aucun écran ne doit déborder horizontalement sur mobile. Tester systématiquement sur 375px (iPhone SE) et 1440px (desktop).

### Page Auth (CDC priorité P0)
- Une seule route `/auth` avec `?mode=login` ou `?mode=register`.
- Desktop : split screen 50/50. Panneau vert en dégradé à gauche avec texte + bouton "Passer à inscription/connexion". Formulaire blanc avec ombre douce à droite.
- Mobile : une seule colonne, panneau vert caché, formulaire prioritaire, lien texte de bascule en bas.
- Boutons depuis landing : `/auth?mode=login` ou `/auth?mode=register` ouvrent directement le bon formulaire.

### Champs register
Ordre imposé : `nom`, `prenom`, `pays` (sélecteur liste internationale), `indicatif` (auto selon pays), `telephone` (numéro local), `email` (optionnel), `ville`, `motDePasse`, `RoleSelector` (patient/medecin).

### États UI obligatoires
Chaque écran doit gérer `loading`, `success`, `error`, `empty`. Messages humains en français, sans jargon technique.

### Design system
- Couleur primaire : **vert** (cohérent avec branding santé).
- Bordures arrondies douces.
- Ombres légères.
- Police lisible, contrastes WCAG AA minimum.

---

## 8. Méthodologie SCOMM

Le projet suit SCOMM Agile : **Spécification → Conception → Organisation → Mise en œuvre → Maintenance**.

Pour chaque fonctionnalité :
1. Lire la spec dans `03-workflows.md` ou le contrat OpenAPI.
2. Valider visuellement (responsive, accessibilité, états UI).
3. Tester manuellement le parcours utilisateur.
4. Aucune erreur console.
5. Definition of Done = responsive ✓ états UI ✓ compatible DTO backend ✓ pas d'erreur console ✓.

---

## 9. Sprints priorisés (alignés avec le backend)

| Sprint | Périmètre front | Endpoints back disponibles |
|---|---|---|
| 1 | Landing, /auth (login + register + OTP) | `/auth/register`, `/auth/verify-phone`, `/auth/login`, `/auth/refresh`, `/auth/me` |
| 2 | Onboarding médecin, écrans statut, back-office admin médecin | `/doctor/profile`, `/doctor/documents`, `/doctor/profile/submit`, `/admin/doctors/*` |
| 3 | Dashboard patient : maladies + traitements | `/diseases`, `/patient-diseases`, `/medications/search`, `/treatments` |
| 4 | Module rééducation : exercices, sessions, VR, SafetyGate | `/rehab/exercises`, `/rehab/safety-check`, `/rehab/sessions`, `/rehab/programs` |
| 5 | RDV, consentement RGPD, dashboard médecin (patients) | `/consents/*`, `/appointments/*`, `/doctor/patients/*` |
| 6 | Messagerie, notifications, advice messages | `/messaging/*`, `/notifications`, `/advice-messages` |
| 7 | Analytics dashboards patient/médecin, plans SaaS | `/analytics/patient`, `/analytics/doctor`, `/plans` |
| 8 | App `ops` super_admin (login 2FA + CRUD orgs) | `/super-admin/*` |

---

## 10. Configuration de démarrage

### Variables d'env (.env)
```
VITE_API_URL=http://localhost:3000/v1
VITE_ENV=development
```

### CORS
Le backend autorise par défaut `http://localhost:5173` (Vite dev) et `https://ai-sante.vercel.app`. Si tu utilises un autre port, dis-le pour qu'on ajuste le backend.

### Coordination avec le backend
- **Quand tu as besoin d'un nouvel endpoint** : décris-le clairement (méthode, URL, payload, réponse attendue) → le backend l'ajoute dans l'OpenAPI puis l'implémente.
- **Quand tu trouves une incohérence** : signale-la, on corrige l'OpenAPI (source de vérité) avant tout code.
- **Ne JAMAIS deviner un payload backend** : si l'OpenAPI n'est pas clair, demande clarification.

---

## 11. Principes éthiques non-négociables

1. **Aucun écran ne doit afficher un diagnostic médical automatique.** Les messages sont des "tendances", "alertes", "conseils de prudence" — jamais "vous avez X" ou "vous êtes guéri".
2. **Affichage RGPD transparent** : le patient doit toujours savoir ce qu'il partage et avec qui. Le médecin doit savoir ce à quoi il a accès (badge "Données limitées par consentement" si scope partiel).
3. **Pas de tracking analytics tiers** sur les écrans contenant des données médicales (Google Analytics autorisé uniquement sur landing + auth, jamais dashboards).

---

## 12. Fichiers fournis avec ce brief

1. **`README.md`** — Doc d'index générale du projet
2. **`01-mongodb-schema.md`** — Schéma DB (utile pour comprendre les relations, pas pour coder le front directement)
3. **`02-openapi.yaml`** — **TON CONTRAT, à consulter en permanence**
4. **`03-workflows.md`** — Parcours métier détaillés
5. **`BRIEF-FOR-CODEX.md`** — Ce document

---

## 13. Première action attendue de toi

1. **Lis intégralement** le `README.md`, ce brief, et `02-openapi.yaml`.
2. **Confirme** que tu as bien compris l'architecture (2 apps séparées, OpenAPI comme source de vérité, multi-tenant transparent, consentement RGPD obligatoire).
3. **Propose un plan de Sprint 1** : structure de projet React proposée, dépendances à installer, premiers écrans à livrer (landing + /auth + OTP).
4. **Pose toutes tes questions** avant d'écrire la moindre ligne de code.

Bonne route. Le backend est prêt à t'appuyer dès que tu commences.

— Brief rédigé par Claude (équipe backend), validé par Cedrick (porteur projet).
