import { ObjectId } from 'bson';
import { PluginSettings } from '@models';
import {
    PluginSettingsDocument,
    PluginSettingSchema,
    PluginSettingValue,
} from '@models/PluginSettings.model';
import { ensureMongoIndexes } from '../lib/mongoStorage';
import { visual } from '../lib/visual';

/**
 * Plugin Settings Service
 * Direct MongoDB operations when visual.mongoDatabase() is active,
 * falling back to the Mongoose PluginSettings model otherwise.
 */

type MongoDb = NonNullable<ReturnType<NonNullable<typeof visual>['mongoDatabase']>>;

interface PluginSettingsRow {
    _id: ObjectId;
    pluginName: string;
    displayName: string;
    description?: string;
    enabled: boolean;
    settings: Record<string, unknown>;
    settingsSchema?: PluginSettingSchema[];
    createdAt?: Date;
    updatedAt?: Date;
}

export interface PluginSettingsPlain {
    _id: ObjectId;
    id: string;
    pluginName: string;
    displayName: string;
    description?: string;
    enabled: boolean;
    settings: Record<string, unknown>;
    settingsSchema: PluginSettingSchema[];
    createdAt?: Date;
    updatedAt?: Date;
}

export interface PluginSettingsRecord extends PluginSettingsPlain {
    toJSON(): Omit<PluginSettingsPlain, 'createdAt' | 'updatedAt'>;
    toObject(): PluginSettingsPlain;
}

const indexedPluginSettingsDbs = new WeakSet<object>();

const ensurePluginSettingsIndexes = async (db: MongoDb): Promise<void> => {
    if (indexedPluginSettingsDbs.has(db)) return;
    await ensureMongoIndexes(db, PluginSettings.collection.name, [
        { properties: ['pluginName'], unique: true },
    ]);
    indexedPluginSettingsDbs.add(db);
};

const serializePluginSettings = (row: PluginSettingsRow): PluginSettingsRecord => {
    const plain: PluginSettingsPlain = {
        _id: row._id,
        id: row._id.toHexString(),
        pluginName: row.pluginName,
        displayName: row.displayName,
        ...(row.description !== undefined ? { description: row.description } : {}),
        enabled: row.enabled ?? false,
        settings: row.settings ?? {},
        settingsSchema: row.settingsSchema ?? [],
        ...(row.createdAt !== undefined ? { createdAt: row.createdAt } : {}),
        ...(row.updatedAt !== undefined ? { updatedAt: row.updatedAt } : {}),
    };
    const record = { ...plain } as PluginSettingsRecord;
    Object.defineProperty(record, 'toJSON', {
        value: (): Omit<PluginSettingsPlain, 'createdAt' | 'updatedAt'> => {
            const rest: PluginSettingsPlain = { ...plain };
            delete rest.createdAt;
            delete rest.updatedAt;
            return rest;
        },
        enumerable: false,
    });
    Object.defineProperty(record, 'toObject', {
        value: (): PluginSettingsPlain => ({ ...plain }),
        enumerable: false,
    });
    return record;
};

const find = async (filter: Record<string, unknown> = {}) => {
    const db = visual?.mongoDatabase();
    if (!db) return PluginSettings.find(filter);

    await ensurePluginSettingsIndexes(db);
    const rows = await db.collection<PluginSettingsRow>(PluginSettings.collection.name)
        .find(filter)
        .toArray();
    return rows.map(serializePluginSettings);
};

const findOne = async (filter: Record<string, unknown>) => {
    const db = visual?.mongoDatabase();
    if (!db) return PluginSettings.findOne(filter);

    await ensurePluginSettingsIndexes(db);
    const row = await db.collection<PluginSettingsRow>(PluginSettings.collection.name)
        .findOne(filter);
    return row ? serializePluginSettings(row) : null;
};

const getEffectiveConfig = async (
    pluginName: string,
    envPrefix: string = 'SYNGRISI_PLUGIN_'
): Promise<{ config: Record<string, PluginSettingValue>; enabled: boolean }> => {
    const db = visual?.mongoDatabase();
    if (!db) return PluginSettings.getEffectiveConfig(pluginName, envPrefix);

    const doc = await findOne({ pluginName });

    // Build env key from plugin name (e.g., 'jwt-auth' -> 'JWT_AUTH')
    const envPluginKey = pluginName.toUpperCase().replace(/-/g, '_');

    // Check if enabled (DB has priority over ENV)
    const envEnabledKey = `${envPrefix}${envPluginKey}_ENABLED`;
    const envEnabled = process.env[envEnabledKey]?.toLowerCase() === 'true';
    const dbEnabled = doc?.enabled ?? false;

    // DB takes priority if document exists
    const enabled = doc ? dbEnabled : envEnabled;

    const config: Record<string, PluginSettingValue> = {};

    // Get schema from document or empty array
    const schema = doc?.settingsSchema || [];

    // Fallback: if schema is empty but DB settings exist, return raw DB settings
    if (schema.length === 0 && doc?.settings && Object.keys(doc.settings).length > 0) {
        for (const [key, value] of Object.entries(doc.settings)) {
            config[key] = { value, source: 'db' };
        }
        return { config, enabled };
    }

    for (const field of schema) {
        const envKey = field.envVariable || `${envPrefix}${envPluginKey}_${field.key.toUpperCase()}`;
        const envValue = process.env[envKey];
        const dbValue = doc?.settings?.[field.key];

        // DB value takes priority over ENV
        if (dbValue !== undefined) {
            config[field.key] = { value: dbValue, source: 'db' };
        } else if (envValue !== undefined) {
            // Parse env value based on type
            let parsedValue: unknown = envValue;
            if (field.type === 'boolean') {
                parsedValue = envValue.toLowerCase() === 'true';
            } else if (field.type === 'number') {
                parsedValue = parseFloat(envValue);
            }
            config[field.key] = { value: parsedValue, source: 'env' };
        } else if (field.defaultValue !== undefined) {
            config[field.key] = { value: field.defaultValue, source: 'default' };
        }
    }

    return { config, enabled };
};

const upsertSettings = async (
    pluginName: string,
    updates: Partial<Pick<PluginSettingsDocument, 'enabled' | 'settings' | 'displayName' | 'description' | 'settingsSchema'>>
) => {
    const db = visual?.mongoDatabase();
    if (!db) return PluginSettings.upsertSettings(pluginName, updates);

    await ensurePluginSettingsIndexes(db);
    const now = new Date();
    const definedUpdates: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(updates)) {
        if (value !== undefined) definedUpdates[key] = value;
    }

    const setFields: Record<string, unknown> = {
        ...definedUpdates,
        updatedAt: now,
    };
    const setOnInsert: Record<string, unknown> = {
        _id: new ObjectId(),
        createdAt: now,
        ...(definedUpdates.enabled === undefined ? { enabled: false } : {}),
        ...(definedUpdates.settings === undefined ? { settings: {} } : {}),
        ...(definedUpdates.settingsSchema === undefined ? { settingsSchema: [] } : {}),
    };

    const row = await db.collection<PluginSettingsRow>(PluginSettings.collection.name).findOneAndUpdate(
        { pluginName },
        { $set: setFields, $setOnInsert: setOnInsert },
        { upsert: true, returnDocument: 'after' },
    );

    if (!row) {
        throw new Error(`Failed to upsert plugin settings: ${pluginName}`);
    }
    return serializePluginSettings(row);
};

const updateOne = async (filter: Record<string, unknown>, update: Record<string, unknown>) => {
    const db = visual?.mongoDatabase();
    if (!db) return PluginSettings.updateOne(filter, update);

    await ensurePluginSettingsIndexes(db);
    const now = new Date();
    const hasOperator = Object.keys(update).some(key => key.startsWith('$'));
    const mongoUpdate = hasOperator
        ? {
            ...update,
            $set: {
                ...(typeof update.$set === 'object' && update.$set !== null
                    ? (update.$set as Record<string, unknown>)
                    : {}),
                updatedAt: now,
            },
        }
        : { $set: { ...update, updatedAt: now } };

    return db.collection<PluginSettingsRow>(PluginSettings.collection.name).updateOne(filter, mongoUpdate);
};

const create = async (doc: {
    pluginName: string;
    displayName: string;
    description?: string;
    enabled: boolean;
    settings: Record<string, unknown>;
    settingsSchema: PluginSettingSchema[];
}) => {
    const db = visual?.mongoDatabase();
    if (!db) return PluginSettings.create(doc);

    await ensurePluginSettingsIndexes(db);
    const now = new Date();
    const row: PluginSettingsRow = {
        _id: new ObjectId(),
        pluginName: doc.pluginName,
        displayName: doc.displayName,
        ...(doc.description !== undefined ? { description: doc.description } : {}),
        enabled: doc.enabled ?? false,
        settings: doc.settings ?? {},
        settingsSchema: doc.settingsSchema ?? [],
        createdAt: now,
        updatedAt: now,
    };
    await db.collection<PluginSettingsRow>(PluginSettings.collection.name).insertOne(row);
    return serializePluginSettings(row);
};

export {
    find,
    findOne,
    getEffectiveConfig,
    upsertSettings,
    updateOne,
    create,
};
