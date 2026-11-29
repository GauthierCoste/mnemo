// A priori de la fiche (lot 3 de la note, 29/11/2026) : à quel point une fiche a été jugée utile dans les AUTRES sessions,
// tiré des jugements validés du banc. Pur.
//
// Pour un message de la session S, à l'instant t : seuls comptent les jugements des messages d'autres sessions que S, et
// d'avant t (jamais la session du message, jamais un message futur) ; au hook, tous les jugements du banc sont d'avant. Le
// taux de la fiche est lissé vers le taux de base de ces mêmes jugements (bêta-binomial, `PSEUDO_JUGEMENTS` jugements
// fictifs au taux de base), puis rendu en écart de logit au taux de base, borné à ±`APRIORI_FICHE_MAX` : une fiche souvent
// jugée utile monte, sans pouvoir à elle seule remonter toujours les mêmes fiches (son poids est aussi plafonné,
// `MAXIMUMS_DES_POIDS`). Les injections à la main (➤) n'y entrent pas : mesurées, elles ne changent rien (docs/banc.md).

/** Un jugement validé d'une fiche : sa session, l'instant du message jugé, utile ou non. */
export type JugementDeFiche = { fiche: string; session: string; instantMs: number; utile: boolean };

/** Jugements fictifs au taux de base ajoutés à ceux de chaque fiche (lissage bêta-binomial). */
export const PSEUDO_JUGEMENTS = 4;
/** Borne de l'a priori, en écart de logit au taux de base (comme l'a priori des gestes). */
export const APRIORI_FICHE_MAX = 1;

const logit = (p: number): number => Math.log(p / (1 - p));

/**
 * L'a priori d'une fiche, en écart de logit au taux de base, borné : `logit((u + a·base) / (n + a)) − logit(base)`, `u` ses
 * jugements utiles parmi `n` ; 0 sans jugement de la fiche, ou si le taux de base n'est pas dans ]0 ; 1[.
 */
export function aprioriDeLaFiche(utiles: number, jugements: number, base: number): number {
	if (!(jugements > 0) || !(base > 0 && base < 1)) return 0;
	const taux = (utiles + PSEUDO_JUGEMENTS * base) / (jugements + PSEUDO_JUGEMENTS);
	return Math.min(APRIORI_FICHE_MAX, Math.max(-APRIORI_FICHE_MAX, logit(taux) - logit(base)));
}

/** Le message à noter : sa session (ses jugements ne comptent pas ; null : aucune) et son instant (null : tous les jugements). */
export type MessageDeLApriori = { session: string | null; instantMs: number | null };

/** Les jugements rangés par fiche, pour une lecture rapide. */
export type TableDesJugements = { parFiche: ReadonlyMap<string, readonly JugementDeFiche[]>; tous: readonly JugementDeFiche[] };

/** La table des jugements ; `sessionsExclues` : ces sessions ne comptent pas (le pli de test d'une validation croisée). */
export function tableDesJugements(jugements: readonly JugementDeFiche[], sessionsExclues?: ReadonlySet<string>): TableDesJugements {
	const tous = sessionsExclues === undefined ? [...jugements] : jugements.filter((j) => !sessionsExclues.has(j.session));
	const parFiche = new Map<string, JugementDeFiche[]>();
	for (const j of tous) {
		const liste = parFiche.get(j.fiche) ?? [];
		liste.push(j);
		parFiche.set(j.fiche, liste);
	}
	return { parFiche, tous };
}

/** Un jugement compte pour le message : d'une autre session, et d'un message d'avant (instant du message inconnu : tous). */
const admis = (j: JugementDeFiche, m: MessageDeLApriori): boolean => j.session !== m.session && (m.instantMs === null || j.instantMs < m.instantMs);

/** Taux de base des jugements qui comptent pour le message ; null sans aucun. */
export function tauxDeBase(table: TableDesJugements, m: MessageDeLApriori): number | null {
	let utiles = 0;
	let total = 0;
	for (const j of table.tous) {
		if (!admis(j, m)) continue;
		total += 1;
		if (j.utile) utiles += 1;
	}
	return total > 0 ? utiles / total : null;
}

/**
 * L'a priori de chaque fiche demandée pour un message (0 pour une fiche sans jugement qui compte) : jugements des autres
 * sessions, d'avant le message, lissés vers leur taux de base. `base` : ce taux déjà calculé pour ce message (sinon, calculé ici).
 */
export function aprioriDesFiches(table: TableDesJugements, m: MessageDeLApriori, fiches: Iterable<string>, base?: number | null): Map<string, number> {
	const b = base === undefined ? tauxDeBase(table, m) : base;
	const resultat = new Map<string, number>();
	for (const fiche of fiches) {
		if (resultat.has(fiche)) continue;
		let utiles = 0;
		let total = 0;
		for (const j of table.parFiche.get(fiche) ?? []) {
			if (!admis(j, m)) continue;
			total += 1;
			if (j.utile) utiles += 1;
		}
		resultat.set(fiche, b === null ? 0 : aprioriDeLaFiche(utiles, total, b));
	}
	return resultat;
}
