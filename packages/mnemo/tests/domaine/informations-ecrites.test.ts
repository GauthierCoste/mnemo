import { describe, expect, it } from 'vitest';
import { informationsEcrites } from '../../src/domaine/informations-ecrites.ts';

const ligne = (texte: string, ancre: string) => `- ${texte} | observe | src: session essai | appris 2026-12-25 | confiance 51 % ^${ancre}`;

describe('informationsEcrites', () => {
	it('un remplacement ne montre que la nouvelle information, pas celle qu\'il invalide', () => {
		expect(informationsEcrites([{ ajoutees: [ligne('~~120 produits~~', 'f-0001'), ligne('140 produits', 'f-0002')], retirees: [ligne('120 produits', 'f-0001')] }])).toEqual({ informations: [{ geste: 'ajoutee', texte: '140 produits' }], autres: 0 });
	});

	it('une ancre présente des deux côtés est une modification', () => {
		expect(informationsEcrites([{ ajoutees: [ligne('140 produits', 'f-0001')], retirees: [ligne('120 produits', 'f-0001')] }]).informations).toEqual([{ geste: 'modifiee', texte: '140 produits' }]);
	});

	it('un déplacement vers une autre fiche ne se lit pas comme une suppression', () => {
		expect(informationsEcrites([{ ajoutees: [], retirees: [ligne('120 produits', 'f-0001')] }, { ajoutees: [ligne('120 produits', 'f-0009')], retirees: [] }]).informations).toEqual([{ geste: 'ajoutee', texte: '120 produits' }]);
	});

	it('au-delà de trois, compte les autres ; les lignes qui ne sont pas des informations sont ignorées', () => {
		const ajoutees = ['# Titre', '- une puce sans ancre', ...[1, 2, 3, 4, 5].map((n) => ligne(`info ${n}`, `f-000${n}`))];
		const r = informationsEcrites([{ ajoutees, retirees: [] }]);
		expect(r.informations.map((x) => x.texte)).toEqual(['info 1', 'info 2', 'info 3']);
		expect(r.autres).toBe(2);
	});
});
