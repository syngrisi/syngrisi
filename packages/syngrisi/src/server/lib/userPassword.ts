import { pbkdf2 as pbkdf2Callback, randomBytes as randomBytesCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const pbkdf2 = promisify(pbkdf2Callback);
const randomBytes = promisify(randomBytesCallback);

const SALT_BYTES = 32;
const ITERATIONS = 25000;
const KEYLEN = 512;
const DIGEST = 'sha256';

/**
 * Hash a user password using passport-local-mongoose v9 compatible PBKDF2-SHA256 parameters.
 */
export async function hashUserPassword(password: string): Promise<{ salt: string; password: string }> {
    if (typeof password !== 'string' || password.length === 0) {
        throw new Error('Password argument not set!');
    }
    const salt = (await randomBytes(SALT_BYTES)).toString('hex');
    const derivedKey = await pbkdf2(password, salt, ITERATIONS, KEYLEN, DIGEST);
    return {
        salt,
        password: derivedKey.toString('hex'),
    };
}

/**
 * Verify a plaintext password against a stored PBKDF2-SHA256 hex hash and hex salt.
 */
export async function verifyUserPassword(
    password: string,
    storedHash?: string,
    storedSalt?: string,
): Promise<boolean> {
    if (typeof password !== 'string' || !password || !storedHash || !storedSalt) {
        return false;
    }
    const expected = Buffer.from(storedHash, 'hex');
    if (expected.length === 0 || storedHash.length !== expected.length * 2) {
        return false;
    }
    const derived = await pbkdf2(password, storedSalt, ITERATIONS, KEYLEN, DIGEST);
    if (derived.length !== expected.length) {
        return false;
    }
    return timingSafeEqual(derived, expected);
}
