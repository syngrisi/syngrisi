import { subDays, dateToISO8601 } from '@utils';
import { requireMongoDb } from '../../server/lib/mongoStorage';
import { IOutputWriter } from '../lib/output-writer';

export interface RemoveOldLogsOptions {
    days: number;
    dryRun: boolean;
}

/**
 * Remove old logs task
 * Removes logs that are older than specified days
 *
 * @param options - Task options
 * @param output - Output writer for streaming results
 */
export async function removeOldLogsTask(
    options: RemoveOldLogsOptions,
    output: IOutputWriter
): Promise<void> {
    try {
        const logsCol = requireMongoDb().collection('vrslogs');
        const trashHoldDate = subDays(new Date(), options.days);
        const filter = { timestamp: { $lt: trashHoldDate } };
        const allLogsCountBefore = await logsCol.countDocuments({});
        const oldLogsCount = await logsCol.countDocuments(filter);
        output.write(`- the count of all documents is: '${allLogsCountBefore}'\n`);
        output.write(`- the count of documents to be removed is: '${oldLogsCount}'\n`);

        if (!options.dryRun) {
            output.write(`- will remove all logs older that: '${options.days}' days, '${dateToISO8601(trashHoldDate)}'\n`);
            await logsCol.deleteMany(filter);
            const allLogsCountAfter = await logsCol.countDocuments({});
            output.write(`- the count of all documents now is: '${allLogsCountAfter}'\n`);
        }

        output.write('> Done');
    } catch (e: unknown) {
        const errMsg = e instanceof Error ? e.message : String(e);
        output.write(errMsg);
        throw e;
    } finally {
        output.end();
    }
}
