import type { MikroORM } from '@mikro-orm/core';
import type { MongoEntityManager } from '@mikro-orm/mongodb';
import type { SqlEntityManager } from '@mikro-orm/sql';
import type { SettingsStore } from './AppSettings';

export const settingFields = {
    __v: { type: 'number', fieldName: '__v', default: 0 },
    name: { type: 'string', unique: true },
    label: { type: 'string' },
    type: { type: 'string' },
    value: { type: 'json' },
    enabled: { type: 'boolean', nullable: true },
    description: { type: 'string', nullable: true },
    env_variable: { type: 'string', nullable: true },
};

export class Setting {
    declare _id: unknown;
    declare __v: number;
    declare name: string;
    declare label: string;
    declare type: string;
    declare value: unknown;
    declare enabled?: boolean;
    declare description?: string;
    declare env_variable?: string;
}

export function mikroRepository(orm: MikroORM, mongo: boolean, id: () => unknown): SettingsStore {
    const em = () => orm.em.fork();
    return {
        async all() {
            // Match Mongoose lean() JSON. MikroORM serialization omits the version field.
            const rows = await em().find(Setting, {});
            return rows.map(row => {
                const item = { ...row, __v: row.__v ?? 0 };
                if (item.env_variable == null) delete item.env_variable;
                if (item.description == null) delete item.description;
                if (item.enabled == null) delete item.enabled;
                return item;
            });
        },
        count: () => em().count(Setting, {}),
        get: name => em().findOne(Setting, { name }),
        async loadDefaults(rows) {
            for (const row of rows) {
                await em().upsert(Setting, { ...row, _id: id(), __v: 0 }, {
                    onConflictFields: ['name'], onConflictAction: 'ignore',
                });
            }
        },
        async update(name, patch) {
            // Return the exact value written, even if a second writer immediately changes it.
            if (mongo) {
                const manager = em() as MongoEntityManager;
                return manager.getCollection<Setting>('Setting').findOneAndUpdate(
                    { name }, { $set: patch }, { returnDocument: 'after' },
                );
            }
            const manager = em() as SqlEntityManager;
            const row = await manager.createQueryBuilder(Setting).update(patch).where({ name })
                .returning('*').execute('get', false);
            return row ? manager.map(Setting, row) : null;
        },
    };
}
