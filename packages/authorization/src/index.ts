
export const LEGACY_ROLES = ['ADMIN', 'MANAGEMENT', 'BD', 'SOURCING', 'LOGISTICS', 'FINANCE'] as const;
export type LegacyRole = (typeof LEGACY_ROLES)[number];

export function canAccessBusinessOperation(): false
{ return false; }
