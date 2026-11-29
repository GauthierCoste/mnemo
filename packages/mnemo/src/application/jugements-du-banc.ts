/**
 * Les jugements validés du banc du contexte (`.mnemo/banc-contexte.json`), tels que l'apprentissage de la note les lit : quels
 * messages se rejouent, et les jugements « pertinente » ou « non pertinente » de leurs candidates. Léger (aucun module de
 * l'apprentissage) : le hook le charge pour l'a priori de la fiche.
 */
import { SESSION_MANUELLE } from '../domaine/acceptation-note.ts';
import type { JugementDeFiche } from '../domaine/apriori-fiche.ts';
import type { CasContexte } from './banc-contexte.ts';

/** Un message se rejoue s'il a des candidates, n'est pas sauté, et porte au moins un jugement (ou est marqué silence). */
export const rejouable = (c: CasContexte): boolean =>
	c.candidates !== undefined && c.candidates.length > 0 && c.saute !== true && (c.silence || Object.keys(c.jugements ?? {}).length > 0);

/**
 * Les jugements validés des messages rejouables, pour l'a priori de la fiche au hook : ceux des candidates jugées pertinentes ou
 * non (ni indécises, ni non jugées), session d'origine (`manuel` sans elle), instant du message (0 sans lui). Comme à
 * l'apprentissage (`jugementsDesMessages`), les jugements des fiches changées depuis l'extraction comptent, et ceux des cas
 * calculés par d'autres modèles aussi : un jugement reste un jugement.
 */
export function jugementsDesCas(cas: readonly CasContexte[]): JugementDeFiche[] {
	return cas.filter(rejouable).flatMap((c) =>
		(c.candidates ?? []).flatMap((x): JugementDeFiche[] => {
			const j = c.jugements?.[x.chemin];
			return j === 'pertinente' || j === 'non_pertinente' ? [{ fiche: x.chemin, session: c.session ?? SESSION_MANUELLE, instantMs: c.horodatageMs ?? 0, utile: j === 'pertinente' }] : [];
		}),
	);
}
