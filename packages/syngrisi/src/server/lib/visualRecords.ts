import { minimizeMetadata } from '../utils/minimizeMetadata';
import { ObjectId } from 'bson';
import { inspect } from 'node:util';

type Fields = Record<string, unknown>;
type Kind = 'String' | 'Number' | 'Boolean' | 'Date' | 'ObjectId' | 'Array' | 'Mixed';
type Field = {
    kind: Kind;
    default?: () => unknown;
    required?: string;
    enum?: string[];
};
type Contract = Record<string, Field>;

const now = () => new Date();
const snapshotRequired = (path: string) => `SnapshotSchema: The "${path}" field must be required`;
const domRequired = (path: string) => `DomSnapshotSchema: The "${path}" field is required`;
const suiteRequired = (path: string) => `SuiteSchema: The "${path}" field must be required`;

const contracts: Record<string, Contract> = {
    VRSSnapshot: {
        name: { kind: 'String', required: snapshotRequired('name') },
        path: { kind: 'String' },
        filename: { kind: 'String' },
        imghash: { kind: 'String', required: snapshotRequired('imghash') },
        createdDate: { kind: 'Date', default: now },
        vOffset: { kind: 'Number' },
        hOffset: { kind: 'Number' },
    },
    VRSDomSnapshot: {
        checkId: { kind: 'ObjectId', required: domRequired('checkId') },
        baselineId: { kind: 'ObjectId' },
        type: { kind: 'String', required: domRequired('type'), enum: ['actual', 'baseline'] },
        filename: { kind: 'String', required: domRequired('filename') },
        hash: { kind: 'String', required: domRequired('hash') },
        compressed: { kind: 'Boolean', default: () => false },
        originalSize: { kind: 'Number', required: domRequired('originalSize') },
        compressedSize: { kind: 'Number' },
        createdDate: { kind: 'Date', default: now },
    },
    VRSSuite: {
        name: { kind: 'String', default: () => 'Others', required: suiteRequired('name') },
        tags: { kind: 'Array', default: () => [] },
        app: { kind: 'ObjectId', required: suiteRequired('app') },
        description: { kind: 'String' },
        updatedDate: { kind: 'Date', default: now },
        createdDate: { kind: 'Date' },
        meta: { kind: 'Mixed' },
    },
};

export function hasVisualRecord(name: string) {
    return Object.hasOwn(contracts, name);
}

const trueValues = new Set<unknown>([true, 'true', 1, '1', 'yes']);
const falseValues = new Set<unknown>([false, 'false', 0, '0', 'no']);

function castError(kind: string, value: unknown, path: string, arrayElement = false) {
    const valueType = arrayElement ? 'string'
        : typeof value === 'object' && value !== null ? value.constructor?.name ?? 'object' : typeof value;
    const inspected = inspect(value).replace(/^'|'$/g, '"');
    const quoted = inspected.startsWith('"') ? inspected : '"' + inspected + '"';
    const reason = kind === 'Boolean' || arrayElement ? ' because of "CastError"' : '';
    const message = `Cast to ${kind} failed for value ${quoted} (type ${valueType}) at path "${path}"${reason}`;
    return Object.assign(new Error(message), { name: 'CastError', kind, path, value });
}

function cast(kind: Kind, value: unknown, path: string): unknown {
    if (value == null || kind === 'Mixed') return value;
    switch (kind) {
        case 'String': {
            const item = value as { _id?: unknown; toString?: () => string };
            if (typeof item._id === 'string') return item._id;
            if (item.toString && item.toString !== Object.prototype.toString && !Array.isArray(item)) {
                return item.toString();
            }
            break;
        }
        case 'Number': {
            if (value === '') return null;
            if (Array.isArray(value) || Number.isNaN(Number(value))) break;
            if (['string', 'boolean', 'number'].includes(typeof value)) return Number(value);
            if (typeof (value as object).valueOf === 'function') {
                return Number((value as object).valueOf());
            }
            break;
        }
        case 'Boolean':
            if (trueValues.has(value)) return true;
            if (falseValues.has(value)) return false;
            break;
        case 'Date': {
            if (value === '') return null;
            if (typeof value === 'boolean') break;
            const numeric = typeof value === 'string' ? Number(value) : NaN;
            const milliseconds = numeric >= 275761 || numeric < -271820;
            const item = value as { valueOf?: () => unknown };
            const timestamp = milliseconds ? numeric : typeof item.valueOf === 'function' ? item.valueOf() : value;
            const date = new Date(timestamp as number);
            if (!Number.isNaN(date.valueOf())) return date;
            break;
        }
        case 'ObjectId': {
            const id = (value as { _id?: unknown })._id || value;
            if ((id as { _bsontype?: string })._bsontype === 'ObjectId') return id;
            return new ObjectId(String(id));
        }
        case 'Array': {
            const values = Array.isArray(value) ? value : [value];
            return values.map((item, index) => {
                try {
                    return cast('String', item, path);
                } catch {
                    throw castError('[string]', values, `${path}.${index}`, true);
                }
            });
        }
    }
    throw castError(kind === 'Date' || kind === 'String' ? kind.toLowerCase() : kind, value, path);
}

export function visualRecord(name: string, input: Fields, stored?: Fields): Fields {
    if (!hasVisualRecord(name)) throw new Error('Missing visual record contract for ' + name);
    const contract: Contract = {
        ...contracts[name],
        _id: { kind: 'ObjectId', default: () => new ObjectId() },
        __v: { kind: 'Number', default: () => 0 },
    };
    const values: Fields = {};
    const errors: Record<string, Error> = {};
    const paths = [...new Set([...Object.keys(input), ...Object.keys(contract)])]
        .filter(path => Object.hasOwn(contract, path));
    for (const path of paths) {
        const field = contract[path];
        let value = Object.hasOwn(input, path) ? input[path] : stored?.[path];
        if (value === undefined && (!stored || !Object.hasOwn(input, path))) value = field.default?.();
        try {
            value = cast(field.kind, value, path);
            values[path] = field.kind === 'Mixed' ? minimizeMetadata(value) : value;
        } catch (error) {
            const issue = error instanceof Error && error.name === 'CastError' && 'path' in error
                ? error : castError(field.kind, value, path);
            errors[String(issue.path)] = issue;
        }
    }
    // Legacy validation joins missing required paths before value validators.
    const missing = Object.keys(contract).reverse().filter(path => values[path] === undefined);
    for (const path of [...new Set([...missing, ...paths])]) {
        if (errors[path]) continue;
        const field = contract[path];
        const value = values[path];
        let kind: string;
        let message: string;
        if (field.required && (value == null || value === '')) {
            kind = 'required';
            message = field.required;
        } else if (field.enum && value != null && !field.enum.includes(String(value))) {
            kind = 'enum';
            message = `\`${String(value)}\` is not a valid enum value for path \`${path}\`.`;
        } else continue;
        errors[path] = Object.assign(new Error(message), { name: 'ValidatorError', kind, path, value });
    }
    if (Object.keys(errors).length) {
        const message = name + ' validation failed: ' + Object.entries(errors)
            .map(([path, error]) => path + ': ' + error.message).join(', ');
        throw Object.assign(new Error(message), { name: 'ValidationError', errors });
    }
    return stored
        ? Object.fromEntries(Object.keys(input).filter(key => Object.hasOwn(contract, key)).map(key => [key, values[key]]))
        : Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined));
}
