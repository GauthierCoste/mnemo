import { describe, expect, it } from 'vitest';
import { APRIORI_FICHE_MAX, aprioriDeLaFiche, aprioriDesFiches, PSEUDO_JUGEMENTS, tableDesJugements, tauxDeBase } from '../../src/domaine/apriori-fiche.ts';
import type { JugementDeFiche } from '../../src/domaine/apriori-fiche.ts';

const logit = (p: number) => Math.log(p / (1 - p));
const j = (fiche: string, session: string, instantMs: number, utile: boolean): JugementDeFiche => ({ fiche, session, instantMs, utile });

describe('aprioriDeLaFiche', () => {
	it('lisse le taux de la fiche vers le taux de base, en écart de logit', () => {
		const base = 0.1;
		const attendu = logit((1 + PSEUDO_JUGEMENTS * base) / (2 + PSEUDO_JUGEMENTS)) - logit(base);
		expect(aprioriDeLaFiche(1, 2, base)).toBeCloseTo(Math.min(APRIORI_FICHE_MAX, attendu), 10);
		// au taux de base : 0 ; jamais utile : négatif
		expect(aprioriDeLaFiche(1, 10, 0.1)).toBeCloseTo(0, 10);
		expect(aprioriDeLaFiche(0, 3, 0.1)).toBeLessThan(0);
	});

	it('borné à ±APRIORI_FICHE_MAX, quel que soit le nombre de jugements', () => {
		expect(aprioriDeLaFiche(50, 50, 0.05)).toBe(APRIORI_FICHE_MAX);
		expect(aprioriDeLaFiche(0, 500, 0.5)).toBe(-APRIORI_FICHE_MAX);
	});

	it('un seul jugement utile pèse moins que cinq sur cinq : le lissage protège des petits nombres', () => {
		const un = aprioriDeLaFiche(1, 1, 0.3);
		expect(un).toBeGreaterThan(0);
		expect(un).toBeLessThan(aprioriDeLaFiche(5, 5, 0.3));
		expect(un).toBeCloseTo(logit((1 + PSEUDO_JUGEMENTS * 0.3) / (1 + PSEUDO_JUGEMENTS)) - logit(0.3), 10);
	});

	it('0 sans jugement ou sans taux de base utilisable', () => {
		expect(aprioriDeLaFiche(0, 0, 0.1)).toBe(0);
		expect(aprioriDeLaFiche(1, 1, 0)).toBe(0);
		expect(aprioriDeLaFiche(1, 1, 1)).toBe(0);
	});
});

describe('aprioriDesFiches', () => {
	const jugements = [
		j('a.md', 'S1', 100, true),
		j('a.md', 'S1', 110, true),
		j('a.md', 'S2', 200, true),
		j('b.md', 'S2', 200, false),
		j('b.md', 'S3', 300, false),
		j('c.md', 'S3', 300, false),
		j('c.md', 'S4', 400, true),
	];
	const table = tableDesJugements(jugements);

	it('jamais les jugements de la session du message', () => {
		const sansS1 = aprioriDesFiches(table, { session: 'S1', instantMs: null }, ['a.md']);
		const base = tauxDeBase(table, { session: 'S1', instantMs: null })!;
		expect(base).toBeCloseTo(2 / 5, 10);
		expect(sansS1.get('a.md')).toBeCloseTo(aprioriDeLaFiche(1, 1, base), 10);
		// une fiche jugée seulement dans la session du message : rien ne compte
		expect(aprioriDesFiches(tableDesJugements([j('d.md', 'S1', 50, true), ...jugements]), { session: 'S1', instantMs: null }, ['d.md']).get('d.md')).toBe(0);
	});

	it('jamais un message futur : seuls les jugements d’avant l’instant du message', () => {
		const m = { session: 'S9', instantMs: 250 };
		// avant 250 : a (3 utiles), b (1 pas utile)
		expect(tauxDeBase(table, m)).toBeCloseTo(3 / 4, 10);
		const a = aprioriDesFiches(table, m, ['a.md', 'c.md']);
		expect(a.get('a.md')).toBeCloseTo(aprioriDeLaFiche(3, 3, 3 / 4), 10);
		expect(a.get('c.md')).toBe(0);
		// à l'instant exact d'un jugement, il ne compte pas encore
		expect(tauxDeBase(table, { session: 'S9', instantMs: 100 })).toBeNull();
	});

	it('sessions exclues de la table (pli de test) : comme si elles n’existaient pas', () => {
		const sans = tableDesJugements(jugements, new Set(['S2', 'S4']));
		expect(sans.tous.every((x) => x.session !== 'S2' && x.session !== 'S4')).toBe(true);
		expect(aprioriDesFiches(sans, { session: 'S9', instantMs: null }, ['c.md']).get('c.md')).toBeCloseTo(aprioriDeLaFiche(0, 1, 2 / 4), 10);
	});

	it('une fiche inconnue vaut 0 ; sans aucun jugement qui compte, tout vaut 0', () => {
		expect(aprioriDesFiches(table, { session: 'S9', instantMs: null }, ['inconnue.md']).get('inconnue.md')).toBe(0);
		expect(aprioriDesFiches(tableDesJugements([]), { session: null, instantMs: null }, ['a.md']).get('a.md')).toBe(0);
	});
});
