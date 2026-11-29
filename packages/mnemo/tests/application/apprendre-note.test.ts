import { describe, expect, it } from 'vitest';
import { apprendreModele, apprendreNote, avecAprioriFiche, choisirConfiguration, jeuDApprentissage, jugementsDesMessages, LAMBDAS, noterMessage, validationEmboitee } from '../../src/application/apprendre-note.ts';
import { jugementsDesCas } from '../../src/application/jugements-du-banc.ts';
import { rapportEnTexte } from '../../src/application/rapport-apprentissage.ts';
import { aprioriDeLaFiche } from '../../src/domaine/apriori-fiche.ts';
import type { Implicite } from '../../src/application/apprendre-note.ts';
import type { CandidateAJuger, CasContexte, Jugement } from '../../src/application/banc-contexte.ts';
import type { Signaux } from '../../src/application/banc-signaux.ts';
import { banc, GGUF_DE_TEST, SCENARIOS } from '../aides/banc-synthetique.ts';
import { variablesDeNote } from '../../src/domaine/modele-de-note.ts';
import { apprendreRegression, probabilite } from '../../src/domaine/regression-logistique.ts';
import type { Exemple } from '../../src/domaine/regression-logistique.ts';

/** Les exemples des paires implicites pour une configuration du Sens seul (comme l'apprentissage les lit). */
const exemplesGestes = (paires: readonly Implicite[], conf: { methode: 'mediane' | 'zscore'; avecApriori: boolean }): Exemple[] =>
	paires.flatMap((p) => {
		const x = variablesDeNote('sens', p.signaux, conf.methode, conf.avecApriori);
		return x === null ? [] : [{ x, y: p.y, poids: p.poids }];
	});

const DATE = '2026-11-25';
const INSTALLES = { installes: GGUF_DE_TEST };

type Fiche = { pertinente: boolean | 'indecise' | null; signaux: Signaux; horsPile?: boolean; empreinte?: string };

function casDe(session: string | undefined, rang: number, fiches: readonly Fiche[]): CasContexte {
	const candidates: CandidateAJuger[] = fiches.map((f, i) => ({
		chemin: `notes/Atelier Vitrail ${session}-${rang}-${i}.md`,
		titre: `Fiche ${i}`,
		ligne: '',
		listes: [],
		signaux: { seule: f.signaux },
		...(f.horsPile ? { horsPile: true } : {}),
		...(f.empreinte === undefined ? {} : { empreinte: f.empreinte }),
	}));
	const jugements: Record<string, Jugement> = {};
	fiches.forEach((f, i) => {
		if (f.pertinente !== null) jugements[candidates[i]!.chemin] = f.pertinente === 'indecise' ? 'indecise' : f.pertinente ? 'pertinente' : 'non_pertinente';
	});
	return {
		nom: `${session ?? 'main'}#${rang}`,
		position: 'projets/Corvel',
		message: `message ${rang}`,
		premier: rang === 1,
		attendues: [],
		interdites: [],
		silence: false,
		...(session === undefined ? {} : { session, rang }),
		candidates,
		jugements,
		gguf: GGUF_DE_TEST,
	};
}

describe('jeuDApprentissage', () => {
	const s: Signaux = { logit: 1, cosinus: 0.8, cosinusRelatif: 0.1, bm25Relatif: 0.5 };

	it('indécises et fiches changées hors de l’apprentissage ; non jugées et hors pile gardées', () => {
		const cas = casDe('S1', 1, [
			{ pertinente: true, signaux: s, empreinte: 'e1' },
			{ pertinente: false, signaux: s, empreinte: 'ancienne' },
			{ pertinente: 'indecise', signaux: s },
			{ pertinente: null, signaux: s },
			{ pertinente: true, signaux: s, horsPile: true },
		]);
		const chemins = cas.candidates!.map((c) => c.chemin);
		const empreintes = new Map([
			[chemins[0]!, 'e1'],
			[chemins[1]!, 'nouvelle'],
		]);
		const jeu = jeuDApprentissage([cas], empreintes, INSTALLES);
		expect(jeu.messages[0]!.candidates.map((c) => c.statut)).toEqual(['pertinente', 'exclue', 'indecise', 'non_jugee', 'pertinente']);
		expect(jeu).toMatchObject({ indecises: 1, empreintesChangees: 1, jointe: false, identite: { manquante: 0, differente: 0 } });
		expect(jeuDApprentissage([cas], empreintes, { ...INSTALLES, empreintes: 'garder' }).messages[0]!.candidates[1]!.statut).toBe('non_pertinente');
	});

	it('cas sautés et sans jugement laissés ; cas étiquetés à la main dans la pseudo-session manuel', () => {
		const juge = casDe('S1', 1, [{ pertinente: true, signaux: s }]);
		const sansJugement = casDe('S1', 2, [{ pertinente: null, signaux: s }]);
		const aLaMain = casDe(undefined, 1, [{ pertinente: true, signaux: s }]);
		const jeu = jeuDApprentissage([juge, { ...juge, saute: true }, sansJugement, aLaMain], null, INSTALLES);
		expect(jeu.messages.map((m) => m.session)).toEqual(['S1', 'manuel']);
	});

	it('identité des modèles : un cas d’autres modèles est écarté, un cas sans identité est compté', () => {
		const autre = { ...casDe('S1', 1, [{ pertinente: true, signaux: s }]), gguf: { sens: 'bge-m3-q8_0.gguf@000000000000', reranker: GGUF_DE_TEST.reranker } };
		const { gguf: _gguf, ...sansIdentite } = casDe('S2', 1, [{ pertinente: true, signaux: s }]);
		const jeu = jeuDApprentissage([autre, sansIdentite], null, INSTALLES);
		expect(jeu.messages).toHaveLength(1);
		expect(jeu.identite).toEqual({ manquante: 1, differente: 1 });
	});

	it('approche le z-score du cosinus quand le banc ne l’a pas enregistré', () => {
		const cas = casDe('S1', 1, [
			{ pertinente: true, signaux: { ...s, cosinus: 0.9, cosinusRelatif: 0.2 } },
			{ pertinente: false, signaux: { ...s, cosinus: 0.7, cosinusRelatif: 0 } },
		]);
		const jeu = jeuDApprentissage([cas], null, INSTALLES);
		expect(jeu.zApproche).toBe(true);
		expect(jeu.messages[0]!.candidates[0]!.signaux.seule!.cosinusZ).toBeCloseTo(2);
	});

	it('lit le z-score du cosinus enregistré par le banc, null compris, sans l’approcher', () => {
		const cas = casDe('S1', 1, [
			{ pertinente: true, signaux: { ...s, cosinus: 0.9, cosinusRelatif: 0.2, cosinusZ: 1.5 } },
			{ pertinente: false, signaux: { ...s, cosinus: null, cosinusRelatif: null, cosinusZ: null } },
		]);
		const jeu = jeuDApprentissage([cas], null, INSTALLES);
		expect(jeu.zApproche).toBe(false);
		expect(jeu.messages[0]!.candidates.map((c) => c.signaux.seule!.cosinusZ)).toEqual([1.5, null]);
	});
});

describe('choix de la configuration', () => {
	it('l’a priori n’est essayé qu’avec assez de paires non nulles, venues d’assez de sessions ; z-score enregistré essayé', () => {
		const jeu = jeuDApprentissage(banc(SCENARIOS.favorable, 7, 60, 20), null, INSTALLES);
		const { lignes, retenue } = choisirConfiguration(jeu, jeu.messages, 'sens');
		expect(new Set(lignes.map((l) => l.lambda))).toEqual(new Set(LAMBDAS));
		expect(new Set(lignes.map((l) => l.methode))).toEqual(new Set(['mediane', 'zscore']));
		expect(lignes.some((l) => l.avecApriori)).toBe(true);
		expect(retenue).not.toBeNull();
		// sans a priori nulle part : jamais essayé
		const sansApriori = jeu.messages.map((m) => ({ ...m, candidates: m.candidates.map((c) => ({ ...c, signaux: { seule: { ...c.signaux.seule!, apriori: 0 } } })) }));
		expect(choisirConfiguration(jeu, sansApriori, 'sens').lignes.some((l) => l.avecApriori)).toBe(false);
	});
});

describe('notes comme au hook', () => {
	it('au niveau Complets, seules les 8 premières selon Sens seul sont notées par le reranker et injectables', () => {
		const jeu = jeuDApprentissage(banc(SCENARIOS.favorable, 3, 40, 12), null, INSTALLES);
		const conf = { requete: 'seule' as const, methode: 'mediane' as const, avecApriori: false, lambda: 0.001 };
		const sens = apprendreModele(jeu.messages, 'sens', conf);
		const complets = apprendreModele(jeu.messages, 'complets', conf);
		for (const m of jeu.messages) {
			const n = noterMessage(m, sens, complets)!;
			expect(n.candidates.filter((c) => c.injectable).length).toBeLessThanOrEqual(8);
			expect(noterMessage(m, sens)!.candidates.every((c) => c.injectable)).toBe(true);
		}
	});
});

describe('validation emboîtée', () => {
	it('aucun message n’est noté par un modèle appris sur sa propre session', () => {
		// la session s000 est la seule où le signal de session est non nul, et il y marque toutes les pertinentes : un modèle qui
		// l'aurait vue lui donnerait du poids ; appris sans elle, il ne peut pas
		const base = banc(SCENARIOS.favorable, 5, 50, 12).map((c) => ({ ...c, candidates: c.candidates!.map((x) => ({ ...x, signaux: { seule: { ...x.signaux.seule!, signalSession: 0 } } })) }));
		const marque = base.map((c) =>
			c.session !== 's000' ? c : { ...c, candidates: c.candidates!.map((x) => (c.jugements?.[x.chemin] === 'pertinente' ? { ...x, signaux: { seule: { ...x.signaux.seule!, signalSession: 1 } } } : x)) },
		);
		const notesDe = (cas: CasContexte[]) =>
			validationEmboitee(jeuDApprentissage(cas, null, INSTALLES), 'sens', 1, LAMBDAS)
				.notes.filter((n) => n.session === 's000')
				.flatMap((n) => n.candidates.map((c) => c.p));
		expect(notesDe(marque).length).toBeGreaterThan(0);
		expect(notesDe(marque)).toEqual(notesDe(base));
	});
});

describe('apprendreNote', { timeout: 60_000 }, () => {
	it('accepte le scénario favorable de la contre-expertise (140 messages, 28 sessions)', () => {
		const rapport = apprendreNote(jeuDApprentissage(banc(SCENARIOS.favorable, 1000, 140, 28), null, INSTALLES), { date: DATE });
		const complets = rapport.niveaux.find((n) => n.niveau === 'complets')!;
		expect(complets.modele.refus).toEqual([]);
		expect(complets.modele.accepte).toBe(true);
		// les deux verdicts : « les % sont justes » d'abord, avec son plafond
		expect(complets.modele).toMatchObject({ calibre: true, refusCalibration: [] });
		expect(complets.modele.plafond!).toBeGreaterThanOrEqual(0.1);
		expect(complets.modele.mesures).toMatchObject({ observeSurAnnonce: expect.any(Number), pireGainLogLoss: expect.any(Number) });
		expect(complets.tirages).toHaveLength(3);
		expect(complets.grille).toHaveLength(9);
		expect(complets.stabilite.reduce((s, x) => s + x.fois, 0)).toBe(15);
		expect(complets.modele.poids.logit).toBeGreaterThan(0);
		expect(complets.modele.poids.apriori ?? 0).toBeLessThanOrEqual(1);
		expect(complets.modele.poids.signalSession ?? 0).toBeLessThanOrEqual(1.5);
		for (const w of Object.values(complets.modele.poids)) expect(w).toBeGreaterThanOrEqual(0);
		expect(complets.modele).toMatchObject({ apprisLe: DATE, gguf: GGUF_DE_TEST, converge: true });
		expect(rapport.coefficients.complets).toBe(complets.modele);
	});

	it('le Complets prend la variante de requête du Sens seul (validation emboîtée et modèle final) ; échelle des signaux enregistrée', () => {
		// requête seule : seuls les mots disent quelque chose ; jointe : seul le logit. Libre, le Complets prendrait la jointe.
		const bruit = (chemin: string, k: number) => ((chemin.length * 7919 + k * 104729 + [...chemin].reduce((a, c) => a + c.charCodeAt(0), 0)) % 1000) / 1000 - 0.5;
		const cas = banc(SCENARIOS.favorable, 1000, 80, 16).map((c) => ({
			...c,
			candidates: c.candidates!.map((x) => {
				const seule = x.signaux.seule!;
				return {
					...x,
					signaux: {
						seule: { ...seule, logit: seule.logit === null ? null : bruit(x.chemin, 1) * 6, cosinusRelatif: 0, cosinusZ: 0 },
						jointe: { ...seule, cosinusRelatif: 0, cosinusZ: 0, bm25Relatif: 0, signalSession: 0, apriori: 0 },
					},
				};
			}),
		}));
		const jeu = jeuDApprentissage(cas, null, INSTALLES);
		expect(jeu.jointe).toBe(true);
		expect(choisirConfiguration(jeu, jeu.messages, 'complets').retenue!.requete).toBe('jointe');
		expect(choisirConfiguration(jeu, jeu.messages, 'complets', { requete: 'seule' }).lignes.every((l) => l.requete === 'seule')).toBe(true);
		const echelle = { poidsInjection: 0.3, demiVieInjection: 4, apriori: 'signature' };
		const rapport = apprendreNote(jeu, { date: DATE, graines: [1], echelle });
		expect(rapport.coefficients.sens.requete).toBe('seule');
		expect(rapport.coefficients.complets.requete).toBe('seule');
		const complets = rapport.niveaux.find((n) => n.niveau === 'complets')!;
		expect(complets.stabilite.every((x) => x.configuration.startsWith('requête seule'))).toBe(true);
		expect(rapport.coefficients.sens.echelle).toEqual(echelle);
		expect(rapport.coefficients.complets.echelle).toEqual(echelle);
	});

	it('refuse le scénario au hasard', () => {
		const rapport = apprendreNote(jeuDApprentissage(banc(SCENARIOS.auHasard, 1000, 140, 28), null, INSTALLES), { date: DATE, graines: [1] });
		for (const n of rapport.niveaux) expect(n.modele).toMatchObject({ accepte: false, calibre: false, plafond: 0 });
	});

	it('refuse sans identité des modèles, et sous 10 sessions réelles', () => {
		const sansIdentite = banc(SCENARIOS.favorable, 1000, 140, 28).map(({ gguf: _gguf, ...c }) => c);
		const rapport = apprendreNote(jeuDApprentissage(sansIdentite, null, INSTALLES), { date: DATE, graines: [1] });
		expect(rapport.coefficients.complets.refus).toContain('identité des modèles absente sur 140 cas (--completer la recalcule)');
		const peu = apprendreNote(jeuDApprentissage(banc(SCENARIOS.favorable, 1000, 40, 6), null, INSTALLES), { date: DATE, graines: [1] });
		expect(peu.coefficients.complets.accepte).toBe(false);
		expect(peu.coefficients.complets.refus.some((r) => r.includes('sessions réelles servies'))).toBe(true);
	});

	it('un niveau sans aucune paire notée reste non appris', () => {
		const cas = banc(SCENARIOS.favorable, 2, 20, 6).map((c) => ({ ...c, candidates: c.candidates!.map((x) => ({ ...x, signaux: { seule: { ...x.signaux.seule!, logit: null } } })) }));
		const rapport = apprendreNote(jeuDApprentissage(cas, null, INSTALLES), { date: DATE, graines: [1] });
		expect(rapport.coefficients.complets).toMatchObject({ accepte: false, refus: ['aucune paire jugée pour ce niveau'], poids: {} });
		expect(rapport.coefficients.sens.paires).toBeGreaterThan(0);
	});
});

describe('paires implicites des gestes', { timeout: 60_000 }, () => {
	/** Paires implicites d'une session : signal de session fort et utile, ou nul et pas utile. */
	const implicites = (session: string, nombre: number, avecLogit = false): Implicite[] =>
		Array.from({ length: nombre }, (_, i) => ({
			session,
			signaux: { cosinusRelatif: (i % 5) / 20, cosinusZ: 0, bm25Relatif: 0, signalSession: i % 2, ...(avecLogit ? { logit: i % 3 } : {}) },
			y: i % 2 === 1,
			poids: 1 + (i % 3),
		}));
	const sansSignalDeSession = () =>
		banc(SCENARIOS.favorable, 5, 50, 12).map((c) => ({ ...c, candidates: c.candidates!.map((x) => ({ ...x, signaux: { seule: { ...x.signaux.seule!, signalSession: 0 } } })) }));

	it('n’entrent que dans les plis d’apprentissage : jamais dans le modèle qui note leur propre session', () => {
		const jeu = jeuDApprentissage(sansSignalDeSession(), null, INSTALLES);
		const notes = (session: string, paires: readonly Implicite[]) =>
			validationEmboitee(jeu, 'sens', 1, LAMBDAS, paires)
				.notes.filter((n) => (session === 's000' ? n.session === 's000' : n.session !== 's000'))
				.flatMap((n) => n.candidates.map((c) => c.p));
		const de000 = implicites('s000', 60);
		// les notes de s000 ignorent ses paires implicites ; celles des autres sessions les ont apprises
		expect(notes('s000', de000)).toEqual(notes('s000', []));
		expect(notes('autres', de000)).not.toEqual(notes('autres', []));
		// une session absente du banc est toujours du côté de l'apprentissage
		expect(notes('s000', implicites('hors-banc', 60))).not.toEqual(notes('s000', []));
	});

	it('modèle final appris avec elles ; rapport : utilisées et écartées par niveau (sans logit : Sens seul seulement)', () => {
		const jeu = jeuDApprentissage(sansSignalDeSession(), null, INSTALLES);
		const paires = [...implicites('hors-banc', 40), ...implicites('hors-banc-2', 10, true)];
		const sans = apprendreNote(jeu, { date: DATE, graines: [1] });
		const avec = apprendreNote(jeu, { date: DATE, graines: [1], implicites: paires });
		expect(avec.coefficients.sens.poids.signalSession ?? 0).toBeGreaterThan(sans.coefficients.sens.poids.signalSession ?? 0);
		expect(avec.niveaux.find((n) => n.niveau === 'sens')!.implicites).toEqual({ utilisees: 50, ecartees: 0 });
		expect(avec.niveaux.find((n) => n.niveau === 'complets')!.implicites).toEqual({ utilisees: 10, ecartees: 40 });
		expect(sans.niveaux.every((n) => n.implicites.utilisees === 0 && n.implicites.ecartees === 0)).toBe(true);
		// les paires du banc et ses mesures restent celles du banc
		expect(avec.coefficients.sens.paires).toBe(sans.coefficients.sens.paires);
		expect(avec.paires).toEqual(sans.paires);
	});

	it('ne déplacent pas le niveau d’ensemble : biais réappris sur le banc seul, observé / annoncé hors pli ≈ 1 (D1)', () => {
		const jeu = jeuDApprentissage(banc(SCENARIOS.favorable, 30, 60, 12), null, INSTALLES);
		// des ➤ lourdes, toutes utiles, aux signaux des candidates du banc : sans recalage, la note annoncerait bien plus que la réalité
		const signaux = jeu.messages.flatMap((m) => m.candidates.map((c) => c.signaux.seule!)).filter((x, i) => i % 7 === 0);
		const fleches: Implicite[] = signaux.slice(0, 200).map((x, i) => ({ session: `hors-banc-${i % 9}`, signaux: x, y: true, poids: 5 }));
		const conf = { requete: 'seule' as const, methode: 'mediane' as const, avecApriori: false, lambda: 0.001 };
		const exemples = jeu.messages.flatMap((m) =>
			m.candidates.flatMap((c) => {
				if (c.horsPile || (c.statut !== 'pertinente' && c.statut !== 'non_pertinente')) return [];
				const x = variablesDeNote('sens', c.signaux.seule!, 'mediane', false);
				return x === null ? [] : [{ x, y: c.statut === 'pertinente' }];
			}),
		);
		const utiles = exemples.filter((e) => e.y).length;
		const annonce = (r: { biais: number; poids: number[] }) => exemples.reduce((n, e) => n + probabilite(r, e.x), 0);
		const naif = apprendreRegression([...exemples, ...exemplesGestes(fleches, conf)], { lambda: conf.lambda, maximums: [null, null, 1.5, 1] });
		expect(utiles / annonce(naif)).toBeLessThan(0.7);
		// le modèle appris avec elles annonce, sur le banc, ce qui y est utile
		const appris = apprendreModele(jeu.messages, 'sens', conf, fleches);
		expect(annonce(appris.r)).toBeCloseTo(utiles, 0);
		// hors pli, les % restent justes : observé / annoncé dans les bornes du verdict
		const avec = validationEmboitee(jeu, 'sens', 1, LAMBDAS, fleches).mesures.observeSurAnnonce!;
		expect(avec).toBeGreaterThan(0.8);
		expect(avec).toBeLessThan(1.25);
	});

	it('une paire sans la variable d’une configuration (z-score absent) est laissée', () => {
		const jeu = jeuDApprentissage(banc(SCENARIOS.favorable, 3, 30, 8), null, INSTALLES);
		const conf = { requete: 'jointe' as const, methode: 'zscore' as const, avecApriori: false, lambda: 0.001 };
		const sansZ = implicites('hors-banc', 30).map(({ signaux: { cosinusZ: _z, ...s }, ...p }) => ({ ...p, signaux: s }));
		expect(apprendreModele(jeu.messages, 'sens', conf, sansZ).r).toEqual(apprendreModele(jeu.messages, 'sens', conf).r);
		expect(apprendreModele(jeu.messages, 'sens', conf, implicites('hors-banc', 30)).r).not.toEqual(apprendreModele(jeu.messages, 'sens', conf).r);
	});
});

describe('a priori de la fiche', { timeout: 60_000 }, () => {
	/**
	 * Une mémoire où une fiche (`utile.md`) est utile à chaque message de chaque session, et les autres jamais, avec les mêmes
	 * signaux : seule l'identité de la fiche sépare, ce que l'a priori de la fiche apprend des autres sessions.
	 */
	function bancParFiche(sessions: number, messages: number): CasContexte[] {
		const cas: CasContexte[] = [];
		for (let si = 0; si < sessions; si++) {
			for (let r = 1; r <= messages; r++) {
				const fiches = ['utile.md', ...Array.from({ length: 7 }, (_, i) => `notes/autre-${(si * 3 + r + i) % 25}.md`)];
				const candidates: CandidateAJuger[] = fiches.map((chemin, i) => ({
					chemin,
					titre: chemin,
					ligne: '',
					listes: [],
					signaux: { seule: { logit: -2 + ((i + r) % 3), cosinus: 0.7, cosinusRelatif: ((i * 7 + r) % 5) / 50, cosinusZ: ((i * 7 + r) % 5) / 2, bm25Relatif: ((i + si) % 4) / 4, signalSession: 0, apriori: 0 } },
				}));
				const jugements: Record<string, Jugement> = Object.fromEntries(fiches.map((c) => [c, c === 'utile.md' ? 'pertinente' : 'non_pertinente']));
				const session = `s${String(si).padStart(3, '0')}`;
				cas.push({ nom: `${session}#${r}`, position: '', message: `message ${r}`, premier: r === 1, attendues: [], interdites: [], silence: false, session, rang: r, horodatageMs: si * 1000 + r, candidates, jugements, gguf: GGUF_DE_TEST });
			}
		}
		return cas;
	}

	it('chaque message ne lit que les jugements des autres sessions, d’avant lui, hors des sessions exclues', () => {
		const jeu = jeuDApprentissage(bancParFiche(3, 2), null, INSTALLES);
		const { messages } = avecAprioriFiche(jeu.messages, []);
		const de = (session: string, rang: number, chemin = 'utile.md') => messages.find((m) => m.session === session && m.rang === rang)!.candidates.find((c) => c.chemin === chemin)!.signaux.seule!.aprioriFiche;
		// première session : aucun message d'avant, d'une autre session
		expect(de('s000', 1)).toBe(0);
		expect(de('s000', 2)).toBe(0);
		// deuxième : les 2 messages de s000 (16 jugements dont 2 utiles)
		expect(de('s001', 1)).toBeCloseTo(aprioriDeLaFiche(2, 2, 2 / 16), 10);
		// troisième : s000 et s001
		expect(de('s002', 2)).toBeCloseTo(aprioriDeLaFiche(4, 4, 4 / 32), 10);
		// s000 exclue (pli de test) : la troisième session ne lit plus que s001
		const sansS000 = avecAprioriFiche(jeu.messages, [], { exclues: new Set(['s000']) }).messages;
		expect(sansS000.find((m) => m.session === 's002')!.candidates[0]!.signaux.seule!.aprioriFiche).toBeCloseTo(aprioriDeLaFiche(2, 2, 2 / 16), 10);
		// une paire implicite lit les autres sessions, sans limite de temps ; sans fiche, elle reste telle quelle
		const [paire, sansFiche] = avecAprioriFiche(jeu.messages, [
			{ session: 's000', fiche: 'utile.md', signaux: { cosinusRelatif: 0, bm25Relatif: 0 }, y: true, poids: 1 },
			{ session: 's000', signaux: { cosinusRelatif: 0, bm25Relatif: 0 }, y: true, poids: 1 },
		]).implicites;
		expect(paire!.signaux.aprioriFiche).toBeCloseTo(aprioriDeLaFiche(4, 4, 4 / 32), 10);
		expect(sansFiche!.signaux.aprioriFiche).toBeUndefined();
	});

	it('sans fuite : les jugements d’une session ne changent jamais les notes de ses propres messages', () => {
		const cas = bancParFiche(12, 4);
		const inverse = cas.map((c) => (c.session !== 's000' ? c : { ...c, jugements: Object.fromEntries(Object.entries(c.jugements!).map(([k, j]) => [k, j === 'pertinente' ? 'non_pertinente' : 'pertinente'])) as Record<string, Jugement> }));
		const notesDe000 = (c: CasContexte[]) =>
			validationEmboitee(jeuDApprentissage(c, null, INSTALLES), 'complets', 1, LAMBDAS, [], undefined, { aprioriFiche: true })
				.notes.filter((n) => n.session === 's000')
				.flatMap((n) => n.candidates.map((x) => x.p));
		expect(notesDe000(cas).length).toBeGreaterThan(0);
		expect(notesDe000(inverse)).toEqual(notesDe000(cas));
	});

	it('retenu par la sélection quand il sépare, avec son poids (plafonné) ; le rapport le dit', () => {
		const jeu = jeuDApprentissage(bancParFiche(12, 4), null, INSTALLES);
		const rapport = apprendreNote(jeu, { date: DATE, graines: [1] });
		for (const n of rapport.niveaux) {
			expect(n.aprioriFiche).toMatchObject({ essaye: true, retenu: true });
			expect(n.aprioriFiche!.poids).toBeGreaterThan(0);
			expect(n.aprioriFiche!.poids).toBeLessThanOrEqual(1);
			expect(n.modele.poids.aprioriFiche).toBe(n.aprioriFiche!.poids);
		}
		expect(rapportEnTexte(rapport, [])).toMatch(/a priori de la fiche \(jugements des autres sessions\) : retenu, poids \d/);
		// sans lui (option coupée) : jamais essayé, poids nul
		const sans = apprendreNote(jeu, { date: DATE, graines: [1], aprioriFiche: false });
		for (const n of sans.niveaux) expect(n.aprioriFiche).toEqual({ essaye: false, retenu: false, poids: 0 });
		expect(rapportEnTexte(sans, [])).toContain('a priori de la fiche (jugements des autres sessions) : pas essayé');
	});

	it('jugementsDesCas : les jugements validés des messages rejouables, indécises et sautés exclus', () => {
		const [a, b] = bancParFiche(2, 1);
		const cas: CasContexte[] = [
			{ ...a!, jugements: { ...a!.jugements, 'notes/autre-1.md': 'indecise' } },
			{ ...b!, saute: true },
		];
		const jugements = jugementsDesCas(cas);
		expect(jugements.every((j) => j.session === 's000' && j.instantMs === 1)).toBe(true);
		expect(jugements.filter((j) => j.utile).map((j) => j.fiche)).toEqual(['utile.md']);
		expect(jugements.some((j) => j.fiche === 'notes/autre-1.md')).toBe(false);
		expect(jugements).toHaveLength(7);
		// les mêmes que ceux que l'apprentissage lit
		const synthetique = banc(SCENARIOS.favorable, 3, 30, 8);
		const cle = (x: { fiche: string; session: string; instantMs: number; utile: boolean }) => `${x.session}|${x.instantMs}|${x.fiche}|${x.utile}`;
		const pourLApprentissage = jugementsDesMessages(jeuDApprentissage(synthetique, null, { empreintes: 'garder', installes: { sens: null, reranker: null } }).messages);
		expect(pourLApprentissage.length).toBeGreaterThan(0);
		expect(jugementsDesCas(synthetique).map(cle).sort()).toEqual(pourLApprentissage.map(cle).sort());
	});
});
