import { minimizeMetadata } from '../utils/minimizeMetadata';
import { HttpStatus } from '@utils';
import { ObjectId } from '@mikro-orm/mongodb';
import type { FilterQuery, UserDocument } from '@models';
import { User } from '@models';
import { ApiError } from '@utils';
import log from "../lib/logger";
import { UserCreateReqSchema, type UserCreateReq } from '../schemas/User.schema';
import { PaginateOptions } from '../models/plugins/utils';
import { paginationOptions, toMongoSort } from '../models/plugins/paginate.plugin';
import { castMongoFilter, ensureMongoIndexes, requireMongoDb } from '../lib/mongoStorage';
import { hashUserPassword } from '../lib/userPassword';

const indexedUserDbs = new WeakSet<object>();

const ensureUserIndexes = async () => {
    const db = requireMongoDb();
    if (!indexedUserDbs.has(db)) {
        await ensureMongoIndexes(db, User.collection.name, [{ properties: ['username'], unique: true }]);
        indexedUserDbs.add(db);
    }
    return db;
};

const isMongoDuplicateKeyError = (error: unknown): boolean =>
    typeof error === 'object' && error !== null && 'code' in error && (error as { code?: unknown }).code === 11000;

const createUser = async (userBody: UserCreateReq) => {
    const logOpts = {
        msgType: 'CREATE',
        itemType: 'user',
        ref: userBody.username,
        scope: 'createUser',
    };
    const db = await ensureUserIndexes();
    const collection = db.collection<UserStoredRow>(User.collection.name);
    const existing = await collection.findOne({ username: userBody.username }, { projection: { _id: 1 } });
    if (existing) {
        throw new ApiError(HttpStatus.BAD_REQUEST, 'Email already taken');
    }
    log.debug(`create the user with name '${userBody.username}', params: '${JSON.stringify(userBody)}'`, logOpts);

    const { salt, password } = await hashUserPassword(userBody.password);
    const doc: UserStoredRow = {
        _id: new ObjectId(),
        username: userBody.username,
        firstName: userBody.firstName,
        lastName: userBody.lastName,
        role: userBody.role,
        provider: 'local',
        authSource: 'local',
        salt,
        password,
        createdDate: new Date(),
    };
    try {
        await collection.insertOne(doc);
    } catch (error: unknown) {
        if (isMongoDuplicateKeyError(error)) {
            throw new ApiError(HttpStatus.BAD_REQUEST, 'Email already taken');
        }
        throw error;
    }
    log.debug(`password for user: '${userBody.username}' set successfully`, logOpts);
    return userDetails(doc);
};
const userDetailsProjection = {
    _id: 1, username: 1, firstName: 1, lastName: 1, role: 1, createdDate: 1, updatedDate: 1,
} as const;

const userListProjection = {
    ...userDetailsProjection, provider: 1, providerId: 1, authSource: 1, expiration: 1, meta: 1,
} as const;

type UserDetails = Pick<UserCreateReq, 'username' | 'firstName' | 'lastName' | 'role'> & {
    _id: ObjectId;
    createdDate?: Date;
    updatedDate?: Date;
};

type UserListEntry = UserDetails & {
    provider?: UserDocument['provider'];
    providerId?: string;
    authSource?: UserDocument['authSource'];
    expiration?: Date;
    meta?: Record<string, unknown>;
};

type UserStoredRow = UserListEntry & {
    password?: string;
    salt?: string;
    token?: string;
    apiKey?: string;
};

const mongoUsers = () => requireMongoDb().collection<UserStoredRow>(User.collection.name);

// Some older records and form clients supply scalar names or ISO date strings.
const profileText = (value: unknown) =>
    typeof value === 'number' || typeof value === 'boolean' ? String(value) : value;
const profileDate = (value?: Date | string | number) => {
    if (value == null || value instanceof Date) return value;
    const date = new Date(typeof value === 'string' && /^-?\d{11,}$/.test(value) ? Number(value) : value);
    return Number.isNaN(date.getTime()) ? undefined : date;
};

const userDetails = ({ _id, username, firstName, lastName, role, createdDate, updatedDate }: UserDetails) => ({
    _id, id: _id.toHexString(), username: profileText(username),
    firstName: profileText(firstName), lastName: profileText(lastName), role,
    createdDate: profileDate(createdDate), updatedDate: profileDate(updatedDate),
});

const userListEntry = (row: UserListEntry) => {
    const { provider = 'local', authSource = 'local', providerId, expiration, meta } = row;
    return { ...userDetails(row), provider, authSource, providerId, expiration: profileDate(expiration), meta: minimizeMetadata(meta) };
};

const userIdFilter = (id: string) => {
    if (!ObjectId.isValid(id)) {
        const error = new Error(`Cast to ObjectId failed for value "${id}" at path "_id" for model "VRSUser"`);
        error.name = 'CastError';
        throw error;
    }
    return { _id: new ObjectId(id) };
};

const profileFields = UserCreateReqSchema.pick({ firstName: true, lastName: true, role: true });

const queryUsers = async (filter: FilterQuery<UserDocument>, options: PaginateOptions) => {
    const collection = mongoUsers();
    const { sort, limit, page, skip, countStrategy } = paginationOptions(filter, options);
    const where = castMongoFilter(filter as Record<string, unknown>, {
        objectIdFields: ['_id'],
        dateFields: ['createdDate', 'updatedDate', 'expiration', 'timestamp'],
    });
    const [totalResults, rows] = await Promise.all([
        countStrategy === 'estimated' ? collection.estimatedDocumentCount() : collection.countDocuments(where),
        collection.find(where, {
            projection: userListProjection,
            sort: toMongoSort(sort),
            skip,
            limit,
        }).toArray(),
    ]);

    return {
        results: rows.map(userListEntry),
        page,
        limit,
        totalPages: Math.ceil(totalResults / limit),
        totalResults,
        timestamp: Number(Date.now() + String(process.hrtime()[1]).slice(3, 6)),
    };
};

const getUserById = async (id: string) => {
    const row = await mongoUsers().findOne(userIdFilter(id), { projection: userDetailsProjection });
    return row ? userDetails(row) : null;
};

const getUserDetailsById = async (id: string) => {
    return getUserById(id);
};

const getUserByEmail = async (email: string) => {
    const row = await requireMongoDb().collection(User.collection.name).findOne({ username: email });
    return row ? User.hydrate(row) : null;
};

const updateUserById = async (userId: string, updateBody: Partial<UserCreateReq> & { id?: string }) => {
    const logOpts = {
        msgType: 'UPDATE',
        itemType: 'user',
        scope: 'updateUserById',
        ref: userId,
    };

    const fields = Object.keys(updateBody);
    log.info(`Update user '${userId}', fields: ${fields.join(', ')}`, logOpts);
    const db = await ensureUserIndexes();
    const collection = db.collection<UserStoredRow>(User.collection.name);
    const where = userIdFilter(userId);
    const existing = await collection.findOne(where, { projection: userDetailsProjection });
    if (!existing) {
        throw new ApiError(HttpStatus.NOT_FOUND, 'User not found');
    }

    const merged = { ...existing, ...updateBody };
    const validated = profileFields.safeParse({
        firstName: profileText(merged.firstName),
        lastName: profileText(merged.lastName),
        role: merged.role,
    });
    if (!validated.success) {
        const details = validated.error.issues.map(issue => `${issue.path.join('.')}: ${issue.message}`);
        const error = new Error(`VRSUser validation failed: ${details.join(', ')}`);
        error.name = 'ValidationError';
        throw error;
    }

    const changes: Partial<UserStoredRow> = {};
    if (updateBody.username !== undefined && updateBody.username !== existing.username) {
        if (!updateBody.username) {
            const error = new Error('VRSUser validation failed: username: UserSchema: the username name is empty');
            error.name = 'ValidationError';
            throw error;
        }
        const duplicate = await collection.findOne(
            { username: updateBody.username, _id: { $ne: where._id } },
            { projection: { _id: 1 } },
        );
        if (duplicate) {
            throw new ApiError(HttpStatus.BAD_REQUEST, 'Email already taken');
        }
        changes.username = updateBody.username;
    }
    if (updateBody.firstName !== undefined) changes.firstName = validated.data.firstName;
    if (updateBody.lastName !== undefined) changes.lastName = validated.data.lastName;
    if (updateBody.role !== undefined) changes.role = validated.data.role;
    if (updateBody.password) {
        log.debug(`update password for '${updateBody.username ?? existing.username}'`, logOpts);
        const { salt, password } = await hashUserPassword(updateBody.password);
        changes.salt = salt;
        changes.password = password;
        log.debug(`password for '${updateBody.username ?? existing.username}' was updated`, logOpts);
    }

    let row: UserStoredRow | null;
    try {
        row = await collection.findOneAndUpdate(
            where,
            { $set: { ...changes, updatedDate: new Date() } },
            { projection: userDetailsProjection, returnDocument: 'after' },
        );
    } catch (error: unknown) {
        if (isMongoDuplicateKeyError(error)) {
            throw new ApiError(HttpStatus.BAD_REQUEST, 'Email already taken');
        }
        throw error;
    }
    if (!row) {
        throw new ApiError(HttpStatus.NOT_FOUND, 'User not found');
    }
    log.debug(`user '${updateBody.username ?? existing.username}' was updated successfully`, logOpts);
    return userDetails(row);
};

const deleteUserById = async (userId: string) => {
    const deleted = await mongoUsers().findOneAndDelete(userIdFilter(userId), { projection: userListProjection });
    return deleted ? userListEntry(deleted) : null;
};

const getUserByUsername = async (username: string | undefined) => {
    if (typeof username !== 'string' || !username) return null;
    return mongoUsers().findOne({ username }, { projection: { password: 0, salt: 0 } });
};

export {
    createUser,
    queryUsers,
    getUserById,
    getUserDetailsById,
    getUserByEmail,
    getUserByUsername,
    updateUserById,
    deleteUserById,
};
