/**
 * Avancement de la note de confiance vers ses premiers % (page Entraîner, « Vers les vrais résultats ») : tant qu'aucun modèle
 * ne passe « les % sont justes », ce qui manque en volume pour que ce verdict veuille dire quelque chose. Quatre volumes, que
 * l'utilisateur fait avancer en jugeant (deux verdicts du 29/11/2026) : fiches jugées (paires), fiches jugées utiles, sessions
 * jugées, messages « Rien d'utile ici » (et leurs sessions). L'avancement est celui du plus en retard, qui bloque. Pur.
 */
import { CRITERES } from './acceptation-note.ts';
import type { MesuresDuModele } from './modele-de-note.ts';

export type NomDeVolume = 'paires' | 'utiles' | 'sessions' | 'silences';
/** Un volume : `fait` sur `cible` ; les silences disent aussi leurs sessions. */
export type Volume = { nom: NomDeVolume; fait: number; cible: number; sessions?: { fait: number; cible: number } };

const part = (fait: number, cible: number): number => Math.min(1, cible <= 0 ? 1 : fait / cible);

/**
 * Les quatre volumes d'un modèle mesuré. Un modèle mesuré avant les deux verdicts n'a pas les volumes de la calibration : 0
 * (le prochain apprentissage les mesure) ; sans les sessions des silences (avant la 1.11.5) : seuls les messages comptent.
 */
export function volumesDe(m: Pick<MesuresDuModele, 'pairesJugees' | 'utiles' | 'sessionsJugees' | 'silences' | 'sessionsSilence'>): Volume[] {
	return [
		{ nom: 'paires', fait: m.pairesJugees ?? 0, cible: CRITERES.pairesMin },
		{ nom: 'utiles', fait: m.utiles ?? 0, cible: CRITERES.utilesMin },
		{ nom: 'sessions', fait: m.sessionsJugees ?? 0, cible: CRITERES.sessionsJugeesMin },
		{
			nom: 'silences',
			fait: m.silences,
			cible: CRITERES.silencesMin,
			...(m.sessionsSilence === undefined ? {} : { sessions: { fait: m.sessionsSilence, cible: CRITERES.sessionsSilenceMin } }),
		},
	];
}

/** La part d'un volume (les silences : le moins avancé des messages et de leurs sessions). */
export function partDuVolume(v: Volume): number {
	return Math.min(part(v.fait, v.cible), v.sessions === undefined ? 1 : part(v.sessions.fait, v.sessions.cible));
}

/** L'avancement : la part du volume le plus en retard, de 0 à 1. */
export function avancementDes(volumes: readonly Volume[]): number {
	return volumes.reduce((min, v) => Math.min(min, partDuVolume(v)), 1);
}
