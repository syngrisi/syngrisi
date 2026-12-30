import mongoose, { Schema, Document, Model } from 'mongoose';
import plm, { type PassportLocalMongooseDocument, type PassportLocalMongooseModel, type PassportLocalMongooseOptions } from 'passport-local-mongoose';
import { userRoles, type UserRole } from '../schemas/userRoles';
import { toJSON, paginate } from './plugins';
import { PluginExtededModel } from './plugins/utils';

// ESM/CJS interop: passport-local-mongoose exports `default` containing the plugin function
const passportLocalMongoose = (plm as typeof plm & { default?: typeof plm }).default || plm;

export type { UserRole };

export interface UserDocument extends Document {
    username: string;
    firstName: string;
    lastName: string;
    role: UserRole;
    password?: string;
    token?: string;
    apiKey?: string;
    authSource?: 'local' | 'jwt' | 'ldap' | 'api';
    createdDate?: Date;
    updatedDate?: Date;
    expiration?: Date;
    meta?: Record<string, unknown>;
    provider: 'local' | 'saml' | 'oauth';
    providerId?: string;
    setPassword(password: string): Promise<this>;
}

const UserSchema = new Schema<UserDocument>({
    username: {
        type: String,
        unique: true,
        required: [true, 'UserSchema: The "username" field must be required'],
    },
    firstName: {
        type: String,
        required: [true, 'UserSchema: The "firstName" field must be required'],
    },
    lastName: {
        type: String,
        required: [true, 'UserSchema: The "lastName" field must be required'],
    },
    role: {
        type: String,
        enum: userRoles,
        required: [true, 'UserSchema: The "role" field must be required'],
    },
    provider: {
        type: String,
        default: 'local',
    },
    providerId: {
        type: String,
    },
    password: {
        type: String,
        private: true,
    },
    token: {
        type: String,
        private: true,
    },
    apiKey: {
        type: String,
        private: true,
    },
    authSource: {
        type: String,
        enum: ['local', 'jwt', 'ldap', 'api'],
        default: 'local',
    },
    createdDate: {
        type: Date,
    },
    updatedDate: {
        type: Date,
    },
    expiration: {
        type: Date,
    },
    meta: {
        type: Object,
    },
});

UserSchema.statics.isEmailTaken = async function (username, excludeUserId) {
    const user = await this.findOne({ username, _id: { $ne: excludeUserId } });
    return !!user;
};

UserSchema.plugin(toJSON);
UserSchema.plugin(paginate);
// The plugin installs its document methods at runtime.
UserSchema.plugin(passportLocalMongoose as unknown as
    (schema: typeof UserSchema, options: PassportLocalMongooseOptions) => void, { hashField: 'password' });

// passport-local-mongoose remaps its hash field onto `password` (hashField:
// 'password') by re-adding the path via `schema.add(...)`, which replaces the
// path's SchemaType and drops the `private: true` option declared above. Restore
// it so the shared `toJSON` plugin keeps stripping the password hash from every
// serialized user, matching `token`/`apiKey` (which the plugin does not touch).
(UserSchema.path('password').options as { private?: boolean }).private = true;

const User: Model<UserDocument> = mongoose.model<UserDocument>('VRSUser', UserSchema);

export default User as PluginExtededModel<UserDocument> &
    Pick<PassportLocalMongooseModel<UserDocument & PassportLocalMongooseDocument>,
        'authenticate' | 'serializeUser' | 'deserializeUser'> & {
        isEmailTaken(username: string, excludeUserId?: string): Promise<boolean>;
    };