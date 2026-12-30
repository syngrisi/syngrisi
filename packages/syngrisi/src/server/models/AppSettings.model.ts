import { defineModelDescriptor, type StoredDocument } from './modelDescriptor';

export interface AppSettingsDocument extends StoredDocument {
    name: string;
    label: string;
    description?: string;
    type: { [key: string]: string } | string;
    value: unknown;
    env_variable?: string;
    enabled?: boolean;
}

const AppSettings = defineModelDescriptor<AppSettingsDocument>('VRSAppSettings', 'vrsappsettings');
export default AppSettings;
