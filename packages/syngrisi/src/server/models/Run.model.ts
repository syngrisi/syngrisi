import { defineModelDescriptor, type ObjectId, type StoredDocument } from './modelDescriptor';

export interface RunDocument extends StoredDocument {
    name: string;
    app: ObjectId;
    ident: string;
    description?: string;
    updatedDate?: Date;
    createdDate?: Date;
    parameters?: string[];
    meta?: Record<string, unknown>;
    commit?: string;
}

const Run = defineModelDescriptor<RunDocument>('VRSRun', 'vrsruns');
export default Run;
