export const userRoles = ['admin', 'reviewer', 'user'] as const;
export type UserRole = typeof userRoles[number];
