// Annuler une écriture : défaire la différence entre deux textes d'une fiche dans son texte actuel. Pur, sans module `node:`.
import { memeEnonce } from './fait.ts';
import type { Fait } from './fait.ts';
import { ecrireFiche, estTitreDesInformations, lireFiche, retenirPlusHauteAncre } from './fiche.ts';
import type { Fiche, LigneDeFait, LigneDeRelation } from './fiche.ts';

/** Contenu d'un fichier de la mémoire, null s'il n'existe pas. */
export type Contenu = string | null;
export type FichierDuCommit = { chemin: string; avant: Contenu; apres: Contenu };

const RE_ANNULATION = /^mnemo: annule ([0-9a-f]{4,64})(?: |$)/u;
const RE_COMMIT = /^[0-9a-f]{4,64}$/u;
/** Commits de Mnemo qui ne sont pas une écriture de l'utilisateur ou d'un agent. */
const NON_ANNULABLES = ['mnemo: modification manuelle', 'mnemo: initialisation', 'mnemo: profil travail', 'mnemo: skills par défaut', 'mnemo: migre format', 'mnemo: amorçage', 'mnemo: reglages '];

export const estIdentifiantDeCommit = (id: string): boolean => RE_COMMIT.test(id);

/** Vrai si deux hash, éventuellement abrégés, désignent le même commit. */
export const memeCommit = (a: string, b: string): boolean => a.startsWith(b) || b.startsWith(a);

/** Hash du commit qu'un message d'annulation défait, sinon null. */
export const commitAnnule = (message: string): string | null => RE_ANNULATION.exec(message)?.[1] ?? null;

export const messageDAnnulation = (hash: string, message: string): string => `mnemo: annule ${hash} ${message.replace(/^mnemo: /u, '')}`;

export function estEcritureAnnulable(message: string, fichiers: readonly string[]): boolean {
	return message.startsWith('mnemo: ') && !NON_ANNULABLES.some((m) => message.startsWith(m)) && fichiers.length > 0 && fichiers.every((f) => f.endsWith('.md'));
}

/** Une annulation : son propre hash, et celui du commit qu'elle défait. */
export type Annulation = { hash: string; annule: string };

/** L'annulation en vigueur du commit `hash` (une annulation elle-même annulée ne compte plus), sinon null. */
export function annulationEnVigueur(annulations: readonly Annulation[], hash: string): string | null {
	return annulations.find((a) => memeCommit(a.annule, hash) && annulationEnVigueur(annulations, a.hash) === null)?.hash ?? null;
}

type Element<T> = { cle: string; valeur: T };

/** Clés uniques : la n-ième occurrence d'une même clé porte son rang. */
function elements<T>(valeurs: readonly T[], cleDe: (v: T) => string): Element<T>[] {
	const vues = new Map<string, number>();
	return valeurs.map((valeur) => {
		const base = cleDe(valeur);
		const rang = vues.get(base) ?? 0;
		vues.set(base, rang + 1);
		return { cle: `${base}\u0000${rang}`, valeur };
	});
}

/** Forme comparable, indépendante de l'ordre des clés. */
function forme(valeur: unknown): string {
	return (
		JSON.stringify(valeur, (_cle, v: unknown) =>
			typeof v === 'object' && v !== null && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : v,
		) ?? 'absent'
	);
}
const egaux = (a: unknown, b: unknown): boolean => forme(a) === forme(b);

class Conflit extends Error {}

/** Fusion à trois d'une liste : ce qui a changé de `avant` à `apres` est défait dans `actuel`, le reste est gardé. */
function defaireListe<T>(avant: readonly T[], apres: readonly T[], actuel: readonly T[], cleDe: (v: T) => string, nomDe: (v: T) => string): T[] {
	const [lesAvant, lesApres] = [elements(avant, cleDe), elements(apres, cleDe)];
	const resultat = elements(actuel, cleDe);
	const valeurDe = (liste: readonly Element<T>[], cle: string): T | undefined => liste.find((e) => e.cle === cle)?.valeur;
	for (const cle of new Set([...lesApres, ...lesAvant].map((e) => e.cle))) {
		const [a, p, c] = [valeurDe(lesAvant, cle), valeurDe(lesApres, cle), valeurDe(resultat, cle)];
		if (egaux(a, p) || egaux(c, a)) continue;
		if (!egaux(c, p)) throw new Conflit(`${nomDe((p ?? a)!)} a changé depuis`);
		const place = resultat.findIndex((e) => e.cle === cle);
		if (a === undefined) resultat.splice(place, 1);
		else if (place !== -1) resultat[place] = { cle, valeur: a };
		else {
			const rang = lesAvant.findIndex((e) => e.cle === cle);
			const precedent = lesAvant.slice(0, rang).findLast((e) => resultat.some((r) => r.cle === e.cle));
			resultat.splice(precedent === undefined ? 0 : resultat.findIndex((r) => r.cle === precedent.cle) + 1, 0, { cle, valeur: a });
		}
	}
	return resultat.map((e) => e.valeur);
}

function defaireValeur<T>(avant: T, apres: T, actuel: T, nom: string): T {
	if (egaux(avant, apres) || egaux(actuel, avant)) return actuel;
	if (!egaux(actuel, apres)) throw new Conflit(`${nom} a changé depuis`);
	return avant;
}

const faitDe = (l: LigneDeFait): Fait | null => ('fait' in l ? l.fait : null);
const cleDeFait = (l: LigneDeFait): string => faitDe(l)?.ancre ?? forme(l);
const nomDeFait = (l: LigneDeFait): string => {
	const ancre = faitDe(l)?.ancre;
	return ancre === undefined ? 'une ligne des informations' : `l'information ^${ancre}`;
};

/** Une écriture donne une ancre aux informations qui n'en avaient pas : cette ancre n'est pas un changement à défaire. */
function avecAncresDonnees(avant: readonly LigneDeFait[], apres: readonly LigneDeFait[]): LigneDeFait[] {
	const connues = new Set(avant.map((l) => faitDe(l)?.ancre));
	const libres = apres.flatMap((l) => (faitDe(l)?.ancre === undefined || connues.has(faitDe(l)?.ancre) ? [] : [faitDe(l)!]));
	return avant.map((l) => {
		const fait = faitDe(l);
		if (fait === null || fait.ancre !== undefined) return l;
		const place = libres.findIndex((f) => egaux({ ...f, ancre: undefined }, { ...fait, ancre: undefined }));
		return place === -1 ? l : { fait: libres.splice(place, 1)[0]! };
	});
}

/** Une information gardée ne doit pas renvoyer à une information que l'annulation retire. */
function verifierRenvois(faits: readonly LigneDeFait[], actuels: readonly LigneDeFait[]): void {
	const ancres = new Set(faits.map((l) => faitDe(l)?.ancre));
	const retirees = new Set(actuels.flatMap((l) => (faitDe(l)?.ancre === undefined || ancres.has(faitDe(l)?.ancre) ? [] : [faitDe(l)!.ancre!])));
	for (const ligne of faits) {
		const renvoi = [faitDe(ligne)?.contredit, faitDe(ligne)?.invalidePar].find((a) => a !== undefined && retirees.has(a));
		if (renvoi !== undefined) throw new Conflit(`${nomDeFait(ligne)}, écrite depuis, renvoie à ^${renvoi}`);
	}
}

/** Une information rétablie ne doit pas répéter une information écrite depuis dans la fiche. */
function verifierDoublons(faits: readonly LigneDeFait[], avant: readonly LigneDeFait[], actuels: readonly LigneDeFait[]): void {
	const vivants = (lignes: readonly LigneDeFait[]): Fait[] => lignes.flatMap((l) => (faitDe(l)?.barre === false ? [faitDe(l)!] : []));
	const [avantVivants, actuelsVivants] = [vivants(avant), vivants(actuels)];
	const parmi = (liste: readonly Fait[], fait: Fait): boolean => liste.some((f) => f.ancre === fait.ancre);
	for (const retabli of vivants(faits).filter((f) => !parmi(actuelsVivants, f))) {
		const repetee = actuelsVivants.find((f) => !parmi(avantVivants, f) && memeEnonce(f, retabli));
		if (repetee !== undefined) throw new Conflit(`la même information y est déjà, ^${repetee.ancre ?? '(sans ancre)'}`);
	}
}

/** Vrai si une fiche créée par l'écriture annulée n'a plus de contenu et n'a rien reçu d'autre depuis. */
function creationVidee(defaite: Fiche, creee: Fiche): boolean {
	const sansInformation = defaite.faits.every((l) => 'brute' in l && l.brute.every((b) => b.trim() === ''));
	const sansRelation = defaite.relations.every((r) => 'brute' in r && r.brute.trim() === '');
	return defaite.synthese.trim() === '' && sansInformation && sansRelation && defaite.autresSections.length === 0 && egaux(defaite.alias, creee.alias) && egaux(defaite.donnees, creee.donnees);
}

const FICHE_VIDE = (de: Fiche): Fiche => ({ ...de, synthese: '', faits: [], relations: [], autresSections: [], ordre: [] });

function defaireFiche(avant: Fiche, apres: Fiche, actuel: Fiche, jour: string): Fiche {
	const donnees: Record<string, unknown> = {};
	for (const cle of new Set([...Object.keys(actuel.donnees), ...Object.keys(avant.donnees)])) {
		const valeur = defaireValeur(avant.donnees[cle], apres.donnees[cle], actuel.donnees[cle], `« ${cle} »`);
		if (valeur !== undefined) donnees[cle] = valeur;
	}
	const faitsAvant = avecAncresDonnees(avant.faits, apres.faits);
	const faits = defaireListe(faitsAvant, apres.faits, actuel.faits, cleDeFait, nomDeFait);
	verifierRenvois(faits, actuel.faits);
	verifierDoublons(faits, faitsAvant, actuel.faits);
	const fiche: Fiche = {
		...actuel,
		type: defaireValeur(avant.type, apres.type, actuel.type, 'le type'),
		titre: defaireValeur(avant.titre, apres.titre, actuel.titre, 'le titre'),
		alias: defaireValeur(avant.alias, apres.alias, actuel.alias, 'la liste des alias'),
		synthese: defaireValeur(avant.synthese, apres.synthese, actuel.synthese, 'la synthèse'),
		faits,
		relations: defaireListe<LigneDeRelation>(avant.relations, apres.relations, actuel.relations, forme, () => 'une relation'),
		autresSections: defaireListe(avant.autresSections, apres.autresSections, actuel.autresSections, (s) => s.titre, (s) => `la section « ${s.titre} »`),
		donnees,
		updated: jour,
	};
	if (faits.length === 0 && !(avant.ordre ?? []).some(estTitreDesInformations)) fiche.ordre = (actuel.ordre ?? []).filter((t) => !estTitreDesInformations(t));
	retenirPlusHauteAncre(actuel, fiche);
	if (fiche.type === 'consigne' && fiche.synthese.trim() === '') throw new Conflit('la consigne a été complétée depuis');
	return fiche;
}

/** `avant` tel quel ; seul `ancre_max` s'y ajoute quand l'écriture annulée avait donné de nouvelles ancres. */
function reprendre(chemin: string, avant: string, apres: string): string {
	let fiches: [Fiche, Fiche];
	try {
		fiches = [lireFiche(chemin, avant), lireFiche(chemin, apres)];
	} catch {
		return avant;
	}
	const [fiche, quittee] = fiches;
	const retenue = fiche.ancreMax;
	retenirPlusHauteAncre(quittee, fiche);
	return fiche.ancreMax === undefined || fiche.ancreMax === retenue ? avant : ecrireFiche(fiche);
}

/**
 * Le contenu de `actuel` une fois défaite l'écriture qui a mené de `avant` à `apres`. Une écriture suivante est gardée ; si
 * ce que l'écriture avait touché a changé depuis, `conflit` dit quoi.
 */
export function defaireEcriture(chemin: string, { avant, apres }: { avant: Contenu; apres: Contenu }, actuel: Contenu, jour: string): { contenu: Contenu } | { conflit: string } {
	if (avant === apres || actuel === avant) return { contenu: actuel };
	if (actuel === apres) return { contenu: avant === null || apres === null ? avant : reprendre(chemin, avant, apres) };
	if (actuel === null) return { conflit: `${chemin} a été supprimée ou déplacée depuis` };
	if (apres === null) return { conflit: `${chemin} a été recréée depuis` };
	// une skill n'est pas une fiche : la réécrire comme telle changerait son en-tête
	if (chemin.endsWith('/SKILL.md')) return { conflit: `${chemin} a changé depuis` };
	try {
		const [ficheApres, ficheActuelle] = [lireFiche(chemin, apres), lireFiche(chemin, actuel)];
		const ficheAvant = avant === null ? FICHE_VIDE(ficheApres) : lireFiche(chemin, avant);
		const defaite = defaireFiche(ficheAvant, ficheApres, ficheActuelle, jour);
		if (avant === null && creationVidee(defaite, ficheApres)) return { contenu: null };
		const texte = ecrireFiche(defaite);
		lireFiche(chemin, texte);
		return { contenu: texte };
	} catch (erreur) {
		if (erreur instanceof Conflit) return { conflit: `${chemin} : ${erreur.message}` };
		return { conflit: `${chemin} a changé depuis et ne se lit pas comme une fiche` };
	}
}
