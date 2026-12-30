import { defineModelDescriptor, type StoredDocument } from './modelDescriptor';

export interface WebhookDocument extends StoredDocument {
    url: string;
    events: string[];
    secret?: string;
    enabled: boolean;
    createdDate?: Date;
    meta?: Record<string, unknown>;
}

const Webhook = defineModelDescriptor<WebhookDocument>('VRSWebhook', 'vrswebhooks');
export default Webhook;
