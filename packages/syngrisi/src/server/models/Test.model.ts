import { defineModelDescriptor, type ObjectId, type StoredDocument } from './modelDescriptor';

export interface TestDocument extends StoredDocument {
    name: string;
    description?: string;
    status?: string;
    browserName: string;
    browserVersion: string;
    branch?: string;
    tags?: string[];
    viewport: string;
    calculatedViewport?: string;
    os: string;
    app: ObjectId;
    blinking?: number;
    updatedDate: Date;
    startDate: Date;
    checks?: ObjectId[];
    suite?: ObjectId;
    run: ObjectId;
    markedAs?: 'Bug' | 'Accepted' | 'Unaccepted' | 'Partially';
    creatorId?: ObjectId;
    creatorUsername?: string;
    meta?: Record<string, unknown>;
    worstTriageVerdict?: string;
}

const Test = defineModelDescriptor<TestDocument>('VRSTest', 'vrstests');
export default Test;
