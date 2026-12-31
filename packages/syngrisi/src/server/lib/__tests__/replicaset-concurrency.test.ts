import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isRetryableTransactionError, VisualStore } from '../visual';

type MockEntityManager = {
    transactional: <T>(cb: (txEm: MockEntityManager) => Promise<T>) => Promise<T>;
};

function createMockOrm() {
    const forkEm: MockEntityManager = {
        transactional: async <T>(cb: (txEm: MockEntityManager) => Promise<T>) => cb(forkEm),
    };
    return {
        em: {
            fork: () => forkEm,
        },
        close: async () => {},
    };
}

describe('replicaset transaction retry', () => {
    it('isRetryableTransactionError identifies transient, write-conflict, and retryable ensure errors', () => {
        assert.equal(
            isRetryableTransactionError({ hasErrorLabel: (label: string) => label === 'TransientTransactionError' }),
            true,
        );
        assert.equal(
            isRetryableTransactionError({ hasErrorLabel: (label: string) => label === 'UnknownTransactionCommitResult' }),
            true,
        );
        assert.equal(isRetryableTransactionError({ code: 112 }), true);
        assert.equal(isRetryableTransactionError({ code: 11000, retryableEnsure: true }), true);

        assert.equal(isRetryableTransactionError({ code: 11000 }), false);
        assert.equal(isRetryableTransactionError(new Error('boom')), false);
        assert.equal(isRetryableTransactionError(null), false);
    });

    it('retries WriteConflict (112) with per-attempt rollback cleanup and runs only winning afterCommit', async () => {
        const store = new VisualStore(createMockOrm() as never, true, true);
        let attempts = 0;
        let attempt1Rollback = 0;
        let attempt1Commit = 0;
        let attempt2Rollback = 0;
        let attempt2Commit = 0;

        const result = await store.write(async () => {
            attempts += 1;
            const currentAttempt = attempts;
            store.afterRollback(() => {
                if (currentAttempt === 1) attempt1Rollback += 1;
                else attempt2Rollback += 1;
            });
            store.afterCommit(() => {
                if (currentAttempt === 1) attempt1Commit += 1;
                else attempt2Commit += 1;
            });

            if (currentAttempt === 1) {
                throw { code: 112, message: 'WriteConflict' };
            }
            return 'ok-attempt-2';
        });

        assert.equal(result, 'ok-attempt-2');
        assert.equal(attempts, 2);
        assert.equal(attempt1Rollback, 1);
        assert.equal(attempt1Commit, 0);
        assert.equal(attempt2Rollback, 0);
        assert.equal(attempt2Commit, 1);
    });

    it('does not retry plain E11000 duplicate key errors and runs afterRollback once', async () => {
        const store = new VisualStore(createMockOrm() as never, true, true);
        let attempts = 0;
        let rollbackCount = 0;
        let commitCount = 0;

        await assert.rejects(
            () => store.write(async () => {
                attempts += 1;
                store.afterRollback(() => {
                    rollbackCount += 1;
                });
                store.afterCommit(() => {
                    commitCount += 1;
                });
                throw { code: 11000, message: 'E11000 duplicate key error' };
            }),
            (err: unknown) => Boolean(err && typeof err === 'object' && (err as { code?: unknown }).code === 11000),
        );

        assert.equal(attempts, 1);
        assert.equal(rollbackCount, 1);
        assert.equal(commitCount, 0);
    });
});
