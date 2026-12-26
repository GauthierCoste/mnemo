// @vitest-environment happy-dom
import type { VersionInterface } from '@mnemo/commun';
import { ROUTES, type ProfilDetailVue, type ReglagesVue } from '@mnemo/contrat';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Client } from '../../src/client/contexte.tsx';
import { creerClientDemo } from '../../src/client/demo.ts';
import { Application, type Depart } from '../../src/composants/Application.tsx';
import { AFFICHAGES, versionAffichee } from '../../src/version/affichage.ts';
import { RELECTURE_MS } from '../../src/version/version.tsx';
import { creerFauxClient, rendreApplication } from '../aides/faux-client.tsx';
import { stockage } from '../aides/stockage.ts';

vi.mock('../../src/terminal/Terminal.tsx', () => ({ Terminal: (p: { session: string }) => <textarea aria-label={`terminal ${p.session}`} readOnly /> }));
vi.mock('../../src/composants/memoire/graphe/Graphe3D.tsx', () => ({ default: () => <p>graphe</p>, Graphe3D: () => <p>graphe</p> }));

beforeEach(() => vi.stubGlobal('localStorage', stockage()));
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

async function ouvrir(version: VersionInterface, depart?: Depart, client: Client = creerClientDemo({ version })) {
	await rendreApplication(<Application client={client} {...(depart ? { depart } : {})} />);
	return client;
}

const rail = () => screen.getByRole('navigation', { name: 'Vues' });
const vues = () => within(rail()).getAllByRole('button').map((b) => b.textContent?.replace(/\d+$/u, '').trim());
const aller = (nom: RegExp) => act(async () => within(rail()).getByRole('button', { name: nom }).click());
const cliquer = (el: HTMLElement) => act(async () => el.click());
const versionLue = async (client: Client) => (await client.api.lire<ReglagesVue>(ROUTES.reglages)).champs.find((c) => c.cle === 'interface.version')?.valeur;
const bandeau = () => screen.queryByRole('region', { name: 'Une version simplifiée est disponible.' });
const interrupteur = () => screen.findByRole('switch', { name: 'Version complète' });

describe('versions de l’interface', () => {
	it('« à choisir » affiche la complète', () => {
		expect(versionAffichee('a_choisir')).toBe('complete');
		expect(AFFICHAGES.complete.vues).not.toContain('agents');
	});

	it('réglage illisible (service plus ancien) : la complète, sans bandeau', async () => {
		await rendreApplication(<Application client={creerFauxClient({ '/api/sessions': { sessions: [] } }).client} />);
		expect(within(rail()).queryByRole('button', { name: /Agents/ })).toBeNull();
		expect(bandeau()).toBeNull();
	});

	it('rien de la complète ne s’affiche avant la lecture du réglage', async () => {
		const jamais = creerFauxClient({ '/api/reglages': () => new Promise(() => {}) });
		const { render } = await import('@testing-library/react');
		const { container } = render(<Application client={jamais.client} />);
		await act(async () => {});
		expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
		expect(screen.queryByRole('navigation')).toBeNull();
	});

	it('complète choisie : ni bandeau, ni page Agents ; Archiviste et Entraîner présents', async () => {
		await ouvrir('complete', { vue: 'memoire' });
		expect(bandeau()).toBeNull();
		expect(within(rail()).queryByRole('button', { name: /Agents/ })).toBeNull();
		const onglets = within(screen.getByRole('tablist', { name: 'Mémoire' })).getAllByRole('tab');
		expect(onglets).toHaveLength(4);
		expect(screen.getByRole('button', { name: /^Archiviste/ })).toBeTruthy();
	});

	it('simplifiée : quatre vues, trois onglets de mémoire, ni Archiviste ni barre d’état', async () => {
		await ouvrir('simplifiee', { vue: 'memoire' });
		expect(vues()).toHaveLength(4);
		const onglets = within(screen.getByRole('tablist', { name: 'Mémoire' })).getAllByRole('tab');
		expect(onglets.map((o) => o.textContent?.replace(/ \(\d+\)$/u, ''))).toEqual(['Fiches', 'Graphe 3D', 'Appris']);
		expect(screen.queryByRole('button', { name: 'Archiviste' })).toBeNull();
	});

	it.each(['simplifiee', 'complete'] as const)('%s : les quotas des abonnements sont dans la barre de titre', async (version) => {
		await ouvrir(version);
		expect(await within(screen.getByRole('banner')).findByRole('button', { name: /^Quotas des abonnements/ })).toBeTruthy();
	});

	it('simplifiée : ⌥A n’ouvre pas le tiroir', async () => {
		await ouvrir('simplifiee');
		await act(async () => void fireEvent.keyDown(document.body, { code: 'KeyA', key: 'å', altKey: true }));
		expect(screen.queryByRole('complementary', { name: 'Archiviste' })).toBeNull();
	});
});

describe('bandeau des mémoires existantes', () => {
	it.each([
		['Essayer', 'simplifiee', 4],
		['Garder la version complète', 'complete', 3],
	])('« %s » enregistre %s et le bandeau disparaît', async (bouton, attendu, nombre) => {
		const client = await ouvrir('a_choisir');
		expect(vues()).toHaveLength(3);
		await cliquer(within(bandeau()!).getByRole('button', { name: bouton }));
		await waitFor(() => expect(bandeau()).toBeNull());
		expect(vues()).toHaveLength(nombre);
		expect(await versionLue(client)).toBe(attendu);
	});

	it('enregistrement refusé : l’erreur est dite, le bandeau et la complète restent', async () => {
		const client = creerClientDemo({ version: 'a_choisir' });
		vi.spyOn(client.api, 'remplacer').mockRejectedValue(new Error('disque plein'));
		await ouvrir('a_choisir', undefined, client);
		await cliquer(within(bandeau()!).getByRole('button', { name: 'Essayer' }));
		expect(await screen.findByText('Version non enregistrée : disque plein')).toBeTruthy();
		expect(bandeau()).not.toBeNull();
		expect(vues()).toHaveLength(3);
	});
});

describe('changer de version', () => {
	it('depuis les Réglages, dans les deux sens, en restant sur les Réglages', async () => {
		const client = await ouvrir('simplifiee');
		await aller(/Réglages/);
		await cliquer(await interrupteur());
		await waitFor(() => expect(vues()).toHaveLength(3));
		expect(await versionLue(client)).toBe('complete');
		await cliquer(await interrupteur());
		await waitFor(() => expect(vues()).toHaveLength(4));
		expect(await versionLue(client)).toBe('simplifiee');
		expect(screen.getByRole('region', { name: 'Réglages' })).toBeTruthy();
	});

	it('page Agents ouverte, passage à la complète par la palette : la vue devient Réglages', async () => {
		await ouvrir('simplifiee', { vue: 'agents', palette: 'version complète' });
		await cliquer(await screen.findByRole('option', { name: /Passer à la version complète/ }));
		await waitFor(() => expect(vues()).toHaveLength(3));
		expect(within(rail()).getByRole('button', { name: /Réglages/ }).getAttribute('aria-current')).not.toBeNull();
	});

	it('agent modifié non enregistré : le changement de version attend l’accord', async () => {
		const client = await ouvrir('simplifiee', { vue: 'agents' });
		await screen.findByRole('complementary', { name: 'Agent travail' });
		const description = screen.getAllByRole('textbox')[0]!;
		await act(async () => void fireEvent.change(description, { target: { value: 'Autre rôle.' } }));
		await act(async () => void fireEvent.keyDown(document.body, { code: 'KeyK', key: 'k', metaKey: true }));
		await act(async () => void fireEvent.change(within(screen.getByRole('dialog')).getByRole('combobox'), { target: { value: 'version complète' } }));
		await cliquer(await screen.findByRole('option', { name: /Passer à la version complète/ }));
		expect(await versionLue(client)).toBe('simplifiee');
		expect(screen.getByText(/les enregistrer avant de quitter la page Agents/)).toBeTruthy();
	});
});

describe('palette : la commande de version', () => {
	const entree = () => act(async () => void fireEvent.keyDown(within(screen.getByRole('dialog')).getByRole('combobox'), { key: 'Enter' }));

	it.each(['la', 'pas', 'version'])('« %s » puis Entrée ne change pas la version', async (texte) => {
		const client = await ouvrir('complete', { vue: 'sessions', palette: texte });
		await act(async () => new Promise((r) => setTimeout(r, 500)));
		await entree();
		await act(async () => new Promise((r) => setTimeout(r, 200)));
		expect(await versionLue(client)).toBe('complete');
	});

	it('choisie aux flèches, puis Entrée : la version change', async () => {
		const client = await ouvrir('complete', { vue: 'sessions', palette: 'version simplifiée' });
		await screen.findByRole('option', { name: /Passer à la version simplifiée/ });
		await act(async () => void fireEvent.keyDown(within(screen.getByRole('dialog')).getByRole('combobox'), { key: 'ArrowUp' }));
		await entree();
		await waitFor(async () => expect(await versionLue(client)).toBe('simplifiee'));
	});
});

describe('réglages au démarrage', () => {
	it('première lecture ratée : la complète, puis la version enregistrée dès que le service répond, sans démonter les vues', async () => {
		const client = creerClientDemo({ version: 'simplifiee' });
		const lire = client.api.lire.bind(client.api);
		let echecs = 1;
		vi.spyOn(client.api, 'lire').mockImplementation(((chemin: string, ...reste: []) =>
			chemin === ROUTES.reglages && echecs-- > 0 ? Promise.reject(new Error('service en démarrage')) : lire(chemin, ...reste)) as typeof client.api.lire);
		await ouvrir('simplifiee', undefined, client);
		expect(vues()).toHaveLength(3);
		const main = screen.getByRole('main');
		await waitFor(() => expect(vues()).toHaveLength(4), { timeout: RELECTURE_MS + 1500 });
		expect(screen.getByRole('main')).toBe(main);
	});

	it('la langue se lit en toutes lettres dans les Réglages simplifiés', async () => {
		await ouvrir('simplifiee', { vue: 'reglages' });
		expect(await screen.findByRole('option', { name: 'Langue du système' })).toBeTruthy();
	});
});

describe('agents en version simplifiée', () => {
	it('ni capacités ni plugins à l’écran ; un enregistrement les conserve', async () => {
		const client = creerClientDemo({ version: 'simplifiee' });
		const detail = () => client.api.lire<ProfilDetailVue>(ROUTES.profil.replace(':id', 'travail'));
		const avant = await detail();
		await ouvrir('simplifiee', { vue: 'agents' }, client);
		await screen.findByRole('complementary', { name: 'Agent travail' });
		expect(screen.queryByRole('region', { name: 'Capacités' })).toBeNull();
		expect(screen.getByRole('region', { name: 'Équipement' })).toBeTruthy();
		await act(async () => void fireEvent.change(screen.getAllByRole('textbox')[0]!, { target: { value: 'Autre rôle.' } }));
		await cliquer(within(screen.getByRole('contentinfo', { name: 'Enregistrement de l’agent' })).getByRole('button', { name: 'Enregistrer' }));
		await waitFor(async () => expect((await detail()).editable).not.toEqual(avant.editable));
		const apres = await detail();
		expect(apres.editable.hooks).toEqual(avant.editable.hooks);
		expect(apres.editable.plugins).toEqual(avant.editable.plugins);
	});

	it('l’archiviste n’est pas dans la liste', async () => {
		await ouvrir('simplifiee', { vue: 'agents' });
		const liste = await screen.findByRole('navigation', { name: 'Agents' });
		expect(within(liste).queryByRole('button', { name: /^archiviste/u })).toBeNull();
	});
});

describe('Appris', () => {
	const ecritures = () => within(screen.getByRole('region', { name: 'Aujourd’hui' })).getAllByRole('listitem');

	it('écritures du jour ; Annuler puis Rétablir', async () => {
		await ouvrir('simplifiee', { vue: 'memoire', ongletMemoire: 'appris' });
		await screen.findByRole('region', { name: 'Aujourd’hui' });
		const nombre = ecritures().length;
		await cliquer(within(ecritures()[0]!).getByRole('button', { name: /^Annuler/ }));
		const retablir = await within(ecritures()[0]!).findByRole('button', { name: /^Rétablir/ });
		expect(within(ecritures()[0]!).getByText('annulée')).toBeTruthy();
		await cliquer(retablir);
		expect(await within(ecritures()[0]!).findByRole('button', { name: /^Annuler/ })).toBeTruthy();
		expect(ecritures()).toHaveLength(nombre);
	});

	it('chaque écriture montre l’information, avec « Modifiée » si elle existait déjà', async () => {
		await ouvrir('simplifiee', { vue: 'memoire', ongletMemoire: 'appris' });
		await screen.findByRole('region', { name: 'Aujourd’hui' });
		expect(ecritures().some((e) => e.textContent?.includes('Modifiée') && e.textContent.includes('Le dépôt des factures se fait chaque nuit à 2 h.'))).toBe(true);
		expect(screen.getByText('Marc Lefèvre valide les règles de gestion des stocks.')).toBeTruthy();
		expect(screen.queryByText(/^information projets/u)).toBeNull();
		expect(screen.getByRole('button', { name: /^Annuler.*Marc Lefèvre valide/u })).toBeTruthy();
	});

	it('annulation refusée par le service : son message est affiché, l’écriture reste', async () => {
		const client = creerClientDemo({ version: 'simplifiee' });
		await ouvrir('simplifiee', { vue: 'memoire', ongletMemoire: 'appris' }, client);
		await screen.findByRole('region', { name: 'Aujourd’hui' });
		vi.spyOn(client.api, 'envoyer').mockRejectedValue(new Error('La fiche a changé depuis.'));
		await cliquer(within(ecritures()[0]!).getByRole('button', { name: /^Annuler/ }));
		expect(await screen.findByText('La fiche a changé depuis.')).toBeTruthy();
		expect(within(ecritures()[0]!).getByRole('button', { name: /^Annuler/ })).toBeTruthy();
	});
});

describe('Appris hors de l’écran', () => {
	it('une écriture ne relit que le jour courant, tous les jours seulement à l’écran', async () => {
		const client = await ouvrir('simplifiee', { vue: 'memoire', ongletMemoire: 'appris' });
		await screen.findByRole('region', { name: 'Aujourd’hui' });
		await aller(/Sessions/);
		const lire = vi.spyOn(client.api, 'lire');
		await client.api.envoyer(ROUTES.filAnnuler.replace(':id', 'abc1234'), undefined);
		await act(async () => new Promise((r) => setTimeout(r, 300)));
		expect(lire.mock.calls.filter(([chemin]) => chemin === ROUTES.fil)).toHaveLength(1);
	});
});

describe('injecter une fiche dans une session', () => {
	const boutonInjecter = () => screen.getByRole('button', { name: 'Injecter dans une session' });

	it.each(['simplifiee', 'complete'] as const)('%s : depuis la fiche ouverte, au choix de la session, puis « déjà en attente »', async (version) => {
		const client = await ouvrir(version, { vue: 'memoire', ongletMemoire: 'fichiers', fiche: 'consignes/Commits en français.md' });
		const envoyer = vi.spyOn(client.api, 'envoyer');
		await waitFor(() => expect(boutonInjecter().getAttribute('aria-haspopup')).toBe('menu'));
		await cliquer(boutonInjecter());
		const choix = (await screen.findAllByRole('menuitem')).find((x) => x.getAttribute('aria-disabled') !== 'true' && !(x as HTMLButtonElement).disabled)!;
		const nom = choix.textContent!;
		await cliquer(choix);
		expect(await screen.findByText(/^Injectée au prochain message de/)).toBeTruthy();
		expect(envoyer).toHaveBeenCalledWith(expect.stringMatching(/a-servir$/), { chemin: 'consignes/Commits en français.md' });
		await cliquer(boutonInjecter());
		const memes = (await screen.findAllByRole('menuitem')).filter((x) => x.textContent!.slice(0, 12) === nom.slice(0, 12));
		await waitFor(() => expect(memes[0]!.textContent).toContain('injectée au prochain message'));
	});

	it('sans session en cours : bouton indisponible, atteignable au clavier, raison annoncée', async () => {
		const client = creerClientDemo({ version: 'simplifiee' });
		const lire = client.api.lire.bind(client.api);
		vi.spyOn(client.api, 'lire').mockImplementation(((chemin: string, ...reste: []) => (chemin === ROUTES.sessions ? Promise.resolve({ sessions: [] }) : lire(chemin, ...reste))) as typeof client.api.lire);
		await ouvrir('simplifiee', { vue: 'memoire', fiche: 'consignes/Commits en français.md' }, client);
		const bouton = await screen.findByRole('button', { name: 'Injecter dans une session' });
		expect(bouton.getAttribute('aria-disabled')).toBe('true');
		expect((bouton as HTMLButtonElement).disabled).toBe(false);
		expect(document.getElementById(bouton.getAttribute('aria-describedby')!)!.textContent).toBe('Aucune session en cours');
	});
});

describe('barre du bas', () => {
	it.each([
		['simplifiee', false],
		['complete', true],
	] as const)('%s : le numéro de version ; coffre et connexion : %s', async (version, attendu) => {
		vi.stubEnv('VITE_VERSION_MNEMO', '9.9.9');
		await ouvrir(version);
		const barre = await screen.findByRole('contentinfo');
		await within(barre).findByText('mnemo 9.9.9');
		expect(within(barre).queryByText(/^coffre/) !== null).toBe(attendu);
		vi.unstubAllEnvs();
	});
});

describe('panneau Contexte', () => {
	it.each([
		['simplifiee', true],
		['complete', false],
	] as const)('%s : le même panneau ; ➤ et ✗ toujours affichés : %s', async (version, attendu) => {
		await ouvrir(version);
		const panneau = await screen.findByRole('complementary', { name: 'Contexte' });
		const liste = await within(panneau).findByRole('list', { name: 'Injecté dans la session' });
		expect(within(panneau).getByText('Moteur')).toBeTruthy();
		const injecter = within(liste).getAllByRole('button', { name: /^Injecter/ });
		expect(injecter.length).toBeGreaterThan(0);
		expect(injecter.every((x) => x.parentElement!.hasAttribute('data-visibles'))).toBe(attendu);
	});
});

describe('Nouvelle session', () => {
	it.each([
		['simplifiee', false],
		['complete', true],
	] as const)('%s : plugins, hooks et archiviste cités : %s', async (version, attendu) => {
		await ouvrir(version);
		await cliquer(screen.getByRole('button', { name: /^\+ (Nouvelle s|S)ession/ }));
		const fenetre = await screen.findByRole('dialog', { name: 'Nouvelle session' });
		await within(fenetre).findByRole('list', { name: 'Équipement' });
		expect(within(fenetre).queryByText(/^hooks/) !== null).toBe(attendu);
		expect(within(fenetre).queryByText(/lancé par son propre chemin/) !== null).toBe(attendu);
	});
});
