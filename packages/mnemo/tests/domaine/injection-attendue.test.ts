import { describe, expect, it } from 'vitest';
import { etatDeLInjection, MESSAGES_RAISONNABLES } from '../../src/domaine/injection-attendue.ts';
import { modeleNonAppris } from '../../src/domaine/modele-de-note.ts';
import type { MesuresDuModele, ModeleDeNote } from '../../src/domaine/modele-de-note.ts';
import type { EtatDuModele } from '../../src/domaine/note-de-confiance.ts';

const mesures = (surcharge: Partial<MesuresDuModele> = {}): MesuresDuModele => ({
	seuil: 0.8,
	precisionExigee: 0.8,
	injections: 2,
	justes: 2,
	nonJugees: 0,
	horsPileFausses: 0,
	precision: 1,
	precisionPessimiste: 1,
	wilsonBassePessimiste: 0.34,
	bootstrapP025: 1,
	sessions: 2,
	injectionsParMessage: 2 / 140,
	silences: 53,
	sessionsSilence: 22,
	partSilencesAvecInjection: 0,
	pente: 0.96,
	ordonnee: -0.1,
	ece: null,
	rappel: null,
	utilesAtteintes: null,
	rappel10: null,
	pirePrecision: 1,
	...surcharge,
});
const niveau = (etat: EtatDuModele, m: MesuresDuModele | null = mesures(), n: 'complets' | 'sens' = 'complets') => ({
	niveau: n,
	etat,
	modele: { ...modeleNonAppris(), accepte: etat === 'accepte', calibre: etat !== 'refuse', refusCalibration: [], mesures: m, refus: ['2 injections simulées dont 0 fausses (au moins 9 pour 0 fausses)', '2 sessions réelles servies (au moins 10)'] } satisfies ModeleDeNote,
});

describe('état vrai de l’injection automatique', () => {
	it('aucune note aux % justes : elle attend ce verdict', () => {
		expect(etatDeLInjection([niveau('refuse'), { ...niveau('depart'), niveau: 'sens' }])).toEqual({ genre: 'attend_pourcents' });
	});

	it('accepté : active au seuil mesuré ; coupé : coupée', () => {
		expect(etatDeLInjection([niveau('calibre'), niveau('accepte', mesures(), 'sens')])).toEqual({ genre: 'active', niveau: 'sens', seuil: 0.8 });
		expect(etatDeLInjection([niveau('coupe'), niveau('calibre', mesures(), 'sens')])).toEqual({ genre: 'coupee', niveau: 'complets' });
	});

	it('calibré, la note dépasse le seuil 1,4 fois pour 100 messages : attend une note plus fine, pas plus de jugements', () => {
		const e = etatDeLInjection([niveau('calibre'), niveau('refuse', mesures(), 'sens')]);
		expect(e).toMatchObject({ genre: 'attend_preuve', niveau: 'complets', seuil: 0.8, injections: 2, erreurs: 0, requises: 9, noteTropRare: true });
		if (e.genre !== 'attend_preuve') throw new Error('attend_preuve attendu');
		expect(e.paliers).toEqual([
			{ erreurs: 0, injections: 9 },
			{ erreurs: 1, injections: 15 },
			{ erreurs: 2, injections: 21 },
			{ erreurs: 3, injections: 25 },
		]);
		expect(e.parCentMessages).toBeCloseTo(1.43, 2);
		expect(e.messagesEnPlus).toBe(490);
		expect(e.messagesEnPlus!).toBeGreaterThan(MESSAGES_RAISONNABLES);
		expect(e.sessions).toEqual({ fait: 2, cible: 10 });
	});

	it('calibré, au rythme de 10 injections pour 100 messages : plus de jugements suffisent ; aucune fiche au-dessus : note trop rare', () => {
		expect(etatDeLInjection([niveau('calibre', mesures({ injections: 6, justes: 5, injectionsParMessage: 0.1 }))])).toMatchObject({ genre: 'attend_preuve', erreurs: 1, requises: 15, messagesEnPlus: 90, noteTropRare: false });
		expect(etatDeLInjection([niveau('calibre', mesures({ injections: 0, justes: 0, injectionsParMessage: 0 }))])).toMatchObject({ genre: 'attend_preuve', messagesEnPlus: null, noteTropRare: true });
	});

	it('calibré, assez d’injections mais un autre critère manque : refusée, critères en clair', () => {
		const e = etatDeLInjection([niveau('calibre', mesures({ injections: 12, justes: 12 }))]);
		expect(e).toMatchObject({ genre: 'refusee', niveau: 'complets', seuil: 0.8 });
		if (e.genre !== 'refusee') throw new Error('refusee attendu');
		expect(e.criteres).toContain('trop peu de sessions où Mnemo injecterait : 2, il en faut 10');
	});
});
