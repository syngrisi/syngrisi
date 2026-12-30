import mongoose, { Schema } from 'mongoose'

// Frozen historical Mongoose 9 schemas used only by orm-pilot to verify
// bidirectional BSON/index compatibility with legacy Syngrisi 3.x databases.
function defineLegacyModel(name, collection, definition, configure) {
    if (mongoose.models[name]) return mongoose.models[name]
    const schema = new Schema(definition, { collection })
    if (configure) configure(schema)
    return mongoose.model(name, schema)
}

const Setting = defineLegacyModel('VRSAppSettings', 'vrsappsettings', {
    name: { type: String, unique: true, required: true },
    label: { type: String, required: true },
    description: { type: String },
    type: { type: String, required: true },
    value: { type: Schema.Types.Mixed, required: true },
    env_variable: { type: String },
    enabled: { type: Boolean },
})

const App = defineLegacyModel('VRSApp', 'vrsapps', {
    name: { type: String, default: 'Others', unique: true, required: true },
    description: { type: String },
    version: { type: String },
    updatedDate: { type: Date },
    createdDate: { type: Date },
    meta: { type: Object },
    triageEnabled: { type: Boolean, default: false },
    triagePolicy: {
        type: {
            policy: { type: String, enum: ['suggest', 'auto'], default: 'suggest' },
            autoAcceptThreshold: { type: Number, min: 0, max: 10, default: 9 },
            autoAcceptVerdicts: { type: [String], default: ['intended_change', 'noise'] },
        },
        _id: false,
        default: undefined,
    },
    triageVerdicts: { type: [Object], default: undefined },
    triagePrompt: { type: String },
    triageExamples: { type: [Object], default: undefined },
    changeSimGate: { type: Number },
    mainBranch: { type: String },
    branchFallbackEnabled: { type: Boolean, default: false },
    retentionDays: { type: Number },
    retentionEnabled: { type: Boolean, default: false },
})

const Suite = defineLegacyModel('VRSSuite', 'vrssuites', {
    name: { type: String, default: 'Others', unique: true, required: true },
    tags: { type: [String] },
    app: { type: Schema.Types.ObjectId, ref: 'VRSApp', required: true },
    description: { type: String },
    updatedDate: { type: Date, default: Date.now },
    createdDate: { type: Date },
    meta: { type: Object },
})

const Run = defineLegacyModel('VRSRun', 'vrsruns', {
    name: { type: String, required: true },
    app: { type: Schema.Types.ObjectId, ref: 'VRSApp', required: true },
    ident: { type: String, unique: true, required: true },
    description: { type: String },
    updatedDate: { type: Date, default: Date.now },
    createdDate: { type: Date },
    parameters: { type: [String] },
    meta: { type: Object },
    commit: { type: String },
})

const Test = defineLegacyModel('VRSTest', 'vrstests', {
    name: { type: String, required: true },
    description: { type: String },
    status: { type: String },
    browserName: { type: String },
    browserVersion: { type: String },
    branch: { type: String },
    tags: { type: [String] },
    viewport: { type: String },
    calculatedViewport: { type: String },
    os: { type: String },
    app: { type: Schema.Types.ObjectId, ref: 'VRSApp', required: true },
    blinking: { type: Number, default: 0 },
    updatedDate: { type: Date },
    startDate: { type: Date },
    checks: [{ type: Schema.Types.ObjectId, ref: 'VRSCheck' }],
    suite: { type: Schema.Types.ObjectId, ref: 'VRSSuite' },
    run: { type: Schema.Types.ObjectId, ref: 'VRSRun' },
    markedAs: { type: String, enum: ['Bug', 'Accepted', 'Unaccepted', 'Partially'] },
    creatorId: { type: Schema.Types.ObjectId, ref: 'VRSUser' },
    creatorUsername: { type: String },
    meta: { type: Object },
    worstTriageVerdict: { type: String },
})

const Snapshot = defineLegacyModel('VRSSnapshot', 'vrssnapshots', {
    name: { type: String, required: true },
    path: { type: String },
    filename: { type: String },
    imghash: { type: String, required: true },
    createdDate: { type: Date, default: Date.now },
    vOffset: { type: Number },
    hOffset: { type: Number },
}, schema => {
    schema.index({ filename: 1 }, { name: 'snapshot_filename_idx' })
})

const Check = defineLegacyModel('VRSCheck', 'vrschecks', {
    name: { type: String, required: true },
    test: { type: Schema.Types.ObjectId, ref: 'VRSTest', required: true },
    suite: { type: Schema.Types.ObjectId, ref: 'VRSSuite', required: true },
    app: { type: Schema.Types.ObjectId, ref: 'VRSApp', required: true },
    branch: { type: String },
    realBaselineId: { type: Schema.Types.ObjectId, ref: 'VRSBaseline' },
    baselineId: { type: Schema.Types.ObjectId, ref: 'VRSSnapshot' },
    actualSnapshotId: { type: Schema.Types.ObjectId, ref: 'VRSSnapshot' },
    diffId: { type: Schema.Types.ObjectId, ref: 'VRSSnapshot' },
    createdDate: { type: Date, required: true, default: Date.now },
    updatedDate: { type: Date },
    status: {
        type: [{ type: String, enum: ['new', 'pending', 'approved', 'running', 'passed', 'failed', 'aborted'] }],
        default: ['new'],
    },
    browserName: { type: String },
    browserVersion: { type: String },
    browserFullVersion: { type: String },
    viewport: { type: String },
    os: { type: String },
    domDump: { type: String },
    result: { type: String, default: '{}' },
    run: { type: Schema.Types.ObjectId, ref: 'VRSRun' },
    markedAs: { type: String, enum: ['bug', 'accepted'] },
    markedDate: { type: Date },
    markedById: { type: Schema.Types.ObjectId, ref: 'VRSUser' },
    markedByUsername: { type: String },
    markedBugComment: { type: String },
    creatorId: { type: Schema.Types.ObjectId, ref: 'VRSUser' },
    creatorUsername: { type: String },
    failReasons: { type: [String] },
    vOffset: { type: String },
    topStablePixels: { type: String },
    toleranceThreshold: { type: Number, min: 0, max: 100 },
    meta: { type: Object },
    triage: { type: Object, default: undefined },
    changeSig: { type: Object, default: undefined },
}, schema => {
    schema.index({ run: 1, 'triage.verdict': 1 })
    schema.index({ app: 1, 'triage.verdict': 1 })
    schema.index({ run: 1, status: 1 })
    schema.index({ baselineId: 1 }, { name: 'check_baselineId_idx' })
    schema.index({ actualSnapshotId: 1 }, { name: 'check_actualSnapshotId_idx' })
    schema.index({ diffId: 1 }, { name: 'check_diffId_idx' })
})

const Baseline = defineLegacyModel('VRSBaseline', 'vrsbaselines', {
    snapshootId: { type: Schema.Types.ObjectId, ref: 'VRSSnapshot' },
    name: { type: String, required: true },
    app: { type: Schema.Types.ObjectId, ref: 'VRSApp', required: true },
    branch: { type: String },
    browserName: { type: String },
    browserVersion: { type: String },
    browserFullVersion: { type: String },
    viewport: { type: String },
    os: { type: String },
    markedAs: { type: String, enum: ['bug', 'accepted'] },
    lastMarkedDate: { type: Date },
    createdDate: { type: Date },
    updatedDate: { type: Date },
    markedById: { type: Schema.Types.ObjectId, ref: 'VRSUser' },
    markedByUsername: { type: String },
    ignoreRegions: { type: String },
    boundRegions: { type: String },
    matchType: { type: String, enum: ['antialiasing', 'nothing', 'colors', 'tolerant'] },
    toleranceThreshold: { type: Number, default: 0, min: 0, max: 100 },
    meta: { type: Object },
    historySummary: { type: Object },
}, schema => {
    schema.set('autoIndex', false)
    schema.index(
        { name: 1, app: 1, branch: 1, browserName: 1, viewport: 1, os: 1, snapshootId: 1 },
        { unique: true, name: 'baseline_ident_snapshot_idx' },
    )
    schema.index({ snapshootId: 1 }, { name: 'baseline_snapshootId_idx' })
})

export { mongoose, Setting, App, Suite, Run, Test, Snapshot, Check, Baseline }
