import { minimizeMetadata } from '../utils/minimizeMetadata';
import { HttpStatus } from '@utils';
import { ObjectId } from 'bson';
import type { UserDocument } from '../models/User.model';
import { User } from '@models';
import { ApiError } from '@utils';
import log from "../lib/logger";
import { UserCreateReqSchema, type UserCreateReq } from '../schemas/User.schema';
import type { QueryFilter as FilterQuery } from 'mongoose';
import { PaginateOptions } from '../models/plugins/utils';
import { paginationOptions } from '../models/plugins/paginate.plugin';
import { visual } from '../lib/visual';

const createUser = async (userBody: UserCreateReq) => {
    if (await User.isEmailTaken(userBody.username)) {
        throw new ApiError(HttpStatus.BAD_REQUEST, 'Email already taken');
    }
    const logOpts = {
        msgType: 'CREATE',
        itemType: 'user',
        ref: userBody.username,
        scope: 'createUser',
    };
    log.debug(`create the user with name '${userBody.username}', params: '${JSON.stringify(userBody)}'`, logOpts);

    const user = new User({ ...userBody, createdDate: Date.now() });
    await user.setPassword(userBody.password);
    await user.save();

    log.debug(`password for user: '${userBody.username}' set successfully`, logOpts);

    const userWithSelectedFields = await User.findById(user._id)
        .select('username firstName lastName role createdDate updatedDate createdDate')
        .exec();

    return userWithSelectedFields;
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

const mongoUsers = () => visual?.mongoDatabase()?.collection<UserListEntry>(User.collection.name);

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
    if (!collection) return User.paginate(filter, options);

    const { sort, limit, page, skip, countStrategy } = paginationOptions(filter, options);
    // Preserve casts for the existing Mongo filter syntax accepted by the list endpoint.
    const query = User.find(filter).sort(sort);
    const where = query.cast(User);
    const [totalResults, rows] = await Promise.all([
        countStrategy === 'estimated' ? collection.estimatedDocumentCount() : collection.countDocuments(where),
        collection.find(where, {
            projection: userListProjection,
            sort: query.getOptions().sort,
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

const getUserById = async (id: string) => User.findById(id)
    .select(userDetailsProjection)
    .exec();

const getUserDetailsById = async (id: string) => {
    const collection = mongoUsers();
    if (!collection) return getUserById(id);

    const row = await collection.findOne(userIdFilter(id), { projection: userDetailsProjection });
    return row ? userDetails(row) : null;
};

const getUserByEmail = async (email: string) => User.findOne({ email });

const updateUserById = async (userId: string, updateBody: Partial<UserCreateReq> & { id?: string }) => {
    const logOpts = {
        msgType: 'UPDATE',
        itemType: 'user',
        scope: 'updateUserById',
        ref: userId,
    };

    const fields = Object.keys(updateBody);
    log.info(`Update user '${userId}', fields: ${fields.join(', ')}`, logOpts);
    const collection = mongoUsers();
    // The admin form echoes both identifiers, even though it cannot edit them.
    const profileKeys = fields.filter(field => field !== 'username' && field !== 'id');
    if (collection && profileKeys.length && profileKeys.every(field => Object.hasOwn(profileFields.shape, field))) {
        const where = userIdFilter(userId);
        const user = await collection.findOne(where, { projection: userDetailsProjection });
        if (!user) throw new ApiError(HttpStatus.NOT_FOUND, 'User not found');

        if ((!Object.hasOwn(updateBody, 'username') || user.username === updateBody.username)
            && (!Object.hasOwn(updateBody, 'id') || userId === updateBody.id)) {
            const merged = { ...user, ...updateBody };
            const validated = profileFields.safeParse({
                firstName: profileText(merged.firstName), lastName: profileText(merged.lastName), role: merged.role,
            });
            if (!validated.success) {
                const details = validated.error.issues.map(issue => `${issue.path.join('.')}: ${issue.message}`);
                const error = new Error(`VRSUser validation failed: ${details.join(', ')}`);
                error.name = 'ValidationError';
                throw error;
            }
            const changes = Object.fromEntries(profileKeys.map(field => [field, validated.data[field as keyof typeof validated.data]]));

            const row = await collection.findOneAndUpdate(
                where,
                { $set: { ...changes, updatedDate: new Date() } },
                { projection: userDetailsProjection, returnDocument: 'after' },
            );
            if (!row) throw new ApiError(HttpStatus.NOT_FOUND, 'User not found');
            return userDetails(row);
        }
    }

    const user = await getUserById(userId);
    if (!user) {
        throw new ApiError(HttpStatus.NOT_FOUND, 'User not found');
    }
    if (updateBody.email && (await User.isEmailTaken(updateBody.email, userId))) {
        throw new ApiError(HttpStatus.BAD_REQUEST, 'Email already taken');
    }
    if (updateBody.password) {
        log.debug(`update password for '${updateBody.username}'`, logOpts);
        await user.setPassword(updateBody.password);
        await user.save();
        log.debug(`password for '${updateBody.username}' was updated`, logOpts);
    }
    log.debug(`user '${updateBody.username}' was updated successfully`, logOpts);

    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { password, ...newupdateBody } = updateBody;
    Object.assign(user, {
        ...newupdateBody, updatedDate: Date.now(),
    });
    await user.save();
    return user;
};

const deleteUserById = async (userId: string) => {
    const collection = mongoUsers();
    if (!collection) return User.findByIdAndDelete(userId).exec();
    const deleted = await collection.findOneAndDelete(userIdFilter(userId), { projection: userListProjection });
    return deleted ? userListEntry(deleted) : null;
};

const getUserByUsername = async (username: string | undefined) => User.findOne({ username });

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
