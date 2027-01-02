/**
 * Deterministic DOM Root-Cause Analysis (RCA) for a visual check.
 *
 * Pure, dependency-free comparison between baseline and actual DOM dumps:
 * detects structural (added/removed), CSS style, text content, and geometry
 * changes, collapses uniform cascading vertical layout shifts, and emits
 * high-signal diagnostic hints.
 */

import type { BaselineDoc, CheckDoc, DomNodeDoc, DomRectDoc } from './api';

export type RcaSeverity = 'high' | 'medium' | 'low';

export type RcaChangeType =
    | 'added'
    | 'removed'
    | 'style_changed'
    | 'content_changed'
    | 'geometry_changed'
    | 'cascading_shift';

export interface RcaChange {
    type: RcaChangeType;
    severity: RcaSeverity;
    selector: string;
    summary: string;
    property?: string;
    before?: unknown;
    after?: unknown;
    delta?: { dx?: number; dy?: number; dw?: number; dh?: number };
    count?: number;
    deltaY?: number;
    selectors?: string[];
}

export type RcaIssue = RcaChange;

export interface RcaStats {
    baselineNodes: number;
    actualNodes: number;
    added: number;
    removed: number;
    styleChanged: number;
    contentChanged: number;
    geometryChanged: number;
    cascadingShifts: number;
    totalIssues: number;
}

export interface RcaResult {
    stats: RcaStats;
    hints: string[];
    issues: RcaIssue[];
    topChanges: RcaChange[];
}

export interface AnalyzeDomRcaInput {
    check: CheckDoc;
    baseline?: BaselineDoc | null;
    baselineDom: DomNodeDoc | null;
    actualDom: DomNodeDoc | null;
}

const IMPORTANT_STYLES = [
    'display',
    'visibility',
    'opacity',
    'position',
    'width',
    'height',
    'margin-top',
    'margin-right',
    'margin-bottom',
    'margin-left',
    'padding-top',
    'padding-right',
    'padding-bottom',
    'padding-left',
    'background-color',
    'color',
    'font-family',
    'font-size',
    'font-weight',
    'line-height',
    'text-align',
    'overflow',
    'z-index',
    'transform',
    'flex-direction',
    'justify-content',
    'align-items',
] as const;

const HIGH_SEVERITY_STYLES = new Set<string>([
    'display',
    'visibility',
    'opacity',
    'position',
    'width',
    'height',
    'font-family',
    'font-size',
    'color',
    'background-color',
]);

const SEVERITY_ORDER: Record<RcaSeverity, number> = {
    high: 0,
    medium: 1,
    low: 2,
};

const GEOMETRY_THRESHOLD_PX = 1;
const CASCADE_TOLERANCE_PX = 2;
const MAX_TOP_CHANGES = 25;

function toCamelCase(prop: string): string {
    return prop.replace(/-([a-z])/g, (_, ch: string) => ch.toUpperCase());
}

function getStyleValue(styles: Record<string, string> | undefined, prop: string): string | undefined {
    if (!styles) return undefined;
    const direct = styles[prop];
    if (direct !== undefined && direct !== '') return direct;
    const camel = styles[toCamelCase(prop)];
    if (camel !== undefined && camel !== '') return camel;
    return undefined;
}

function baseSegmentForNode(node: DomNodeDoc): string {
    const id = node.attributes?.id?.trim();
    if (id) return `#${id}`;

    const tag = (node.tagName || 'unknown').toLowerCase();
    const classAttr = node.attributes?.class?.trim();
    if (!classAttr) return tag;

    const classes = classAttr.split(/\s+/).filter(Boolean);
    return classes.length ? `${tag}.${classes.join('.')}` : tag;
}

interface IndexedNode {
    selector: string;
    parentSelector: string | null;
    node: DomNodeDoc;
}

/**
 * Flatten a DOM tree into an ordered map keyed by XPath/CSS-like selectors
 * (`#id` or `tag.class1.class2` with `[index]` disambiguation among siblings).
 */
function buildSelectorMap(root: DomNodeDoc | null): Map<string, IndexedNode> {
    const map = new Map<string, IndexedNode>();
    if (!root) return map;

    const visitSiblings = (nodes: DomNodeDoc[], parentSelector: string | null) => {
        const totals = new Map<string, number>();
        for (const n of nodes) {
            const seg = baseSegmentForNode(n);
            totals.set(seg, (totals.get(seg) ?? 0) + 1);
        }

        const seen = new Map<string, number>();
        for (const n of nodes) {
            const seg = baseSegmentForNode(n);
            const idx = (seen.get(seg) ?? 0) + 1;
            seen.set(seg, idx);
            const step = (totals.get(seg) ?? 0) > 1 ? `${seg}[${idx}]` : seg;
            let selector = parentSelector ? `${parentSelector} > ${step}` : step;

            // Guard against unexpected duplicate paths across branches.
            if (map.has(selector)) {
                let suffix = 2;
                while (map.has(`${selector}#dup${suffix}`)) suffix += 1;
                selector = `${selector}#dup${suffix}`;
            }

            map.set(selector, { selector, parentSelector, node: n });
            if (n.children && n.children.length > 0) {
                visitSiblings(n.children, selector);
            }
        }
    };

    visitSiblings([root], null);
    return map;
}

function hasAncestorInSet(selector: string, set: Set<string>, map: Map<string, IndexedNode>): boolean {
    let current = map.get(selector)?.parentSelector ?? null;
    while (current) {
        if (set.has(current)) return true;
        current = map.get(current)?.parentSelector ?? null;
    }
    return false;
}

function formatSignedPx(value: number): string {
    const rounded = Math.round(value);
    return rounded >= 0 ? `+${rounded}px` : `${rounded}px`;
}

function parseResultMeta(result: string | undefined): { isSameDimensions?: boolean } {
    if (!result) return {};
    try {
        return JSON.parse(result) as { isSameDimensions?: boolean };
    } catch {
        return {};
    }
}

interface PureYCandidate {
    change: RcaChange;
    dy: number;
}

function clusterCascadingShifts(candidates: PureYCandidate[]): {
    cascades: RcaIssue[];
    unclustered: RcaChange[];
} {
    if (candidates.length === 0) return { cascades: [], unclustered: [] };

    const sorted = [...candidates].sort((a, b) => a.dy - b.dy);
    const clusters: PureYCandidate[][] = [];

    for (const item of sorted) {
        const lastCluster = clusters[clusters.length - 1];
        if (lastCluster && Math.abs(item.dy - lastCluster[0].dy) <= CASCADE_TOLERANCE_PX) {
            lastCluster.push(item);
        } else {
            clusters.push([item]);
        }
    }

    const cascades: RcaIssue[] = [];
    const unclustered: RcaChange[] = [];

    for (const cluster of clusters) {
        if (cluster.length >= 2) {
            const avgDy = cluster.reduce((sum, item) => sum + item.dy, 0) / cluster.length;
            const deltaY = Math.round(avgDy);
            const signed = formatSignedPx(deltaY);
            const selectors = cluster.map((item) => item.change.selector);
            cascades.push({
                type: 'cascading_shift',
                severity: 'low',
                selector: selectors[0],
                count: cluster.length,
                deltaY,
                selectors,
                summary: `Cascading vertical shift: ${cluster.length} elements moved by ${signed}`,
            });
        } else {
            unclustered.push(cluster[0].change);
        }
    }

    return { cascades, unclustered };
}

function sortBySeverity<T extends { severity: RcaSeverity }>(items: T[]): T[] {
    return [...items].sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
}

function formatRectDelta(dx: number, dy: number, dw: number, dh: number): string {
    const parts: string[] = [];
    if (Math.abs(dx) > GEOMETRY_THRESHOLD_PX) parts.push(`x ${formatSignedPx(dx)}`);
    if (Math.abs(dy) > GEOMETRY_THRESHOLD_PX) parts.push(`y ${formatSignedPx(dy)}`);
    if (Math.abs(dw) > GEOMETRY_THRESHOLD_PX) parts.push(`width ${formatSignedPx(dw)}`);
    if (Math.abs(dh) > GEOMETRY_THRESHOLD_PX) parts.push(`height ${formatSignedPx(dh)}`);
    return parts.join(', ');
}

function isPureVerticalShift(dx: number, dy: number, dw: number, dh: number): boolean {
    return (
        Math.abs(dy) > GEOMETRY_THRESHOLD_PX
        && dy !== 0
        && Math.abs(dx) <= GEOMETRY_THRESHOLD_PX
        && Math.abs(dw) <= GEOMETRY_THRESHOLD_PX
        && Math.abs(dh) <= GEOMETRY_THRESHOLD_PX
    );
}

function buildHints(args: {
    check: CheckDoc;
    baseline?: BaselineDoc | null;
    baselineDom: DomNodeDoc | null;
    actualDom: DomNodeDoc | null;
    hasFontFamilyChange: boolean;
    hasCascade: boolean;
}): string[] {
    const hints: string[] = [];
    const { check, baseline, baselineDom, actualDom, hasFontFamilyChange, hasCascade } = args;

    if (!baselineDom && !actualDom) {
        hints.push('Neither baseline nor actual DOM snapshot was captured for this check.');
    } else if (!baselineDom) {
        hints.push('Baseline DOM snapshot was not captured; structural diff against baseline is unavailable.');
    } else if (!actualDom) {
        hints.push('Actual DOM snapshot was not captured; structural diff against actual is unavailable.');
    }

    if (hasFontFamilyChange) {
        hints.push('Font family changed in the DOM');
    }

    const parsedResult = parseResultMeta(check.result);
    if (parsedResult.isSameDimensions === false) {
        hints.push('Image dimensions differ');
    }

    if (baseline) {
        const viewportChanged = Boolean(baseline.viewport && check.viewport && baseline.viewport !== check.viewport);
        const osChanged = Boolean(baseline.os && check.os && baseline.os !== check.os);
        const browserChanged = Boolean(baseline.browserName && check.browserName && baseline.browserName !== check.browserName);
        if (viewportChanged || osChanged || browserChanged) {
            hints.push('Environment changed');
        }
    }

    if (hasCascade) {
        hints.push('Cascading vertical layout shift detected; inspect preceding added/removed/resized elements first.');
    }

    return hints;
}

export function analyzeDomRca({ check, baseline, baselineDom, actualDom }: AnalyzeDomRcaInput): RcaResult {
    const baselineMap = buildSelectorMap(baselineDom);
    const actualMap = buildSelectorMap(actualDom);

    const nonCascadeChanges: RcaChange[] = [];
    const pureYCandidates: PureYCandidate[] = [];

    let addedCount = 0;
    let removedCount = 0;
    let styleChangedCount = 0;
    let contentChangedCount = 0;
    let geometryChangedCount = 0;
    let hasFontFamilyChange = false;

    if (baselineDom && actualDom) {
        const addedSet = new Set<string>();
        for (const selector of actualMap.keys()) {
            if (!baselineMap.has(selector)) addedSet.add(selector);
        }

        const removedSet = new Set<string>();
        for (const selector of baselineMap.keys()) {
            if (!actualMap.has(selector)) removedSet.add(selector);
        }

        for (const selector of addedSet) {
            if (hasAncestorInSet(selector, addedSet, actualMap)) continue;
            addedCount += 1;
            const entry = actualMap.get(selector)!;
            nonCascadeChanges.push({
                type: 'added',
                severity: 'high',
                selector,
                after: entry.node.rect,
                summary: `Added ${selector}`,
            });
        }

        for (const selector of removedSet) {
            if (hasAncestorInSet(selector, removedSet, baselineMap)) continue;
            removedCount += 1;
            const entry = baselineMap.get(selector)!;
            nonCascadeChanges.push({
                type: 'removed',
                severity: 'high',
                selector,
                before: entry.node.rect,
                summary: `Removed ${selector}`,
            });
        }

        for (const [selector, baseEntry] of baselineMap.entries()) {
            const actEntry = actualMap.get(selector);
            if (!actEntry) continue;

            const baseNode = baseEntry.node;
            const actNode = actEntry.node;

            for (const prop of IMPORTANT_STYLES) {
                const baseVal = getStyleValue(baseNode.computedStyles, prop);
                const actVal = getStyleValue(actNode.computedStyles, prop);
                if (baseVal === actVal) continue;

                styleChangedCount += 1;
                if (prop === 'font-family') hasFontFamilyChange = true;
                nonCascadeChanges.push({
                    type: 'style_changed',
                    severity: HIGH_SEVERITY_STYLES.has(prop) ? 'high' : 'medium',
                    selector,
                    property: prop,
                    before: baseVal ?? null,
                    after: actVal ?? null,
                    summary: `Style ${prop} changed on ${selector}: ${baseVal ?? '(unset)'} -> ${actVal ?? '(unset)'}`,
                });
            }

            const baseText = (baseNode.text ?? '').trim();
            const actText = (actNode.text ?? '').trim();
            if (baseText !== actText) {
                contentChangedCount += 1;
                nonCascadeChanges.push({
                    type: 'content_changed',
                    severity: 'high',
                    selector,
                    before: baseText,
                    after: actText,
                    summary: `Text changed on ${selector}: "${baseText}" -> "${actText}"`,
                });
            }

            const baseRect: DomRectDoc | undefined = baseNode.rect;
            const actRect: DomRectDoc | undefined = actNode.rect;
            if (baseRect && actRect) {
                const dx = (actRect.x ?? 0) - (baseRect.x ?? 0);
                const dy = (actRect.y ?? 0) - (baseRect.y ?? 0);
                const dw = (actRect.width ?? 0) - (baseRect.width ?? 0);
                const dh = (actRect.height ?? 0) - (baseRect.height ?? 0);

                if (
                    Math.abs(dx) > GEOMETRY_THRESHOLD_PX
                    || Math.abs(dy) > GEOMETRY_THRESHOLD_PX
                    || Math.abs(dw) > GEOMETRY_THRESHOLD_PX
                    || Math.abs(dh) > GEOMETRY_THRESHOLD_PX
                ) {
                    geometryChangedCount += 1;
                    const pureY = isPureVerticalShift(dx, dy, dw, dh);
                    const resized = Math.abs(dw) > GEOMETRY_THRESHOLD_PX || Math.abs(dh) > GEOMETRY_THRESHOLD_PX;
                    const severity: RcaSeverity = pureY ? 'low' : (resized ? 'high' : 'medium');
                    const change: RcaChange = {
                        type: 'geometry_changed',
                        severity,
                        selector,
                        before: baseRect,
                        after: actRect,
                        delta: { dx, dy, dw, dh },
                        summary: `Geometry changed on ${selector}: ${formatRectDelta(dx, dy, dw, dh)}`,
                    };

                    if (pureY) {
                        pureYCandidates.push({ change, dy });
                    } else {
                        nonCascadeChanges.push(change);
                    }
                }
            }
        }
    }

    const { cascades, unclustered } = clusterCascadingShifts(pureYCandidates);
    const orderedNonCascade = sortBySeverity(nonCascadeChanges);
    const orderedIssues = sortBySeverity([...orderedNonCascade, ...unclustered, ...cascades]);
    const topChanges = [...orderedNonCascade, ...unclustered, ...cascades].slice(0, MAX_TOP_CHANGES);

    const hints = buildHints({
        check,
        baseline,
        baselineDom,
        actualDom,
        hasFontFamilyChange,
        hasCascade: cascades.length > 0,
    });

    return {
        stats: {
            baselineNodes: baselineMap.size,
            actualNodes: actualMap.size,
            added: addedCount,
            removed: removedCount,
            styleChanged: styleChangedCount,
            contentChanged: contentChangedCount,
            geometryChanged: geometryChangedCount,
            cascadingShifts: cascades.length,
            totalIssues: orderedIssues.length,
        },
        hints,
        issues: orderedIssues,
        topChanges,
    };
}
