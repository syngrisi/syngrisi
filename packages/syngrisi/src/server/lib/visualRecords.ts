import { minimizeMetadata } from '../utils/minimizeMetadata';
import { ObjectId } from 'bson';
import { inspect } from 'node:util';

type Fields = Record<string, unknown>;
type ScalarKind = 'String' | 'Number' | 'Boolean' | 'Date' | 'ObjectId' | 'Mixed';
type Field = {
    default?: () => unknown;
    required?: string;
    enum?: string[];
    enumMessage?: string;
    min?: number;
    max?: number;
} & ({ kind: ScalarKind } | { kind: 'Array'; element: Field } | { kind: 'Embedded'; fields: Contract });
type Contract = Record<string, Field>;

const now = () => new Date();
const string: Field = { kind: 'String' };
const number: Field = { kind: 'Number' };
const boolean: Field = { kind: 'Boolean' };
const date: Field = { kind: 'Date' };
const objectId: Field = { kind: 'ObjectId' };
const mixed: Field = { kind: 'Mixed' };
const strings: Field = { kind: 'Array', element: string, default: () => [] };
const markedAs: Field = { ...string, enum: ['bug', 'accepted'] };
const confidence: Field = { ...number, min: 0, max: 10 };
const tolerance: Field = { ...number, min: 0, max: 100 };
const required = (model: string, path: string) => `${model}Schema: The "${path}" field must be required`;
const snapshotRequired = (path: string) => `SnapshotSchema: The "${path}" field must be required`;
const domRequired = (path: string) => `DomSnapshotSchema: The "${path}" field is required`;
const suiteRequired = (path: string) => `SuiteSchema: The "${path}" field must be required`;

export const contracts: Record<string, Contract> = {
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
        tags: strings,
        app: { kind: 'ObjectId', required: suiteRequired('app') },
        description: { kind: 'String' },
        updatedDate: { kind: 'Date', default: now },
        createdDate: { kind: 'Date' },
        meta: { kind: 'Mixed' },
    },
    VRSApp: {
        name: { ...string, default: () => 'Others', required: required('App', 'name') },
        description: string,
        version: string,
        updatedDate: date,
        createdDate: date,
        meta: mixed,
        triageEnabled: { ...boolean, default: () => false },
        triagePolicy: {
            kind: 'Embedded',
            fields: {
                policy: { ...string, enum: ['suggest', 'auto'], default: () => 'suggest' },
                autoAcceptThreshold: { ...confidence, default: () => 9 },
                autoAcceptVerdicts: { ...strings, default: () => ['intended_change', 'noise'] },
            },
        },
        triageVerdicts: {
            kind: 'Array',
            element: {
                kind: 'Embedded',
                fields: {
                    key: string, label: string, color: string, icon: string, severity: number,
                    autoAcceptable: boolean, neverAutoAccept: boolean, isFallback: boolean, description: string,
                },
            },
        },
        triagePrompt: string,
        triageExamples: {
            kind: 'Array',
            element: { kind: 'Embedded', fields: { verdict: string, image: string, note: string } },
        },
        changeSimGate: number,
        mainBranch: string,
        branchFallbackEnabled: { ...boolean, default: () => false },
        retentionDays: number,
        retentionEnabled: { ...boolean, default: () => false },
    },
    VRSRun: {
        name: { ...string, required: required('Run', 'name') },
        app: { ...objectId, required: required('Run', 'app') },
        ident: { ...string, required: required('Run', 'ident') },
        description: string,
        updatedDate: { ...date, default: now },
        createdDate: date,
        parameters: strings,
        meta: mixed,
        commit: string,
    },
    VRSTest: {
        name: { ...string, required: 'TestSchema: the test name is empty' },
        description: string,
        status: string,
        browserName: string,
        browserVersion: string,
        branch: string,
        tags: strings,
        viewport: string,
        calculatedViewport: string,
        os: string,
        app: { ...objectId, required: required('Test', 'app') },
        blinking: { ...number, default: () => 0 },
        updatedDate: date,
        startDate: date,
        checks: { kind: 'Array', element: objectId, default: () => [] },
        suite: objectId,
        run: objectId,
        markedAs: { ...string, enum: ['Bug', 'Accepted', 'Unaccepted', 'Partially'] },
        creatorId: objectId,
        creatorUsername: string,
        meta: mixed,
        worstTriageVerdict: string,
    },
    VRSCheck: {
        name: { ...string, required: required('Check', 'name') },
        test: { ...objectId, required: required('Check', 'test') },
        suite: { ...objectId, required: required('Check', 'suite') },
        app: { ...objectId, required: required('Check', 'app') },
        branch: string,
        realBaselineId: objectId,
        baselineId: objectId,
        actualSnapshotId: objectId,
        diffId: objectId,
        createdDate: { ...date, required: 'Path `createdDate` is required.', default: now },
        updatedDate: date,
        status: {
            kind: 'Array',
            element: {
                ...string,
                enum: ['new', 'pending', 'approved', 'running', 'passed', 'failed', 'aborted'],
                enumMessage: 'status is required',
            },
            default: () => ['new'],
        },
        browserName: string,
        browserVersion: string,
        browserFullVersion: string,
        viewport: string,
        os: string,
        domDump: string,
        result: { ...string, default: () => '{}' },
        run: objectId,
        markedAs,
        markedDate: date,
        markedById: objectId,
        markedByUsername: string,
        markedBugComment: string,
        creatorId: objectId,
        creatorUsername: string,
        failReasons: strings,
        vOffset: string,
        topStablePixels: string,
        toleranceThreshold: tolerance,
        meta: mixed,
        triage: {
            kind: 'Embedded',
            fields: {
                verdict: string, rawVerdict: string, pending: boolean, confidence, reason: string,
                model: string, at: date, label: string, color: string, icon: string,
                autoAccepted: boolean, failed: boolean, attempts: number, claimedAt: date,
            },
        },
        changeSig: {
            kind: 'Embedded',
            fields: {
                vector: { kind: 'Array', element: number, default: () => [] },
                version: string,
                at: date,
                failed: boolean,
                claimedAt: date,
            },
        },
    },
    VRSBaseline: {
        snapshootId: objectId,
        name: { ...string, required: required('VRSBaseline', 'name') },
        app: { ...objectId, required: required('VRSBaseline', 'app') },
        branch: string,
        browserName: string,
        browserVersion: string,
        browserFullVersion: string,
        viewport: string,
        os: string,
        markedAs,
        lastMarkedDate: date,
        createdDate: date,
        updatedDate: date,
        markedById: objectId,
        markedByUsername: string,
        ignoreRegions: string,
        boundRegions: string,
        matchType: { ...string, enum: ['antialiasing', 'nothing', 'colors', 'tolerant'] },
        toleranceThreshold: { ...tolerance, default: () => 0 },
        meta: mixed,
        historySummary: mixed,
    },
};

export function hasVisualRecord(name: string) {
    return Object.hasOwn(contracts, name);
}

const trueValues = new Set<unknown>([true, 'true', 1, '1', 'yes']);
const falseValues = new Set<unknown>([false, 'false', 0, '0', 'no']);

function castError(kind: string, value: unknown, path: string, reason?: string) {
    const valueType = typeof value === 'object' && value !== null ? value.constructor?.name ?? 'object' : typeof value;
    const inspected = inspect(value).replace(/^'|'$/g, '"');
    const quoted = inspected.startsWith('"') ? inspected : '"' + inspected + '"';
    const suffix = reason ? ` because of "${reason}"` : '';
    const message = `Cast to ${kind} failed for value ${quoted} (type ${valueType}) at path "${path}"${suffix}`;
    return Object.assign(new Error(message), { name: 'CastError', kind, path, value });
}

function castScalar(kind: ScalarKind, value: unknown, path: string): unknown {
    if (value == null) return value;
    switch (kind) {
        case 'Mixed':
            return minimizeMetadata(value);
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
    }
    const name = kind === 'Date' || kind === 'String' ? kind.toLowerCase() : kind;
    throw castError(name, value, path, kind === 'Boolean' ? 'CastError' : undefined);
}

type Issues = Record<string, Error>;

function castField(field: Field, value: unknown, path: string, prefix: string, casts: Issues, validations: Issues): unknown {
    if (value == null) return value;
    if (field.kind === 'Embedded') {
        if (typeof value !== 'object' || Array.isArray(value)) {
            throw castError('Embedded', value, path, 'ObjectExpectedError');
        }
        const result = readFields(field.fields, value as Fields, prefix + path + '.', casts, validations);
        return minimizeMetadata(result);
    }
    if (field.kind !== 'Array') return castScalar(field.kind, value, path);

    const items = Array.isArray(value) ? [...value] : [value];
    const element = field.element;
    for (let index = 0; index < items.length; index++) {
        const item = items[index];
        if (element.kind === 'Embedded') {
            if (item == null) continue;
            if (typeof item !== 'object') {
                throw castError('embedded', item, path, 'ObjectParameterError');
            }
            const result = readFields(element.fields, item as Fields, `${prefix}${path}.${index}.`, casts, validations);
            items[index] = minimizeMetadata(result);
        } else if (element.kind !== 'Array') {
            try {
                items[index] = castScalar(element.kind, item, path);
            } catch {
                const kind = element.kind === 'String' ? 'string' : element.kind;
                throw castError(`[${kind}]`, inspect(items), `${path}.${index}`, 'CastError');
            }
        }
    }
    return items;
}

function readFields(
    contract: Contract, input: Fields, prefix: string, casts: Issues, validations: Issues, stored?: Fields
): Fields {
    const values: Fields = {};
    const paths = [...new Set([...Object.keys(input), ...Object.keys(contract)])]
        .filter(path => Object.hasOwn(contract, path));
    for (const path of paths) {
        const field = contract[path];
        let value = Object.hasOwn(input, path) ? input[path] : stored?.[path];
        if (value === undefined && (!stored || !Object.hasOwn(input, path))) value = field.default?.();
        try {
            values[path] = castField(field, value, path, prefix, casts, validations);
        } catch (error) {
            const issue = error instanceof Error && error.name === 'CastError' && 'path' in error
                ? error : castError(field.kind, value, path);
            casts[prefix + String(issue.path)] = issue;
        }
    }
    // Missing required fields precede scalar validators, then array element validators.
    const missing = Object.keys(contract).reverse().filter(path => values[path] === undefined);
    for (const path of [...new Set([...missing, ...paths])]) {
        if (!casts[prefix + path]) validateField(contract[path], values[path], path, prefix, validations);
    }
    for (const path of paths) {
        const field = contract[path];
        const value = values[path];
        if (field.kind === 'Array' && Array.isArray(value)) {
            value.forEach((item, index) => validateField(field.element, item, `${path}.${index}`, prefix, validations));
        }
    }
    return values;
}

function validateField(field: Field, value: unknown, path: string, prefix: string, issues: Issues) {
    let kind: string;
    let message: string;
    if (field.required && (value == null || value === '')) {
        kind = 'required';
        message = field.required;
    } else if (field.enum && value != null && !field.enum.includes(String(value))) {
        kind = 'enum';
        message = field.enumMessage ?? `\`${String(value)}\` is not a valid enum value for path \`${path}\`.`;
    } else if (field.min !== undefined && typeof value === 'number' && value < field.min) {
        kind = 'min';
        message = `Path \`${path}\` (${value}) is less than minimum allowed value (${field.min}).`;
    } else if (field.max !== undefined && typeof value === 'number' && value > field.max) {
        kind = 'max';
        message = `Path \`${path}\` (${value}) is more than maximum allowed value (${field.max}).`;
    } else return;
    issues[prefix + path] = Object.assign(new Error(message), { name: 'ValidatorError', kind, path, value });
}

export function visualRecord(name: string, input: Fields, stored?: Fields): Fields {
    if (!hasVisualRecord(name)) throw new Error('Missing visual record contract for ' + name);
    const contract: Contract = {
        ...contracts[name],
        _id: { ...objectId, default: () => new ObjectId() },
        __v: { ...number, default: () => 0 },
    };
    const casts: Issues = {};
    const validations: Issues = {};
    const values = readFields(contract, input, '', casts, validations, stored);
    const errors = { ...casts, ...validations };
    if (Object.keys(errors).length) {
        const message = name + ' validation failed: ' + Object.entries(errors)
            .map(([path, error]) => path + ': ' + error.message).join(', ');
        throw Object.assign(new Error(message), { name: 'ValidationError', errors });
    }
    return stored
        ? Object.fromEntries(Object.keys(input).filter(key => Object.hasOwn(contract, key)).map(key => [key, values[key]]))
        : Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined));
}
