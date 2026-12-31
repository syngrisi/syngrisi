import App, { type AppDocument } from './App.model';
import AppSettings, { type AppSettingsDocument } from './AppSettings.model';
import Baseline, { type BaselineDocument } from './Baseline.model';
import Check, { type CheckDocument } from './Check.model';
import DomSnapshot, { type DomSnapshotDocument } from './DomSnapshot.model';
import Log, { type LogDocument } from './Log.model';
import PluginSettings, {
    type PluginSettingsDocument,
    type PluginSettingSchema,
    type PluginSettingValue,
} from './PluginSettings.model';
import Run, { type RunDocument } from './Run.model';
import ShareToken, { type ShareTokenDocument } from './ShareToken.model';
import Snapshot, { type SnapshotDocument } from './Snapshot.model';
import Suite, { type SuiteDocument } from './Suite.model';
import Test, { type TestDocument } from './Test.model';
import User, { type UserDocument, type UserRole } from './User.model';
import Webhook, { type WebhookDocument } from './Webhook.model';
import type { FilterQuery, ModelDescriptor, StoredDocument } from './modelDescriptor';

const visualModelsByName: Readonly<Record<string, ModelDescriptor<StoredDocument>>> = Object.freeze({
    VRSApp: App,
    VRSSuite: Suite,
    VRSRun: Run,
    VRSTest: Test,
    VRSSnapshot: Snapshot,
    VRSCheck: Check,
    VRSBaseline: Baseline,
    VRSDomSnapshot: DomSnapshot,
});

export function getVisualModelDescriptor(modelName: string): ModelDescriptor<StoredDocument> | undefined {
    return visualModelsByName[modelName];
}

export {
    App,
    AppSettings,
    Baseline,
    Check,
    DomSnapshot,
    Log,
    PluginSettings,
    Run,
    ShareToken,
    Snapshot,
    Suite,
    Test,
    User,
    Webhook,
};

export type {
    AppDocument,
    AppSettingsDocument,
    BaselineDocument,
    CheckDocument,
    DomSnapshotDocument,
    FilterQuery,
    LogDocument,
    ModelDescriptor,
    PluginSettingsDocument,
    PluginSettingSchema,
    PluginSettingValue,
    RunDocument,
    ShareTokenDocument,
    SnapshotDocument,
    StoredDocument,
    SuiteDocument,
    TestDocument,
    UserDocument,
    UserRole,
    WebhookDocument,
};
