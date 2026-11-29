import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { aprioriFicheDuDossier, fichierDuBanc } from '../../src/infra/apriori-fiche-fichier.ts';
import { fichierBancContexte } from '../../src/infra/banc-contexte-fichier.ts';
import { dependancesReelles } from '../../src/infra/systeme.ts';
import { dossierTemporaire } from '../aides/dossier-temporaire.ts';

const cas = (session: string, jugement: 'pertinente' | 'non_pertinente') => ({
	nom: `${session}#1`,
	position: '',
	message: 'message',
	session,
	rang: 1,
	horodatageMs: 10,
	candidates: [{ chemin: 'notes/Atelier.md', titre: 'Atelier', ligne: '', listes: [], signaux: {} }],
	jugements: { 'notes/Atelier.md': jugement },
});
const ecrire = (racine: string, contenu: unknown) => {
	mkdirSync(join(racine, '.mnemo'), { recursive: true });
	writeFileSync(fichierBancContexte(racine), typeof contenu === 'string' ? contenu : JSON.stringify(contenu));
};

describe('.mnemo/banc-contexte.json pour l’a priori de la fiche', () => {
	it('absent : aucun jugement (connu) ; présent : ses jugements validés ; relu seulement s’il change', async () => {
		const racine = await dossierTemporaire();
		const lire = aprioriFicheDuDossier(racine);
		expect(lire()?.tous).toEqual([]);
		ecrire(racine, [cas('S1', 'pertinente')]);
		const premiere = lire();
		expect(premiere?.tous).toEqual([{ fiche: 'notes/Atelier.md', session: 'S1', instantMs: 10, utile: true }]);
		// inchangé : la même table, sans relecture
		expect(lire()).toBe(premiere);
		ecrire(racine, [cas('S1', 'pertinente'), cas('S2', 'non_pertinente')]);
		expect(lire()?.tous).toHaveLength(2);
	});

	it('le fichier du banc ; un cas mal formé est laissé, les autres comptent', async () => {
		const racine = await dossierTemporaire();
		expect(fichierDuBanc(racine)).toBe(fichierBancContexte(racine));
		ecrire(racine, [{ candidates: 'non' }, 3, { ...cas('S1', 'pertinente'), saute: true }, cas('S2', 'non_pertinente')]);
		expect(aprioriFicheDuDossier(racine)()?.tous).toEqual([{ fiche: 'notes/Atelier.md', session: 'S2', instantMs: 10, utile: false }]);
	});

	it('illisible ou invalide : null (a priori inconnu)', async () => {
		const racine = await dossierTemporaire();
		ecrire(racine, '{ pas du json');
		expect(aprioriFicheDuDossier(racine)()).toBeNull();
		ecrire(racine, { pas: 'une liste' });
		expect(aprioriFicheDuDossier(racine)()).toBeNull();
	});

	it('câblé dans les dépendances réelles', async () => {
		const racine = await dossierTemporaire();
		ecrire(racine, [cas('S1', 'pertinente')]);
		const dep = dependancesReelles(racine);
		try {
			expect(dep.aprioriFiche?.()?.tous).toHaveLength(1);
		} finally {
			dep.index.fermer();
		}
	});
});
