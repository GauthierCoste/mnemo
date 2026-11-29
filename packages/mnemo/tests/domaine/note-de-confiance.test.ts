import { describe, expect, it } from 'vitest';
import { echelleDesSignaux, enModelesDeDepart, jsonDeCoefficients, lireCoefficients, modeleNonAppris, REFUS_DEPART } from '../../src/domaine/modele-de-note.ts';
import { REGLAGES_PAR_DEFAUT } from '../../src/domaine/reglages.ts';
import type { ModeleDeNote, SignauxDeNote } from '../../src/domaine/modele-de-note.ts';
import { COEFFICIENTS_NOTE } from '../../src/domaine/coefficients-note.ts';
import { classementCalibre, donneDesPourcents, etatDuModele, garderLesNiveauxSansPaire, modelesDeNote, noteApprise, noteDeConfiance, noterLaCandidate, ordonnerParNote, pCalibre, rangDeLEtat } from '../../src/domaine/note-de-confiance.ts';
import { injectables } from '../../src/domaine/injection-automatique.ts';
import { sigmoide } from '../../src/domaine/regression-logistique.ts';

const INSTALLES = { sens: 'sens.gguf@aaaaaaaaaaaa', reranker: 'reranker.gguf@bbbbbbbbbbbb' };
const ECHELLE = echelleDesSignaux(REGLAGES_PAR_DEFAUT.contexte);
const modele = (surcharge: Partial<ModeleDeNote> = {}): ModeleDeNote => ({
	...modeleNonAppris(),
	apprisLe: '2026-11-25',
	refus: [],
	accepte: true,
	gguf: INSTALLES,
	echelle: ECHELLE,
	poids: { cosinusRelatif: 1 },
	...surcharge,
});
const SENS = modele({ biais: -1, poids: { cosinusRelatif: 4, bm25Relatif: 2, signalSession: 1, apriori: 0.5 } });
const COMPLETS = modele({ biais: -2, poids: { logit: 0.8, cosinusRelatif: 2 } });
const s = (surcharge: Partial<SignauxDeNote> = {}): SignauxDeNote => ({ cosinusRelatif: 0.1, cosinusZ: 1.5, bm25Relatif: 0.5, signalSession: 0, apriori: 0, ...surcharge });

describe('noteDeConfiance', () => {
	it('p = σ(biais + Σ poids·variable)', () => {
		const n = noteDeConfiance(SENS, 'sens', s({ signalSession: 0.3, apriori: 0.4 }))!;
		const z = -1 + 4 * 0.1 + 2 * 0.5 + 0.3 + 0.5 * 0.4;
		expect(n.p).toBeCloseTo(sigmoide(z), 12);
		expect(n.pSansApriori).toBeCloseTo(sigmoide(z - 0.5 * 0.4), 12);
	});

	it('monotone en chaque variable (poids ≥ 0)', () => {
		const base = noteDeConfiance(SENS, 'sens', s())!.p;
		for (const plus of [{ cosinusRelatif: 0.2 }, { bm25Relatif: 0.9 }, { signalSession: 0.5 }, { apriori: 1 }]) expect(noteDeConfiance(SENS, 'sens', s(plus))!.p).toBeGreaterThan(base);
	});

	it('conventions de l’apprentissage : bm25 null = 0, signal et a priori absents = 0, cosinus null : pas de note', () => {
		expect(noteDeConfiance(SENS, 'sens', s({ bm25Relatif: null }))!.p).toBeCloseTo(noteDeConfiance(SENS, 'sens', s({ bm25Relatif: 0 }))!.p, 12);
		const { signalSession: _s, apriori: _a, ...sans } = s();
		expect(noteDeConfiance(SENS, 'sens', sans)!.p).toBeCloseTo(noteDeConfiance(SENS, 'sens', s())!.p, 12);
		expect(noteDeConfiance(SENS, 'sens', s({ cosinusRelatif: null }))).toBeNull();
		// sans a priori : p_sans_apriori = p
		const n = noteDeConfiance(SENS, 'sens', s())!;
		expect(n.pSansApriori).toBe(n.p);
	});

	it('méthode du cosinus : le z-score lu dans cosinusZ ; absent, pas de note', () => {
		const z = modele({ biais: 0, poids: { cosinusRelatif: 1 }, methodeCosinus: 'zscore' });
		expect(noteDeConfiance(z, 'sens', s())!.p).toBeCloseTo(sigmoide(1.5), 12);
		expect(noteDeConfiance(z, 'sens', s({ cosinusZ: null }))).toBeNull();
	});

	it('niveau Complets : le logit nécessaire', () => {
		expect(noteDeConfiance(COMPLETS, 'complets', s())).toBeNull();
		expect(noteDeConfiance(COMPLETS, 'complets', s({ logit: 2 }))!.p).toBeCloseTo(sigmoide(-2 + 1.6 + 0.2), 12);
	});
});

describe('état des modèles et note d’une candidate', () => {
	it('jamais appris (ou sans poids), refusé, d’autres GGUF, accepté', () => {
		expect(etatDuModele(modeleNonAppris(), 'sens', INSTALLES, ECHELLE)).toBe('non_appris');
		expect(etatDuModele(modele({ poids: {}, accepte: false, refus: ['aucune paire'] }), 'sens', INSTALLES, ECHELLE)).toBe('non_appris');
		expect(etatDuModele(modele({ accepte: false }), 'sens', INSTALLES, ECHELLE)).toBe('refuse');
		expect(etatDuModele(modele(), 'complets', { ...INSTALLES, reranker: 'reranker.gguf@cccccccccccc' }, ECHELLE)).toBe('refuse');
		expect(etatDuModele(modele(), 'sens', { ...INSTALLES, sens: 'sens.gguf@cccccccccccc' }, ECHELLE)).toBe('refuse');
		expect(etatDuModele(modele(), 'sens', INSTALLES, ECHELLE)).toBe('accepte');
		// un modèle installé inconnu ne compte pas comme différent
		expect(etatDuModele(modele(), 'complets', { sens: null, reranker: null }, ECHELLE)).toBe('accepte');
	});

	it('Sens seul : seul le GGUF du sens compte (un autre reranker ne le refuse pas)', () => {
		const autreReranker = { ...INSTALLES, reranker: 'reranker.gguf@cccccccccccc' };
		expect(etatDuModele(modele(), 'sens', autreReranker, ECHELLE)).toBe('accepte');
		expect(etatDuModele(modele(), 'complets', autreReranker, ECHELLE)).toBe('refuse');
	});

	it('échelle des signaux : un modèle appris avec d’autres réglages du signal de session, ou sans échelle, est refusé', () => {
		const autre = echelleDesSignaux({ ...REGLAGES_PAR_DEFAUT.contexte, poidsInjection: REGLAGES_PAR_DEFAUT.contexte.poidsInjection + 0.1 });
		expect(etatDuModele(modele(), 'sens', INSTALLES, autre)).toBe('refuse');
		expect(etatDuModele(modele(), 'sens', INSTALLES, echelleDesSignaux({ ...REGLAGES_PAR_DEFAUT.contexte, demiVieInjection: 99 }))).toBe('refuse');
		expect(etatDuModele(modele({ echelle: null }), 'sens', INSTALLES, ECHELLE)).toBe('refuse');
		expect(etatDuModele(modele({ echelle: { ...ECHELLE, apriori: 'autre' } }), 'sens', INSTALLES, ECHELLE)).toBe('refuse');
	});

	it('garde-fou : un Complets d’une autre variante de requête que le Sens seul est refusé', () => {
		const m = modelesDeNote({ complets: { ...COMPLETS, requete: 'jointe' }, sens: SENS }, INSTALLES, ECHELLE);
		expect(m.complets.etat).toBe('refuse');
		expect(m.sens.etat).toBe('accepte');
		expect(modelesDeNote({ complets: COMPLETS, sens: SENS }, INSTALLES, ECHELLE).complets.etat).toBe('accepte');
	});

	it('modèle de départ : son propre état, quels que soient les GGUF installés et l’échelle ; jamais appris s’il n’a pas de poids', () => {
		const depart = enModelesDeDepart({ complets: COMPLETS, sens: SENS });
		expect(depart.sens).toMatchObject({ origine: 'depart', accepte: false, apprisLe: '2026-11-25', gguf: { sens: null, reranker: null }, echelle: null, refus: [REFUS_DEPART] });
		expect(depart.sens.poids).toEqual(SENS.poids);
		expect(etatDuModele(depart.sens, 'sens', INSTALLES, ECHELLE)).toBe('depart');
		expect(etatDuModele(depart.complets, 'complets', { sens: 'sens.gguf@cccccccccccc', reranker: 'reranker.gguf@dddddddddddd' }, ECHELLE)).toBe('depart');
		expect(etatDuModele(depart.sens, 'sens', INSTALLES, echelleDesSignaux({ ...REGLAGES_PAR_DEFAUT.contexte, demiVieInjection: 99 }))).toBe('depart');
		// un niveau jamais appris le reste
		expect(enModelesDeDepart({ complets: modeleNonAppris(), sens: SENS }).complets).toEqual(modeleNonAppris());
		expect(etatDuModele({ ...modeleNonAppris(), origine: 'depart' }, 'sens', INSTALLES, ECHELLE)).toBe('non_appris');
		// le garde-fou des variantes de requête ne le touche pas : il n'est pas accepté
		const m = modelesDeNote({ complets: { ...depart.complets, requete: 'jointe' }, sens: depart.sens }, INSTALLES, ECHELLE);
		expect([m.complets.etat, m.sens.etat]).toEqual(['depart', 'depart']);
		expect(noteApprise(m)).toBe(true);
	});

	it('régime de départ = régime refusé : sa note ordonne, sans % (jamais calibrée), marquée de départ', () => {
		const depart = modelesDeNote(enModelesDeDepart({ complets: COMPLETS, sens: SENS }), INSTALLES, ECHELLE);
		const refuses = modelesDeNote({ complets: modele({ ...COMPLETS, accepte: false, refus: ['x'] }), sens: modele({ ...SENS, accepte: false, refus: ['x'] }) }, INSTALLES, ECHELLE);
		for (const signaux of [s(), s({ logit: 2 })]) {
			const n = noterLaCandidate(depart, signaux)!;
			const r = noterLaCandidate(refuses, signaux)!;
			expect(n).toEqual({ ...r, depart: true });
			expect(n.calibree).toBe(false);
			expect(pCalibre(n)).toBeNull();
			expect(classementCalibre([n])).toBe(false);
		}
		// un Sens seul accepté garde la main sur un Complets de départ
		const mixte = modelesDeNote({ complets: enModelesDeDepart({ complets: COMPLETS, sens: SENS }).complets, sens: SENS }, INSTALLES, ECHELLE);
		expect(noterLaCandidate(mixte, s({ logit: 2 }))).toMatchObject({ niveau: 'sens', calibree: true });
		expect(noterLaCandidate(mixte, s({ logit: 2 }))!.depart).toBeUndefined();
	});

	it('module livré : chaque niveau de départ ou jamais appris, jamais accepté, sans GGUF ni échelle', () => {
		const m = modelesDeNote(COEFFICIENTS_NOTE, INSTALLES, ECHELLE);
		for (const n of ['complets', 'sens'] as const) {
			expect(['depart', 'non_appris']).toContain(m[n].etat);
			expect(COEFFICIENTS_NOTE[n].accepte).toBe(false);
			expect(COEFFICIENTS_NOTE[n].gguf).toEqual({ sens: null, reranker: null });
			expect(COEFFICIENTS_NOTE[n].echelle).toBeNull();
		}
	});

	it('Complets pour une candidate notée par le reranker, Sens seul sinon ; accepté ou non ; null sans modèle qui la note', () => {
		const m = modelesDeNote({ complets: COMPLETS, sens: SENS }, INSTALLES, ECHELLE);
		expect(noterLaCandidate(m, s({ logit: 2 }))).toMatchObject({ niveau: 'complets', calibree: true });
		expect(noterLaCandidate(m, s())).toMatchObject({ niveau: 'sens', calibree: true });
		expect(noterLaCandidate(m, s({ logit: null }))).toMatchObject({ niveau: 'sens' });
		expect(noterLaCandidate(m, s({ cosinusRelatif: null, logit: 2 }))).toBeNull();
		const refuses = modelesDeNote({ complets: COMPLETS, sens: modele({ ...SENS, accepte: false, refus: ['x'] }) }, INSTALLES, ECHELLE);
		const n = noterLaCandidate(refuses, s())!;
		expect(n.calibree).toBe(false);
		expect(pCalibre(n)).toBeNull();
		// Complets jamais appris : le Sens seul note aussi les rerankées
		const sensSeul = modelesDeNote({ complets: modeleNonAppris(), sens: SENS }, INSTALLES, ECHELLE);
		expect(noterLaCandidate(sensSeul, s({ logit: 2 }))).toMatchObject({ niveau: 'sens' });
	});

	it('un Complets refusé ne remplace pas un Sens seul accepté (le logit est journalisé seulement) ; tous deux refusés : le Complets note', () => {
		const completsRefuse = modele({ ...COMPLETS, accepte: false, refus: ['x'] });
		const mixte = modelesDeNote({ complets: completsRefuse, sens: SENS }, INSTALLES, ECHELLE);
		expect(noterLaCandidate(mixte, s({ logit: 2 }))).toMatchObject({ niveau: 'sens', calibree: true });
		const refuses = modelesDeNote({ complets: completsRefuse, sens: modele({ ...SENS, accepte: false, refus: ['x'] }) }, INSTALLES, ECHELLE);
		expect(noterLaCandidate(refuses, s({ logit: 2 }))).toMatchObject({ niveau: 'complets', calibree: false });
		// Complets accepté, Sens seul refusé : le Complets note les rerankées
		const completsSeul = modelesDeNote({ complets: COMPLETS, sens: modele({ ...SENS, accepte: false, refus: ['x'] }) }, INSTALLES, ECHELLE);
		expect(noterLaCandidate(completsSeul, s({ logit: 2 }))).toMatchObject({ niveau: 'complets', calibree: true });
	});

	it('a priori inconnu (hook sans service) : une note qui le pèse n’est pas calibrée ; sans poids sur l’a priori, si', () => {
		const m = modelesDeNote({ complets: COMPLETS, sens: SENS }, INSTALLES, ECHELLE);
		expect(noterLaCandidate(m, s(), { aprioriConnu: false })).toMatchObject({ niveau: 'sens', calibree: false });
		expect(noterLaCandidate(m, s(), { aprioriConnu: true })).toMatchObject({ calibree: true });
		// le Complets ne pèse pas l'a priori
		expect(noterLaCandidate(m, s({ logit: 1 }), { aprioriConnu: false })).toMatchObject({ niveau: 'complets', calibree: true });
	});

	it('a priori de la fiche : retiré de p sans a priori (garde de l’injection) ; absent des signaux, une note qui le pèse n’est pas calibrée', () => {
		const sens = modele({ biais: -1, poids: { cosinusRelatif: 4, apriori: 0.5, aprioriFiche: 0.8 } });
		const n = noteDeConfiance(sens, 'sens', s({ apriori: 0.4, aprioriFiche: 0.6 }))!;
		const z = -1 + 4 * 0.1 + 0.5 * 0.4 + 0.8 * 0.6;
		expect(n.p).toBeCloseTo(sigmoide(z), 12);
		expect(n.pSansApriori).toBeCloseTo(sigmoide(z - 0.5 * 0.4 - 0.8 * 0.6), 12);
		const m = modelesDeNote({ complets: COMPLETS, sens }, INSTALLES, ECHELLE);
		expect(noterLaCandidate(m, s({ aprioriFiche: 0 }), { aprioriConnu: true })).toMatchObject({ calibree: true, injecte: true });
		expect(noterLaCandidate(m, s(), { aprioriConnu: true })).toMatchObject({ calibree: false, injecte: false });
		// sans poids sur l'a priori de la fiche, son absence ne change rien
		expect(noterLaCandidate(modelesDeNote({ complets: COMPLETS, sens: SENS }, INSTALLES, ECHELLE), s(), { aprioriConnu: true })).toMatchObject({ calibree: true });
	});

	it('ordre par la note : décroissant, sans note ensuite, l’ordre donné à égalité', () => {
		const notes: Record<string, number | null> = { a: 0.2, b: null, c: 0.9, d: 0.2, e: null };
		expect(ordonnerParNote(['a', 'b', 'c', 'd', 'e'], (x) => notes[x]!)).toEqual(['c', 'a', 'd', 'b', 'e']);
	});

	it('calibré : au moins une note, toutes de modèles acceptés', () => {
		const n = (accepte: boolean) => ({ p: 0.5, pSansApriori: 0.5, niveau: 'sens' as const, calibree: accepte, injecte: accepte });
		expect(classementCalibre([n(true), null])).toBe(true);
		expect(classementCalibre([n(true), n(false)])).toBe(false);
		expect(classementCalibre([null])).toBe(false);
	});
});

describe('garderLesNiveauxSansPaire', () => {
	const actuels = modelesDeNote({ complets: enModelesDeDepart({ complets: COMPLETS, sens: SENS }).complets, sens: SENS }, INSTALLES, ECHELLE);
	const vide = { ...modeleNonAppris(), apprisLe: '2026-11-26', refus: ['aucune paire jugée pour ce niveau'] };
	const nouveauSens = modele({ biais: -3, apprisLe: '2026-11-26' });

	it('un niveau sans paire garde le modèle actuel (de départ ici) ; un niveau appris prend le nouveau', () => {
		const c = garderLesNiveauxSansPaire({ complets: vide, sens: nouveauSens }, actuels);
		expect(c.complets).toBe(actuels.complets.modele);
		expect(c.complets.origine).toBe('depart');
		expect(c.sens).toBe(nouveauSens);
	});

	it('un niveau sans paire, et rien d’appris avant : le nouveau (vide) est écrit', () => {
		const rien = modelesDeNote({ complets: modeleNonAppris(), sens: modeleNonAppris() }, INSTALLES, ECHELLE);
		expect(garderLesNiveauxSansPaire({ complets: vide, sens: nouveauSens }, rien).complets).toBe(vide);
	});

	it('un nouveau modèle appris remplace même un accepté (la règle de remplacement en décide ailleurs)', () => {
		const accepte = modelesDeNote({ complets: COMPLETS, sens: SENS }, INSTALLES, ECHELLE);
		const nouveauComplets = modele({ biais: -5, apprisLe: '2026-11-26', poids: { logit: 1, cosinusRelatif: 1 } });
		expect(garderLesNiveauxSansPaire({ complets: nouveauComplets, sens: nouveauSens }, accepte)).toEqual({ complets: nouveauComplets, sens: nouveauSens });
	});
});

describe('lireCoefficients', () => {
	it('relit ce que l’apprentissage écrit ; refuse une forme invalide', () => {
		const c = { complets: COMPLETS, sens: SENS };
		expect(lireCoefficients(JSON.parse(jsonDeCoefficients(c)))).toEqual(c);
		expect(lireCoefficients(JSON.parse(jsonDeCoefficients(COEFFICIENTS_NOTE)))).toEqual(COEFFICIENTS_NOTE);
		expect(lireCoefficients(null)).toBeNull();
		expect(lireCoefficients({ sens: SENS })).toBeNull();
		expect(lireCoefficients({ complets: COMPLETS, sens: { ...SENS, poids: { cosinusRelatif: -1 } } })).toBeNull();
		// une variable hors du niveau
		expect(lireCoefficients({ complets: COMPLETS, sens: { ...SENS, poids: { logit: 1 } } })).toBeNull();
		expect(lireCoefficients({ complets: COMPLETS, sens: { ...SENS, methodeCosinus: 'autre' } })).toBeNull();
		// poids au-delà de leur maximum (a priori ≤ 1, signal de session ≤ 1,5)
		expect(lireCoefficients({ complets: COMPLETS, sens: { ...SENS, poids: { cosinusRelatif: 1, apriori: 1.2 } } })).toBeNull();
		expect(lireCoefficients({ complets: COMPLETS, sens: { ...SENS, poids: { cosinusRelatif: 1, signalSession: 2 } } })).toBeNull();
		expect(lireCoefficients({ complets: COMPLETS, sens: { ...SENS, poids: { cosinusRelatif: 1, signalSession: 1.5 } } })).not.toBeNull();
		// accepte incohérent avec refus
		expect(lireCoefficients({ complets: COMPLETS, sens: { ...SENS, refus: ['trop peu d’injections'] } })).toBeNull();
		expect(lireCoefficients({ complets: COMPLETS, sens: { ...SENS, accepte: false } })).toBeNull();
		expect(lireCoefficients({ complets: COMPLETS, sens: { ...SENS, apprisLe: null } })).toBeNull();
		// origine : absente ou `depart` (jamais accepté)
		const depart = enModelesDeDepart(c);
		expect(lireCoefficients(JSON.parse(jsonDeCoefficients(depart)))).toEqual(depart);
		expect(lireCoefficients(JSON.parse(jsonDeCoefficients(c)))!.sens.origine).toBeUndefined();
		expect(lireCoefficients({ complets: COMPLETS, sens: { ...depart.sens, origine: 'ailleurs' } })).toBeNull();
		expect(lireCoefficients({ complets: COMPLETS, sens: { ...SENS, origine: 'depart' } })).toBeNull();
		// l'échelle relue
		expect(lireCoefficients(JSON.parse(jsonDeCoefficients({ complets: COMPLETS, sens: SENS })))!.sens.echelle).toEqual(ECHELLE);
	});
});

describe('deux verdicts : l’état calibré', () => {
	const calibre = (base: ModeleDeNote, plafond = 0.4): ModeleDeNote => ({ ...base, accepte: false, calibre: true, plafond, refusCalibration: [], refus: ['8 injections simulées dont 0 fausses (au moins 9 pour 0 fausses)'] });

	it('calibré : % justes sans « Mnemo injecte seul » ; accepté l’emporte ; un modèle d’avant (sans `calibre`) garde son verdict', () => {
		expect(etatDuModele(calibre(SENS), 'sens', INSTALLES, ECHELLE)).toBe('calibre');
		expect(etatDuModele({ ...calibre(SENS), accepte: true, refus: [] }, 'sens', INSTALLES, ECHELLE)).toBe('accepte');
		expect(etatDuModele(modele({ ...SENS, accepte: false, calibre: false, refusCalibration: ['x'], refus: ['x'] }), 'sens', INSTALLES, ECHELLE)).toBe('refuse');
		// d'autres GGUF : refusé, même calibré
		expect(etatDuModele(calibre(SENS), 'sens', { ...INSTALLES, sens: 'sens.gguf@cccccccccccc' }, ECHELLE)).toBe('refuse');
		// fichier d'avant les deux verdicts : accepté = accepté, refusé = refusé
		expect(etatDuModele(SENS, 'sens', INSTALLES, ECHELLE)).toBe('accepte');
		expect(etatDuModele(modele({ ...SENS, accepte: false, refus: ['24 injections simulées (au moins 25)'] }), 'sens', INSTALLES, ECHELLE)).toBe('refuse');
		expect(rangDeLEtat('calibre')).toBe(1);
		expect(donneDesPourcents('calibre')).toBe(true);
		expect(donneDesPourcents('refuse')).toBe(false);
	});

	it('une note calibrée donne ses % (avec son plafond), n’injecte jamais', () => {
		const m = modelesDeNote({ complets: modeleNonAppris(), sens: calibre(SENS) }, INSTALLES, ECHELLE);
		const n = noterLaCandidate(m, s({ cosinusRelatif: 2 }))!;
		expect(n).toMatchObject({ niveau: 'sens', calibree: true, injecte: false, plafond: 0.4 });
		expect(pCalibre(n)).toBe(n.p);
		expect(classementCalibre([n])).toBe(true);
		expect(injectables(['a'], () => n, 50, () => false)).toEqual([]);
		// sans plafond (toutes les tranches vérifiées) : pas de champ
		expect(noterLaCandidate(modelesDeNote({ complets: modeleNonAppris(), sens: calibre(SENS, 1) }, INSTALLES, ECHELLE), s())!.plafond).toBeUndefined();
		// un modèle accepté d'avant n'a pas de plafond, et injecte
		expect(noterLaCandidate(modelesDeNote({ complets: modeleNonAppris(), sens: SENS }, INSTALLES, ECHELLE), s())).toMatchObject({ calibree: true, injecte: true });
	});

	it('niveau qui note : le plus sûr ; un Complets calibré ne remplace pas un Sens seul accepté, il remplace un Sens seul refusé', () => {
		const completsCalibre = calibre(COMPLETS);
		expect(noterLaCandidate(modelesDeNote({ complets: completsCalibre, sens: SENS }, INSTALLES, ECHELLE), s({ logit: 2 }))).toMatchObject({ niveau: 'sens', injecte: true });
		const sensRefuse = modele({ ...SENS, accepte: false, refus: ['x'] });
		expect(noterLaCandidate(modelesDeNote({ complets: completsCalibre, sens: sensRefuse }, INSTALLES, ECHELLE), s({ logit: 2 }))).toMatchObject({ niveau: 'complets', calibree: true, injecte: false });
		// garde-fou des variantes de requête : un Complets calibré d'une autre variante est refusé
		expect(modelesDeNote({ complets: { ...completsCalibre, requete: 'jointe' }, sens: SENS }, INSTALLES, ECHELLE).complets.etat).toBe('refuse');
	});

	it('fichier : les deux verdicts relus ; un fichier d’avant se lit ; incohérences refusées', () => {
		const c = { complets: calibre(COMPLETS), sens: SENS };
		expect(lireCoefficients(JSON.parse(jsonDeCoefficients(c)))).toEqual(c);
		// d'avant : sans `calibre`, `plafond`, `refusCalibration`
		expect(lireCoefficients({ complets: COMPLETS, sens: modele({ ...SENS, accepte: false, refus: ['24 injections simulées (au moins 25)'] }) })).not.toBeNull();
		// accepté exige calibré ; calibré, aucun refus des % ; plafond de 0 à 1 ; départ jamais calibré
		expect(lireCoefficients({ complets: COMPLETS, sens: { ...SENS, calibre: false, refusCalibration: ['x'] } })).toBeNull();
		expect(lireCoefficients({ complets: COMPLETS, sens: { ...calibre(SENS), refusCalibration: ['x'] } })).toBeNull();
		expect(lireCoefficients({ complets: COMPLETS, sens: { ...calibre(SENS), plafond: 1.5 } })).toBeNull();
		expect(lireCoefficients({ complets: COMPLETS, sens: { ...enModelesDeDepart(c).sens, calibre: true } })).toBeNull();
		// un modèle de départ : jamais calibré
		expect(enModelesDeDepart(c).complets).toMatchObject({ calibre: false, plafond: 0, refusCalibration: [REFUS_DEPART] });
	});
});
