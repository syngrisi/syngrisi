import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { validateRequest } from '../validateRequest';

const validate = validateRequest(z.object({ body: z.object({
    items: z.array(z.object({ name: z.string().trim().min(1) })),
}) }));

test('validation forwards the parsed body and strips unknown fields', () => {
    const req = { body: { items: [{ name: '  login  ' }], extra: true } } as Request;
    let calls = 0;
    validate(req, {} as Response, error => {
        assert.ifError(error);
        calls++;
    });
    assert.equal(calls, 1);
    assert.deepEqual(req.body, { items: [{ name: 'login' }] });
});

test('Zod issues identify the invalid field without returning sensitive values', () => {
    const req = { body: { items: [{ name: 23, password: 'private-value' }] } } as Request;
    let result: { message: string } | undefined;
    const res = {
        status(code: number) { assert.equal(code, 400); return this; },
        send(body: { message: string }) { result = body; },
    } as Response;
    validate(req, res, () => assert.fail('Invalid request reached the controller'));
    assert.ok(result);
    assert.match(result.message, /body\.items\.0\.name/);
    assert.match(result.message, /REDACTED/);
    assert.doesNotMatch(result.message, /private-value/);
});
