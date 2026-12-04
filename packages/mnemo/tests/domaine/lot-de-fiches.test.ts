import { describe, expect, it } from 'vitest';
import { dependancesDeLigne, ficheDeLigne } from '../../src/domaine/lot-de-fiches.ts';
import type { LigneDeFiche } from '../../src/domaine/lot-de-fiches.ts';

const aucune = (): string[] => [];

describe('ficheDeLigne', () => {
	it('suit une fiche déplacée par son identifiant ; un identifiant que plus aucune fiche ne porte rend null', () => {
		const ligne: LigneDeFiche = { fiche: 'consignes/a.md', id: '01A' };
		expect(ficheDeLigne(ligne, new Map([['01A', 'consignes/b.md']]))).toBe('consignes/b.md');
		expect(ficheDeLigne(ligne, new Map([['01B', 'consignes/a.md']]))).toBeNull();
	});
});

describe('dependancesDeLigne', () => {
	it('une fiche sans redirection citée seulement par une autre ligne du lot dépend de cette ligne', () => {
		const lignes: LigneDeFiche[] = [{ fiche: 'notes/a.md', id: '01A' }, { fiche: 'notes/b.md', id: '01B' }];
		const citeePar = (chemin: string) => (chemin === 'notes/a.md' ? ['notes/b.md'] : []);
		expect(dependancesDeLigne(lignes, 0, citeePar, aucune)).toEqual([1]);
		expect(dependancesDeLigne(lignes, 1, citeePar, aucune)).toEqual([]);
	});

	it('avec une redirection, les citantes ne la retiennent pas', () => {
		const lignes: LigneDeFiche[] = [{ fiche: 'notes/a.md', id: '01A', redirection: 'notes/c.md' }, { fiche: 'notes/b.md', id: '01B' }];
		expect(dependancesDeLigne(lignes, 0, (chemin) => (chemin === 'notes/a.md' ? ['notes/b.md'] : []), aucune)).toEqual([]);
	});

	it('une fiche de dossier dépend des lignes de ses filles', () => {
		const lignes: LigneDeFiche[] = [{ fiche: 'x/x.md', id: '01X', redirection: 'notes/c.md' }, { fiche: 'x/y.md', id: '01Y' }];
		expect(dependancesDeLigne(lignes, 0, aucune, (chemin) => (chemin === 'x/x.md' ? ['x/y.md'] : []))).toEqual([1]);
	});
});
