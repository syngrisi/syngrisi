import { visual, visualWrite } from '../lib/visual';
import mongoose from 'mongoose';
import type { QueryFilter as FilterQuery } from 'mongoose';
import { removeEmptyProperties } from '@utils';
import log from '@logger';
import { ExtededModelMembers, PaginateOptions } from '@models/plugins/utils';
import { RequestUser } from '@root/src/types';

const get = async (modelName: string, filter: FilterQuery<mongoose.Document>, options: PaginateOptions) => {
    const itemModel = mongoose.model<mongoose.Document>(modelName);
    if (visual?.supports(modelName)) return visual.page(itemModel, filter, options);
    return (itemModel as unknown as ExtededModelMembers<mongoose.Document>).paginate(filter, options);
};

const put = async (modelName: string, id: string, options: { [key: string]: unknown }, user?: RequestUser) => {
    const itemModel = mongoose.model<mongoose.Document>(modelName);
    const store = visual;
    if (store?.supports(modelName)) {
        return visualWrite(async () => {
            const before = await store.one(itemModel, { _id: id });
            if (!before) throw Error('Cannot find ' + modelName);
            // The legacy endpoint returns the pre-update document.
            await store.patch(itemModel, id, options);
            return before;
        });
    }

    const logOpts = {
        scope: 'generic.service.put',
        ref: id,
        itemType: modelName,
        msgType: 'UPDATE',
        user: user?.username,
    };

    const opts = removeEmptyProperties(options);
    log.debug(`start update '${modelName}' with id: '${id}', body: '${JSON.stringify(opts)}'`, logOpts);
    const item = await itemModel.findByIdAndUpdate(id, options).exec();
    if (!item) throw new Error(`cannot find the item: ${modelName}, id: ${id}, options: ${JSON.stringify(options)}`);


    await item.save();
    log.debug(`baseline with id: '${id}' and opts: '${JSON.stringify(opts)}' was updated`, logOpts);
    return item;
};

export {
    get,
    put,
};
