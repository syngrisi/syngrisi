import { contracts } from './visualRecords';

type Field = typeof contracts[string][string];

const internalFields: Record<string, Field> = { _id: { kind: 'ObjectId' }, __v: { kind: 'Number' } };

export function visualField(modelName: string, path: string): Field | undefined {
    const [root, ...parts] = path.split('.');
    const schema = contracts[modelName];
    let field = Object.hasOwn(internalFields, root) ? internalFields[root] :
        Object.hasOwn(schema, root) ? schema[root] : undefined;
    for (const part of parts) {
        if (field?.kind === 'Array') {
            field = field.element;
            if (/^\d+$/.test(part)) continue;
        }
        if (field?.kind === 'Mixed') return field;
        field = field?.kind === 'Embedded' && Object.hasOwn(field.fields, part) ? field.fields[part] : undefined;
    }
    return field;
}

const references: Record<string, Record<string, string>> = {
    VRSSuite: { app: 'VRSApp' },
    VRSRun: { app: 'VRSApp' },
    VRSTest: { app: 'VRSApp', checks: 'VRSCheck', suite: 'VRSSuite', run: 'VRSRun' },
    VRSCheck: {
        test: 'VRSTest', suite: 'VRSSuite', app: 'VRSApp', run: 'VRSRun', realBaselineId: 'VRSBaseline',
        baselineId: 'VRSSnapshot', actualSnapshotId: 'VRSSnapshot', diffId: 'VRSSnapshot',
    },
    VRSBaseline: { app: 'VRSApp', snapshootId: 'VRSSnapshot' },
    VRSDomSnapshot: { checkId: 'VRSCheck', baselineId: 'VRSBaseline' },
};

export function visualReference(modelName: string, path: string): string | undefined {
    const refs = references[modelName];
    return refs && Object.hasOwn(refs, path) ? refs[path] : undefined;
}
