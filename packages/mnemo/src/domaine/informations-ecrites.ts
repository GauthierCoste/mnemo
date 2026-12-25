import { lireFait } from './fait.ts';

/** Lignes d'un fichier qu'un commit a ajoutées et retirées. */
export type LignesChangees = { ajoutees: string[]; retirees: string[] };
export type InformationEcrite = { geste: 'ajoutee' | 'modifiee' | 'retiree'; texte: string };

const MONTREES_MAX = 3;

function informationsParAncre(lignes: readonly string[]): Map<string, string> {
	const parAncre = new Map<string, string>();
	for (const ligne of lignes) {
		const fait = lireFait(ligne);
		if (fait?.ancre !== undefined) parAncre.set(fait.ancre, fait.texte);
	}
	return parAncre;
}

/** Ce qu'une écriture a fait aux informations : les nouvelles d'abord ; à défaut les modifiées ; à défaut les retirées. */
export function informationsEcrites(fichiers: readonly LignesChangees[]): { informations: InformationEcrite[]; autres: number } {
	const parGeste: Record<InformationEcrite['geste'], Set<string>> = { ajoutee: new Set(), modifiee: new Set(), retiree: new Set() };
	for (const { ajoutees, retirees } of fichiers) {
		const [apres, avant] = [informationsParAncre(ajoutees), informationsParAncre(retirees)];
		for (const [ancre, texte] of apres) parGeste[avant.has(ancre) ? 'modifiee' : 'ajoutee'].add(texte);
		for (const [ancre, texte] of avant) if (!apres.has(ancre)) parGeste.retiree.add(texte);
	}
	const geste = (['ajoutee', 'modifiee', 'retiree'] as const).find((g) => parGeste[g].size > 0);
	if (geste === undefined) return { informations: [], autres: 0 };
	const textes = [...parGeste[geste]];
	return { informations: textes.slice(0, MONTREES_MAX).map((texte) => ({ geste, texte })), autres: Math.max(0, textes.length - MONTREES_MAX) };
}
