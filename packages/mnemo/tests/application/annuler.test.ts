import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { annulerEcriture } from '../../src/application/annuler.ts';
import { deplacer } from '../../src/application/deplacer.ts';
import { entretenir } from '../../src/application/entretenir.ts';
import type { DemandeEntretien } from '../../src/application/entretenir.ts';
import { filDuJour } from '../../src/application/fil.ts';
import type { Dependances } from '../../src/application/ports.ts';
import { proposer } from '../../src/application/proposer.ts';
import type { Demande } from '../../src/application/proposer.ts';
import { DOSSIER_MEMOIRE } from '../../src/domaine/dossier-memoire.ts';
import { lireFiche } from '../../src/domaine/fiche.ts';
import { AUTONOME, avecReglages } from '../aides/autonomie.ts';
import { dependancesFermees } from '../aides/dependances-reelles.ts';
import { dossierTemporaire } from '../aides/dossier-temporaire.ts';
import { fiche } from '../aides/memoire-lots.ts';

const P = 'projets/p.md';
const Q = 'projets/q.md';
const CONSIGNE = 'consignes/env.md';
const session = { ref: 'session 11111111', type: 'session' as const };
const utilisateur = { ref: 'dit en séance', type: 'utilisateur' as const };

const INITIALES: Record<string, string> = {
	'projets/projets.md': fiche('dossier', 'Projets'),
	[P]: fiche('sujet', 'P', '\nSynthèse de P.\n\n## Informations\n- Livraison en mars | declare | src: session 1 | appris 2026-11-01 ^f-0001\n- Réunion le lundi | declare | src: session 2 | appris 2026-11-01 ^f-0002\n\n## Notes\nUne note.\n'),
	[Q]: fiche('sujet', 'Q', '\nVoir [[projets/p]].\n'),
	'consignes/consignes.md': fiche('dossier', 'Consignes'),
	[CONSIGNE]: '---\nid: C1\ntype: consigne\nupdated: 2026-11-01\nportee: globale\nniveau: rappelee\nrepetitions: []\n---\n# Env\n\nNe touche jamais aux .env.\n',
};

async function memoire(): Promise<Dependances> {
	const dep = avecReglages(dependancesFermees(await dossierTemporaire()), AUTONOME);
	await dep.historique.initialiser();
	for (const [chemin, texte] of Object.entries(INITIALES)) await dep.coffre.ecrire(chemin, texte);
	await dep.historique.commit('mnemo: modification manuelle', 'tout');
	return dep;
}

const lire = (dep: Dependances, chemin: string) => dep.coffre.lire(chemin);
const fait = (texte: string, surcharge: Record<string, unknown> = {}): Demande => ({ genre: 'fait', fiche: P, texte, nature: 'declare', source: session, apresProches: true, ...surcharge }) as Demande;
async function ecrire(dep: Dependances, demande: Demande): Promise<string> {
	const r = await proposer(dep, demande);
	if (r.statut !== 'ecrit') throw new Error(JSON.stringify(r));
	return r.commit;
}
async function entretien(dep: Dependances, demande: Record<string, unknown>): Promise<string> {
	const r = await entretenir(dep, demande as DemandeEntretien);
	if (r.statut !== 'ecrit' && r.statut !== 'lot_applique') throw new Error(JSON.stringify(r));
	return r.commit;
}
async function annuler(dep: Dependances, commit: string): Promise<string> {
	const r = await annulerEcriture(dep, commit);
	if (r.statut !== 'annule') throw new Error(JSON.stringify(r));
	return r.commit;
}
const ancres = async (dep: Dependances, chemin = P) => lireFiche(chemin, (await lire(dep, chemin))!).faits.map((l) => ('fait' in l ? `${l.fait.ancre}${l.fait.barre ? ' barrée' : ''}` : 'brute'));
const etat = async (dep: Dependances) => Object.fromEntries(await Promise.all((await dep.coffre.toutesLesFiches()).map(async (c) => [c, await lire(dep, c)])));
const sansEntete = (texte: string | null) => texte?.replace(/^(updated|ancre_max): .*\n/gmu, '');

const ECRITURES: [string, (dep: Dependances) => Promise<string>][] = [
	['ajout', (dep) => ecrire(dep, fait('Budget voté'))],
	['remplacement', (dep) => ecrire(dep, fait('Livraison en mai', { remplace: 'f-0001' }))],
	['lot fusionner', (dep) => entretien(dep, { action: 'proposer_lot', id: P, genre: 'fusionner', lignes: [{ garder: 'f-0001', absorber: ['f-0002'] }], motif: 'Doublon' })],
	['lot supprimer', (dep) => entretien(dep, { action: 'proposer_lot', id: P, genre: 'supprimer', lignes: [{ ancre: 'f-0001' }], motif: 'Inutile' })],
	['fusion de fiches', (dep) => entretien(dep, { action: 'fusionner', id: P, dans: Q })],
	['suppression d\'une fiche citée', (dep) => entretien(dep, { action: 'supprimer', id: P, redirection: Q })],
	['fiche créée, avec son dossier et sa source', (dep) => ecrire(dep, fait('Une piste', { fiche: 'idees/neuve.md', source: { ref: '[[sources/note]]', type: 'note' } }))],
	['relation', (dep) => ecrire(dep, { genre: 'relation', fiche: P, verbe: 'suit', cible: Q, source: session } as unknown as Demande)],
	['modification', (dep) => ecrire(dep, { genre: 'modification', fiche: P, synthese: 'Autre synthèse.', titre: 'P bis', alias: ['pé'], sections: { Notes: 'Réécrite.', Suite: 'Neuve.' }, source: session })],
	['niveau de consigne', (dep) => ecrire(dep, { genre: 'niveau', fiche: CONSIGNE, niveau: 'toujours', source: utilisateur })],
	['déplacement', async (dep) => {
		const r = await deplacer(dep, P, 'archives/p.md');
		if (r.statut !== 'ecrit') throw new Error(JSON.stringify(r));
		return r.commit;
	}],
];

describe('annuler puis rétablir', () => {
	it.each(ECRITURES)('%s : la mémoire revient comme avant, puis comme après', async (_nom, action) => {
		const dep = await memoire();
		const avant = await etat(dep);
		const commit = await action(dep);
		const apres = await etat(dep);
		expect(apres).not.toEqual(avant);
		const annulation = await annuler(dep, commit);
		const defait = await etat(dep);
		expect(Object.keys(defait).sort()).toEqual(Object.keys(avant).sort());
		for (const chemin of Object.keys(avant)) expect(sansEntete(defait[chemin])).toBe(sansEntete(avant[chemin]));
		await annuler(dep, annulation);
		const retabli = await etat(dep);
		expect(Object.keys(retabli).sort()).toEqual(Object.keys(apres).sort());
		for (const chemin of Object.keys(apres)) expect(sansEntete(retabli[chemin])).toBe(sansEntete(apres[chemin]));
		expect(await dep.historique.modificationsEnCours()).toEqual([]);
	});
});

describe('écriture suivante conservée', () => {
	it('deux informations ajoutées à la suite : la première s\'annule et se rétablit à sa place, la seconde reste', async () => {
		const dep = await memoire();
		const premiere = await ecrire(dep, fait('Budget voté'));
		await ecrire(dep, fait('Équipe complète'));
		const annulation = await annuler(dep, premiere);
		expect(await ancres(dep)).toEqual(['f-0001', 'f-0002', 'f-0004']);
		await annuler(dep, annulation);
		expect(await ancres(dep)).toEqual(['f-0001', 'f-0002', 'f-0003', 'f-0004']);
	});

	it('modification annulée après un ajout : l\'ajout reste ; fusion annulée après une synthèse : la synthèse reste', async () => {
		const dep = await memoire();
		const modification = await ecrire(dep, { genre: 'modification', fiche: P, synthese: 'Autre synthèse.', source: session });
		await ecrire(dep, fait('Budget voté'));
		await annuler(dep, modification);
		expect(await lire(dep, P)).toContain('Synthèse de P.');
		expect(await ancres(dep)).toEqual(['f-0001', 'f-0002', 'f-0003']);
		const fusion = await entretien(dep, { action: 'proposer_lot', id: P, genre: 'fusionner', lignes: [{ garder: 'f-0001', absorber: ['f-0002'] }], motif: 'Doublon' });
		await ecrire(dep, { genre: 'modification', fiche: P, synthese: 'Encore une autre.', source: session });
		await annuler(dep, fusion);
		expect(await lire(dep, P)).toContain('Encore une autre.');
		expect(await ancres(dep)).toEqual(['f-0001', 'f-0002', 'f-0003']);
	});

	it('fiche créée puis complétée : gardée, sans ce que l\'écriture y avait mis', async () => {
		const dep = await memoire();
		const creation = await ecrire(dep, fait('Une piste', { fiche: 'idees/neuve.md' }));
		await ecrire(dep, fait('Autre piste', { fiche: 'idees/neuve.md' }));
		await annuler(dep, creation);
		expect(await ancres(dep, 'idees/neuve.md')).toEqual(['f-0002']);
	});

	it('fiche créée puis complétée, tout annulé : elle est supprimée ; complétée d\'un alias : gardée', async () => {
		const dep = await memoire();
		const creation = await ecrire(dep, fait('Une piste', { fiche: 'idees/neuve.md' }));
		await annuler(dep, await ecrire(dep, fait('Autre piste', { fiche: 'idees/neuve.md' })));
		await annuler(dep, creation);
		expect(await lire(dep, 'idees/neuve.md')).toBeNull();
		expect(await lire(dep, 'idees/idees.md')).toBeNull();
		const seconde = await ecrire(dep, fait('Une piste', { fiche: 'idees/autre.md' }));
		await ecrire(dep, { genre: 'modification', fiche: 'idees/autre.md', alias: ['piste'], source: session });
		await annuler(dep, seconde);
		expect(await lire(dep, 'idees/autre.md')).toContain('piste');
	});

	it('fusion de deux informations de même énoncé : annulée après un ajout, les deux reviennent', async () => {
		const dep = await memoire();
		await dep.coffre.ecrire(P, INITIALES[P]!.replace('Réunion le lundi', 'Livraison en mars'));
		await dep.historique.commit('mnemo: modification manuelle', 'tout');
		const fusion = await entretien(dep, { action: 'proposer_lot', id: P, genre: 'fusionner', lignes: [{ garder: 'f-0001', absorber: ['f-0002'] }], motif: 'Doublon' });
		await ecrire(dep, fait('Budget voté'));
		await annuler(dep, fusion);
		expect(await ancres(dep)).toEqual(['f-0001', 'f-0002', 'f-0003']);
	});

	it('la source et le dossier créés avec l\'écriture restent s\'ils servent encore', async () => {
		const dep = await memoire();
		const source = { ref: '[[sources/note]]', type: 'note' };
		const premiere = await ecrire(dep, fait('Une piste', { source }));
		await ecrire(dep, fait('Autre piste', { fiche: Q, source }));
		await annuler(dep, premiere);
		expect(await ancres(dep)).toEqual(['f-0001', 'f-0002']);
		expect(await lire(dep, 'sources/note.md')).not.toBeNull();
		expect(await lire(dep, 'sources/sources.md')).not.toBeNull();
	});

	it('fiche déplacée puis complétée : elle revient à sa place avec l\'ajout', async () => {
		const dep = await memoire();
		const r = await deplacer(dep, P, 'archives/p.md');
		if (r.statut !== 'ecrit') throw new Error(JSON.stringify(r));
		await ecrire(dep, fait('Budget voté', { fiche: 'archives/p.md' }));
		await annuler(dep, r.commit);
		expect(await lire(dep, 'archives/p.md')).toBeNull();
		expect(await ancres(dep)).toEqual(['f-0001', 'f-0002', 'f-0003']);
	});

	it('l\'ancre d\'une information retirée ne ressert pas', async () => {
		const dep = await memoire();
		await annuler(dep, await ecrire(dep, fait('Budget voté')));
		expect(await proposer(dep, fait('Équipe complète'))).toMatchObject({ ancre: 'f-0004' });
	});
});

describe('refus, sans rien écrire', () => {
	async function refuse(dep: Dependances, commit: string, motif: string): Promise<void> {
		const avant = await etat(dep);
		expect(await annulerEcriture(dep, commit)).toMatchObject({ statut: 'conflit', motif: expect.stringContaining(motif) });
		expect(await etat(dep)).toEqual(avant);
		expect(await dep.historique.modificationsEnCours()).toEqual([]);
	}

	it('information remplacée depuis, synthèse réécrite depuis, fiche supprimée depuis', async () => {
		const dep = await memoire();
		const ajout = await ecrire(dep, fait('Budget voté'));
		await ecrire(dep, fait('Budget refusé', { remplace: 'f-0003' }));
		await refuse(dep, ajout, 'l\'information ^f-0003 a changé depuis');
		const synthese = await ecrire(dep, { genre: 'modification', fiche: P, synthese: 'Une.', source: session });
		await ecrire(dep, { genre: 'modification', fiche: P, synthese: 'Deux.', source: session });
		await refuse(dep, synthese, 'la synthèse a changé depuis');
		await entretien(dep, { action: 'supprimer', id: P, redirection: Q });
		await refuse(dep, ajout, 'supprimée ou déplacée depuis');
	});

	it('fiche créée puis citée ; information citée depuis une autre fiche ; fiche supprimée puis recréée', async () => {
		const dep = await memoire();
		const creation = await ecrire(dep, fait('Une piste', { fiche: 'idees/neuve.md' }));
		await ecrire(dep, { genre: 'relation', fiche: Q, verbe: 'suit', cible: 'idees/neuve.md', source: session } as unknown as Demande);
		await refuse(dep, creation, `citée par ${Q}`);
		const ajout = await ecrire(dep, fait('Budget voté'));
		await ecrire(dep, { genre: 'modification', fiche: Q, sections: { Suite: 'Voir [[projets/p#^f-0003]].' }, source: session });
		await refuse(dep, ajout, '^f-0003');
		const suppression = await entretien(dep, { action: 'supprimer', id: P, redirection: Q });
		await ecrire(dep, fait('Repartie'));
		await refuse(dep, suppression, 'recréée depuis');
	});

	it('lien rétabli vers une fiche supprimée depuis', async () => {
		const dep = await memoire();
		await ecrire(dep, fait('Un but', { fiche: 'notes/b.md' }));
		await ecrire(dep, fait('Une note', { fiche: 'notes/a.md' }));
		await ecrire(dep, { genre: 'relation', fiche: 'notes/a.md', verbe: 'suit', cible: 'notes/b.md', source: session } as unknown as Demande);
		const suppression = await entretien(dep, { action: 'supprimer', id: 'notes/a.md' });
		await entretien(dep, { action: 'supprimer', id: 'notes/b.md' });
		await refuse(dep, suppression, 'notes/b');
	});

	it('dossier déplacé où une fiche a été ajoutée depuis', async () => {
		const dep = await memoire();
		const r = await deplacer(dep, 'projets/projets.md', 'archives/archives.md');
		if (r.statut !== 'ecrit') throw new Error(JSON.stringify(r));
		await ecrire(dep, fait('Une piste', { fiche: 'archives/neuve.md' }));
		await refuse(dep, r.commit, 'archives/neuve.md');
	});

	it('information supprimée puis réécrite sous une autre ancre', async () => {
		const dep = await memoire();
		const suppression = await entretien(dep, { action: 'proposer_lot', id: P, genre: 'supprimer', lignes: [{ ancre: 'f-0001' }], motif: 'Inutile' });
		await ecrire(dep, fait('Livraison en mars'));
		await refuse(dep, suppression, '^f-0003');
	});

	it('déjà annulée ; modification à la main ; commit inconnu ou identifiant invalide', async () => {
		const dep = await memoire();
		const ajout = await ecrire(dep, fait('Budget voté'));
		await annuler(dep, ajout);
		await refuse(dep, ajout, 'déjà annulée');
		const manuelle = (await dep.historique.journal('2020-01-01', 50)).find((c) => c.message === 'mnemo: modification manuelle')!;
		await refuse(dep, manuelle.hash, 'n\'est pas une écriture');
		for (const id of ['deadbeef', 'HEAD', '--output=x', '']) expect(await annulerEcriture(dep, id)).toMatchObject({ statut: 'inconnu' });
	});
});

describe('fil : annulable et annulation', () => {
	it('annulation posée, retirée une fois rétablie, reposée ; faite un autre jour, elle compte', async () => {
		const dep = await memoire();
		const ajout = await ecrire(dep, fait('Budget voté'));
		const commitDuFil = async (hash: string) => (await filDuJour(dep)).commits.find((c) => c.hash === hash);
		expect(await commitDuFil(ajout)).toMatchObject({ annulable: true, annulation: null });
		const annulation = await annuler(dep, ajout);
		expect(await commitDuFil(ajout)).toMatchObject({ annulation });
		expect(await commitDuFil(annulation)).toMatchObject({ annulable: true, annulation: null, message: `mnemo: annule ${ajout} information ${P}`, fiches: [P] });
		const retablissement = await annuler(dep, annulation);
		expect(await commitDuFil(ajout)).toMatchObject({ annulation: null });
		expect(await commitDuFil(annulation)).toMatchObject({ annulation: retablissement });
		const seconde = await annuler(dep, ajout);
		expect(await commitDuFil(ajout)).toMatchObject({ annulation: seconde });

		const journal = await dep.historique.journal('2020-01-01', 50);
		dep.historique.journal = async () => journal.filter((c) => c.hash === ajout);
		expect(await commitDuFil(ajout)).toMatchObject({ annulation: seconde });
	});

	it('modification à la main : pas annulable', async () => {
		const dep = await memoire();
		expect((await filDuJour(dep)).commits.map((c) => c.annulable)).toEqual([false]);
	});
});

it('contenuDuCommit : chemins accentués, premier commit, commit hors de la branche', async () => {
	const racine = await dossierTemporaire();
	const dep = dependancesFermees(racine);
	await dep.historique.initialiser();
	await dep.coffre.ecrire('été/à côté.md', 'é\n');
	const premier = (await dep.historique.commit('un', 'tout'))!;
	expect(await dep.historique.contenuDuCommit(premier)).toEqual({ hash: premier, message: 'un', fichiers: [{ chemin: 'été/à côté.md', avant: null, apres: 'é\n' }] });
	await dep.coffre.ecrire('été/à côté.md', '');
	const second = (await dep.historique.commit('deux', 'tout'))!;
	expect((await dep.historique.contenuDuCommit(second))!.fichiers).toEqual([{ chemin: 'été/à côté.md', avant: 'é\n', apres: '' }]);
	execFileSync('git', ['reset', '-q', '--hard', premier], { cwd: join(racine, DOSSIER_MEMOIRE), stdio: 'ignore' });
	expect(await dep.historique.contenuDuCommit(second)).toBeNull();
});

it('annulations : lues quel que soit le réglage git grep.patternType', async () => {
	const racine = await dossierTemporaire();
	const dep = dependancesFermees(racine);
	await dep.historique.initialiser();
	await dep.coffre.ecrire('a.md', 'a\n');
	const annulation = await dep.historique.commit('mnemo: annule abc1234 information a.md', 'tout');
	execFileSync('git', ['config', 'grep.patternType', 'fixed'], { cwd: join(racine, DOSSIER_MEMOIRE), stdio: 'ignore' });
	expect((await dep.historique.annulations()).map((a) => a.hash)).toEqual([annulation]);
});
