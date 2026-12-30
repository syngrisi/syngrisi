/* eslint-disable @typescript-eslint/no-explicit-any */

import { getVisualModelDescriptor } from '@models';
import { requireVisual } from '../visual';
import log from '@logger';

const logOpts = {
    scope: 'dbitems',
    msgType: 'DB',
};

export async function createItemProm(modelName: string, params: any): Promise<any> {
    try {
        const itemModel = getVisualModelDescriptor(modelName);
        if (!itemModel) {
            throw new Error(`Unsupported visual model: ${modelName}`);
        }
        log.debug(`start to create ORM item via promise: '${modelName}', params: '${JSON.stringify(params)}'`, logOpts);
        const item = await requireVisual().insert(itemModel, params);
        return item;
    } catch (e: any) {
        const errMsg = `cannot create '${modelName}', error: '${e.stack || e}'`;
        log.error(errMsg, logOpts);
        throw new Error(errMsg);
    }
}
