// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FicheGraphe } from '@mnemo/contrat';
import { ArbreFiches, LIGNES_MAX } from '../../src/composants/memoire/ArbreFiches.tsx';

afterEach(cleanup);

const STOCKS = 'projets/erp-saas/Module stocks.md';
const MARC = 'personnes/Marc Lefèvre.md';

function ficheGraphe(chemin: string, faitsActifs: number): FicheGraphe {
	const m = chemin.split('/');
	return { chemin, titre: m.at(-1)!.replace(/\.md$/, ''), type: 'sujet', alias: [], etats: [], faitsActifs, categories: {}, dates: [], branche: m.slice(0, -1).join('/'), parent: null };
}

describe('ArbreFiches', () => {
	const COMMANDES = 'projets/erp-saas/achats/Commandes.md';
	const FICHES = [ficheGraphe(STOCKS, 2), ficheGraphe(COMMANDES, 0), ficheGraphe(MARC, 1), ficheGraphe('Accueil.md', 0)];
	const NOMBREUSES = Array.from({ length: 600 }, (_, i) => ficheGraphe(`personnes/P${String(i).padStart(3, '0')}.md`, 0));

	type Props = ComponentProps<typeof ArbreFiches>;
	function monterArbre(o: Partial<Props> = {}) {
		HTMLElement.prototype.scrollIntoView = vi.fn();
		const ouvrir = vi.fn();
		const props: Props = { fiches: FICHES, erreur: null, courante: null, ouvrir, localisation: 0, ...o };
		const vue = render(<ArbreFiches {...props} />);
		return { ouvrir, changer: (suite: Partial<Props>) => vue.rerender(<ArbreFiches {...Object.assign(props, suite)} />) };
	}
	const lignes = () => screen.queryAllByRole('treeitem');
	const noms = () => lignes().map((l) => l.querySelector('bdi')!.textContent);
	const ligne = (name: string) => screen.getByRole('treeitem', { name });
	const active = () => document.activeElement?.querySelector('bdi')?.textContent;
	const touche = (key: string) => fireEvent.keyDown(document.activeElement!, { key });
	const filtrer = (value: string) => fireEvent.change(screen.getByPlaceholderText('Filtrer les fichiers'), { target: { value } });
	const tabulables = () => lignes().filter((l) => l.tabIndex === 0).map((l) => l.querySelector('bdi')!.textContent);

	it('au départ, tout est fermé ; seuls les dossiers de la fiche ouverte sont ouverts', () => {
		monterArbre();
		expect(noms()).toEqual(['personnes', 'projets', 'Accueil']);
		cleanup();
		monterArbre({ courante: STOCKS });
		expect(noms()).toEqual(['personnes', 'projets', 'erp-saas', 'achats', 'Module stocks', 'Accueil']);
	});

	it('fiches chargées après le montage : les dossiers de la fiche ouverte sont ouverts', () => {
		const { changer } = monterArbre({ fiches: undefined, courante: STOCKS });
		expect(lignes()).toEqual([]);
		changer({ fiches: FICHES });
		expect(ligne('Module stocks').getAttribute('aria-current')).toBe('page');
	});

	it('fiche ouverte depuis un lien : ses dossiers fermés s’ouvrent, les autres dossiers gardent leur état', () => {
		const { changer } = monterArbre({ courante: STOCKS });
		fireEvent.click(ligne('projets'));
		fireEvent.click(ligne('personnes'));
		expect(noms()).toEqual(['personnes', 'Marc Lefèvre', 'projets', 'Accueil']);
		changer({ courante: COMMANDES });
		expect(noms()).toEqual(['personnes', 'Marc Lefèvre', 'projets', 'erp-saas', 'achats', 'Commandes', 'Module stocks', 'Accueil']);
	});

	it('fiches relues : un dossier fermé par l’utilisateur reste fermé', () => {
		const { changer } = monterArbre({ courante: STOCKS });
		fireEvent.click(ligne('projets'));
		changer({ fiches: [...FICHES] });
		expect(noms()).toEqual(['personnes', 'projets', 'Accueil']);
	});

	it('rouvrir un dossier retrouve l’état de ses sous-dossiers', () => {
		monterArbre({ courante: COMMANDES });
		const avant = noms();
		fireEvent.click(ligne('projets'));
		fireEvent.click(ligne('projets'));
		expect(noms()).toEqual(avant);
	});

	it('rôles : arbre nommé, niveaux, dossiers ouverts ou fermés', () => {
		monterArbre({ courante: STOCKS });
		expect(screen.getByRole('tree', { name: 'Fiches' })).toBeTruthy();
		expect(lignes().map((l) => [l.getAttribute('aria-level'), l.getAttribute('aria-expanded')])).toEqual([
			['1', 'false'],
			['1', 'true'],
			['2', 'true'],
			['3', 'false'],
			['3', null],
			['1', null],
		]);
	});

	it('↑ ↓ Début Fin parcourent, sans dépasser les bords', () => {
		monterArbre();
		act(() => ligne('personnes').focus());
		touche('ArrowUp');
		expect(active()).toBe('personnes');
		touche('ArrowDown');
		expect(active()).toBe('projets');
		touche('End');
		expect(active()).toBe('Accueil');
		touche('ArrowDown');
		expect(active()).toBe('Accueil');
		touche('Home');
		expect(active()).toBe('personnes');
	});

	it('→ ouvre puis descend, sans effet sur une fiche ; ← remonte au parent puis ferme', () => {
		monterArbre();
		act(() => ligne('personnes').focus());
		touche('ArrowRight');
		expect([active(), noms()]).toEqual(['personnes', ['personnes', 'Marc Lefèvre', 'projets', 'Accueil']]);
		touche('ArrowRight');
		expect(active()).toBe('Marc Lefèvre');
		touche('ArrowRight');
		expect(active()).toBe('Marc Lefèvre');
		touche('ArrowLeft');
		expect(active()).toBe('personnes');
		touche('ArrowLeft');
		expect([active(), noms()]).toEqual(['personnes', ['personnes', 'projets', 'Accueil']]);
		touche('ArrowLeft');
		expect(active()).toBe('personnes');
	});

	it('Entrée et Espace ouvrent la fiche ou basculent le dossier ; la ligne garde le focus', () => {
		const { ouvrir, changer } = monterArbre();
		act(() => ligne('personnes').focus());
		touche('Enter');
		expect(ligne('personnes').getAttribute('aria-expanded')).toBe('true');
		touche('ArrowDown');
		touche('Enter');
		expect(ouvrir.mock.calls).toEqual([[MARC]]);
		changer({ courante: MARC });
		expect(active()).toBe('Marc Lefèvre');
		touche(' ');
		expect(ouvrir).toHaveBeenCalledTimes(2);
	});

	it('un clic donne le focus à la ligne, les flèches partent de là', () => {
		const { ouvrir } = monterArbre();
		fireEvent.click(ligne('projets'));
		expect(active()).toBe('projets');
		touche('ArrowDown');
		expect(active()).toBe('erp-saas');
		fireEvent.click(ligne('Accueil'));
		expect(ouvrir).toHaveBeenCalledWith('Accueil.md');
		expect(active()).toBe('Accueil');
	});

	it('touches avec ⌘, Ctrl ou ⌥ laissées au navigateur', () => {
		monterArbre();
		act(() => ligne('personnes').focus());
		for (const modificateur of ['metaKey', 'ctrlKey', 'altKey']) expect(fireEvent.keyDown(ligne('personnes'), { key: 'ArrowDown', [modificateur]: true })).toBe(true);
		expect(active()).toBe('personnes');
	});

	it('une seule ligne dans l’ordre de tabulation : la fiche ouverte, puis la ligne active, puis une autre si elle disparaît', () => {
		const { changer } = monterArbre({ courante: STOCKS });
		expect(tabulables()).toEqual(['Module stocks']);
		act(() => ligne('personnes').focus());
		expect(tabulables()).toEqual(['personnes']);
		changer({ fiches: FICHES.filter((f) => f.chemin !== MARC) });
		expect(tabulables()).toEqual(['Module stocks']);
		changer({ fiches: FICHES.filter((f) => f.chemin === 'Accueil.md') });
		expect(tabulables()).toEqual(['Accueil']);
	});

	it('filtre : dossiers des résultats ouverts et gardés ouverts ; vidé, l’arbre retrouve son état', () => {
		monterArbre();
		fireEvent.click(ligne('personnes'));
		const avant = noms();
		filtrer('commandes');
		expect(noms()).toEqual(['projets', 'erp-saas', 'achats', 'Commandes']);
		fireEvent.click(ligne('projets'));
		touche('ArrowLeft');
		touche('Enter');
		expect(noms()).toEqual(['projets', 'erp-saas', 'achats', 'Commandes']);
		filtrer('');
		expect(noms()).toEqual(avant);
	});

	it('↓ depuis le filtre va à la première ligne', () => {
		monterArbre();
		filtrer('commandes');
		fireEvent.keyDown(screen.getByPlaceholderText('Filtrer les fichiers'), { key: 'ArrowDown' });
		expect(active()).toBe('projets');
	});

	it('« Tout replier » efface le filtre', () => {
		monterArbre({ courante: STOCKS });
		filtrer('commandes');
		fireEvent.click(screen.getByRole('button', { name: 'Tout replier' }));
		expect(noms()).toEqual(['personnes', 'projets', 'Accueil']);
	});

	it('⌘- depuis une fiche : le focus passe à son dossier de premier niveau, ⌘+ y répond encore', () => {
		monterArbre({ courante: COMMANDES });
		act(() => ligne('Commandes').focus());
		fireEvent.keyDown(ligne('Commandes'), { key: '-', code: 'Minus', metaKey: true });
		expect([active(), noms()]).toEqual(['projets', ['personnes', 'projets', 'Accueil']]);
		fireEvent.keyDown(document.activeElement!, { key: '+', code: 'Equal', metaKey: true });
		expect([active(), noms().length]).toEqual(['projets', 8]);
	});

	it('plus de 400 lignes : la fiche ouverte est montrée, au départ comme depuis un lien', () => {
		const { changer } = monterArbre({ fiches: undefined, courante: 'personnes/P590.md' });
		changer({ fiches: NOMBREUSES });
		expect(ligne('P590')).toBeTruthy();
		expect(lignes()).toHaveLength(LIGNES_MAX);
		changer({ courante: 'personnes/P010.md' });
		expect(ligne('P010')).toBeTruthy();
	});

	it('plus de 400 lignes : ouvrir une fiche affichée ne déplace pas les lignes ; Fin s’arrête à la dernière affichée', () => {
		const { changer } = monterArbre({ fiches: NOMBREUSES, courante: 'personnes/P590.md' });
		const avant = noms();
		changer({ courante: 'personnes/P300.md' });
		expect(noms()).toEqual(avant);
		cleanup();
		monterArbre({ fiches: NOMBREUSES, courante: 'personnes/P010.md' });
		act(() => ligne('P010').focus());
		touche('End');
		expect(active()).toBe('P398');
		touche('ArrowDown');
		expect(active()).toBe('P398');
	});

	it('plus de 400 lignes : ← rejoint le dossier parent hors de la fenêtre', () => {
		monterArbre({ fiches: NOMBREUSES, courante: 'personnes/P590.md' });
		act(() => ligne('P590').focus());
		touche('ArrowLeft');
		expect(active()).toBe('personnes');
	});

	it('plus de 400 lignes : ouvrir un dossier avant la fiche ouverte garde ce dossier affiché', () => {
		const dossiers = Array.from({ length: 500 }, (_, i) => ficheGraphe(`projets/D${String(i).padStart(3, '0')}/note.md`, 0));
		const contenu = Array.from({ length: 300 }, (_, i) => ficheGraphe(`projets/D450/Q${i}.md`, 0));
		monterArbre({ fiches: [...dossiers, ...contenu, ficheGraphe('projets/Fin.md', 0)], courante: 'projets/Fin.md' });
		const position = noms().indexOf('D450');
		fireEvent.click(ligne('D450'));
		expect(active()).toBe('D450');
		expect(ligne('D450').getAttribute('aria-expanded')).toBe('true');
		expect(noms().indexOf('D450')).toBe(position);
	});
});
