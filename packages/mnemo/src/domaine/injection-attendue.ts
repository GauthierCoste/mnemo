/**
 * Où en est le verdict « Mnemo injecte seul » (page Entraîner, deux verdicts du 29/11/2026) : l'état vrai de l'injection
 * automatique, d'après l'état et les mesures de chaque niveau. Il attend d'abord des % justes ; puis la preuve de sa précision
 * (critère séquentiel : `injectionsRequises`), qui vient des fiches que la note met au-dessus du seuil : quand elles sont trop
 * rares, juger plus n'y fait presque rien, c'est la note qui doit devenir plus fine. Pur.
 */
import { CRITERES, injectionsRequises, paliersSequentiels, REGLAGE_PAR_DEFAUT } from './acceptation-note.ts';
import type { ModeleDeNote, NiveauDeNote } from './modele-de-note.ts';
import { NIVEAUX_DE_NOTE } from './modele-de-note.ts';
import type { EtatDuModele } from './note-de-confiance.ts';
import { criteresEnClair } from './verdict-note.ts';

/** Au-delà de tant de messages jugés de plus pour finir la preuve, l'injection attend une note plus fine, pas plus de jugements. */
export const MESSAGES_RAISONNABLES = 300;

export type EtatDeLInjection =
	/** Aucun niveau ne donne de % justes : l'injection attend d'abord ce verdict. */
	| { genre: 'attend_pourcents' }
	/** Un niveau injecte seul au-dessus de `seuil`. */
	| { genre: 'active'; niveau: NiveauDeNote; seuil: number }
	/** Accepté, mais coupé par le suivi des injections. */
	| { genre: 'coupee'; niveau: NiveauDeNote }
	/**
	 * Calibré, la preuve de la précision n'est pas faite : `injections` simulées au-dessus de `seuil` dont `erreurs` fausses, il
	 * en faut `requises` (null : précision exigée impossible à prouver) ; `paliers` du critère séquentiel ; `parCentMessages` :
	 * injections simulées pour 100 messages jugés ; `messagesEnPlus` : messages jugés de plus, au même rythme, pour finir la
	 * preuve (null : aucune fiche au-dessus du seuil) ; `noteTropRare` : plus de `MESSAGES_RAISONNABLES` (ou aucune).
	 */
	| {
			genre: 'attend_preuve';
			niveau: NiveauDeNote;
			seuil: number;
			precision: number;
			injections: number;
			erreurs: number;
			requises: number | null;
			paliers: { erreurs: number; injections: number }[];
			sessions: { fait: number; cible: number };
			parCentMessages: number;
			messagesEnPlus: number | null;
			noteTropRare: boolean;
	  }
	/** Calibré, assez d'injections simulées, mais un autre critère manque (`criteres`, en clair). */
	| { genre: 'refusee'; niveau: NiveauDeNote; seuil: number; criteres: string[] };

type Niveau = { niveau: NiveauDeNote; etat: EtatDuModele; modele: Pick<ModeleDeNote, 'accepte' | 'calibre' | 'origine' | 'refus' | 'refusCalibration' | 'mesures'> };

/** L'état de l'injection automatique : un niveau accepté d'abord, puis coupé, puis le calibré le plus avancé dans sa preuve. */
export function etatDeLInjection(niveaux: readonly Niveau[]): EtatDeLInjection {
	const ordonnes = [...niveaux].sort((a, b) => NIVEAUX_DE_NOTE.indexOf(a.niveau) - NIVEAUX_DE_NOTE.indexOf(b.niveau));
	const accepte = ordonnes.find((n) => n.etat === 'accepte');
	if (accepte !== undefined) return { genre: 'active', niveau: accepte.niveau, seuil: accepte.modele.mesures?.seuil ?? REGLAGE_PAR_DEFAUT.seuil };
	const coupe = ordonnes.find((n) => n.etat === 'coupe');
	if (coupe !== undefined) return { genre: 'coupee', niveau: coupe.niveau };
	const calibres = ordonnes.filter((n) => n.etat === 'calibre' && n.modele.mesures !== null);
	if (calibres.length === 0) return { genre: 'attend_pourcents' };
	const n = calibres.reduce((a, b) => (b.modele.mesures!.injections > a.modele.mesures!.injections ? b : a));
	const m = n.modele.mesures!;
	const precision = m.precisionExigee ?? REGLAGE_PAR_DEFAUT.precision;
	const justes = m.justes ?? Math.round((m.precisionPessimiste ?? 0) * m.injections);
	const erreurs = m.injections - justes;
	const requises = injectionsRequises(erreurs, precision);
	if (requises !== null && m.injections >= requises) return { genre: 'refusee', niveau: n.niveau, seuil: m.seuil, criteres: criteresEnClair(n.modele, n.etat) };
	const messagesEnPlus = requises === null || m.injectionsParMessage <= 0 ? null : Math.ceil((requises - m.injections) / m.injectionsParMessage);
	return {
		genre: 'attend_preuve',
		niveau: n.niveau,
		seuil: m.seuil,
		precision,
		injections: m.injections,
		erreurs,
		requises,
		paliers: paliersSequentiels(precision),
		sessions: { fait: m.sessions, cible: CRITERES.sessionsMin },
		parCentMessages: m.injectionsParMessage * 100,
		messagesEnPlus,
		noteTropRare: messagesEnPlus === null || messagesEnPlus > MESSAGES_RAISONNABLES,
	};
}
