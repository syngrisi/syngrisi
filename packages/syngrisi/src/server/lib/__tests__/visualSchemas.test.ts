import assert from 'node:assert/strict';
import { test } from 'node:test';
import mongoose from 'mongoose';
import '../../models';
import '../../models/DomSnapshot.model';
import { visualProperties, visualSchemas } from '../visualSchemas';

test('both drivers retain the legacy visual collections, fields and indexes', () => {
    assert.equal(new Set(visualSchemas.map(schema => schema.name)).size, 8);
    for (const schema of visualSchemas) {
        const legacy = mongoose.model(schema.name);
        const source: mongoose.Schema = legacy.schema;
        assert.equal(schema.collection, legacy.collection.name);
        for (const mongo of [true, false]) {
            const fields = visualProperties(schema, mongo);
            const expected: Record<string, string> = {};
            const types: Record<string, string> = {
                ObjectId: mongo ? 'ObjectId' : 'string', String: 'string', Number: 'double',
                Boolean: 'boolean', Date: 'Date',
            };
            source.eachPath((key, path) => { expected[key] = types[path.instance] ?? 'json'; });
            assert.deepEqual(Object.keys(fields).sort(), Object.keys(expected).sort(), schema.name);
            for (const [name, type] of Object.entries(expected)) {
                assert.deepEqual(fields[name], {
                    type, fieldName: name, ...(name === '_id' ? { primary: true } : { nullable: true }),
                }, schema.name + '.' + name);
            }
        }
        // Nested triage indexes are managed by the legacy collection, outside flat SQL columns.
        const indexes = source.indexes()
            .filter(([keys]) => Object.keys(keys).every(key => source.paths[key]))
            .map(([keys, options]) => {
                assert.ok(Object.values(keys).every(direction => direction === 1));
                return { properties: Object.keys(keys), ...(options.name && { name: options.name }),
                    ...(options.unique && { unique: true }) };
            });
        assert.deepEqual(schema.indexes, indexes, schema.name);
    }
});
