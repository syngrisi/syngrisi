import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Request, RequestHandler, Response } from 'express';
import { ApiError } from '@utils';
import { appSettings } from '@settings';
import { authorization } from '../authorization';

const response = {} as Response;

function requestWithRole(role: string | undefined): Request {
    return (role === undefined ? {} : { user: { username: 'test-user', role } }) as Request;
}

function callMiddleware(middleware: RequestHandler, role: string | undefined): Promise<unknown> {
    return new Promise((resolve) => {
        middleware(requestWithRole(role), response, resolve);
    });
}

const roleExpectations = [
    { role: 'admin', admin: true, user: true },
    { role: 'reviewer', admin: false, user: true },
    { role: 'user', admin: false, user: true },
    { role: 'guest', admin: false, user: false },
    { role: 'unknown-role', admin: false, user: false },
    { role: undefined, admin: false, user: false },
];

for (const type of ['admin', 'user'] as const) {
    for (const authEnabled of [true, false]) {
        for (const expectation of roleExpectations) {
            const { role } = expectation;

            test(`authorization(${type}) with auth ${authEnabled} and role ${role}`, async (t) => {
                const setting = t.mock.method(appSettings, 'isAuthEnabled', async () => authEnabled);
                const error = await callMiddleware(authorization(type), role);

                assert.equal(setting.mock.callCount(), 1);
                if (!authEnabled || expectation[type]) {
                    assert.equal(error, undefined);
                } else {
                    assert.ok(error instanceof ApiError);
                    assert.equal(error.statusCode, 403);
                    assert.equal(error.message, 'Authorization Error - wrong Role');
                }
            });
        }
    }
}

test('authorization throws synchronously for an unknown type', (t) => {
    const setting = t.mock.method(appSettings, 'isAuthEnabled', async () => false);
    const next = t.mock.fn();
    const middleware = authorization('unknown-type');

    assert.throws(
        () => middleware(requestWithRole('admin'), response, next),
        (error: unknown) => {
            assert.ok(error instanceof ApiError);
            assert.equal(error.statusCode, 403);
            assert.equal(error.message, 'Authorization Error - wrong type of authorization');
            return true;
        },
    );
    assert.equal(next.mock.callCount(), 0);
    assert.equal(setting.mock.callCount(), 0);
});
