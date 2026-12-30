/* eslint-disable @typescript-eslint/no-explicit-any */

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

class AppSettings {
    private cache: Setting[] | null = null;
    private lastFetch = 0;
    private readonly TTL = 30 * 1000;

    constructor(private store?: SettingsStore) {}

    private async storage(): Promise<SettingsStore> {
        return this.store ??= (await import('./mongooseSettings')).mongooseSettings;
    }

    async init(store?: SettingsStore) {
        const next = store ?? await this.storage();
        const rows = await next.all();
        this.store = next;
        this.cache = rows;
        this.lastFetch = Date.now();
        return this;
    }

    private async ensureInitialized() {
        if (!this.cache || Date.now() - this.lastFetch >= this.TTL) await this.init();
    }

    async list(): Promise<Setting[]> {
        await this.ensureInitialized();
        return this.cache ?? [];
    }

    async count(): Promise<number> {
        return (await this.storage()).count();
    }

    async loadInitialFromFile(): Promise<void> {
        await (await this.storage()).loadDefaults(structuredClone(initialAppSettings));
        await this.init();
    }

    async ensureDefault(name: string): Promise<void> {
        const store = await this.storage();
        if (await store.get(name)) return;
        const seed = initialAppSettings.find(item => item.name === name);
        if (!seed) throw new Error(`Unknown default setting '${name}'`);
        await store.loadDefaults([structuredClone(seed)]);
        await this.init();
    }

    // SSO endpoints have always read the current database state, bypassing the TTL.
    async readCurrent(name: string) {
        return (await this.storage()).get(name);
    }

    async get(name: string): Promise<any> {
        await this.ensureInitialized();
        return this.cache?.find(item => item.name === name) ?? this.readCurrent(name);
    }

    private async update(name: string, patch: Patch): Promise<void> {
        await this.ensureInitialized();
        const item = await (await this.storage()).update(name, patch);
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
