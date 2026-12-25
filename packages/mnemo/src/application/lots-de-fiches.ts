import { cleDeCasse, positionDeFiche } from '../domaine/chemin.ts';
import { lireConsigne } from '../domaine/consigne.ts';
import { analyserFiche, estAnomalieBloquante } from '../domaine/fiche.ts';
import type { Fiche } from '../domaine/fiche.ts';
import { estLotDeFiches } from '../domaine/lot.ts';
import type { Lot } from '../domaine/lot.ts';
import { dependancesDeLigne, ficheDeLigne } from '../domaine/lot-de-fiches.ts';
import type { LigneDeFiche, LotDeFiches } from '../domaine/lot-de-fiches.ts';
import { ecrirePortee } from '../domaine/portee.ts';
import type { TypeSource } from '../domaine/regles.ts';
import { tronquerTexte } from '../domaine/texte.ts';
import { cheminDeFiche, ecrireEtCommiter, motifCheminInvalide, varianteDeCasse } from './commun.ts';
import { motifIntouchable } from './entretien/garde.ts';
import { lireLaMemoire } from './entretien/memoire-lue.ts';
import type { MemoireLue } from './entretien/memoire-lue.ts';
import { contientUneParole } from './entretien/sources-du-fait.ts';
import { ligneASignaler, retirerFiches } from './entretien/retirer-fiches.ts';
import type { Suppression } from './entretien/retirer-fiches.ts';
import { decidesDepuisLaPrecedente, motifDuChoix, motifDuMotifDeLot, motifLotsEnAttente, refus } from './lots-communs.ts';
import type { ResultatLotPropose, ResultatValidationLot } from './lots.ts';
import type { Dependances } from './ports.ts';

/** Une fiche proposée à la suppression : son chemin, et la fiche vers laquelle réécrire les liens qui la citent (facultative). */
export type LigneDeFicheProposee = { fiche: string; redirection?: string };
/**
 * Lot de fiches à supprimer (consignes comprises) proposé par l'archiviste (`entretenir` › `proposer_lot`, genre
 * `supprimer_fiches`) : enregistré dans l'état local, jamais appliqué ici (`lots-autonomes.ts` l'applique selon les réglages).
 */
export type DemandeLotDeFiches = { action: 'proposer_lot'; genre: 'supprimer_fiches'; lignes: LigneDeFicheProposee[]; motif: string };

/**
 * Une ligne d'un lot de fiches en attente, pour la revoir. `fiche` : son chemin actuel (elle est suivie par son `id` si elle
 * a été déplacée ; le chemin de la proposition si elle n'existe plus) ; `titre` (null : absente ou sans titre), `type`
 * (null : fiche absente) ; `portee`, `niveau` : d'une consigne seulement ; `extrait` : sa synthèse, sinon le début de son corps (300 caractères au plus) ;
 * `redirection` : la fiche vers laquelle ses liens seraient réécrits (`existe` : présente dans la mémoire ; `titre` null :
 * absente ou sans titre) ; `citeePar` : nombre de fiches qui la citent ; `dependDe` : indices des lignes sans lesquelles
 * elle ne se valide pas ; `motif` : pourquoi elle ne s'appliquerait pas, même avec ces lignes (null sinon) ; `deja` :
 * aucune fiche ne porte plus son `id`, rien à appliquer.
 */
export type LigneDeFicheDetaillee = {
	indice: number;
	fiche: string;
	id: string;
	titre: string | null;
	type: string | null;
	portee: string | null;
	niveau: string | null;
	extrait: string;
	redirection: { chemin: string; titre: string | null; existe: boolean } | null;
	citeePar: number;
	dependDe: number[];
	motif: string | null;
	deja: boolean;
};
/** Un lot de fiches en attente, ses lignes détaillées sur la mémoire telle qu'elle est. */
export type LotDeFichesDetaille = Omit<LotDeFiches, 'lignes'> & { lignes: LigneDeFicheDetaillee[] };

const EXTRAIT_MAX = 300;

/**
 * La mémoire lue, ses fiches analysées, l'index id → chemin (une fiche se retrouve par son `id`) et les `id` portés par
 * plusieurs fiches (`enDouble` : ils ne désignent aucune fiche sûrement).
 */
type Situation = { memoire: MemoireLue; fiches: Map<string, Fiche>; parId: Map<string, string>; enDouble: Set<string> };

const situations = new WeakMap<MemoireLue, Situation>();
function situationDe(memoire: MemoireLue): Situation {
	const connue = situations.get(memoire);
	if (connue !== undefined) return connue;
	const fiches = new Map<string, Fiche>();
	const parId = new Map<string, string>();
	const enDouble = new Set<string>();
	for (const [chemin, texte] of memoire.textes) {
		const { fiche } = analyserFiche(chemin, texte);
		fiches.set(chemin, fiche);
		if (fiche.id === '') continue;
		if (parId.has(fiche.id)) enDouble.add(fiche.id);
		else parId.set(fiche.id, chemin);
	}
	const situation = { memoire, fiches, parId, enDouble };
	situations.set(memoire, situation);
	return situation;
}

/**
 * Où est la fiche d'une ligne : `chemin`, là où elle était si elle y porte toujours son `id`, sinon la fiche qui porte cet
 * `id` ; null si aucune (supprimée : la ligne est déjà appliquée). Une fiche sans `id` à la proposition, ou dont l'`id` est
 * porté par plusieurs fiches, ne se suit que par son chemin : absente de là, elle est `perdue` (peut-être déplacée), jamais
 * tenue pour supprimée.
 */
type Suivi = { chemin: string | null; perdue: boolean };
function suivre(ligne: LigneDeFiche, s: Situation): Suivi {
	const ici = s.fiches.get(ligne.fiche);
	if (ligne.id === '' || s.enDouble.has(ligne.id)) return ici === undefined ? { chemin: null, perdue: true } : { chemin: ligne.fiche, perdue: false };
	if (ici?.id === ligne.id) return { chemin: ligne.fiche, perdue: false };
	return { chemin: ficheDeLigne(ligne, s.parId), perdue: false };
}
const cheminActuel = (ligne: LigneDeFiche, s: Situation): string | null => suivre(ligne, s).chemin;
/** La ligne est déjà appliquée : sa fiche, suivie par son `id`, n'existe plus. */
const dejaAppliquee = (ligne: LigneDeFiche, s: Situation): boolean => {
	const suivi = suivre(ligne, s);
	return suivi.chemin === null && !suivi.perdue;
};
/** Motif d'une ligne dont la fiche ne se suit pas (sans `id` propre) et n'est plus à son chemin : le lot est à reproposer. */
const INTROUVABLE = (chemin: string): string => `${chemin} est introuvable : déplacée ou renommée ? (sans identifiant, elle ne se suit pas). Rejeter le lot et le reproposer.`;

/** Les autres fiches du dossier dont `chemin` est la fiche (`d/d.md`) ; aucune pour une fiche ordinaire. */
function fichesDuDossier(s: Situation, chemin: string): string[] {
	const dossier = positionDeFiche(chemin);
	if (dossier === chemin) return [];
	const prefixe = `${cleDeCasse(dossier)}/`;
	return [...s.memoire.textes.keys()].filter((c) => c !== chemin && cleDeCasse(c).startsWith(prefixe));
}

/**
 * Un lot vu sur la mémoire actuelle : chemin actuel de chaque ligne (null : déjà supprimée ou perdue), lignes déjà
 * appliquées (`deja`), lignes perdues (`perdues`, voir `suivre`) et dépendances entre lignes.
 */
type Etat = { actuels: (string | null)[]; deja: boolean[]; perdues: boolean[]; suppression: (i: number) => Suppression; dependDe: (i: number) => number[]; fermeture: (i: number) => number[] };

function etatDuLot(lot: LotDeFiches, s: Situation): Etat {
	const suivis = lot.lignes.map((l) => suivre(l, s));
	const actuels = suivis.map((v) => v.chemin);
	const perdues = suivis.map((v) => v.perdue);
	const deja = suivis.map((v) => v.chemin === null && !v.perdue);
	// les lignes comparées sur leurs chemins actuels ; une ligne déjà appliquée ou perdue ne compte jamais comme dépendance
	const lignes = lot.lignes.map((l, i) => ({ ...l, fiche: actuels[i] ?? l.fiche }));
	// calculées une fois par ligne : `fermeture` les reparcourt pour chaque ligne
	const dependances = new Map<number, number[]>();
	const dependDe = (i: number): number[] => {
		const connues = dependances.get(i);
		if (connues !== undefined) return [...connues];
		const calculees =
			actuels[i] === null ? [] : dependancesDeLigne(lignes, i, (c) => s.memoire.citeePar(c), (c) => fichesDuDossier(s, c)).filter((j) => actuels[j] !== null);
		dependances.set(i, calculees);
		return [...calculees];
	};
	const fermeture = (i: number): number[] => {
		const vues = new Set<number>([i]);
		const aVoir = [i];
		while (aVoir.length > 0) {
			for (const j of dependDe(aVoir.pop()!)) {
				if (vues.has(j)) continue;
				vues.add(j);
				aVoir.push(j);
			}
		}
		return [...vues].sort((a, b) => a - b);
	};
	const suppression = (i: number): Suppression => ({ chemin: actuels[i] ?? lot.lignes[i]!.fiche, redirection: lot.lignes[i]!.redirection ?? null });
	return { actuels, deja, perdues, suppression, dependDe, fermeture };
}

/** Synthèse de la fiche, sinon le début de son corps (en-tête et titres ôtés), sur une ligne, 300 caractères au plus. */
function extraitDe(texte: string, fiche: Fiche): string {
	let brut = fiche.synthese.trim();
	if (brut === '') {
		const lignes = texte.replace(/^﻿/u, '').split(/\r\n|\r|\n/u);
		let debut = 0;
		if (lignes[0]?.trim() === '---') {
			const fin = lignes.findIndex((l, i) => i > 0 && l.trim() === '---');
			debut = fin === -1 ? lignes.length : fin + 1;
		}
		brut = lignes.slice(debut).filter((l) => !/^#{1,6} /u.test(l)).join(' ');
	}
	return tronquerTexte(brut.replace(/\s+/gu, ' ').trim(), EXTRAIT_MAX);
}

const titreDe = (fiche: Fiche | undefined): string | null => (fiche === undefined || fiche.titre.trim() === '' ? null : fiche.titre);

/**
 * Enregistre un lot de fiches à supprimer proposé par l'archiviste, sans rien écrire dans la mémoire : la suppression de
 * toutes ses fiches est essayée sur la mémoire telle qu'elle est (`retirerFiches`, consignes permises) et doit passer en
 * entier ; l'`id` de chaque fiche est noté (la ligne la suit si elle est déplacée). Refusé : motif vide ou de plusieurs
 * lignes ; chemin invalide, variante de casse, fiche absente ou en double ; profil, fiche sous `profils/` ou `skills/` ;
 * fiche de dossier dont une autre fiche n'est pas dans le lot ; fiche citée par une fiche hors du lot sans redirection ;
 * redirection absente, égale à la fiche ou supprimée par le lot ; fiche visée par un autre lot de fiches en attente ;
 * `LOTS_EN_ATTENTE_MAX` lots en attente (des deux sortes). Un lot de fiches en attente dont toutes les fiches sont déjà
 * supprimées est retiré au passage (`deja_applique`).
 */
export async function proposerLotDeFiches(dep: Dependances, demande: Pick<DemandeLotDeFiches, 'lignes' | 'motif'>): Promise<ResultatLotPropose | { statut: 'refuse'; motif: string }> {
	const motif = demande.motif.trim();
	const fauteDeMotif = motifDuMotifDeLot(motif);
	if (fauteDeMotif !== null) return refus(fauteDeMotif);
	const memoire = await lireLaMemoire(dep);
	const s = situationDe(memoire);
	const lignes: LigneDeFiche[] = [];
	for (const [i, proposee] of demande.lignes.entries()) {
		const tete = `Ligne ${i + 1} : `;
		const chemin = cheminDeFiche(proposee.fiche);
		if (chemin === null) return refus(tete + motifCheminInvalide(proposee.fiche));
		if (lignes.some((l) => l.fiche === chemin)) return refus(`${tete}la fiche ${chemin} est déjà dans le lot.`);
		const variante = varianteDeCasse(memoire.textes.keys(), chemin);
		if (variante !== null) return refus(tete + variante);
		const fiche = s.fiches.get(chemin);
		if (fiche === undefined) return refus(`${tete}la fiche ${chemin} n'existe pas.`);
		// une consigne est permise ici (l'utilisateur valide) ; profil et chemins fixes restent refusés. `retirerFiches` les
		// refuse aussi plus bas, mais sans dire quelle ligne : ce contrôle-ci donne le numéro de ligne
		const intouchable = motifIntouchable(chemin, fiche.type === 'consigne' ? '' : fiche.type, [], false);
		if (intouchable !== null) return refus(tete + intouchable);
		let redirection: string | null = null;
		if (proposee.redirection !== undefined && proposee.redirection.trim() !== '') {
			redirection = cheminDeFiche(proposee.redirection.trim());
			if (redirection === null) return refus(tete + motifCheminInvalide(proposee.redirection));
		}
		// un `id` porté par plusieurs fiches ne désigne pas celle-ci sûrement : la ligne ne la suivra que par son chemin
		// (sinon, l'originale partie, elle suivrait une copie et la supprimerait)
		lignes.push({ fiche: chemin, id: s.enDouble.has(fiche.id) ? '' : fiche.id, ...(redirection === null ? {} : { redirection }) });
	}
	// le lot entier doit s'appliquer à la mémoire telle qu'elle est (citantes, dossiers, redirections)
	const essai = retirerFiches(dep, memoire, lignes.map((l) => ({ chemin: l.fiche, redirection: l.redirection ?? null })), { consignesPermises: true });
	if ('motif' in essai) return refus(essai.motif);

	const enAttente: Lot[] = [];
	for (const autre of await dep.lots.enAttente()) {
		if (estLotDeFiches(autre) && autre.lignes.every((l) => dejaAppliquee(l, s))) await dep.lots.decider(autre.id, { sort: 'deja_applique' }, dep.systeme.maintenant().getTime());
		else enAttente.push(autre);
	}
	const plein = motifLotsEnAttente(enAttente.length);
	if (plein !== null) return refus(plein);
	const visees = new Set(lignes.map((l) => l.fiche));
	for (const autre of enAttente) {
		if (!estLotDeFiches(autre)) continue;
		const commune = autre.lignes.map((l) => cheminActuel(l, s)).find((c): c is string => c !== null && visees.has(c));
		if (commune !== undefined) return refus(`Le lot ${autre.id}, en attente de l'utilisateur, vise déjà ${commune} : attendre sa décision.`);
	}
	const decides = await decidesDepuisLaPrecedente(dep, enAttente);
	const lot: LotDeFiches = { id: dep.systeme.nouvelId(), genre: 'supprimer_fiches', lignes, motif, proposeMs: dep.systeme.maintenant().getTime(), session: dep.origine?.session ?? null };
	await dep.lots.enregistrer(lot);
	return { statut: 'lot_propose', lot: lot.id, fiche: '', genre: 'supprimer_fiches', lignes: lignes.length, decides };
}

/**
 * Lignes que seul l'utilisateur valide : consigne, fiche illisible ou qui contient une information dite par la personne, et
 * toute ligne qui dépend de l'une d'elles.
 */
export async function lignesReserveesDeFiches(dep: Dependances, lot: LotDeFiches): Promise<number[]> {
	const memoire = await lireLaMemoire(dep);
	const s = situationDe(memoire);
	const etat = etatDuLot(lot, s);
	const cache = new Map<string, TypeSource>();
	const protegees = new Set<number>();
	for (const [i, chemin] of etat.actuels.entries()) {
		const fiche = chemin === null ? undefined : s.fiches.get(chemin);
		if (fiche === undefined) continue;
		const illisible = analyserFiche(fiche.chemin, memoire.textes.get(fiche.chemin)!).anomalies.some(estAnomalieBloquante);
		if (illisible || fiche.type === 'consigne' || (await contientUneParole(dep, fiche, memoire.designee, cache))) protegees.add(i);
	}
	return lot.lignes.map((_, i) => i).filter((i) => etat.fermeture(i).some((j) => protegees.has(j)));
}

/**
 * Le lot de fiches détaillé pour la revue, sur la mémoire telle qu'elle est (`memoire`) ; null si toutes ses fiches sont
 * déjà supprimées (l'appelant le retire, `deja_applique`). Une ligne perdue (fiche sans `id` propre, plus à son chemin)
 * n'est jamais `deja` : elle porte le motif `INTROUVABLE`.
 */
export function detaillerLotDeFiches(dep: Dependances, lot: LotDeFiches, memoire: MemoireLue): LotDeFichesDetaille | null {
	const s = situationDe(memoire);
	const etat = etatDuLot(lot, s);
	if (etat.deja.every(Boolean)) return null;
	const { lignes, ...reste } = lot;
	return {
		...reste,
		lignes: lignes.map((ligne, indice): LigneDeFicheDetaillee => {
			const chemin = etat.actuels[indice] ?? null;
			const redirection = ligne.redirection === undefined ? null : { chemin: ligne.redirection, titre: titreDe(s.fiches.get(ligne.redirection)), existe: s.fiches.has(ligne.redirection) };
			const vide = { indice, fiche: ligne.fiche, id: ligne.id, titre: null, type: null, portee: null, niveau: null, extrait: '', redirection, citeePar: 0, dependDe: [], motif: null };
			if (etat.perdues[indice]) return { ...vide, motif: INTROUVABLE(ligne.fiche), deja: false };
			if (chemin === null) return { ...vide, deja: true };
			const fiche = s.fiches.get(chemin)!;
			const consigne = fiche.type === 'consigne' ? lireConsigne(fiche) : null;
			// ce que la validation refuserait pour cette ligne, cochée avec toutes les lignes dont elle dépend
			const essai = retirerFiches(dep, memoire, etat.fermeture(indice).map(etat.suppression), { consignesPermises: true });
			return {
				...vide,
				fiche: chemin,
				titre: titreDe(fiche),
				type: fiche.type,
				portee: consigne === null ? null : ecrirePortee(consigne.portee),
				niveau: consigne === null ? null : consigne.niveau,
				extrait: extraitDe(memoire.textes.get(chemin)!, fiche),
				citeePar: memoire.citeePar(chemin).length,
				dependDe: etat.dependDe(indice),
				motif: 'motif' in essai ? essai.motif : null,
				deja: false,
			};
		}),
	};
}

/**
 * Valide un lot de fiches (utilisateur seulement ; appelant sous verrou) : supprime les fiches des lignes `indices`, à leur
 * chemin actuel, en un commit (`mnemo: supprime <chemin>`, ou `mnemo: supprime <n> fiches`), liens réécrits vers leur
 * redirection (`retirerFiches`, consignes permises). Pas de péremption par changement de texte : la fiche est jugée telle
 * qu'elle est. Lignes déjà appliquées (aucune fiche ne porte plus leur `id`) laissées ; toutes : lot retiré
 * (`deja_applique`). Refusé, lot gardé : choix invalide ; ligne perdue cochée (`INTROUVABLE`) ; ligne cochée sans une
 * ligne dont elle dépend (« cocher aussi ») ;
 * suppression qui ne passe plus (citante apparue sans redirection, redirection disparue…). La réindexation est à l'appelant.
 */
export async function validerLotDeFiches(dep: Dependances, lot: LotDeFiches, indices: readonly number[]): Promise<ResultatValidationLot> {
	const motifChoix = motifDuChoix(indices, lot.lignes.length);
	if (motifChoix !== null) return refus(motifChoix);
	const memoire = await lireLaMemoire(dep);
	const s = situationDe(memoire);
	const etat = etatDuLot(lot, s);
	if (etat.deja.every(Boolean)) {
		await dep.lots.decider(lot.id, { sort: 'deja_applique' }, dep.systeme.maintenant().getTime());
		return { statut: 'deja_applique', motif: 'Toutes les fiches du lot sont déjà supprimées : lot retiré, rien à écrire ni à reproposer.' };
	}
	const choisis = [...indices].sort((a, b) => a - b).filter((i) => !etat.deja[i]);
	if (choisis.length === 0) return refus('Les lignes choisies sont déjà appliquées : choisir les autres lignes, ou rejeter le lot.');
	const perdue = choisis.find((i) => etat.perdues[i]);
	if (perdue !== undefined) return refus(`Ligne ${perdue + 1} : ${INTROUVABLE(lot.lignes[perdue]!.fiche)}`);
	const nom = (i: number): string => `« ${titreDe(s.fiches.get(etat.actuels[i]!)) ?? etat.actuels[i]!} »`;
	for (const i of choisis) {
		const manquantes = etat.dependDe(i).filter((j) => !choisis.includes(j));
		if (manquantes.length > 0) return refus(`Ligne ${i + 1} (${nom(i)}) : cocher aussi ${manquantes.map(nom).join(', ')}, sans qui elle ne se supprime pas.`);
	}
	const retrait = retirerFiches(dep, memoire, choisis.map(etat.suppression), { consignesPermises: true });
	if ('motif' in retrait) return refus(retrait.motif);

	const n = retrait.supprimees.length;
	const commit = await ecrireEtCommiter(dep, retrait.aEcrire, n === 1 ? `mnemo: supprime ${retrait.supprimees[0]!}` : `mnemo: supprime ${n} fiches`, retrait.supprimees);
	const note = await dep.lots.decider(lot.id, { sort: 'valide', lignes: choisis, commit }, dep.systeme.maintenant().getTime());
	const avertissements = [
		...(retrait.aSignaler.length > 0 ? [ligneASignaler(retrait.aSignaler)] : []),
		...(note ? [] : [`Le lot ${lot.id} a été décidé ailleurs pendant sa validation : ses fiches sont pourtant supprimées (commit ${commit}).`]),
	];
	return { statut: 'valide', lot: lot.id, fiche: '', commit, lignes: choisis, changements: retrait.changements, ...(avertissements.length > 0 ? { avertissements } : {}) };
}
