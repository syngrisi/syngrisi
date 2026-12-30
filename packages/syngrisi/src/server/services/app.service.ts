import { App, AppDocument } from '@models';
import type { QueryFilter as FilterQuery } from 'mongoose';
import { PaginateOptions } from '@models/plugins/utils';
import { visual } from '../lib/visual';

const get = async (filter: FilterQuery<AppDocument>, options: PaginateOptions) => (
    visual ? visual.page(App, filter, options) : App.paginate(filter, options)
);
const getById = async (id: string) => visual ? visual.one(App, { _id: id }) : App.findById(id).exec();
const getByName = async (name: string) => visual ? visual.one(App, { name }) : App.findOne({ name }).exec();
const getTriageEnabledAppIds = async () => App.find({ triageEnabled: true }).distinct('_id');

export {
    get,
    getById,
    getByName,
    getTriageEnabledAppIds,
};
