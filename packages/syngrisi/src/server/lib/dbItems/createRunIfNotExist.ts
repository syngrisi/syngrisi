/* eslint-disable @typescript-eslint/no-explicit-any */
import { Run } from '@models';
import { requireVisual } from '../visual';
import { errMsg } from '@utils';
import log from '@logger';

export async function createRunIfNotExist(params: any, logsMeta = {}): Promise<any> {
    const logOpts = {
        scope: 'createRunIfNotExist',
        msgType: 'CREATE',
        itemType: 'VRSRun',
    };
    try {
        if (!params.name || !params.app || !params.ident) {
            throw new Error(`Cannot create run, wrong params: '${JSON.stringify(params)}'`);
        }

        log.debug(`try to create run if exist, params: '${JSON.stringify(params)}'`, { ...logOpts, ...logsMeta });

        const filter = { ident: params.ident };
        const defaults = {
            ...params,
            createdDate: params.createdDate || new Date(),
        };

        const run = await requireVisual().ensure(Run, filter, defaults);

        log.debug(`run with name: '${params.name}' was created: ${run}`, { ...logOpts, ...logsMeta });
        return run;
    } catch (e: any) {
        log.error(`cannot create run, params: '${JSON.stringify(params)}', error: '${errMsg(e)}', obj: ${JSON.stringify(e)}`, { ...logOpts, ...logsMeta });
        throw e;
    }
}
