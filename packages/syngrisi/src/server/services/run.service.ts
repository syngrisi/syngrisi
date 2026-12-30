import { visual, visualWrite } from '../lib/visual';
import { Test, Run } from '@models';
import log from '@lib/logger';
import * as testService from './test.service';
import { RequestUser } from '@types';
import { HttpStatus } from '@utils';
import { ApiError } from '../utils';

const getById = async (id: string) => visual ? visual.one(Run, { _id: id }) : Run.findById(id).exec();

const remove = (id: string, user: RequestUser) => visualWrite(async () => {
   
    const logOpts = {
        scope: 'removeRun',
        itemType: 'run',
        ref: id,
        user: user?.username,
        msgType: 'REMOVE',
    };
    log.info(`remove run with, id: '${id}', user: '${user.username}'`, logOpts);
    const tests = visual
        ? await visual.many(Test, { run: id }, {}, ['_id'])
        : await Test.find({ run: id }).exec();

    for (const test of tests) {
        await testService.remove(String(test._id), user);
    }
    const run = visual ? await visual.remove(Run, id) : await Run.findByIdAndDelete(id).exec();
    if (!run) {
        throw new ApiError(HttpStatus.NOT_FOUND, `cannot remove run with id: '${id}', not found`);
    }
    return run;
});

export {
    getById,
    remove,
};
