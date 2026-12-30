// Match legacy strict writes and omit empty plain objects in mixed metadata.
export function minimizeMetadata(value: unknown, inArray = false): unknown {
    if (Array.isArray(value)) return value.map(item => minimizeMetadata(item, true));
    if (!value || Object.getPrototypeOf(value) !== Object.prototype) return value;
    const entries = Object.entries(value).flatMap(([key, field]) => {
        if (key === '__proto__' || key === 'constructor' || key === 'prototype') return [];
        const result = minimizeMetadata(field);
        return result === undefined ? [] : [[key, result]];
    });
    return entries.length || inArray ? Object.fromEntries(entries) : undefined;
}
