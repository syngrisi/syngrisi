import { localDir } from '../lib/localMode';
import { Webhook } from '@models';
import { PaginateOptions } from '@models/plugins/utils';
import log from '@logger';
import { validateWebhookUrl } from '@utils';

const triggerWebhooks = async (event: string, payload: any) => {
    if (localDir) return;
    const webhooks = await Webhook.find({ events: event, enabled: { $ne: false } });

    for (const webhook of webhooks) {
        try {
            await validateWebhookUrl(webhook.url);
        } catch {
            log.error(`Skipping webhook ${webhook.url}: failed URL validation`);
            continue;
        }

        try {
            log.info(`Triggering webhook ${webhook.url} for event ${event}`);
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 5000);

            const response = await fetch(webhook.url, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-Syngrisi-Event': event,
                    'X-Syngrisi-Secret': webhook.secret || ''
                },
                body: JSON.stringify({
                    event,
                    payload,
                    timestamp: new Date().toISOString()
                }),
                signal: controller.signal,
                redirect: 'error'
            });

            clearTimeout(timeoutId);

            if (!response.ok) {
                throw new Error(`HTTP error! status: ${response.status}`);
            }
        } catch (error) {
            log.error(`Failed to trigger webhook ${webhook.url}: ${error}`);
        }
    }
};

const getWebhooks = async (filter: Record<string, unknown>, options: PaginateOptions) => Webhook.paginate(filter, options);

const createWebhook = async (data: { url: string; events?: string[]; secret?: string; enabled?: boolean }) => {
    await validateWebhookUrl(data.url);
    return Webhook.create(data);
};

const updateWebhook = async (id: string, data: Partial<{ url: string; events: string[]; secret: string; enabled: boolean }>) => {
    if (data.url) await validateWebhookUrl(data.url);
    const webhook = await Webhook.findByIdAndUpdate(id, data, { new: true }).exec();
    if (!webhook) throw new Error(`cannot find webhook with id: ${id}`);
    return webhook;
};

const removeWebhook = async (id: string) => {
    const webhook = await Webhook.findByIdAndDelete(id).exec();
    if (!webhook) throw new Error(`cannot find webhook with id: ${id}`);
    return webhook;
};

export const webhookService = {
    triggerWebhooks,
    getWebhooks,
    createWebhook,
    updateWebhook,
    removeWebhook,
};
