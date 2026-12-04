/**
 * Lots proposés par l'archiviste (« À arbitrer » de Mémoire › Archiviste), d'informations ou de fiches à supprimer : leur
 * intitulé (« 3 doublons proposés dans Module stocks », « 2 suppressions de fiches proposées »), une information du lot lue
 * depuis ses lignes écrites, ce que change une ligne d'un lot d'informations, en une ou deux lignes courtes (sources versées,
 * confiance, absorbées), et les lignes d'un lot de fiches à cocher ensemble.
 */
import type { GenreLotDInformationsVue, GenreLotVue, InformationDuLotVue, LigneDeFicheVue, LigneDeLotVue, LotAArbitrerVue, LotDeFichesVue, LotVue } from '@mnemo/contrat';
import { analyserCorroboration, analyserFait } from '../memoire/rendu-fiche.tsx';
import { TEXTES, type Textes } from '../langue/textes.ts';
import { titreFiche } from '../sessions/servis.ts';

type TextesLots = Textes['archiviste']['lots'];

/** Le lot supprime des fiches entières (genre `supprimer_fiches`). */
export function estLotDeFiches(lot: LotAArbitrerVue): lot is LotDeFichesVue {
	return lot.genre === 'supprimer_fiches';
}

/** Titre de la fiche du lot : celui que donne le service, sinon tiré du chemin. */
export function titreDuLot(lot: LotVue): string {
	return lot.titre ?? titreFiche(lot.fiche);
}

/** Étiquette du genre, en tête de l'entrée (« Doublons | Module stocks »). */
export function etiquetteLot(genre: GenreLotVue, t: TextesLots = TEXTES.fr.archiviste.lots): string {
	return t.etiquettes[genre] ?? genre;
}

/**
 * Ce que compte une ligne : pour une fusion, ses doublons (les absorbées ; à défaut de la ligne proposée, les visées moins la
 * gardée) ; sinon 1.
 */
export function compteDeLigne(ligne: LigneDeLotVue, genre: GenreLotDInformationsVue): number {
	if (genre !== 'fusionner') return 1;
	return 'absorber' in ligne.ligne ? ligne.ligne.absorber.length : Math.max(0, ligne.avant.length - 1);
}

/** Ce que comptent les lignes `indices` du lot (toutes par défaut) ; un lot de fiches compte ses fiches. */
export function compteLot(lot: LotAArbitrerVue, indices?: readonly number[]): number {
	const choisie = (l: { indice: number }) => indices === undefined || indices.includes(l.indice);
	if (estLotDeFiches(lot)) return lot.lignes.filter(choisie).length;
	return lot.lignes.filter(choisie).reduce((n, l) => n + compteDeLigne(l, lot.genre), 0);
}

/** « 3 doublons » (fusion : les absorbées), « 2 lignes » (sinon). */
export function compteEnMots(genre: GenreLotVue, n: number, t: TextesLots = TEXTES.fr.archiviste.lots): string {
	return t.compte(genre, n);
}

/**
 * « 11 doublons proposés dans Module stocks » (les absorbées), « 1 suppression proposée dans … » (les lignes),
 * « 2 suppressions de fiches proposées » (lot de fiches).
 */
export function intituleLot(lot: LotAArbitrerVue, t: TextesLots = TEXTES.fr.archiviste.lots): string {
	if (estLotDeFiches(lot)) return t.fiches.intitule(compteLot(lot));
	return t.intitule(lot.genre, compteLot(lot), titreDuLot(lot));
}

/**
 * Lignes à appliquer d'un lot (« Tout valider ») : jamais une ligne déjà appliquée ; pour un lot de fiches, ni une ligne
 * qui porte un motif (elle ne se validerait pas, ni celles qui en dépendent).
 */
export function lignesAAppliquer(lot: LotAArbitrerVue): number[] {
	if (estLotDeFiches(lot)) return lot.lignes.filter((l) => !l.deja && l.motif === null).map((l) => l.indice);
	return lot.lignes.filter((l) => !l.deja).map((l) => l.indice);
}

/** Lignes décochées à l'ouverture : d'un lot de fiches, celles qui portent un motif. */
export function decocheesParDefaut(lot: LotAArbitrerVue): number[] {
	return estLotDeFiches(lot) ? lot.lignes.filter((l) => !l.deja && l.motif !== null).map((l) => l.indice) : [];
}

/** Titre d'une fiche du lot : celui que donne le service, sinon tiré du chemin. */
export function titreDeLigneDeFiche(ligne: LigneDeFicheVue): string {
	return ligne.titre ?? titreFiche(ligne.fiche);
}

/** Titres des lignes dont `ligne` dépend et qui ne sont pas cochées (« À valider avec : … ») ; vide si rien ne manque. */
export function aValiderAvec(lot: LotDeFichesVue, ligne: LigneDeFicheVue, cochees: readonly number[]): string[] {
	return ligne.dependDe.filter((i) => !cochees.includes(i)).flatMap((i) => {
		const autre = lot.lignes.find((l) => l.indice === i);
		return autre === undefined ? [] : [titreDeLigneDeFiche(autre)];
	});
}

/** Une information lue de ses lignes écrites : énoncé, catégorie, barrée, confiance écrite (%), mentions de source. */
export type InformationLue = { texte: string; categorie: string | null; barre: boolean; confiance: number | null; sources: string[] };

const RE_PUCE = /^\s*[-*]\s+/u;
const RE_CONFIANCE = /^confiance (\d+(?:[.,]\d+)?) %$/u;

/** L'information telle qu'écrite (sa ligne, sa citation, ses corroborations) ; null si elle est absente (aucune ligne). */
export function lireInformation(info: InformationDuLotVue): InformationLue | null {
	const [premiere, ...suite] = info.lignes;
	if (premiere === undefined) return null;
	const fait = analyserFait(premiere.replace(RE_PUCE, ''));
	const confiance = fait.meta.map((m) => RE_CONFIANCE.exec(m)?.[1]).find((x) => x !== undefined);
	const sources = [...fait.meta.filter((m) => m.startsWith('src: ')).map((m) => m.slice(5).trim()), ...suite.flatMap((l) => analyserCorroboration(l)?.source ?? [])];
	return { texte: fait.texte || info.ancre, categorie: fait.categorie, barre: fait.barre, confiance: confiance === undefined ? null : Number(confiance.replace(',', '.')), sources };
}

/** Texte d'une information ; absente : son ancre, dite absente. */
export function texteInformation(info: InformationDuLotVue, t: TextesLots = TEXTES.fr.archiviste.lots): string {
	return lireInformation(info)?.texte ?? t.absente(info.ancre);
}

/** « confiance 30 % → 51 % » si elle change ; « confiance 51 % » si elle n'était pas écrite ; null sinon. */
function changementDeConfiance(avant: InformationLue | null, apres: InformationLue | null, t: TextesLots): string | null {
	const a = avant?.confiance ?? null;
	const b = apres?.confiance ?? null;
	if (b === null || a === b) return null;
	return t.changement.confiance(a, b);
}

/**
 * Ce que change une ligne du lot, en lignes courtes : fusion → « + source X · confiance 30 % → 51 % » puis « absorbe :
 * « … » » ; suppression → « supprimée » ; confirmation → « confirmée » (et la confiance si elle change). Différence entre
 * `avant` (la gardée ou la visée d'abord) et `apres`.
 */
export function resumeChangement(ligne: LigneDeLotVue, genre: GenreLotDInformationsVue, t: TextesLots = TEXTES.fr.archiviste.lots): string[] {
	const visee = ligne.avant[0] ? lireInformation(ligne.avant[0]) : null;
	const apres = ligne.apres ? lireInformation(ligne.apres) : null;
	const confiance = changementDeConfiance(visee, apres, t);
	const c = t.changement;
	if (genre === 'supprimer') return [c.supprimee];
	if (genre === 'confirmer') return [[c.confirmee, confiance].filter((x) => x !== null).join(c.separateur)];
	const connues = new Set(visee?.sources ?? []);
	const nouvelles = [...new Set((apres?.sources ?? []).filter((x) => !connues.has(x)))];
	const versees = nouvelles.length === 0 ? null : c.sources(nouvelles);
	const premiere = [versees, confiance].filter((x) => x !== null).join(c.separateur) || c.aucuneSource;
	const absorbees = ligne.avant.slice(1).map((i) => texteInformation(i, t));
	return absorbees.length === 0 ? [premiere] : [premiere, c.absorbe(absorbees)];
}
