import { defineModelDescriptor, type ObjectId, type StoredDocument } from './modelDescriptor';

export interface ShareTokenDocument extends StoredDocument {
    checkId: ObjectId;
    token: string;
    createdById: ObjectId;
    createdByUsername: string;
    createdDate: Date;
    isRevoked: boolean;
    revokedDate?: Date;
    revokedById?: ObjectId;
    revokedByUsername?: string;
}

const ShareToken = defineModelDescriptor<ShareTokenDocument>('VRSShareToken', 'vrssharetokens');
export default ShareToken;
