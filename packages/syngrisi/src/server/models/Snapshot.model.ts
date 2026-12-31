import { defineModelDescriptor, type StoredDocument } from './modelDescriptor';

export interface SnapshotDocument extends StoredDocument {
    name: string;
    path?: string;
    filename?: string;
    imghash: string;
    createdDate?: Date;
    vOffset?: number;
    hOffset?: number;
}

const Snapshot = defineModelDescriptor<SnapshotDocument>('VRSSnapshot', 'vrssnapshots');
export default Snapshot;
