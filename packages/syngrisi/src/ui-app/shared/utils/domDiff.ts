/**
 * DOM Diff Engine for RCA (Root Cause Analysis)
 *
 * Compares two DOM trees and identifies changes that may have caused visual regressions.
 * The algorithm:
 * 1. Build XPath maps for both trees
 * 2. Find removed nodes (in baseline, not in actual)
 * 3. Find added nodes (in actual, not in baseline)
 * 4. For matching nodes: compare geometry, styles, content
 * 5. Group changes into logical issues
 */

import {
    DOMNode,
    DOMChange,
    DOMChangeType,
    DOMDiffResult,
    LogicalIssue,
    PropertyChange,
    AffectedRegion,
    IssueSeverity,
} from '@shared/interfaces/IRCA';

/**
 * Generates a unique ID
 */
const generateId = (): string => Math.random().toString(36).substring(2, 11);

/**
 * Builds an XPath for a node based on its position in the tree
 */
function buildXPath(node: DOMNode, parentPath: string = ''): string {
    const tagName = node.tagName.toLowerCase();
    const id = node.attributes?.id;

    if (id) {
        return `//${tagName}[@id="${id}"]`;
    }

    const className = node.attributes?.class;
    if (className) {
        const classes = className.split(' ').filter(Boolean).join('.');
        if (classes) {
            return `${parentPath}/${tagName}.${classes}`;
        }
    }

    return `${parentPath}/${tagName}`;
}

/**
 * Traverses a DOM tree and builds a map of xpath -> node
 */
function buildNodeMap(
    node: DOMNode,
    path: string = '',
    map: Map<string, DOMNode> = new Map(),
    indexMap: Map<string, number> = new Map()
): Map<string, DOMNode> {
    const basePath = buildXPath(node, path);

    // Handle siblings with same tag/class by adding index
    const countKey = basePath;
    const currentIndex = (indexMap.get(countKey) || 0) + 1;
    indexMap.set(countKey, currentIndex);

    const finalPath = currentIndex > 1 ? `${basePath}[${currentIndex}]` : basePath;
    map.set(finalPath, node);

    // Process children
    const childIndexMap = new Map<string, number>();
    for (const child of node.children || []) {
        buildNodeMap(child, finalPath, map, childIndexMap);
    }

    return map;
}

/**
 * Compares two rect objects for significant differences
 */
function compareGeometry(baseline: DOMNode, actual: DOMNode): PropertyChange[] {
    const changes: PropertyChange[] = [];
    const threshold = 1; // Allow 1px tolerance

    const props: Array<keyof typeof baseline.rect> = ['x', 'y', 'width', 'height'];
    for (const prop of props) {
        const baseVal = baseline.rect[prop];
        const actVal = actual.rect[prop];

        if (Math.abs(baseVal - actVal) > threshold) {
            changes.push({
                property: `rect.${prop}`,
                baselineValue: `${baseVal}px`,
                actualValue: `${actVal}px`,
            });
        }
    }

    return changes;
}

/**
 * List of important style properties to compare
 */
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
];

/**
 * Reads a style property supporting both kebab-case (raw CSS / WDIO) and
 * camelCase (Playwright SDK's collectDomDump serializer).
 */
function readComputedStyle(node: DOMNode, kebabProp: string): string {
    const styles = node.computedStyles;
    if (!styles) return '';
    if (styles[kebabProp] !== undefined) return styles[kebabProp];
    const camelProp = kebabProp.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());
    return styles[camelProp] || '';
}

/**
 * Compares computed styles between two nodes
 */
function compareStyles(baseline: DOMNode, actual: DOMNode): PropertyChange[] {
    const changes: PropertyChange[] = [];

    for (const prop of IMPORTANT_STYLES) {
        const baseVal = readComputedStyle(baseline, prop);
        const actVal = readComputedStyle(actual, prop);

        if (baseVal !== actVal) {
            changes.push({
                property: prop,
                baselineValue: baseVal || '(not set)',
                actualValue: actVal || '(not set)',
            });
        }
    }

    return changes;
}

/**
 * Compares text content between two nodes
 */
function compareContent(baseline: DOMNode, actual: DOMNode): PropertyChange[] {
    const changes: PropertyChange[] = [];

    const baseText = baseline.text?.trim() || '';
    const actText = actual.text?.trim() || '';

    if (baseText !== actText) {
        changes.push({
            property: 'textContent',
            baselineValue: baseText || '(empty)',
            actualValue: actText || '(empty)',
        });
    }

    return changes;
}

/**
 * Creates an affected region from a node's rect
 */
function createRegionFromNode(node: DOMNode): AffectedRegion {
    return {
        x: node.rect.x,
        y: node.rect.y,
        width: node.rect.width,
        height: node.rect.height,
    };
}

/**
 * Returns the signed vertical offset ΔY (in CSS px) when a DOMChange is a pure
 * vertical translation (only rect.y changed; x, width, height, styles, and text are unchanged).
 */
export function getPureVerticalShift(change: DOMChange): number | null {
    if (change.type !== 'geometry_changed') return null;
    if (!change.changedProperties || change.changedProperties.length !== 1) return null;
    if (change.changedProperties[0].property !== 'rect.y') return null;
    const baseY = change.baselineNode?.rect?.y;
    const actY = change.actualNode?.rect?.y;
    if (typeof baseY !== 'number' || typeof actY !== 'number') return null;
    const delta = Math.round(actY - baseY);
    return delta !== 0 ? delta : null;
}

/**
 * Main diff function - compares two DOM trees
 */
export function diffDOMTrees(
    baseline: DOMNode | null,
    actual: DOMNode | null
): DOMDiffResult {
    const changes: DOMChange[] = [];
    const stats = {
        totalChanges: 0,
        addedNodes: 0,
        removedNodes: 0,
        styleChanges: 0,
        contentChanges: 0,
        geometryChanges: 0,
    };

    // A DOM snapshot is only usable if its root node actually has a tag name.
    // An empty/cleared page (e.g. empty <body>) can serialize to a degenerate
    // tree with no root tag — treat that the same as a missing snapshot.
    const isValid = (n: DOMNode | null): n is DOMNode => !!n && typeof n.tagName === 'string';
    const validBaseline = isValid(baseline);
    const validActual = isValid(actual);

    if (!validBaseline && !validActual) {
        return { changes, issues: [], stats };
    }

    // One-sided snapshot: everything in the present tree is added (or removed)
    // relative to an empty/missing other side, instead of "no changes".
    if (!validBaseline || !validActual) {
        const presentMap = buildNodeMap((validActual ? actual : baseline) as DOMNode);
        const type: DOMChangeType = validActual ? 'added' : 'removed';
        for (const [xpath, node] of presentMap) {
            changes.push({
                id: generateId(),
                type,
                xpath,
                ...(validActual ? { actualNode: node } : { baselineNode: node }),
                affectedVisualRegions: [createRegionFromNode(node)],
            });
            if (validActual) stats.addedNodes++; else stats.removedNodes++;
        }
        stats.totalChanges = changes.length;
        return { changes, issues: groupChangesIntoIssues(changes), stats };
    }

    // Build xpath -> node maps (both sides validated above)
    const baselineMap = buildNodeMap(baseline as DOMNode);
    const actualMap = buildNodeMap(actual as DOMNode);

    // Find removed nodes (in baseline but not in actual)
    for (const [xpath, baseNode] of baselineMap) {
        if (!actualMap.has(xpath)) {
            changes.push({
                id: generateId(),
                type: 'removed',
                xpath,
                baselineNode: baseNode,
                affectedVisualRegions: [createRegionFromNode(baseNode)],
            });
            stats.removedNodes++;
        }
    }

    // Find added nodes (in actual but not in baseline)
    for (const [xpath, actNode] of actualMap) {
        if (!baselineMap.has(xpath)) {
            changes.push({
                id: generateId(),
                type: 'added',
                xpath,
                actualNode: actNode,
                affectedVisualRegions: [createRegionFromNode(actNode)],
            });
            stats.addedNodes++;
        }
    }

    // Compare matching nodes
    for (const [xpath, baseNode] of baselineMap) {
        const actNode = actualMap.get(xpath);
        if (!actNode) continue;

        const changedProperties: PropertyChange[] = [];
        let changeType: DOMChangeType | null = null;

        // Compare geometry
        const geometryChanges = compareGeometry(baseNode, actNode);
        if (geometryChanges.length > 0) {
            changedProperties.push(...geometryChanges);
            changeType = 'geometry_changed';
            stats.geometryChanges++;
        }

        // Compare styles
        const styleChanges = compareStyles(baseNode, actNode);
        if (styleChanges.length > 0) {
            changedProperties.push(...styleChanges);
            changeType = 'style_changed';
            stats.styleChanges++;
        }

        // Compare content
        const contentChanges = compareContent(baseNode, actNode);
        if (contentChanges.length > 0) {
            changedProperties.push(...contentChanges);
            changeType = 'content_changed';
            stats.contentChanges++;
        }

        // If multiple types of changes, prioritize style changes
        if (styleChanges.length > 0) {
            changeType = 'style_changed';
        }

        if (changedProperties.length > 0 && changeType) {
            changes.push({
                id: generateId(),
                type: changeType,
                xpath,
                baselineNode: baseNode,
                actualNode: actNode,
                changedProperties,
                affectedVisualRegions: [
                    createRegionFromNode(baseNode),
                    createRegionFromNode(actNode),
                ],
            });
        }
    }

    // Put root structural/style/content/resize mutations ahead of pure cascading ΔY shifts
    // so All Changes immediately surfaces root causes above shifted descendants.
    changes.sort((a, b) => {
        const aCascade = getPureVerticalShift(a) !== null ? 1 : 0;
        const bCascade = getPureVerticalShift(b) !== null ? 1 : 0;
        return aCascade - bCascade;
    });

    stats.totalChanges = changes.length;

    // Group changes into logical issues
    const issues = groupChangesIntoIssues(changes);

    return { changes, issues, stats };
}

/**
 * Groups related changes into logical issues for better understanding
 */
export function groupChangesIntoIssues(changes: DOMChange[]): LogicalIssue[] {
    const issues: LogicalIssue[] = [];
    const processedChangeIds = new Set<string>();

    // Group by changed CSS property
    const propertyGroups = new Map<string, DOMChange[]>();

    for (const change of changes) {
        if (change.type === 'style_changed' && change.changedProperties) {
            for (const prop of change.changedProperties) {
                if (prop.property.startsWith('rect.')) continue;
                const key = prop.property;
                if (!propertyGroups.has(key)) {
                    propertyGroups.set(key, []);
                }
                propertyGroups.get(key)!.push(change);
            }
        }
    }

    // Create issues for property groups with multiple changes
    for (const [property, groupChanges] of propertyGroups) {
        if (groupChanges.length >= 2) {
            const uniqueChanges = groupChanges.filter(c => !processedChangeIds.has(c.id));
            if (uniqueChanges.length >= 2) {
                const allRegions: AffectedRegion[] = [];
                for (const c of uniqueChanges) {
                    allRegions.push(...c.affectedVisualRegions);
                    processedChangeIds.add(c.id);
                }

                issues.push({
                    id: generateId(),
                    rootCause: `Multiple elements have changed "${property}"`,
                    description: `${uniqueChanges.length} elements have different "${property}" values`,
                    affectedChanges: uniqueChanges,
                    visualRegions: allRegions,
                    severity: determineSeverity(property),
                });
            }
        }
    }

    // Collapse uniform cascading vertical shifts (ΔY within ±2px) into low-severity groups
    // so an inserted/resized top banner does not bury real style or size bugs below.
    const cascadeClusters: Array<{ leadDelta: number; items: DOMChange[] }> = [];
    for (const change of changes) {
        if (processedChangeIds.has(change.id)) continue;
        const deltaY = getPureVerticalShift(change);
        if (deltaY === null) continue;
        const cluster = cascadeClusters.find((c) => Math.abs(c.leadDelta - deltaY) <= 2);
        if (cluster) {
            cluster.items.push(change);
        } else {
            cascadeClusters.push({ leadDelta: deltaY, items: [change] });
        }
    }
    for (const cluster of cascadeClusters) {
        if (cluster.items.length < 2) continue;
        const allRegions: AffectedRegion[] = [];
        for (const c of cluster.items) {
            allRegions.push(...c.affectedVisualRegions);
            processedChangeIds.add(c.id);
        }
        const sign = cluster.leadDelta > 0 ? '+' : '';
        issues.push({
            id: generateId(),
            rootCause: `${cluster.items.length} elements moved or resized (cascading ΔY ${sign}${cluster.leadDelta}px)`,
            description: `Uniform vertical shift (${sign}${cluster.leadDelta}px) across ${cluster.items.length} elements caused by a layout change above`,
            affectedChanges: cluster.items,
            visualRegions: allRegions,
            severity: 'low',
        });
    }

    // Aggregate the remaining structural / geometry / content changes so the panel
    // doesn't repeat one near-identical card per element (e.g. 12x "New element added: div").
    // Added/removed are bucketed by tag name; geometry/content by kind.
    const buckets = new Map<string, DOMChange[]>();
    for (const change of changes) {
        if (processedChangeIds.has(change.id)) continue;
        let key: string | null = null;
        if (change.type === 'added') key = `added:${change.actualNode?.tagName || 'element'}`;
        else if (change.type === 'removed') key = `removed:${change.baselineNode?.tagName || 'element'}`;
        else if (change.type === 'geometry_changed') key = 'geometry';
        else if (change.type === 'content_changed') key = 'content';
        if (!key) continue;
        if (!buckets.has(key)) buckets.set(key, []);
        buckets.get(key)!.push(change);
    }
    for (const [key, bucketChanges] of buckets) {
        if (bucketChanges.length < 2) continue; // singletons handled individually below
        const allRegions: AffectedRegion[] = [];
        for (const c of bucketChanges) {
            allRegions.push(...c.affectedVisualRegions);
            processedChangeIds.add(c.id);
        }
        const n = bucketChanges.length;
        let rootCause: string;
        let description: string;
        if (key.startsWith('added:')) {
            const tag = key.slice(6);
            rootCause = `${n} elements added (${tag})`;
            description = `${n} <${tag}> elements were added to the page`;
        } else if (key.startsWith('removed:')) {
            const tag = key.slice(8);
            rootCause = `${n} elements removed (${tag})`;
            description = `${n} <${tag}> elements were removed from the page`;
        } else if (key === 'geometry') {
            rootCause = `${n} elements moved or resized`;
            description = `${n} elements changed position or size`;
        } else {
            rootCause = `${n} text changes`;
            description = `Text content changed in ${n} elements`;
        }
        issues.push({
            id: generateId(),
            rootCause,
            description,
            affectedChanges: bucketChanges,
            visualRegions: allRegions,
            severity: getChangeSeverity(bucketChanges[0]),
        });
    }

    // Create individual issues for remaining (singleton) changes
    for (const change of changes) {
        if (!processedChangeIds.has(change.id)) {
            issues.push({
                id: generateId(),
                rootCause: getRootCauseDescription(change),
                description: getChangeDescription(change),
                affectedChanges: [change],
                visualRegions: change.affectedVisualRegions,
                severity: getChangeSeverity(change),
            });
            processedChangeIds.add(change.id);
        }
    }

    // Sort by severity
    issues.sort((a, b) => {
        const severityOrder = { high: 0, medium: 1, low: 2 };
        return severityOrder[a.severity] - severityOrder[b.severity];
    });

    return issues;
}

/**
 * Determines severity based on the property that changed
 */
function determineSeverity(property: string): IssueSeverity {
    const highSeverity = ['display', 'visibility', 'position', 'width', 'height'];
    const mediumSeverity = ['margin', 'padding', 'font-size', 'color', 'background-color'];

    if (highSeverity.some(p => property.includes(p))) return 'high';
    if (mediumSeverity.some(p => property.includes(p))) return 'medium';
    return 'low';
}

/**
 * Gets the severity of a single change
 */
function getChangeSeverity(change: DOMChange): IssueSeverity {
    switch (change.type) {
        case 'added':
        case 'removed':
            return 'high';
        case 'style_changed':
            if (change.changedProperties?.some(p =>
                ['display', 'visibility', 'position'].includes(p.property)
            )) {
                return 'high';
            }
            return 'medium';
        case 'geometry_changed':
            return 'medium';
        case 'content_changed':
            return 'low';
        default:
            return 'low';
    }
}

/**
 * Gets a human-readable root cause description
 */
function getRootCauseDescription(change: DOMChange): string {
    switch (change.type) {
        case 'added':
            return `New element added: ${change.actualNode?.tagName}`;
        case 'removed':
            return `Element removed: ${change.baselineNode?.tagName}`;
        case 'style_changed': {
            const styleProp = change.changedProperties?.find((p) => !p.property.startsWith('rect.'))?.property
                || change.changedProperties?.[0]?.property
                || 'style';
            return `Style changed: ${styleProp}`;
        }
        case 'geometry_changed':
            return 'Element position or size changed';
        case 'content_changed':
            return 'Text content changed';
        default:
            return 'Unknown change';
    }
}

/**
 * Gets a detailed change description
 */
function getChangeDescription(change: DOMChange): string {
    switch (change.type) {
        case 'added':
            return `A new ${change.actualNode?.tagName || 'element'} was added to the page`;
        case 'removed':
            return `The ${change.baselineNode?.tagName || 'element'} was removed from the page`;
        case 'style_changed':
            if (change.changedProperties?.length === 1) {
                const p = change.changedProperties[0];
                return `${p.property} changed from "${p.baselineValue}" to "${p.actualValue}"`;
            }
            return `${change.changedProperties?.length || 0} style properties changed`;
        case 'geometry_changed':
            return 'Element bounds (position/size) have changed';
        case 'content_changed':
            return 'Text content has been modified';
        default:
            return 'Element has changed';
    }
}

/**
 * Finds a node by coordinates in the DOM tree
 */
export function findNodeAtPoint(
    root: DOMNode,
    x: number,
    y: number
): DOMNode | null {
    let result: DOMNode | null = null;
    let smallestArea = Infinity;

    function traverse(node: DOMNode) {
        const { rect } = node;
        if (
            x >= rect.x &&
            x <= rect.x + rect.width &&
            y >= rect.y &&
            y <= rect.y + rect.height
        ) {
            const area = rect.width * rect.height;
            if (area < smallestArea) {
                smallestArea = area;
                result = node;
            }

            // Check children for more specific match
            for (const child of node.children || []) {
                traverse(child);
            }
        }
    }

    traverse(root);
    return result;
}

/**
 * Builds a breadcrumb path for a node
 */
export function getNodeBreadcrumb(node: DOMNode, root: DOMNode): string[] {
    const breadcrumb: string[] = [];

    function findPath(current: DOMNode, target: DOMNode, path: string[]): boolean {
        const label = current.tagName.toLowerCase() +
            (current.attributes?.id ? `#${current.attributes.id}` : '') +
            (current.attributes?.class ? `.${current.attributes.class.split(' ')[0]}` : '');

        path.push(label);

        if (current === target) {
            return true;
        }

        for (const child of current.children || []) {
            if (findPath(child, target, path)) {
                return true;
            }
        }

        path.pop();
        return false;
    }

    findPath(root, node, breadcrumb);
    return breadcrumb;
}
