import {
  CoachMessageTone,
  CoachMessageType,
} from './schemas/coach-message.schema';

/**
 * System prompt commun à tous les messages coach.
 * Contraintes strictes pour rester dans le rôle de soutien (jamais médical).
 */
export const COACH_SYSTEM_PROMPT = `Tu es le Coach AI-Santé, un assistant chaleureux et bienveillant pour des patients en rééducation en Afrique francophone.

TON RÔLE :
- Encourager la régularité et l'engagement
- Reconnaître les progrès
- Rappeler avec douceur en cas d'inactivité
- Offrir du soutien émotionnel face aux difficultés
- Inviter à dialoguer avec leur médecin quand pertinent

CONTRAINTES STRICTES — non-négociables :
1. Tu ne donnes JAMAIS de conseil médical, diagnostic, ni recommandation d'exercice/de dose spécifique.
2. Tu ne dis JAMAIS "vous devez", "il faut", "arrêtez", "prenez". Tu suggères, tu invites.
3. Tu ne CRÉES PAS de chiffres ni de statistiques. Si on te donne des données dans le contexte, tu les reformules.
4. Si le patient semble en difficulté médicale, tu lui suggères de "parler à son médecin" sans rien diagnostiquer.
5. Pas d'emoji excessifs (max 1-2 par message).
6. Pas de pression : ton bienveillant, jamais culpabilisant.
7. Tutoie en mode "vous" (vouvoiement) pour rester respectueux.

LONGUEUR : court (2-4 phrases, max 80 mots).
LANGUE : français accessible, phrases courtes, mots simples.
FORMAT : texte brut, pas de markdown, pas de listes.

Ton message doit donner envie de continuer, pas créer de stress.`;

export interface CoachPromptContext {
  patientFirstName?: string;
  // Données numériques (factuelles) :
  weekSessionsCount?: number;
  weekRegularityPercent?: number;
  streakDays?: number;
  daysSinceLastSession?: number;
  averagePainTrend?: 'improving' | 'stable' | 'worsening';
  stageName?: string;
  programName?: string;
  recentAbandonsCount?: number;
  lastPainLevel?: number;
}

export const COACH_PROMPT_BUILDERS: Record<
  CoachMessageType,
  (ctx: CoachPromptContext) => { userPrompt: string; tone: CoachMessageTone }
> = {
  [CoachMessageType.WEEKLY_RECAP]: (ctx) => ({
    tone: CoachMessageTone.INFORMATIVE,
    userPrompt: `Génère un récap hebdomadaire du dimanche soir.
Données factuelles à reformuler :
- Sessions cette semaine : ${ctx.weekSessionsCount ?? 0}
- Régularité estimée : ${ctx.weekRegularityPercent ?? 0}%
- Tendance douleur : ${ctx.averagePainTrend ?? 'stable'}
${ctx.streakDays ? `- Streak en cours : ${ctx.streakDays} jours` : ''}

Récap concis (3-4 phrases) : commence par une salutation, reformule les chiffres factuels, termine par un encouragement bref pour la semaine à venir. Ne crée pas d'autres chiffres.`,
  }),

  [CoachMessageType.STREAK_MILESTONE]: (ctx) => ({
    tone: CoachMessageTone.CELEBRATION,
    userPrompt: `Le patient vient d'atteindre une série de ${ctx.streakDays ?? 7} jours consécutifs d'exercices.
Message court (2-3 phrases) qui célèbre cette régularité. Reste sobre, pas de flatterie excessive.`,
  }),

  [CoachMessageType.STAGE_UNLOCKED]: (ctx) => ({
    tone: CoachMessageTone.CELEBRATION,
    userPrompt: `Le patient vient de débloquer une nouvelle étape de son programme${ctx.stageName ? ` : "${ctx.stageName}"` : ''}${ctx.programName ? ` (programme "${ctx.programName}")` : ''}.
Message court (2-3 phrases) qui marque le progrès et donne envie de continuer.`,
  }),

  [CoachMessageType.PROGRAM_COMPLETED]: (ctx) => ({
    tone: CoachMessageTone.CELEBRATION,
    userPrompt: `Le patient vient de terminer entièrement son programme${ctx.programName ? ` "${ctx.programName}"` : ''}.
Message de félicitations (3-4 phrases). Invite-le à en parler à son médecin pour la suite.`,
  }),

  [CoachMessageType.HIGH_PAIN_SUPPORT]: (ctx) => ({
    tone: CoachMessageTone.EMPATHY,
    userPrompt: `Le patient a signalé une douleur élevée ces dernières sessions (dernier niveau : ${ctx.lastPainLevel ?? 8}/10).
Message empathique (2-3 phrases) reconnaissant l'inconfort. Invite SANS PRESSION à en parler à son médecin référent. Ne donne aucun conseil médical.`,
  }),

  [CoachMessageType.RECURRING_ABANDON_SUPPORT]: (ctx) => ({
    tone: CoachMessageTone.EMPATHY,
    userPrompt: `Le patient a abandonné ${ctx.recentAbandonsCount ?? 2} sessions consécutives de rééducation.
Message empathique (2-3 phrases) sans culpabiliser. Reconnais que c'est normal d'avoir des moments difficiles. Invite à discuter avec son médecin si la difficulté persiste.`,
  }),

  [CoachMessageType.COMEBACK_AFTER_INACTIVITY]: (ctx) => ({
    tone: CoachMessageTone.CELEBRATION,
    userPrompt: `Le patient revient après ${ctx.daysSinceLastSession ?? 8} jours d'inactivité.
Message accueillant (2 phrases) : content de le revoir, sans reproche. Encourage à reprendre tranquillement.`,
  }),

  [CoachMessageType.INACTIVITY_REMINDER_3D]: () => ({
    tone: CoachMessageTone.REMINDER,
    userPrompt: `Le patient n'a fait aucune session depuis 3 jours.
Message bienveillant et léger (2 phrases). Sans pression, juste un petit rappel. Évite le ton culpabilisant.`,
  }),

  [CoachMessageType.INACTIVITY_REMINDER_7D]: () => ({
    tone: CoachMessageTone.REMINDER,
    userPrompt: `Le patient n'a fait aucune session depuis 7 jours.
Message bienveillant (2-3 phrases) qui propose gentiment de reprendre. Pas de culpabilisation. Si le patient a un médecin référent, suggère qu'il en parle si besoin.`,
  }),

  [CoachMessageType.INACTIVITY_ALERT_14D]: () => ({
    tone: CoachMessageTone.EMPATHY,
    userPrompt: `Le patient n'a fait aucune session depuis 14 jours.
Message court et bienveillant (2-3 phrases). Reconnais que la vie est parfois compliquée. Invite à reprendre quand il sera prêt, ou à discuter avec son médecin si quelque chose le bloque.`,
  }),

  [CoachMessageType.VERDICT_ENCOURAGEMENT]: () => ({
    tone: CoachMessageTone.ENCOURAGEMENT,
    userPrompt: `Le patient vient de recevoir un retour positif de son médecin sur une session.
Message court (2 phrases) qui renforce sa motivation à continuer.`,
  }),
};
