import { describe, expect, it } from 'vitest';
import { phraseEffet, remarqueSeuilInjection } from '../../src/reglages/phrases-effet.ts';

describe('remarque sous le seuil d’injection', () => {
	it('note refusée ou de départ : sans effet, quel que soit le seuil', () => {
		expect(remarqueSeuilInjection(80, [{ etat: 'refuse', seuil: 0.9 }, { etat: 'depart', seuil: null }])).toMatch(/^Sans effet pour l’instant/u);
		// calibrée : des % justes, mais pas d'injection seule (deux verdicts)
		expect(remarqueSeuilInjection(80, [{ etat: 'calibre', seuil: 0.8 }, { etat: 'calibre', seuil: 0.8 }])).toMatch(/^Sans effet pour l’instant : Mnemo n’injecte pas encore seul/u);
	});

	it('note acceptée mesurée à un autre seuil : la réapprendre ; au même seuil : rien', () => {
		expect(remarqueSeuilInjection(80, [{ etat: 'accepte', seuil: 0.9 }])).toBe('Note mesurée à 90 % : la réapprendre pour la mesurer à 80 %.');
		expect(remarqueSeuilInjection(90, [{ etat: 'accepte', seuil: 0.9 }])).toBeNull();
	});

	it('jamais d’injection (100 %) ou état inconnu : rien', () => {
		expect(remarqueSeuilInjection(100, [{ etat: 'refuse', seuil: 0.9 }])).toBeNull();
		expect(remarqueSeuilInjection(80, undefined)).toBeNull();
	});
});

describe('phrases d’effet de la note de confiance', () => {
	const rien = () => undefined;
	it('précision exigée : exigeante dès 75 %, sinon le risque dit', () => {
		expect(phraseEffet('entrainement.precisionInjection', 80, rien)).toBe('Au moins 80 fiches injectées seules sur 100 doivent être utiles.');
		expect(phraseEffet('entrainement.precisionInjection', 60, rien)).toBe('60 sur 100 : Mnemo injectera plus tôt, et se trompera plus souvent.');
	});

	it('seuil d’« Accepter les sûres » : 0 % valide toutes les propositions complètes', () => {
		expect(phraseEffet('entrainement.seuilSures', 0, rien)).toBe('Toutes les propositions complètes de Claude sont validées sans relecture.');
		expect(phraseEffet('entrainement.seuilSures', 90, rien)).toBe('Validé sans relecture quand Claude est sûr à 90 % ou plus pour chaque fiche.');
	});
});
