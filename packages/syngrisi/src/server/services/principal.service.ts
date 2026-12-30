import User from '../models/User.model';
import { visual } from '../lib/visual';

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

const legacyDeserialize = User.deserializeUser();

export function deserializePrincipal(username: string, done: (error: unknown, user?: Express.User | null) => void) {
    const db = visual?.mongoDatabase();
    if (!db) return legacyDeserialize(username, done);
    return findPrincipal(username, db).then(user => done(null, user), done);
}
