/* eslint-disable @typescript-eslint/ban-ts-comment */
import { HttpStatus } from '@utils';
import type { UserDocument } from '../models/User.model';
import { User } from '@models';
import { ApiError } from '@utils';
import log from "../lib/logger";
import { UserCreateReq } from '../schemas/User.schema';
import type { QueryFilter as FilterQuery } from 'mongoose';
import { PaginateOptions } from '../models/plugins/utils';
import { visual } from '../lib/visual';

const createUser = async (userBody: UserCreateReq) => {
    //  @ts-ignore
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
const queryUsers = async (filter: FilterQuery<UserDocument>, options: PaginateOptions) => {
    const users = await User.paginate(filter, options);
    return users;
};

const userDetailsProjection = {
    _id: 1, username: 1, firstName: 1, lastName: 1, role: 1, createdDate: 1, updatedDate: 1,
} as const;

const getUserById = async (id: string) => User.findById(id)
    .select(userDetailsProjection)
    .exec();

const getUserDetailsById = async (id: string) => {
    const db = visual?.mongoDatabase();
    if (!db) return getUserById(id);

    const { ObjectId } = await import('@mikro-orm/mongodb');
    const row = await db.collection(User.collection.name).findOne(
        { _id: new ObjectId(id) },
        { projection: userDetailsProjection },
    );
    return row ? User.hydrate(row, userDetailsProjection) : null;
};

const getUserByEmail = async (email: string) => User.findOne({ email });

const updateUserById = async (userId: string, updateBody: UserCreateReq) => {
    const logOpts = {
        msgType: 'UPDATE',
        itemType: 'user',
        scope: 'updateUserById',
        ref: userId,
    };

    log.info(`update user with id: '${userId}' name '${updateBody.username}', params: '${JSON.stringify(updateBody)}'`, logOpts);
    const user = await getUserById(userId);
    if (!user) {
        throw new ApiError(HttpStatus.NOT_FOUND, 'User not found');
    }
    //  @ts-ignore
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
