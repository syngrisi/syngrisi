import type { ObjectId } from '@mikro-orm/mongodb';

export interface RequestUser {
    _id: ObjectId | string;
    changePassword?: (currentPassword: string, newPassword: string) => void;
    apiKey?: string;
    username: string;
    role?: string;
    id?: string;
    firstName?: string;
    lastName?: string;
    save?: () => void;
    setPassword?: (newPassword: string) => void;
}
