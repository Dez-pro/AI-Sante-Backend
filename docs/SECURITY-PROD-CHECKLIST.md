# Security Prod Checklist

Document de suivi des points a traiter avant passage en production.

Contexte : backend AI-Sante, projet de sante. La securite, la confidentialite
des donnees medicales et la tracabilite doivent primer avant toute mise en
ligne publique.

## Verdict actuel

Le backend possede deja une bonne base de securite :

- JWT global sur les routes non publiques.
- Guards de roles et statut medecin.
- Validation globale stricte avec whitelist.
- Helmet, bcrypt, refresh tokens hashes et rotation.
- OTP hashes avec TTL et nombre d'essais limite.
- Multi-tenant Mongoose et audit logs.
- URLs signees temporaires pour documents et videos.

Mais il ne doit pas encore etre considere comme pret production sante sans les
travaux de durcissement ci-dessous.

## P0 - Obligatoire avant production

- Activer le rate limiting global avec `ThrottlerGuard`.
- Ajouter des limites renforcees sur les routes publiques sensibles :
  `auth/login`, `auth/register`, `auth/resend-otp`, `auth/verify-phone`,
  `auth/refresh`.
- Fermer CORS en production : refuser le fallback `origin: true` lorsque
  `NODE_ENV=production` et `CORS_ORIGINS` est vide.
- Forcer `OTP_DEV_MODE=false` en production.
- Corriger les vulnerabilites remontees par `pnpm audit`, notamment `multer`,
  `tar`, `glob`, `@nestjs/core`, `lodash`, `file-type`.
- Appliquer `SUPER_ADMIN_ALLOWED_IPS` aux routes super-admin.
- Rendre la MFA obligatoire pour les comptes `SUPER_ADMIN` et recommandee pour
  les comptes `ADMIN`.
- Revalider en base le statut utilisateur sensible pendant les requetes critiques
  afin qu'un compte suspendu ne reste pas actif jusqu'a expiration du JWT.

## P1 - Tres fortement recommande

- Renforcer les uploads :
  - verification par magic bytes, pas seulement le MIME client ;
  - scan antivirus/malware ;
  - quarantaine avant publication ou lecture ;
  - comparaison extension/type reel ;
  - timeouts et limites memoire strictes.
- Ajouter une politique de rotation des secrets JWT, R2, Cloudinary, Twilio,
  LLM et MongoDB.
- Confirmer le chiffrement au repos de MongoDB, R2 et backups.
- Ajouter un plan de backup/restore teste.
- Ajouter des alertes securite sur :
  - reutilisation de refresh token ;
  - trop d'echecs login/OTP ;
  - acces super-admin ;
  - telechargements repetes de documents medicaux ;
  - pics d'erreurs 401/403/429/500.
- Reduire les donnees medicales envoyees aux fournisseurs LLM au strict minimum.
- Documenter consentement, retention, suppression et export des donnees sante.

## P2 - Durcissement continu

- Ajouter tests e2e securite pour auth, roles, multi-tenant et routes publiques.
- Ajouter tests anti-regression pour chaque bypass tenant explicite.
- Ajouter une revue periodique des dependances (`pnpm audit`) dans CI.
- Ajouter SAST/secret scanning dans CI.
- Ajouter CSP et politique stricte pour Swagger si active hors dev.
- Desactiver Swagger en production sauf besoin explicite et acces restreint.
- Ajouter journalisation d'audit plus detaillee pour actions administratives.

## Notes pour le passage en prod

Avant mise en production, traiter cette checklist comme bloquante.
Le deploiement prod ne doit pas etre valide tant que les points P0 ne sont pas
implementes, testes et verifies.
