// Lots de fiches à supprimer (consignes comprises) proposés par l'archiviste, validés par l'utilisateur. Pur, sans module `node:`.

/**
 * Une ligne d'un lot de fiches : la fiche visée (`fiche`, chemin à la proposition, normalisé par `cheminDeFiche`), son
 * identifiant (`id`, clé `id` de son en-tête : la ligne la suit si elle est déplacée), et la fiche vers laquelle réécrire
 * les liens qui la citent (`redirection`, facultative).
 */
export type LigneDeFiche = { fiche: string; id: string; redirection?: string };

/**
 * Un lot de fiches proposé : ses lignes, son motif (une ligne), sa date de proposition, `session` qui l'a proposé (null :
 * hors session Mnemo). Pas de fiche unique ni d'empreinte : la validation juge les fiches telles qu'elles sont au clic.
 */
export type LotDeFiches = { id: string; genre: 'supprimer_fiches'; lignes: LigneDeFiche[]; motif: string; proposeMs: number; session: string | null };

/** Le chemin actuel de la fiche d'une ligne, retrouvée par son identifiant (`parId` : id → chemin) ; null si aucune fiche ne le porte. */
export function ficheDeLigne(ligne: LigneDeFiche, parId: ReadonlyMap<string, string>): string | null {
	return parId.get(ligne.id) ?? null;
}

/**
 * Indices des autres lignes du lot sans lesquelles la ligne `indice` ne se valide pas, triés : les lignes des fiches qui
 * la citent (`citeePar`) quand elle n'a pas de redirection (leurs liens casseraient sinon), et les lignes des fiches de
 * son dossier quand c'est une fiche de dossier (`fichesDuDossier`). Une citante ou une fille hors du lot n'en est pas :
 * elle ne dépend d'aucune ligne. Les chemins comparés sont ceux des lignes (`fiche`).
 */
export function dependancesDeLigne(
	lignes: readonly LigneDeFiche[],
	indice: number,
	citeePar: (chemin: string) => string[],
	fichesDuDossier: (chemin: string) => string[],
): number[] {
	const ligne = lignes[indice];
	if (ligne === undefined) return [];
	const indiceDe = new Map<string, number>();
	lignes.forEach((l, i) => {
		if (!indiceDe.has(l.fiche)) indiceDe.set(l.fiche, i);
	});
	const dependances = new Set<number>();
	const ajouter = (chemin: string): void => {
		const i = indiceDe.get(chemin);
		if (i !== undefined && i !== indice) dependances.add(i);
	};
	if (ligne.redirection === undefined) for (const citante of citeePar(ligne.fiche)) ajouter(citante);
	for (const fille of fichesDuDossier(ligne.fiche)) ajouter(fille);
	return [...dependances].sort((a, b) => a - b);
}
