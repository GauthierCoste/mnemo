import { describe, expect, it } from 'vitest';
import { avancementDes, partDuVolume, volumesDe } from '../../src/domaine/avancement-note.ts';

describe('avancement vers les vrais résultats (verdict « les % sont justes »)', () => {
	it('quatre volumes que l’on fait avancer en jugeant ; le plus en retard : 40 fiches utiles sur 100 → 40 %', () => {
		const volumes = volumesDe({ pairesJugees: 1200, utiles: 40, sessionsJugees: 12, silences: 16, sessionsSilence: 11 });
		expect(volumes.map((v) => [v.nom, v.fait, v.cible])).toEqual([
			['paires', 1200, 1000],
			['utiles', 40, 100],
			['sessions', 12, 10],
			['silences', 16, 20],
		]);
		expect(avancementDes(volumes)).toBeCloseTo(0.4);
	});

	it('silences : le moins avancé des messages et de leurs sessions ; borné à 1 ; modèle mesuré avant les deux verdicts : 0 et les messages seuls', () => {
		expect(partDuVolume({ nom: 'silences', fait: 40, cible: 20, sessions: { fait: 2, cible: 5 } })).toBeCloseTo(0.4);
		expect(partDuVolume({ nom: 'paires', fait: 6000, cible: 1000 })).toBe(1);
		const ancien = volumesDe({ silences: 4 });
		expect(ancien[3]).toEqual({ nom: 'silences', fait: 4, cible: 20 });
		expect(ancien[0]).toEqual({ nom: 'paires', fait: 0, cible: 1000 });
	});
});
