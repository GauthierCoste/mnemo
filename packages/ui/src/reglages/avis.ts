/**
 * Lien « Donner un avis » des Réglages : l'adresse de la page du site, avec un code qui porte la version de l'app et le
 * système (rien d'autre). Le code s'imite : c'est un filtre contre les avis venus d'ailleurs que de l'app, pas une preuve.
 */
import { plateformeMac, type Plateforme } from '../raccourcis.ts';

/** Adresse de la page d'avis du site de Mnemo (une seule chaîne : le contrôle de `dist/` l'attend telle quelle). */
const ADRESSE_AVIS = 'https://mnemo.digilekker.com/feedback';

export type SystemeAvis = 'mac' | 'windows' | 'other';

/** Le système du poste : `userAgentData.platform` quand le navigateur le donne, sinon `navigator.platform`. */
export function systemeAvis(n: Plateforme | undefined = globalThis.navigator as Plateforme | undefined): SystemeAvis {
	if (plateformeMac(n)) return 'mac';
	const nom = n?.userAgentData?.platform || n?.platform || '';
	return /^win/i.test(nom) ? 'windows' : 'other';
}

/** Base64url sans `=` d'un texte ASCII (la version et le système le sont). */
const base64url = (texte: string): string => btoa(texte).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** Adresse de la page d'avis : `mnemo|<version>|<système>` en base64url dans `code`. */
export function adresseAvis(version: string, systeme: SystemeAvis): string {
	return `${ADRESSE_AVIS}?code=${base64url(`mnemo|${version}|${systeme}`)}`;
}
