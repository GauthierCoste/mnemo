import type { Dependances } from '../../src/application/ports.ts';
import { REGLAGES_PAR_DEFAUT } from '../../src/domaine/reglages.ts';
import type { Reglages } from '../../src/domaine/reglages.ts';

export const DEMANDER: Reglages = REGLAGES_PAR_DEFAUT;
export const AUTONOME: Reglages = { ...REGLAGES_PAR_DEFAUT, archiviste: { ...REGLAGES_PAR_DEFAUT.archiviste, demander: false } };
/** La version simplifiée est autonome même si `demander` est resté vrai. */
export const SIMPLIFIEE: Reglages = { ...REGLAGES_PAR_DEFAUT, interface: { ...REGLAGES_PAR_DEFAUT.interface, version: 'simplifiee' } };

export function avecReglages<D extends Dependances>(dep: D, reglages: Reglages): D {
	dep.reglages = () => reglages;
	return dep;
}
