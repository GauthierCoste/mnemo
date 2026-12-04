import { MOTIF_MAX_LOT } from '../domaine/lot.ts';
import type { Lot, LotDecide } from '../domaine/lot.ts';
import type { Dependances } from './ports.ts';

// Règles communes aux deux sortes de lots (informations d'une fiche, fiches à supprimer) : motif, limite, choix des lignes, lots décidés rendus.

/** Lots décidés rendus à l'archiviste avec sa nouvelle proposition. */
const DECIDES_RENDUS = 20;
/** Lots en attente de l'utilisateur, au plus (les deux sortes comptées ensemble) : au-delà, une proposition est refusée (qu'il décide d'abord). */
export const LOTS_EN_ATTENTE_MAX = 50;

export const refus = (motif: string) => ({ statut: 'refuse' as const, motif });

/** Motif de refus du motif d'un lot (déjà rogné) : vide, trop long ou de plusieurs lignes ; null s'il convient. */
export function motifDuMotifDeLot(motif: string): string | null {
	if (motif === '') return 'Le motif est vide : dis en une ligne pourquoi ce lot (« 11 doublons de la réunion du 3 »).';
	if (motif.length > MOTIF_MAX_LOT || /[\r\n]/u.test(motif)) return `Le motif tient sur une ligne de ${MOTIF_MAX_LOT} caractères au plus.`;
	return null;
}

/** Motif de refus quand `enAttente` lots attendent déjà l'utilisateur (`LOTS_EN_ATTENTE_MAX` atteint), sinon null. */
export function motifLotsEnAttente(enAttente: number): string | null {
	return enAttente >= LOTS_EN_ATTENTE_MAX ? `${enAttente} lots attendent déjà l'utilisateur (${LOTS_EN_ATTENTE_MAX} au plus) : les lui signaler, et proposer la suite après ses décisions.` : null;
}

/**
 * Lots décidés depuis la proposition précédente (la plus récente des lots `enAttente` et des lots décidés), les plus
 * récents d'abord, `DECIDES_RENDUS` au plus : à lire avant d'enregistrer la nouvelle proposition.
 */
export async function decidesDepuisLaPrecedente(dep: Dependances, enAttente: readonly Lot[]): Promise<LotDecide[]> {
	const decidesTous = await dep.lots.decides(-1, 200);
	const precedente = Math.max(-1, ...enAttente.map((l) => l.proposeMs), ...decidesTous.map((l) => l.proposeMs));
	return decidesTous.filter((l) => l.decideMs >= precedente).slice(0, DECIDES_RENDUS);
}

/** Motif d'un choix de lignes invalide (vide, en double, hors du lot, non entier), sinon null. */
export function motifDuChoix(indices: readonly number[], nombre: number): string | null {
	if (indices.length === 0) return 'Aucune ligne choisie : cocher au moins une ligne, ou rejeter le lot.';
	if (new Set(indices).size !== indices.length) return 'Une ligne est choisie deux fois.';
	const hors = indices.find((i) => !Number.isInteger(i) || i < 0 || i >= nombre);
	return hors === undefined ? null : `Ligne ${String(hors)} : hors du lot (indices de 0 à ${nombre - 1}).`;
}
