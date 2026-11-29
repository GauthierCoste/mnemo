import { describe, expect, it } from 'vitest';
import type { RapportDApprentissage } from '../../src/application/apprendre-note.ts';
import { avancementDeLaNote, meilleurAvancement, volumesDuBanc } from '../../src/application/entrainement.ts';
import type { CasContexte } from '../../src/application/banc-contexte.ts';
import { volumesDe } from '../../src/domaine/avancement-note.ts';
import type { DernierRapport, LigneHistorique, NoteDuNiveau, ResultatApprentissage } from '../../src/application/entrainement.ts';
import { modeleNonAppris } from '../../src/domaine/modele-de-note.ts';
import type { MesuresDuModele, NiveauDeNote } from '../../src/domaine/modele-de-note.ts';

const mesures = (m: Partial<MesuresDuModele>): MesuresDuModele => ({ seuil: 0.8, injections: 0, sessions: 0, silences: 0, sessionsSilence: 0, ...m }) as MesuresDuModele;
const rapport = (date: string, parNiveau: Partial<Record<NiveauDeNote, Partial<MesuresDuModele>>>): DernierRapport => ({
	remplace: true,
	rapport: { date, niveaux: (['complets', 'sens'] as const).map((niveau) => ({ niveau, modele: { ...modeleNonAppris(), mesures: parNiveau[niveau] === undefined ? null : mesures(parNiveau[niveau]!) } })) } as unknown as RapportDApprentissage,
});
const note = (etat: NoteDuNiveau['etat']): NoteDuNiveau[] =>
	(['complets', 'sens'] as const).map((niveau) => ({ niveau, etat, origine: 'appris', date: null, seuil: null, plafond: null, verdict: '', criteres: [], refus: [] }));
const ligne = (date: string, avancement?: number): LigneHistorique => ({ date, origine: 'manuel', verdicts: { complets: 'refuse', sens: 'refuse' }, remplace: true, ...(avancement === undefined ? {} : { avancement }) });

describe('avancement de la note (page Entraîner) : vers des % justes', () => {
	const complets = { pairesJugees: 1500, utiles: 30, sessionsJugees: 12, silences: 16, sessionsSilence: 11 };
	const vide = volumesDe({ silences: 0 });

	it('le niveau le plus avancé, ses volumes, son seuil ; l’écart avec l’essai d’avant qui a mesuré un avancement', () => {
		const dernier = rapport('2026-11-27', { complets, sens: { silences: 16, sessionsSilence: 11 } });
		expect(meilleurAvancement(dernier.rapport)).toMatchObject({ niveau: 'complets', parNiveau: [{ niveau: 'complets' }, { niveau: 'sens', part: 0 }] });
		const historique = [ligne('2026-11-27', 0.08), { ...ligne('2026-11-26T20:00'), erreur: 'échec' }, ligne('2026-11-26', 0.25)];
		const a = avancementDeLaNote(note('refuse'), dernier, null, historique, vide)!;
		expect(a.part).toBeCloseTo(0.3);
		expect(a.niveau).toBe('complets');
		expect(a.seuil).toBe(0.8);
		expect(a.volumes.map((v) => [v.nom, v.fait])).toEqual([
			['paires', 1500],
			['utiles', 30],
			['sessions', 12],
			['silences', 16],
		]);
		expect(a.ecart).toEqual({ points: 5, depuis: '2026-11-26' });
		expect(a.qualite).toBeNull();
	});

	it('volume atteint : le premier critère manqué du niveau ; note calibrée ou acceptée : aucun avancement ; sans apprentissage : les volumes des jugements', () => {
		const dernier = rapport('2026-11-27', { complets: { pairesJugees: 3000, utiles: 140, sessionsJugees: 30, silences: 25, sessionsSilence: 6 } });
		const resultat = { niveaux: [{ niveau: 'complets', criteres: ['les % annoncent trop ou trop peu : 0,58 fiche utile pour une annoncée'] }] } as unknown as ResultatApprentissage;
		expect(avancementDeLaNote(note('refuse'), dernier, resultat, [], vide)).toMatchObject({ part: 1, qualite: 'les % annoncent trop ou trop peu : 0,58 fiche utile pour une annoncée', ecart: null });
		expect(avancementDeLaNote(note('accepte'), dernier, resultat, [], vide)).toBeNull();
		expect(avancementDeLaNote(note('calibre'), dernier, resultat, [], vide)).toBeNull();
		const duBanc = volumesDe({ pairesJugees: 40, utiles: 3, sessionsJugees: 2, silences: 3, sessionsSilence: 1 });
		expect(avancementDeLaNote(note('depart'), null, null, [], duBanc)).toEqual({ part: null, niveau: null, parNiveau: [], volumes: duBanc, qualite: null, ecart: null, seuil: null });
	});

	it('volumes des jugements : paires jugées utiles ou pas, utiles, sessions réelles, silences ; sautés et indécises laissés', () => {
		const cas = (session: string | undefined, jugements: Record<string, 'pertinente' | 'non_pertinente' | 'indecise'>, o: Partial<CasContexte> = {}): CasContexte =>
			({ message: 'm', position: 'p', session, rang: 1, silence: false, candidates: Object.keys(jugements).map((chemin) => ({ chemin })), jugements, ...o }) as unknown as CasContexte;
		const v = volumesDuBanc([
			cas('s1', { 'a.md': 'pertinente', 'b.md': 'non_pertinente', 'c.md': 'indecise' }),
			cas('s2', { 'a.md': 'non_pertinente' }, { silence: true }),
			cas(undefined, { 'a.md': 'pertinente' }),
			cas('s3', { 'a.md': 'pertinente' }, { saute: true }),
		]);
		expect(v.map((x) => [x.nom, x.fait])).toEqual([
			['paires', 4],
			['utiles', 2],
			['sessions', 2],
			['silences', 1],
		]);
		expect(v[3]!.sessions).toEqual({ fait: 1, cible: 5 });
	});
});
