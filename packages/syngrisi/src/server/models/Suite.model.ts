import { defineModelDescriptor, type ObjectId, type StoredDocument } from './modelDescriptor';

export interface SuiteDocument extends StoredDocument {
    name: string;
    tags?: string[];
    app: ObjectId;
    description?: string;
    updatedDate?: Date;
    createdDate?: Date;
    meta?: Record<string, unknown>;
}

const Suite = defineModelDescriptor<SuiteDocument>('VRSSuite', 'vrssuites');
export default Suite;
