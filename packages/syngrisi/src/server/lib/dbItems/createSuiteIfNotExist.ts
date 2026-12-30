/* eslint-disable @typescript-eslint/no-explicit-any */
import { Suite } from '@models';
import { requireVisual } from '../visual';
import log from '@logger';

export async function createSuiteIfNotExist(params: any, logsMeta = {}): Promise<any> {
    const logOpts = {
        scope: 'createSuiteIfNotExist',
        msgType: 'CREATE',
        itemType: 'VRSSuite',
    };
    if (!params.name || !params.app) throw new Error(`Cannot create suite, wrong params: '${JSON.stringify(params)}'`);

    log.debug(`try to create suite if exist, params: '${JSON.stringify(params)}'`, { ...logOpts, ...logsMeta });

    const filter = { name: params.name };
    const defaults = {
        ...params,
        createdDate: params.createdDate || new Date(),
    };

    try {
        const suite = await requireVisual().ensure(Suite, filter, defaults);

        log.debug(`suite with name: '${params.name}' was created or reused`, { ...logOpts, ...logsMeta });
        return suite;
    } catch (e: any) {
        log.error(`cannot create suite, params: '${JSON.stringify(params)}', error: '${e?.stack || e}'`, { ...logOpts, ...logsMeta });
        throw e;
    }
}
