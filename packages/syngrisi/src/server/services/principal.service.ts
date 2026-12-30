import User, { type UserDocument } from '../models/User.model';
import { getMongoDb, requireMongoDb, type ActiveMongoDb } from '../lib/mongoStorage';
import { verifyUserPassword } from '../lib/userPassword';

type PrincipalAuthRow = {
    username?: string;
    password?: string;
    salt?: string;
};

// Passport stores the username. Always read the current role, including after a profile update.
// Retain document methods for downstream plugins, but keep password material out of the request.
export async function findPrincipal(username: string, db: ActiveMongoDb | null = getMongoDb()) {
    if (typeof username !== 'string' || !username) return null;
    const activeDb = db ?? requireMongoDb();
    const row = await activeDb.collection(User.collection.name).findOne({ username }, {
        projection: { password: 0, salt: 0, token: 0, apiKey: 0 },
    });
    return row ? User.hydrate(row) : null;
}

export async function findPrincipalByApiKey(hashedApiKey: string, db: ActiveMongoDb | null = getMongoDb()) {
    if (typeof hashedApiKey !== 'string' || !hashedApiKey) return null;
    const activeDb = db ?? requireMongoDb();
    const row = await activeDb.collection(User.collection.name).findOne({ apiKey: hashedApiKey }, {
        projection: { password: 0, salt: 0, token: 0 },
    });
    return row ? User.hydrate(row) : null;
}

export async function authenticatePrincipal(
    username: string,
    password: string,
    db: ActiveMongoDb | null = getMongoDb(),
): Promise<{ user: UserDocument | null; message?: string }> {
    if (typeof username !== 'string' || !username || typeof password !== 'string' || !password) {
        return { user: null, message: 'Password or username is incorrect' };
    }
    const activeDb = db ?? requireMongoDb();
    const row = await activeDb.collection<PrincipalAuthRow>(User.collection.name).findOne(
        { username },
        { projection: { token: 0, apiKey: 0 } },
    );
    if (!row || !(await verifyUserPassword(password, row.password, row.salt))) {
        return { user: null, message: 'Password or username is incorrect' };
    }
    const user = await findPrincipal(username, activeDb);
    return user ? { user } : { user: null, message: 'Password or username is incorrect' };
}

export function deserializePrincipal(username: string, done: (error: unknown, user?: Express.User | null) => void) {
    return findPrincipal(username).then(user => done(null, user), done);
}
