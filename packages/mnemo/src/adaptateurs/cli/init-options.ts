import { LANGUES, VERSIONS_AU_CHOIX, type Langue, type VersionAuChoix } from '@mnemo/commun';
import type { IdMoteur } from '../../domaine/moteurs/moteur.ts';
import { MOTEURS_FACULTATIFS } from './moteurs-facultatifs.ts';
import { ErreurCli } from './erreurs.ts';

export const USAGE_INIT = `Usage : mnemo init [dossier] [--oui] [--json] [--mcp | --sans-mcp] ${MOTEURS_FACULTATIFS.map((m) => `[${m.optionInit}]`).join(' ')} [--modeles | --sans-modeles]
                  [--commande | --sans-commande] [--lanceur | --sans-lanceur] [--langue ${LANGUES.join('|')}]
                  [--interface ${VERSIONS_AU_CHOIX.join('|')}]`;

/** Une étape hors mémoire : `true` ou `false` si l'option est donnée (elle l'emporte sur le défaut et sur la question), sinon null. */
export type ChoixExplicite = boolean | null;

export type OptionsLuesInit = {
	dossier: string | undefined;
	oui: boolean;
	json: boolean;
	mcp: ChoixExplicite;
	/** Moteurs facultatifs où déclarer aussi le serveur MCP et installer les hooks de Mnemo (`--codex`, `--mistral` ; jamais sans). */
	moteurs: IdMoteur[];
	modeles: ChoixExplicite;
	commande: ChoixExplicite;
	lanceur: ChoixExplicite;
	/** `--langue <fr|en>` : la langue de l'interface (`interface.langue`) à écrire dans les réglages du dossier ; absente sans l'option. */
	langue?: Langue;
	/** `--interface <simplifiee|complete>` : la version de l'interface (`interface.version`) à écrire dans les réglages du dossier. */
	version?: VersionAuChoix;
};

const PAIRES = [
	['mcp', '--mcp', '--sans-mcp'],
	['modeles', '--modeles', '--sans-modeles'],
	['commande', '--commande', '--sans-commande'],
	['lanceur', '--lanceur', '--sans-lanceur'],
] as const;

/**
 * `<option> <valeur>` retirés des arguments (la valeur ne compte pas comme dossier) ; valeur manquante ou inconnue, option
 * répétée : erreur d'usage (code 2).
 */
function extraireValeur<T extends string>(args: string[], option: string, valeurs: readonly T[], inconnue: string): { reste: string[]; valeur: T | undefined } {
	const i = args.indexOf(option);
	if (i === -1) return { reste: args, valeur: undefined };
	const lue = args[i + 1];
	const attendues = valeurs.join(' ou ');
	if (lue === undefined || lue.startsWith('-')) throw new ErreurCli(`Option « ${option} » : valeur attendue (${attendues}).\n${USAGE_INIT}`, 2);
	const valeur = valeurs.find((v) => v === lue);
	if (valeur === undefined) throw new ErreurCli(`Option « ${option} » : ${inconnue} « ${lue} » (${attendues}).\n${USAGE_INIT}`, 2);
	const reste = [...args.slice(0, i), ...args.slice(i + 2)];
	if (reste.includes(option)) throw new ErreurCli(`Option « ${option} » donnée deux fois.\n${USAGE_INIT}`, 2);
	return { reste, valeur };
}

/** Arguments de `mnemo init` ; option inconnue, deux dossiers ou options contradictoires : erreur d'usage (code 2). */
export function lireOptionsInit(tous: string[]): OptionsLuesInit {
	const { reste: sansLangue, valeur: langue } = extraireValeur(tous, '--langue', LANGUES, 'langue inconnue');
	const { reste: args, valeur: version } = extraireValeur(sansLangue, '--interface', VERSIONS_AU_CHOIX, 'version inconnue');
	const connues = new Set<string>(['--oui', '--json', ...MOTEURS_FACULTATIFS.map((m) => m.optionInit), ...PAIRES.flatMap(([, avec, sans]) => [avec, sans])]);
	const inconnue = args.find((a) => a.startsWith('-') && !connues.has(a));
	if (inconnue !== undefined) throw new ErreurCli(`Option inconnue : « ${inconnue} ».\n${USAGE_INIT}`, 2);
	const positionnels = args.filter((a) => !a.startsWith('-'));
	if (positionnels.length > 1) throw new ErreurCli(USAGE_INIT, 2);
	const lues: OptionsLuesInit = {
		dossier: positionnels[0],
		oui: args.includes('--oui'),
		json: args.includes('--json'),
		mcp: null,
		moteurs: MOTEURS_FACULTATIFS.filter((m) => args.includes(m.optionInit)).map((m) => m.id),
		modeles: null,
		commande: null,
		lanceur: null,
		...(langue === undefined ? {} : { langue }),
		...(version === undefined ? {} : { version }),
	};
	for (const [cle, avec, sans] of PAIRES) {
		const oui = args.includes(avec);
		const non = args.includes(sans);
		if (oui && non) throw new ErreurCli(`Options contradictoires : « ${avec} » et « ${sans} ».\n${USAGE_INIT}`, 2);
		lues[cle] = oui ? true : non ? false : null;
	}
	return lues;
}
