import { defineModelDescriptor, type ObjectId, type StoredDocument } from './modelDescriptor';

export interface CheckDocument extends StoredDocument {
    name: string;
    test: ObjectId;
    suite: ObjectId;
    app: ObjectId;
    branch?: string;
    realBaselineId?: ObjectId;
    baselineId?: ObjectId;
    actualSnapshotId?: ObjectId;
    diffId?: ObjectId;
    createdDate: Date;
    updatedDate?: Date;
    status: ('new' | 'pending' | 'approved' | 'running' | 'passed' | 'failed' | 'aborted' | 'blinking')[];
    browserName?: string;
    browserVersion?: string;
    browserFullVersion?: string;
    viewport?: string;
    os?: string;
    domDump?: string;
    result?: string;
    run?: ObjectId;
    markedAs?: 'bug' | 'accepted';
    markedDate?: Date;
    markedById?: ObjectId;
    markedByUsername?: string;
    markedBugComment?: string;
    creatorId?: ObjectId;
    creatorUsername?: string;
    failReasons?: string[];
    vOffset?: string;
    topStablePixels?: string;
    toleranceThreshold?: number;
    meta?: Record<string, unknown>;
    triage?: {
        verdict: string;
        rawVerdict?: string;
        pending?: boolean;
        confidence: number;
        reason: string;
        model: string;
        at: Date;
        label?: string;
        color?: string;
        icon?: string;
        autoAccepted?: boolean;
        failed?: boolean;
        attempts?: number;
        claimedAt?: Date;
    };
    changeSig?: {
        vector: number[];
        version: string;
        at: Date;
        failed?: boolean;
        claimedAt?: Date;
    };
}

const Check = defineModelDescriptor<CheckDocument>('VRSCheck', 'vrschecks');
export default Check;
