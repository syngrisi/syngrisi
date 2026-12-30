interface Environment {
    browserName?: string;
    browserVersion?: string;
    browserFullVersion?: string;
    viewport?: string;
    os?: string;
}

interface Comparison {
    isSameDimensions?: boolean;
    dimensionDifference?: { width?: number; height?: number };
    server_error?: string;
    rawMisMatchPercentage?: number;
    appliedToleranceThreshold?: number;
}

interface Check extends Environment {
    status?: string | string[];
    failReasons?: string[];
    baselineId?: { _id?: string };
}

export interface CaptureBaseline extends Environment {
    snapshootId?: string | { _id?: string };
}

interface Hint {
    title: string;
    action: string;
}

export function captureHints(
    check: Check, baseline?: CaptureBaseline | null, result?: Comparison | null,
    changes?: { changedProperties?: { property: string }[] }[],
): Hint[] {
    const status = Array.isArray(check.status) ? check.status[0] : check.status;
    if (status !== 'failed') return [];
    const reasons = check.failReasons || [];
    if (result?.server_error || reasons.includes('internal_server_error')) {
        return [{ title: 'Comparison failed', action: 'Check that both images are available and retry before reviewing the pixels.' }];
    }
    if (reasons.includes('not_accepted') || reasons.includes('invalid_baseline')) {
        return [{ title: 'Baseline unavailable', action: 'Check the project, branch and approved reference before comparing screenshots.' }];
    }
    const hints: Hint[] = [];
    const delta = result?.dimensionDifference;
    if (result?.isSameDimensions === false || reasons.includes('wrong_dimensions')) {
        const size = typeof delta?.width === 'number' && typeof delta.height === 'number'
            ? ' (Δ ' + Math.abs(delta.width) + ' × ' + Math.abs(delta.height) + ' px)' : '';
        hints.push({
            title: 'Image dimensions differ' + size,
            action: 'Compare the viewport, device scale and full-page capture settings. Check for layout shifts before changing the threshold.',
        });
    }

    // A previous query result must never describe another snapshot during navigation.
    const snapshot = typeof baseline?.snapshootId === 'string' ? baseline.snapshootId : baseline?.snapshootId?._id;
    if (baseline && snapshot && snapshot === check.baselineId?._id) {
        const compare = (label: string, before?: string, after?: string) => {
            if (before && after && before !== after) {
                hints.push({ title: label + ' changed', action: before + ' → ' + after + '. Reproduce with the same capture environment.' });
            }
        };
        compare('Viewport', baseline.viewport, check.viewport);
        compare('Operating system', baseline.os, check.os);
        compare('Browser', baseline.browserName, check.browserName);
        if (baseline.browserName && baseline.browserName === check.browserName) {
            if (baseline.browserFullVersion && check.browserFullVersion) {
                compare('Browser version', baseline.browserFullVersion, check.browserFullVersion);
            } else {
                compare('Browser version', baseline.browserVersion, check.browserVersion);
            }
        }
    }
    if (changes?.some(change => change.changedProperties?.some(p => p.property === 'font-family'))) {
        hints.push({
            title: 'Font family changed in the DOM',
            action: 'Inspect the CSS change and wait for document.fonts.ready before recapturing. The DOM alone cannot confirm font loading.',
        });
    }
    const mismatch = result?.rawMisMatchPercentage;
    const threshold = result?.appliedToleranceThreshold;
    if (!hints.length && typeof mismatch === 'number' && typeof threshold === 'number' && mismatch > threshold) {
        hints.push({
            title: 'Pixel difference exceeds the threshold',
            action: mismatch.toPrecision(4) + '% changed, limit ' + threshold
                + '%. Check for dynamic content and repeat the capture with the same test data before adjusting the limit.',
        });
    }
    return hints;
}
