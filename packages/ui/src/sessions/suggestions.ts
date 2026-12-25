import type { EntreeServieVue, LueVue, RaisonCarteVue } from '@mnemo/contrat';
import { dernierClassement, estEcarte } from './classement.ts';
import { cartesProposees, cartesRecentes, fichesServies, titreFiche, titresConnus } from './servis.ts';

/** Entrées récentes où le service cherche une carte à écarter (`ENTREES_CONSULTEES` du service). */
export const ENTREES_ECARTABLES = 20;

export type Suggestion = { id: string; chemin: string; titre: string; raison: RaisonCarteVue | null; depuis: string | null; lue: boolean; ecartable: boolean };
export type ListesDuContexte = { injectees: { chemin: string; titre: string }[]; suggestions: Suggestion[] };

const cheminDe = (id: string): string => id.split('#')[0]!;

/** Les deux listes du panneau Contexte simplifié : même ordre que le classement, puis les pistes plus anciennes et les fiches lues. */
export function listesDuContexte(o: { entrees: readonly EntreeServieVue[]; servies: readonly string[]; lues: readonly LueVue[]; ecartes: readonly string[]; jamais: ReadonlySet<string> }): ListesDuContexte {
	const classement = dernierClassement(o.entrees, o.ecartes);
	const titres = titresConnus(o.entrees);
	const titre = (chemin: string) => titres.get(chemin) ?? titreFiche(chemin);
	const injectees = [...new Set([...o.servies, ...fichesServies(o.entrees), ...classement.filter((l) => l.servi).map((l) => cheminDe(l.id))])];
	const vues = new Set(injectees);
	const cartes = new Map(cartesProposees(o.entrees, injectees).map((c) => [cheminDe(c.id), c]));
	const recentes = cartesRecentes(o.entrees, ENTREES_ECARTABLES);
	const suggestions: Suggestion[] = [];
	const ajouter = (s: Suggestion) => {
		if (vues.has(s.chemin) || o.jamais.has(s.chemin)) return;
		vues.add(s.chemin);
		suggestions.push(s);
	};
	for (const l of classement) {
		const carte = cartes.get(cheminDe(l.id));
		ajouter({ id: l.id, chemin: cheminDe(l.id), titre: l.titre, raison: l.raison ?? carte?.raison ?? null, depuis: carte?.depuis?.titre ?? null, lue: false, ecartable: true });
	}
	const plusTot = [
		...[...cartes.values()].filter((c) => !estEcarte(c.id, o.ecartes)).map((c) => ({ heureMs: c.horodatageMs, id: c.id, titre: c.titre, raison: c.raison as RaisonCarteVue | null, lue: false, ecartable: recentes.has(c.id) })),
		...o.lues.filter((l) => !cartes.has(l.chemin)).map((l) => ({ heureMs: l.horodatageMs, id: l.chemin, titre: titre(l.chemin), raison: null, lue: true, ecartable: false })),
	].sort((a, b) => b.heureMs - a.heureMs);
	for (const { heureMs: _, ...x } of plusTot) ajouter({ ...x, chemin: cheminDe(x.id), depuis: null });
	return { injectees: injectees.map((chemin) => ({ chemin, titre: titre(chemin) })), suggestions };
}
