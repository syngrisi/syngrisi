/* eslint-disable @typescript-eslint/no-explicit-any */

import { App } from '@models';
import { requireVisual } from '../visual';
import log from '@logger';

export async function createAppIfNotExist(params: any): Promise<any> {
    const logOpts = {
        scope: 'createAppIfNotExist',
        msgType: 'CREATE',
        itemType: 'VRSApp',
    };
    if (!params.name) return {};

    log.debug(`try to create app if exist, params: '${JSON.stringify(params)}'`, logOpts);

    const filter = { name: params.name };
    const defaults = {
        ...params,
        createdDate: params.createdDate || new Date(),
    };

    try {
        const app = await requireVisual().ensure(App, filter, defaults);
        log.debug(`app with name: '${params.name}' was created or reused`, logOpts);
        return app;
    } catch (e: any) {
        log.error(`cannot create app, params: '${JSON.stringify(params)}', error: '${e?.stack || e}'`, logOpts);
        throw e;
    }
}
