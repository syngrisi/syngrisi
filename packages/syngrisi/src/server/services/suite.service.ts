import { Test, Suite } from '@models';
import * as testService from './test.service';
import log from '@lib/logger';
import { RequestUser } from '@types';
import { ApiError } from '../utils';
import { HttpStatus } from '@utils';
import { visual, visualWrite } from '../lib/visual';

const remove = (id: string, user: RequestUser) => visualWrite(async () => {
    const logOpts = {
        scope: 'removeSuite',
        itemType: 'suite',
        ref: id,
        user: user?.username,
        msgType: 'REMOVE',
    };
    log.info(`remove suite with, id: '${id}', user: '${user.username}'`, logOpts);
    const tests = visual
        ? await visual.many(Test, { suite: id }, {}, ['_id'])
        : await Test.find({ suite: id }).exec();

    for (const test of tests) {
        await testService.remove(String(test._id), user);
    }
    const suite = visual ? await visual.remove(Suite, id) : await Suite.findByIdAndDelete(id).exec();
    if (!suite) throw new ApiError(HttpStatus.NOT_FOUND, `cannot remove suite with id: '${id}', not found`);
    
    return suite;
});

const getByName = async (name: string) => visual ? visual.one(Suite, { name }) : Suite.findOne({ name }).exec();

export {
    getByName,
    remove,
};
