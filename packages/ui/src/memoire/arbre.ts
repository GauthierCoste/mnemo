/**
 * Arbre des fiches de Mémoire › Fichiers : lignes à afficher, dossiers ouverts et filtre
 * appliqués (un filtre ouvre tous les dossiers de ses résultats). Dans chaque dossier : sa fiche `dossier` (même nom que lui) en tête, puis ses sous-dossiers, puis ses autres
 * fiches, par ordre alphabétique ; les fiches de la racine viennent après les dossiers.
 */
import type { FicheGraphe } from '@mnemo/contrat';
import { plier } from '@mnemo/commun';

export type NoeudArbre =
	/** `nombre` : fiches retenues du dossier, sous-dossiers compris (ce qu'il cache, fermé). */
	| { genre: 'dossier'; cle: string; nom: string; profondeur: number; ouvert: boolean; nombre: number }
	/** `branche` : dossier de premier niveau de la fiche ('' = racine), qui donne sa couleur. */
	| { genre: 'fiche'; chemin: string; titre: string; profondeur: number; branche: string };

/** Clé unique d'une ligne : un dossier et une fiche peuvent avoir le même chemin. */
export const cleDeLigne = (l: NoeudArbre): string => (l.genre === 'dossier' ? `d:${l.cle}` : cleDeFiche(l.chemin));
export const cleDeFiche = (chemin: string): string => `f:${chemin}`;

const comparer = (a: string, b: string) => a.localeCompare(b, 'fr');

type Dossier = { nom: string; cle: string; dossiers: Map<string, Dossier>; fiches: FicheGraphe[] };

const dossierDe = (fiche: FicheGraphe) => fiche.chemin.split('/').slice(0, -1);

/** Clés des dossiers qui contiennent la fiche `chemin`, du premier niveau au plus profond (« projets », « projets/erp »…). */
export function dossiersDe(chemin: string): string[] {
	const morceaux = chemin.split('/').slice(0, -1);
	return morceaux.map((_, i) => morceaux.slice(0, i + 1).join('/'));
}
const nomDeFichier = (fiche: FicheGraphe) => (fiche.chemin.split('/').pop() ?? '').replace(/\.md$/, '');

/** Rang de chaque ligne parmi celles de son dossier, et leur nombre : l'arbre n'affiche qu'une partie des lignes à la fois. */
export function placesDesLignes(lignes: readonly NoeudArbre[]): Map<string, { rang: number; total: number }> {
	const places = new Map<string, { rang: number; total: number }>();
	const fratries: string[][] = [];
	const clore = (profondeur: number) => {
		for (const cles of fratries.splice(profondeur)) cles.forEach((cle, i) => places.set(cle, { rang: i + 1, total: cles.length }));
	};
	for (const l of lignes) {
		clore(l.profondeur + 1);
		(fratries[l.profondeur] ??= []).push(cleDeLigne(l));
	}
	clore(0);
	return places;
}

export function lignesArbre(fiches: FicheGraphe[], filtre: string, ouverts: ReadonlySet<string>): NoeudArbre[] {
	const q = plier(filtre.trim());
	const retenues = q ? fiches.filter((f) => plier(f.titre).includes(q) || f.alias.some((a) => plier(a).includes(q))) : fiches;

	const racine: Dossier = { nom: '', cle: '', dossiers: new Map(), fiches: [] };
	for (const fiche of retenues) {
		let courant = racine;
		for (const nom of dossierDe(fiche)) {
			let suivant = courant.dossiers.get(nom);
			if (!suivant) {
				suivant = { nom, cle: courant.cle ? `${courant.cle}/${nom}` : nom, dossiers: new Map(), fiches: [] };
				courant.dossiers.set(nom, suivant);
			}
			courant = suivant;
		}
		courant.fiches.push(fiche);
	}

	const lignes: NoeudArbre[] = [];
	const fiche = (f: FicheGraphe, profondeur: number) =>
		lignes.push({ genre: 'fiche', chemin: f.chemin, titre: f.titre, profondeur, branche: dossierDe(f)[0] ?? '' });
	const compter = (d: Dossier): number => d.fiches.length + [...d.dossiers.values()].reduce((n, x) => n + compter(x), 0);
	const parcourir = (d: Dossier, profondeur: number) => {
		const enTete = d.fiches.filter((f) => d.nom !== '' && nomDeFichier(f) === d.nom);
		for (const f of enTete) fiche(f, profondeur);
		for (const sous of [...d.dossiers.values()].sort((a, b) => comparer(a.nom, b.nom))) {
			const ouvert = q !== '' || ouverts.has(sous.cle);
			lignes.push({ genre: 'dossier', cle: sous.cle, nom: sous.nom, profondeur, ouvert, nombre: compter(sous) });
			if (ouvert) parcourir(sous, profondeur + 1);
		}
		for (const f of d.fiches.filter((x) => !enTete.includes(x)).sort((a, b) => comparer(a.titre, b.titre))) fiche(f, profondeur);
	};
	parcourir(racine, 0);
	return lignes;
}
