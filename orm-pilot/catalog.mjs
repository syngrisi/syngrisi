const optional = type => ({ type, nullable: true })
const dates = { createdDate: optional('Date'), updatedDate: optional('Date') }
const description = { description: optional('string'), meta: optional('json') }
const uniqueName = { type: 'string', unique: true }

export function catalogSchemas(schema, ref) {
    const snapshot = schema('Snapshot', 'vrssnapshots', {
        name: 'string', imghash: 'string', filename: optional('string'), path: optional('string'),
        createdDate: optional('Date'), vOffset: optional('double'), hOffset: optional('double'),
    })
    snapshot.addIndex({ name: 'snapshot_filename_idx', properties: ['filename'] })
    return [
        schema('App', 'vrsapps', {
            name: uniqueName, ...description, ...dates, version: optional('string'),
            triageEnabled: optional('boolean'), triagePolicy: optional('json'),
            triageVerdicts: optional('json'), triagePrompt: optional('string'), triageExamples: optional('json'),
            changeSimGate: optional('double'), mainBranch: optional('string'), branchFallbackEnabled: optional('boolean'),
            retentionDays: optional('double'), retentionEnabled: optional('boolean'),
        }),
        schema('Suite', 'vrssuites', {
            name: uniqueName, app: ref, ...description, ...dates, tags: optional('json'),
        }),
        schema('Run', 'vrsruns', {
            name: 'string', app: ref, ident: { type: 'string', unique: true }, ...description, ...dates,
            parameters: optional('json'), commit: optional('string'),
        }),
        schema('Test', 'vrstests', {
            name: 'string', app: ref, ...description, updatedDate: optional('Date'), startDate: optional('Date'),
            status: optional('string'), browserName: optional('string'), browserVersion: optional('string'),
            branch: optional('string'), tags: optional('json'), viewport: optional('string'),
            calculatedViewport: optional('string'), os: optional('string'), blinking: optional('double'),
            checks: optional('json'), suite: optional(ref), run: optional(ref), markedAs: optional('string'),
            creatorId: optional(ref), creatorUsername: optional('string'), worstTriageVerdict: optional('string'),
        }),
        snapshot,
    ]
}
