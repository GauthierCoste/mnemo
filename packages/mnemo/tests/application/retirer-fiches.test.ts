import { describe, expect, it } from 'vitest';
import { lireLaMemoire } from '../../src/application/entretien/memoire-lue.ts';
import { retirerFiches } from '../../src/application/entretien/retirer-fiches.ts';
import type { Suppression } from '../../src/application/entretien/retirer-fiches.ts';
import { fiche } from '../aides/memoire-lots.ts';
import { fauxPorts } from '../aides/faux-ports.ts';

function memoire() {
	const dep = fauxPorts();
	dep.fichiers.set('notes/a.md', fiche('sujet', 'Alpha', '\nVoir [[notes/b]].\n'));
	dep.fichiers.set('notes/b.md', fiche('sujet', 'Beta', '\nVoir [[notes/a]].\n'));
	dep.fichiers.set('notes/c.md', fiche('sujet', 'Gamma', '\nCite [[notes/a]].\n'));
	dep.fichiers.set('notes/d.md', fiche('sujet', 'Delta', '\nLa note à jour.\n'));
	dep.fichiers.set('consignes/vouvoyer.md', fiche('consigne', 'Vouvoyer', '\nToujours vouvoyer.\n'));
	dep.fichiers.set('profils/travail/travail.md', fiche('profil', 'Travail'));
	dep.fichiers.set('skills/outil.md', fiche('sujet', 'Outil'));
	dep.fichiers.set('clients/zorbal/zorbal.md', fiche('dossier', 'Zorbal'));
	dep.fichiers.set('clients/zorbal/contrat.md', fiche('sujet', 'Contrat'));
	dep.fichiers.set('clients/zorbal/devis.md', fiche('sujet', 'Devis'));
	return dep;
}

async function retirer(suppressions: Suppression[], consignesPermises = false) {
	const dep = memoire();
	const avant = new Map(dep.fichiers);
	const r = retirerFiches(dep, await lireLaMemoire(dep), suppressions, { consignesPermises });
	// pure vis-à-vis du disque : ni écriture ni commit
	expect(dep.fichiers).toEqual(avant);
	expect(dep.commits).toHaveLength(0);
	return r;
}

describe('retirerFiches', () => {
	it('deux fiches qui se citent, retirées ensemble sans redirection : aucune n\'est réécrite', async () => {
		const r = await retirer([
			{ chemin: 'notes/a.md', redirection: null },
			{ chemin: 'notes/b.md', redirection: null },
		]);
		// notes/c.md cite notes/a.md : refus tant qu'elle n'est pas dans la suite
		expect(r).toMatchObject({ citeePar: ['notes/c.md'] });
		const ensemble = await retirer([
			{ chemin: 'notes/a.md', redirection: null },
			{ chemin: 'notes/b.md', redirection: null },
			{ chemin: 'notes/c.md', redirection: null },
		]);
		expect(ensemble).toMatchObject({ supprimees: ['notes/a.md', 'notes/b.md', 'notes/c.md'], aEcrire: [] });
	});

	it('deux fiches qui se citent seulement entre elles : supprimées, aEcrire sans elles', async () => {
		const dep = memoire();
		dep.fichiers.delete('notes/c.md');
		const r = retirerFiches(dep, await lireLaMemoire(dep), [
			{ chemin: 'notes/a.md', redirection: null },
			{ chemin: 'notes/b.md', redirection: null },
		], { consignesPermises: false });
		expect(r).toMatchObject({ supprimees: ['notes/a.md', 'notes/b.md'] });
		if ('motif' in r) throw new Error(r.motif);
		expect(r.aEcrire.map((f) => f.chemin)).not.toContain('notes/a.md');
		expect(r.aEcrire.map((f) => f.chemin)).not.toContain('notes/b.md');
	});

	it('avec redirection : la citante vise la redirection ; une citante retirée plus loin n\'est pas réécrite', async () => {
		const r = await retirer([
			{ chemin: 'notes/a.md', redirection: 'notes/d.md' },
			{ chemin: 'notes/b.md', redirection: null },
		]);
		if ('motif' in r) throw new Error(r.motif);
		expect(r.supprimees).toEqual(['notes/a.md', 'notes/b.md']);
		expect(r.aEcrire.map((f) => f.chemin)).toEqual(['notes/c.md']);
		expect(r.aEcrire[0]!.texte).toContain('Cite [[notes/d]].');
		expect(r.aEcrire[0]!.texte).not.toContain('[[notes/a]]');
	});

	it('chaque suppression voit les réécritures des précédentes', async () => {
		const dep = memoire();
		dep.fichiers.set('notes/e.md', fiche('sujet', 'Epsilon', '\nLire [[notes/a]] et [[notes/b]].\n'));
		const r = retirerFiches(dep, await lireLaMemoire(dep), [
			{ chemin: 'notes/a.md', redirection: 'notes/d.md' },
			{ chemin: 'notes/b.md', redirection: 'notes/d.md' },
		], { consignesPermises: false });
		if ('motif' in r) throw new Error(r.motif);
		const textes = new Map(r.aEcrire.map((f) => [f.chemin, f.texte]));
		// la seconde réécriture part du texte déjà réécrit par la première
		expect(textes.get('notes/e.md')).toContain('Lire [[notes/d]] et [[notes/d]].');
		expect(textes.get('notes/c.md')).toContain('Cite [[notes/d]].');
		expect([...textes.keys()].sort()).toEqual(['notes/c.md', 'notes/e.md']);
	});

	it('consigne : refusée sans consignesPermises, supprimée avec', async () => {
		const refus = await retirer([{ chemin: 'consignes/vouvoyer.md', redirection: null }]);
		expect(refus).toMatchObject({ motif: expect.stringContaining('est une consigne') });
		expect(await retirer([{ chemin: 'consignes/vouvoyer.md', redirection: null }], true)).toMatchObject({ supprimees: ['consignes/vouvoyer.md'] });
	});

	it('redirection vers une fiche supprimée plus loin dans la suite : motif', async () => {
		const r = await retirer([
			{ chemin: 'notes/a.md', redirection: 'notes/b.md' },
			{ chemin: 'notes/b.md', redirection: 'notes/d.md' },
		]);
		expect(r).toMatchObject({ motif: expect.stringContaining('notes/b.md est elle-même supprimée') });
	});

	it('profil et fiche sous skills/ : motif même avec consignesPermises', async () => {
		expect(await retirer([{ chemin: 'profils/travail/travail.md', redirection: null }], true)).toMatchObject({ motif: expect.stringContaining('est un profil') });
		expect(await retirer([{ chemin: 'skills/outil.md', redirection: null }], true)).toMatchObject({ motif: expect.stringContaining('sous skills/') });
	});

	it('fiche de dossier : permise si toutes ses autres fiches sont dans la suite, avant ou après elle', async () => {
		const partiel = await retirer([
			{ chemin: 'clients/zorbal/zorbal.md', redirection: null },
			{ chemin: 'clients/zorbal/contrat.md', redirection: null },
		]);
		expect(partiel).toMatchObject({ motif: expect.stringContaining('qui contient d\'autres fiches') });
		expect(await retirer([
			{ chemin: 'clients/zorbal/contrat.md', redirection: null },
			{ chemin: 'clients/zorbal/zorbal.md', redirection: null },
			{ chemin: 'clients/zorbal/devis.md', redirection: null },
		])).toMatchObject({ supprimees: ['clients/zorbal/contrat.md', 'clients/zorbal/zorbal.md', 'clients/zorbal/devis.md'] });
	});

	it('même fiche deux fois : motif', async () => {
		expect(await retirer([
			{ chemin: 'notes/c.md', redirection: null },
			{ chemin: 'notes/c.md', redirection: null },
		])).toMatchObject({ motif: expect.stringContaining('deux fois') });
	});
});
