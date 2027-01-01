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
