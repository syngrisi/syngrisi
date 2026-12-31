import { ObjectId } from '@mikro-orm/mongodb';

export { ObjectId };

export type FilterQuery<T = unknown> = Record<string, unknown> & Partial<Record<keyof T & string, unknown>>;

export interface DocumentObjectOptions {
    depopulate?: boolean;
    minimize?: boolean;
    transform?: boolean;
    virtuals?: boolean;
}

export interface StoredDocument {
    _id: ObjectId;
    readonly id: string;
    __v?: number;
    get(path: string): unknown;
    directModifiedPaths(): string[];
    toObject(options?: DocumentObjectOptions): Record<string, unknown>;
    toJSON(options?: DocumentObjectOptions | string): Record<string, unknown>;
}

export interface ModelDescriptor<T extends StoredDocument = StoredDocument> {
    readonly modelName: string;
    readonly collection: {
        readonly name: string;
    };
    readonly __docType?: T;
}

export function defineModelDescriptor<T extends StoredDocument>(
    modelName: string,
    collectionName: string,
): ModelDescriptor<T> {
    return Object.freeze({
        modelName,
        collection: Object.freeze({ name: collectionName }),
    });
}
