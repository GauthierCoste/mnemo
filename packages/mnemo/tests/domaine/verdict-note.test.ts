import { describe, expect, it } from 'vitest';
import { examinerCalibration, examinerInjection } from '../../src/domaine/acceptation-note.ts';
import type { MesuresDAcceptation } from '../../src/domaine/acceptation-note.ts';
import { modeleNonAppris, REFUS_ANCIEN, REFUS_DEPART } from '../../src/domaine/modele-de-note.ts';
import { critereEnClair, criteresEnClair, verdictEnClair } from '../../src/domaine/verdict-note.ts';

const MAUVAISES: MesuresDAcceptation = {
	seuil: 0.9,
	precisionExigee: 0.9,
	messages: 40,
	injections: 2,
	justes: 1,
	nonJugees: 0,
	horsPileFausses: 0,
	precision: 0.5,
	precisionPessimiste: 0.5,
	wilsonBassePessimiste: 0.2,
	sessions: 1,
	injectionsParMessage: 0.62,
	silences: 4,
	sessionsSilence: 2,
	silencesAvecInjection: 0,
	partSilencesAvecInjection: 0,
	rappel: null,
	utilesAtteintes: null,
	rappel10: null,
	bootstrapP025: 0.3,
	pente: 2,
	ordonnee: 0,
	ece: null,
	pairesJugees: 400,
	utiles: 20,
	sessionsJugees: 3,
	observeSurAnnonce: 0.58,
	gainLogLoss: 0.02,
	plafond: 0,
};

describe('verdict de la note en mots simples (D9)', () => {
	it('une phrase par état, sans « servir » ; le calibré dit son plafond', () => {
		expect(verdictEnClair('accepte')).toBe('Accepté : les % sont justes et Mnemo injecte seul au-dessus de 90 %');
		expect(verdictEnClair('calibre', 0.8, 0.4)).toBe("Calibré : les % sont justes jusqu'à 40 %, au-delà « plus de 40 % »");
		expect(verdictEnClair('calibre', 0.8, 1)).toBe('Calibré : les % sont justes');
		expect(verdictEnClair('refuse')).toBe('Refusé : la note ordonne le classement, sans %');
		for (const etat of ['accepte', 'calibre', 'coupe', 'refuse', 'depart', 'non_appris'] as const) expect(verdictEnClair(etat)).not.toMatch(/servi/u);
	});

	it("chaque critère manqué des deux verdicts est traduit (aucun n'est rendu tel quel)", () => {
		const refus = [...examinerCalibration(MAUVAISES, -0.02).refus, ...examinerInjection(MAUVAISES).refus];
		expect(refus).toHaveLength(12);
		for (const r of refus) expect(critereEnClair(r)).not.toBe(r);
		expect(refus.map((r) => critereEnClair(r))).toEqual([
			'trop peu de fiches jugées : 400 jugements, il en faut 1000',
			'trop peu de fiches jugées utiles : 20, il en faut 100',
			'trop peu de sessions jugées : 3, il en faut 10',
			"trop peu de messages « Rien d'utile ici » : 4 venus de 2 sessions, il en faut 20 venus de 5",
			'les % ne suivent pas assez ce qui est utile (pente 2,00, attendue entre 0,8 et 1,25)',
			'les % annoncent trop ou trop peu : 0,58 fiche utile pour une annoncée, il en faut entre 0,8 et 1,25',
			'selon les sessions mises de côté, la note ne prédit pas mieux que la moyenne (gain -2 %)',
			"les % ne sont vérifiés que jusqu'à 0 %, il en faut au moins 10 %",
			'trop peu de fiches que Mnemo injecterait (note au-dessus de 90 %) : 2 dont une fausse, il en faut 25',
			'trop peu de sessions où Mnemo injecterait : 1, il en faut 10',
			'les fiches que Mnemo injecterait ne sont utiles que 50 % du temps (non jugées comptées inutiles), il en faut 90 %',
			"trop d'injections par message : 0,62, 0,5 au plus",
		]);
		const servis = examinerInjection({ ...MAUVAISES, silences: 30, sessionsSilence: 8, partSilencesAvecInjection: 0.1 }).refus.find((r) => r.includes('silence'))!;
		expect(critereEnClair(servis)).toBe("Mnemo injecterait une fiche dans 10 % des messages où rien n'est utile, 5 % au plus");
		// accords au singulier
		expect(critereEnClair('pas assez de messages silence : 1 de 1 sessions réelles (au moins 5 de 3)')).toBe("trop peu de messages « Rien d'utile ici » : 1 venu de 1 session, il en faut 5 venus de 3");
		expect(critereEnClair('3 injections simulées dont 0 fausses (au moins 9 pour 0 fausses)', 0.8)).toBe('trop peu de fiches que Mnemo injecterait (note au-dessus de 80 %) : 3 dont aucune fausse, il en faut 9');
		// la forme d'avant les deux verdicts (rapport ancien)
		expect(critereEnClair('2 injections simulées (au moins 25)')).toBe('trop peu de fiches que Mnemo injecterait (note au-dessus de 90 %) : 2, il en faut 25');
	});

	it('les refus de l’apprentissage et des modèles de départ ou d’avant ; inconnu : tel quel', () => {
		expect(critereEnClair('un découpage des sessions donne une précision de 81,2 % (au moins 85 % à chaque découpage)')).toBe('précision instable selon les sessions mises de côté : 81,2 % au pire, il en faut 85 %');
		expect(critereEnClair('aucune paire jugée pour ce niveau')).toBe('aucune fiche jugée utile ou pas utile pour ce niveau');
		expect(critereEnClair(REFUS_DEPART)).toMatch(/note de départ/u);
		expect(critereEnClair(REFUS_ANCIEN)).toMatch(/avant les deux verdicts/u);
		expect(critereEnClair('autre chose')).toBe('autre chose');
	});

	it('critères du verdict suivant : refusé, ceux des % ; calibré, ceux de l’injection (sans la précision tant que le volume manque) ; accepté, aucun', () => {
		const refusCalibration = examinerCalibration(MAUVAISES).refus;
		const refusInjection = examinerInjection(MAUVAISES).refus;
		const refuse = { ...modeleNonAppris(), apprisLe: '2026-11-29', poids: { cosinusRelatif: 1 }, accepte: false, calibre: false, refusCalibration, refus: [...refusCalibration, ...refusInjection] };
		expect(criteresEnClair(refuse, 'refuse')).toHaveLength(refusCalibration.length);
		expect(criteresEnClair(refuse, 'refuse')[0]).toMatch(/^trop peu de fiches jugées/u);
		const calibre = { ...refuse, calibre: true, refusCalibration: [], refus: refusInjection };
		const criteres = criteresEnClair(calibre, 'calibre');
		expect(criteres).toEqual([
			'trop peu de fiches que Mnemo injecterait (note au-dessus de 90 %) : 2 dont une fausse, il en faut 25',
			'trop peu de sessions où Mnemo injecterait : 1, il en faut 10',
			"trop d'injections par message : 0,62, 0,5 au plus",
		]);
		// assez de fiches : la précision est montrée
		const assez = examinerInjection({ ...MAUVAISES, injections: 40, justes: 39 }).refus;
		expect(criteresEnClair({ ...calibre, refus: assez }, 'calibre').some((c) => /utiles que 50 %/u.test(c))).toBe(true);
		expect(criteresEnClair({ ...calibre, accepte: true, refus: [] }, 'accepte')).toEqual([]);
	});

	it("critères d'un modèle d'avant les deux verdicts, ou passé mais refusé par l'état (autres modèles locaux)", () => {
		const m = { ...modeleNonAppris(), accepte: true, refus: [] };
		expect(criteresEnClair(m, 'accepte')).toEqual([]);
		expect(criteresEnClair(m, 'refuse')[0]).toMatch(/autres modèles locaux/u);
		expect(criteresEnClair({ ...modeleNonAppris(), refus: ['2 injections simulées (au moins 25)'] }, 'refuse')).toEqual(['apprise avant les deux verdicts (% justes, injection seule) : à entraîner de nouveau']);
		expect(criteresEnClair(modeleNonAppris(), 'non_appris')).toEqual(['pas encore entraînée']);
	});
});
