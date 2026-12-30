import { defineModelDescriptor, type ObjectId, type StoredDocument } from './modelDescriptor';

export interface DomSnapshotDocument extends StoredDocument {
    checkId: ObjectId;
    baselineId?: ObjectId;
    type: 'actual' | 'baseline';
    filename: string;
    hash: string;
    compressed: boolean;
    originalSize: number;
    compressedSize?: number;
    createdDate: Date;
}

const DomSnapshot = defineModelDescriptor<DomSnapshotDocument>('VRSDomSnapshot', 'vrsdomsnapshots');
export default DomSnapshot;
