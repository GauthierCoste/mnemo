/** Panneau Contexte de la version simplifiée : la session, une recherche, ce qui est injecté, puis les suggestions. */
import type { CoupureInjectionVue, EntreeServieVue, LueVue, SessionVue } from '@mnemo/contrat';
import { useId, useState, type ReactNode } from 'react';
import { ErreurApi } from '../../client/api.ts';
import { useAServir, useEcartes, useEcarteesToujours, useFenetre, useReactiverInjection } from '../../client/hooks.ts';
import { useTextes } from '../../langue/langue.tsx';
import { estEcarte } from '../../sessions/classement.ts';
import { titreFiche } from '../../sessions/servis.ts';
import { listesDuContexte, type Suggestion } from '../../sessions/suggestions.ts';
import { Bouton } from '../commun/Bouton.tsx';
import { useToast } from '../Toast.tsx';
import { useActionSession } from './actions-session.ts';
import { ApercuFiche } from './ApercuFiche.tsx';
import { libelleRaison } from './ClassementEnDirect.tsx';
import { EnteteSession } from './EnteteSession.tsx';
import p1 from './PanneauContexte.module.css';
import s from './PanneauContexteSimple.module.css';
import { RechercheFiche, rechercheActive, type FicheTrouvee } from './RechercheFiche.tsx';

type Props = {
	largeur: number;
	session: SessionVue;
	/** Fiches injectées, sans doublon, plus récentes d'abord. */
	fiches: readonly string[];
	entrees: readonly EntreeServieVue[];
	lues: readonly LueVue[];
	surOuvrirFiche(chemin: string): void;
};

export function PanneauContexteSimple(p: Props): ReactNode {
	const textes = useTextes().sessions;
	const t = textes.contexteSimple;
	const x = p.session;
	const fenetre = useFenetre(x.id);
	const action = useActionSession();
	const sansReprise = x.sansReprise ?? null;
	const idRaison = `sans-reprise-${x.id}`;
	const bloque = { indisponible: sansReprise !== null && { raison: idRaison } };
	return (
		<aside className={p1.panneau} aria-label={textes.panneau.region} style={{ width: p.largeur }}>
			<EnteteSession session={x} />
			{fenetre !== null && <p className={s.fenetre}>{t.remplissage(Math.round((fenetre.utilises / fenetre.max) * 100))}</p>}
			{x.dossierNonRattache !== null && (
				<p role="note" className={p1.avis}>
					{x.dossierNonRattache}
				</p>
			)}
			{x.etat === 'en_pause' && (
				<Bouton petit genre="primaire" className={s.geste} disabled={action.enCours} onClick={() => void action.agir(x.id, 'reprise')} {...bloque}>
					{textes.panneau.reprendre}
				</Bouton>
			)}
			{x.etat === 'a_relire' && (
				<Bouton petit genre="primaire" className={s.geste} disabled={action.enCours} onClick={() => void action.agir(x.id, 'bilan')} {...bloque}>
					{textes.fermer.faireLeBilan}
				</Bouton>
			)}
			{sansReprise !== null && (
				<p id={idRaison} role="note" className={p1.avis}>
					{t.sansReprise(sansReprise)}
				</p>
			)}
			<Fiches key={x.id} {...p} coupures={x.injectionCoupee ?? []} />
		</aside>
	);
}

/** Une ligne de l'une des listes ; `cle` la distingue de la même fiche dans une autre liste. */
type Ligne = { cle: string; cible: string; titre: string; sous: string | null; gestes: ReactNode };

function Fiches(p: Props & { coupures: readonly CoupureInjectionVue[] }): ReactNode {
	const textes = useTextes().sessions;
	const t = textes.contexteSimple;
	const k = textes.classement;
	const toast = useToast();
	const { ecartes, ecarter, retablir } = useEcartes(p.session.id);
	const jamais = new Set(useEcarteesToujours().liste.map((e) => e.chemin));
	const aServir = useAServir(p.session.id);
	const reactiver = useReactiverInjection();
	const [cherche, setCherche] = useState('');
	const [depliee, setDepliee] = useState<string | null>(null);
	const idApercu = useId();
	const idsEcartes = ecartes.map((e) => e.id);
	const { injectees, suggestions } = listesDuContexte({ entrees: p.entrees, servies: p.fiches, lues: p.lues, ecartes: idsEcartes, jamais });
	const dedans = new Set(injectees.map((f) => f.chemin));
	const titres = new Map([...injectees, ...suggestions].map((f) => [f.chemin, f.titre]));
	const enAttente = aServir.chemins.filter((c) => !dedans.has(c));
	const modifiable = p.session.etat !== 'terminee';

	const agir = (geste: () => Promise<unknown>) => void geste().catch((e: unknown) => toast(e instanceof ErreurApi ? e.message : textes.actionImpossible));
	const injecter = (chemin: string, titre: string) => (
		<Bouton petit aria-label={k.injecterLabel(titre)} title={k.injecterBulle} onClick={() => agir(() => aServir.servir(chemin))}>
			{k.injecter}
		</Bouton>
	);
	const annuler = (chemin: string, titre: string) => (
		<Bouton petit aria-label={t.annulerInjection(titre)} onClick={() => agir(() => aServir.annuler(chemin))}>
			{t.annuler}
		</Bouton>
	);
	const ligne = (l: Ligne): ReactNode => (
		<li key={l.cle} className={s.ligne} data-trouvee={l.cle.startsWith('trouvee:') ? 'true' : undefined} data-depliee={depliee === l.cle ? 'true' : undefined}>
			<div className={s.tete}>
				<button type="button" className={s.fiche} title={l.titre} aria-expanded={depliee === l.cle} aria-controls={depliee === l.cle ? idApercu : undefined} onClick={() => setDepliee((d) => (d === l.cle ? null : l.cle))}>
					<span className={s.titre}>{l.titre}</span>
					{l.sous !== null && <span className={s.sous}>{l.sous}</span>}
				</button>
				{modifiable && l.gestes}
			</div>
			{depliee === l.cle && <ApercuFiche id={idApercu} cible={l.cible} titre={l.titre} surOuvrir={() => p.surOuvrirFiche(l.cible.split('#')[0]!)} />}
		</li>
	);
	const suggeree = (x: Suggestion) =>
		ligne({
			cle: `suggestion:${x.id}`,
			cible: x.id,
			titre: x.titre,
			sous: x.lue ? t.lue : x.raison === null ? null : libelleRaison(textes, x.raison, x.depuis),
			gestes: (
				<>
					{injecter(x.chemin, x.titre)}
					{x.ecartable && (
						<button type="button" className={s.ecarter} aria-label={k.ecarterLabel(x.titre)} title={t.ecarterTitre} onClick={() => agir(() => ecarter(x.id))}>
							✕
						</button>
					)}
				</>
			),
		});
	const trouvee = (f: FicheTrouvee) => {
		const attend = enAttente.includes(f.chemin);
		const sous = dedans.has(f.chemin) ? k.trouvee.dejaInjectee : attend ? k.auProchain : jamais.has(f.chemin) ? k.trouvee.jamais : estEcarte(f.chemin, idsEcartes) ? k.trouvee.ecarteeIci : null;
		return ligne({ cle: `trouvee:${f.chemin}`, cible: f.chemin, titre: f.titre, sous, gestes: dedans.has(f.chemin) ? null : attend ? annuler(f.chemin, f.titre) : injecter(f.chemin, f.titre) });
	};
	const enRecherche = modifiable && rechercheActive(cherche);
	const visibles = suggestions.filter((x) => !enAttente.includes(x.chemin));
	return (
		<>
			{modifiable && (
				<ol className={s.liste} aria-label={textes.recherche.loupe}>
					<RechercheFiche texte={cherche} surTexte={setCherche} rendreTrouvee={trouvee} />
				</ol>
			)}
			{!enRecherche && (
				<>
					<h3 className={s.section}>{k.titre}</h3>
					{injectees.length + enAttente.length === 0 ? (
						<p className={p1.mu}>{k.aucune}</p>
					) : (
						<ul className={s.liste} aria-label={k.titre}>
							{enAttente.map((c) => {
								const titre = titres.get(c) ?? titreFiche(c);
								return ligne({ cle: `attente:${c}`, cible: c, titre, sous: k.auProchain, gestes: annuler(c, titre) });
							})}
							{injectees.map((f) => ligne({ cle: `injectee:${f.chemin}`, cible: f.chemin, titre: f.titre, sous: null, gestes: null }))}
						</ul>
					)}
					{p.coupures.length > 0 && (
						<div className={p1.avis} role="status">
							<p className={s.coupure}>{t.coupure}</p>
							{modifiable && (
								<Bouton petit title={k.reactiverTitre} onClick={() => agir(() => reactiver(p.session.id))}>
									{k.reactiver}
								</Bouton>
							)}
						</div>
					)}
					{visibles.length > 0 && (
						<>
							<h3 className={s.section}>{t.suggestions}</h3>
							<ul className={s.liste} aria-label={t.suggestions}>
								{visibles.map(suggeree)}
							</ul>
						</>
					)}
					{ecartes.length > 0 && (
						<details className={s.ecartees}>
							<summary>{k.ecartees(ecartes.length)}</summary>
							<ul className={s.liste}>
								{ecartes.map((e) => (
									<li key={e.id} className={s.tete}>
										<span className={s.titre} title={e.titre}>
											{e.titre}
										</span>
										{modifiable && (
											<Bouton petit aria-label={k.retablirLabel(e.titre)} title={k.retablirTitre} onClick={() => agir(() => retablir(e.id))}>
												{k.retablir}
											</Bouton>
										)}
									</li>
								))}
							</ul>
						</details>
					)}
				</>
			)}
		</>
	);
}
