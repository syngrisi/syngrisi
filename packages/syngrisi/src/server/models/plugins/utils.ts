import type { FilterQuery, StoredDocument } from '../modelDescriptor';

export type { FilterQuery };

export type PaginateOptions = {
    sortBy?: string;
    populate?: string;
    limit?: number;
    page?: number;
    field?: string;
    countStrategy?: 'exact' | 'estimated';
};

export interface PaginatedResponse<T> {
    results: T[];
    page: number;
    limit: number;
    totalPages: number;
    totalResults: number;
    timestamp: number;
}

export type QueryResult<T = StoredDocument> = PaginatedResponse<T>;
