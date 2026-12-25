import type { AvecAvertissements } from '@mnemo/commun';
import { memeEnonce } from '../domaine/fait.ts';
import type { Fait } from '../domaine/fait.ts';
import { ancresDeLigne, estLotDeFiches } from '../domaine/lot.ts';
import type { GenreLot, LigneDeLot, Lot, LotDecide, LotDInformations } from '../domaine/lot.ts';
import { archivisteAutonome } from '../domaine/reglages.ts';
import { lireFicheExistante } from './commun.ts';
import { lireLaMemoire } from './entretien/memoire-lue.ts';
import { ditParLaPersonne } from './entretien/sources-du-fait.ts';
import { lignesReserveesDeFiches } from './lots-de-fiches.ts';
import { proposerLot, validerLot } from './lots.ts';
import type { DemandeLot, ResultatLotPropose } from './lots.ts';
import type { Dependances } from './ports.ts';

/** Lot appliqué sans attendre l'utilisateur ; `enAttente` : le lot des lignes que lui seul valide, null s'il n'en reste aucune. */
export type ResultatLotApplique = {
	statut: 'lot_applique';
	lot: string;
	fiche: string;
	genre: GenreLot;
	lignes: number;
	changements: string[];
	commit: string;
	enAttente: { lot: string; lignes: number } | null;
	decides: LotDecide[];
} & AvecAvertissements;

/** Lignes d'un lot d'informations que seul l'utilisateur valide : elles effaceraient une information dite par la personne. */
async function lignesReserveesDInformations(dep: Dependances, lot: LotDInformations): Promise<number[]> {
	const fiche = await lireFicheExistante(dep, lot.fiche);
	if (typeof fiche === 'string') return lot.lignes.map((_, i) => i);
	const { designee } = await lireLaMemoire(dep);
	const parAncre = new Map<string, Fait>();
	for (const l of fiche.faits) if ('fait' in l && l.fait.ancre !== undefined) parAncre.set(l.fait.ancre, l.fait);
	const effaceesPar = (ligne: LigneDeLot): Fait[] => {
		const [visee, ...absorbees] = ancresDeLigne(ligne).map((ancre) => parAncre.get(ancre)).filter((f) => f !== undefined);
		if (visee === undefined) return [];
		if (lot.genre === 'fusionner') return absorbees.filter((absorbee) => !memeEnonce(absorbee, visee));
		if (lot.genre === 'supprimer') return [visee];
		// confirmer une contradiction barre l'information contredite
		const contredite = parAncre.get(visee.contredit ?? '');
		return contredite === undefined || contredite.barre ? [] : [contredite];
	};
	const reservees: number[] = [];
	for (const [i, ligne] of lot.lignes.entries()) {
		for (const effacee of effaceesPar(ligne)) {
			if (!(await ditParLaPersonne(dep, effacee, designee))) continue;
			reservees.push(i);
			break;
		}
	}
	return reservees;
}

const lignesReservees = (dep: Dependances, lot: Lot): Promise<number[]> => (estLotDeFiches(lot) ? lignesReserveesDeFiches(dep, lot) : lignesReserveesDInformations(dep, lot));

const avecLignes = (demande: DemandeLot, indices: readonly number[]): DemandeLot =>
	demande.genre === 'supprimer_fiches' ? { ...demande, lignes: indices.map((i) => demande.lignes[i]!) } : { ...demande, lignes: indices.map((i) => demande.lignes[i]!) };

/**
 * Lot proposé par un agent. Agents autonomes (`archivisteAutonome`) : appliqué tout de suite par `validerLot`, sauf les
 * lignes réservées à l'utilisateur, qui restent en attente dans un lot à elles. Sinon : en attente en entier.
 */
export async function traiterLot(dep: Dependances, demande: DemandeLot): Promise<ResultatLotPropose | ResultatLotApplique | { statut: 'refuse'; motif: string }> {
	const propose = await proposerLot(dep, demande);
	if (propose.statut !== 'lot_propose' || !archivisteAutonome(dep.reglages())) return propose;
	const lot = await dep.lots.lire(propose.lot);
	if (lot === null) return propose;
	const reservees = await lignesReservees(dep, lot);
	const libres = lot.lignes.map((_, i) => i).filter((i) => !reservees.includes(i));
	if (libres.length === 0) return propose;
	const valide = await validerLot(dep, lot.id, libres);
	// refusé : le lot reste en attente, l'utilisateur le verra
	if (valide.statut === 'refuse') return propose;
	if (valide.statut !== 'valide') return { statut: 'refuse', motif: valide.motif };
	const reste = reservees.length === 0 ? null : await proposerLot(dep, avecLignes(demande, reservees));
	const avertissements = [...(valide.avertissements ?? []), ...(reste?.statut === 'refuse' ? [`${reservees.length} ligne(s) réservée(s) à l'utilisateur non enregistrée(s) : ${reste.motif}`] : [])];
	return {
		statut: 'lot_applique',
		lot: lot.id,
		fiche: valide.fiche,
		genre: propose.genre,
		lignes: valide.lignes.length,
		changements: valide.changements,
		commit: valide.commit,
		enAttente: reste?.statut === 'lot_propose' ? { lot: reste.lot, lignes: reste.lignes } : null,
		decides: propose.decides,
		...(avertissements.length > 0 ? { avertissements } : {}),
	};
}
