# AI-Sante — Schéma MongoDB définitif

**Version** : 1.0 · **Cible** : MongoDB Atlas + Mongoose (NestJS)

## Conventions générales

- `_id` : ObjectId Mongo natif partout.
- `organizationId` : **présent sur toutes les collections métier** (multi-tenant). Pour les utilisateurs solo, une `Organization` personnelle est créée automatiquement.
- `createdAt` / `updatedAt` : ajoutés par Mongoose (`timestamps: true`).
- `deletedAt` (nullable) : soft-delete pour les entités sensibles (users, treatments, rehabSessions).
- Champs multilingues : objet `{ fr: string, en?: string, ... }`.
- Données médicales sensibles chiffrées au repos via MongoDB Field-Level Encryption (CSFLE) — flag `🔒` dans le schéma.
- Index obligatoires en gras.

---

## 1. `organizations`

Représente une structure (centre, ONG, cabinet, hôpital) ou une organisation personnelle (invisible) d'un user solo.

**Règles de création V1 (Option A)** :
- Type `personal` : créée **automatiquement** au `register` de chaque user. Invisible pour l'utilisateur.
- Types `clinic` / `ngo` / `hospital` : créés **uniquement par un super_admin** via back-office.
- Pas de création self-service de cabinet par médecin en V1 (reporté V2).

| Champ | Type | Notes |
|---|---|---|
| `_id` | ObjectId | |
| `type` | enum | `personal` \| `clinic` \| `ngo` \| `hospital` |
| `name` | string | Pour `personal` : `"{firstName} {lastName} (personal)"` |
| `slug` | string \| null | **unique sparse** Pour URL custom des centres |
| `country` | string (ISO 3166-1 alpha-2) | |
| `city` | string | |
| `ownerId` | ObjectId → users | Créateur/admin principal de l'organisation |
| `adminIds` | ObjectId[] → users | Admins additionnels (centre/ONG seulement) |
| `plan` | enum | `free` \| `premium_patient` \| `pro_medecin` \| `centre` |
| `planExpiresAt` | Date \| null | Pour future facturation |
| `settings` | object | `{ defaultLanguage, timezone, logoUrl?, primaryColor? }` |
| `isActive` | boolean | |
| `createdByAdminId` | ObjectId → users \| null | Super_admin qui a créé (audit) |

**Index** : `{ ownerId: 1 }`, `{ type: 1, country: 1 }`, **`{ slug: 1 } unique sparse`**.

**Note importante** : les `users` ont un `organizationId` qui pointe vers leur org. Un user appartient à **une seule** organisation à un instant T. Changer d'organisation (ex: médecin rejoint un centre) = opération admin transactionnelle qui met à jour `user.organizationId` et migre les données scopées.

---

## 2. `users`

Tous les utilisateurs (patient, médecin, admin, super_admin).

| Champ | Type | Notes |
|---|---|---|
| `_id` | ObjectId | |
| `organizationId` | ObjectId → organizations | Multi-tenant |
| `firstName` | string | |
| `lastName` | string | |
| `country` | string (ISO) | |
| `city` | string | |
| `phoneCountryCode` | string | Ex : `+229` |
| `phone` | string | Numéro local |
| `phoneE164` | string | **unique** Format E.164 normalisé `+22912345678` |
| `email` | string \| null | optionnel, **unique sparse** |
| `passwordHash` | string | bcrypt (cost 12) |
| `role` | enum | `patient` \| `medecin` \| `admin` \| `super_admin` |
| `preferredLanguage` | string | `fr` par défaut |
| `status` | enum | `active` \| `inactive` \| `suspended` |
| `phoneVerifiedAt` | Date \| null | |
| `emailVerifiedAt` | Date \| null | |
| `twoFactorEnabled` | boolean | Obligatoire pour médecin/admin |
| `lastLoginAt` | Date \| null | |
| `avatarUrl` | string \| null | Cloudinary URL |
| `dateOfBirth` | Date \| null 🔒 | Patient seulement |
| `gender` | enum \| null 🔒 | `male` \| `female` \| `other` \| `prefer_not_to_say` |
| `deletedAt` | Date \| null | Soft delete |

**Index** : **`{ phoneE164: 1 } unique`**, **`{ email: 1 } unique sparse`**, `{ organizationId: 1, role: 1 }`.

---

## 3. `doctorProfiles`

Profil professionnel d'un médecin (1-1 avec un user de rôle `medecin`).

| Champ | Type | Notes |
|---|---|---|
| `_id` | ObjectId | |
| `userId` | ObjectId → users | **unique** |
| `organizationId` | ObjectId → organizations | |
| `licenseNumber` | string | Numéro d'ordre |
| `licenseCountry` | string | |
| `specialty` | string | Depuis liste contrôlée |
| `subSpecialties` | string[] | Optionnel |
| `structureType` | enum | `private_office` \| `hospital` \| `clinic` \| `ngo` \| `freelance` |
| `structureName` | string \| null | |
| `bio` | object multilingue \| null | `{ fr, en? }` |
| `languagesSpoken` | string[] | Codes ISO |
| `documents` | array | Voir sous-schéma ci-dessous |
| `doctorStatus` | enum | `incomplete_profile` \| `pending` \| `verified` \| `rejected` \| `suspended` |
| `submittedAt` | Date \| null | Passage à `pending` |
| `reviewedAt` | Date \| null | |
| `reviewedBy` | ObjectId → users \| null | Admin qui a validé/rejeté |
| `rejectionReason` | string \| null | |
| `verifiedAt` | Date \| null | |
| `acceptingNewPatients` | boolean | Défaut true après validation |

**Sous-schéma `documents[]`** :
```
{
  type: 'license' | 'diploma' | 'id_card' | 'other',
  storageKey: string,          // Clé R2 (privée)
  fileName: string,
  mimeType: string,
  uploadedAt: Date,
  size: number
}
```

**Index** : **`{ userId: 1 } unique`**, `{ doctorStatus: 1, submittedAt: 1 }`, `{ specialty: 1, organizationId: 1 }`.

---

## 4. `diseases`

Catalogue global des pathologies (référentiel partagé).

| Champ | Type | Notes |
|---|---|---|
| `_id` | ObjectId | |
| `code` | string | **unique** Ex: `STROKE`, `PARKINSON_MILD`, `DIABETES_T2` |
| `name` | object multilingue | `{ fr: "AVC", en: "Stroke" }` |
| `category` | enum | `neurological` \| `musculoskeletal` \| `metabolic` \| `cognitive` \| `post_surgical` \| `other` |
| `description` | object multilingue | |
| `commonSymptoms` | object multilingue { fr: string[], en?: string[] } | |
| `precautions` | object multilingue { fr: string[], en?: string[] } | Alertes générales |
| `relatedExerciseTags` | string[] | Liens avec exercices |
| `severityLevels` | string[] | `mild` \| `moderate` \| `severe` |
| `isActive` | boolean | |
| `createdBy` | ObjectId → users | Admin qui a créé |

**Index** : **`{ code: 1 } unique`**, `{ category: 1, isActive: 1 }`.

---

## 5. `patientDiseases`

Maladies actives d'un patient (relation N-N enrichie).

| Champ | Type | Notes |
|---|---|---|
| `_id` | ObjectId | |
| `patientId` | ObjectId → users | |
| `diseaseId` | ObjectId → diseases | |
| `organizationId` | ObjectId → organizations | |
| `status` | enum | `active` \| `paused` \| `resolved` |
| `severity` | string \| null | Ex: `moderate` |
| `diagnosedAt` | Date \| null 🔒 | Date du diagnostic médical (informatif) |
| `startedAt` | Date | Date d'ajout sur la plateforme |
| `endedAt` | Date \| null | |
| `notes` | string \| null 🔒 | Notes patient privées |

**Index** : `{ patientId: 1, status: 1 }`, **`{ patientId: 1, diseaseId: 1 } unique`**.

---

## 6. `medications`

Base de connaissances **vérifiée** sur les médicaments (alimentée par admin, **pas par IA**).

| Champ | Type | Notes |
|---|---|---|
| `_id` | ObjectId | |
| `name` | object multilingue | |
| `inn` | string | Dénomination commune internationale |
| `category` | string | |
| `knownSideEffects` | object multilingue { fr: string[], en?: string[] } | |
| `precautions` | object multilingue | Conditions de prudence avant exercice |
| `interactions` | string[] | Codes d'autres médicaments |
| `requiresRestBeforeExercise` | object | `{ enabled: boolean, hours: number }` Pour SafetyGate |
| `source` | string | Source vérifiée (ANSM, FDA, OMS, doc médecin) |
| `sourceUrl` | string \| null | |
| `isActive` | boolean | |
| `verifiedBy` | ObjectId → users | Admin |
| `verifiedAt` | Date | |

**Index** : `{ inn: 1 }`, `{ 'name.fr': 'text', 'name.en': 'text' }` pour la recherche.

---

## 7. `treatments`

Traitements d'un patient (lien patient ↔ médicament avec posologie).

| Champ | Type | Notes |
|---|---|---|
| `_id` | ObjectId | |
| `patientId` | ObjectId → users | |
| `medicationId` | ObjectId → medications | |
| `relatedDiseaseId` | ObjectId → patientDiseases \| null | |
| `organizationId` | ObjectId → organizations | |
| `dosage` | string 🔒 | Ex: `500mg` |
| `frequency` | object 🔒 | `{ timesPerDay: 2, intervalHours?: 12 }` |
| `intakeTimes` | string[] 🔒 | Ex: `["08:00", "20:00"]` |
| `startDate` | Date | |
| `endDate` | Date \| null | |
| `prescribedBy` | string \| null | Nom du prescripteur (texte libre, le médecin de la plateforme peut être lié via doctorId) |
| `prescribedByDoctorId` | ObjectId → users \| null | Si médecin AI-Sante |
| `notes` | string \| null 🔒 | |
| `isActive` | boolean | |
| `deletedAt` | Date \| null | |

**Index** : `{ patientId: 1, isActive: 1 }`, `{ patientId: 1, startDate: -1 }`.

---

## 8. `medicationLogs`

Prises de médicaments enregistrées (pour BI + SafetyGate).

| Champ | Type | Notes |
|---|---|---|
| `_id` | ObjectId | |
| `patientId` | ObjectId → users | |
| `treatmentId` | ObjectId → treatments | |
| `takenAt` | Date | |
| `status` | enum | `taken` \| `missed` \| `skipped` |
| `notes` | string \| null | |

**Index** : `{ patientId: 1, takenAt: -1 }`, `{ treatmentId: 1, takenAt: -1 }`.

---

## 9. `exercises`

Catalogue global des exercices de rééducation.

| Champ | Type | Notes |
|---|---|---|
| `_id` | ObjectId | |
| `code` | string | **unique** |
| `title` | object multilingue | |
| `description` | object multilingue | |
| `relatedDiseaseIds` | ObjectId[] → diseases | Maladies ciblées |
| `category` | enum | `motor` \| `cognitive` \| `respiratory` \| `balance` \| `flexibility` \| `educational` |
| `mediaType` | enum | `text` \| `image` \| `video` \| `animation` \| `vr` |
| `mediaUrl` | string | URL Cloudinary/R2 |
| `thumbnailUrl` | string \| null | |
| `durationSeconds` | number | Durée indicative |
| `intensity` | enum | `low` \| `medium` \| `high` |
| `level` | enum | `beginner` \| `intermediate` \| `advanced` |
| `instructions` | object multilingue { fr: string[], en?: string[] } | Étapes |
| `safetyTags` | string[] | Ex: `["no_after_meds:warfarin", "vertigo_risk"]` |
| `isVrEnabled` | boolean | |
| `vrConfig` | object \| null | `{ device: ["quest", "webxr"], minVersion: ... }` |
| `requiredPlan` | enum | `free` \| `premium` \| `pro` |
| `isActive` | boolean | |
| `createdBy` | ObjectId → users | Admin |

**Index** : **`{ code: 1 } unique`**, `{ relatedDiseaseIds: 1, isActive: 1 }`, `{ category: 1, level: 1 }`.

---

## 10. `rehabPrograms`

Séquence d'exercices (programme standard ou personnalisé par médecin).

| Champ | Type | Notes |
|---|---|---|
| `_id` | ObjectId | |
| `name` | object multilingue | |
| `description` | object multilingue | |
| `diseaseId` | ObjectId → diseases | |
| `level` | string | |
| `exercises` | array | `[{ exerciseId, order, repetitions?, durationSeconds? }]` |
| `type` | enum | `standard` \| `custom` |
| `createdByDoctorId` | ObjectId → users \| null | Si custom |
| `assignedToPatientId` | ObjectId → users \| null | Si custom assigné |
| `organizationId` | ObjectId → organizations | |
| `isActive` | boolean | |

**Index** : `{ diseaseId: 1, type: 1 }`, `{ assignedToPatientId: 1 }`.

---

## 11. `rehabSessions`

Exécution d'un exercice/programme par un patient.

| Champ | Type | Notes |
|---|---|---|
| `_id` | ObjectId | |
| `patientId` | ObjectId → users | |
| `organizationId` | ObjectId → organizations | |
| `exerciseId` | ObjectId → exercises | |
| `programId` | ObjectId → rehabPrograms \| null | Si dans un programme |
| `diseaseId` | ObjectId → diseases | Maladie ciblée à ce moment |
| `startedAt` | Date | |
| `completedAt` | Date \| null | |
| `durationSeconds` | number | |
| `status` | enum | `in_progress` \| `completed` \| `abandoned` \| `blocked_by_safety` |
| `painLevel` | number (0-10) 🔒 | Auto-évaluation |
| `fatigueLevel` | number (0-10) 🔒 | Auto-évaluation |
| `satisfactionLevel` | number (0-10) | Auto-évaluation |
| `patientComment` | string \| null 🔒 | |
| `safetyGateResult` | object | `{ passed: bool, warnings: [...], blockedReason?: string }` |
| `vrData` | object \| null | Voir sous-schéma |
| `deviceInfo` | object | `{ platform, userAgent, ... }` |

**Sous-schéma `vrData`** (V1 minimal) :
```
{
  device: string,          // "Quest 3", "WebXR Generic"
  appVersion: string,
  immersiveMode: boolean,
  vrSessionDurationSeconds: number,
  // V2+ : extensions capteurs (anonymisées si BI globale)
}
```

**Index** : `{ patientId: 1, startedAt: -1 }`, `{ patientId: 1, diseaseId: 1, status: 1 }`, `{ organizationId: 1, startedAt: -1 }`.

---

## 12. `dataSharingConsents`

Consentements explicites du patient pour partage de données (RGPD).

| Champ | Type | Notes |
|---|---|---|
| `_id` | ObjectId | |
| `patientId` | ObjectId → users | |
| `doctorId` | ObjectId → users | Médecin destinataire du partage |
| `scope` | object | `{ rehabSessions: bool, treatments: bool, diseases: bool, vrDetails: bool, messages: bool }` |
| `grantedAt` | Date \| null | |
| `revokedAt` | Date \| null | |
| `status` | enum | `pending` \| `granted` \| `revoked` |
| `lastReminderAt` | Date \| null | |
| `ipAddress` | string | Pour la preuve RGPD |
| `userAgent` | string | |

**Index** : **`{ patientId: 1, doctorId: 1 } unique`**, `{ status: 1 }`.

---

## 13. `appointments`

| Champ | Type | Notes |
|---|---|---|
| `_id` | ObjectId | |
| `patientId` | ObjectId → users | |
| `doctorId` | ObjectId → users | |
| `organizationId` | ObjectId → organizations | |
| `scheduledAt` | Date | |
| `durationMinutes` | number | |
| `mode` | enum | `in_person` \| `video` \| `phone` |
| `status` | enum | `requested` \| `confirmed` \| `cancelled` \| `completed` \| `no_show` |
| `reason` | string \| null 🔒 | |
| `notes` | string \| null 🔒 | |
| `cancelledBy` | enum \| null | `patient` \| `doctor` \| `admin` |
| `cancellationReason` | string \| null | |

**Index** : `{ doctorId: 1, scheduledAt: 1 }`, `{ patientId: 1, scheduledAt: -1 }`.

---

## 14. `doctorAvailabilities`

Créneaux de disponibilité des médecins.

| Champ | Type | Notes |
|---|---|---|
| `_id` | ObjectId | |
| `doctorId` | ObjectId → users | |
| `weekday` | number (0-6) | 0 = dimanche |
| `startTime` | string | `HH:mm` |
| `endTime` | string | `HH:mm` |
| `slotDurationMinutes` | number | Défaut 30 |
| `mode` | enum[] | Modes acceptés |
| `validFrom` | Date | |
| `validUntil` | Date \| null | |
| `isActive` | boolean | |

**Index** : `{ doctorId: 1, weekday: 1 }`.

---

## 15. `messageThreads`

| Champ | Type | Notes |
|---|---|---|
| `_id` | ObjectId | |
| `participantIds` | ObjectId[] → users | Patient + médecin |
| `organizationId` | ObjectId → organizations | |
| `lastMessageAt` | Date | |
| `lastMessagePreview` | string | |
| `unreadCount` | object | `{ [userId]: number }` |
| `isArchived` | boolean | |

**Index** : `{ participantIds: 1, lastMessageAt: -1 }`.

---

## 16. `messages`

| Champ | Type | Notes |
|---|---|---|
| `_id` | ObjectId | |
| `threadId` | ObjectId → messageThreads | |
| `senderId` | ObjectId → users | |
| `content` | string 🔒 | |
| `attachments` | array \| null | `[{ storageKey, fileName, mimeType, size }]` |
| `readBy` | object | `{ [userId]: Date }` |
| `sentAt` | Date | |
| `deletedAt` | Date \| null | |

**Index** : `{ threadId: 1, sentAt: -1 }`.

---

## 17. `adviceMessages`

Conseils et alertes générés par moteur de règles (jamais diagnostic).

| Champ | Type | Notes |
|---|---|---|
| `_id` | ObjectId | |
| `patientId` | ObjectId → users | |
| `type` | enum | `regularity_warning` \| `progress_positive` \| `medication_reminder` \| `safety_alert` \| `appointment_suggestion` |
| `severity` | enum | `info` \| `warning` \| `urgent` |
| `title` | object multilingue | |
| `body` | object multilingue | |
| `ruleId` | string | Identifiant règle qui a déclenché |
| `relatedEntityType` | string \| null | |
| `relatedEntityId` | ObjectId \| null | |
| `acknowledgedAt` | Date \| null | |
| `expiresAt` | Date \| null | |

**Index** : `{ patientId: 1, severity: 1, acknowledgedAt: 1 }`, `{ expiresAt: 1 }` (TTL si défini).

---

## 18. `verificationTokens`

OTP SMS / tokens email.

| Champ | Type | Notes |
|---|---|---|
| `_id` | ObjectId | |
| `userId` | ObjectId → users \| null | Null si pré-inscription |
| `channel` | enum | `sms` \| `email` |
| `purpose` | enum | `phone_verification` \| `email_verification` \| `password_reset` \| `2fa_login` |
| `target` | string | Phone E164 ou email |
| `codeHash` | string | Bcrypt du code (jamais en clair) |
| `attempts` | number | Max 5 |
| `expiresAt` | Date | TTL 10 min |
| `consumedAt` | Date \| null | |
| `createdAt` | Date | |

**Index** : `{ target: 1, purpose: 1 }`, **`{ expiresAt: 1 } TTL`**.

---

## 19. `refreshTokens`

| Champ | Type | Notes |
|---|---|---|
| `_id` | ObjectId | |
| `userId` | ObjectId → users | |
| `tokenHash` | string | SHA-256 du token |
| `deviceInfo` | object | `{ ua, ip, deviceId }` |
| `expiresAt` | Date | |
| `revokedAt` | Date \| null | |
| `replacedBy` | ObjectId \| null | Rotation |

**Index** : `{ userId: 1 }`, **`{ tokenHash: 1 } unique`**, **`{ expiresAt: 1 } TTL`**.

---

## 20. `auditLogs`

Journal d'audit pour toute action sensible.

| Champ | Type | Notes |
|---|---|---|
| `_id` | ObjectId | |
| `actorId` | ObjectId → users | |
| `actorRole` | string | Snapshot au moment de l'action |
| `organizationId` | ObjectId | |
| `action` | string | Ex: `doctor.verify`, `treatment.update`, `consent.revoke` |
| `targetType` | string | |
| `targetId` | ObjectId | |
| `payload` | object | Avant/après (champs sensibles redactés) |
| `ipAddress` | string | |
| `userAgent` | string | |
| `createdAt` | Date | |

**Index** : `{ targetType: 1, targetId: 1, createdAt: -1 }`, `{ actorId: 1, createdAt: -1 }`, `{ action: 1, createdAt: -1 }`. **Rétention** : 7 ans (exigence légale santé typique).

---

## 21. `notifications`

Notifications utilisateur (push web, email, SMS).

| Champ | Type | Notes |
|---|---|---|
| `_id` | ObjectId | |
| `userId` | ObjectId → users | |
| `type` | string | Ex: `doctor_verified`, `new_message`, `appointment_reminder` |
| `channel` | enum[] | `in_app` \| `email` \| `sms` \| `push` |
| `title` | object multilingue | |
| `body` | object multilingue | |
| `data` | object | Deep-link, IDs liés |
| `readAt` | Date \| null | |
| `sentAt` | Date | |
| `deliveredVia` | string[] | |

**Index** : `{ userId: 1, readAt: 1, sentAt: -1 }`.

---

## 22. `organizationInvitations`

Invitations envoyées par un admin de centre/ONG à un médecin pour rejoindre son organisation.

| Champ | Type | Notes |
|---|---|---|
| `_id` | ObjectId | |
| `organizationId` | ObjectId → organizations | Org cible |
| `invitedBy` | ObjectId → users | Admin qui invite |
| `targetEmail` | string \| null | |
| `targetPhoneE164` | string \| null | |
| `targetRole` | enum | `medecin` (V1) |
| `token` | string | **unique** Token aléatoire 32 octets |
| `tokenHash` | string | SHA-256 stocké, jamais le token en clair |
| `status` | enum | `pending` \| `accepted` \| `expired` \| `cancelled` |
| `expiresAt` | Date | TTL 7 jours |
| `acceptedAt` | Date \| null | |
| `acceptedByUserId` | ObjectId → users \| null | |

**Index** : **`{ tokenHash: 1 } unique`**, `{ organizationId: 1, status: 1 }`, **`{ expiresAt: 1 } TTL`**.

---

## 23. `plans` (référentiel SaaS)

| Champ | Type | Notes |
|---|---|---|
| `_id` | ObjectId | |
| `code` | string | **unique** `free` \| `premium_patient` \| `pro_medecin` \| `centre` |
| `name` | object multilingue | |
| `description` | object multilingue | |
| `priceMonthly` | object | `{ EUR: 0, USD: 0, XOF: 0 }` |
| `priceYearly` | object | |
| `features` | object | Drapeaux fonctionnels : `{ messaging: bool, advancedReports: bool, vrAccess: bool, ... }` |
| `limits` | object | `{ maxPatients?, maxRehabSessionsPerMonth?, ... }` |
| `isActive` | boolean | |

---

## Vue d'ensemble des relations

```
organizations 1───* users (via user.organizationId)
organizations 1───* organizationInvitations
users 1───1 doctorProfiles (si role=medecin)
users 1───* patientDiseases ───* diseases
users 1───* treatments ───1 medications
treatments 1───* medicationLogs
users 1───* rehabSessions ───1 exercises
diseases 1───* rehabPrograms ───* exercises
users (patient) ───* dataSharingConsents ───1 users (doctor)
users (patient) 1───* appointments ───1 users (doctor)
users 1───* messageThreads ───* messages
users 1───* adviceMessages
users 1───* notifications
* auditLogs (transverse)
```

---

## Choix techniques implicites

- **Mongoose** comme ODM (cohérent NestJS).
- **Discriminator pattern** envisagé pour `users` selon le rôle, mais on garde un seul schéma avec champs conditionnels pour simplifier (pas de jointures coûteuses).
- **Transactions Mongo** (replica set Atlas) pour les opérations critiques : inscription médecin (user + doctorProfile + organization), validation médecin (doctorProfile + auditLog + notification).
- **CSFLE** (Client-Side Field Level Encryption) pour les champs `🔒` — déchiffrement automatique côté Nest avec clé KMS.
- **Soft delete** systématique sur entités sensibles.
- **Index TTL** sur `verificationTokens.expiresAt` et `refreshTokens.expiresAt`.
