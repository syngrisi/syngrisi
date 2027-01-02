import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diffDOMTrees } from './domDiff';
import type { DOMNode } from '@shared/interfaces/IRCA';

const makeNode = (computedStyles: Record<string, string>): DOMNode => ({
    tagName: 'div',
    attributes: { class: 'card' },
    rect: { x: 10, y: 20, width: 320, height: 120 },
    computedStyles,
    children: [],
});

test('diffDOMTrees detects camelCase style keys from PlaywrightDriver.collectDomDump and normalizes property names to kebab-case', () => {
    const baseline = makeNode({
        fontFamily: 'Arial, Helvetica, sans-serif',
        backgroundColor: 'rgb(255, 255, 255)',
        marginTop: '12px',
    });
    const actual = makeNode({
        fontFamily: '"Times New Roman", Georgia, serif',
        backgroundColor: 'rgb(248, 250, 252)',
        marginTop: '24px',
    });

    const diff = diffDOMTrees(baseline, actual);
    assert.equal(diff.stats.styleChanges, 1);
    const props = diff.changes[0]?.changedProperties?.map((p) => p.property) ?? [];
    assert.deepEqual(props, ['margin-top', 'background-color', 'font-family']);
});

test('diffDOMTrees remains compatible with kebab-case computedStyles keys', () => {
    const baseline = makeNode({ 'font-family': 'Inter, sans-serif' });
    const actual = makeNode({ 'font-family': 'Georgia, serif' });

    const diff = diffDOMTrees(baseline, actual);
    assert.equal(diff.changes.length, 1);
    assert.equal(diff.changes[0]?.changedProperties?.[0]?.property, 'font-family');
});

test('diffDOMTrees collapses uniform cascading ΔY shifts into one low-severity issue behind root mutations', () => {
    const makeSection = (idx: number, y: number): DOMNode => ({
        tagName: 'section',
        attributes: { id: `row-${idx}` },
        rect: { x: 24, y, width: 600, height: 32 },
        computedStyles: {},
        children: [],
    });

    const baseline: DOMNode = {
        tagName: 'body',
        attributes: {},
        rect: { x: 0, y: 0, width: 800, height: 900 },
        computedStyles: {},
        children: [
            ...Array.from({ length: 14 }, (_, i) => makeSection(i, 40 + i * 40)),
            {
                tagName: 'button',
                attributes: { id: 'pay-btn' },
                rect: { x: 24, y: 640, width: 320, height: 44 },
                computedStyles: { width: '320px' },
                children: [],
            },
        ],
    };

    const actual: DOMNode = {
        tagName: 'body',
        attributes: {},
        rect: { x: 0, y: 0, width: 800, height: 948 },
        computedStyles: {},
        children: [
            {
                tagName: 'div',
                attributes: { id: 'promo-banner' },
                rect: { x: 0, y: 0, width: 800, height: 48 },
                computedStyles: {},
                children: [],
            },
            ...Array.from({ length: 14 }, (_, i) => makeSection(i, 88 + i * 40)),
            {
                tagName: 'button',
                attributes: { id: 'pay-btn' },
                rect: { x: 24, y: 688, width: 68, height: 44 },
                computedStyles: { width: '68px' },
                children: [],
            },
        ],
    };

    const diff = diffDOMTrees(baseline, actual);

    // Root mutations (#promo-banner added, body height, #pay-btn width) appear before the 14 ΔY shifts
    assert.ok(diff.changes[0]?.xpath.includes('promo-banner') || diff.changes[1]?.xpath.includes('promo-banner'));
    const payIdx = diff.changes.findIndex((c) => c.xpath.includes('pay-btn'));
    const firstRowIdx = diff.changes.findIndex((c) => c.xpath.includes('row-0'));
    assert.ok(payIdx >= 0 && payIdx < firstRowIdx, `Expected #pay-btn (${payIdx}) before cascading row-0 (${firstRowIdx})`);

    // The 14 uniform +48px shifts are collapsed into a single low-severity issue at the bottom
    const cascadeIssue = diff.issues.find((i) => i.rootCause.includes('cascading ΔY +48px'));
    assert.ok(cascadeIssue, 'Expected collapsed cascading ΔY +48px issue');
    assert.equal(cascadeIssue?.severity, 'low');
    assert.equal(cascadeIssue?.affectedChanges.length, 14);

    // Both #promo-banner and #pay-btn rank above the low-severity cascading shift
    const cascadeIssueIdx = diff.issues.indexOf(cascadeIssue!);
    const bannerIssueIdx = diff.issues.findIndex((i) => i.affectedChanges.some((c) => c.xpath.includes('promo-banner')));
    const payIssueIdx = diff.issues.findIndex((i) => i.affectedChanges.some((c) => c.xpath.includes('pay-btn')));
    assert.ok(bannerIssueIdx >= 0 && bannerIssueIdx < cascadeIssueIdx);
    assert.ok(payIssueIdx >= 0 && payIssueIdx < cascadeIssueIdx);
    assert.equal(diff.issues[payIssueIdx]?.rootCause, 'Style changed: width');
});
