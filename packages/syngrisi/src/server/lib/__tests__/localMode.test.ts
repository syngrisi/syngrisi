import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Request, Response } from 'express';
import { localRoutes } from '../localMode';

function invokeLocalRoute(opts: {
    method?: string;
    path: string;
    host?: string;
    origin?: string;
    secFetchSite?: string;
    query?: Record<string, unknown>;
    headers?: Record<string, string>;
}): { status: number; body: unknown; nextCalled: boolean } {
    let status = 200;
    let body: unknown = null;
    let nextCalled = false;

    const req = {
        method: opts.method ?? 'GET',
        path: opts.path,
        query: opts.query ?? {},
        headers: {
            host: opts.host ?? '127.0.0.1:3000',
            ...(opts.origin ? { origin: opts.origin } : {}),
            ...(opts.secFetchSite ? { 'sec-fetch-site': opts.secFetchSite } : {}),
            ...(opts.headers ?? {}),
        },
    } as unknown as Request;

    const res = {
        status(code: number) {
            status = code;
            return this;
        },
        json(payload: unknown) {
            body = payload;
            return this;
        },
    } as unknown as Response;

    localRoutes(req, res, () => {
        nextCalled = true;
    });

    return { status, body, nextCalled };
}

test('localRoutes allows AI Match /v1/checks/:id/similar and RCA /dom on loopback', () => {
    const checkId = '6773f1a2b3c4d5e6f7a8b9c0';

    const similar = invokeLocalRoute({ path: `/v1/checks/${checkId}/similar` });
    assert.equal(similar.nextCalled, true);
    assert.equal(similar.status, 200);

    const dom = invokeLocalRoute({ path: `/v1/checks/${checkId}/dom`, host: 'localhost:3000' });
    assert.equal(dom.nextCalled, true);
    assert.equal(dom.status, 200);
});

test('localRoutes still rejects admin, share tokens, and cross-site requests', () => {
    const checkId = '6773f1a2b3c4d5e6f7a8b9c0';

    const admin = invokeLocalRoute({ path: '/admin' });
    assert.equal(admin.nextCalled, false);
    assert.equal(admin.status, 501);

    const shared = invokeLocalRoute({
        path: `/v1/checks/${checkId}/similar`,
        query: { share: 'secret-token' },
    });
    assert.equal(shared.nextCalled, false);
    assert.equal(shared.status, 501);

    const crossSite = invokeLocalRoute({
        path: `/v1/checks/${checkId}/similar`,
        secFetchSite: 'cross-site',
    });
    assert.equal(crossSite.nextCalled, false);
    assert.equal(crossSite.status, 403);
});
