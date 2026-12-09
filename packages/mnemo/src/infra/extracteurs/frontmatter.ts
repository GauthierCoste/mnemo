import { separerFrontmatter } from '../../domaine/fiche.ts';
import { metadonnee } from './commun.ts';

/** Métadonnées d'un document Markdown tirées de son frontmatter ; null pour chacune qui manque ou ne se lit pas. */
export type MetadonneesFrontmatter = { titre: string | null; auteur: string | null; date: string | null };

const AUCUNE: MetadonneesFrontmatter = { titre: null, auteur: null, date: null };

/**
 * Titre (`title`), auteur (`author`, texte ou liste) et date (`published`, sinon `date`, en `AAAA-MM-JJ`) du frontmatter
 * d'un Markdown : celui qu'écrivent un outil d'extraction de page web (`defuddle --frontmatter`), un clipper ou Obsidian.
 * Sans frontmatter, ou illisible : rien (le document reste lu, son texte entier, frontmatter compris).
 */
export function metadonneesDuFrontmatter(markdown: string): MetadonneesFrontmatter {
	let entete: Record<string, unknown>;
	try {
		entete = separerFrontmatter('', markdown).entete;
	} catch {
		return AUCUNE;
	}
	return { titre: metadonnee(entete['title']), auteur: auteur(entete['author']), date: dateDuJour(entete['published'] ?? entete['date']) };
}

function auteur(valeur: unknown): string | null {
	if (Array.isArray(valeur)) return metadonnee(valeur.filter((v): v is string => typeof v === 'string').join(', '));
	return metadonnee(valeur);
}

/** `AAAA-MM-JJ` : le jour écrit en tête d'une date ISO (sans conversion de fuseau), sinon celui d'une date lisible ; null sinon. */
function dateDuJour(valeur: unknown): string | null {
	if (valeur instanceof Date) return Number.isNaN(valeur.getTime()) ? null : valeur.toISOString().slice(0, 10);
	if (typeof valeur !== 'string') return null;
	const iso = /^\s*(\d{4}-\d{2}-\d{2})/u.exec(valeur);
	if (iso) return iso[1]!;
	const t = Date.parse(valeur);
	if (Number.isNaN(t)) return null;
	const d = new Date(t);
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
