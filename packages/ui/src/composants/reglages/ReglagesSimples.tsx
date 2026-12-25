/** Réglages de la version simplifiée : une page, chaque choix enregistré au clic. */
import type { ChampReglageVue, ReglagesVue } from '@mnemo/contrat';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useReglages, useSante } from '../../client/hooks.ts';
import { useTextes } from '../../langue/langue.tsx';
import { appliquerAccent } from '../../reglages/accent.ts';
import type { Saisie } from '../../reglages/brouillon.ts';
import { cartesReglages } from '../../reglages/disposition.ts';
import { champsTraduits } from '../../reglages/libelles.ts';
import { oublierSectionDemandee, sectionDemandeeALire } from '../../reglages/onglet-retenu.ts';
import { useEnregistrerReglages } from '../../version/version.tsx';
import { useToast } from '../Toast.tsx';
import c from './Cartes.module.css';
import { CarteReglages } from './CarteReglages.tsx';
import { LienAvis } from './LienAvis.tsx';
import { Moteurs } from './moteurs/Moteurs.tsx';
import s from './ReglagesSimples.module.css';

/** Le sélecteur de couleur du système annonce chaque teinte survolée : seule la dernière s'enregistre. */
export const DELAI_ACCENT_MS = 400;

export function ReglagesSimples(): ReactNode {
	const t = useTextes();
	const reglages = useReglages();
	const version = useSante().donnees?.version;
	const moteurs = useRef<HTMLElement>(null);
	useEffect(() => {
		if (sectionDemandeeALire() !== 'branchements') return;
		oublierSectionDemandee();
		moteurs.current?.scrollIntoView?.({ block: 'start' });
		moteurs.current?.focus();
	}, []);
	return (
		<section className={s.page} aria-label={t.reglages.vue.titre}>
			<div className={s.colonne}>
				<h1 className={s.titre}>{t.reglages.vue.titre}</h1>
				{reglages.donnees === undefined ? <p className={c.erreur}>{reglages.erreur}</p> : <Interface vue={reglages.donnees} />}
				<section ref={moteurs} tabIndex={-1} className={c.carte} aria-label={t.reglages.moteurs.titre}>
					<Moteurs />
				</section>
				<LienAvis />
				{version !== undefined && <p className={s.version}>Mnemo {version}</p>}
			</div>
		</section>
	);
}

function Interface(p: { vue: ReglagesVue }): ReactNode {
	const t = useTextes();
	const toast = useToast();
	const enregistrer = useEnregistrerReglages();
	const carte = useMemo(() => {
		const systeme = cartesReglages(t).systeme[0]!;
		return { cle: 'interface', titre: t.reglages.cartes.systeme.interface, sous: t.reglages.simples.sous, groupes: systeme.groupes.filter((g) => g.titre === t.reglages.cartes.systeme.interface).map((g) => ({ ...g, titre: null })) };
	}, [t]);
	const valeurDe = (cle: string): ChampReglageVue['valeur'] | undefined => p.vue.champs.find((x) => x.cle === cle)?.valeur;
	const [accentSaisi, setAccentSaisi] = useState<string | null>(null);
	const accentLu = valeurDe('interface.accent');
	const aEnregistrer = useRef<{ minuteur: ReturnType<typeof setTimeout>; envoyer(): void } | null>(null);

	const envoyer = async (cle: string, valeur: Saisie) => {
		try {
			await enregistrer({ [cle]: valeur });
		} catch (e) {
			toast(e instanceof Error ? e.message : t.reglages.onglet.erreur);
		}
	};
	const surSaisie = (cle: string, valeur: Saisie) => {
		if (cle !== 'interface.accent' || typeof valeur !== 'string') {
			void envoyer(cle, valeur);
			return;
		}
		setAccentSaisi(valeur);
		appliquerAccent(document.documentElement, valeur);
		if (aEnregistrer.current) clearTimeout(aEnregistrer.current.minuteur);
		const partir = () => {
			aEnregistrer.current = null;
			void envoyer(cle, valeur).then(() => setAccentSaisi((x) => (x === valeur ? null : x)));
		};
		aEnregistrer.current = { minuteur: setTimeout(partir, DELAI_ACCENT_MS), envoyer: partir };
	};
	// page quittée avant la fin du délai : la couleur choisie s'enregistre quand même
	useEffect(
		() => () => {
			const reste = aEnregistrer.current;
			if (reste === null) return;
			clearTimeout(reste.minuteur);
			reste.envoyer();
		},
		[],
	);
	// un enregistrement refusé rend la couleur du service
	useEffect(() => {
		if (accentSaisi === null && accentLu !== undefined) appliquerAccent(document.documentElement, accentLu);
	}, [accentSaisi, accentLu]);

	const saisies: Record<string, Saisie> = Object.fromEntries(p.vue.champs.flatMap((x) => (typeof x.valeur === 'string' ? [[x.cle, x.valeur]] : [])));
	if (accentSaisi !== null) saisies['interface.accent'] = accentSaisi;
	return <CarteReglages carte={carte} s={{ champs: champsTraduits(p.vue.champs, t), saisies, surSaisie, valeurDe: () => undefined }} />;
}
