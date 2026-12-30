import { App, AppDocument, type FilterQuery } from '@models';
import { PaginateOptions } from '@models/plugins/utils';
import { requireVisual } from '../lib/visual';

const get = async (filter: FilterQuery<AppDocument>, options: PaginateOptions) => (
    requireVisual().page(App, filter, options)
);
const getById = async (id: string) => requireVisual().one(App, { _id: id });
const getByName = async (name: string) => requireVisual().one(App, { name });
const getTriageEnabledAppIds = async () => {
    const apps = await requireVisual().many(App, { triageEnabled: true }, {}, ['_id']);
    return apps.map((app) => app._id);
};

export {
    get,
    getById,
    getByName,
    getTriageEnabledAppIds,
};
