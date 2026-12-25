import type { ReactNode } from 'react';
import type { GraphePrepare } from '../../../graphe/donnees.ts';
import { PLAFOND_FICHES } from '../../../graphe/plafond.ts';
import { useTextes } from '../../../langue/langue.tsx';

/** Branche affichée par le graphe ; en grande mémoire, ni toute la mémoire ni une branche au-dessus du plafond. */
export function SelecteurBranche(p: { graphe: GraphePrepare; branche: string; grande: boolean; surBranche(b: string): void }): ReactNode {
	const t = useTextes().memoire.graphe.pilotage;
	return (
		<select value={p.branche} onChange={(e) => p.surBranche(e.target.value)}>
			<option value="" disabled={p.grande}>
				{t.toutLeCoffre}
			</option>
			{p.graphe.branches.map(([branche, fiches]) => (
				<option key={branche} value={branche} disabled={p.grande && fiches > PLAFOND_FICHES}>
					{`${'  '.repeat(branche.split('/').length - 1)}${t.optionBranche(branche.split('/').pop() ?? branche, fiches)}`}
				</option>
			))}
		</select>
	);
}
