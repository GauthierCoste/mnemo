import { analyserFiche, lireFiche } from '../../domaine/fiche.ts';
import { aliasGarde, reecrireLiens, sansMd } from '../../domaine/liens-ecrits.ts';
import { originesImportees, verserOrigines } from '../../domaine/origines-importees.ts';
import { aujourdhui, avecIdentifiant, cheminDeFiche, motifCheminInvalide, texteDeFiche, varianteDeCasse } from '../commun.ts';
import type { Dependances } from '../ports.ts';
import { motifIntouchable, reecrituresASignaler } from './garde.ts';
import { memoireDe, relationsAssainies } from './memoire-lue.ts';
import type { MemoireLue } from './memoire-lue.ts';

/** Une fiche à retirer ; `redirection` : fiche vers laquelle ses liens entrants sont réécrits, ou null. */
export type Suppression = { chemin: string; redirection: string | null };
/**
 * Ce qu'une suite de suppressions écrirait : fiches réécrites, fiches supprimées, résumé, réécritures à signaler
 * (consignes, profils, chemins fixes dont des liens sont réécrits : `ligneASignaler`, hors de `changements`).
 */
export type FichesRetirees = { aEcrire: { chemin: string; texte: string }[]; supprimees: string[]; changements: string[]; aSignaler: string[] };
/** Suite refusée, rien n'est retenu ; `citeePar` : fiches qui citent encore une fiche retirée sans redirection. */
export type RefusDeRetrait = { motif: string; citeePar?: string[] };

const LISTE_MAX = 20;
/** Les chemins séparés par des virgules, 20 au plus, puis « et n autres ». */
export const liste = (chemins: string[]): string =>
	chemins.length <= LISTE_MAX ? chemins.join(', ') : `${chemins.slice(0, LISTE_MAX).join(', ')} et ${chemins.length - LISTE_MAX} autres`;

/** La ligne qui signale à l'utilisateur les réécritures de liens dans des fiches qu'on ne modifie pas d'ordinaire. */
export const ligneASignaler = (aSignaler: string[]): string => `à signaler à l'utilisateur : liens réécrits dans ${liste(aSignaler)}`;

/** État en mémoire d'une suite de suppressions : textes à jour, fiches réécrites, citantes dont les liens ont changé. */
type Etat = { textes: Map<string, string>; ecrites: Map<string, string>; reecrites: string[] };
/**
 * Ce que voit une suppression de la suite : `vue`, la mémoire telle que l'état la donne ; `etat`, qu'elle fait évoluer ;
 * `aRetirer`, les fiches de toute la suite ; `consignesPermises` (voir `retirerFiches`).
 */
type Contexte = { dep: Dependances; vue: MemoireLue; etat: Etat; aRetirer: ReadonlySet<string>; consignesPermises: boolean };

/**
 * Retire des fiches, dans l'ordre de la suite, sur un état en mémoire : rien n'est écrit ni commité (l'appelant écrit
 * `aEcrire`, supprime `supprimees`, en un commit). Chaque suppression voit les réécritures des précédentes (textes et
 * résolution des liens recalculés). Pour chacune : citée par d'autres fiches, elle n'est retirée qu'avec une
 * `redirection` : chaque lien qui la désigne (par chemin, nom, titre ou alias) est réécrit vers la fiche de redirection,
 * sans son `#section` ou `#^ancre` (qui n'existent pas là-bas), texte affiché gardé (son alias, ou la cible écrite par
 * titre, alias ou nom) ; leurs relations devenues identiques sont dédoublonnées. Aucune fiche de renvoi ni alias n'est
 * laissé à sa place. Avec une redirection, les origines d'import de la fiche (notes de Claude Code qu'elle portait) sont
 * ajoutées à celles de la fiche de redirection, avec leur empreinte : un réimport ne la recrée pas tant que la note n'a
 * pas changé. Sans redirection, une note importée qui existe encore dans Claude Code revient au prochain import.
 *
 * Dans une suite, les fiches de la suite comptent comme déjà parties : une citante retirée par la suite n'empêche rien et
 * n'est pas réécrite ; la fiche d'un dossier est permise si toutes les autres fiches du dossier sont dans la suite (avant
 * ou après elle) ; une redirection vers une fiche de la suite est refusée. `consignesPermises` lève la seule garde
 * « consigne » (validation par l'utilisateur) ; profil, chemin fixe et dossier restent gardés.
 */
export function retirerFiches(dep: Dependances, memoire: MemoireLue, suppressions: readonly Suppression[], options: { consignesPermises: boolean }): FichesRetirees | RefusDeRetrait {
	const chemins: string[] = [];
	for (const suppression of suppressions) {
		const chemin = cheminDeFiche(suppression.chemin);
		if (chemin === null) return { motif: motifCheminInvalide(suppression.chemin) };
		if (chemins.includes(chemin)) return { motif: `La fiche ${chemin} est demandée deux fois.` };
		chemins.push(chemin);
	}
	const aRetirer: ReadonlySet<string> = new Set(chemins);
	const etat: Etat = { textes: new Map(memoire.textes), ecrites: new Map(), reecrites: [] };
	const changements: string[] = [];
	let vue = memoire;
	for (const [i, suppression] of suppressions.entries()) {
		// la mémoire après les suppressions précédentes : seuls les textes qu'elles ont changés sont relus
		if (i > 0) vue = memoireDe(etat.textes, vue);
		const lignes = retirerUne({ dep, vue, etat, aRetirer, consignesPermises: options.consignesPermises }, chemins[i]!, suppression.redirection);
		if (!Array.isArray(lignes)) return lignes;
		changements.push(...(chemins.length === 1 ? lignes : lignes.map((l) => `${chemins[i]!} : ${l}`)));
	}
	const aSignaler = reecrituresASignaler(memoire.textes, [...new Set(etat.reecrites)].filter((c) => !aRetirer.has(c)));
	return {
		aEcrire: [...etat.ecrites].filter(([chemin]) => !aRetirer.has(chemin)).map(([chemin, texte]) => ({ chemin, texte })),
		supprimees: chemins,
		changements,
		aSignaler,
	};
}

/** Retire `chemin` de l'état, redirigé vers `demandee` ; rend les lignes de résumé, ou le refus. */
function retirerUne(contexte: Contexte, chemin: string, demandee: string | null): string[] | RefusDeRetrait {
	const { dep, vue, etat, aRetirer, consignesPermises } = contexte;
	const variante = varianteDeCasse(etat.textes.keys(), chemin);
	if (variante !== null) return { motif: variante };
	const texte = etat.textes.get(chemin);
	if (texte === undefined) return { motif: `La fiche ${chemin} n'existe pas.` };
	const retiree = analyserFiche(chemin, texte).fiche;
	const type = retiree.type;
	const restantes = [...etat.textes.keys()].filter((c) => !aRetirer.has(c));
	// garde « consigne » levée : la fiche est gardée comme une fiche sans type particulier (chemin fixe, dossier)
	const intouchable = motifIntouchable(chemin, consignesPermises && type === 'consigne' ? '' : type, restantes, true);
	if (intouchable !== null) return { motif: intouchable };

	let redirection: string | null = null;
	if (demandee !== null && demandee.trim() !== '') {
		redirection = cheminDeFiche(demandee.trim());
		if (redirection === null) return { motif: motifCheminInvalide(demandee) };
		const autre = varianteDeCasse(etat.textes.keys(), redirection);
		if (autre !== null) return { motif: autre };
		if (redirection === chemin) return { motif: 'La redirection doit être une autre fiche que la fiche supprimée.' };
		if (aRetirer.has(redirection)) return { motif: `La fiche de redirection ${redirection} est elle-même supprimée : choisir une fiche qui reste.` };
		if (!etat.textes.has(redirection)) return { motif: `La fiche de redirection ${redirection} n'existe pas.` };
	}

	const citeePar = vue.citeePar(chemin).filter((c) => !aRetirer.has(c));
	if (citeePar.length > 0 && redirection === null) {
		return { motif: `${chemin} est encore citée par : ${liste(citeePar)}. Donner une \`redirection\` (la fiche vers laquelle réécrire leurs liens), ou corriger ces liens d'abord.`, citeePar };
	}

	const ecrire = (cible: string, neuf: string): void => {
		etat.textes.set(cible, neuf);
		etat.ecrites.set(cible, neuf);
	};
	let origines: string[] = [];
	if (redirection !== null) {
		const vers = sansMd(redirection);
		for (const citante of citeePar) {
			const neuf = reecrireLiens(etat.textes.get(citante)!, (cible, suite) => (vue.designee(cible) === chemin ? `[[${vers}${aliasGarde(cible, suite, chemin)}]]` : null));
			ecrire(citante, avecIdentifiant(dep, citante, relationsAssainies(dep, vue, citante, neuf)));
			etat.reecrites.push(citante);
		}
		const aVerser = originesImportees(retiree);
		if (aVerser.size > 0) {
			let cible;
			try {
				cible = lireFiche(redirection, etat.textes.get(redirection)!);
			} catch (erreur) {
				return { motif: `La fiche de redirection ne peut pas recevoir les origines d'import de ${chemin} : ${erreur instanceof Error ? erreur.message : String(erreur)}` };
			}
			const motif = motifIntouchable(redirection, cible.type, [], false);
			if (motif !== null) return { motif: `${motif} Elle ne peut pas recevoir les origines d'import de ${chemin} : choisir une autre redirection.` };
			origines = verserOrigines(cible, aVerser);
			if (origines.length > 0) {
				cible.updated = aujourdhui(dep);
				ecrire(redirection, texteDeFiche(dep, cible));
			}
		}
	}
	etat.textes.delete(chemin);
	etat.ecrites.delete(chemin);
	return [
		'fiche supprimée',
		...(citeePar.length === 0 || redirection === null ? [] : [`liens redirigés vers ${redirection} dans : ${liste(citeePar)}`]),
		...(origines.length === 0 ? [] : [`origines d'import reportées sur ${redirection!} : ${origines.join(', ')}`]),
	];
}
