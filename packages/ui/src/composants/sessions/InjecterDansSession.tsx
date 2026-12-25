/** « Injecter dans une session », depuis une fiche ou le graphe : le choix d'une session, puis l'injection à son prochain message. */
import type { SessionVue } from '@mnemo/contrat';
import { useId, useState, type ReactNode } from 'react';
import { useAServir, useNomRacine, useServis, useSessions } from '../../client/hooks.ts';
import { useTextes } from '../../langue/langue.tsx';
import { destinationDeSession } from '../../sessions/groupes.ts';
import { Bouton } from '../commun/Bouton.tsx';
import b from '../commun/Bouton.module.css';
import { cx } from '../commun/classes.ts';
import { ItemMenu, MenuModeles } from '../modeles/MenuModeles.tsx';
import sm from '../modeles/Modeles.module.css';
import { useToast } from '../Toast.tsx';
import { useOuvrirSession } from './ouvrir-session.ts';
import s from './InjecterDansSession.module.css';

export function InjecterDansSession(p: { chemin: string }): ReactNode {
	const t = useTextes().sessions;
	const ouvrirSession = useOuvrirSession();
	const idRaison = useId();
	const nomRacine = useNomRacine();
	const sessions = useSessions().filter((x) => destinationDeSession(x) === 'grille');
	const [faite, setFaite] = useState<{ chemin: string; session: SessionVue } | null>(null);
	const annonce = faite?.chemin === p.chemin ? faite.session : null;
	if (sessions.length === 0) {
		return (
			<>
				<Bouton petit indisponible={{ raison: idRaison }} title={t.injecterDans.aucune}>
					{t.injecterDans.bouton}
				</Bouton>
				<span id={idRaison} hidden>
					{t.injecterDans.aucune}
				</span>
			</>
		);
	}
	return (
		<span className={s.groupe}>
			<MenuModeles
				libelle={t.injecterDans.bouton}
				titre={t.injecterDans.aide}
				classeBouton={cx(b.bouton, b.primaire, b.petit)}
				contenuBouton={
					<>
						{t.injecterDans.bouton} <span aria-hidden="true">▾</span>
					</>
				}
				alignement="droite"
				entete={<p className={sm.note}>{t.injecterDans.aide}</p>}
			>
				{(fermer) =>
					sessions.map((x) => (
						<ChoixSession
							key={x.id}
							session={x}
							chemin={p.chemin}
							dossier={x.dossier || nomRacine}
							surInjectee={() => {
								fermer();
								setFaite({ chemin: p.chemin, session: x });
							}}
						/>
					))
				}
			</MenuModeles>
			{annonce !== null && (
				<span className={s.faite} role="status">
					{t.injecterDans.faite(annonce.objectif ?? t.sansObjectif)}{' '}
					<button type="button" className={s.lien} onClick={() => ouvrirSession(annonce.id)}>
						{t.injecterDans.voir}
					</button>
				</span>
			)}
		</span>
	);
}

function ChoixSession(p: { session: SessionVue; chemin: string; dossier: string; surInjectee(): void }): ReactNode {
	const t = useTextes().sessions;
	const toast = useToast();
	const servis = useServis(p.session.id);
	const aServir = useAServir(p.session.id);
	const [envoi, setEnvoi] = useState(false);
	const deja = (servis.donnees ?? []).some((e) => e.ids.some((id) => id.split('#')[0] === p.chemin));
	const attend = aServir.chemins.includes(p.chemin);
	const injecter = async () => {
		setEnvoi(true);
		try {
			await aServir.servir(p.chemin);
			p.surInjectee();
		} catch (e) {
			toast(e instanceof Error ? e.message : t.actionImpossible);
			setEnvoi(false);
		}
	};
	return (
		<ItemMenu
			libelle={p.session.objectif ?? t.sansObjectif}
			detail={deja ? t.injecterDans.dejaInjectee : attend ? t.injecterDans.enAttente : `${p.session.profil} · ${p.dossier} · ${t.etats[p.session.etat]}`}
			desactive={deja || attend || envoi}
			surChoix={() => void injecter()}
		/>
	);
}
