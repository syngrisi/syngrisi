import { requireMongoDb } from '../server/lib/mongoStorage';
import { runMongoCode } from './lib/utils';

const COLLECTIONS = [
    'vrsusers',
    'vrssnapshots',
    'vrschecks',
    'vrstests',
    'vrsruns',
    'vrslogs',
    'vrsapps',
    'vrssuites',
    'vrsbaselines',
] as const;

void (async () => {
    await runMongoCode(async () => {
        const db = requireMongoDb();
        await Promise.all(
            COLLECTIONS.map(async (name) => {
                try {
                    await db.collection(name).dropIndexes();
                    console.log(`Drop: '${name}'`);
                } catch (err) {
                    console.log(`Cannot drop index '${name}', error: '${err}'`);
                }
            }),
        );
        console.log('End of reindex task');
    });
})();
