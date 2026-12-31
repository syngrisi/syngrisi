import { defineModelDescriptor, type StoredDocument } from './modelDescriptor';

export interface LogDocument extends StoredDocument {
    timestamp?: Date;
    level?: string;
    message?: string;
    meta?: Record<string, unknown>;
    hostname?: string;
}

const Log = defineModelDescriptor<LogDocument>('VRSLog', 'vrslogs');
export default Log;
