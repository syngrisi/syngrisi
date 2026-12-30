import { defineModelDescriptor, type StoredDocument } from './modelDescriptor';

export interface PluginSettingValue {
    value: unknown;
    source: 'db' | 'env' | 'default';
}

export interface PluginSettingSchema {
    key: string;
    label: string;
    description?: string;
    type: 'string' | 'number' | 'boolean' | 'select' | 'password';
    defaultValue?: unknown;
    envVariable?: string;
    options?: Array<{ value: string; label: string }>;
    required?: boolean;
}

export interface PluginSettingsDocument extends StoredDocument {
    pluginName: string;
    displayName: string;
    description?: string;
    enabled: boolean;
    settings: Record<string, unknown>;
    settingsSchema?: PluginSettingSchema[];
    updatedAt: Date;
    createdAt: Date;
}

const PluginSettings = defineModelDescriptor<PluginSettingsDocument>('VRSPluginSettings', 'vrspluginsettings');
export default PluginSettings;
