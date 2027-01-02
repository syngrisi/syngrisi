/* Change-similarity descriptor ("colorhist-v2").
 *
 * Turns a failed check's (baseline, actual, diff) into a 92-dim, resolution-invariant vector that
 * captures *what colours changed*, *how lightness shifted*, and *which vertical band changed* inside
 * the changed region. Two checks with the same logical change get near-identical vectors regardless
 * of viewport size, while neutral UI diffs in different vertical regions or with opposite lightness
 * transitions stay well separated.
 *
 * Pure functions here are unit-tested without any image decoding or DB. Exact parity with skimage
 * is NOT required — similarity is relative, so one fixed RGB->Lab conversion used for every check
 * is enough.
 */

export const SIG_VERSION = 'colorhist-v2';
const BINS = 6;
const L_BINS = 4;
const Y_BINS = 4;
const A_MIN = -80, A_MAX = 90;
const B_MIN = -110, B_MAX = 95;
export const SIG_DIMS = BINS * BINS * 2 + L_BINS * L_BINS + Y_BINS; // 92

// node-resemble paints changed pixels pure magenta; allow a tolerance.
export function isMagenta(r: number, g: number, b: number): boolean {
    return r > 180 && g < 120 && b > 180;
}

// sRGB (0..255) -> CIE Lab (D65). Standard conversion; consistent across all checks.
export function rgbToLab(r: number, g: number, b: number): [number, number, number] {
    const f = (c: number) => {
        c /= 255;
        return c > 0.04045 ? ((c + 0.055) / 1.055) ** 2.4 : c / 12.92;
    };
    const R = f(r), G = f(g), B = f(b);
    // sRGB -> XYZ (D65), then normalize by reference white
    let x = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047;
    let y = (R * 0.2126 + G * 0.7152 + B * 0.0722);
    let z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
    const g3 = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
    x = g3(x); y = g3(y); z = g3(z);
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

function binIndex(v: number, min: number, max: number): number {
    const idx = Math.floor(((v - min) / (max - min)) * BINS);
    return idx < 0 ? 0 : idx >= BINS ? BINS - 1 : idx;
}

// 4 lightness bands: [0..25, 25..55, 55..82, 82..100]
function lBand(l: number): number {
    if (l < 25) return 0;
    if (l < 55) return 1;
    if (l < 82) return 2;
    return 3;
}

type Raw = { data: Uint8Array | Buffer; width: number; height: number; channels: number };

// Nearest-neighbour sample of `src` at the diff grid coordinate (sx,sy in diff space).
function sampleRGB(src: Raw, sx: number, sy: number, dw: number, dh: number): [number, number, number] {
    const x = Math.min(src.width - 1, Math.floor((sx / dw) * src.width));
    const y = Math.min(src.height - 1, Math.floor((sy / dh) * src.height));
    const i = (y * src.width + x) * src.channels;
    return [src.data[i], src.data[i + 1], src.data[i + 2]];
}

/**
 * Build the 92-dim descriptor from raw RGB(A) buffers. `diff` defines the canvas; `baseline` and
 * `actual` are sampled at the matching (normalized) coordinate so different-sized images line up.
 */
export function changeVectorFromRaw(diff: Raw, baseline: Raw, actual: Raw): number[] {
    const { width: w, height: h, channels: dc } = diff;
    const histBase = new Float64Array(BINS * BINS);
    const histAct = new Float64Array(BINS * BINS);
    const histL = new Float64Array(L_BINS * L_BINS);
    const yBand = new Float64Array(Y_BINS);
    let n = 0;
    for (let y = 0; y < h; y++) {
        let rowN = 0;
        for (let x = 0; x < w; x++) {
            const di = (y * w + x) * dc;
            if (!isMagenta(diff.data[di], diff.data[di + 1], diff.data[di + 2])) continue;
            const [br, bg, bb] = sampleRGB(baseline, x, y, w, h);
            const [ar, ag, ab] = sampleRGB(actual, x, y, w, h);
            const [bl, ba, bbb] = rgbToLab(br, bg, bb);
            const [al, aa, abb] = rgbToLab(ar, ag, ab);
            histBase[binIndex(ba, A_MIN, A_MAX) * BINS + binIndex(bbb, B_MIN, B_MAX)]++;
            histAct[binIndex(aa, A_MIN, A_MAX) * BINS + binIndex(abb, B_MIN, B_MAX)]++;
            histL[lBand(bl) * L_BINS + lBand(al)]++;
            rowN++;
            n++;
        }
        if (rowN > 0) {
            // Distribute each pixel row proportionally across overlapped vertical bands [0..4]
            // so even heights not divisible by 4 remain strictly resolution-invariant.
            const y0 = (y / h) * Y_BINS;
            const y1 = ((y + 1) / h) * Y_BINS;
            const rowSpan = y1 - y0;
            for (let b = 0; b < Y_BINS; b++) {
                const overlap = Math.min(y1, b + 1) - Math.max(y0, b);
                if (overlap > 0) yBand[b] += rowN * (overlap / rowSpan);
            }
        }
    }
    if (n === 0) return new Array(SIG_DIMS).fill(0);
    const out: number[] = [];
    for (let i = 0; i < BINS * BINS; i++) out.push((histBase[i] / n) * 0.75);
    for (let i = 0; i < BINS * BINS; i++) out.push((histAct[i] / n) * 0.75);
    for (let i = 0; i < L_BINS * L_BINS; i++) out.push((histL[i] / n) * 1.0);
    for (let b = 0; b < Y_BINS; b++) out.push((yBand[b] / n) * 0.85);
    return out;
}

export function cosineDistance(a: number[], b: number[]): number {
    let dot = 0, na = 0, nb = 0;
    for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
    if (na === 0 || nb === 0) return 1;
    return 1 - dot / (Math.sqrt(na) * Math.sqrt(nb));
}
