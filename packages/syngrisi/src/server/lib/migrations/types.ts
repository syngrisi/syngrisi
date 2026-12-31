import type { ActiveMongoDb } from '../mongoStorage';

export interface MigrationContext {
    db: ActiveMongoDb;
}

export interface Migration {
    name: string;
    up: (ctx: MigrationContext) => Promise<void>;
}
