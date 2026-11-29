import { describe, expect, it } from 'vitest';
import {
	bootstrapPrecision,
	criteresDePrecision,
	examinerCalibration,
	examinerInjection,
	gainDeLogLoss,
	grilleDesSeuils,
	injectionsRequises,
	mesurerCalibration,
	paliersSequentiels,
	penteDeCalibration,
	plafondDAffichage,
	reglageDInjectionDe,
	SESSION_MANUELLE,
	simulerInjections,
} from '../../src/domaine/acceptation-note.ts';
import { intervalleWilson } from '../../src/domaine/mesures-banc.ts';
import type { CandidateNotee, MesuresDAcceptation, MessageNote } from '../../src/domaine/acceptation-note.ts';

let numero = 0;
const c = (p: number, statut: CandidateNotee['statut'], extra: Partial<CandidateNotee> = {}): CandidateNotee => ({
	chemin: `notes/Fiche ${(numero += 1)}.md`,
	z: Math.log(p / (1 - p)),
	p,
	pSansApriori: p,
	statut,
	horsPile: false,
	injectable: true,
	...extra,
});
const m = (session: string, candidates: CandidateNotee[], options: { silence?: boolean; rang?: number } = {}): MessageNote => ({
	session,
	rang: options.rang ?? 1,
	silence: options.silence ?? false,
	candidates,
});

describe('simulerInjections', () => {
	it('trois fiches à 0,99 : deux injections (le plafond)', () => {
		const r = simulerInjections([m('a', [c(0.99, 'pertinente'), c(0.995, 'pertinente'), c(0.99, 'pertinente')])]);
		expect(r).toMatchObject({ injections: 2, justes: 2, sessions: 1 });
	});

	it('une indécise (non jugée) à 0,97 injectée compte fausse', () => {
		const r = simulerInjections([m('a', [c(0.97, 'non_jugee'), c(0.95, 'pertinente')])]);
		expect(r).toMatchObject({ injections: 2, justes: 1, nonJugees: 1 });
		expect(r.precisionPessimiste).toBe(0.5);
		expect(r.precision).toBe(1);
	});

	it('la même fiche n’est jamais injectée deux fois dans une session', () => {
		const meme = (rang: number, session = 'a') => m(session, [c(0.98, 'pertinente', { chemin: 'notes/Corvel.md' })], { rang });
		expect(simulerInjections([meme(2), meme(1), meme(3)])).toMatchObject({ injections: 1, justes: 1 });
		// d'une session à l'autre, elle repart ; les cas étiquetés à la main sont indépendants
		expect(simulerInjections([meme(1), meme(1, 'b')]).injections).toBe(2);
		expect(simulerInjections([meme(1, SESSION_MANUELLE), meme(2, SESSION_MANUELLE)]).injections).toBe(2);
	});

	it('une fiche hors pile à forte note, non pertinente, est injectée et comptée fausse', () => {
		const r = simulerInjections([m('a', [c(0.99, 'non_pertinente', { horsPile: true }), c(0.4, 'pertinente')])]);
		expect(r).toMatchObject({ injections: 1, justes: 0, horsPileFausses: 1 });
	});

	it('seules les injectables sont injectées ; garde de l’a priori', () => {
		expect(simulerInjections([m('a', [c(0.99, 'pertinente', { injectable: false })])]).injections).toBe(0);
		expect(simulerInjections([m('a', [c(0.95, 'pertinente', { pSansApriori: 0.6 })])]).injections).toBe(0);
	});

	it('silences servis, sessions réelles, rappel, utiles atteintes et 10 premières', () => {
		const r = simulerInjections([
			m('a', [c(0.95, 'non_pertinente')], { silence: true }),
			m('b', [c(0.3, 'non_pertinente')], { silence: true }),
			m(SESSION_MANUELLE, [c(0.95, 'pertinente'), c(0.7, 'pertinente'), c(0.05, 'pertinente')]),
		]);
		expect(r).toMatchObject({ silences: 2, sessionsSilence: 2, silencesAvecInjection: 1, partSilencesAvecInjection: 0.5, sessions: 1 });
		expect(r.rappel).toBeCloseTo(1 / 3);
		expect(r.utilesAtteintes).toBeCloseTo(2 / 3);
		expect(r.rappel10).toBe(1);
	});
});

describe('grilleDesSeuils', () => {
	it('chaque seuil d’injection croisé avec chaque seuil de piste', () => {
		const g = grilleDesSeuils([m('a', [c(0.85, 'pertinente'), c(0.5, 'pertinente'), c(0.2, 'pertinente'), c(0.75, 'non_pertinente')])]);
		expect(g).toHaveLength(9);
		expect(g.find((x) => x.seuil === 0.8 && x.seuilPiste === 0.15)).toMatchObject({ utilesInjectees: 1, utilesEnPiste: 2, partUtilesAtteintes: 1, injectionsATort: 0 });
		expect(g.find((x) => x.seuil === 0.7 && x.seuilPiste === 0.3)).toMatchObject({ utilesInjectees: 1, utilesEnPiste: 1, injectionsATort: 1 });
	});
});

describe('bootstrapPrecision', () => {
	it('groupé par session, déterministe ; une session fausse pèse de tout son poids', () => {
		const justes = Array.from({ length: 19 }, (_, i) => m(`s${i}`, [c(0.95, 'pertinente')]));
		const fausse = m('x', [c(0.95, 'non_pertinente'), c(0.95, 'non_pertinente')]);
		const b = bootstrapPrecision([...justes, fausse]);
		expect(b).toBe(bootstrapPrecision([...justes, fausse]));
		expect(b!).toBeLessThan(19 / 21);
		expect(bootstrapPrecision(justes)).toBe(1);
		expect(bootstrapPrecision([m('a', [c(0.2, 'pertinente')])])).toBeNull();
	});
});

describe('penteDeCalibration', () => {
	it('proche de 1 pour une note calibrée, sous 1 pour une note trop sûre d’elle', () => {
		const u = (i: number) => (Math.sin(i * 12.9898) * 43758.5453) % 1;
		const paires = Array.from({ length: 4000 }, (_, i) => {
			const z = -4 + 8 * Math.abs(u(i));
			return { z, y: Math.abs(u(i + 100_000)) < 1 / (1 + Math.exp(-z)) };
		});
		const messages = (echelle: number) => [m('a', paires.map(({ z, y }) => c(1 / (1 + Math.exp(-z * echelle)), y ? 'pertinente' : 'non_pertinente', { z: z * echelle })))];
		expect(penteDeCalibration(messages(1))!.pente).toBeGreaterThan(0.85);
		expect(penteDeCalibration(messages(1))!.pente).toBeLessThan(1.15);
		expect(penteDeCalibration(messages(2))!.pente).toBeLessThan(0.6);
		expect(penteDeCalibration([m('a', [c(0.9, 'pertinente')])])).toBeNull();
	});
});

describe('les deux verdicts', () => {
	const bonnes: MesuresDAcceptation = {
		seuil: 0.9,
		precisionExigee: 0.9,
		messages: 140,
		injections: 40,
		justes: 39,
		nonJugees: 0,
		horsPileFausses: 0,
		precision: 39 / 40,
		precisionPessimiste: 39 / 40,
		wilsonBassePessimiste: 0.87,
		sessions: 15,
		injectionsParMessage: 0.3,
		silences: 30,
		sessionsSilence: 12,
		silencesAvecInjection: 1,
		partSilencesAvecInjection: 1 / 30,
		rappel: 0.4,
		utilesAtteintes: 0.6,
		rappel10: 0.9,
		bootstrapP025: 0.9,
		pente: 1.05,
		ordonnee: 0.1,
		ece: 0.2,
		pairesJugees: 3400,
		utiles: 146,
		sessionsJugees: 31,
		observeSurAnnonce: 1.02,
		gainLogLoss: 0.09,
		plafond: 0.4,
	};

	it('les deux tiennent quand tous les critères tiennent ; l’ECE et le bootstrap n’en sont pas', () => {
		expect(examinerCalibration(bonnes)).toEqual({ tenu: true, refus: [] });
		expect(examinerInjection(bonnes)).toEqual({ tenu: true, refus: [] });
		expect(examinerInjection({ ...bonnes, bootstrapP025: 0.1, ece: 0.9 }).tenu).toBe(true);
	});

	it('« les % sont justes » : volumes minimaux', () => {
		expect(examinerCalibration({ ...bonnes, pairesJugees: 999 }).refus).toEqual(['999 paires jugées (au moins 1000)']);
		expect(examinerCalibration({ ...bonnes, utiles: 99 }).refus).toEqual(['99 fiches utiles jugées (au moins 100)']);
		expect(examinerCalibration({ ...bonnes, sessionsJugees: 9 }).refus).toEqual(['9 sessions réelles jugées (au moins 10)']);
		expect(examinerCalibration({ ...bonnes, silences: 19 }).refus[0]).toMatch(/^pas assez de messages silence/u);
		expect(examinerCalibration({ ...bonnes, sessionsSilence: 4 }).refus[0]).toMatch(/^pas assez de messages silence/u);
	});

	it('« les % sont justes » : pente, observé / annoncé (le décalage d’ensemble), gain de log-loss au pire découpage, plafond', () => {
		for (const pente of [0.79, 1.26, null]) expect(examinerCalibration({ ...bonnes, pente }).tenu).toBe(false);
		// une pente juste ne suffit pas : la note qui annonce le double de la réalité est refusée
		expect(examinerCalibration({ ...bonnes, observeSurAnnonce: 0.58 }).refus).toEqual(['observé / annoncé 0.58 (entre 0.8 et 1.25)']);
		expect(examinerCalibration({ ...bonnes, observeSurAnnonce: 1.26 }).tenu).toBe(false);
		expect(examinerCalibration({ ...bonnes, observeSurAnnonce: 0.8 }).tenu).toBe(true);
		expect(examinerCalibration(bonnes, -0.01).refus).toEqual(['gain de log-loss -1 % au pire découpage (au-dessus de 0 %)']);
		expect(examinerCalibration(bonnes, 0).tenu).toBe(false);
		expect(examinerCalibration({ ...bonnes, plafond: 0 }).refus).toEqual(["% vérifiés jusqu'à 0 % (au moins 10 %)"]);
	});

	it('« Mnemo injecte seul » : critère séquentiel au lieu de 25 injections fixes', () => {
		const a80 = { ...bonnes, precisionExigee: 0.8 };
		expect(examinerInjection({ ...a80, injections: 9, justes: 9 }).refus).toEqual([]);
		expect(examinerInjection({ ...a80, injections: 8, justes: 8 }).refus).toEqual(['8 injections simulées dont 0 fausses (au moins 9 pour 0 fausses)']);
		expect(examinerInjection({ ...a80, injections: 15, justes: 14 }).tenu).toBe(true);
		expect(examinerInjection({ ...a80, injections: 14, justes: 13 }).refus).toEqual(['14 injections simulées dont 1 fausses (au moins 15 pour 1 fausses)']);
		expect(examinerInjection({ ...a80, injections: 25, justes: 22, precisionPessimiste: 0.88 }).tenu).toBe(true);
	});

	it('« Mnemo injecte seul » : sessions, précision, silences servis, injections par message', () => {
		expect(examinerInjection({ ...bonnes, sessions: 9 }).refus).toEqual(['9 sessions réelles servies (au moins 10)']);
		expect(examinerInjection({ ...bonnes, precisionPessimiste: 0.89 }).tenu).toBe(false);
		expect(examinerInjection({ ...bonnes, partSilencesAvecInjection: 0.06 }).tenu).toBe(false);
		expect(examinerInjection({ ...bonnes, injectionsParMessage: 0.51 }).tenu).toBe(false);
		// la pente est du verdict des %, plus de celui de l'injection
		expect(examinerInjection({ ...bonnes, pente: 2 }).tenu).toBe(true);
	});

	it('suit la précision exigée des mesures', () => {
		const juste = { ...bonnes, precisionPessimiste: 0.82 };
		expect(examinerInjection({ ...juste, precisionExigee: 0.8 }).tenu).toBe(true);
		expect(examinerInjection({ ...juste, precisionExigee: 0.9 }).refus.some((r: string) => r.startsWith('précision 82 %'))).toBe(true);
	});
});

describe('critère séquentiel', () => {
	it('à 80 % : 9 sans erreur, 15 avec une, 21 avec deux, 25 avec trois (borne basse de Wilson ≥ 70 %)', () => {
		expect([0, 1, 2, 3].map((e) => injectionsRequises(e, 0.8))).toEqual([9, 15, 21, 25]);
		expect(paliersSequentiels(0.8)).toEqual([
			{ erreurs: 0, injections: 9 },
			{ erreurs: 1, injections: 15 },
			{ erreurs: 2, injections: 21 },
			{ erreurs: 3, injections: 25 },
		]);
		// le plus petit : une de moins ne prouve pas
		for (const [e, n] of [[0, 9], [1, 15], [2, 21], [3, 25]] as const) {
			expect(intervalleWilson(n - e, n).basse).toBeGreaterThanOrEqual(0.7);
			expect(intervalleWilson(n - 1 - e, n - 1).basse).toBeLessThan(0.7);
		}
	});

	it('plus exigeant à 90 % ; impossible à 110 %', () => {
		expect(injectionsRequises(0, 0.9)).toBe(16);
		expect(injectionsRequises(0, 1.1)).toBeNull();
	});
});

describe('calibration hors pli', () => {
	const tranche = (de: number, paires: number, pMoyen: number, frequence: number) => ({ de, a: de + 0.1, paires, pMoyen, frequence });

	it('plafond : la plus haute tranche peuplée et compatible, toutes celles d’avant l’étant aussi', () => {
		const table = [tranche(0, 3000, 0.03, 0.031), tranche(0.1, 130, 0.14, 0.15), tranche(0.2, 25, 0.25, 0.28), tranche(0.3, 13, 0.35, 0.3), tranche(0.4, 30, 0.45, 0.45)];
		expect(plafondDAffichage(table)).toBeCloseTo(0.3, 12);
		// un observé hors de l'intervalle de Wilson arrête le plafond (dans les deux sens)
		expect(plafondDAffichage([table[0]!, tranche(0.1, 130, 0.14, 0.3)])).toBeCloseTo(0.1, 12);
		expect(plafondDAffichage([table[0]!, tranche(0.1, 130, 0.3, 0.14)])).toBeCloseTo(0.1, 12);
		expect(plafondDAffichage([tranche(0, 10, 0.03, 0)])).toBe(0);
		expect(plafondDAffichage(Array.from({ length: 10 }, (_, i) => tranche(i / 10, 50, i / 10 + 0.05, i / 10 + 0.05)))).toBeCloseTo(1, 12);
	});

	it('observé / annoncé, gain de log-loss, volumes : sur toutes les paires jugées, sessions réelles seulement', () => {
		const messages = [
			m('a', [c(0.5, 'pertinente'), c(0.5, 'non_pertinente'), c(0.2, 'non_jugee')]),
			m('b', [c(0.25, 'non_pertinente'), c(0.25, 'non_pertinente')]),
			m(SESSION_MANUELLE, [c(0.5, 'pertinente')]),
		];
		const r = mesurerCalibration(messages);
		expect(r).toMatchObject({ pairesJugees: 5, utiles: 2, sessionsJugees: 2 });
		expect(r.observeSurAnnonce).toBeCloseTo(2 / 2);
		expect(r.gainLogLoss!).toBeGreaterThan(0);
		// une note qui annonce le double : observé / annoncé 0,5
		expect(mesurerCalibration([m('a', [c(0.4, 'pertinente'), c(0.4, 'non_pertinente'), c(0.4, 'non_pertinente'), c(0.4, 'non_pertinente'), c(0.4, 'non_pertinente')])]).observeSurAnnonce).toBeCloseTo(0.5);
	});

	it('gain de log-loss : nul pour le taux de base, négatif pour une note qui fait pire ; null sans les deux jugements', () => {
		const base = [0.2, 0.2, 0.2, 0.2, 0.2].map((p, i) => ({ p, pertinente: i === 0 }));
		expect(gainDeLogLoss(base)).toBeCloseTo(0, 12);
		expect(gainDeLogLoss(base.map((x) => ({ ...x, p: x.pertinente ? 0.01 : 0.6 })))!).toBeLessThan(0);
		expect(gainDeLogLoss([{ p: 0.5, pertinente: true }])).toBeNull();
	});
});

describe('le seuil où la note se mesure', () => {
	it('réglage de la mémoire (en %) : seuil, injections et pistes ; 100 % (jamais) se mesure à 90 % ; pistes jamais au-dessus du seuil', () => {
		expect(reglageDInjectionDe({ seuilInjection: 80, injectionsParMessage: 2, seuilPiste: 25, pistesParMessage: 3 })).toMatchObject({ seuil: 0.8, injectionsParMessage: 2, seuilPiste: 0.25, pistesParMessage: 3 });
		expect(reglageDInjectionDe({ seuilInjection: 100, injectionsParMessage: 2, seuilPiste: 95, pistesParMessage: 3 })).toMatchObject({ seuil: 0.9, seuilPiste: 0.9 });
	});

	it('critères de précision : déduits de la précision exigée (Wilson 10 points dessous, pire découpage 5)', () => {
		expect(criteresDePrecision(0.9)).toEqual({ precisionMin: 0.9, wilsonBasseMin: 0.8, pirePrecisionMin: 0.85 });
		expect(criteresDePrecision(0.8)).toEqual({ precisionMin: 0.8, wilsonBasseMin: 0.7, pirePrecisionMin: 0.75 });
	});

	it('précision exigée : réglage de l’entraînement (en %), 80 % par défaut ; garde de l’a priori jamais au-dessus du seuil', () => {
		const contexte = { seuilInjection: 60, injectionsParMessage: 2, seuilPiste: 10, pistesParMessage: 3 };
		expect(reglageDInjectionDe(contexte, { precisionInjection: 65 })).toMatchObject({ precision: 0.65, garde: 0.6 });
		expect(reglageDInjectionDe({ ...contexte, seuilInjection: 90 })).toMatchObject({ precision: 0.8, garde: 0.7 });
	});
});
