import { requireVisual, visualWrite } from '../lib/visual';
import { getVisualModelDescriptor, type FilterQuery, type StoredDocument } from '@models';
import { PaginateOptions } from '@models/plugins/utils';
import log from '@logger';
import { RequestUser } from '@root/src/types';

const get = async (modelName: string, filter: FilterQuery<StoredDocument>, options: PaginateOptions) => {
    const itemModel = getVisualModelDescriptor(modelName);
    if (!itemModel) throw new Error('Unsupported visual model: ' + modelName);
    return requireVisual().page(itemModel, filter, options);
};

const put = async (modelName: string, id: string, options: { [key: string]: unknown }, user?: RequestUser) => {
    const itemModel = getVisualModelDescriptor(modelName);
    if (!itemModel) throw new Error('Unsupported visual model: ' + modelName);
    const store = requireVisual();
    log.debug(`update '${modelName}' with id: '${id}'`, {
        scope: 'generic.service.put',
        ref: id,
        itemType: modelName,
        msgType: 'UPDATE',
        user: user?.username,
    });
    return visualWrite(async () => {
        const before = await store.one(itemModel, { _id: id });
        if (!before) throw Error('Cannot find ' + modelName);
        // The legacy endpoint returns the pre-update document.
        await store.patch(itemModel, id, options);
        return before;
    });
};

export {
    get,
    put,
};
