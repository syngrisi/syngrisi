import AppSettingsModel from '../../models/AppSettings.model';
import type { SettingsStore } from './AppSettings';

export const mongooseSettings: SettingsStore = {
    all: () => AppSettingsModel.find().lean().exec(),
    count: () => AppSettingsModel.countDocuments().exec(),
    get: name => AppSettingsModel.findOne({ name }).exec(),
    async loadDefaults(rows) {
        for (const setting of rows) {
            await AppSettingsModel.updateOne({ name: setting.name }, { $setOnInsert: setting }, { upsert: true });
        }
    },
    update: (name, patch) => AppSettingsModel.findOneAndUpdate({ name }, patch, { returnDocument: 'after' }).lean().exec(),
};
