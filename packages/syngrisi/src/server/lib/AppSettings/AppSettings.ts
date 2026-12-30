/* eslint-disable @typescript-eslint/no-explicit-any */

import AppSettingsModel from '../../models/AppSettings.model';
import initialAppSettings from '../../../seeds/initialAppSettings.json';

type Setting = { name: string; value: unknown; enabled?: boolean };
type Patch = { value: unknown } | { enabled: boolean };

export interface SettingsStore {
    all(): Promise<Setting[]>;
    count(): Promise<number>;
    get(name: string): Promise<Setting | null>;
    loadDefaults(rows: typeof initialAppSettings): Promise<void>;
    update(name: string, patch: Patch): Promise<Setting | null>;
}

const mongooseSettings: SettingsStore = {
    all: () => AppSettingsModel.find().lean().exec(),
    count: () => AppSettingsModel.countDocuments().exec(),
    get: name => AppSettingsModel.findOne({ name }).exec(),
    async loadDefaults(rows) {
        for (const setting of rows) {
            await AppSettingsModel.updateOne({ name: setting.name }, { $setOnInsert: setting }, { upsert: true });
        }
    },
    update: (name, patch) => AppSettingsModel.findOneAndUpdate({ name }, patch, { returnDocument: 'after' }).lean().exec(),
};

class AppSettings {
    public cache: Setting[] | null = null;
    private lastFetch = 0;
    private readonly TTL = 30 * 1000;

    constructor(private readonly store: SettingsStore = mongooseSettings) {}

    async init() {
        await this.refreshCache();
        return this;
    }

    private async refreshCache() {

        this.cache = await this.store.all();

        this.lastFetch = Date.now();
    }

    private async ensureInitialized() {

        if (!this.cache) {

            // If not initialized, try to initialize (lazy init fallback, though explicit init is preferred)
            await this.refreshCache();
        }
        // Check TTL
        if (Date.now() - this.lastFetch > this.TTL) {
            await this.refreshCache();
        }
    }

    async count(): Promise<number> {
        await this.ensureInitialized();
        return this.store.count();
    }

    async loadInitialFromFile(): Promise<void> {
        await this.ensureInitialized();
        await this.store.loadDefaults(initialAppSettings);
        await this.refreshCache();
    }

    async get(name: string): Promise<any> {
        await this.ensureInitialized();
        return this.cache?.find(item => item.name === name) ?? this.store.get(name);
    }

    private async update(name: string, patch: Patch): Promise<void> {
        await this.ensureInitialized();
        const item = await this.store.update(name, patch);
        if (!item) throw new Error(`Setting '${name}' not found`);
        const cached = this.cache?.find(row => row.name === name);
        if (cached) {
            if ('value' in patch) cached.value = item.value;
            else cached.enabled = item.enabled;
        }
    }

    async set(name: string, value: any): Promise<void> {
        await this.update(name, { value });
    }

    async enable(name: string): Promise<void> {
        await this.update(name, { enabled: true });
    }

    async disable(name: string): Promise<void> {
        await this.update(name, { enabled: false });
    }

    async isAuthEnabled(): Promise<boolean> {
        await this.ensureInitialized();
        // Prefer explicit override to force-enable auth when set
        const envOverride = process.env.SYNGRISI_AUTH_OVERRIDE;
        if (typeof envOverride !== 'undefined') {
            if (envOverride === 'true') {
                return true;
            }
            // Allow DB setting to win when override is explicitly false
        }

        const envAuth = process.env.SYNGRISI_AUTH;
        if (envAuth === 'true') {
            return true;
        }
        if (envAuth === 'false') {
            return false;
        }

        return (await this.get('authentication'))?.value === 'true';
    }

    async isFirstRun(): Promise<boolean> {
        await this.ensureInitialized();
        return (await this.get('first_run'))?.value === 'true';
    }
}

const appSettings = new AppSettings();
export { AppSettings, appSettings };
