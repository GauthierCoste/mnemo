/**
 * Les verdicts d'un modèle de note en mots simples (spec « entraîner la note », D9 ; deux verdicts du 29/11/2026) : une phrase
 * par état, et chaque critère manqué (`refus` de l'apprentissage, `domaine/acceptation-note.ts` et
 * `application/apprendre-note.ts`) traduit pour l'utilisateur. Un critère inconnu est rendu tel quel. Vocabulaire : « note de
 * confiance », « injecter », jamais « servir ».
 */
import { REGLAGE_PAR_DEFAUT } from './acceptation-note.ts';
import { estCalibre, plafondDu, REFUS_ANCIEN, REFUS_DEPART, refusDeCalibration } from './modele-de-note.ts';
import type { ModeleDeNote } from './modele-de-note.ts';
import type { EtatDuModele } from './note-de-confiance.ts';

/** Le seuil où le modèle a été mesuré (`mesures.seuil`), en % ; sans mesure : le seuil par défaut. */
export const seuilMesure = (modele: Pick<ModeleDeNote, 'mesures'>): number => modele.mesures?.seuil ?? REGLAGE_PAR_DEFAUT.seuil;
const enPourcent = (seuil: number): string => `${Math.round(seuil * 100)} %`;

/** Le verdict en une phrase ; `seuil` : celui où le modèle a été mesuré ; `plafond` : jusqu'où ses % sont vérifiés (0 à 1). */
export function verdictEnClair(etat: EtatDuModele, seuil: number = REGLAGE_PAR_DEFAUT.seuil, plafond = 1): string {
	switch (etat) {
		case 'accepte':
			return `Accepté : les % sont justes et Mnemo injecte seul au-dessus de ${enPourcent(seuil)}`;
		case 'calibre':
			// l'injection seule a sa propre ligne (page Entraîner) : le verdict ne dit que les %
			return `Calibré : les % sont justes${plafond < 1 ? ` jusqu'à ${enPourcent(plafond)}, au-delà « plus de ${enPourcent(plafond)} »` : ''}`;
		case 'coupe':
			return 'Accepté, mais injection automatique coupée : trop de fiches injectées par Mnemo ont été écartées';
		case 'refuse':
			return 'Refusé : la note ordonne le classement, sans %';
		case 'depart':
			return 'Note de départ, à entraîner : elle ordonne le classement, sans %';
		case 'non_appris':
			return "Pas encore entraînée : le classement suit l'ordre de la recherche, sans %";
	}
}

/** Nombre écrit à la française (virgule décimale). */
const fr = (texte: string): string => texte.replace(/(\d)\.(\d)/gu, '$1,$2');

/** Accords : « 1 venu de 1 session », « 4 venus de 2 sessions ». */
const venus = (n: string): string => (Number(n) > 1 ? 'venus' : 'venu');
const sessions = (n: string): string => `${n} ${Number(n) > 1 ? 'sessions' : 'session'}`;
const fausses = (n: string): string => (Number(n) === 0 ? 'aucune fausse' : Number(n) === 1 ? 'une fausse' : `${n} fausses`);

/** Le critère séquentiel manqué (et sa forme d'avant les deux verdicts, un nombre fixe d'injections). */
const VOLUME = /^(\d+) injections simulées dont (\d+) fausses \(au moins (.+) pour \d+ fausses\)$/u;
const VOLUME_ANCIEN = /^(\d+) injections simulées \(au moins (\d+)\)$/u;
/**
 * Les critères de précision : sans assez de fiches injectées (`VOLUME` manqué), ils mesurent quelques fiches seulement et ne
 * disent rien de plus ; ils ne sont alors pas montrés.
 */
const PRECISION = [/^précision /u, /^borne basse de Wilson /u, /^un découpage des sessions donne une précision /u];

/** Chaque forme de critère manqué et sa phrase simple, au seuil `SEUIL` où le modèle a été mesuré. */
const traductions = (SEUIL: string): readonly [RegExp, (...m: string[]) => string][] => [
	// « les % sont justes »
	[/^(\d+) paires jugées \(au moins (\d+)\)$/u, (n, min) => `trop peu de fiches jugées : ${n} jugements, il en faut ${min}`],
	[/^(\d+) fiches utiles jugées \(au moins (\d+)\)$/u, (n, min) => `trop peu de fiches jugées utiles : ${n}, il en faut ${min}`],
	[/^(\d+) sessions réelles jugées \(au moins (\d+)\)$/u, (n, min) => `trop peu de sessions jugées : ${n}, il en faut ${min}`],
	[/^pente de calibration (.+) \(entre (.+) et (.+)\)$/u, (x, a, b) => `les % ne suivent pas assez ce qui est utile (pente ${fr(x)}, attendue entre ${fr(a)} et ${fr(b)})`],
	[
		/^observé \/ annoncé (.+) \(entre (.+) et (.+)\)$/u,
		(x, a, b) => `les % annoncent trop ou trop peu : ${fr(x)} fiche utile pour une annoncée, il en faut entre ${fr(a)} et ${fr(b)}`,
	],
	[/^gain de log-loss (.+) au pire découpage \(au-dessus de (.+)\)$/u, (x) => `selon les sessions mises de côté, la note ne prédit pas mieux que la moyenne (gain ${fr(x)})`],
	[/^% vérifiés jusqu'à (.+) \(au moins (.+)\)$/u, (x, min) => `les % ne sont vérifiés que jusqu'à ${fr(x)}, il en faut au moins ${fr(min)}`],
	[
		/^pas assez de messages silence : (\d+) de (\d+) sessions réelles \(au moins (\d+) de (\d+)\)$/u,
		(n, s, min, smin) => `trop peu de messages « Rien d'utile ici » : ${n} ${venus(n)} de ${sessions(s)}, il en faut ${min} ${venus(min)} de ${smin}`,
	],
	// « Mnemo injecte seul »
	[VOLUME, (n, e, min) => `trop peu de fiches que Mnemo injecterait (note au-dessus de ${SEUIL}) : ${n} dont ${fausses(e)}, il en faut ${min}`],
	[VOLUME_ANCIEN, (n, min) => `trop peu de fiches que Mnemo injecterait (note au-dessus de ${SEUIL}) : ${n}, il en faut ${min}`],
	[/^(\d+) sessions réelles servies \(au moins (\d+)\)$/u, (n, min) => `trop peu de sessions où Mnemo injecterait : ${n}, il en faut ${min}`],
	[/^précision au 2,5e centile du bootstrap (.+) \(au moins (.+)\)$/u, (x, min) => `précision trop variable d'un tirage à l'autre : ${fr(x)} au pire, il en faut ${fr(min)}`],
	[/^précision - \(au moins (.+)\)$/u, () => `aucune fiche au-dessus de ${SEUIL} pour mesurer la précision de l'injection`],
	[
		/^précision (.+) \(au moins (.+)\)$/u,
		(x, min) => `les fiches que Mnemo injecterait ne sont utiles que ${fr(x)} du temps (non jugées comptées inutiles), il en faut ${fr(min)}`,
	],
	[/^borne basse de Wilson (.+) \(au moins (.+)\)$/u, (x, min) => `trop peu de jugements pour être sûr de la précision : ${fr(x)} au pire, il en faut ${fr(min)}`],
	[/^(.+) des messages silence servis \(au plus (.+)\)$/u, (x, max) => `Mnemo injecterait une fiche dans ${fr(x)} des messages où rien n'est utile, ${fr(max)} au plus`],
	[/^(.+) injection par message \(au plus (.+)\)$/u, (x, max) => `trop d'injections par message : ${fr(x)}, ${fr(max)} au plus`],
	[
		/^un découpage des sessions donne une précision de (.+) \(au moins (.+) à chaque découpage\)$/u,
		(x, min) => `précision instable selon les sessions mises de côté : ${fr(x)} au pire, il en faut ${fr(min)}`,
	],
	// les deux
	[/^modèles installés inconnus$/u, () => 'les modèles locaux de cette machine sont inconnus : les installer (mnemo modeles installer)'],
	[
		/^identité des modèles absente sur (\d+) cas/u,
		(n) => `${n} messages préparés sans l'identité des modèles locaux : les préparer de nouveau (mnemo banc contexte --completer)`,
	],
	[/^aucune paire jugée pour ce niveau$/u, () => 'aucune fiche jugée utile ou pas utile pour ce niveau'],
	[/^pas encore appris$/u, () => 'pas encore entraînée'],
];

/** Un critère manqué en clair, au seuil `seuil` où le modèle a été mesuré ; inconnu : tel quel. */
export function critereEnClair(refus: string, seuil: number = REGLAGE_PAR_DEFAUT.seuil): string {
	if (refus === REFUS_DEPART) return 'note de départ livrée avec Mnemo, pas encore entraînée sur les jugements';
	if (refus === REFUS_ANCIEN) return 'apprise avant les deux verdicts (% justes, injection seule) : à entraîner de nouveau';
	for (const [forme, phrase] of traductions(enPourcent(seuil))) {
		const m = forme.exec(refus);
		if (m !== null) return phrase(...m.slice(1));
	}
	return refus;
}

/** Les critères du verdict « Mnemo injecte seul » manqués : les refus qui ne sont pas ceux des %. */
export function refusDInjection(modele: Pick<ModeleDeNote, 'accepte' | 'calibre' | 'origine' | 'refus' | 'refusCalibration'>): string[] {
	const desPourcents = new Set(refusDeCalibration(modele));
	return modele.refus.filter((r) => !desPourcents.has(r));
}

/**
 * Les critères manqués du verdict suivant, en clair : pour un modèle qui ne donne pas de %, ceux de « les % sont justes » ; pour
 * un modèle calibré, ceux de « Mnemo injecte seul » ; aucun pour un accepté (ou coupé). Un modèle qui passe un verdict que l'état
 * refuse a été appris avec d'autres modèles locaux (ou d'autres réglages du signal de session) : c'est dit.
 */
export function criteresEnClair(modele: Pick<ModeleDeNote, 'accepte' | 'calibre' | 'origine' | 'refus' | 'refusCalibration' | 'mesures'>, etat: EtatDuModele): string[] {
	if (etat === 'refuse' && (modele.accepte || estCalibre(modele))) return ["apprise avec d'autres modèles locaux ou d'autres réglages du signal de session : à entraîner de nouveau"];
	if (etat === 'accepte' || etat === 'coupe') return [];
	const seuil = seuilMesure(modele);
	if (etat === 'calibre') {
		const injection = refusDInjection(modele);
		const sansVolume = injection.some((r) => VOLUME.test(r) || VOLUME_ANCIEN.test(r));
		return (sansVolume ? injection.filter((r) => !PRECISION.some((forme) => forme.test(r))) : injection).map((r) => critereEnClair(r, seuil));
	}
	if (etat === 'non_appris') return modele.refus.map((r) => critereEnClair(r, seuil));
	return refusDeCalibration(modele).map((r) => critereEnClair(r, seuil));
}

/** Le plafond d'affichage d'un modèle dans son état : 0 sans % ; celui du modèle sinon (1 : aucun). */
export const plafondDansLEtat = (modele: Pick<ModeleDeNote, 'accepte' | 'calibre' | 'origine' | 'plafond'>, etat: EtatDuModele): number =>
	etat === 'accepte' || etat === 'coupe' ? (modele.plafond ?? 1) : etat === 'calibre' ? plafondDu(modele) : 0;
