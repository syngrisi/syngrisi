import type { FilterQuery } from '../modelDescriptor';
import type { PaginateOptions } from './utils';

export function paginationOptions(filter: FilterQuery<unknown>, options: PaginateOptions) {
    let sort: string | { _id: -1 };
    if (options.sortBy) {
        const sortingCriteria: string[] = [];
        let primaryOrder = 'desc';
        options.sortBy.split(',')
            .forEach((sortOption: string, index: number) => {
                const [key, order] = sortOption.split(':');
                if (index === 0) primaryOrder = order || 'asc';
                sortingCriteria.push((order === 'desc' ? '-' : '') + key);
            });
        if (!sortingCriteria.some(s => s === '_id' || s === '-_id')) {
            sortingCriteria.push((primaryOrder === 'desc' ? '-' : '') + '_id');
        }
        sort = sortingCriteria.join(' ');
    } else {
        sort = { _id: -1 };
    }

    const limit = options.limit && parseInt(options.limit.toString(), 10) >= 0
        ? parseInt(options.limit.toString(), 10)
        : 10;
    const page = options.page && parseInt(options.page.toString(), 10) > 0
        ? parseInt(options.page.toString(), 10)
        : 1;
    const skip = (page - 1) * limit;

    const countStrategy = options.countStrategy
        ?? (filter && Object.keys(filter).length === 0 ? 'estimated' : 'exact');
    return { sort, limit, page, skip, countStrategy };
}

export function toMongoSort(sort: string | { _id: -1 }): Record<string, 1 | -1> {
    if (typeof sort !== 'string') return sort;
    const entries = sort
        .split(/\s+/)
        .filter(Boolean)
        .map((part): [string, 1 | -1] => (
            part.startsWith('-') ? [part.slice(1), -1] : [part, 1]
        ));
    return Object.fromEntries(entries);
}
