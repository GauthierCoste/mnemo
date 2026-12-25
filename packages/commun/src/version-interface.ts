/** Valeur du réglage `interface.version` ; `a_choisir` : la complète, avec la proposition de la simplifiée. */
export const VERSIONS_INTERFACE = ['a_choisir', 'simplifiee', 'complete'] as const;
export type VersionInterface = (typeof VERSIONS_INTERFACE)[number];

export const estVersionInterface = (v: unknown): v is VersionInterface => typeof v === 'string' && (VERSIONS_INTERFACE as readonly string[]).includes(v);
