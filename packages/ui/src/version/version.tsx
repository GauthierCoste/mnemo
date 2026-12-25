/** La version de l'interface (réglage `interface.version`), lue avant d'afficher les vues : la complète si la lecture échoue. */
import { estVersionInterface, type VersionInterface } from '@mnemo/commun';
import { ROUTES, type ReglagesVue } from '@mnemo/contrat';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useCacheRessources, useClient } from '../client/contexte.tsx';
import { useReglages } from '../client/hooks.ts';
import { publierRessource } from '../client/ressources.ts';
import { AFFICHAGES, versionAffichee, type Affichage, type VersionAffichee } from './affichage.ts';

/** Délai avant de relire des réglages illisibles au démarrage (service pas encore prêt). */
export const RELECTURE_MS = 3000;

type VersionCourante = { version: VersionAffichee; affichage: Affichage; aProposer: boolean };

const Contexte = createContext<VersionCourante>({ version: 'complete', affichage: AFFICHAGES.complete, aProposer: false });

export function FournisseurVersion(p: { children: ReactNode; attente: ReactNode }): ReactNode {
	const { donnees, erreur, statut, recharger } = useReglages();
	const aRelire = donnees === undefined && erreur !== null && statut !== 404;
	useEffect(() => {
		if (!aRelire) return;
		const minuteur = setTimeout(recharger, RELECTURE_MS);
		return () => clearTimeout(minuteur);
	}, [aRelire, recharger]);
	// une relecture ne démonte pas les vues déjà affichées
	const [affichees, setAffichees] = useState(false);
	const pretes = affichees || donnees !== undefined || erreur !== null;
	if (pretes && !affichees) setAffichees(true);
	const valeur = donnees?.champs.find((c) => c.cle === 'interface.version')?.valeur;
	const reglage: VersionInterface = estVersionInterface(valeur) ? valeur : 'complete';
	const courante = useMemo<VersionCourante>(() => {
		const version = versionAffichee(reglage);
		return { version, affichage: AFFICHAGES[version], aProposer: reglage === 'a_choisir' };
	}, [reglage]);
	if (!pretes) return p.attente;
	return <Contexte value={courante}>{p.children}</Contexte>;
}

export const useVersion = (): VersionCourante => useContext(Contexte);
export const useAffichage = (): Affichage => useContext(Contexte).affichage;

/** Enregistre des réglages tout de suite ; le cache suit, donc toute l'interface aussi. */
export function useEnregistrerReglages(): (valeurs: Record<string, unknown>) => Promise<void> {
	const { api } = useClient();
	const cache = useCacheRessources();
	return useCallback(async (valeurs) => publierRessource(cache, 'reglages', await api.remplacer<ReglagesVue>(ROUTES.reglages, { valeurs })), [api, cache]);
}
