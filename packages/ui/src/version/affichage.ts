import type { VersionInterface } from '@mnemo/commun';
import type { OngletMemoire, Vue } from '../navigation.tsx';

/** Ce que chaque version affiche. Les composants lisent cette table et ne comparent jamais le nom de la version. */
export type Affichage = {
	vues: readonly Vue[];
	ongletsMemoire: readonly OngletMemoire[];
	ongletMemoireParDefaut: OngletMemoire;
	/** Accès permanent à l'Archiviste ; sinon son bouton ne paraît que s'il attend une réponse. */
	archiviste: boolean;
	/** Barre du haut de Sessions ; sinon ses gestes passent dans la barre de titre. */
	barreDeSessions: boolean;
	/** Barre du bas complète (coffre, fiches, terminaux, connexion) ; sinon le numéro de version seul. */
	barreStatut: boolean;
	/** Bouton des modèles locaux dans la barre de titre. */
	boutonModeles: boolean;
	pastilleMemoire: boolean;
	/** ➤ et ✗ de chaque fiche du panneau Contexte toujours affichés ; sinon au survol de la ligne. */
	gestesDuContexteVisibles: boolean;
	reglagesAvances: boolean;
	/** Capacités et plugins d'un agent. */
	equipementAvance: boolean;
	/** Filtres, lecture, légende et profondeur du graphe ; sinon l'arbre des fiches est à sa gauche. */
	outilsDuGraphe: boolean;
};

export type VersionAffichee = Exclude<VersionInterface, 'a_choisir'>;

export const AFFICHAGES: Record<VersionAffichee, Affichage> = {
	complete: {
		vues: ['sessions', 'memoire', 'reglages'],
		ongletsMemoire: ['archiviste', 'fichiers', 'graphe', 'entrainer'],
		ongletMemoireParDefaut: 'archiviste',
		archiviste: true,
		barreDeSessions: true,
		barreStatut: true,
		boutonModeles: true,
		pastilleMemoire: true,
		gestesDuContexteVisibles: false,
		reglagesAvances: true,
		equipementAvance: true,
		outilsDuGraphe: true,
	},
	simplifiee: {
		vues: ['sessions', 'agents', 'memoire', 'reglages'],
		ongletsMemoire: ['fichiers', 'graphe', 'appris'],
		ongletMemoireParDefaut: 'fichiers',
		archiviste: false,
		barreDeSessions: false,
		barreStatut: false,
		boutonModeles: false,
		pastilleMemoire: false,
		gestesDuContexteVisibles: true,
		reglagesAvances: false,
		equipementAvance: false,
		outilsDuGraphe: false,
	},
};

export const versionAffichee = (reglage: VersionInterface): VersionAffichee => (reglage === 'simplifiee' ? 'simplifiee' : 'complete');
