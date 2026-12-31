import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    App,
    Baseline,
    Check,
    DomSnapshot,
    Run,
    Snapshot,
    Suite,
    Test,
    getVisualModelDescriptor,
} from '../../models';
import { contracts } from '../visualRecords';
import { visualProperties, visualSchemas } from '../visualSchemas';

const expectedModels = [App, Baseline, Check, DomSnapshot, Run, Snapshot, Suite, Test];

test('both drivers cover all eight visual descriptors, fields and indexes', () => {
    assert.equal(visualSchemas.length, 8);
    assert.equal(new Set(visualSchemas.map(schema => schema.name)).size, 8);
    assert.deepEqual(
        visualSchemas.map(schema => schema.name).sort(),
        expectedModels.map(model => model.modelName).sort(),
    );

    for (const schema of visualSchemas) {
        const descriptor = getVisualModelDescriptor(schema.name);
        assert.ok(descriptor, `Missing model descriptor for ${schema.name}`);
        assert.equal(schema.collection, descriptor.collection.name);

        const contract = contracts[schema.name];
        assert.ok(contract, `Missing contract for ${schema.name}`);

        for (const mongo of [true, false]) {
            const fields = visualProperties(schema, mongo);
            assert.deepEqual(fields._id, {
                type: mongo ? 'ObjectId' : 'string',
                fieldName: '_id',
                primary: true,
            });
            assert.deepEqual(fields.__v, {
                type: 'double',
                fieldName: '__v',
                nullable: true,
            });

            const expectedKeys = ['_id', '__v', ...Object.keys(contract)].sort();
            assert.deepEqual(Object.keys(fields).sort(), expectedKeys, schema.name);

            for (const [type, fieldNames] of Object.entries(schema.fields)) {
                for (const name of fieldNames) {
                    assert.deepEqual(fields[name], {
                        type: type === 'ObjectId' ? (mongo ? 'ObjectId' : 'string') : type,
                        fieldName: name,
                        nullable: true,
                    }, `${schema.name}.${name}`);
                }
            }
        }

        const props = visualProperties(schema, true);
        for (const index of schema.indexes) {
            assert.ok(index.properties.length > 0, `${schema.name} empty index`);
            assert.ok(index.properties.every(prop => Object.hasOwn(props, prop)), `${schema.name} flat index`);
        }
        for (const index of schema.mongoIndexes ?? []) {
            assert.ok(index.properties.length > 0, `${schema.name} empty mongoIndex`);
            assert.ok(index.properties.some(prop => !Object.hasOwn(props, prop)), `${schema.name} nested mongoIndex`);
        }
    }

    const baselineSchema = visualSchemas.find(s => s.name === 'VRSBaseline');
    assert.ok(baselineSchema?.indexes.some(idx => idx.unique === true && idx.name === 'baseline_ident_snapshot_idx'));
    const checkSchema = visualSchemas.find(s => s.name === 'VRSCheck');
    assert.ok(checkSchema?.mongoIndexes?.some(idx => idx.properties.includes('triage.verdict')));
});
