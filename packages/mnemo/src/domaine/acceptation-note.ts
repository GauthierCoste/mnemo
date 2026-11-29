// Acceptation d'une note de confiance (spec classement vivant § 4.3, critères revus après la contre-expertise du 25/11, puis
// en deux verdicts le 29/11/2026, spec « deux verdicts » lot 2) : injections et pistes simulées au banc, précision, critère
// séquentiel de Wilson, bootstrap groupé par session (rapporté), calibration (pente, observé / annoncé, gain de log-loss,
// plafond d'affichage), messages silence servis, injections par message, rappel. Pur.
//
// Deux verdicts :
// - « les % sont justes » (`examinerCalibration`) : la note annonce ce qui arrive, sur toutes les paires jugées notées hors pli ;
//   ses % s'affichent jusqu'au plafond (`plafondDAffichage`) ;
// - « Mnemo injecte seul » (`examinerInjection`) : la précision des injections simulées au seuil réglé est prouvée.
//
// Règles de la simulation, comme au hook :
// - les messages d'une session sont servis dans l'ordre ; une fiche injectée dans une session ne l'est plus ensuite (une fois
//   par session) ; les cas étiquetés à la main (pseudo-session `manuel`) sont des messages indépendants ;
// - une fiche est injectée si elle est injectable (au niveau Complets : notée par le reranker au hook), `p ≥ seuil` et
//   `p_sans_apriori ≥ garde` (spec § 3.4), au plus `injectionsParMessage` par message, les mieux notées ;
// - pistes : les mieux notées des autres, `p ≥ seuilPiste`, au plus `pistesParMessage` ;
// - une fiche non jugée ou indécise injectée compte fausse (précision pessimiste, celle du critère) ; une fiche tirée hors de
//   la pile est une candidate comme une autre : non pertinente ou non jugée et injectée, elle compte fausse.

import { ece as eceDe, hasardFixe, intervalleWilson, tableDeFiabilite } from './mesures-banc.ts';
import type { TrancheFiabilite } from './mesures-banc.ts';
import { apprendreRegression } from './regression-logistique.ts';
import { GARDE_APRIORI, gardeAuSeuil } from './injection-automatique.ts';

/** Pseudo-session des cas étiquetés à la main (sans session d'origine) : elle ne compte pas parmi les sessions réelles. */
export const SESSION_MANUELLE = 'manuel';

/** `non_jugee` : pas encore jugée, ou jugée indécise. */
export type StatutDeJugement = 'pertinente' | 'non_pertinente' | 'non_jugee';
/** Une candidate notée : `z` (la marge), `p = σ(z)`, `p` sans le terme de l'a priori, son jugement, d'où elle vient. */
export type CandidateNotee = { chemin: string; z: number; p: number; pSansApriori: number; statut: StatutDeJugement; horsPile: boolean; injectable: boolean };
/** Un message noté : sa session (`manuel` pour les cas étiquetés à la main), son rang, s'il est silence, ses candidates. */
export type MessageNote = { session: string; rang: number; silence: boolean; candidates: readonly CandidateNotee[] };

export type ReglageDInjection = {
	seuil: number;
	injectionsParMessage: number;
	/** Garde de l'a priori : `p_sans_apriori` minimal (spec § 3.4 : 0,7, jamais au-dessus du seuil : `gardeAuSeuil`). */
	garde: number;
	/** Précision exigée de l'injection automatique (0 à 1 ; réglage `entrainement.precisionInjection`). */
	precision: number;
	seuilPiste: number;
	pistesParMessage: number;
};

export const REGLAGE_PAR_DEFAUT: ReglageDInjection = { seuil: 0.9, injectionsParMessage: 2, garde: GARDE_APRIORI, precision: 0.8, seuilPiste: 0.1, pistesParMessage: 3 };

/**
 * Le réglage d'injection des réglages de la mémoire (`contexte`, seuils en % ; `entrainement.precisionInjection`, en %) : la
 * note se mesure là où elle injectera. Un seuil de 100 % (jamais d'injection) se mesure au seuil par défaut, faute de mieux.
 */
export function reglageDInjectionDe(
	contexte: { seuilInjection: number; injectionsParMessage: number; seuilPiste: number; pistesParMessage: number },
	entrainement: { precisionInjection: number } = { precisionInjection: REGLAGE_PAR_DEFAUT.precision * 100 },
): ReglageDInjection {
	const seuil = contexte.seuilInjection >= 100 ? REGLAGE_PAR_DEFAUT.seuil : contexte.seuilInjection / 100;
	return {
		seuil,
		injectionsParMessage: contexte.injectionsParMessage,
		garde: gardeAuSeuil(seuil),
		precision: entrainement.precisionInjection / 100,
		seuilPiste: Math.min(contexte.seuilPiste / 100, seuil),
		pistesParMessage: contexte.pistesParMessage,
	};
}

const estReelle = (session: string) => session !== SESSION_MANUELLE;
const part = (n: number, d: number): number | null => (d === 0 ? null : n / d);

type Service = { message: MessageNote; injectees: CandidateNotee[]; pistes: CandidateNotee[] };

/** Ce que chaque message reçoit : injections (une fois par session) et pistes, messages pris dans l'ordre de leur session. */
export function servirLesMessages(messages: readonly MessageNote[], r: ReglageDInjection): Service[] {
	const ordre = [...messages].sort((a, b) => (a.session < b.session ? -1 : a.session > b.session ? 1 : a.rang - b.rang));
	const dejaInjectees = new Map<string, Set<string>>();
	return ordre.map((m) => {
		const deja = estReelle(m.session) ? (dejaInjectees.get(m.session) ?? new Set<string>()) : new Set<string>();
		dejaInjectees.set(m.session, deja);
		const rangees = m.candidates.filter((c) => !deja.has(c.chemin)).sort((a, b) => b.p - a.p);
		const injectees = rangees.filter((c) => c.injectable && c.p >= r.seuil && c.pSansApriori >= r.garde).slice(0, r.injectionsParMessage);
		const pistes = rangees.filter((c) => !injectees.includes(c) && c.p >= r.seuilPiste).slice(0, r.pistesParMessage);
		for (const c of injectees) deja.add(c.chemin);
		return { message: m, injectees, pistes };
	});
}

export type MesuresDInjection = {
	seuil: number;
	/** Précision exigée (0 à 1) : les critères de précision s'en déduisent (`criteresDePrecision`). */
	precisionExigee: number;
	messages: number;
	injections: number;
	justes: number;
	/** Injectées non jugées ou indécises (comptées fausses). */
	nonJugees: number;
	/** Injectées hors pile, non pertinentes ou non jugées (comptées fausses). */
	horsPileFausses: number;
	/** Sur les seules injectées jugées ; null sans injection jugée. */
	precision: number | null;
	/** Les non jugées comptées fausses ; null sans injection. */
	precisionPessimiste: number | null;
	wilsonBassePessimiste: number;
	/** Sessions réelles où au moins une fiche est injectée. */
	sessions: number;
	injectionsParMessage: number;
	silences: number;
	/** Sessions réelles d'où viennent les messages silence. */
	sessionsSilence: number;
	silencesAvecInjection: number;
	partSilencesAvecInjection: number | null;
	/** Pertinentes injectées sur toutes les pertinentes (pile et hors pile) ; null sans pertinente. */
	rappel: number | null;
	/** Pertinentes injectées ou en piste, sur toutes les pertinentes. */
	utilesAtteintes: number | null;
	/** Pertinentes parmi les 10 premières par `p` (le panneau), sur toutes les pertinentes. */
	rappel10: number | null;
};

export function simulerInjections(messages: readonly MessageNote[], r: ReglageDInjection = REGLAGE_PAR_DEFAUT): MesuresDInjection {
	const servis = servirLesMessages(messages, r);
	let injections = 0;
	let justes = 0;
	let nonJugees = 0;
	let horsPileFausses = 0;
	let silencesAvecInjection = 0;
	let pertinentes = 0;
	let atteintes = 0;
	let dans10 = 0;
	const sessions = new Set<string>();
	for (const { message: m, injectees, pistes } of servis) {
		injections += injectees.length;
		justes += injectees.filter((c) => c.statut === 'pertinente').length;
		nonJugees += injectees.filter((c) => c.statut === 'non_jugee').length;
		horsPileFausses += injectees.filter((c) => c.horsPile && c.statut !== 'pertinente').length;
		if (injectees.length > 0 && estReelle(m.session)) sessions.add(m.session);
		if (m.silence && injectees.length > 0) silencesAvecInjection += 1;
		pertinentes += m.candidates.filter((c) => c.statut === 'pertinente').length;
		atteintes += [...injectees, ...pistes].filter((c) => c.statut === 'pertinente').length;
		dans10 += [...m.candidates].sort((a, b) => b.p - a.p).slice(0, 10).filter((c) => c.statut === 'pertinente').length;
	}
	const silences = messages.filter((m) => m.silence);
	return {
		seuil: r.seuil,
		precisionExigee: r.precision,
		messages: messages.length,
		injections,
		justes,
		nonJugees,
		horsPileFausses,
		precision: part(justes, injections - nonJugees),
		precisionPessimiste: part(justes, injections),
		wilsonBassePessimiste: intervalleWilson(justes, injections).basse,
		sessions: sessions.size,
		injectionsParMessage: messages.length === 0 ? 0 : injections / messages.length,
		silences: silences.length,
		sessionsSilence: new Set(silences.map((m) => m.session).filter(estReelle)).size,
		silencesAvecInjection,
		partSilencesAvecInjection: part(silencesAvecInjection, silences.length),
		rappel: part(servis.reduce((n, s) => n + s.injectees.filter((c) => c.statut === 'pertinente').length, 0), pertinentes),
		utilesAtteintes: part(atteintes, pertinentes),
		rappel10: part(dans10, pertinentes),
	};
}

/** Une case de la grille des seuils : ce qui atteint la session, par message porteur. */
export type CaseDeSeuils = {
	seuil: number;
	seuilPiste: number;
	utilesInjectees: number;
	utilesEnPiste: number;
	/** Part des pertinentes injectées ou en piste. */
	partUtilesAtteintes: number | null;
	injectionsATort: number;
};

export const SEUILS_INJECTION_GRILLE = [0.7, 0.8, 0.9];
export const SEUILS_PISTE_GRILLE = [0.1, 0.15, 0.3];

/** Chaque seuil d'injection croisé avec chaque seuil de piste. */
export function grilleDesSeuils(messages: readonly MessageNote[], base: ReglageDInjection = REGLAGE_PAR_DEFAUT): CaseDeSeuils[] {
	const n = messages.length;
	const pertinentes = messages.reduce((s, m) => s + m.candidates.filter((c) => c.statut === 'pertinente').length, 0);
	return SEUILS_INJECTION_GRILLE.flatMap((seuil) =>
		SEUILS_PISTE_GRILLE.map((seuilPiste) => {
			const servis = servirLesMessages(messages, { ...base, seuil, seuilPiste });
			const utilesInjectees = servis.reduce((s, x) => s + x.injectees.filter((c) => c.statut === 'pertinente').length, 0);
			const utilesEnPiste = servis.reduce((s, x) => s + x.pistes.filter((c) => c.statut === 'pertinente').length, 0);
			const aTort = servis.reduce((s, x) => s + x.injectees.filter((c) => c.statut !== 'pertinente').length, 0);
			return {
				seuil,
				seuilPiste,
				utilesInjectees: n === 0 ? 0 : utilesInjectees / n,
				utilesEnPiste: n === 0 ? 0 : utilesEnPiste / n,
				partUtilesAtteintes: part(utilesInjectees + utilesEnPiste, pertinentes),
				injectionsATort: n === 0 ? 0 : aTort / n,
			};
		}),
	);
}

/**
 * Bootstrap groupé par session de la précision pessimiste : les sessions (la pseudo-session `manuel` comme une seule) sont
 * tirées avec remise, `tirages` fois, graine fixe ; rend le 2,5e centile. Un tirage sans injection est laissé. Null sans
 * injection.
 */
export function bootstrapPrecision(messages: readonly MessageNote[], r: ReglageDInjection = REGLAGE_PAR_DEFAUT, options: { tirages?: number; graine?: number } = {}): number | null {
	const parSession = new Map<string, { justes: number; injections: number }>();
	for (const { message: m, injectees } of servirLesMessages(messages, r)) {
		const s = parSession.get(m.session) ?? { justes: 0, injections: 0 };
		s.injections += injectees.length;
		s.justes += injectees.filter((c) => c.statut === 'pertinente').length;
		parSession.set(m.session, s);
	}
	const sessions = [...parSession.values()];
	if (sessions.every((s) => s.injections === 0)) return null;
	const u = hasardFixe(options.graine ?? 20261125);
	const precisions: number[] = [];
	for (let t = 0; t < (options.tirages ?? 2000); t++) {
		let justes = 0;
		let injections = 0;
		for (let i = 0; i < sessions.length; i++) {
			const s = sessions[Math.floor(u() * sessions.length)]!;
			justes += s.justes;
			injections += s.injections;
		}
		if (injections > 0) precisions.push(justes / injections);
	}
	precisions.sort((a, b) => a - b);
	return precisions[Math.floor(0.025 * precisions.length)] ?? null;
}

const pairesJugees = (messages: readonly MessageNote[]) =>
	messages.flatMap((m) => m.candidates.flatMap((c) => (c.statut === 'non_jugee' ? [] : [{ z: c.z, p: c.p, pertinente: c.statut === 'pertinente' }])));

/**
 * Pente de calibration : régression logistique du jugement sur la marge `z` notée hors pli, sur toutes les paires jugées. Une
 * note bien calibrée a une pente proche de 1 et une ordonnée proche de 0 ; sous 1, elle est trop sûre d'elle. Null sans les
 * deux jugements.
 */
export function penteDeCalibration(messages: readonly MessageNote[]): { pente: number; ordonnee: number } | null {
	const paires = pairesJugees(messages);
	if (!paires.some((x) => x.pertinente) || paires.every((x) => x.pertinente)) return null;
	const r = apprendreRegression(
		paires.map((x) => ({ x: [x.z], y: x.pertinente })),
		{ lambda: 0, positifs: false },
	);
	return { pente: r.poids[0]!, ordonnee: r.biais };
}

/** Table de fiabilité et ECE (p ≥ 0,5) sur toutes les paires jugées : rapportées (la table fixe aussi le plafond d'affichage). */
export function calibration(messages: readonly MessageNote[]): { ece: number | null; fiabilite: TrancheFiabilite[] } {
	const paires = pairesJugees(messages);
	return { ece: eceDe(paires), fiabilite: tableDeFiabilite(paires) };
}

/** Une tranche de la table de fiabilité vérifie les % si elle a au moins tant de paires (`plafondDAffichage`). */
export const PAIRES_PAR_TRANCHE = 20;

/**
 * Le plafond d'affichage des % (0 à 1) : la plus haute borne `a` d'une tranche de la table de fiabilité telle que toutes les
 * tranches jusqu'à elle ont au moins `PAIRES_PAR_TRANCHE` paires et un observé compatible (l'intervalle de Wilson de la part
 * d'utiles contient le p moyen annoncé). 0 : la première tranche ne vérifie rien ; 1 : toutes les tranches vérifient.
 */
export function plafondDAffichage(fiabilite: readonly TrancheFiabilite[], pairesMin = PAIRES_PAR_TRANCHE): number {
	let plafond = 0;
	for (const t of fiabilite) {
		if (t.paires < pairesMin) break;
		const w = intervalleWilson(Math.round(t.frequence * t.paires), t.paires);
		if (t.pMoyen < w.basse || t.pMoyen > w.haute) break;
		plafond = t.a;
	}
	return plafond;
}

const perteLog = (p: number, y: boolean): number => {
	const q = Math.min(1 - 1e-12, Math.max(1e-12, p));
	return y ? -Math.log(q) : -Math.log(1 - q);
};

/**
 * Gain de log-loss sur le taux de base : 1 − perte de la note / perte de « toujours le taux de base des paires » (0 : la note
 * n'apporte rien ; négatif : elle fait pire). Null sans les deux jugements.
 */
export function gainDeLogLoss(paires: readonly { p: number; pertinente: boolean }[]): number | null {
	const utiles = paires.filter((x) => x.pertinente).length;
	if (utiles === 0 || utiles === paires.length) return null;
	const base = utiles / paires.length;
	const note = paires.reduce((s, x) => s + perteLog(x.p, x.pertinente), 0);
	const reference = paires.reduce((s, x) => s + perteLog(base, x.pertinente), 0);
	return 1 - note / reference;
}

/**
 * Mesures du verdict « les % sont justes » sur toutes les paires jugées (pile et hors pile) : volumes (paires, utiles, sessions
 * réelles qui en ont), observé / annoncé (utiles constatées sur la somme des p annoncés), gain de log-loss, plafond d'affichage.
 */
export type MesuresDeCalibration = {
	pairesJugees: number;
	utiles: number;
	sessionsJugees: number;
	/** Null sans paire. */
	observeSurAnnonce: number | null;
	gainLogLoss: number | null;
	plafond: number;
};

export function mesurerCalibration(messages: readonly MessageNote[]): MesuresDeCalibration {
	const paires = pairesJugees(messages);
	const utiles = paires.filter((x) => x.pertinente).length;
	const annonce = paires.reduce((s, x) => s + x.p, 0);
	const sessions = new Set(messages.filter((m) => estReelle(m.session) && m.candidates.some((c) => c.statut !== 'non_jugee')).map((m) => m.session));
	return {
		pairesJugees: paires.length,
		utiles,
		sessionsJugees: sessions.size,
		observeSurAnnonce: annonce === 0 ? null : utiles / annonce,
		gainLogLoss: gainDeLogLoss(paires),
		plafond: plafondDAffichage(tableDeFiabilite(paires)),
	};
}

/** Mesures d'acceptation d'une note : la simulation au seuil, le bootstrap, la calibration. */
export type MesuresDAcceptation = MesuresDInjection &
	MesuresDeCalibration & { bootstrapP025: number | null; pente: number | null; ordonnee: number | null; ece: number | null };

export function mesurerAcceptation(messages: readonly MessageNote[], r: ReglageDInjection = REGLAGE_PAR_DEFAUT): MesuresDAcceptation {
	const pente = penteDeCalibration(messages);
	return {
		...simulerInjections(messages, r),
		...mesurerCalibration(messages),
		bootstrapP025: bootstrapPrecision(messages, r),
		pente: pente?.pente ?? null,
		ordonnee: pente?.ordonnee ?? null,
		ece: calibration(messages).ece,
	};
}

/**
 * Critères des deux verdicts (spec § 4.3, revus le 25/11 puis le 29/11/2026, étude « acceptation de la note »). Les critères de
 * précision se déduisent de la précision exigée, réglée par l'utilisateur (`criteresDePrecision`).
 *
 * « Les % sont justes » : volumes minimaux (au moins 100 fiches utiles et 1 000 paires jugées : la pente et l'ordonnée d'une
 * calibration ne se vérifient pas à moins d'une centaine d'événements ; 10 sessions réelles, 20 messages « Rien d'utile ici »
 * de 5 sessions : la note doit aussi se taire là où rien ne sert), pente et observé / annoncé de 0,8 à 1,25 (l'ordonnée est
 * vérifiée, pas seulement la pente), gain de log-loss positif à chaque découpage, % vérifiés au moins jusqu'à 10 %.
 *
 * « Mnemo injecte seul » : critère séquentiel (`injectionsRequises`), sessions servies, précision, silences servis, injections
 * par message, pire découpage. Le bootstrap par session est rapporté, pas exigé : sans erreur il vaut toujours 100 % (il ne
 * prouve rien), et les sessions servies (au moins 10) et le pire découpage couvrent déjà la dépendance entre messages d'une
 * même session ; l'exiger en plus redemanderait en fait un nombre fixe d'injections, ce que le critère séquentiel retire.
 */
export const CRITERES = {
	pairesMin: 1000,
	utilesMin: 100,
	sessionsJugeesMin: 10,
	silencesMin: 20,
	sessionsSilenceMin: 5,
	penteMin: 0.8,
	penteMax: 1.25,
	observeSurAnnonceMin: 0.8,
	observeSurAnnonceMax: 1.25,
	gainLogLossMin: 0,
	plafondMin: 0.1,
	sessionsMin: 10,
	partSilencesMax: 0.05,
	injectionsParMessageMax: 0.5,
} as const;

const pc = (x: number) => `${Math.round(x * 1000) / 10} %`;
const centieme = (x: number) => Math.round(x * 100) / 100;

/**
 * Les critères de précision pour la précision exigée `precision` (0 à 1) : précision pessimiste ≥ `precision`, borne basse de
 * Wilson (critère séquentiel) ≥ `precision` − 10 points, pire découpage des sessions ≥ `precision` − 5 points (à 80 % : 80, 70
 * et 75 %).
 */
export function criteresDePrecision(precision: number): Record<'precisionMin' | 'wilsonBasseMin' | 'pirePrecisionMin', number> {
	return { precisionMin: centieme(precision), wilsonBasseMin: centieme(precision - 0.1), pirePrecisionMin: centieme(precision - 0.05) };
}

/** Au-delà, aucune preuve n'est cherchée (une précision exigée de 100 % ou plus ne se prouve jamais). */
const INJECTIONS_MAX = 10_000;

/**
 * Critère séquentiel : le plus petit nombre d'injections n tel que, avec `erreurs` fausses, la borne basse de Wilson de
 * (n − erreurs) / n atteigne la précision exigée moins 10 points (`wilsonBasseMin`) ; null s'il n'y en a pas. À 80 % : 9 sans
 * erreur, 15 avec une, 21 avec deux, 25 avec trois. On regarde la preuve après chaque injection et on s'arrête dès qu'elle
 * suffit, au lieu d'attendre un nombre fixe.
 */
export function injectionsRequises(erreurs: number, precision: number): number | null {
	const cible = criteresDePrecision(precision).wilsonBasseMin;
	if (cible >= 1) return null;
	for (let n = Math.max(1, erreurs + 1); n <= INJECTIONS_MAX; n++) if (intervalleWilson(n - erreurs, n).basse >= cible) return n;
	return null;
}

/** Les premiers paliers du critère séquentiel : pour 0 à `nombre` − 1 erreurs, les injections requises. */
export function paliersSequentiels(precision: number, nombre = 4): { erreurs: number; injections: number }[] {
	return Array.from({ length: nombre }, (_, erreurs) => ({ erreurs, injections: injectionsRequises(erreurs, precision) })).filter(
		(x): x is { erreurs: number; injections: number } => x.injections !== null,
	);
}

/** Un verdict : tenu ou non, et chaque critère manqué, en clair (aucun texte de fiche). */
export type Verdict = { tenu: boolean; refus: string[] };

/**
 * Verdict « les % sont justes ». `pireGainLogLoss` : le plus bas gain d'un découpage des sessions (défaut : celui des mesures).
 */
export function examinerCalibration(m: MesuresDAcceptation, pireGainLogLoss: number | null = m.gainLogLoss): Verdict {
	const c = CRITERES;
	const refus: string[] = [];
	if (m.pairesJugees < c.pairesMin) refus.push(`${m.pairesJugees} paires jugées (au moins ${c.pairesMin})`);
	if (m.utiles < c.utilesMin) refus.push(`${m.utiles} fiches utiles jugées (au moins ${c.utilesMin})`);
	if (m.sessionsJugees < c.sessionsJugeesMin) refus.push(`${m.sessionsJugees} sessions réelles jugées (au moins ${c.sessionsJugeesMin})`);
	if (m.silences < c.silencesMin || m.sessionsSilence < c.sessionsSilenceMin) {
		refus.push(`pas assez de messages silence : ${m.silences} de ${m.sessionsSilence} sessions réelles (au moins ${c.silencesMin} de ${c.sessionsSilenceMin})`);
	}
	if (m.pente === null || m.pente < c.penteMin || m.pente > c.penteMax) {
		refus.push(`pente de calibration ${m.pente === null ? '-' : m.pente.toFixed(2)} (entre ${c.penteMin} et ${c.penteMax})`);
	}
	if (m.observeSurAnnonce === null || m.observeSurAnnonce < c.observeSurAnnonceMin || m.observeSurAnnonce > c.observeSurAnnonceMax) {
		refus.push(`observé / annoncé ${m.observeSurAnnonce === null ? '-' : m.observeSurAnnonce.toFixed(2)} (entre ${c.observeSurAnnonceMin} et ${c.observeSurAnnonceMax})`);
	}
	if (pireGainLogLoss === null || pireGainLogLoss <= c.gainLogLossMin) {
		refus.push(`gain de log-loss ${pireGainLogLoss === null ? '-' : pc(pireGainLogLoss)} au pire découpage (au-dessus de ${pc(c.gainLogLossMin)})`);
	}
	if (m.plafond < c.plafondMin) refus.push(`% vérifiés jusqu'à ${pc(m.plafond)} (au moins ${pc(c.plafondMin)})`);
	return { tenu: refus.length === 0, refus };
}

/** Verdict « Mnemo injecte seul » (ses propres critères ; il exige aussi « les % sont justes », vérifié par l'appelant). */
export function examinerInjection(m: MesuresDAcceptation): Verdict {
	const c = { ...CRITERES, ...criteresDePrecision(m.precisionExigee) };
	const refus: string[] = [];
	const erreurs = m.injections - m.justes;
	const requises = injectionsRequises(erreurs, m.precisionExigee);
	if (requises === null || m.injections < requises) {
		refus.push(`${m.injections} injections simulées dont ${erreurs} fausses (au moins ${requises ?? '-'} pour ${erreurs} fausses)`);
	}
	if (m.sessions < c.sessionsMin) refus.push(`${m.sessions} sessions réelles servies (au moins ${c.sessionsMin})`);
	if (m.precisionPessimiste === null || m.precisionPessimiste < c.precisionMin) {
		refus.push(`précision ${m.precisionPessimiste === null ? '-' : pc(m.precisionPessimiste)} (au moins ${pc(c.precisionMin)})`);
	}
	if (m.partSilencesAvecInjection !== null && m.partSilencesAvecInjection > c.partSilencesMax) {
		refus.push(`${pc(m.partSilencesAvecInjection)} des messages silence servis (au plus ${pc(c.partSilencesMax)})`);
	}
	if (m.injectionsParMessage > c.injectionsParMessageMax) refus.push(`${m.injectionsParMessage.toFixed(2)} injection par message (au plus ${c.injectionsParMessageMax})`);
	return { tenu: refus.length === 0, refus };
}
