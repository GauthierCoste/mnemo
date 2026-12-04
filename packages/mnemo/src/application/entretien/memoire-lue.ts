import { normaliserCible } from '../../domaine/elements.ts';
import { analyserFiche, lireFiche } from '../../domaine/fiche.ts';
import { liensEcrits } from '../../domaine/liens-ecrits.ts';
import { aujourdhui, texteDeFiche } from '../commun.ts';
import { resolveurDeLiens } from '../liens.ts';
import type { FicheNommee } from '../liens.ts';
import type { Dependances } from '../ports.ts';

/**
 * Toutes les fiches de la mémoire, lues une fois avant un entretien, et la résolution de leurs liens comme le graphe la
 * fait (chemin, nom de fichier unique, titre, alias) : un lien écrit par le titre d'une fiche la désigne aussi.
 */
export type MemoireLue = {
	textes: ReadonlyMap<string, string>;
	/** Fiche désignée par la cible d'un lien telle qu'écrite (sans `#…` ni `|…`), ou null : absente, ambiguë, hors mémoire. */
	designee(cible: string): string | null;
	/** Fiches, autres que `chemin`, dont un lien (hors blocs de code) désigne `chemin`, dans l'ordre des chemins. */
	citeePar(chemin: string): string[];
};

export async function lireLaMemoire(dep: Dependances): Promise<MemoireLue> {
	const textes = new Map<string, string>();
	for (const chemin of await dep.coffre.toutesLesFiches()) {
		const texte = await dep.coffre.lire(chemin);
		if (texte !== null) textes.set(chemin, texte);
	}
	return memoireDe(textes);
}

/** Ce qu'un texte donne une fois lu : le nom de sa fiche (titre, alias) et ses liens écrits (lus au premier besoin). */
type Analyse = { texte: string; nommee: FicheNommee; liens: { cible: string; suite: string }[] | null };

/** Les analyses de chaque mémoire, par chemin : une mémoire suivante les reprend pour les textes inchangés. */
const analysesDe = new WeakMap<MemoireLue, ReadonlyMap<string, Analyse>>();

const liensDe = (analyse: Analyse): { cible: string; suite: string }[] => (analyse.liens ??= liensEcrits(analyse.texte));

/**
 * La mémoire faite de ces textes (chemin → texte), sans lire le disque : sert aussi à suivre un état en mémoire qui
 * évolue (des fiches retirées, des liens réécrits) avant de l'écrire. `precedente` : une mémoire déjà faite dont les
 * textes inchangés ne sont pas relus (seuls les textes changés le sont ; la résolution des liens est refaite). Les fiches
 * qui citent chacune sont indexées une fois, au premier `citeePar`, sur les textes de ce moment.
 */
export function memoireDe(textes: ReadonlyMap<string, string>, precedente?: MemoireLue): MemoireLue {
	const anciennes = precedente === undefined ? undefined : analysesDe.get(precedente);
	const analyses = new Map<string, Analyse>();
	for (const [chemin, texte] of textes) analyses.set(chemin, analyseDe(chemin, texte, anciennes));
	const resoudre = resolveurDeLiens([...analyses.values()].map((a) => a.nommee));
	const designee = (cible: string): string | null => {
		const vers = normaliserCible(cible);
		return vers === null ? null : resoudre(vers);
	};
	let citantes: Map<string, string[]> | null = null;
	const index = (): Map<string, string[]> => {
		const parCible = new Map<string, Set<string>>();
		for (const [autre, texte] of textes) {
			const connue = analyses.get(autre);
			for (const lien of connue !== undefined && connue.texte === texte ? liensDe(connue) : liensEcrits(texte)) {
				const visee = designee(lien.cible);
				if (visee === null || visee === autre) continue;
				const ensemble = parCible.get(visee) ?? new Set<string>();
				ensemble.add(autre);
				parCible.set(visee, ensemble);
			}
		}
		return new Map([...parCible].map(([visee, ensemble]) => [visee, [...ensemble].sort()]));
	};
	const memoire: MemoireLue = {
		textes,
		designee,
		citeePar: (chemin) => [...((citantes ??= index()).get(chemin) ?? [])],
	};
	analysesDe.set(memoire, analyses);
	return memoire;
}

/** L'analyse de `texte`, reprise de `connues` si le texte n'a pas changé. */
function analyseDe(chemin: string, texte: string, connues: ReadonlyMap<string, Analyse> | undefined): Analyse {
	const connue = connues?.get(chemin);
	if (connue !== undefined && connue.texte === texte) return connue;
	const { fiche } = analyserFiche(chemin, texte);
	return { texte, nommee: { chemin, titre: fiche.titre, alias: fiche.alias }, liens: null };
}

/**
 * Retire de la fiche `chemin`, dont des liens viennent d'être réécrits, les relations qui la désignent elle-même (une
 * relation vers la fiche supprimée ou absorbée, redirigée vers elle) et les doublons (même verbe vers la même fiche, la
 * première gardée : `lié à [[a]]` et `lié à [[b]]`, `a` redirigée vers `b`) ; texte inchangé si aucune, ou si la fiche est
 * illisible.
 */
export function relationsAssainies(dep: Dependances, memoire: MemoireLue, chemin: string, texte: string): string {
	let fiche;
	try {
		fiche = lireFiche(chemin, texte);
	} catch {
		return texte;
	}
	const vues = new Set<string>();
	const gardees = fiche.relations.filter((r) => {
		if (!('verbe' in r)) return true;
		const visee = memoire.designee(r.cible.split(/[#|]/u)[0]!);
		if (visee === chemin) return false;
		const cle = `${r.verbe}\u0000${visee ?? r.cible}`;
		if (vues.has(cle)) return false;
		vues.add(cle);
		return true;
	});
	if (gardees.length === fiche.relations.length) return texte;
	fiche.relations = gardees;
	fiche.updated = aujourdhui(dep);
	return texteDeFiche(dep, fiche);
}
