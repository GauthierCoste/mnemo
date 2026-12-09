import TurndownService from 'turndown';

const LONGUEUR_MAX_METADONNEE = 300;

/** Métadonnée issue du document : rognée, sur une seule ligne, bornée ; null si vide. Ne masque pas les secrets (à l'appelant). */
export function metadonnee(valeur: unknown): string | null {
	if (typeof valeur !== 'string') return null;
	const propre = valeur.replace(/\s+/g, ' ').trim();
	if (propre === '') return null;
	return [...propre].slice(0, LONGUEUR_MAX_METADONNEE).join('');
}

export { nomDuFichier } from '../../domaine/chemin.ts';

/**
 * HTML → Markdown (titres atx, listes `-`, blocs de code clôturés, images ignorées, tableaux en Markdown). L'en-tête
 * (titre, styles d'un courriel), les scripts et ce qui n'est pas affiché ne passent pas dans le texte.
 */
export function htmlVersMarkdown(html: string): string {
	const turndown = new TurndownService({ headingStyle: 'atx', bulletListMarker: '-', codeBlockStyle: 'fenced' });
	// turndown lit le HTML comme un fragment : la balise `<head>` disparaît mais son contenu reste, d'où `title` et `style`.
	turndown.remove(['img', 'title', 'script', 'style', 'noscript', 'template']);
	turndown.addRule('tableau', { filter: 'table', replacement: (_c, noeud) => tableau(noeud as HTMLElement) });
	return turndown.turndown(html).trim();
}

/** Texte d'un fragment HTML sans balise (le contenu d'un `<title>`) : entités décodées, rien d'échappé ; null si vide. */
export function texteDuHtml(fragment: string): string | null {
	const turndown = new TurndownService();
	turndown.escape = (texte) => texte;
	return metadonnee(turndown.turndown(`<p>${fragment}</p>`));
}

// Tableau HTML → tableau Markdown ; première ligne = en-tête.
function tableau(noeud: HTMLElement): string {
	const lignes = Array.from(noeud.getElementsByTagName('tr')).map((tr) =>
		Array.from(tr.children).map((c) => (c.textContent ?? '').replace(/\s+/g, ' ').replace(/\|/g, '\\|').trim()),
	);
	if (lignes.length === 0) return '';
	const largeur = Math.max(...lignes.map((l) => l.length));
	const cellules = (l: string[]) => `| ${Array.from({ length: largeur }, (_, i) => l[i] ?? '').join(' | ')} |`;
	const [entete, ...reste] = lignes;
	return `\n\n${[cellules(entete!), cellules(Array(largeur).fill('---')), ...reste.map(cellules)].join('\n')}\n\n`;
}
