import type { ReactNode } from 'react';
import { useTextes } from '../../langue/langue.tsx';
import { demanderSystemeDansReglages } from '../../reglages/onglet-retenu.ts';
import { useChangerVersion } from '../../version/changer-version.ts';
import { useVersion } from '../../version/version.tsx';
import { Bascule } from '../commun/Bascule.tsx';
import c from './Cartes.module.css';

/** « Version complète » : enregistrée au clic, hors du pied Annuler / Enregistrer. */
export function InterrupteurVersion(): ReactNode {
	const t = useTextes().coquille.version;
	const { version } = useVersion();
	const { changer, enCours } = useChangerVersion();
	const basculer = (complete: boolean) => {
		if (complete) demanderSystemeDansReglages();
		changer(complete ? 'complete' : 'simplifiee');
	};
	return (
		<div className={c.bascule}>
			<span className={c.libelleBascule}>
				<span>{t.complete}</span>
				<small>{version === 'complete' ? t.completeAide : t.simplifieeAide}</small>
			</span>
			<Bascule actif={version === 'complete'} disabled={enCours} surChangement={basculer}>
				<span className={c.horsEcran}>{t.complete}</span>
			</Bascule>
		</div>
	);
}
