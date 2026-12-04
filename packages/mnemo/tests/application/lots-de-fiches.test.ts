import { describe, expect, it } from 'vitest';
import { entretenir } from '../../src/application/entretenir.ts';
import type { DemandeLotDeFiches } from '../../src/application/entretenir.ts';
import { lotsEnAttente, validerLot } from '../../src/application/lots.ts';
import type { LotDeFichesDetaille } from '../../src/application/lots.ts';
import { presenterLotPropose } from '../../src/application/presenter.ts';
import { demandeDEntretien, validerArguments } from '../../src/application/validation.ts';
import { fauxPorts } from '../aides/faux-ports.ts';
import { fiche } from '../aides/memoire-lots.ts';

const A = 'consignes/ecrans-a.md';
const B = 'consignes/ecrans-b.md';
const VIEUX = 'notes/vieux.md';

/** Deux consignes (b cite a), une note citée par l'index, sa remplaçante, un profil. */
function memoire() {
	const dep = fauxPorts();
	dep.fichiers.set(A, fiche('consigne', 'Ecrans A', '\nToujours vérifier les écrans dans le navigateur.\n', 'portee: globale\nniveau: rappelee\n'));
	dep.fichiers.set(B, fiche('consigne', 'Ecrans B', '\nRelire les écrans, comme le dit [[consignes/ecrans-a]].\n', 'portee: projet:Zephyr\nniveau: toujours\n'));
	dep.fichiers.set(VIEUX, fiche('sujet', 'Vieux carnet', '\nAncienne note.\n\n## Informations\n- Le local ferme à 18 h | infere | src: utilisateur | a confirmer ^f-0001\n'));
	dep.fichiers.set('notes/index.md', fiche('sujet', 'Index', '\nVoir [[notes/vieux]].\n'));
	dep.fichiers.set('notes/nouveau.md', fiche('sujet', 'Nouveau carnet', '\nLa note à jour.\n'));
	dep.fichiers.set('profils/travail/travail.md', fiche('profil', 'Travail'));
	return dep;
}

const lot = (lignes: DemandeLotDeFiches['lignes']): DemandeLotDeFiches => ({ action: 'proposer_lot', genre: 'supprimer_fiches', lignes, motif: 'Consignes en doublon' });

async function proposer(dep: ReturnType<typeof memoire>, lignes: DemandeLotDeFiches['lignes']): Promise<string> {
	const r = await entretenir(dep, lot(lignes));
	if (r.statut !== 'lot_propose') throw new Error(`lot refusé : ${'motif' in r ? r.motif : r.statut}`);
	return r.lot;
}

async function motifDe(dep: ReturnType<typeof memoire>, lignes: DemandeLotDeFiches['lignes']): Promise<string> {
	const r = await entretenir(dep, lot(lignes));
	return r.statut === 'refuse' ? r.motif : r.statut;
}

async function lotDeFiches(dep: ReturnType<typeof memoire>, id: string): Promise<LotDeFichesDetaille> {
	const trouve = (await lotsEnAttente(dep)).find((l) => l.id === id);
	if (trouve === undefined || trouve.genre !== 'supprimer_fiches') throw new Error('lot de fiches attendu');
	return trouve as LotDeFichesDetaille;
}

describe('proposer un lot de fiches (archiviste)', () => {
	it('deux consignes, l\'une citée seulement par l\'autre : accepté, rien n\'est écrit ni commité', async () => {
		const dep = memoire();
		const avant = new Map(dep.fichiers);
		const r = await entretenir(dep, lot([{ fiche: A }, { fiche: B }]));
		expect(r).toMatchObject({ statut: 'lot_propose', fiche: '', genre: 'supprimer_fiches', lignes: 2, decides: [] });
		expect(dep.fichiers).toEqual(avant);
		expect(dep.commits).toEqual([]);
		const [enAttente] = await dep.lots.enAttente();
		expect(enAttente).toMatchObject({ genre: 'supprimer_fiches', lignes: [{ fiche: A, id: '01ECRANSA' }, { fiche: B, id: '01ECRANSB' }], motif: 'Consignes en doublon', session: null });
		if (r.statut === 'lot_propose') expect(presenterLotPropose(r)).toContain('proposé : supprimer_fiches, 2 fiche(s). Rien n\'est écrit');
	});

	it('refusé : redirection supprimée par le lot, fiche citée hors du lot sans redirection, profil, absente, en double ; rien n\'est enregistré', async () => {
		const dep = memoire();
		expect(await motifDe(dep, [{ fiche: A }, { fiche: B, redirection: A }])).toContain('elle-même supprimée');
		expect(await motifDe(dep, [{ fiche: VIEUX }])).toContain('notes/index.md');
		expect(await motifDe(dep, [{ fiche: 'profils/travail/travail.md' }])).toContain('profil');
		expect(await motifDe(dep, [{ fiche: 'notes/inconnue.md' }])).toContain('n\'existe pas');
		expect(await motifDe(dep, [{ fiche: 'notes/nouveau.md' }, { fiche: 'notes/nouveau.md' }])).toContain('déjà dans le lot');
		expect(await motifDe(dep, [{ fiche: VIEUX, redirection: 'notes/absente.md' }])).toContain('n\'existe pas');
		expect(await dep.lots.enAttente()).toEqual([]);
		// une fiche déjà visée par un lot de fiches en attente
		await proposer(dep, [{ fiche: B }]);
		expect(await motifDe(dep, [{ fiche: A }, { fiche: B }])).toContain('vise déjà consignes/ecrans-b.md');
		expect(dep.commits).toEqual([]);
	});

	it('`entretenir` › `supprimer` sur une consigne : refusé, le motif nomme le lot supprimer_fiches', async () => {
		const dep = memoire();
		const r = await entretenir(dep, { action: 'supprimer', id: B });
		expect(r).toMatchObject({ statut: 'refuse', motif: expect.stringContaining('supprimer_fiches') });
		expect(dep.fichiers.has(B)).toBe(true);
	});

	it('forme de l\'outil : `id` refusé pour supprimer_fiches, obligatoire ailleurs ; lignes { fiche, redirection? }', () => {
		const forme = (brut: Record<string, unknown>) => {
			const v = validerArguments('entretenir', brut);
			if (!v.ok) return v.motif;
			const d = demandeDEntretien(v.valeur);
			return d.ok ? d.valeur : d.motif;
		};
		const fiches = { action: 'proposer_lot', genre: 'supprimer_fiches', motif: 'm' };
		expect(forme({ ...fiches, lignes: [{ fiche: A }, { fiche: VIEUX, redirection: 'notes/nouveau.md' }] })).toEqual({
			action: 'proposer_lot',
			genre: 'supprimer_fiches',
			lignes: [{ fiche: A }, { fiche: VIEUX, redirection: 'notes/nouveau.md' }],
			motif: 'm',
		});
		expect(forme({ ...fiches, id: A, lignes: [{ fiche: A }] })).toContain('« id » : sans objet');
		expect(forme({ ...fiches, lignes: [{ ancre: 'f-0001' }] })).toContain('{ fiche, redirection? } attendu');
		expect(forme({ action: 'proposer_lot', genre: 'supprimer', motif: 'm', id: VIEUX, lignes: [{ fiche: A }] })).toContain('{ ancre } attendu');
		expect(forme({ action: 'supprimer' })).toContain('« id » : obligatoire');
		expect(forme({ action: 'proposer_lot', genre: 'confirmer', motif: 'm', lignes: [{ ancre: 'f-0001' }] })).toContain('« id » : obligatoire');
	});
});

describe('revoir et valider un lot de fiches (utilisateur)', () => {
	it('revue : type, portée, niveau, extrait, citantes, dépendances', async () => {
		const dep = memoire();
		const id = await proposer(dep, [{ fiche: A }, { fiche: B }]);
		const detaille = await lotDeFiches(dep, id);
		expect(detaille).toMatchObject({ id, genre: 'supprimer_fiches', motif: 'Consignes en doublon' });
		expect(detaille.lignes[0]).toMatchObject({ indice: 0, fiche: A, id: '01ECRANSA', titre: 'Ecrans A', type: 'consigne', portee: 'globale', niveau: 'rappelee', redirection: null, citeePar: 1, dependDe: [1], motif: null, deja: false });
		expect(detaille.lignes[0]!.extrait).toContain('Toujours vérifier les écrans');
		expect(detaille.lignes[1]).toMatchObject({ indice: 1, fiche: B, type: 'consigne', portee: 'projet:Zephyr', niveau: 'toujours', citeePar: 0, dependDe: [], motif: null, deja: false });
	});

	it('valider une ligne sans celle dont elle dépend : refusé, lot gardé ; les deux : un commit, fichiers absents', async () => {
		const dep = memoire();
		const id = await proposer(dep, [{ fiche: A }, { fiche: B }]);
		const seule = await validerLot(dep, id, [0]);
		expect(seule).toMatchObject({ statut: 'refuse', motif: expect.stringContaining('Ligne 1 (« Ecrans A ») : cocher aussi « Ecrans B »') });
		expect(dep.commits).toEqual([]);
		const r = await validerLot(dep, id, [0, 1]);
		expect(r).toMatchObject({ statut: 'valide', lot: id, fiche: '', lignes: [0, 1] });
		expect(dep.commits.map((c) => c.message)).toEqual(['mnemo: supprime 2 fiches']);
		expect(dep.fichiers.has(A)).toBe(false);
		expect(dep.fichiers.has(B)).toBe(false);
		expect(await validerLot(dep, id, [0, 1])).toMatchObject({ statut: 'inconnu' });
	});

	it('fiche citée : refusée sans redirection, acceptée avec ; validée, le lien de l\'index vise la redirection', async () => {
		const dep = memoire();
		expect(await motifDe(dep, [{ fiche: VIEUX }])).toContain('notes/index.md');
		const id = await proposer(dep, [{ fiche: VIEUX, redirection: 'notes/nouveau.md' }]);
		const detaille = await lotDeFiches(dep, id);
		expect(detaille.lignes[0]).toMatchObject({ redirection: { chemin: 'notes/nouveau.md', titre: 'Nouveau carnet' }, citeePar: 1, dependDe: [] });
		expect(await validerLot(dep, id, [0])).toMatchObject({ statut: 'valide' });
		expect(dep.commits.map((c) => c.message)).toEqual([`mnemo: supprime ${VIEUX}`]);
		expect(dep.fichiers.has(VIEUX)).toBe(false);
		expect(dep.fichiers.get('notes/index.md')).toContain('[[notes/nouveau]]');
		expect(dep.fichiers.get('notes/index.md')).not.toContain('[[notes/vieux]]');
	});

	it('fiche et redirection sans titre : `titre` null mais `type` donné et redirection `existe` ; redirection partie : `existe` faux', async () => {
		const dep = memoire();
		dep.fichiers.set('notes/sans-titre.md', '---\nid: 01SANSTITRE\ntype: sujet\nupdated: 2026-11-01\n---\nUne note sans titre.\n');
		dep.fichiers.set('notes/cible-nue.md', '---\nid: 01CIBLENUE\ntype: sujet\nupdated: 2026-11-01\n---\nLa remplaçante, sans titre.\n');
		const id = await proposer(dep, [{ fiche: 'notes/sans-titre.md', redirection: 'notes/cible-nue.md' }]);
		expect((await lotDeFiches(dep, id)).lignes[0]).toMatchObject({ titre: null, type: 'sujet', redirection: { chemin: 'notes/cible-nue.md', titre: null, existe: true }, deja: false });
		dep.fichiers.delete('notes/cible-nue.md');
		expect((await lotDeFiches(dep, id)).lignes[0]).toMatchObject({ type: 'sujet', redirection: { chemin: 'notes/cible-nue.md', titre: null, existe: false } });
	});

	it('consigne déplacée depuis la proposition : la ligne suit son `id`, et c\'est le nouveau chemin qui est supprimé', async () => {
		const dep = memoire();
		const id = await proposer(dep, [{ fiche: A }, { fiche: B }]);
		const deplacee = 'consignes/ecrans-c.md';
		dep.fichiers.set(deplacee, dep.fichiers.get(B)!);
		dep.fichiers.delete(B);
		const detaille = await lotDeFiches(dep, id);
		expect(detaille.lignes[1]).toMatchObject({ fiche: deplacee, id: '01ECRANSB', deja: false });
		expect(detaille.lignes[0]).toMatchObject({ dependDe: [1] });
		expect(await validerLot(dep, id, [0, 1])).toMatchObject({ statut: 'valide' });
		expect(dep.fichiers.has(deplacee)).toBe(false);
		expect(dep.fichiers.has(A)).toBe(false);
	});

	it('fichier supprimé à la main : ligne `deja` ; seule ligne du lot : `deja_applique`, rien n\'est écrit', async () => {
		const dep = memoire();
		const id = await proposer(dep, [{ fiche: A }, { fiche: B }]);
		dep.fichiers.delete(B);
		const detaille = await lotDeFiches(dep, id);
		expect(detaille.lignes[1]).toMatchObject({ fiche: B, deja: true });
		expect(detaille.lignes[0]).toMatchObject({ deja: false, dependDe: [], citeePar: 0 });

		const autre = memoire();
		const seul = await proposer(autre, [{ fiche: 'notes/nouveau.md' }]);
		autre.fichiers.delete('notes/nouveau.md');
		expect(await validerLot(autre, seul, [0])).toMatchObject({ statut: 'deja_applique' });
		expect(autre.commits).toEqual([]);
		expect(await autre.lots.enAttente()).toEqual([]);
	});

	it('consigne répétée (son texte change) depuis la proposition : pas de péremption, le lot se valide', async () => {
		const dep = memoire();
		const id = await proposer(dep, [{ fiche: A }, { fiche: B }]);
		dep.fichiers.set(B, dep.fichiers.get(B)!.replace('Relire les écrans', 'Relire tous les écrans'));
		expect(await validerLot(dep, id, [0, 1])).toMatchObject({ statut: 'valide' });
	});

	it('fiche sans `id` déplacée depuis la proposition : ligne avec motif, jamais `deja`, lot gardé ; validation refusée', async () => {
		const dep = memoire();
		const SANS_ID = 'notes/sans-id.md';
		const texte = '---\ntype: sujet\nupdated: 2026-11-01\n---\n# Carnet orphelin\n\nUne note sans identifiant.\n';
		dep.fichiers.set(SANS_ID, texte);
		const id = await proposer(dep, [{ fiche: SANS_ID }]);
		dep.fichiers.delete(SANS_ID);
		dep.fichiers.set('notes/rangee.md', texte);
		const detaille = await lotDeFiches(dep, id);
		expect(detaille.lignes[0]).toMatchObject({ fiche: SANS_ID, id: '', deja: false, motif: expect.stringContaining(`${SANS_ID} est introuvable`) });
		const r = await validerLot(dep, id, [0]);
		expect(r).toMatchObject({ statut: 'refuse', motif: expect.stringContaining('Ligne 1 : notes/sans-id.md est introuvable') });
		expect(await dep.lots.enAttente()).toHaveLength(1);
		expect(dep.commits).toEqual([]);
		expect(dep.fichiers.has('notes/rangee.md')).toBe(true);
	});

	it('fiche sans `id` restée à sa place : validée normalement', async () => {
		const dep = memoire();
		const SANS_ID = 'notes/sans-id.md';
		dep.fichiers.set(SANS_ID, '---\ntype: sujet\nupdated: 2026-11-01\n---\n# Carnet orphelin\n\nUne note sans identifiant.\n');
		const id = await proposer(dep, [{ fiche: SANS_ID }]);
		expect((await lotDeFiches(dep, id)).lignes[0]).toMatchObject({ fiche: SANS_ID, id: '', deja: false, motif: null });
		expect(await validerLot(dep, id, [0])).toMatchObject({ statut: 'valide' });
		expect(dep.commits.map((c) => c.message)).toEqual([`mnemo: supprime ${SANS_ID}`]);
		expect(dep.fichiers.has(SANS_ID)).toBe(false);
	});

	it('`id` porté par deux fiches : la ligne ne suit que son chemin ; partie de là, elle est introuvable', async () => {
		const dep = memoire();
		const copie = 'notes/nouveau-copie.md';
		dep.fichiers.set(copie, dep.fichiers.get('notes/nouveau.md')!);
		const id = await proposer(dep, [{ fiche: 'notes/nouveau.md' }]);
		expect((await dep.lots.enAttente())[0]).toMatchObject({ lignes: [{ fiche: 'notes/nouveau.md', id: '' }] });
		dep.fichiers.delete('notes/nouveau.md');
		expect((await lotDeFiches(dep, id)).lignes[0]).toMatchObject({ fiche: 'notes/nouveau.md', deja: false, motif: expect.stringContaining('est introuvable') });
		expect(await validerLot(dep, id, [0])).toMatchObject({ statut: 'refuse' });
		expect(dep.fichiers.has(copie)).toBe(true);
	});

	it('un lot d\'informations en attente sur une fiche que le lot de fiches supprime : retiré (`fiche_absente`)', async () => {
		const dep = memoire();
		const infos = await entretenir(dep, { action: 'proposer_lot', id: VIEUX, genre: 'confirmer', lignes: [{ ancre: 'f-0001' }], motif: 'À confirmer' });
		if (infos.statut !== 'lot_propose') throw new Error(`lot d'informations refusé : ${'motif' in infos ? infos.motif : infos.statut}`);
		const id = await proposer(dep, [{ fiche: VIEUX, redirection: 'notes/nouveau.md' }]);
		expect(await validerLot(dep, id, [0])).toMatchObject({ statut: 'valide' });
		expect(await lotsEnAttente(dep)).toEqual([]);
		const decide = (await dep.lots.decides(-1, 10)).find((l) => l.id === infos.lot);
		expect(decide?.decision).toEqual({ sort: 'fiche_absente' });
	});
});
