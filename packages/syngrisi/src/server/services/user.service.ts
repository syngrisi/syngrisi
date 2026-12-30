import { HttpStatus } from '@utils';
import type { UserDocument } from '../models/User.model';
import { User } from '@models';
import { ApiError } from '@utils';
import log from "../lib/logger";
import { UserCreateReq } from '../schemas/User.schema';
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

const mongoUsers = () => visual?.mongoDatabase()?.collection(User.collection.name);

const queryUsers = async (filter: FilterQuery<UserDocument>, options: PaginateOptions) => {
    const collection = mongoUsers();
    if (!collection) return User.paginate(filter, options);

    const { sort, limit, page, skip, countStrategy } = paginationOptions(filter, options);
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
        results: rows.map(row => User.hydrate(row, userListProjection)),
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

    const where = User.find().cast(User, { _id: id });
    const row = await collection.findOne(where, { projection: userDetailsProjection });
    return row ? User.hydrate(row, userDetailsProjection) : null;
};

const getUserByEmail = async (email: string) => User.findOne({ email });

const updateUserById = async (userId: string, updateBody: Partial<UserCreateReq>) => {
    const logOpts = {
        msgType: 'UPDATE',
        itemType: 'user',
        scope: 'updateUserById',
        ref: userId,
    };

    log.info(`Update user '${userId}', fields: ${Object.keys(updateBody).join(', ')}`, logOpts);
    const collection = mongoUsers();
    if (collection && updateBody && Object.keys(updateBody).length === 1 && Object.hasOwn(updateBody, 'role')) {
        const user = await getUserDetailsById(userId);
        if (!user) throw new ApiError(HttpStatus.NOT_FOUND, 'User not found');
        user.set({ role: updateBody.role, updatedDate: Date.now() });
        await user.validate();

        const row = await collection.findOneAndUpdate(
            User.find().cast(User, { _id: userId }),
            { $set: { role: user.role, updatedDate: user.updatedDate } },
            { projection: userDetailsProjection, returnDocument: 'after' },
        );
        if (!row) throw new ApiError(HttpStatus.NOT_FOUND, 'User not found');
        return User.hydrate(row, userDetailsProjection);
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

const deleteUserById = async (userId: string) => User.findByIdAndDelete(userId).exec();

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
