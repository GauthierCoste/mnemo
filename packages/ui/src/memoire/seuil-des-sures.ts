/**
 * Le seuil de confiance d'« Accepter les sûres » (page Mémoire › Entraîner) : à partir de quelle confiance du juge Claude un
 * message à relire est validé sans relecture. 0 : toutes les propositions complètes. C'est le réglage
 * `entrainement.seuilSures` (Réglages), que le sélecteur de la page lit et écrit.
 */

/** Les seuils proposés, du plus prudent au plus large. */
export const SEUILS_SURES: readonly number[] = [1, 0.95, 0.9, 0.8, 0.7, 0.6, 0.5, 0];

/** Les seuils du sélecteur : ceux proposés, plus le seuil réglé s'il n'en fait pas partie (85 % réglé dans Réglages), dans l'ordre. */
export function seuilsProposes(regle: number): number[] {
	return SEUILS_SURES.includes(regle) ? [...SEUILS_SURES] : [...SEUILS_SURES, regle].sort((a, b) => b - a);
}

/** Les messages qu'« Accepter les sûres » validerait à ce seuil, d'après leurs sûretés (`banc.suretes`). */
export const nombreDeSures = (suretes: readonly number[], seuil: number): number => suretes.filter((s) => s >= seuil).length;
