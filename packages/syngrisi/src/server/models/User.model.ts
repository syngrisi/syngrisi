import { ObjectId } from '@mikro-orm/mongodb';
import { type UserRole } from '../schemas/userRoles';
import type { DocumentObjectOptions, StoredDocument } from './modelDescriptor';

export type { UserRole };

export interface UserFields {
    _id?: ObjectId | string;
    username: string;
    firstName: string;
    lastName: string;
    role: UserRole;
    password?: string;
    salt?: string;
    token?: string;
    apiKey?: string;
    authSource?: 'local' | 'jwt' | 'ldap' | 'api';
    createdDate?: Date;
    updatedDate?: Date;
    expiration?: Date;
    meta?: Record<string, unknown>;
    provider?: 'local' | 'saml' | 'oauth';
    providerId?: string;
    __v?: number;
    createdAt?: Date;
    updatedAt?: Date;
}

export interface UserDocument extends StoredDocument {
    username: string;
    firstName: string;
    lastName: string;
    role: UserRole;
    password?: string;
    salt?: string;
    token?: string;
    apiKey?: string;
    authSource?: 'local' | 'jwt' | 'ldap' | 'api';
    createdDate?: Date;
    updatedDate?: Date;
    expiration?: Date;
    meta?: Record<string, unknown>;
    provider: 'local' | 'saml' | 'oauth';
    providerId?: string;
}

const PRIVATE_USER_KEYS = new Set(['password', 'token', 'apiKey', 'salt', '__v', 'createdAt', 'updatedAt']);

function toUserObjectId(rawId: unknown): ObjectId {
    if (rawId instanceof ObjectId) return rawId;
    if (typeof rawId === 'string' && ObjectId.isValid(rawId)) return new ObjectId(rawId);
    if (rawId && typeof rawId === 'object' && 'toHexString' in rawId && typeof (rawId as { toHexString: () => string }).toHexString === 'function') {
        const hex = (rawId as { toHexString: () => string }).toHexString();
        if (ObjectId.isValid(hex)) return new ObjectId(hex);
    }
    return new ObjectId();
}

function buildUserDocument(input: Record<string, unknown>): UserDocument {
    const _id = toUserObjectId(input._id);
    const values: Record<string, unknown> = {
        ...input,
        _id,
        provider: (input.provider as UserDocument['provider'] | undefined) ?? 'local',
        authSource: (input.authSource as UserDocument['authSource'] | undefined) ?? 'local',
    };
    Object.defineProperties(values, {
        id: {
            get: () => _id.toHexString(),
            enumerable: false,
        },
        get: {
            value: (path: string) => path.split('.').reduce<unknown>(
                (item, key) => (item as Record<string, unknown> | null)?.[key],
                values,
            ),
            enumerable: false,
        },
        directModifiedPaths: {
            value: () => [],
            enumerable: false,
        },
        toObject: {
            value: (options: DocumentObjectOptions = {}) => {
                const out: Record<string, unknown> = { ...values };
                if (options.virtuals) out.id = _id.toHexString();
                return out;
            },
            enumerable: false,
        },
        toJSON: {
            value: (options?: DocumentObjectOptions | string) => {
                const settings = typeof options === 'object' && options ? options : {};
                const out: Record<string, unknown> = {};
                for (const [key, val] of Object.entries(values)) {
                    if (val === undefined) continue;
                    if (settings.transform !== false && PRIVATE_USER_KEYS.has(key)) continue;
                    out[key] = val;
                }
                if (settings.transform !== false) {
                    out.id = _id.toHexString();
                    delete out._id;
                    out._id = _id;
                }
                return out;
            },
            enumerable: false,
        },
    });
    return values as unknown as UserDocument;
}

class User {
    static readonly modelName = 'VRSUser';
    static readonly collection = Object.freeze({ name: 'vrsusers' });

    constructor(input: UserFields) {
        return buildUserDocument(input as unknown as Record<string, unknown>) as unknown as User;
    }

    static hydrate(row: Record<string, unknown>): UserDocument {
        return buildUserDocument(row);
    }
}

interface UserConstructor {
    readonly modelName: 'VRSUser';
    readonly collection: { readonly name: 'vrsusers' };
    readonly __docType?: UserDocument;
    new (input: UserFields): UserDocument;
    hydrate(row: Record<string, unknown>): UserDocument;
}

export default User as unknown as UserConstructor;
