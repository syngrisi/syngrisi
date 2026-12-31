/* eslint-disable @typescript-eslint/no-explicit-any */
import { getVisualModelDescriptor } from '@models';
import { requireVisual } from '../visual';
import log from '@logger';

export async function updateItem(itemType: string, filter: any, params: any): Promise<any> {
    const logOpts = {
        scope: 'updateItem',
        msgType: 'UPDATE',
        itemType,
    };
    const itemModel = getVisualModelDescriptor(itemType);
    if (!itemModel) {
        throw new Error(`Unsupported visual model: ${itemType}`);
    }
    const store = requireVisual();
    log.debug(`update item type: '${itemType}', filter: '${JSON.stringify(filter)}', params: '${JSON.stringify(params)}'`, logOpts);
    const existing = await store.one(itemModel, filter);
    const updatedItem = existing ? await store.patch(itemModel, existing._id, params) : undefined;
    log.debug(`'${itemType}' was updated: '${JSON.stringify(updatedItem)}'`, { ...logOpts, ...{ ref: String(existing?._id) } });
    return updatedItem;
}
