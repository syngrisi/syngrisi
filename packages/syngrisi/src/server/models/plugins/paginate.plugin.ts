import { Schema, Document, PopulateOptions } from 'mongoose';
import type { QueryFilter as FilterQuery } from 'mongoose';
import { PaginateOptions, QueryResult } from './utils';

export function paginationOptions(filter: FilterQuery<unknown>, options: PaginateOptions) {
  let sort: string | { _id: -1 };
  if (options.sortBy) {
    const sortingCriteria: string[] = [];
    let primaryOrder = 'desc'; // Track order of the first sort criterion
    options.sortBy.split(',')
      .forEach((sortOption: string, index: number) => {
        const [key, order] = sortOption.split(':');
        if (index === 0) primaryOrder = order || 'asc';
        sortingCriteria.push((order === 'desc' ? '-' : '') + key);
      });
    // Add _id as secondary sort to ensure stable ordering when primary field values are equal
    // Use same direction as the primary sort
    if (!sortingCriteria.some(s => s === '_id' || s === '-_id')) {
      sortingCriteria.push((primaryOrder === 'desc' ? '-' : '') + '_id');
    }
    sort = sortingCriteria.join(' ');
  } else {
    sort = { _id: -1 };
  }

  const limit = options.limit && parseInt(options.limit.toString(), 10) >= 0 ? parseInt(options.limit.toString(), 10) : 10;
  const page = options.page && parseInt(options.page.toString(), 10) > 0 ? parseInt(options.page.toString(), 10) : 1;
  const skip = (page - 1) * limit;

  // Prefer fast estimation for unfiltered queries on large collections; fall back to exact counts when filters are used.
  const countStrategy = options.countStrategy
    ?? (filter && Object.keys(filter).length === 0 ? 'estimated' : 'exact');
  return { sort, limit, page, skip, countStrategy };
}

const paginate = (schema: Schema) => {
  /**
   * Query for documents with pagination
   * @param {Object} [filter] - Mongo filter
   * @param {Object} [options] - Query options
   * @param {string} [options.sortBy] - Sorting criteria using the format: sortField:(desc|asc).
   * Multiple sorting criteria should be separated by commas (,)
   * @param {string} [options.populate] - Populate data fields. Hierarchy of fields should be separated by (.).
   * Multiple populating criteria should be separated by commas (,)
   * @param {number} [options.limit] - Maximum number of results per page (default = 10)
   * @param {number} [options.page] - Current page (default = 1)
   * @returns {Promise<QueryResult>}
   */
  schema.statics.paginate = async function (filter: FilterQuery<unknown>, options: PaginateOptions): Promise<QueryResult> {
    const { sort, limit, page, skip, countStrategy } = paginationOptions(filter, options);
    const countPromise = countStrategy === 'estimated'
      ? this.estimatedDocumentCount().exec()
      : this.countDocuments(filter).exec();
    let docsPromise = this.find(filter)
      .sort(sort)
      .skip(skip)
      .limit(limit);

    if (options.populate) {
      options.populate.split(',')
        .forEach((populateOption: string) => {
          // Build a (possibly nested) populate spec and tolerate populate paths
          // that are not in this model's schema — skip them instead of throwing
          // Mongoose's StrictPopulateError, which surfaced as a 500 when a client
          // sent a populate meant for another resource (e.g. `test` on /v1/tests).
          const populateSpec = populateOption
            .split('.')
            .reverse()
            .reduce<PopulateOptions>(
              (nested, path) => (nested.path
                ? { path, strictPopulate: false, populate: nested }
                : { path, strictPopulate: false }),
              {} as PopulateOptions
            );
          docsPromise = docsPromise.populate(populateSpec);
        });
    }

    docsPromise = docsPromise.exec();

    return Promise.all([countPromise, docsPromise])
      .then((values: [number, Document[]]) => {
        const [totalResults, results] = values;
        const totalPages = Math.ceil(totalResults / limit);
        const result: QueryResult = {
          results,
          page,
          limit,
          totalPages,
          totalResults,
          timestamp: Number(Date.now() + String(process.hrtime()[1]).slice(3, 6)),
        };
        return Promise.resolve(result);
      });
  };
};

export default paginate;
