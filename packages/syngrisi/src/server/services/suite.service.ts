import { Test, Suite } from '@models';
import * as testService from './test.service';
import log from '@lib/logger';
import { RequestUser } from '@types';
import { ApiError } from '../utils';
import { HttpStatus } from '@utils';
import { requireVisual, visualWrite } from '../lib/visual';

const remove = (id: string, user: RequestUser) => visualWrite(async () => {
    const store = requireVisual();
    const logOpts = {
        scope: 'removeSuite',
        itemType: 'suite',
        ref: id,
        user: user?.username,
        msgType: 'REMOVE',
    };
    log.info(`remove suite with, id: '${id}', user: '${user.username}'`, logOpts);
    const tests = await store.many(Test, { suite: id }, {}, ['_id']);

    for (const test of tests) {
        await testService.remove(String(test._id), user);
    }
    const suite = await store.remove(Suite, id);
    if (!suite) throw new ApiError(HttpStatus.NOT_FOUND, `cannot remove suite with id: '${id}', not found`);

    return suite;
});

const getByName = async (name: string) => requireVisual().one(Suite, { name });

export {
    getByName,
    remove,
};
