/** Mémoire › Appris (version simplifiée) : ce qui attend une décision, puis les écritures des derniers jours, chacune annulable. */
import type { SessionVue } from '@mnemo/contrat';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { estAnnulation, messageCourt } from '../../archiviste/commits.ts';
import { aujourdhui as jourLocal, useAujourdhui, useFil, useSessionsConnues } from '../../client/hooks.ts';
import { useTextes } from '../../langue/langue.tsx';
import type { AFaire } from '../../memoire/a-faire.ts';
import { useNavigation } from '../../navigation.tsx';
import { titreFiche } from '../../sessions/servis.ts';
import { Bouton } from '../commun/Bouton.tsx';
import s from './Appris.module.css';
import { BoutonAnnuler } from './BoutonAnnuler.tsx';
import { PuceSession, type CommitVue } from './CommitsDuJour.tsx';
import { Propositions } from './Propositions.tsx';

export const JOURS_PAR_PAGE = 7;

/** Ce qui attend vraiment une décision : une simple suggestion de niveau n'en est pas une. */
export function aDecider(aFaire: AFaire): Pick<AFaire, 'propositions' | 'lots'> {
	return { propositions: aFaire.propositions.filter((x) => x.genre !== 'montee' || x.vise?.proposee === true), lots: aFaire.lots };
}

/** `n` jours avant le jour `AAAA-MM-JJ`, au même calendrier. */
export function jourAvant(jour: string, n: number): string {
	const [a = 0, m = 1, j = 1] = jour.split('-').map(Number);
	return jourLocal(new Date(a, m - 1, j - n));
}

export function Appris(p: { aFaire: AFaire; jours: number; surJours(jours: number): void }): ReactNode {
	const t = useTextes().archiviste.ecritures;
	const aujourdhui = useAujourdhui();
	const fil = useFil(aujourdhui);
	const sessions = useSessionsConnues();
	const { jours } = p;
	const [vides, setVides] = useState<ReadonlySet<string>>(() => new Set());
	const surVide = useCallback(
		(jour: string, vide: boolean) =>
			setVides((x) => {
				if (x.has(jour) === vide) return x;
				const suivant = new Set(x);
				if (vide) suivant.add(jour);
				else suivant.delete(jour);
				return suivant;
			}),
		[],
	);
	const liste = Array.from({ length: jours }, (_, i) => jourAvant(aujourdhui, i));
	const { propositions, lots } = aDecider(p.aFaire);
	return (
		<div className={s.page}>
			<div className={s.colonne}>
				<Propositions titre={t.aValider} propositions={propositions} lots={lots} rechargerLots={p.aFaire.rechargerLots} fil={fil.donnees} />
				<p className={s.sous}>{t.sous}</p>
				{liste.map((jour, i) => (
					<Jour key={jour} jour={jour} rang={i} sessions={sessions} surVide={surVide} />
				))}
				{liste.every((x) => vides.has(x)) && <p className={s.sous}>{t.vide(jours)}</p>}
				<Bouton petit className={s.plus} onClick={() => p.surJours(jours + JOURS_PAR_PAGE)}>
					{t.plusTot}
				</Bouton>
			</div>
		</div>
	);
}

function Jour(p: { jour: string; rang: number; sessions: readonly SessionVue[]; surVide(jour: string, vide: boolean): void }): ReactNode {
	const textes = useTextes();
	const t = textes.archiviste;
	const fil = useFil(p.jour);
	// une ligne ajoutée en tête par « Annuler » décalerait la liste sous le pointeur ; l'écriture annulée le dit déjà
	const commits = (fil.donnees?.commits ?? []).filter((c) => !estAnnulation(c.message)).sort((a, b) => b.dateMs - a.dateMs);
	const { surVide, jour } = p;
	const vide = fil.donnees !== undefined && commits.length === 0;
	useEffect(() => surVide(jour, vide), [surVide, jour, vide]);
	if (fil.erreur) return <p className={s.avis}>{t.appris.filIllisible(fil.erreur)}</p>;
	if (commits.length === 0) return null;
	const titre = p.rang === 0 ? t.ecritures.aujourdhui : p.rang === 1 ? t.ecritures.hier : textes.commun.formats.date(commits[0]!.dateMs);
	return (
		<section aria-label={titre}>
			<h2 className={s.jour}>{titre}</h2>
			{fil.donnees?.tronque === true && <p className={s.avis}>{t.appris.tronque}</p>}
			<ul className={s.liste}>
				{commits.map((c) => (
					<Ecriture key={c.hash} commit={c} sessions={p.sessions} />
				))}
			</ul>
		</section>
	);
}

function Ecriture(p: { commit: CommitVue; sessions: readonly SessionVue[] }): ReactNode {
	const textes = useTextes();
	const t = textes.archiviste.ecritures;
	const nav = useNavigation();
	const c = p.commit;
	return (
		<li className={s.ecriture} data-annulee={c.annulation === null ? undefined : 'true'}>
			<div className={s.texte}>
				{c.informations.length === 0 && <span className={s.message}>{messageCourt(c.message)}</span>}
				{c.informations.map((x) => (
					<span key={x.texte} className={s.message}>
						{x.geste !== 'ajoutee' && <span className={s.geste}>{t[x.geste]}</span>}
						{x.texte}
					</span>
				))}
				{c.autres > 0 && <span className={s.geste}>{t.autres(c.autres)}</span>}
				<span className={s.infos}>
					{textes.commun.formats.heure(c.dateMs)} <PuceSession id={c.session} sessions={p.sessions} />
					{c.annulation !== null && <span>{t.annulee}</span>}
					{c.fiches.map((f) => (
						<button key={f} type="button" className={s.fiche} title={f} onClick={() => nav.ouvrirFiche(f)}>
							{titreFiche(f)}
						</button>
					))}
				</span>
			</div>
			<BoutonAnnuler commit={c} />
		</li>
	);
}
