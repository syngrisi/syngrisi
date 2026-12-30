import User, { type UserDocument } from '../models/User.model';
import { visual } from '../lib/visual';
import { verifyUserPassword } from '../lib/userPassword';

type PrincipalAuthRow = {
    username?: string;
    password?: string;
    salt?: string;
};

// Passport stores the username. Always read the current role, including after a profile update.
// Retain document methods for downstream plugins, but keep password material out of the request.
export async function findPrincipal(username: string, db = visual?.mongoDatabase()) {
    if (typeof username !== 'string' || !username) return null;
    if (!db) return User.findOne({ username }).exec();
    const row = await db.collection(User.collection.name).findOne({ username }, {
        projection: { password: 0, salt: 0, token: 0, apiKey: 0 },
    });
    return row ? User.hydrate(row) : null;
}

export async function findPrincipalByApiKey(hashedApiKey: string, db = visual?.mongoDatabase()) {
    if (typeof hashedApiKey !== 'string' || !hashedApiKey) return null;
    if (!db) return User.findOne({ apiKey: hashedApiKey }).exec();
    const row = await db.collection(User.collection.name).findOne({ apiKey: hashedApiKey }, {
        projection: { password: 0, salt: 0, token: 0 },
    });
    return row ? User.hydrate(row) : null;
}

export async function authenticatePrincipal(
    username: string,
    password: string,
    db = visual?.mongoDatabase(),
): Promise<{ user: UserDocument | null; message?: string }> {
    if (typeof username !== 'string' || !username || typeof password !== 'string' || !password) {
        return { user: null, message: 'Password or username is incorrect' };
    }
    if (!db) {
        const result = await User.authenticate()(username, password);
        return result.user
            ? { user: result.user }
            : { user: null, message: result.error?.message || 'Password or username is incorrect' };
    }
    const row = await db.collection<PrincipalAuthRow>(User.collection.name).findOne(
        { username },
        { projection: { token: 0, apiKey: 0 } },
    );
    if (!row || !(await verifyUserPassword(password, row.password, row.salt))) {
        return { user: null, message: 'Password or username is incorrect' };
    }
    const user = await findPrincipal(username, db);
    return user ? { user } : { user: null, message: 'Password or username is incorrect' };
}

const legacyDeserialize = User.deserializeUser();

export function deserializePrincipal(username: string, done: (error: unknown, user?: Express.User | null) => void) {
    const db = visual?.mongoDatabase();
    if (!db) return legacyDeserialize(username, done);
    return findPrincipal(username, db).then(user => done(null, user), done);
}
