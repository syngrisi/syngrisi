import { ObjectId } from 'bson';
import { contracts } from './visualRecords';

type Fields = Record<string, unknown>;

type Field = typeof contracts[string][string];

type ObjectOptions = { depopulate?: boolean; minimize?: boolean; transform?: boolean; virtuals?: boolean };

function plain(value: unknown): value is Fields {
    if (!value || typeof value !== 'object') return false;
    const proto = Object.getPrototypeOf(value);
    return proto === Object.prototype || proto === null;
}

function fieldsForOutput(record: Fields, json: boolean, options: ObjectOptions): Fields {
    const copy = (value: unknown): unknown => {
        if (Array.isArray(value)) return value.map(copy);
        if (value instanceof Date) return new Date(value);
        if (!plain(value)) return value;
        if (Object.hasOwn(value, 'toObject') && typeof value.toObject === 'function') {
            if (options.depopulate) return value._id;
            if (json && typeof value.toJSON === 'function') return value.toJSON(options);
            return value.toObject(options);
        }
        return fieldsForOutput(value, json, options);
    };
    return Object.fromEntries(Object.entries(record).flatMap(([key, value]) => {
        const cloned = copy(value);
        if (cloned === undefined || (options.minimize !== false && plain(cloned) && !Object.keys(cloned).length)) return [];
        return [[key, cloned]];
    }));
}

function readValue(field: Field, value: unknown): unknown {
    if (value === undefined) return field.default?.();
    if (value == null) return value;
    if (field.kind === 'ObjectId' && typeof value === 'string') {
        return ObjectId.isValid(value) ? new ObjectId(value) : undefined;
    }
    if (field.kind === 'Date' && !(value instanceof Date)) {
        const date = new Date(value as string);
        return Number.isNaN(date.valueOf()) ? undefined : date;
    }
    if (field.kind === 'Array' && Array.isArray(value)) return value.map(item => readValue(field.element, item));
    if (field.kind === 'Embedded' && plain(value)) return recordFields(field.fields, value);
    return value;
}

function recordFields(fields: Record<string, Field>, row: Fields) {
    return {
        ...row,
        ...Object.fromEntries(Object.entries(fields)
            .map(([path, field]) => [path, readValue(field, row[path])])
            .filter(([, value]) => value !== undefined)),
    };
}

// Use the same record surface for callers from both drivers. These compatibility
// methods serialize records and track top-level snapshot edits for comparison plugins.
export function visualReadDocument<T>(modelName: string, row: Fields): T {
    const values = recordFields({ ...contracts[modelName], _id: { kind: 'ObjectId' } }, row);
    const original = modelName === 'VRSSnapshot' ? { ...values } : undefined;
    Object.defineProperties(values, {
        id: { get: () => values._id == null ? null : String(values._id) },
        get: { value: (path: string) => path.split('.').reduce<unknown>((item, key) => (item as Fields | null)?.[key], values) },
        directModifiedPaths: { value: () => original ? [...new Set([...Object.keys(values), ...Object.keys(original)])]
            .filter(key => !Object.is(values[key], original[key])) : [] },
        toObject: { value: (options: ObjectOptions = {}) => {
            const result = fieldsForOutput(values, false, options);
            if (options.virtuals && values._id != null) result.id = String(values._id);
            return result;
        } },
        toJSON: { value: (options?: ObjectOptions | string) => {
            const settings = typeof options === 'object' && options ? options : {};
            const result = fieldsForOutput(values, true, settings);
            if (settings.transform !== false) {
                if (values._id != null) result.id = String(values._id);
                delete result.__v;
                delete result.createdAt;
                delete result.updatedAt;
                delete result.salt;
            }
            return result;
        } },
    });
    return values as T;
}
