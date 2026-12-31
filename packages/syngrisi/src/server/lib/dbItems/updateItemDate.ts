/* eslint-disable @typescript-eslint/no-explicit-any */

import { getVisualModelDescriptor } from '@models';
import { requireVisual } from '../visual';
import log from '@logger';

const logOpts = {
    scope: 'dbitems',
    msgType: 'DB',
};

export async function updateItemDate(mdClass: string, itemOrId: any, _session?: any): Promise<any> {
    const id = typeof itemOrId === 'object' && itemOrId !== null && '_id' in itemOrId ? itemOrId._id : itemOrId;
    log.debug(`update date for the item: '${mdClass}' with id: '${id}'`, logOpts);
    if (!id) return undefined;
    const descriptor = getVisualModelDescriptor(mdClass);
    if (!descriptor) {
        throw new Error(`Unsupported visual model: ${mdClass}`);
    }
    return requireVisual().patch(descriptor, id, { updatedDate: new Date(Date.now()) });
}
