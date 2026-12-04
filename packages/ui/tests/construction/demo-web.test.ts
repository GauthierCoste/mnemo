import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const RACINE = join(import.meta.dirname, '..', '..');
let sortie = '';

function fichiers(dossier: string): string[] {
	return readdirSync(dossier).flatMap((n) => {
		const c = join(dossier, n);
		return statSync(c).isDirectory() ? fichiers(c) : [c];
	});
}

beforeAll(async () => {
	sortie = mkdtempSync(join(tmpdir(), 'mnemo-ui-demo-'));
	// comme `pnpm construire-demo` (NODE_ENV=production, sinon Vite garde import.meta.env.DEV vrai sous Vitest)
	const avant = process.env['NODE_ENV'];
	process.env['NODE_ENV'] = 'production';
	try {
		await build({ root: RACINE, configFile: join(RACINE, 'vite.config.ts'), mode: 'demo', logLevel: 'silent', build: { outDir: sortie, emptyOutDir: true } });
	} finally {
		if (avant === undefined) delete process.env['NODE_ENV'];
		else process.env['NODE_ENV'] = avant;
	}
}, 120_000);

afterAll(() => rmSync(sortie, { recursive: true, force: true }));

describe('construction de démonstration', () => {
	it('porte le mode démo, ses données et la version de Mnemo', () => {
		const js = fichiers(sortie)
			.filter((f) => f.endsWith('.js'))
			.map((f) => readFileSync(f, 'utf8'))
			.join('\n');
		expect(js).toContain('Refondre le module stocks pour gérer les lots');
		const version = (JSON.parse(readFileSync(join(RACINE, 'package.json'), 'utf8')) as { version: string }).version;
		expect(js).toContain(`"${version}"`);
	});

	it('n’enregistre aucun service worker', () => {
		const principal = fichiers(sortie).filter((f) => f.endsWith('.js') && readFileSync(f, 'utf8').includes('createRoot'));
		expect(principal.length).toBeGreaterThan(0);
		for (const f of principal) expect(readFileSync(f, 'utf8').includes('serviceWorker'), f).toBe(false);
	});
});
