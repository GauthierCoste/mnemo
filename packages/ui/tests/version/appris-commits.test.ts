import { describe, expect, it } from 'vitest';
import { estAnnulation } from '../../src/archiviste/commits.ts';

describe('estAnnulation', () => {
	it('reconnaît l’annulation d’une écriture, pas une écriture qui en parle', () => {
		expect(estAnnulation('mnemo: annule ededda1 supprime 1 information projets/p.md')).toBe(true);
		expect(estAnnulation('mnemo: information projets/annule.md')).toBe(false);
	});
});
