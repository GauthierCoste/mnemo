import type { ReactNode } from 'react';
import { messageCourt } from '../../archiviste/commits.ts';
import { useTextes } from '../../langue/langue.tsx';
import { Bouton } from '../commun/Bouton.tsx';
import { useAnnulerEcriture } from './annuler-ecriture.ts';
import type { CommitVue } from './CommitsDuJour.tsx';

/** « Annuler » une écriture, ou « Rétablir » celle qui l'a été ; rien pour un commit que le service ne sait pas défaire. */
export function BoutonAnnuler(p: { commit: CommitVue }): ReactNode {
	const t = useTextes().archiviste.ecritures;
	const { occupee, basculer } = useAnnulerEcriture();
	const c = p.commit;
	if (!c.annulable) return null;
	const message = c.informations[0]?.texte ?? messageCourt(c.message);
	return (
		<Bouton petit disabled={occupee(c)} aria-label={c.annulation === null ? t.annulerNom(message) : t.retablirNom(message)} onClick={() => void basculer(c)}>
			{c.annulation === null ? t.annuler : t.retablir}
		</Bouton>
	);
}
