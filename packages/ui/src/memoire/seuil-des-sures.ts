/**
 * Le seuil de confiance d'« Accepter les sûres » (page Mémoire › Entraîner), choisi par l'utilisateur et retenu dans ce
 * navigateur : à partir de quelle confiance du juge Claude un message à relire est validé sans relecture. 0 : toutes les
 * propositions complètes. Le service garde 0,9 par défaut.
 */

/** Les seuils proposés, du plus prudent au plus large. */
export const SEUILS_SURES: readonly number[] = [1, 0.95, 0.9, 0.8, 0.7, 0.6, 0.5, 0];
export const SEUIL_SURES_PAR_DEFAUT = 0.9;
const CLE_SEUIL = 'mnemo.entrainement.seuilSures';

/** Les messages qu'« Accepter les sûres » validerait à ce seuil, d'après leurs sûretés (`banc.suretes`). */
export const nombreDeSures = (suretes: readonly number[], seuil: number): number => suretes.filter((s) => s >= seuil).length;

/** Le seuil retenu dans ce navigateur ; le seuil par défaut sans choix, ou pour une valeur qui n'est pas proposée. */
export function seuilRetenu(): number {
	try {
		const v = Number(localStorage.getItem(CLE_SEUIL) ?? Number.NaN);
		return SEUILS_SURES.includes(v) ? v : SEUIL_SURES_PAR_DEFAUT;
	} catch {
		return SEUIL_SURES_PAR_DEFAUT;
	}
}

export function retenirSeuil(seuil: number): void {
	try {
		localStorage.setItem(CLE_SEUIL, String(seuil));
	} catch {
		// stockage indisponible : le seuil n'est pas retenu
	}
}
