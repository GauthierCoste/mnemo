// @vitest-environment happy-dom
import { act, cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Application } from '../../src/composants/Application.tsx';
import { LienAvis } from '../../src/composants/reglages/LienAvis.tsx';
import { adresseAvis, systemeAvis } from '../../src/reglages/avis.ts';
import { creerFauxClient, rendreAvecClient, rendreApplication } from '../aides/faux-client.tsx';
import { stockage } from '../aides/stockage.ts';

// Les terminaux de la vue Sessions (restée montée) : un simple champ les remplace (voir moteurs.test.tsx).
vi.mock('../../src/terminal/Terminal.tsx', () => ({ Terminal: (p: { session: string }) => <textarea aria-label={`terminal ${p.session}`} readOnly /> }));

let stocke = new Map<string, string>();
beforeEach(() => {
	stocke = stockage();
});
afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

const SANTE = { ok: true, pid: 1, racine: '~/Dossier', racineAbsolue: '/tmp/Dossier', terminaux: { ok: true }, version: '1.16.3' };
const REPONSES = {
	'/api/sessions': { sessions: [] },
	'/api/sante': SANTE,
	'/api/fil': { commits: [], aConfirmer: [], montees: [], modifications: [] },
	'/api/memoire/graphe': { coffre: '_mnemo', fiches: [], liens: [], notions: [], sens: { disponible: false, etat: 'absent' }, modifieeMs: 0 },
	'/api/memoire/documents': { documents: [], aTraiter: [], totalDocuments: 0, totalATraiter: 0 },
	'/api/reglages': { champs: [], avertissements: [], enAttente: [] },
	'/api/claude-desktop': { installee: false, fichier: '', mnemo: 'absent', serveurs: [] },
	'/api/moteurs': { moteurs: [] },
};

/** Onglet Réglages ouvert ; rend le panneau des sections. */
async function ouvrirOnglet(reponses: Record<string, unknown> = {}): Promise<HTMLElement> {
	const faux = creerFauxClient({ ...REPONSES, ...reponses });
	await rendreApplication(<Application client={faux.client} />);
	await act(async () => within(screen.getByRole('navigation')).getByRole('button', { name: /Réglages/ }).click());
	await act(async () => screen.getByRole('tab', { name: 'Réglages' }).click());
	return screen.findByRole('navigation', { name: 'Sections des réglages' });
}

describe('adresse de la page d’avis', () => {
	it('code en base64url, sans « = »', () => {
		expect(adresseAvis('1.16.3', 'mac')).toBe('https://mnemo.digilekker.com/feedback?code=bW5lbW98MS4xNi4zfG1hYw');
		for (const systeme of ['windows', 'other'] as const) {
			const code = adresseAvis('1.16.3', systeme).split('?code=')[1] ?? '';
			expect(code).toMatch(/^[A-Za-z0-9_-]+$/);
			expect(atob(code.replace(/-/g, '+').replace(/_/g, '/'))).toBe(`mnemo|1.16.3|${systeme}`);
		}
	});

	// Mêmes codes que les tests du site (`tests/FeedbackLogTest.php`), qui les relit.
	it('version à suffixe semver', () => {
		expect(adresseAvis('1.17.0-beta.1', 'mac')).toBe('https://mnemo.digilekker.com/feedback?code=bW5lbW98MS4xNy4wLWJldGEuMXxtYWM');
		expect(adresseAvis('2.0.0+build', 'mac')).toBe('https://mnemo.digilekker.com/feedback?code=bW5lbW98Mi4wLjArYnVpbGR8bWFj');
	});

	it('système : mac, windows ou autre', () => {
		expect(systemeAvis({ platform: 'MacIntel' })).toBe('mac');
		expect(systemeAvis({ platform: 'Win32' })).toBe('windows');
		expect(systemeAvis({ userAgentData: { platform: 'Windows' }, platform: '' })).toBe('windows');
		expect(systemeAvis({ platform: 'Linux x86_64' })).toBe('other');
		expect(systemeAvis(undefined)).toBe('other');
	});
});

describe('Réglages › Donner un avis', () => {
	it('un lien vers la page du site, ouvert hors de l’app', async () => {
		const nav = await ouvrirOnglet();
		const lien = (await within(nav).findByRole('link', { name: /Donner un avis/ })) as HTMLAnchorElement;
		expect(lien.getAttribute('href')).toBe(adresseAvis('1.16.3', systemeAvis()));
		expect(lien.getAttribute('target')).toBe('_blank');
		expect(lien.getAttribute('rel')).toBe('noopener noreferrer');
		expect(lien.getAttribute('aria-current')).toBeNull();
		expect(lien.querySelector('[aria-hidden="true"]')?.textContent).toBe('↗');
	});

	it('santé pas encore lue : aucun lien', async () => {
		const nav = await ouvrirOnglet({ '/api/sante': () => new Promise(() => {}) });
		expect(within(nav).queryByRole('link')).toBeNull();
	});

	it('en démo : aucun lien, même santé lue', async () => {
		const { client } = creerFauxClient(REPONSES);
		rendreAvecClient(<LienAvis />, client);
		expect(await screen.findByRole('link', { name: /Donner un avis/ })).toBeTruthy();
		cleanup();
		const demo = creerFauxClient(REPONSES);
		await act(async () => void rendreAvecClient(<LienAvis />, { ...demo.client, fictif: true }));
		expect(demo.api.lire).toHaveBeenCalledWith('/api/sante');
		expect(screen.queryByRole('link')).toBeNull();
	});

	it('en anglais : « Give feedback »', async () => {
		stocke.set('mnemo.langue', 'en');
		await rendreApplication(<Application client={creerFauxClient(REPONSES).client} />);
		await act(async () => within(screen.getByRole('navigation')).getByRole('button', { name: /Settings/ }).click());
		await act(async () => screen.getByRole('tab', { name: 'Settings' }).click());
		const nav = await screen.findByRole('navigation', { name: 'Settings sections' });
		expect(await within(nav).findByRole('link', { name: /Give feedback/ })).toBeTruthy();
	});
});
