import { PROFIL_ARCHIVISTE } from '@mnemo/commun';
import type { CSSProperties, ReactNode, RefObject } from 'react';
import { raccourciAlt, toucheCommande } from '../raccourcis.ts';
import { useTextes } from '../langue/langue.tsx';
import { useNavigation } from '../navigation.tsx';
import { useAffichage } from '../version/version.tsx';
import { Bascule } from './commun/Bascule.tsx';
import { Bouton } from './commun/Bouton.tsx';
import { Quotas } from './Quotas.tsx';
import { AvatarProfil, JETONS_COULEUR } from './commun/AvatarProfil.tsx';
import { useAvatarsDeProfils } from './commun/avatar-de-profil.ts';
import { LogoMnemo } from './commun/LogoMnemo.tsx';
import { BoutonModeles } from './modeles/BoutonModeles.tsx';
import s from './BarreTitre.module.css';

/**
 * Barre de titre (`.title`) : logo de Mnemo (à la couleur principale), champ de la palette (aligné à gauche, après le logo ; la
 * palette s'y pose, `champPalette`) ; le dossier Mnemo est dans la barre d'état, en bas, pas ici (décision de Gauthier) ; à droite, les quotas des abonnements (Claude, ChatGPT), le bouton des modèles locaux, puis celui de l'archiviste.
 */
export function BarreTitre(p: {
	fictif: boolean;
	tiroirOuvert: boolean;
	/**
	 * Un dialogue de l'archiviste attend l'utilisateur (`SessionVue.dialogueOuvert`) : son pouls passe en couleur
	 * d'avertissement, sans texte visible (décision de Gauthier) ; le nom accessible du bouton le dit.
	 */
	archivisteAttend: boolean;
	champPalette?: RefObject<HTMLButtonElement | null>;
	surPalette(): void;
	surArchiviste(): void;
}): ReactNode {
	const avatar = useAvatarsDeProfils()(PROFIL_ARCHIVISTE);
	const t = useTextes().coquille.barreTitre;
	const affichage = useAffichage();
	return (
		<header className={s.titre}>
			{/* en ligne, à la couleur principale (réglage `interface.accent`) */}
			<LogoMnemo className={s.marque} taille={28} />
			{p.fictif && <span className={s.fictif}>{t.fictif}</span>}
			<button ref={p.champPalette} type="button" className={s.commande} onClick={p.surPalette} aria-keyshortcuts={[...new Set(['Meta', toucheCommande().aria])].map((touche) => `${touche}+K`).join(' ')}>
				<span>{t.chercher}</span>
				<kbd>{`${toucheCommande().libelle}K`}</kbd>
			</button>
			<div className={s.droite}>
				{affichage.quotasEtModeles && (
					<>
						<Quotas />
						<BoutonModeles />
					</>
				)}
				{!affichage.barreDeSessions && <GestesDeSessions />}
				{(affichage.archiviste || p.archivisteAttend || p.tiroirOuvert) && (
					<button
						type="button"
						className={s.archiviste}
						onClick={p.surArchiviste}
						aria-keyshortcuts={affichage.archiviste ? 'Alt+A' : undefined}
						aria-expanded={p.tiroirOuvert}
						aria-label={p.archivisteAttend ? t.archivisteAttendNom : undefined}
						title={p.archivisteAttend ? t.archivisteAttendBulle : undefined}
					>
						{/* l'avatar de l'archiviste (Réglages › Agents) et, en coin, son pouls ; ambre cerclé quand il attend une réponse */}
						<span className={s.avatarArchiviste} style={{ '--profil': JETONS_COULEUR[avatar.couleur] } as CSSProperties} aria-hidden="true">
							<AvatarProfil avatar={avatar} taille={16} sansFond />
							<span className={s.pouls} data-attend={p.archivisteAttend ? 'true' : undefined} />
						</span>
						{t.archiviste}
						{affichage.archiviste && <kbd>{raccourciAlt('A')}</kbd>}
					</button>
				)}
			</div>
		</header>
	);
}

/** Gestes de la vue Sessions quand elle n'a pas sa propre barre ; « + Session » vaut depuis toutes les vues. */
function GestesDeSessions(): ReactNode {
	const nav = useNavigation();
	const t = useTextes().sessions.barre;
	return (
		<>
			{nav.vue === 'sessions' && (
				<>
					<Bascule actif={nav.panneauxSessions.dossier} surChangement={(v) => nav.montrerPanneau('dossier', v)}>
						{t.dossiers}
					</Bascule>
					<Bascule actif={nav.panneauxSessions.contexte} surChangement={(v) => nav.montrerPanneau('contexte', v)}>
						{t.contexte}
					</Bascule>
				</>
			)}
			<Bouton petit genre="primaire" onClick={nav.demanderNouvelleSession}>
				{t.nouvelleCourt}
			</Bouton>
		</>
	);
}
