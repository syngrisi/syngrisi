import { defineModelDescriptor, type ObjectId, type StoredDocument } from './modelDescriptor';

export interface BaselineDocument extends StoredDocument {
    snapshootId: ObjectId;
    name: string;
    app: ObjectId;
    branch?: string;
    browserName?: string;
    browserVersion?: string;
    browserFullVersion?: string;
    viewport?: string;
    os?: string;
    markedAs?: 'bug' | 'accepted';
    lastMarkedDate?: Date;
    createdDate?: Date;
    updatedDate?: Date;
    markedById?: ObjectId;
    markedByUsername?: string;
    ignoreRegions?: string;
    boundRegions?: string;
    matchType?: 'antialiasing' | 'nothing' | 'colors' | 'tolerant';
    toleranceThreshold?: number;
    meta?: Record<string, unknown>;
    historySummary?: { fromBaselineId: string; text: string };
}

const Baseline = defineModelDescriptor<BaselineDocument>('VRSBaseline', 'vrsbaselines');
export default Baseline;
