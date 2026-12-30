import { visual } from '../lib/visual';
import { Check } from '@models';
import type { CheckDocument } from '../models/Check.model';


type statusType = 'Bug' | 'Accepted' | 'Unaccepted' | 'Partially';

export const calculateAcceptedStatus = async function calculateAcceptedStatus(testId: string | CheckDocument['test']): Promise<statusType> {
    const checksInTest = visual
        ? await visual.many(Check, { test: testId }, {}, ['markedAs'])
        : await Check.find({ test: String(testId) }, { _id: 0, markedAs: 1 }).lean().exec();
    const statuses = checksInTest.map((x) => x.markedAs);
    if (statuses.length < 1) {
        return 'Unaccepted';
    }
    let testCalculatedStatus: statusType = 'Unaccepted';
    if (statuses.some((x) => x === 'accepted')) {
        testCalculatedStatus = 'Partially';
    }
    if (statuses.every((x) => x === 'accepted')) {
        testCalculatedStatus = 'Accepted';
    }
    return testCalculatedStatus;
};
