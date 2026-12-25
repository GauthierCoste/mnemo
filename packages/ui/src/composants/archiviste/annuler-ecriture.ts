import { ROUTES, type ReponseEcritureAnnulee } from '@mnemo/contrat';
import { useState } from 'react';
import { useClient } from '../../client/contexte.tsx';
import { avecId } from '../../client/hooks.ts';
import { useTextes } from '../../langue/langue.tsx';
import { useToast } from '../Toast.tsx';
import type { CommitVue } from './CommitsDuJour.tsx';

/** Annule une écriture, ou la rétablit en annulant son annulation ; le fil se relit au message `memoire` du service. */
export function useAnnulerEcriture(): { occupee(commit: CommitVue): boolean; basculer(commit: CommitVue): Promise<void> } {
	const { api } = useClient();
	const toast = useToast();
	const t = useTextes().archiviste.ecritures;
	/** L'écriture demandée et son état d'avant : occupée jusqu'à ce que le fil relu montre le nouvel état. */
	const [demandee, setDemandee] = useState<{ hash: string; annulation: string | null } | null>(null);
	return {
		occupee: (commit) => demandee !== null && demandee.hash === commit.hash && demandee.annulation === commit.annulation,
		async basculer(commit) {
			setDemandee({ hash: commit.hash, annulation: commit.annulation });
			try {
				await api.envoyer<ReponseEcritureAnnulee>(avecId(ROUTES.filAnnuler, commit.annulation ?? commit.hash), undefined);
				toast(commit.annulation === null ? t.faite : t.refaite);
			} catch (e) {
				setDemandee(null);
				toast(e instanceof Error ? e.message : String(e));
			}
		},
	};
}
