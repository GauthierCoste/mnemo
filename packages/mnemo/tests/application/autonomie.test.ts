import { describe, expect, it } from 'vitest';
import { entretenir } from '../../src/application/entretenir.ts';
import type { DemandeEntretien } from '../../src/application/entretenir.ts';
import { presenterLotApplique, suiteAConfirmer } from '../../src/application/presenter.ts';
import { proposer } from '../../src/application/proposer.ts';
import type { Demande } from '../../src/application/proposer.ts';
import { lireConsigne } from '../../src/domaine/consigne.ts';
import { lireFiche } from '../../src/domaine/fiche.ts';
import { lireModificationProposee } from '../../src/domaine/modification.ts';
import type { Reglages } from '../../src/domaine/reglages.ts';
import { AUTONOME, avecReglages, DEMANDER, SIMPLIFIEE } from '../aides/autonomie.ts';
import { fauxPorts } from '../aides/faux-ports.ts';
import { faitDe, fiche, remplir } from '../aides/memoire-lots.ts';

const ACME = 'clients/acme.md';
const P = 'projets/p.md';
const CONSIGNE = 'consignes/env.md';
const PROFIL = 'profils/travail/travail.md';
const session = { ref: 'session 11111111', type: 'session' as const };
const utilisateur = { ref: 'dit en séance', type: 'utilisateur' as const };
const AUTONOMES: [string, Reglages][] = [['réglage éteint', AUTONOME], ['version simplifiée', SIMPLIFIEE]];

function memoire(reglages: Reglages) {
	const dep = avecReglages(fauxPorts(), reglages);
	remplir(dep);
	dep.fichiers.set(P, fiche('sujet', 'P', '\n## Informations\n- Livraison en mars | declare | src: utilisateur | appris 2026-11-01 ^f-0001\n- Réunion le lundi | declare | src: session 2 | appris 2026-11-01 ^f-0002\n- Budget de 10 k€ | declare | src: [[sources/c]] | appris 2026-11-01 ^f-0003\n'));
	dep.fichiers.set('sources/c.md', fiche('source', 'Contrat', '', 'type_source: contrat\n'));
	dep.fichiers.set(CONSIGNE, '---\nid: C1\ntype: consigne\nupdated: 2026-11-01\nportee: globale\nniveau: rappelee\nrepetitions: []\n---\n# Env\n\nNe touche jamais aux .env.\n');
	dep.fichiers.set(PROFIL, '---\nid: P1\ntype: profil\nupdated: 2026-11-01\n---\n# Profil travail\n\nMa consigne.\n');
	return dep;
}
type Memoire = ReturnType<typeof memoire>;

const fait = (surcharge: Record<string, unknown>): Demande => ({ genre: 'fait', fiche: P, texte: 'Une information', nature: 'declare', source: session, apresProches: true, ...surcharge }) as Demande;
const faitP = (dep: Memoire, ancre: string) => faitDe(dep.fichiers.get(P)!, ancre);
const lot = (genre: string, lignes: unknown[], id: string | null = ACME): DemandeEntretien => ({ action: 'proposer_lot', ...(id === null ? {} : { id }), genre, lignes, motif: 'Ménage' }) as DemandeEntretien;

describe('information d\'un agent', () => {
	const SENSIBLES: [string, Record<string, unknown>][] = [
		['déduite', { nature: 'infere' }],
		['catégorie à enjeu', { categorie: 'montant', texte: 'Prix de 3 k€' }],
	];
	it.each(SENSIBLES)('%s : à confirmer, ou écrite et utilisable', async (_nom, surcharge) => {
		expect(await proposer(memoire(DEMANDER), fait(surcharge))).toMatchObject({ statut: 'ecrit', aConfirmer: true });
		for (const [, reglages] of AUTONOMES) expect(await proposer(memoire(reglages), fait(surcharge))).toMatchObject({ statut: 'ecrit', aConfirmer: false });
	});

	it('type de fiche à confirmer : à confirmer, ou écrite et utilisable', async () => {
		const avecType = (r: Reglages): Reglages => ({ ...r, archiviste: { ...r.archiviste, typesAConfirmer: ['sujet'] } });
		expect(await proposer(memoire(avecType(DEMANDER)), fait({}))).toMatchObject({ aConfirmer: true });
		expect(await proposer(memoire(avecType(AUTONOME)), fait({}))).toMatchObject({ aConfirmer: false });
	});

	it.each([['demander', DEMANDER], ...AUTONOMES])('contredit une information dite par la personne (%s) : à confirmer, rien n\'est barré', async (_nom, reglages) => {
		const dep = memoire(reglages);
		expect(await proposer(dep, fait({ texte: 'Livraison en mai', remplace: 'f-0001' }))).toMatchObject({ statut: 'ecrit', aConfirmer: true, ancre: 'f-0004' });
		expect(faitP(dep, 'f-0001')!.barre).toBe(false);
		expect(faitP(dep, 'f-0004')!.contredit).toBe('f-0001');
	});

	it('contredit une autre information, plus fiable : à confirmer, ou remplacée et l\'ancienne barrée', async () => {
		const demande = fait({ texte: 'Budget de 12 k€', remplace: 'f-0003' });
		const attente = memoire(DEMANDER);
		expect(await proposer(attente, demande)).toMatchObject({ aConfirmer: true });
		expect(faitP(attente, 'f-0003')!.barre).toBe(false);
		for (const [, reglages] of AUTONOMES) {
			const dep = memoire(reglages);
			expect(await proposer(dep, demande)).toMatchObject({ aConfirmer: false });
			expect(faitP(dep, 'f-0003')).toMatchObject({ barre: true, invalidePar: 'f-0004' });
			expect(faitP(dep, 'f-0004')!.contredit).toBeUndefined();
		}
	});

	it('autonome : un contrat aussi fiable que la personne ne la remplace pas ; la personne se corrige elle-même', async () => {
		const dep = memoire(AUTONOME);
		expect(await proposer(dep, fait({ texte: 'Livraison en juin', remplace: 'f-0001', source: { ref: '[[sources/c]]', type: 'contrat' } }))).toMatchObject({ aConfirmer: true });
		expect(faitP(dep, 'f-0001')!.barre).toBe(false);
		expect(await proposer(dep, fait({ texte: 'Livraison en avril', remplace: 'f-0001', source: utilisateur }))).toMatchObject({ aConfirmer: false });
		expect(faitP(dep, 'f-0001')!.barre).toBe(true);
	});

	it('une information corroborée par la personne est dite par elle', async () => {
		const dep = memoire(AUTONOME);
		dep.fichiers.set(P, dep.fichiers.get(P)!.replace('^f-0002\n', '^f-0002\n  + src: utilisateur | corroboré 2026-11-10\n'));
		expect(await proposer(dep, fait({ texte: 'Réunion le mardi', remplace: 'f-0002' }))).toMatchObject({ aConfirmer: true });
	});

	it('réponse de la personne : la même information, source utilisateur, confirme ce qui attendait (autonome seulement)', async () => {
		const contradiction = fait({ texte: 'Livraison en mai', remplace: 'f-0001' });
		const reponse = fait({ texte: 'Livraison en mai', source: utilisateur, apresProches: undefined });
		const dep = memoire(AUTONOME);
		await proposer(dep, contradiction);
		expect(await proposer(dep, reponse)).toMatchObject({ statut: 'ecrit', ancre: 'f-0004', aConfirmer: false });
		expect(faitP(dep, 'f-0001')).toMatchObject({ barre: true, invalidePar: 'f-0004' });
		const attente = memoire(DEMANDER);
		await proposer(attente, contradiction);
		expect(await proposer(attente, reponse)).toMatchObject({ statut: 'doublon' });
		expect(faitP(attente, 'f-0004')!.aConfirmer).toBe(true);
	});
});

describe('parole de la personne', () => {
	const fusion = lot('fusionner', [{ garder: 'f-0002', absorber: ['f-0001'] }], P);

	it('fusion qui absorbe une information de la personne : attend, sauf si l\'énoncé gardé est le même', async () => {
		const dep = memoire(AUTONOME);
		expect(await entretenir(dep, fusion)).toMatchObject({ statut: 'lot_propose' });
		expect(faitP(dep, 'f-0001')).toBeDefined();
		const repetee = memoire(AUTONOME);
		repetee.fichiers.set(P, repetee.fichiers.get(P)!.replace('Réunion le lundi', 'Livraison en mars'));
		expect(await entretenir(repetee, fusion)).toMatchObject({ statut: 'lot_applique', lignes: 1, enAttente: null });
	});

	it('supprimer directement une fiche qui en contient : refusé en autonome, permis sinon ; fusionner des fiches la garde', async () => {
		for (const [, reglages] of AUTONOMES) {
			const dep = memoire(reglages);
			expect(await entretenir(dep, { action: 'supprimer', id: P })).toMatchObject({ statut: 'refuse', motif: expect.stringContaining('supprimer_fiches') });
			expect(dep.fichiers.has(P)).toBe(true);
			expect(await entretenir(dep, { action: 'supprimer', id: 'clients/lyon.md' })).toMatchObject({ statut: 'ecrit' });
			expect(await entretenir(dep, { action: 'fusionner', id: P, dans: 'sources/n.md' })).toMatchObject({ statut: 'ecrit' });
			expect(dep.fichiers.get('sources/n.md')).toContain('Livraison en mars | declare | src: utilisateur');
		}
		expect(await entretenir(memoire(DEMANDER), { action: 'supprimer', id: P })).toMatchObject({ statut: 'ecrit' });
	});

	it('remplacer une contradiction en attente ne la lève pas, sauf par la personne ; mode « demander » inchangé', async () => {
		const contradiction = fait({ texte: 'Livraison en juin', remplace: 'f-0001' });
		const suite = (source: unknown) => fait({ texte: 'Livraison en juillet', remplace: 'f-0004', source });
		const dep = memoire(AUTONOME);
		await proposer(dep, contradiction);
		expect(await proposer(dep, suite(session))).toMatchObject({ aConfirmer: true });
		expect(faitP(dep, 'f-0005')).toMatchObject({ aConfirmer: true, contredit: 'f-0001' });
		expect([faitP(dep, 'f-0001')!.barre, faitP(dep, 'f-0004')!.barre]).toEqual([false, true]);

		const parLaPersonne = memoire(AUTONOME);
		await proposer(parLaPersonne, contradiction);
		expect(await proposer(parLaPersonne, suite(utilisateur))).toMatchObject({ aConfirmer: false });
		expect(faitP(parLaPersonne, 'f-0005')!.contredit).toBeUndefined();

		const attente = memoire(DEMANDER);
		await proposer(attente, contradiction);
		expect(await proposer(attente, suite(session))).toMatchObject({ aConfirmer: false });
		expect(faitP(attente, 'f-0005')!.contredit).toBeUndefined();
	});

	it('une information sans source, écrite à la main, est dite par la personne', async () => {
		const dep = memoire(AUTONOME);
		dep.fichiers.set(P, dep.fichiers.get(P)!.replace(' | src: session 2', ''));
		expect(await entretenir(dep, lot('supprimer', [{ ancre: 'f-0002' }], P))).toMatchObject({ statut: 'lot_propose' });
		expect(await proposer(dep, fait({ texte: 'Réunion le mardi', remplace: 'f-0002' }))).toMatchObject({ aConfirmer: true });
	});
});

describe('lots', () => {
	const APPLIQUES: [string, DemandeEntretien][] = [
		['fusionner', lot('fusionner', [{ garder: 'f-0001', absorber: ['f-0002'] }])],
		['confirmer', lot('confirmer', [{ ancre: 'f-0005' }])],
		['supprimer sans la personne', lot('supprimer', [{ ancre: 'f-0005' }])],
		['supprimer une fiche sans la personne', lot('supprimer_fiches', [{ fiche: 'clients/lyon.md' }], null)],
	];
	it.each(APPLIQUES)('%s : attend, ou appliqué tout de suite', async (_nom, demande) => {
		const attente = memoire(DEMANDER);
		expect(await entretenir(attente, demande)).toMatchObject({ statut: 'lot_propose' });
		expect(attente.commits).toEqual([]);
		for (const [, reglages] of AUTONOMES) {
			const dep = memoire(reglages);
			expect(await entretenir(dep, demande)).toMatchObject({ statut: 'lot_applique', lignes: 1, enAttente: null });
			expect(dep.commits).toHaveLength(1);
			expect(await dep.lots.enAttente()).toEqual([]);
		}
	});

	const RESERVES: [string, DemandeEntretien][] = [
		['supprimer une information de la personne', lot('supprimer', [{ ancre: 'f-0001' }], P)],
		['supprimer une fiche qui en contient', lot('supprimer_fiches', [{ fiche: P }], null)],
		['supprimer une consigne', lot('supprimer_fiches', [{ fiche: CONSIGNE }], null)],
		['confirmer ce qui contredit la personne', lot('confirmer', [{ ancre: 'f-0006' }])],
	];
	it.each(RESERVES)('%s : attend dans les deux modes', async (_nom, demande) => {
		for (const reglages of [DEMANDER, AUTONOME, SIMPLIFIEE]) {
			const dep = memoire(reglages);
			const avant = new Map(dep.fichiers);
			expect(await entretenir(dep, demande)).toMatchObject({ statut: 'lot_propose' });
			expect(dep.fichiers).toEqual(avant);
			expect(await dep.lots.enAttente()).toHaveLength(1);
		}
	});

	it('lot mixte : les lignes libres sont appliquées, les autres attendent dans un lot à elles', async () => {
		const dep = memoire(AUTONOME);
		const r = await entretenir(dep, lot('supprimer', [{ ancre: 'f-0001' }, { ancre: 'f-0002' }], P));
		if (r.statut !== 'lot_applique') throw new Error(r.statut);
		expect(r).toMatchObject({ lignes: 1, enAttente: { lignes: 1 } });
		expect(faitP(dep, 'f-0002')).toBeUndefined();
		expect(await dep.lots.enAttente()).toMatchObject([{ id: r.enAttente!.lot, lignes: [{ ancre: 'f-0001' }] }]);
		const texte = presenterLotApplique(r);
		expect(texte).toContain(`commit ${r.commit}`);
		expect(texte).toContain(`Lot ${r.enAttente!.lot} en attente`);
		expect(texte).toContain('Pose-lui la question dans cette session');
	});

	it('lot de fiches : une fiche citée par une fiche réservée attend avec elle', async () => {
		const dep = memoire(AUTONOME);
		dep.fichiers.set('notes/a.md', fiche('sujet', 'Note libre', '\nTexte.\n'));
		dep.fichiers.set('notes/b.md', fiche('sujet', 'Autre note', '\nTexte.\n'));
		dep.fichiers.set(P, `${dep.fichiers.get(P)!}\n## Suite\nVoir [[notes/a]].\n`);
		const r = await entretenir(dep, lot('supprimer_fiches', [{ fiche: P }, { fiche: 'notes/a.md' }, { fiche: 'notes/b.md' }], null));
		expect(r).toMatchObject({ statut: 'lot_applique', lignes: 1, enAttente: { lignes: 2 } });
		expect([P, 'notes/a.md', 'notes/b.md'].map((c) => dep.fichiers.has(c))).toEqual([true, true, false]);
	});
});

describe('consignes et profils', () => {
	const niveau = (source: unknown): Demande => ({ genre: 'niveau', fiche: CONSIGNE, niveau: 'toujours', source }) as Demande;
	const modification = (fichier: string, source: unknown): Demande => ({ genre: 'modification', fiche: fichier, synthese: 'Nouveau texte.', source }) as Demande;
	const consigne = (dep: Memoire) => lireConsigne(lireFiche(CONSIGNE, dep.fichiers.get(CONSIGNE)!));

	it('dit par la personne : proposé, ou appliqué', async () => {
		const attente = memoire(DEMANDER);
		expect(await proposer(attente, niveau(utilisateur))).toMatchObject({ aConfirmer: true });
		expect(await proposer(attente, modification(CONSIGNE, utilisateur))).toMatchObject({ aConfirmer: true });
		expect(consigne(attente)).toMatchObject({ niveau: 'rappelee', texte: 'Ne touche jamais aux .env.' });
		for (const [, reglages] of AUTONOMES) {
			const dep = memoire(reglages);
			expect(await proposer(dep, niveau(utilisateur))).toMatchObject({ aConfirmer: false });
			expect(await proposer(dep, modification(CONSIGNE, utilisateur))).toMatchObject({ aConfirmer: false });
			expect(consigne(dep)).toMatchObject({ niveau: 'toujours', texte: 'Nouveau texte.' });
		}
	});

	it.each([['demander', DEMANDER], ...AUTONOMES])('venu d\'une session, ou modification de profil : proposé (%s) ; un document est refusé', async (_nom, reglages) => {
		const dep = memoire(reglages);
		expect(await proposer(dep, niveau(session))).toMatchObject({ aConfirmer: true });
		expect(await proposer(dep, modification(CONSIGNE, session))).toMatchObject({ aConfirmer: true });
		expect(consigne(dep)).toMatchObject({ niveau: 'rappelee', texte: 'Ne touche jamais aux .env.' });
		expect(await proposer(dep, modification(PROFIL, utilisateur))).toMatchObject({ aConfirmer: true });
		const profil = lireFiche(PROFIL, dep.fichiers.get(PROFIL)!);
		expect(profil.synthese).toBe('Ma consigne.');
		expect(lireModificationProposee(profil.donnees)).toBeDefined();
		expect(await proposer(dep, modification(CONSIGNE, { ref: '[[sources/c]]', type: 'contrat' }))).toMatchObject({ statut: 'refuse' });
	});

	it.each([['demander', DEMANDER, true], ['autonome', AUTONOME, false]])('modification appliquée par la personne : la proposition en attente est retirée (%s)', async (_nom, reglages, directement) => {
		const dep = memoire(reglages);
		await proposer(dep, modification(CONSIGNE, session));
		const recente = { genre: 'modification', fiche: CONSIGNE, synthese: 'Texte plus récent.', source: utilisateur } as Demande;
		expect(await proposer(dep, recente, { appliquerDirectement: directement })).toMatchObject({ aConfirmer: false });
		expect(lireModificationProposee(lireFiche(CONSIGNE, dep.fichiers.get(CONSIGNE)!).donnees)).toBeUndefined();
		expect(consigne(dep)).toMatchObject({ texte: 'Texte plus récent.' });
	});

	it('modification d\'un autre champ par la personne : la proposition en attente reste', async () => {
		const dep = memoire(DEMANDER);
		await proposer(dep, modification(CONSIGNE, session));
		const alias = { genre: 'modification', fiche: CONSIGNE, alias: ['autre nom'], source: utilisateur } as Demande;
		expect(await proposer(dep, alias, { appliquerDirectement: true })).toMatchObject({ statut: 'ecrit', aConfirmer: false });
		expect(lireModificationProposee(lireFiche(CONSIGNE, dep.fichiers.get(CONSIGNE)!).donnees)).toBeDefined();
	});

	it('un agent ne tranche jamais : décision et rejet de proposition refusés même autonome', async () => {
		const dep = memoire(AUTONOME);
		expect(await proposer(dep, { genre: 'supprimer', fiche: P, ancre: 'f-0002' })).toMatchObject({ statut: 'refuse' });
		await proposer(dep, niveau(session));
		expect(await proposer(dep, { genre: 'niveau', fiche: CONSIGNE, retirerProposition: true, source: utilisateur })).toMatchObject({ statut: 'refuse' });
	});
});

describe('suite donnée à l\'agent', () => {
	const ecrit = (aConfirmer: boolean, f = P) => ({ statut: 'ecrit' as const, fiche: f, aConfirmer, commit: 'abc' });
	it('question à poser dans la session quand l\'écriture attend, selon le mode', () => {
		expect(suiteAConfirmer(ecrit(false), true)).toBe('');
		expect(suiteAConfirmer(ecrit(true), true)).toContain('source de type `utilisateur`');
		expect(suiteAConfirmer(ecrit(true), false)).toContain('il confirme dans Mnemo');
		expect(suiteAConfirmer(ecrit(true, PROFIL), true)).toContain('il confirme dans Mnemo');
	});
});
