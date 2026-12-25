import type { AvecAvertissements } from '@mnemo/commun';
import { annulationEnVigueur, defaireEcriture, estEcritureAnnulable, estIdentifiantDeCommit, messageDAnnulation } from '../domaine/annulation.ts';
import type { Contenu, FichierDuCommit } from '../domaine/annulation.ts';
import { cleDeCasse, positionDeFiche } from '../domaine/chemin.ts';
import { analyserFiche } from '../domaine/fiche.ts';
import { normaliserCible } from '../domaine/elements.ts';
import { liensEcrits } from '../domaine/liens-ecrits.ts';
import { ancreDeSuite } from '../domaine/renumerotation.ts';
import { aujourdhui, cheminDeFiche, dossiersManquants, ecrireEtCommiter, enFichier, sousVerrou, varianteDeCasse } from './commun.ts';
import { lireLaMemoire, memoireDe } from './entretien/memoire-lue.ts';
import type { MemoireLue } from './entretien/memoire-lue.ts';
import { annulationsConnues } from './fil.ts';
import type { Dependances } from './ports.ts';
import { reindexerApresEcriture } from './synchroniser.ts';

export type ResultatAnnulation =
	| ({ statut: 'annule'; commit: string; fiches: string[] } & AvecAvertissements)
	| { statut: 'inconnu'; motif: string }
	/** Rien n'est écrit : ce que le commit avait écrit a changé depuis, est déjà annulé, ou ne s'annule pas. */
	| { statut: 'conflit'; motif: string };

const conflit = (motif: string): ResultatAnnulation => ({ statut: 'conflit', motif: `Rien n'est annulé : ${motif}.` });

/** Types des fiches créées d'office avec une autre : gardées si elles servent encore. */
const TYPES_D_ACCOMPAGNEMENT: readonly string[] = ['dossier', 'source'];

const idDe = (chemin: string, texte: string): string => analyserFiche(chemin, texte).fiche.id;

/** Contenu voulu de chaque fichier du commit une fois celui-ci défait ; une fiche déplacée est suivie par son `id`. */
function contenusDefaits(fichiers: readonly FichierDuCommit[], actuelDe: (chemin: string) => Contenu, jour: string): Map<string, Contenu> | string {
	const voulus = new Map<string, Contenu>();
	const departs = new Map<string, FichierDuCommit>();
	for (const f of fichiers) {
		const id = f.avant !== null && f.apres === null ? idDe(f.chemin, f.avant) : '';
		if (id !== '') departs.set(id, f);
	}
	const suivis = new Set<string>();
	for (const f of fichiers) {
		const depart = f.avant === null && f.apres !== null ? departs.get(idDe(f.chemin, f.apres)) : undefined;
		if (depart === undefined) continue;
		if (actuelDe(f.chemin) === null) return `${f.chemin} a été supprimée ou déplacée depuis`;
		if (actuelDe(depart.chemin) !== null) return `une autre fiche occupe ${depart.chemin}`;
		const r = defaireEcriture(f.chemin, { avant: depart.avant, apres: f.apres }, actuelDe(f.chemin), jour);
		if ('conflit' in r) return r.conflit;
		voulus.set(depart.chemin, r.contenu);
		voulus.set(f.chemin, null);
		suivis.add(depart.chemin).add(f.chemin);
	}
	for (const f of fichiers) {
		if (suivis.has(f.chemin)) continue;
		const r = defaireEcriture(f.chemin, f, actuelDe(f.chemin), jour);
		if ('conflit' in r) return r.conflit;
		voulus.set(f.chemin, r.contenu);
	}
	return voulus;
}

const ancresDe = (chemin: string, texte: string): string[] => analyserFiche(chemin, texte).fiche.faits.flatMap((l) => ('fait' in l && l.fait.ancre !== undefined ? [l.fait.ancre] : []));

/**
 * Retire de `voulus` la suppression des fiches d'accompagnement qui servent encore ; motif si une autre fiche à supprimer,
 * ou une information à retirer, est citée par ce qui reste.
 */
function garderCeQuiSert(memoire: MemoireLue, voulus: Map<string, Contenu>, deplacees: ReadonlyMap<string, string>): string | null {
	const actuel = memoire.textes;
	const restants = new Map(actuel);
	for (const [chemin, contenu] of voulus) if (contenu !== null) restants.set(chemin, contenu);
	const apres = memoireDe(restants, memoire);
	const partantes = new Set([...voulus].filter(([chemin, contenu]) => contenu === null && actuel.has(chemin)).map(([chemin]) => chemin));

	const usage = (chemin: string): string | null => {
		const citante = apres.citeePar(chemin).find((c) => !partantes.has(c));
		if (citante !== undefined) return `${chemin} est citée par ${citante}`;
		const dossier = positionDeFiche(chemin);
		// une fiche simple devenue celle d'un dossier existant le laisse comme avant ; un dossier déplacé n'avait que ses fiches
		const depart = deplacees.get(chemin);
		if (dossier === chemin || (depart !== undefined && positionDeFiche(depart) === depart)) return null;
		const contenue = [...restants.keys()].find((c) => !partantes.has(c) && cleDeCasse(c).startsWith(`${cleDeCasse(dossier)}/`));
		return contenue === undefined ? null : `${chemin} est la fiche d'un dossier qui contient ${contenue}`;
	};
	// garder une fiche peut en rendre une autre utile (la fiche de son dossier)
	for (let change = true; change; ) {
		change = false;
		for (const chemin of partantes) {
			const motif = usage(chemin);
			if (motif === null) continue;
			if (deplacees.has(chemin) || !TYPES_D_ACCOMPAGNEMENT.includes(analyserFiche(chemin, actuel.get(chemin)!).fiche.type)) return motif;
			partantes.delete(chemin);
			voulus.delete(chemin);
			change = true;
		}
	}

	const retirees = new Map<string, Set<string>>();
	for (const [chemin, contenu] of voulus) {
		if (contenu === null || !actuel.has(chemin)) continue;
		const gardees = new Set(ancresDe(chemin, contenu));
		const parties = ancresDe(chemin, actuel.get(chemin)!).filter((a) => !gardees.has(a));
		if (parties.length > 0) retirees.set(chemin, new Set(parties));
	}
	if (retirees.size === 0) return null;
	for (const [autre, texte] of restants) {
		if (partantes.has(autre)) continue;
		for (const lien of liensEcrits(texte)) {
			const ancre = ancreDeSuite(lien.suite);
			const visee = ancre === null ? null : apres.designee(lien.cible);
			if (visee !== null && retirees.get(visee)?.has(ancre!)) return `l'information ^${ancre} de ${visee} est citée par ${autre}`;
		}
	}
	return null;
}

/** Motif si un texte rétabli ramène un lien qui ne désigne aucune fiche une fois l'annulation faite, sinon null. */
function motifLienPerdu(memoire: MemoireLue, voulus: ReadonlyMap<string, Contenu>): string | null {
	const restants = new Map(memoire.textes);
	for (const [chemin, contenu] of voulus) {
		if (contenu === null) restants.delete(chemin);
		else restants.set(chemin, contenu);
	}
	const apres = memoireDe(restants, memoire);
	for (const [chemin, contenu] of voulus) {
		if (contenu === null) continue;
		const presents = new Set(liensEcrits(memoire.textes.get(chemin) ?? '').map((l) => normaliserCible(l.cible)));
		for (const { cible } of liensEcrits(contenu)) {
			const visee = normaliserCible(cible);
			if (visee !== null && !presents.has(visee) && apres.designee(cible) === null) return `${chemin} citerait ${visee}, qui n'existe plus`;
		}
	}
	return null;
}

/** Motif si une fiche à recréer existe déjà ailleurs (même `id`) ou à la casse près, sinon null. */
function motifRecreation(memoire: MemoireLue, voulus: ReadonlyMap<string, Contenu>): string | null {
	const recreees = [...voulus].filter(([chemin, contenu]) => contenu !== null && !memoire.textes.has(chemin)) as [string, string][];
	if (recreees.length === 0) return null;
	const restantes = [...memoire.textes].filter(([chemin]) => voulus.get(chemin) !== null);
	const parId = new Map(restantes.map(([chemin, texte]) => [idDe(chemin, texte), chemin]));
	for (const [chemin, contenu] of recreees) {
		const id = idDe(chemin, contenu);
		if (id !== '' && parId.has(id)) return `${chemin} existe maintenant sous ${parId.get(id)!}`;
		const variante = varianteDeCasse(restantes.map(([c]) => c), chemin);
		if (variante !== null) return variante.replace(/\.$/u, '');
	}
	return null;
}

/**
 * Annule l'écriture du commit `id` : sa différence est défaite dans les fiches actuelles, en un commit
 * `mnemo: annule <hash> …`, sous verrou, puis l'index est remis à jour. Tout ou rien. Annuler ce commit rétablit l'écriture.
 */
export async function annulerEcriture(dep: Dependances, id: string): Promise<ResultatAnnulation> {
	if (!estIdentifiantDeCommit(id)) return { statut: 'inconnu', motif: 'Identifiant de commit invalide.' };
	const resultat = await sousVerrou<ResultatAnnulation>(dep, async () => {
		const commit = await dep.historique.contenuDuCommit(id);
		if (commit === null) return { statut: 'inconnu', motif: `Le commit ${id} n'existe pas dans l'historique de la mémoire.` };
		const chemins = commit.fichiers.map((f) => f.chemin);
		if (!estEcritureAnnulable(commit.message, chemins) || chemins.some((c) => cheminDeFiche(c) !== c)) return conflit('ce commit n\'est pas une écriture qui s\'annule');
		const deja = annulationEnVigueur(await annulationsConnues(dep), commit.hash);
		if (deja !== null) return conflit(`cette écriture est déjà annulée par ${deja}`);

		const memoire = await lireLaMemoire(dep);
		const voulus = contenusDefaits(commit.fichiers, (chemin) => memoire.textes.get(chemin) ?? null, aujourdhui(dep));
		if (typeof voulus === 'string') return conflit(voulus);
		const recreation = motifRecreation(memoire, voulus);
		if (recreation !== null) return conflit(recreation);
		const deplacees = new Map<string, string>();
		for (const f of commit.fichiers) {
			const depart = f.avant === null && voulus.get(f.chemin) === null ? departDe(commit.fichiers, f) : undefined;
			if (depart !== undefined) deplacees.set(f.chemin, depart);
		}
		const utile = garderCeQuiSert(memoire, voulus, deplacees);
		if (utile !== null) return conflit(utile);
		const lienPerdu = motifLienPerdu(memoire, voulus);
		if (lienPerdu !== null) return conflit(lienPerdu);

		const aEcrire: { chemin: string; texte: string }[] = [];
		const aSupprimer: string[] = [];
		for (const [chemin, contenu] of voulus) {
			const actuel = memoire.textes.get(chemin) ?? null;
			if (contenu === actuel) continue;
			if (contenu === null) aSupprimer.push(chemin);
			else aEcrire.push({ chemin, texte: contenu });
		}
		if (aEcrire.length === 0 && aSupprimer.length === 0) return conflit('ce que ce commit avait écrit n\'est plus dans la mémoire, ou sert encore à d\'autres fiches');
		for (const { chemin } of aEcrire.filter((f) => !memoire.textes.has(f.chemin))) {
			const dossiers = await dossiersManquants(dep, chemin);
			if (typeof dossiers === 'string') return conflit(dossiers.replace(/\.$/u, ''));
			for (const d of dossiers) if (!aEcrire.some((f) => f.chemin === d.chemin)) aEcrire.push(enFichier(dep, d));
		}
		const hash = await ecrireEtCommiter(dep, aEcrire, messageDAnnulation(commit.hash, commit.message), aSupprimer);
		return { statut: 'annule', commit: hash, fiches: [...aEcrire.map((f) => f.chemin), ...aSupprimer] };
	});
	return resultat.statut === 'annule' ? { ...resultat, ...(await reindexerApresEcriture(dep)) } : resultat;
}

/** Chemin d'où le commit a déplacé `f`, qu'il a créée : celui de la fiche de même `id` qu'il a retirée. */
function departDe(fichiers: readonly FichierDuCommit[], f: FichierDuCommit): string | undefined {
	const id = f.apres === null ? '' : idDe(f.chemin, f.apres);
	return id === '' ? undefined : fichiers.find((g) => g.avant !== null && g.apres === null && idDe(g.chemin, g.avant) === id)?.chemin;
}
