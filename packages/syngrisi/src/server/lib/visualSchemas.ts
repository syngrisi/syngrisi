import type { MongoIndexSpec } from './mongoStorage';

// These are the persisted field names, including legacy spellings and version keys.
// Object IDs stay BSON in MongoDB and use their hex representation in SQLite.
type FieldType = 'ObjectId' | 'string' | 'double' | 'Date' | 'boolean' | 'json';
type VisualSchema = {
    name: string;
    collection: string;
    fields: Partial<Record<FieldType, string[]>>;
    indexes: MongoIndexSpec[];
    mongoIndexes?: MongoIndexSpec[];
};

export const visualSchemas: VisualSchema[] = [
    {
        name: 'VRSApp', collection: 'vrsapps',
        fields: {
            string: ['name', 'description', 'version', 'triagePrompt', 'mainBranch'],
            Date: ['updatedDate', 'createdDate'],
            json: ['meta', 'triagePolicy', 'triageVerdicts', 'triageExamples'],
            boolean: ['triageEnabled', 'branchFallbackEnabled', 'retentionEnabled'],
            double: ['changeSimGate', 'retentionDays'],
        },
        indexes: [
            { properties: ['name'], unique: true },
        ],
    },
    {
        name: 'VRSSuite', collection: 'vrssuites',
        fields: {
            string: ['name', 'description'],
            json: ['tags', 'meta'],
            ObjectId: ['app'],
            Date: ['updatedDate', 'createdDate'],
        },
        indexes: [
            { properties: ['name'], unique: true },
        ],
    },
    {
        name: 'VRSRun', collection: 'vrsruns',
        fields: {
            string: ['name', 'ident', 'description', 'commit'],
            ObjectId: ['app'],
            Date: ['updatedDate', 'createdDate'],
            json: ['parameters', 'meta'],
        },
        indexes: [
            { properties: ['ident'], unique: true },
        ],
    },
    {
        name: 'VRSTest', collection: 'vrstests',
        fields: {
            string: [
                'name', 'description', 'status', 'browserName', 'browserVersion',
                'branch', 'viewport', 'calculatedViewport', 'os', 'markedAs',
                'creatorUsername', 'worstTriageVerdict',
            ],
            json: ['tags', 'checks', 'meta'],
            ObjectId: ['app', 'suite', 'run', 'creatorId'],
            double: ['blinking'],
            Date: ['updatedDate', 'startDate'],
        },
        indexes: [],
    },
    {
        name: 'VRSSnapshot', collection: 'vrssnapshots',
        fields: {
            string: ['name', 'path', 'filename', 'imghash'],
            Date: ['createdDate'],
            double: ['vOffset', 'hOffset'],
        },
        indexes: [
            { properties: ['filename'], name: 'snapshot_filename_idx' },
            { properties: ['imghash'], name: 'snapshot_imghash_idx' },
        ],
    },
    {
        name: 'VRSCheck', collection: 'vrschecks',
        fields: {
            string: [
                'name', 'branch', 'browserName', 'browserVersion', 'browserFullVersion',
                'viewport', 'os', 'domDump', 'result', 'markedAs',
                'markedByUsername', 'markedBugComment', 'creatorUsername', 'vOffset', 'topStablePixels',
            ],
            ObjectId: [
                'test', 'suite', 'app', 'realBaselineId', 'baselineId',
                'actualSnapshotId', 'diffId', 'run', 'markedById', 'creatorId',
            ],
            Date: ['createdDate', 'updatedDate', 'markedDate'],
            json: ['status', 'failReasons', 'meta', 'triage', 'changeSig'],
            double: ['toleranceThreshold'],
        },
        mongoIndexes: [
            { properties: ['run', 'triage.verdict'] },
            { properties: ['app', 'triage.verdict'] },
        ],
        indexes: [
            { properties: ['run', 'status'] },
            { properties: ['baselineId'], name: 'check_baselineId_idx' },
            { properties: ['actualSnapshotId'], name: 'check_actualSnapshotId_idx' },
            { properties: ['diffId'], name: 'check_diffId_idx' },
            { properties: ['test'], name: 'check_test_idx' },
            { properties: ['name', 'app', 'branch', 'browserName', 'viewport', 'os', 'updatedDate'], name: 'check_ident_updatedDate_idx' },
        ],
    },
    {
        name: 'VRSBaseline', collection: 'vrsbaselines',
        fields: {
            ObjectId: ['snapshootId', 'app', 'markedById'],
            string: [
                'name', 'branch', 'browserName', 'browserVersion', 'browserFullVersion',
                'viewport', 'os', 'markedAs', 'markedByUsername', 'ignoreRegions',
                'boundRegions', 'matchType',
            ],
            Date: ['lastMarkedDate', 'createdDate', 'updatedDate'],
            double: ['toleranceThreshold'],
            json: ['meta', 'historySummary'],
        },
        indexes: [
            { properties: ['name', 'app', 'branch', 'browserName', 'viewport', 'os', 'snapshootId'], name: 'baseline_ident_snapshot_idx', unique: true },
            { properties: ['snapshootId'], name: 'baseline_snapshootId_idx' },
        ],
    },
    {
        name: 'VRSDomSnapshot', collection: 'vrsdomsnapshots',
        fields: {
            ObjectId: ['checkId', 'baselineId'],
            string: ['type', 'filename', 'hash'],
            boolean: ['compressed'],
            double: ['originalSize', 'compressedSize'],
            Date: ['createdDate'],
        },
        indexes: [
            { properties: ['checkId'] },
            { properties: ['baselineId'] },
            { properties: ['hash'] },
            { properties: ['checkId', 'type'] },
            { properties: ['baselineId', 'type'] },
        ],
    },
];

export function visualProperties(schema: VisualSchema, mongo: boolean) {
    const id = mongo ? 'ObjectId' : 'string';
    const properties: Record<string, { type: string; fieldName: string; primary?: boolean; nullable?: boolean }> = {
        _id: { type: id, fieldName: '_id', primary: true },
        __v: { type: 'double', fieldName: '__v', nullable: true },
    };
    for (const [type, fields] of Object.entries(schema.fields)) {
        for (const fieldName of fields) {
            properties[fieldName] = { type: type === 'ObjectId' ? id : type, fieldName, nullable: true };
        }
    }
    return properties;
}
