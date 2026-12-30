/* eslint-disable @typescript-eslint/no-explicit-any */

import mongoose from 'mongoose';
import log from "@logger";


const logOpts = {
    scope: 'dbitems',
    msgType: 'DB',
};

export async function updateItemDate(mdClass: string, id: any, session?: any): Promise<any> {
    log.debug(`update date for the item: '${mdClass}' with id: '${id}'`, logOpts);
    if (id == null) return undefined;
    return mongoose.model(mdClass).updateOne(
        { _id: id._id ?? id },
        { $set: { updatedDate: Date.now() } },
        { session },
    ).exec();
}
