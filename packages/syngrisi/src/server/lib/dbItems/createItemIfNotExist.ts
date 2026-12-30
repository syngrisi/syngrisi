/* eslint-disable @typescript-eslint/no-explicit-any */

import { getVisualModelDescriptor } from '@models';
import { requireVisual } from '../visual';
import log from '@logger';

export async function createItemIfNotExist(modelName: string, params: any, logsMeta = {}): Promise<any> {
    const logOpts = {
        scope: 'createItemIfNotExist',
        msgType: 'CREATE',
        itemType: modelName,
    };
    const itemModel = getVisualModelDescriptor(modelName);
    if (!itemModel) {
        throw new Error(`Unsupported visual model: ${modelName}`);
    }
    try {
        const item = await requireVisual().ensure(itemModel, params, params);

        log.info(`ORM item '${modelName}' was created: '${JSON.stringify(item)}'`, { ...logOpts, ...{ ref: String(item?._id) }, ...logsMeta });
        return item;
    } catch (e: any) {
        log.debug(`cannot create '${modelName}' ORM item, error: '${e.stack || e}'`, { ...logOpts, ...logsMeta });
    }
    return null;
}
