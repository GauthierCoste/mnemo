/**
 * Lien « Donner un avis » sous la liste des sections des Réglages : un vrai lien vers la page d'avis du site, que l'app de
 * bureau ouvre dans le navigateur. L'adresse porte la version du service et le système (`reglages/avis.ts`), rien d'autre.
 * Ce n'est pas une section : ni état, ni `aria-current`, et une saisie non enregistrée n'est pas touchée. Rien (ni lien, ni
 * filet) tant que la santé du service n'est pas lue, ni en démo (`client.fictif`, page d'essai du site) : un visiteur sans
 * l'app y obtiendrait un code valide.
 */
import type { ReactNode } from 'react';
import { useClient } from '../../client/contexte.tsx';
import { useSante } from '../../client/hooks.ts';
import { useTextes } from '../../langue/langue.tsx';
import { adresseAvis, systemeAvis } from '../../reglages/avis.ts';
import d from './Panneau.module.css';

export function LienAvis(): ReactNode {
	const o = useTextes().reglages.onglet.avis;
	const { fictif } = useClient();
	const version = useSante().donnees?.version;
	if (fictif || version === undefined || version === '') return null;
	return (
		<div className={d.avis}>
			<a className={d.ligne} href={adresseAvis(version, systemeAvis())} target="_blank" rel="noopener noreferrer">
				<span className={d.identite}>
					<span className={d.nom}>
						{o.titre}
						<span aria-hidden="true">↗</span>
					</span>
					<span className={d.description}>{o.sous}</span>
				</span>
			</a>
		</div>
	);
}
