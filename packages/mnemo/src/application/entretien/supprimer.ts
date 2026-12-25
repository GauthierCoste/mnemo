import { analyserFiche } from '../../domaine/fiche.ts';
import { archivisteAutonome } from '../../domaine/reglages.ts';
import { ecrireEtCommiter, refuse } from '../commun.ts';
import type { Resultat } from '../commun.ts';
import type { Dependances } from '../ports.ts';
import { lireLaMemoire } from './memoire-lue.ts';
import { ligneASignaler, retirerFiches } from './retirer-fiches.ts';
import { contientUneParole } from './sources-du-fait.ts';

/** `redirection` : fiche vers laquelle les liens entrants sont réécrits ; sans elle, une fiche encore citée n'est pas supprimée. */
export type DemandeSuppression = { action: 'supprimer'; id: string; redirection?: string };
/** Suppression refusée parce que d'autres fiches citent encore la fiche (`citeePar`, chemins triés). */
export type RefusCitee = { statut: 'refuse'; motif: string; citeePar: string[] };

/**
 * Supprime une fiche, en un commit : `retirerFiches` sur une suite d'une seule fiche (règles des liens, de la redirection
 * et des origines d'import), garde « consigne » maintenue (une consigne ne se supprime que par un lot que l'utilisateur
 * valide). Agents autonomes : une fiche qui contient une information dite par la personne passe aussi par un lot.
 * Appelant sous verrou.
 */
export async function supprimerFiche(dep: Dependances, demande: DemandeSuppression): Promise<Resultat | RefusCitee> {
	const memoire = await lireLaMemoire(dep);
	const redirection = demande.redirection !== undefined && demande.redirection.trim() !== '' ? demande.redirection : null;
	const retrait = retirerFiches(dep, memoire, [{ chemin: demande.id, redirection }], { consignesPermises: false });
	if ('motif' in retrait) return retrait.citeePar === undefined ? refuse(retrait.motif) : { statut: 'refuse', motif: retrait.motif, citeePar: retrait.citeePar };
	const chemin = retrait.supprimees[0]!;
	if (archivisteAutonome(dep.reglages()) && (await contientUneParole(dep, analyserFiche(chemin, memoire.textes.get(chemin)!).fiche, memoire.designee))) {
		return refuse(`${chemin} contient une information dite par l'utilisateur : lui seul valide sa suppression. La proposer par \`proposer_lot\`, genre \`supprimer_fiches\`.`);
	}
	const commit = await ecrireEtCommiter(dep, retrait.aEcrire, `mnemo: supprime ${chemin}`, retrait.supprimees);
	const changements = [...retrait.changements, ...(retrait.aSignaler.length > 0 ? [ligneASignaler(retrait.aSignaler)] : [])];
	return { statut: 'ecrit', fiche: chemin, aConfirmer: false, commit, changements };
}
