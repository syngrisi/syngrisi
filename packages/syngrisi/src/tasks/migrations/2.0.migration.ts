/* eslint-disable no-await-in-loop,no-restricted-syntax */
import { ObjectId } from '@mikro-orm/mongodb';
import { requireMongoDb } from '../../server/lib/mongoStorage';
import { runMongoCode } from '../lib/utils';

type MigrationDoc = Record<string, unknown> & { _id: ObjectId };

function getTimestampFromId(id: unknown): Date {
    if (id instanceof ObjectId) {
        return id.getTimestamp();
    }
    return new ObjectId(String(id)).getTimestamp();
}

async function task() {
    await runMongoCode(async () => {
        const db = requireMongoDb();
        const checksCol = db.collection<MigrationDoc>('vrschecks');
        const testsCol = db.collection<MigrationDoc>('vrstests');
        const runsCol = db.collection<MigrationDoc>('vrsruns');
        const suitesCol = db.collection<MigrationDoc>('vrssuites');

        try {
            /**
             * 0. fill test collection with 'checks' field array
             */
            console.log('\nStage: 0');

            const checks = await checksCol.find({}).toArray();
            for (const check of checks) {
                const testId = check.test instanceof ObjectId ? check.test : (check.test ? new ObjectId(String(check.test)) : null);
                const test = testId ? await testsCol.findOne({ _id: testId }) : null;
                const existingChecks = Array.isArray(test?.checks) ? test.checks : [];
                if (test && testId && !existingChecks.map((x) => String(x)).includes(String(check._id))) {
                    const newChecksArray = [...existingChecks, check._id];
                    await testsCol.updateOne({ _id: test._id }, { $set: { checks: newChecksArray } });
                    process.stdout.write('.');
                } else {
                    process.stdout.write('x');
                }
            }

            /**
             * 1. fill test suite fields
             */
            console.log('\nStage: 1');

            const tests = await testsCol.find({}).toArray();

            for (const test of tests) {
                const testChecks = Array.isArray(test.checks) ? test.checks : [];
                const firstCheckId = testChecks[0];
                if (firstCheckId) {
                    const checkObjId = firstCheckId instanceof ObjectId ? firstCheckId : new ObjectId(String(firstCheckId));
                    const firstCheck = await checksCol.findOne({ _id: checkObjId });
                    if (firstCheck?.suite) {
                        test.suite = firstCheck.suite;
                        await testsCol.updateOne({ _id: test._id }, { $set: { suite: firstCheck.suite } });
                    }
                } else {
                    process.stdout.write('x');
                }
                process.stdout.write('.');
            }

            /**
             * 2. set app id for runs and suites
             */
            console.log('\nStage: 2');

            for (const x of tests) {
                const appId = x.app;
                if (x.run) {
                    const runObjId = x.run instanceof ObjectId ? x.run : new ObjectId(String(x.run));
                    await runsCol.updateOne({ _id: runObjId }, { $set: { app: appId } });
                }
                if (x.suite) {
                    const suiteObjId = x.suite instanceof ObjectId ? x.suite : new ObjectId(String(x.suite));
                    await suitesCol.updateOne({ _id: suiteObjId }, { $set: { app: appId } });
                }
                process.stdout.write('.');
            }

            /**
             * 3. populate 'runs' and 'suites' with 'createdDate' field
             */
            console.log('\nStage: 3');

            const suites = await suitesCol.find({}).toArray();
            for (const x of suites) {
                await suitesCol.updateOne({ _id: x._id }, { $set: { createdDate: getTimestampFromId(x._id) } });
                process.stdout.write('+');
            }

            const runs = await runsCol.find({}).toArray();
            for (const x of runs) {
                await runsCol.updateOne({ _id: x._id }, { $set: { createdDate: getTimestampFromId(x._id) } });
                process.stdout.write('>');
            }
        } catch (err) {
            console.error(err);
        } finally {
            console.log('\nDone');
        }
    });
}

void task();
