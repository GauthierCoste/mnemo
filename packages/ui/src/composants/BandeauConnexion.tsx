import type { ReactNode } from 'react';
import s from './BandeauConnexion.module.css';

/** Bandeau d'une panne en cours : connexion au service coupée, terminaux indisponibles. */
export function BandeauConnexion(p: { children: ReactNode }): ReactNode {
	return (
		<div className={s.bandeau} role="status">
			<span className={s.point} aria-hidden="true" />
			{p.children}
		</div>
	);
}
