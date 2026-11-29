/**
 * Les jugements du banc pour l'a priori de la fiche au hook (lot 3 de la note, 29/11/2026) : `.mnemo/banc-contexte.json`, relu
 * seulement s'il a changé (inode, date, taille) ; la table des jugements est gardée entre deux lectures (une lecture coûte une
 * vingtaine de millisecondes pour 200 messages jugés, une relecture inchangée un appel à `stat`). Absent : aucun jugement.
 * Illisible ou invalide : null (l'a priori est inconnu ; une note qui le pèse ordonne alors sans % ni injection).
 *
 * Léger, car chargé par chaque processus (hook local compris) : ni la validation complète du banc (`banc-contexte-fichier.ts`),
 * ni les modules de l'apprentissage ; seuls les champs qui portent un jugement sont lus, les cas mal formés laissés.
 */
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { CasContexte, Jugement } from '../application/banc-contexte.ts';
import { jugementsDesCas } from '../application/jugements-du-banc.ts';
import { tableDesJugements } from '../domaine/apriori-fiche.ts';
import type { TableDesJugements } from '../domaine/apriori-fiche.ts';
import { DOSSIER_LOCAL } from '../domaine/dossier-memoire.ts';

/** Le banc du contexte (le même fichier que `fichierBancContexte`). */
export const fichierDuBanc = (racine: string): string => join(racine, DOSSIER_LOCAL, 'banc-contexte.json');

const estObjet = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Ce qu'il faut d'un cas pour ses jugements ; null : mal formé (laissé). */
function casMinimal(c: unknown): CasContexte | null {
	if (!estObjet(c) || !Array.isArray(c['candidates'])) return null;
	const candidates = c['candidates'].flatMap((x) => (estObjet(x) && typeof x['chemin'] === 'string' ? [{ chemin: x['chemin'], titre: '', ligne: '', listes: [], signaux: {} }] : []));
	const jugements = estObjet(c['jugements']) ? (Object.fromEntries(Object.entries(c['jugements']).filter(([, j]) => typeof j === 'string')) as Record<string, Jugement>) : {};
	return {
		nom: '',
		position: '',
		message: '',
		premier: false,
		attendues: [],
		interdites: [],
		silence: c['silence'] === true,
		candidates,
		jugements,
		...(c['saute'] === true ? { saute: true } : {}),
		...(typeof c['session'] === 'string' ? { session: c['session'] } : {}),
		...(typeof c['horodatageMs'] === 'number' && Number.isFinite(c['horodatageMs']) ? { horodatageMs: c['horodatageMs'] } : {}),
	};
}

export function aprioriFicheDuDossier(racine: string): () => TableDesJugements | null {
	const fichier = fichierDuBanc(racine);
	let garde: { cle: string; table: TableDesJugements | null } | null = null;
	return () => {
		let cle: string;
		try {
			const s = statSync(fichier);
			cle = `${s.ino}:${s.mtimeMs}:${s.size}`;
		} catch (e) {
			if ((e as NodeJS.ErrnoException).code !== 'ENOENT') return null;
			cle = 'absent';
		}
		if (garde !== null && garde.cle === cle) return garde.table;
		let table: TableDesJugements | null;
		try {
			if (cle === 'absent') table = tableDesJugements([]);
			else {
				const brut: unknown = JSON.parse(readFileSync(fichier, 'utf8'));
				table = Array.isArray(brut) ? tableDesJugements(jugementsDesCas(brut.flatMap((c) => casMinimal(c) ?? []))) : null;
			}
		} catch {
			table = null;
		}
		garde = { cle, table };
		return table;
	};
}
