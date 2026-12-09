import { ecrirePortee } from '../../domaine/portee.ts';
import { SEUIL_PROCHE, similarite } from '../../domaine/requete.ts';
import { SEUIL_PROCHE_SENS, cosinus } from '../../domaine/sens.ts';
import { chercherSansSynchro, optionsOutils } from '../chercher.ts';
import type { OptionsRecherche, Trouve } from '../chercher.ts';
import { cheminDeFiche } from '../commun.ts';
import type { Dependances } from '../ports.ts';
import { normaliser } from './consigne.ts';
import type { DemandeConsigne } from './consigne.ts';
import { SANS_EXTRACTION, synchroniser } from '../synchroniser.ts';
import type { DemandeFait } from './fait.ts';

const LIMITE = 5;
const LIMITE_CONSIGNE = 10;
/** Vectorisation du texte proposé et des énoncés candidats : au plus 2 s, dans le reste du budget de l'appel. */
const SENS_MAX_MS = 2000;

/**
 * Budget d'un appel d'outil, une échéance pour toute la recherche des proches : candidats par les mots et par le sens si
 * le modèle tourne (jamais lancé, sans reranker), puis `memeSens`.
 */
function optionsDesProches(dep: Dependances): OptionsRecherche {
	return { ...optionsOutils(Date.now(), false, dep.reglages().contexte.similariteRecherche), reranker: null };
}

/**
 * Est-ce que chaque candidat dit la même chose que `texte` : similarité de mots ≥ SEUIL_PROCHE, ou, si le modèle de sens
 * tourne, cosinus ≥ SEUIL_PROCHE_SENS entre `texte` et l'énoncé, vectorisés ensemble sans le préfixe de l'index (une
 * reformulation partage peu de mots). Sans modèle, les mots seuls ; jamais d'erreur.
 */
async function memeSens(dep: Dependances, texte: string, enonces: string[], fin: number): Promise<boolean[]> {
	const parMots = enonces.map((enonce) => similarite(texte, enonce) >= SEUIL_PROCHE);
	const restants = enonces.filter((_, i) => !parMots[i]);
	const budgetMs = Math.min(SENS_MAX_MS, fin - Date.now());
	if (restants.length === 0 || budgetMs <= 0 || dep.sens.modele() === null) return parMots;
	try {
		const vecteurs = await dep.sens.vecteurs([texte, ...restants], { budgetMs, demarrer: false });
		if (vecteurs === null || vecteurs.length !== restants.length + 1) return parMots;
		let j = 0;
		return parMots.map((proche) => proche || cosinus(vecteurs[0]!, vecteurs[1 + j++]!) >= SEUIL_PROCHE_SENS);
	} catch {
		return parMots;
	}
}

/** Énoncé d'un fait indexé : `Trouve.texte` est « énoncé\ncitation » ; l'énoncé tient sur une seule ligne, c'est donc la première. */
const enonceDe = (trouve: Trouve) => trouve.texte.split('\n')[0]!;

/** Dossier de la fiche cible (« » à la racine). */
function dossierDe(chemin: string): string {
	const i = chemin.lastIndexOf('/');
	return i < 0 ? '' : chemin.slice(0, i);
}

/**
 * Faits très proches de la demande (même chose dite, en mots ou en sens : `memeSens`), dans le dossier de la fiche cible puis partout, sans
 * seuil de rappel, à confirmer inclus. Un fait de même énoncé exact n'est pas un proche (le chemin d'écriture le
 * traite) ; s'il est dans la fiche cible, la demande est un doublon et rien n'est rendu.
 */
export async function prochesDeFait(dep: Dependances, demande: DemandeFait): Promise<Trouve[]> {
	const chemin = cheminDeFiche(demande.fiche)!;
	const base = { texte: demande.texte, inclureAConfirmer: true, genres: ['fait' as const], limite: LIMITE, sansSeuil: true, dedoublonner: false };
	const perimetre = dossierDe(chemin);
	const trouves = new Map<string, Trouve>();
	await synchroniser(dep, SANS_EXTRACTION);
	const options = optionsDesProches(dep);
	if (perimetre !== '') for (const t of await chercherSansSynchro(dep, { ...base, perimetre }, options)) trouves.set(t.id, t);
	for (const t of await chercherSansSynchro(dep, base, options)) trouves.set(t.id, t);

	const cherche = normaliser(demande.texte);
	const candidats: Trouve[] = [];
	for (const trouve of trouves.values()) {
		if (normaliser(enonceDe(trouve)) === cherche) {
			if (trouve.chemin === chemin) return [];
			continue;
		}
		candidats.push(trouve);
	}
	const memes = await memeSens(dep, demande.texte, candidats.map(enonceDe), options.fin);

	return candidats.filter((_, i) => memes[i]);
}

/**
 * Consignes de même portée très proches de la demande (en mots ou en sens : `memeSens`). Une consigne de même texte exact (répétition, traitée par le
 * chemin d'écriture) l'emporte : alors aucun proche n'est rendu.
 */
export async function prochesDeConsigne(dep: Dependances, demande: DemandeConsigne): Promise<Trouve[]> {
	const portee = ecrirePortee(demande.portee);
	await synchroniser(dep, SANS_EXTRACTION);
	const cherche = normaliser(demande.texte);
	// Répétition exacte : vérifiée sur toutes les consignes de même portée, sans dépendre du nombre de candidats.
	const portees = new Map<string, string | null>();
	for (const e of await dep.index.elements({ genres: ['consigne'] })) {
		if (e.portee !== portee) continue;
		if (normaliser(e.texte) === cherche) return [];
		portees.set(e.id, e.portee);
	}
	const options = optionsDesProches(dep);
	const trouves = await chercherSansSynchro(dep, { texte: demande.texte, genres: ['consigne'], limite: LIMITE_CONSIGNE, sansSeuil: true, dedoublonner: false }, options);
	const candidats = trouves.filter((t) => portees.has(t.id));
	const memes = await memeSens(dep, demande.texte, candidats.map((t) => t.texte), options.fin);

	return candidats.filter((_, i) => memes[i]).slice(0, LIMITE);
}
