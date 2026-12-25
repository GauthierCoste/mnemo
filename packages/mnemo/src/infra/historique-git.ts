import { execFile } from 'node:child_process';
import { access, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { Historique } from '../application/ports.ts';
import type { LignesChangees } from '../domaine/informations-ecrites.ts';
import { estIdentifiantDeCommit } from '../domaine/annulation.ts';
import { estUuid } from '../domaine/session.ts';
import { argumentsGit } from './git.ts';
import { retirerVerrouGitPerime } from './verrou-git.ts';
import type { OptionsVerrouGit } from './verrou-git.ts';

/** Plafond du nombre de commits relus par `journal`. */
const JOURNAL_MAX = 500;
const RE_JOUR = /^(\d{4})-(\d{2})-(\d{2})$/u;

/** Minuit local du jour `AAAA-MM-JJ`, en ISO 8601 avec le décalage de ce moment-là ; null si la date est mal formée. */
function minuitLocal(jour: string): string | null {
	const m = RE_JOUR.exec(jour);
	if (m === null) return null;
	const [annee, mois, j] = [Number(m[1]), Number(m[2]), Number(m[3])];
	const d = new Date(annee, mois - 1, j);
	if (d.getFullYear() !== annee || d.getMonth() !== mois - 1 || d.getDate() !== j) return null;
	const deux = (n: number) => String(n).padStart(2, '0');
	const decalage = -d.getTimezoneOffset();
	const signe = decalage < 0 ? '-' : '+';
	const absolu = Math.abs(decalage);
	return `${m[1]}-${m[2]}-${m[3]}T00:00:00${signe}${deux(Math.floor(absolu / 60))}:${deux(absolu % 60)}`;
}

/** Arguments de `git log` pour la période demandée ; null si elle ne peut contenir aucun commit. */
function argumentsDePeriode(depuis: string, limite: number, jusqua: string | undefined): string[] | null {
	const since = minuitLocal(depuis);
	if (since === null) throw new Error(`Date invalide : « ${depuis} » (attendu AAAA-MM-JJ).`);
	const until = jusqua === undefined ? null : minuitLocal(jusqua);
	if (jusqua !== undefined && until === null) throw new Error(`Date invalide : « ${jusqua} » (attendu AAAA-MM-JJ).`);
	if (!Number.isInteger(limite) || limite < 1) return null;
	return [`--since=${since}`, ...(until === null ? [] : [`--until=${until}`]), `--max-count=${Math.min(limite, JOURNAL_MAX)}`];
}

/** Lit un `git log --format=%x1e%h -p -U0` ; une ligne de contenu commence toujours par « + » ou « - ». */
function lireLignesChangees(sortie: string): Map<string, LignesChangees[]> {
	const parCommit = new Map<string, LignesChangees[]>();
	for (const bloc of sortie.split(/^\x1e/mu).slice(1)) {
		const [hash, ...lignes] = bloc.split('\n');
		const fichiers: LignesChangees[] = [];
		let dansLeContenu = false;
		let fichierSupprime = false;
		for (const ligne of lignes) {
			if (ligne.startsWith('diff --git ')) {
				fichiers.push({ ajoutees: [], retirees: [] });
				dansLeContenu = false;
			} else if (ligne.startsWith('@@ ')) dansLeContenu = true;
			else if (!dansLeContenu) fichierSupprime ||= ligne.startsWith('deleted file mode ');
			else if (ligne.startsWith('+')) fichiers.at(-1)?.ajoutees.push(ligne.slice(1));
			else if (ligne.startsWith('-')) fichiers.at(-1)?.retirees.push(ligne.slice(1));
		}
		if (!fichierSupprime) parCommit.set(hash!, fichiers);
	}
	return parCommit;
}

// La mémoire est écrite en « \n » : aucune conversion de fin de ligne, quel que soit le réglage global de l'utilisateur.
const OPTIONS_MEMOIRE = ['core.autocrlf=false'];
/** Branche de la mémoire. */
const BRANCHE = 'main';

/** `options` : détection d'un git en cours et journal du retrait d'un `index.lock` périmé (tests). */
export function historiqueGit(racineMemoire: string, options: OptionsVerrouGit = {}): Historique {
	function git(args: string[]): Promise<string> {
		return new Promise((resoudre, rejeter) => {
			execFile(
				'git',
				argumentsGit(OPTIONS_MEMOIRE, args),
				{
					cwd: racineMemoire,
					maxBuffer: 64 * 1024 * 1024,
					// Windows : sans console qui s'ouvre à chaque commit quand le service tourne détaché
					windowsHide: true,
					env: {
						...process.env,
						GIT_AUTHOR_NAME: 'Mnemo',
						GIT_AUTHOR_EMAIL: 'mnemo@localhost',
						GIT_COMMITTER_NAME: 'Mnemo',
						GIT_COMMITTER_EMAIL: 'mnemo@localhost',
					},
				},
				(erreur, sortie, sortieErreur) => {
					if (erreur) {
						rejeter(new Error(messageEchecGit(args[0] ?? '', sortieErreur || erreur.message, racineMemoire)));
					} else {
						resoudre(sortie);
					}
				},
			);
		});
	}

	async function aUnCommit(): Promise<boolean> {
		try {
			await git(['rev-parse', '--verify', '--quiet', 'HEAD']);
			return true;
		} catch {
			return false;
		}
	}

	/** Contenus des objets git `ids`, dans l'ordre, lus en un seul processus. */
	function contenus(ids: readonly string[]): Promise<string[]> {
		return new Promise((resoudre, rejeter) => {
			const enfant = execFile(
				'git',
				argumentsGit(OPTIONS_MEMOIRE, ['cat-file', '--batch']),
				{ cwd: racineMemoire, maxBuffer: 256 * 1024 * 1024, windowsHide: true, encoding: 'buffer' },
				(erreur, sortie, sortieErreur) => {
					if (erreur) return rejeter(new Error(messageEchecGit('cat-file', sortieErreur.toString('utf8') || erreur.message, racineMemoire)));
					const textes: string[] = [];
					let position = 0;
					for (const id of ids) {
						const finEntete = sortie.indexOf(0x0a, position);
						const taille = /^[0-9a-f]+ blob (\d+)$/u.exec(sortie.toString('utf8', position, finEntete))?.[1];
						if (taille === undefined) return rejeter(new Error(`git cat-file a échoué : objet ${id} illisible.`));
						const fin = finEntete + 1 + Number(taille);
						textes.push(sortie.toString('utf8', finEntete + 1, fin));
						position = fin + 1;
					}
					resoudre(textes);
				},
			);
			enfant.stdin?.on('error', () => {}); // git arrêté avant d'avoir tout lu : l'échec arrive par le rappel
			enfant.stdin?.end(ids.map((id) => `${id}\n`).join(''));
		});
	}

	return {
		async initialiser() {
			try {
				await access(join(racineMemoire, '.git'));
				return;
			} catch {
				// pas encore initialisé
			}
			await mkdir(racineMemoire, { recursive: true });
			// `--initial-branch` n'existe qu'à partir de git 2.28 : la branche est posée ensuite, pour tout git
			await git(['init']);
			await git(['symbolic-ref', 'HEAD', `refs/heads/${BRANCHE}`]);
		},

		async modificationsEnCours() {
			const sortie = await git(['status', '--porcelain=v1', '-z', '--untracked-files=all']);
			const morceaux = sortie.split('\0');
			const chemins: string[] = [];
			for (let i = 0; i < morceaux.length; i++) {
				const entree = morceaux[i] ?? '';
				if (entree.length < 4) continue;
				const etat = entree.slice(0, 2);
				chemins.push(entree.slice(3));
				// Renommage ou copie : le chemin d'origine suit dans l'entrée suivante.
				if (etat.includes('R') || etat.includes('C')) {
					i += 1;
					const origine = morceaux[i];
					if (origine) chemins.push(origine);
				}
			}
			return chemins.sort();
		},

		async commit(message, chemins, session) {
			const cibles = chemins === 'tout' ? [] : ['--', ...chemins];
			if (chemins !== 'tout' && chemins.length === 0) return null;
			// un git tué (hook `fin` coupé) a pu laisser son verrou : sans ce retrait, toute écriture échouerait désormais
			await retirerVerrouGitPerime(racineMemoire, options);
			await git(['add', '-A', ...cibles]);
			const staged = (await git(['diff', '--cached', '--name-only', ...cibles])).trim();
			if (staged === '') return null;
			await git(['commit', '--no-verify', '-m', message, ...(session !== undefined && estUuid(session) ? ['-m', `Mnemo-Session: ${session}`] : []), ...cibles]);
			return (await git(['rev-parse', '--short', 'HEAD'])).trim();
		},

		async journal(depuis, limite, jusqua) {
			const periode = argumentsDePeriode(depuis, limite, jusqua);
			if (periode === null || !(await aUnCommit())) return [];
			// Format fixe : \x1e avant chaque commit ; champs séparés par \x1f : hash, date, trailer, sujet, puis un \x1f final ;
			// avec -z, un NUL suit l'en-tête et les fichiers viennent ensuite, séparés par NUL. Le sujet, en dernier, peut contenir
			// n'importe quoi sauf NUL : on découpe sur l'en-tête (hash et date) et sur ce premier NUL, jamais sur le sujet.
			const sortie = await git([
				'log',
				'-z',
				'--name-only',
				...periode,
				'--format=%x1e%h%x1f%ct%x1f%(trailers:key=Mnemo-Session,valueonly=true,separator=%x2c)%x1f%s%x1f',
			]);
			const lignes: { hash: string; dateMs: number; message: string; fichiers: string[]; session: string | null }[] = [];
			const entete = /\x1e([0-9a-f]{4,64})\x1f(\d+)\x1f/uy;
			let position = 0;
			while (position < sortie.length) {
				entete.lastIndex = position;
				const m = entete.exec(sortie);
				if (m === null) break; // sortie inattendue : on garde ce qui est lu
				// Le sujet va jusqu'au premier NUL (il n'en contient pas) ; un faux en-tête dans le sujet est ainsi sauté.
				const nul = sortie.indexOf('\0', entete.lastIndex);
				const tete = sortie.slice(entete.lastIndex, nul === -1 ? sortie.length : nul);
				const fichiers: string[] = [];
				position = nul === -1 ? sortie.length : nul + 1;
				while (position < sortie.length) {
					entete.lastIndex = position;
					if (entete.test(sortie)) break; // commit suivant
					const fin = sortie.indexOf('\0', position);
					const brut = sortie.slice(position, fin === -1 ? sortie.length : fin).replace(/^\n/u, '');
					if (brut !== '') fichiers.push(brut);
					position = fin === -1 ? sortie.length : fin + 1;
				}
				const separateur = tete.indexOf('\x1f');
				if (separateur === -1) continue;
				const dernier = tete.slice(0, separateur).trim().split(',').at(-1)?.trim() ?? '';
				const sujet = tete.slice(separateur + 1).replace(/\x1f$/u, '').replace(/[\x00-\x1f]/gu, ' ');
				lignes.push({ hash: m[1]!, dateMs: Number(m[2]) * 1000, message: sujet, fichiers, session: estUuid(dernier) ? dernier : null });
			}
			return lignes;
		},

		async lignesChangees(depuis, limite, jusqua) {
			const periode = argumentsDePeriode(depuis, limite, jusqua);
			if (periode === null || !(await aUnCommit())) return new Map();
			return lireLignesChangees(await git(['log', ...periode, '--format=%x1e%h', '-p', '-U0', '--no-color', '--no-ext-diff', '--no-textconv', '--no-renames', '--', '*.md']));
		},

		async contenuDuCommit(id) {
			if (!estIdentifiantDeCommit(id)) return null;
			let entier: string;
			try {
				entier = (await git(['rev-parse', '--verify', '--quiet', `${id}^{commit}`])).trim();
				await git(['merge-base', '--is-ancestor', entier, 'HEAD']);
			} catch {
				return null;
			}
			const [hash, message] = (await git(['log', '-1', '--format=%h%x1f%s', entier])).trimEnd().split('\x1f');
			const morceaux = (await git(['diff-tree', '--root', '-r', '-z', '--no-commit-id', '--no-renames', '--no-abbrev', entier])).split('\0');
			const changes: { chemin: string; avant: string | null; apres: string | null }[] = [];
			const objet = (sha: string): string | null => (/^0+$/u.test(sha) ? null : sha);
			for (let i = 0; i + 1 < morceaux.length; i += 2) {
				const [, , avant, apres] = morceaux[i]!.split(' ');
				changes.push({ chemin: morceaux[i + 1]!, avant: objet(avant!), apres: objet(apres!) });
			}
			const ids = [...new Set(changes.flatMap((c) => [c.avant, c.apres]).filter((s) => s !== null))];
			const lus = ids.length === 0 ? [] : await contenus(ids);
			const textes = new Map(ids.map((sha, i) => [sha, lus[i]!]));
			const texte = (sha: string | null): string | null => (sha === null ? null : textes.get(sha)!);
			return { hash: hash!, message: message!, fichiers: changes.map((c) => ({ chemin: c.chemin, avant: texte(c.avant), apres: texte(c.apres) })) };
		},

		async annulations() {
			if (!(await aUnCommit())) return [];
			const sortie = await git(['log', '--basic-regexp', '--grep=^mnemo: annule ', '--format=%h%x1f%s']);
			return sortie.split('\n').filter((l) => l !== '').map((ligne) => {
				const [hash, message] = ligne.split('\x1f');
				return { hash: hash!, message: message! };
			});
		},
	};
}

/**
 * Message d'un git en échec. Git refuse un dépôt dont le propriétaire n'est pas l'utilisateur (« dubious ownership » : dossier
 * créé par un administrateur, disque FAT ou exFAT, partage réseau, fréquent sous Windows) : la commande qui l'autorise est donnée.
 */
export function messageEchecGit(sousCommande: string, sortieErreur: string, racineMemoire: string): string {
	const brut = `git ${sousCommande} a échoué : ${sortieErreur.trim()}`;
	if (!/dubious ownership/iu.test(sortieErreur)) return brut;
	const chemin = racineMemoire.replaceAll('\\', '/');
	return `${brut}\nGit refuse ce dépôt, qui n'appartient pas à l'utilisateur courant. Pour l'autoriser : git config --global --add safe.directory "${chemin}"`;
}
