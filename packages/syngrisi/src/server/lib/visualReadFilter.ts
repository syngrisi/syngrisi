import { ObjectId } from 'bson';
import { inspect } from 'node:util';
import { visualField } from './visualReadSchema';

type Fields = Record<string, unknown>;
type Field = NonNullable<ReturnType<typeof visualField>>;

function plain(value: unknown): value is Fields {
    return value != null && typeof value === 'object' &&
        [Object.prototype, null].includes(Object.getPrototypeOf(value));
}

function regularExpression(value: unknown) {
    if (value instanceof RegExp) return { $regex: value.source, $options: value.flags };
    if (value && typeof value === 'object' && '_bsontype' in value && value._bsontype === 'BSONRegExp' &&
        'pattern' in value && 'options' in value) return { $regex: value.pattern, $options: value.options };
    return null;
}

const trueValues = new Set<unknown>([true, 'true', 1, '1', 'yes']);
const falseValues = new Set<unknown>([false, 'false', 0, '0', 'no']);

function castValue(field: Field, path: string, value: unknown): unknown {
    const kind = field.kind;
    if (value == null || kind === 'Mixed' || kind === 'Embedded' || regularExpression(value)) return value;
    if (kind === 'Array') {
        const castItem = (item: unknown) => castValue(field.element, path, item);
        return Array.isArray(value) ? value.map(castItem) : castItem(value);
    }
    const item = value as { _id?: unknown; toString?: () => string; valueOf?: () => unknown };
    switch (kind) {
        case 'ObjectId': {
            const id = item._id ?? value;
            if (ObjectId.isValid(String(id))) return new ObjectId(String(id));
            break;
        }
        case 'String':
            if (typeof item._id === 'string') return item._id;
            if (!Array.isArray(value) && item.toString && item.toString !== Object.prototype.toString) return item.toString();
            break;
        case 'Number': {
            if (value === '') return null;
            const number = item.valueOf?.();
            if (['string', 'number', 'boolean'].includes(typeof number) && !Number.isNaN(Number(number))) return Number(number);
            break;
        }
        case 'Boolean':
            if (trueValues.has(value)) return true;
            if (falseValues.has(value)) return false;
            break;
        case 'Date': {
            if (value === '') return null;
            if (typeof value === 'boolean') break;
            const timestamp = typeof value === 'string' ? Number(value) : NaN;
            const date = new Date(timestamp >= 275761 || timestamp < -271820 ? timestamp : item.valueOf?.() as number);
            if (!Number.isNaN(date.valueOf())) return date;
            break;
        }
    }
    const type = kind === 'String' || kind === 'Date' ? kind.toLowerCase() : kind;
    const text = inspect(value).replace(/^'|'$/g, '"');
    const quoted = text.startsWith('"') ? text : '"' + text + '"';
    throw Object.assign(new Error(`Cast to ${type} failed for value ${quoted} (type ${typeof value}) at path "${path}"`),
        { name: 'CastError', kind: type, path, value });
}

function condition(field: Field, path: string, value: unknown): unknown {
    if (Array.isArray(value) && field.kind !== 'Array' && field.kind !== 'Mixed') {
        return { $in: value.map(item => castValue(field, path, item)) };
    }
    if (field.kind === 'Mixed' || !plain(value) || !Object.keys(value).some(key => key.startsWith('$'))) return castValue(field, path, value);
    return Object.fromEntries(Object.entries(value).map(([op, operand]) => {
        if (op === '$not') return [op, condition(field, path, operand)];
        if (['$eq', '$ne', '$gt', '$gte', '$lt', '$lte'].includes(op)) return [op, castValue(field, path, operand)];
        if (['$in', '$nin', '$all'].includes(op)) {
            const operands = Array.isArray(operand) ? operand : [operand];
            return [op, operands.map(item => castValue(field, path, item))];
        }
        return [op, operand];
    }));
}

export function visualReadFilter(modelName: string, input: Fields): Fields {
    const entries: [string, unknown][] = [];
    for (const [key, value] of Object.entries(input)) {
        if (['$and', '$or', '$nor'].includes(key)) {
            if (!Array.isArray(value) || !value.every(plain)) throw Error(`Invalid ${key} clauses`);
            const clauses = value.flatMap(clause => {
                const cast = visualReadFilter(modelName, clause);
                return Object.keys(cast).length || !Object.keys(clause).length ? [cast] : [];
            });
            if (clauses.length) entries.push([key, clauses]);
            continue;
        }
        const kind = visualField(modelName, key);
        if (kind) entries.push([key, condition(kind, key, value)]);
        else if (modelName !== 'VRSTest' || key.startsWith('$')) entries.push([key, value]);
    }
    return Object.fromEntries(entries);
}

// Mongo scalar matches an array element and negative selectors include absent fields.
export async function sqliteReadFilter(modelName: string, where: Fields) {
    const { raw } = await import('@mikro-orm/sql');
    const convert = (filter: Fields): Fields => {
        const result: [string, unknown][] = [];
        const extra: Fields[] = [];
        for (const [key, value] of Object.entries(filter)) {
            if (['$or', '$and'].includes(key) && Array.isArray(value)) {
                result.push([key, value.map(convert)]);
                continue;
            }
            const op = plain(value) ? value : {};
            if (typeof op.$regex === 'string') {
                // Decode the literal forms emitted by generateItemFilter and escapeRegExp.
                const pattern = op.$regex;
                const negative = pattern.startsWith('^((?!') && pattern.endsWith(').)*$');
                const start = !negative && pattern.startsWith('^');
                const end = !negative && pattern.endsWith('$') && !pattern.endsWith('\\$');
                const body = negative ? pattern.slice(5, -5) : pattern.slice(start ? 1 : 0, end ? -1 : undefined);
                const literal = /\\([-[\]{}()*+?.,\\^$|#\s])/g;
                if (visualField(modelName, key)?.kind !== 'String' || !/^\w+$/.test(key) ||
                    /[.*+?(){}[\]\\|^$]/.test(body.replace(literal, '')) ||
                    (op.$options && !['i', 'im', 'mi', 'm'].includes(String(op.$options)))) {
                    throw Error('Unsupported local search pattern');
                }
                const text = body.replace(literal, '$1');
                const insensitive = String(op.$options).includes('i');
                const column = insensitive ? 'lower("' + key + '")' : '"' + key + '"';
                const needle = insensitive ? text.toLowerCase() : text;
                const expression = start && end ? column + ' = ?'
                    : end ? 'substr(' + column + ', -length(?)) = ?'
                        : 'instr(' + column + ', ?) ' + (negative ? '= 0' : start ? '= 1' : '> 0');
                extra.push({ [raw('(' + expression + ')', end && !start ? [needle, needle] : [needle])]: 1 });
            } else if (key === 'status' && modelName === 'VRSCheck') {
                const candidate = op.$ne ?? op.$eq ?? value;
                const exactArray = !('$in' in op || '$nin' in op || '$ne' in op) && Array.isArray(candidate);
                const values = op.$in ?? op.$nin ?? (Array.isArray(candidate) ? candidate : [candidate]);
                if (!Array.isArray(values) || !values.every(v => typeof v === 'string')) {
                    throw Error('Unsupported check status filter');
                }
                if (exactArray) {
                    const exact = raw(
                        'status is not null and (select json_group_array(value) from json_each(status)) = json(?)',
                        [JSON.stringify(values)],
                    );
                    extra.push({ [exact]: 1 });
                } else if (!values.length) {
                    extra.push({ [raw(('$ne' in op || '$nin' in op) ? '1' : '0')]: 1 });
                } else {
                    const exists = raw('exists (select 1 from json_each(status) where value in (' +
                        values.map(() => '?').join(',') + '))', values);
                    extra.push({ [exists]: ('$ne' in op || '$nin' in op) ? 0 : 1 });
                }
            } else if (('$ne' in op && op.$ne !== null) || ('$nin' in op && Array.isArray(op.$nin) && !op.$nin.includes(null))) {
                extra.push({ $or: [{ [key]: value }, { [key]: null }] });
            } else {
                result.push([key, value]);
            }
        }
        const fields = Object.fromEntries(result);
        return extra.length ? { $and: [...(result.length ? [fields] : []), ...extra] } : fields;
    };
    // EJSON can materialize a BSON regex alongside an ObjectId project selector.
    return convert(JSON.parse(JSON.stringify(where, (_, value) => regularExpression(value) ?? value)));
}
