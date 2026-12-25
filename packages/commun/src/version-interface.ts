/** Valeur du réglage `interface.version` ; `a_choisir` : la complète, avec la proposition de la simplifiée. */
export const VERSIONS_INTERFACE = ['a_choisir', 'simplifiee', 'complete'] as const;
export type VersionInterface = (typeof VERSIONS_INTERFACE)[number];

export const estVersionInterface = (v: unknown): v is VersionInterface => typeof v === 'string' && (VERSIONS_INTERFACE as readonly string[]).includes(v);

/** Les versions qu'une personne choisit. */
export const VERSIONS_AU_CHOIX = ['simplifiee', 'complete'] as const satisfies readonly VersionInterface[];
export type VersionAuChoix = (typeof VERSIONS_AU_CHOIX)[number];

export const estVersionAuChoix = (v: unknown): v is VersionAuChoix => typeof v === 'string' && (VERSIONS_AU_CHOIX as readonly string[]).includes(v);
