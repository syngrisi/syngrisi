import { defineModelDescriptor, type StoredDocument } from './modelDescriptor';

export interface AppDocument extends StoredDocument {
    name: string;
    description?: string;
    version?: string;
    updatedDate?: Date;
    createdDate?: Date;
    meta?: Record<string, unknown>;
    triageEnabled?: boolean;
    triagePolicy?: {
        policy: 'suggest' | 'auto';
        autoAcceptThreshold: number;
        autoAcceptVerdicts: string[];
    };
    triageVerdicts?: Array<{
        key: string;
        label: string;
        color: string;
        icon?: string;
        severity: number;
        autoAcceptable: boolean;
        neverAutoAccept?: boolean;
        isFallback?: boolean;
        description?: string;
    }>;
    triagePrompt?: string;
    triageExamples?: Array<{ verdict: string; image: string; note?: string }>;
    changeSimGate?: number;
    mainBranch?: string;
    branchFallbackEnabled?: boolean;
    retentionDays?: number;
    retentionEnabled?: boolean;
}

const App = defineModelDescriptor<AppDocument>('VRSApp', 'vrsapps');
export default App;
