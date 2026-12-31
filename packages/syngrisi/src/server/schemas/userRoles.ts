export const userRoles = ['admin', 'reviewer', 'user'] as const;
export type UserRole = typeof userRoles[number];

const allowedRoles: Record<'admin' | 'user', readonly UserRole[]> = {
    admin: ['admin'],
    user: userRoles,
};

export type AuthorizationType = keyof typeof allowedRoles;

export function isAuthorizationType(type: string): type is AuthorizationType {
    return Object.hasOwn(allowedRoles, type);
}

export function isRoleAllowed(type: AuthorizationType, role: unknown): boolean {
    return allowedRoles[type].some((allowedRole) => allowedRole === role);
}
