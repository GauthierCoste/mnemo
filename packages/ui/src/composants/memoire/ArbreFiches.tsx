/**
 * Arbre des fiches : filtre (sans accents, titres et alias), dossiers fermés au départ sauf ceux de la fiche ouverte,
 * parcours au clavier (rôles `tree` et `treeitem`). En-tête : « Localiser la fiche ouverte » (aussi ⌥L, par
 * `localisation`), « Tout replier », « Tout déplier » (aussi ⌘- et ⌘+ / ⌘= hors du champ de filtre).
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import type { FicheGraphe } from '@mnemo/contrat';
import { couleurDeBranche, rangsDesFiches } from '../../graphe/branches.ts';
import { cleDeFiche, cleDeLigne, dossiersDe, lignesArbre, placesDesLignes, type NoeudArbre } from '../../memoire/arbre.ts';
import { pliageArbre } from '../../raccourcis.ts';
import { BoutonsArbre } from '../commun/BoutonsArbre.tsx';
import { cx } from '../commun/classes.ts';
import { ChevronArbre, GuidesArbre, IconeDossier, margeArbre } from '../commun/ElementsArbre.tsx';
import { useTextes } from '../../langue/langue.tsx';
import s from './ArbreFiches.module.css';

/** Lignes affichées au plus : une grande mémoire (5 000 fiches) ne met pas 5 000 lignes dans la page ; le filtre affine. */
export const LIGNES_MAX = 400;

/** Ligne qui reste affichée quand l'arbre dépasse `LIGNES_MAX`, et son rang parmi les lignes affichées. */
type Repere = { cle: string; rang: number };
const autourDe = (cle: string): Repere => ({ cle, rang: LIGNES_MAX / 2 });

function premiereAffichee(lignes: readonly NoeudArbre[], repere: Repere | null): number {
	const rang = repere === null ? -1 : lignes.findIndex((l) => cleDeLigne(l) === repere.cle);
	if (repere === null || rang < LIGNES_MAX) return 0;
	return Math.min(rang - repere.rang, lignes.length - LIGNES_MAX);
}

export function ArbreFiches(p: {
	fiches: FicheGraphe[] | undefined;
	erreur: string | null;
	courante: string | null;
	ouvrir(chemin: string): void;
	/** Compteur de demandes de localisation venues d'ailleurs (⌥L) : chaque nouvelle valeur localise la fiche ouverte. */
	localisation: number;
}): ReactNode {
	const t = useTextes().memoire.arbre;
	const { fiches, courante } = p;
	const [filtre, setFiltre] = useState('');
	const [ouverts, setOuverts] = useState<ReadonlySet<string>>(() => new Set(courante === null ? [] : dossiersDe(courante)));
	const [repere, setRepere] = useState<Repere | null>(courante === null ? null : autourDe(cleDeFiche(courante)));
	const [active, setActive] = useState<string | null>(courante === null ? null : cleDeFiche(courante));

	const rangs = useMemo(() => rangsDesFiches((fiches ?? []).map((f) => f.chemin)), [fiches]);
	const lignes = useMemo(() => lignesArbre(fiches ?? [], filtre, ouverts), [fiches, filtre, ouverts]);
	const debut = premiereAffichee(lignes, repere);
	const places = useMemo(() => placesDesLignes(lignes), [lignes]);
	const affichees = lignes.slice(debut, debut + LIGNES_MAX);
	const estAffichee = (cle: string) => affichees.some((l) => cleDeLigne(l) === cle);

	const ouvrirDossiersDe = (chemin: string) => setOuverts((o) => new Set([...o, ...dossiersDe(chemin)]));

	const [suivie, setSuivie] = useState(courante);
	if (courante !== suivie) {
		setSuivie(courante);
		if (courante !== null) {
			const cle = cleDeFiche(courante);
			ouvrirDossiersDe(courante);
			setActive(cle);
			if (!estAffichee(cle)) setRepere(autourDe(cle));
		}
	}

	const cleCourante = courante === null ? null : cleDeFiche(courante);
	const premiere = affichees[0];
	const tabulable = [active, cleCourante].find((cle) => cle !== null && estAffichee(cle)) ?? (premiere && cleDeLigne(premiere));

	const conteneur = useRef<HTMLElement>(null);
	const ligneAffichee = (cle: string) => [...(conteneur.current?.querySelectorAll<HTMLElement>('[role="treeitem"]') ?? [])].find((l) => l.dataset['cle'] === cle);
	const focusDansArbre = () => conteneur.current?.contains(document.activeElement) ?? false;

	// La fiche ouverte depuis ailleurs (graphe, lien, Sessions) est amenée à l'écran dans l'arbre.
	useEffect(() => {
		if (courante !== null) ligneAffichee(cleDeFiche(courante))?.scrollIntoView?.({ block: 'nearest' });
	}, [courante, fiches]);

	// Un objet à chaque demande : redemander la même ligne lui redonne le focus.
	const [aFocaliser, setAFocaliser] = useState<{ cle: string } | null>(null);
	useEffect(() => {
		if (aFocaliser === null) return;
		const ligne = ligneAffichee(aFocaliser.cle);
		ligne?.scrollIntoView?.({ block: 'nearest' });
		ligne?.focus({ preventScroll: true });
	}, [aFocaliser]);
	const allerA = (cle: string) => {
		setActive(cle);
		setAFocaliser({ cle });
	};
	const allerALigne = (ligne: NoeudArbre | undefined) => {
		if (ligne) allerA(cleDeLigne(ligne));
	};

	const filtrer = (texte: string) => {
		setFiltre(texte);
		setRepere(null);
	};

	const localiser = () => {
		if (courante === null) return;
		const cle = cleDeFiche(courante);
		ouvrirDossiersDe(courante);
		if (filtre.trim() && !lignes.some((l) => cleDeLigne(l) === cle)) setFiltre('');
		setRepere(autourDe(cle));
		allerA(cle);
	};
	const localiserCourant = useRef(localiser);
	localiserCourant.current = localiser;
	useEffect(() => {
		if (p.localisation > 0) localiserCourant.current();
	}, [p.localisation]);

	const toutReplier = () => {
		const ligneActive = affichees.find((l) => cleDeLigne(l) === tabulable);
		const dossier = ligneActive?.genre === 'dossier' ? ligneActive.cle : ligneActive && dossiersDe(ligneActive.chemin)[0];
		// la ligne qui a le focus disparaît : sans relais, ⌘+ n'arriverait plus à l'arbre
		if (focusDansArbre() && dossier !== undefined) allerA(`d:${dossier.split('/')[0]}`);
		setOuverts(new Set());
		filtrer('');
	};
	const toutDeplier = () => {
		setOuverts(new Set((fiches ?? []).flatMap((f) => dossiersDe(f.chemin))));
		setRepere(focusDansArbre() && tabulable !== undefined && tabulable !== null ? autourDe(tabulable) : null);
	};

	const basculer = (cle: string) => {
		if (filtre.trim()) return;
		setRepere({ cle: `d:${cle}`, rang: affichees.findIndex((l) => l.genre === 'dossier' && l.cle === cle) });
		setOuverts((o) => {
			const suivant = new Set(o);
			if (!suivant.delete(cle)) suivant.add(cle);
			return suivant;
		});
	};
	const activer = (l: NoeudArbre) => (l.genre === 'dossier' ? basculer(l.cle) : p.ouvrir(l.chemin));

	const allerAuParent = (l: NoeudArbre) => {
		const parent = lignes.slice(0, lignes.indexOf(l)).findLast((x) => x.profondeur < l.profondeur);
		if (!parent) return;
		const cle = cleDeLigne(parent);
		if (!estAffichee(cle)) setRepere(autourDe(cle));
		allerA(cle);
	};

	const surTouche = (e: KeyboardEvent<HTMLElement>, l: NoeudArbre) => {
		if (e.metaKey || e.ctrlKey || e.altKey) return;
		const rang = affichees.indexOf(l);
		const gestes: Record<string, () => void> = {
			ArrowDown: () => allerALigne(affichees[rang + 1]),
			ArrowUp: () => allerALigne(affichees[rang - 1]),
			Home: () => allerALigne(affichees[0]),
			End: () => allerALigne(affichees.at(-1)),
			ArrowRight: () => {
				if (l.genre !== 'dossier') return;
				if (l.ouvert) allerALigne(affichees[rang + 1]);
				else basculer(l.cle);
			},
			ArrowLeft: () => {
				if (l.genre === 'dossier' && l.ouvert && !filtre.trim()) basculer(l.cle);
				else allerAuParent(l);
			},
			Enter: () => activer(l),
			' ': () => activer(l),
		};
		const geste = gestes[e.key];
		if (!geste) return;
		e.preventDefault();
		geste();
	};

	// dossiers de la fiche ouverte : leurs traits de guide sont tracés en couleur
	const dossiersCourants = courante === null ? [] : dossiersDe(courante);

	const rendreLigne = (l: NoeudArbre) => {
		const cle = cleDeLigne(l);
		const estCourante = cle === cleCourante;
		const dossiers = dossiersDe(l.genre === 'dossier' ? l.cle : l.chemin);
		return (
			<div
				key={cle}
				role="treeitem"
				data-cle={cle}
				className={cx(s.ligne, estCourante && s.on)}
				style={{ '--marge-arbre': `${margeArbre(l.profondeur)}px` } as CSSProperties}
				aria-level={l.profondeur + 1}
				aria-setsize={places.get(cle)?.total}
				aria-posinset={places.get(cle)?.rang}
				aria-expanded={l.genre === 'dossier' ? l.ouvert : undefined}
				aria-current={estCourante ? 'page' : undefined}
				tabIndex={cle === tabulable ? 0 : -1}
				title={l.genre === 'dossier' ? l.cle : l.chemin}
				onFocus={() => setActive(cle)}
				onClick={(e) => {
					e.currentTarget.focus({ preventScroll: true });
					activer(l);
				}}
				onKeyDown={(e) => surTouche(e, l)}
			>
				<GuidesArbre niveaux={dossiers.map((d, k) => dossiersCourants[k] === d)} debut={0} />
				{l.genre === 'dossier' ? (
					<span className={cx(s.fo, !l.ouvert && s.c)}>
						<ChevronArbre ouvert={l.ouvert} />
						<IconeDossier ouvert={l.ouvert} />
						<bdi className={s.titre}>{l.nom}</bdi>
						<span className={s.nombre} title={t.nombreFiches(l.nombre)} aria-hidden="true">
							{l.nombre}
						</span>
					</span>
				) : (
					<span className={s.fi} style={{ '--c': couleurDeBranche(rangs, l.chemin) } as CSSProperties}>
						<i aria-hidden="true" />
						<bdi className={s.titre}>{l.titre}</bdi>
					</span>
				)}
			</div>
		);
	};

	let contenu: ReactNode;
	if (fiches === undefined) contenu = <p className={s.vide}>{p.erreur ?? t.chargement}</p>;
	else if (lignes.length === 0) contenu = <p className={s.vide}>{filtre.trim() ? t.aucuneCorrespondance : t.aucune}</p>;
	else
		contenu = (
			<div role="tree" aria-label={t.fiches} className={s.lignes}>
				{affichees.map(rendreLigne)}
			</div>
		);

	return (
		<div
			onKeyDown={(e) => {
				// dans le champ de filtre, ⌘- et ⌘+ restent au navigateur (zoom)
				const pliage = e.target instanceof HTMLInputElement ? null : pliageArbre(e);
				if (pliage === null) return;
				e.preventDefault();
				if (pliage === 'replier') toutReplier();
				else toutDeplier();
			}}
		>
			<div className={s.entete}>
				<input
					type="text"
					className={s.filtre}
					placeholder={t.filtrer}
					aria-label={t.filtrer}
					value={filtre}
					onChange={(e) => filtrer(e.target.value)}
					onKeyDown={(e) => {
						if (e.key !== 'ArrowDown' || !premiere) return;
						e.preventDefault();
						allerALigne(premiere);
					}}
				/>
				<BoutonsArbre surReplier={toutReplier} surDeplier={toutDeplier} localiser={{ possible: courante !== null, surLocaliser: localiser }} />
			</div>
			<nav ref={conteneur} className={s.arbre} aria-label={t.fiches}>
				{debut > 0 && (
					<button
						type="button"
						className={s.debut}
						onClick={() => {
							setRepere(null);
							allerALigne(lignes[0]);
						}}
					>
						{t.debut(debut)}
					</button>
				)}
				{contenu}
				{lignes.length > debut + LIGNES_MAX && (
					<p className={s.vide}>{t.dePlus(lignes.length - debut - LIGNES_MAX)}</p>
				)}
			</nav>
		</div>
	);
}
