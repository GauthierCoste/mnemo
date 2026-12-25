import type { ReactNode } from 'react';
import { useTextes } from '../langue/langue.tsx';
import { useChangerVersion } from '../version/changer-version.ts';
import { Bouton } from './commun/Bouton.tsx';
import s from './PropositionVersion.module.css';

/** Bandeau des mémoires créées avant la version simplifiée, jusqu'au choix. */
export function PropositionVersion(): ReactNode {
	const t = useTextes().coquille.version;
	const { changer, enCours } = useChangerVersion();
	return (
		<section className={s.bandeau} aria-label={t.titre}>
			<p className={s.texte}>
				<b>{t.titre}</b> {t.detail} <span className={s.note}>{t.archiviste}</span>
			</p>
			<div className={s.actions}>
				<Bouton petit genre="primaire" disabled={enCours} onClick={() => changer('simplifiee')}>
					{t.essayer}
				</Bouton>
				<Bouton petit disabled={enCours} onClick={() => changer('complete')}>
					{t.garder}
				</Bouton>
			</div>
		</section>
	);
}
