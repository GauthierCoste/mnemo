import { useCallback, useState } from 'react';
import { useToast } from '../composants/Toast.tsx';
import { useTextes } from '../langue/langue.tsx';
import { useNavigation } from '../navigation.tsx';
import type { VersionAffichee } from './affichage.ts';
import { useEnregistrerReglages } from './version.tsx';

/** Change de version, après l'accord de la vue affichée si une saisie y est en cours. */
export function useChangerVersion(): { changer(version: VersionAffichee): void; enCours: boolean } {
	const { quitterPour } = useNavigation();
	const enregistrer = useEnregistrerReglages();
	const toast = useToast();
	const t = useTextes().coquille.version;
	const [enCours, setEnCours] = useState(false);
	const changer = useCallback(
		(version: VersionAffichee) =>
			quitterPour(() => {
				setEnCours(true);
				void enregistrer({ 'interface.version': version })
					.catch((e: unknown) => toast(t.echec(e instanceof Error ? e.message : String(e))))
					.finally(() => setEnCours(false));
			}),
		[quitterPour, enregistrer, toast, t],
	);
	return { changer, enCours };
}
