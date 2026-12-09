import { lireTexte, texteCoupe } from '../../application/contenu.ts';
import { TEXTE_MAX_DOCUMENT } from '../../application/ports.ts';
import type { DocumentExtrait, Extracteur } from '../../application/ports.ts';
import { htmlVersMarkdown, metadonnee, nomDuFichier, texteDuHtml } from './commun.ts';

/**
 * Page HTML (.html, .htm) enregistrée ou exportée : décodée comme un fichier texte (`lireTexte`, arrêtée à
 * `TEXTE_MAX_DOCUMENT` caractères), convertie en Markdown par `htmlVersMarkdown` (ni en-tête, ni scripts, ni styles) ;
 * titre tiré de `<title>`, sinon du nom du fichier. Le décor de la page (menus, pied de page) reste : il n'est pas retiré.
 */
export function extracteurHtml(): Extracteur {
	return {
		async extraire(chemin, contenu): Promise<DocumentExtrait> {
			const { texte: html, coupe, avertissements } = await lireTexte(chemin, contenu, TEXTE_MAX_DOCUMENT);
			const tous = coupe ? [...avertissements, texteCoupe(TEXTE_MAX_DOCUMENT)] : avertissements;
			const titre = /<title[^>]*>([\s\S]*?)<\/title>/iu.exec(html)?.[1];
			return {
				format: 'html',
				titre: (titre === undefined ? null : texteDuHtml(titre)) ?? metadonnee(nomDuFichier(chemin)),
				markdown: htmlVersMarkdown(html),
				pages: null,
				date: null,
				auteur: null,
				pieces: [],
				...(tous.length > 0 ? { avertissements: tous } : {}),
			};
		},
	};
}
