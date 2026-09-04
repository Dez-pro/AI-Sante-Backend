# AI-Sante — Workflows critiques

Pseudo-code et diagrammes des parcours métier majeurs. Cible : alignement front/back et tests d'acceptation.

---

## Workflow 1 — Inscription patient (avec OTP SMS)

```
┌─────────┐                  ┌──────────┐                  ┌─────────┐         ┌────────┐
│ Patient │                  │ Frontend │                  │ Backend │         │ Twilio │
└────┬────┘                  └────┬─────┘                  └────┬────┘         └───┬────┘
     │ Remplit /auth?mode=register │                            │                  │
     │ (form + role=patient)       │                            │                  │
     ├────────────────────────────►│                            │                  │
     │                             │ POST /auth/register        │                  │
     │                             ├───────────────────────────►│                  │
     │                             │                            │ Validation DTO   │
     │                             │                            │ Check unicité    │
     │                             │                            │ phoneE164/email  │
     │                             │                            │ Hash password    │
     │                             │                            │ Crée Organization│
     │                             │                            │ (type=personal)  │
     │                             │                            │ Crée User        │
     │                             │                            │   role=patient   │
     │                             │                            │   status=active  │
     │                             │                            │ Gen OTP 6 chiffres│
     │                             │                            │ Stocke hash OTP  │
     │                             │                            │ TTL 10 min       │
     │                             │                            │ AuditLog         │
     │                             │                            │ Send OTP ───────►│
     │                             │ 201 { userId,              │                  │
     │                             │      verificationRequired, │                  │
     │                             │      nextStep:verify_phone}│                  │
     │                             │◄───────────────────────────│                  │
     │  Affiche écran OTP          │                            │                  │
     │◄────────────────────────────│                            │                  │
     │                                                                             │
     │  Reçoit SMS ◄───────────────────────────────────────────────────────────────│
     │                                                                             │
     │ Saisit code                  │                                              │
     ├────────────────────────────►│                                               │
     │                             │ POST /auth/verify-phone                       │
     │                             ├───────────────────────────►│                  │
     │                             │                            │ Vérifie hash OTP │
     │                             │                            │ phoneVerifiedAt  │
     │                             │                            │ Gen JWT + Refresh│
     │                             │                            │ AuditLog         │
     │                             │ 200 { accessToken,         │                  │
     │                             │       refreshToken,        │                  │
     │                             │       user,                │                  │
     │                             │       redirect:patient_..} │                  │
     │                             │◄───────────────────────────│                  │
     │ Redirige vers               │                            │                  │
     │ /patient/dashboard          │                            │                  │
     │◄────────────────────────────│                            │                  │
```

**Règles métier** :
- Téléphone E.164 unique (un compte par numéro).
- Email optionnel ; si fourni, doit être unique (sparse index).
- Password bcrypt cost 12, min 10 chars (1 maj, 1 min, 1 chiffre, 1 spécial).
- OTP : 6 chiffres, max 5 tentatives, TTL 10 min, rate-limit `/auth/resend-otp` à 1/min.
- Si OTP invalide 5 fois → bloque le compte 1h.

**Tests d'acceptation** :
- Inscription valide → user créé, OTP envoyé, accès dashboard après vérif.
- Téléphone déjà pris → 409 Conflict.
- Password faible → 400 avec code stable `password_too_weak`.
- 5 OTP faux → blocage temporaire.

---

## Workflow 2 — Inscription médecin + validation admin

```
┌─────────┐         ┌─────────┐         ┌───────┐         ┌────────┐
│ Médecin │         │ Backend │         │ Admin │         │ Notif. │
└────┬────┘         └────┬────┘         └───┬───┘         └───┬────┘
     │ POST /auth/register (role=medecin)   │                 │
     ├─────────────────►│                   │                 │
     │                  │ Crée User         │                 │
     │                  │ Crée DoctorProfile│                 │
     │                  │  doctorStatus=    │                 │
     │                  │  INCOMPLETE_PROFILE                 │
     │                  │ OTP SMS                              │
     │  Verify-phone ──►│                                      │
     │  Login OK        │                                      │
     │  redirect:       │                                      │
     │   doctor_onboarding                                     │
     │                                                          │
     │  Complète profil pro                                     │
     │  POST /doctor/profile                                    │
     ├─────────────────►│                                      │
     │  POST /doctor/documents x N (license, diploma, id_card) │
     ├─────────────────►│ Upload R2 privé                       │
     │                  │                                      │
     │  POST /doctor/profile/submit                            │
     ├─────────────────►│ Vérifie complétude (champs + docs)   │
     │                  │  - licenseNumber                     │
     │                  │  - specialty                         │
     │                  │  - structureType                     │
     │                  │  - documents: license + id_card min  │
     │                  │ Si OK → doctorStatus=PENDING         │
     │                  │ submittedAt=now                      │
     │                  │ AuditLog 'doctor.submit'             │
     │                  │ Crée notif admin ────────────────────►
     │  200 status=pending                                     │
     │◄─────────────────│                                      │
     │  redirect:doctor_pending (écran "en cours de vérif")    │
     │                                                          │
     │                  │ Admin login                          │
     │                  │ GET /admin/doctors?status=pending    │
     │                  │◄─────────────────────────────────────│
     │                  │ GET /admin/doctors/{id}              │
     │                  │ GET signed URLs documents (5 min)    │
     │                  │ Consulte docs                        │
     │                  │ PATCH /admin/doctors/{id}/verify     │
     │                  │  body: { decision: verified }        │
     │                  │  ou: { decision: rejected,           │
     │                  │        rejectionReason: "..." }      │
     │                  │ doctorStatus=VERIFIED|REJECTED       │
     │                  │ reviewedAt, reviewedBy               │
     │                  │ AuditLog 'doctor.verify'             │
     │                  │ Notif au médecin ────────────────────►
     │  Reçoit notif (SMS + email + in-app)                    │
     │◄──────────────────────────────────────────────────────── │
     │                                                          │
     │ Login                                                    │
     │  Si VERIFIED → redirect: doctor_dashboard                │
     │  Si REJECTED → écran rejet + bouton "Re-soumettre"      │
     │   (peut éditer profil + re-upload docs, status revient   │
     │    à PENDING)                                            │
```

**Guards backend appliqués** :
- `JwtGuard` + `RolesGuard(MEDECIN)` + `DoctorStatusGuard(VERIFIED)` sur toutes les routes médecin métier (`/doctor/patients`, `/appointments POST`, `/messaging/*` côté médecin…).
- Routes `/doctor/profile`, `/doctor/documents`, `/doctor/profile/submit` accessibles dès `INCOMPLETE_PROFILE`/`REJECTED`.
- Route `/auth/me` retourne `redirect` = `doctor_onboarding` | `doctor_pending` | `doctor_dashboard` selon statut.

---

## Workflow 3 — Consentement de partage médecin (RGPD)

Déclenché automatiquement au premier événement qui crée une relation patient-médecin :
- Patient prend un RDV avec un médecin.
- Patient envoie un premier message à un médecin.
- Patient ajoute un médecin référent dans son profil.

```
┌─────────┐                      ┌─────────┐
│ Patient │                      │ Backend │
└────┬────┘                      └────┬────┘
     │ Action déclenchante              │
     │ (ex: POST /appointments)         │
     ├─────────────────────────────────►│
     │                                  │ Vérifie : DataSharingConsent
     │                                  │  patient=X, doctor=Y existe ?
     │                                  │
     │                                  │ ➤ Non existe : crée avec status=PENDING
     │                                  │   scope = tout à false
     │                                  │   Retourne 200 + flag "consent_required":true
     │  Front affiche modale OBLIGATOIRE│
     │  "Que souhaitez-vous partager ?" │
     │  Patient coche les cases :       │
     │    ☑ Sessions de rééducation     │
     │    ☑ Traitements                 │
     │    ☑ Maladies                    │
     │    ☐ Données VR détaillées       │
     │    ☑ Messagerie                  │
     │  + bouton "Refuser tout partage" │
     │                                  │
     │ POST /consents/with-doctor/{id}  │
     │  body: { scope: { ... } }        │
     ├─────────────────────────────────►│
     │                                  │ status=GRANTED si au moins
     │                                  │  une case cochée
     │                                  │ status=REVOKED si tout décoché
     │                                  │ grantedAt=now
     │                                  │ ipAddress, userAgent stockés
     │                                  │ AuditLog 'consent.grant'
     │                                  │
     │  Action initiale poursuit        │
     │  (RDV créé, etc.)                │
     │◄─────────────────────────────────│
```

**Côté médecin** :
- Endpoint `GET /doctor/patients/{patientId}/summary` retourne **uniquement les champs autorisés** par `scope`.
- Si `scope.rehabSessions=false` → `recentSessions: []` + flag `restrictedFields: ["rehabSessions"]`.
- Le médecin sait toujours quels accès il a (transparence).

**Révocation à tout moment** :
- `POST /consents/with-doctor/{id}/revoke` → status=REVOKED.
- AuditLog `consent.revoke`.
- Médecin perd l'accès immédiatement (cache invalidé).

**Rappel non-bloquant** :
- Cron quotidien : pour chaque patient avec ≥1 médecin assigné mais 0 scope=true depuis 7+ jours → crée `AdviceMessage` type `share_data_reminder` (severity=info).

---

## Workflow 4 — Session de rééducation avec SafetyGate

```
┌─────────┐                      ┌─────────┐                    ┌──────────┐
│ Patient │                      │ Backend │                    │ Données  │
└────┬────┘                      └────┬────┘                    │ patient  │
     │ Choisit exercice X                │                       └──────────┘
     │ POST /rehab/safety-check          │
     │  body: { exerciseId: X }          │
     ├─────────────────────────────────►│
     │                                  │ Charge Exercise X
     │                                  │ Charge patient context :
     │                                  │  - Treatments actifs
     │                                  │  - MedicationLogs récents (24h)
     │                                  │  - Dernières RehabSessions (douleur/fatigue)
     │                                  │  - PatientDiseases actives
     │                                  │ Évalue règles SafetyGate :
     │                                  │
     │                                  │ ╔════ RÈGLES (extensibles) ════╗
     │                                  │ ║ R1: Si exercise.safetyTags    ║
     │                                  │ ║   contient "no_after_meds:X"  ║
     │                                  │ ║   et MedicationLog status=    ║
     │                                  │ ║   taken sur médicament X      ║
     │                                  │ ║   < medication.requiresRest...║
     │                                  │ ║   .hours → BLOCK              ║
     │                                  │ ║                               ║
     │                                  │ ║ R2: Si dernières 3 sessions  ║
     │                                  │ ║   painLevel >= 8 → WARN       ║
     │                                  │ ║                               ║
     │                                  │ ║ R3: Si fatigueLevel last >= 9 ║
     │                                  │ ║   < 4h → WARN                 ║
     │                                  │ ║                               ║
     │                                  │ ║ R4: Si "vertigo_risk" et      ║
     │                                  │ ║   traitement avec interaction ║
     │                                  │ ║   "dizziness" → BLOCK         ║
     │                                  │ ║                               ║
     │                                  │ ║ R5: Si vrConfig requiert      ║
     │                                  │ ║   device non déclaré → BLOCK  ║
     │                                  │ ╚═══════════════════════════════╝
     │                                  │
     │ 200 SafetyCheckResult            │
     │  { passed, decision,             │
     │    warnings, blockedReason,      │
     │    alternativeExerciseIds }      │
     │◄─────────────────────────────────│
     │                                  │
     │ Si decision=block : modale       │
     │ "Exercice déconseillé : ..."     │
     │ + suggestions alternatives        │
     │                                  │
     │ Si decision=warn : modale         │
     │ "Attention : ... Continuer ?"    │
     │ Patient confirme                  │
     │                                  │
     │ POST /rehab/sessions             │
     │  body: { exerciseId, diseaseId } │
     ├─────────────────────────────────►│ Re-vérifie SafetyGate
     │                                  │  (anti-bypass)
     │                                  │ Si block → 423 Locked
     │                                  │ Si OK → crée RehabSession
     │                                  │  status=in_progress
     │                                  │  startedAt=now
     │                                  │  safetyGateResult stocké
     │ 201 RehabSession                 │
     │◄─────────────────────────────────│
     │                                  │
     │ Réalise l'exercice (VR ou écran) │
     │                                  │
     │ POST /rehab/sessions/{id}/complete│
     │  body: { durationSeconds,        │
     │    painLevel, fatigueLevel,      │
     │    satisfactionLevel,            │
     │    patientComment, vrData? }     │
     ├─────────────────────────────────►│
     │                                  │ Met à jour session :
     │                                  │  status=completed
     │                                  │  completedAt=now
     │                                  │ Recalcule BI patient (async)
     │                                  │ Évalue règles AdviceMessage :
     │                                  │  - Si 5 sessions/semaine →
     │                                  │    advice type=progress_positive
     │                                  │  - Si painLevel en hausse 3
     │                                  │    sessions consécutives →
     │                                  │    advice type=safety_alert
     │                                  │ AuditLog 'rehab.session.complete'
     │ 200 RehabSession                 │
     │◄─────────────────────────────────│
```

**Note éthique** : aucun message ne dit *« vous allez mieux »* ou *« vous avez tel diagnostic »*. Tous les `AdviceMessage` sont formulés en tendances/alertes prudentes : *« Votre régularité s'améliore »*, *« Vous avez signalé une douleur élevée 3 fois cette semaine, parlez-en à votre médecin »*.

---

## Workflow 5 — Multi-tenant : création et appartenance (Option A V1)

### 5.1 — Organisation `personal` (automatique, invisible)

Déclenchée à chaque `POST /auth/register` (patient ou médecin) :

```
POST /auth/register
  → Transaction Mongo :
      1. Crée Organization {
           type: 'personal',
           name: "{firstName} {lastName} (personal)",
           ownerId: <newUser._id>,
           plan: 'free',
           country, city (depuis register)
         }
      2. Crée User { ..., organizationId: <newOrg._id> }
      3. Si role=medecin : crée DoctorProfile lié
  → OTP SMS
```

**Côté UX** : aucune mention de l'organisation dans le front patient/médecin solo. C'est purement technique.

---

### 5.2 — Organisation `clinic` / `ngo` / `hospital` (super_admin uniquement)

```
┌────────────┐                    ┌─────────┐                    ┌────────────┐
│ super_admin│                    │ Backend │                    │ Admin centre│
└─────┬──────┘                    └────┬────┘                    └─────┬──────┘
      │ Reçoit demande commerciale     │                                │
      │ (hors plateforme)              │                                │
      │                                │                                │
      │ POST /super-admin/organizations│                                │
      │  { type: 'clinic', name, ...,  │                                │
      │    adminFirstName, adminPhoneE164, │                            │
      │    plan: 'centre' }            │                                │
      ├───────────────────────────────►│                                │
      │                                │ Transaction :                  │
      │                                │ 1. Crée Organization           │
      │                                │ 2. Crée User                   │
      │                                │     role=admin                 │
      │                                │     organizationId=newOrg._id  │
      │                                │ 3. Génère password temporaire  │
      │                                │ 4. AuditLog 'org.create'       │
      │                                │ 5. Envoie SMS + email à        │
      │                                │    l'admin avec credentials    │
      │                                │    + lien de première connexion│
      │ 201 { organization, adminUser }│                                │
      │◄───────────────────────────────│                                │
      │                                │                                │
      │                                │ Reçoit SMS/email ──────────────►
      │                                │                                │
      │                                │      Login avec mot de passe   │
      │                                │      temporaire                │
      │                                │      → forcé à changer le MDP  │
      │                                │      au premier login          │
      │                                │      → accès /organization/me  │
      │                                │      → invite ses médecins     │
      │                                │      via POST /organizations/  │
      │                                │      me/invitations            │
```

---

### 5.3 — Invitation médecin → org existante

```
┌─────────────┐              ┌─────────┐              ┌──────────┐
│ Admin centre│              │ Backend │              │  Médecin │
└──────┬──────┘              └────┬────┘              └─────┬────┘
       │ POST /organizations/me/invitations            │
       │  { targetPhoneE164, targetRole: 'medecin' }   │
       ├──────────────────────────►│                   │
       │                           │ Génère token 32o  │
       │                           │ Stocke tokenHash  │
       │                           │ Crée Invitation   │
       │                           │  status=pending   │
       │                           │  expiresAt=now+7j │
       │                           │ Envoie SMS/email  │
       │                           │ avec lien :       │
       │                           │ /invitations/     │
       │                           │   accept?token=X  │
       │ 201 Invitation            │                   │
       │◄──────────────────────────│ ──────────────────►
       │                           │                   │
       │                           │      Médecin clique le lien :
       │                           │       a) S'il n'a PAS de compte :
       │                           │          → Register avec inviteToken pré-rempli
       │                           │          → User créé directement avec
       │                           │            organizationId = invitation.org
       │                           │          → DoctorProfile créé,
       │                           │            doctorStatus=INCOMPLETE_PROFILE
       │                           │       b) S'il a DÉJÀ un compte personal :
       │                           │          → Login normal
       │                           │          → POST /organizations/invitations/accept
       │                           │          → Transaction :
       │                           │              - Vérifie token, status=pending,
       │                           │                non expiré
       │                           │              - user.organizationId = newOrg._id
       │                           │              - Migration données scopées
       │                           │                (treatments, rehabSessions, etc.
       │                           │                 conservés car patientId stable,
       │                           │                 mais leur organizationId mis à jour)
       │                           │              - L'ancienne org personal devient
       │                           │                orpheline → marquée isActive=false
       │                           │              - Invitation.status=accepted
       │                           │              - AuditLog 'org.member.join'
```

**Note importante (Option A)** : la création d'invitation est exposée mais **dans la pratique V1 elle n'est utilisable que par les admins de centres/ONG/hôpitaux** créés par super_admin. Un médecin solo en organisation `personal` n'a pas accès à ces endpoints (guard `OrgTypeGuard` exclut `personal`).

---

## Workflow 6 — Cohérence multi-tenant (techniquement)

À chaque requête authentifiée :

```
┌──────────────┐
│ JwtAuthGuard │  Vérifie JWT, charge user complet (incluant organizationId)
└──────┬───────┘
       │
┌──────▼───────┐
│ TenantContext│  Injecte organizationId dans le contexte de la requête
│ Interceptor  │  (RequestContext / ALS)
└──────┬───────┘
       │
┌──────▼───────┐
│ Service      │  Toutes les queries Mongoose injectent automatiquement
│ Layer        │  { organizationId: ctx.organizationId } dans le filtre
│              │  via un plugin Mongoose global.
└──────────────┘
```

**Garde-fous** :
- Plugin Mongoose `tenantScope` qui ajoute `organizationId` à tous les `find`, `findOne`, `update`, `delete` sauf si flag `bypassTenant=true` (réservé super_admin).
- Test unitaire obligatoire : pour chaque service, vérifier qu'une requête patient de l'org A ne peut JAMAIS voir une ressource de l'org B.
- AuditLog enregistre `organizationId` pour toute action.

**Exceptions explicites** (`bypassTenant`) :
- `diseases` (catalogue global)
- `medications` (catalogue global)
- `exercises` (catalogue global standard ; les programmes custom sont scopés org)
- `plans` (référentiel global)
- Admin platform (`super_admin`) sur `/admin/*`.

---

## Workflow 7 — Refresh token rotation

```
Access token : 15 min (JWT signé HS256, claims = { sub, role, orgId, doctorStatus? })
Refresh token : 30 jours (opaque, stocké hashé en DB)

POST /auth/refresh { refreshToken }
  → Vérifie tokenHash existe + non révoqué + non expiré
  → Génère NOUVEAU refresh token
  → Ancien refresh token = revokedAt=now, replacedBy=nouveau._id
  → Retourne nouveaux access + refresh
  → AuditLog 'auth.refresh'

Détection de vol :
  → Si un refresh token déjà révoqué (replacedBy != null) est re-présenté
     → on révoque TOUTE la chaîne pour ce user
     → AuditLog 'auth.suspicious_refresh'
     → Notif au user
```

---

## Workflow 8 — Suppression de compte (RGPD : droit à l'effacement)

```
POST /users/me/delete-account (auth requis)
  → Demande confirmation par OTP SMS
  → Une fois OTP validé :
     - Soft-delete user (deletedAt=now)
     - Soft-delete cascade : doctorProfile, treatments, patientDiseases, rehabSessions
     - Anonymise messages envoyés (content remplacé par "[supprimé]", senderId conservé pour cohérence threads)
     - Révoque tous refreshTokens et consents
     - AuditLog 'user.delete_request'
     - Job async : purge complète au bout de 30 jours (sauf auditLogs conservés 7 ans pour conformité)
     - Email/SMS de confirmation
  → 204
```

---

## Définition of Done (rappel SFD)

Une fonctionnalité backend est terminée si :
- DTO + validation class-validator OK.
- Guards (JWT, Roles, DoctorStatus, Tenant) appliqués.
- AuditLog si action sensible.
- Tests unitaires service (happy + edge cases + tenant isolation).
- Test d'intégration au moins 1 (E2E supertest).
- OpenAPI à jour (généré depuis décorateurs Nest).
- Aucun champ sensible retourné en clair sans contrôle.
- Documenté dans le backlog SCOMM.
