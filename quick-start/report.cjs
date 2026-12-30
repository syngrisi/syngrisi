const fs = require('node:fs')
const { createHash, randomUUID } = require('node:crypto')
const { resolve, join } = require('node:path')
const { PNG } = require('pngjs')
const { decode, digest } = require('./local.cjs')

const statuses = {
    new: 'Baseline needed',
    passed: 'Passed',
    failed: 'Visual change',
    approved: 'Approved',
}

function escapeHtml(value) {
    const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
    return String(value).replace(/[&<>"']/g, character => entities[character])
}

function comparePixels(baseline, current) {
    if (baseline.width !== current.width || baseline.height !== current.height) return null

    const diff = new PNG({ width: current.width, height: current.height })
    let changed = 0
    for (let offset = 0; offset < current.data.length; offset += 4) {
        if (baseline.data.readUInt32BE(offset) !== current.data.readUInt32BE(offset)) {
            diff.data.writeUInt32BE(0xc51954ff, offset)
            changed++
        } else {
            const lightness = (current.data[offset] + current.data[offset + 1] + current.data[offset + 2]) / 3
            const shade = 255 - (255 - lightness) * current.data[offset + 3] / 255 * 0.22
            diff.data.fill(shade, offset, offset + 3)
            diff.data[offset + 3] = 255
        }
    }
    return { changed, png: PNG.sync.write(diff) }
}

function screenshot(label, png, caption, placeholder, width) {
    const preview = png
        ? `<img src="data:image/png;base64,${png.toString('base64')}" width="${width}" alt="${label} screenshot">`
        : `<p class="placeholder">${escapeHtml(placeholder)}</p>`
    return `<figure>
        <figcaption><h2>${label}</h2><span>${escapeHtml(caption)}</span></figcaption>
        <div class="preview">${preview}</div>
    </figure>`
}

const style = `
:root { color-scheme: light; --ink: #192238; --muted: #536078; --edge: #d9e0eb; --accent: #3949aa }
* { box-sizing: border-box }
body { margin: 0; color: var(--ink); background: #f2f5fb; font: 16px/1.5 system-ui, sans-serif }
header { background: #171f36; color: #fff }
header > div, main { width: min(100% - 32px, 1440px); margin: auto }
header > div { min-height: 56px; display: flex; align-items: center; gap: 12px; font-weight: 650 }
.mark { width: 16px; height: 16px; border: 2px solid #afbbff; border-radius: 4px; box-shadow: inset 0 0 0 3px #171f36; background: #afbbff }
main { padding: 40px 0 56px }
.summary { margin-bottom: 26px }
.eyebrow { color: var(--muted); margin: 0 0 6px; font-size: .8rem; font-weight: 700; letter-spacing: .07em; text-transform: uppercase }
h1 { font-size: clamp(1.8rem, 4vw, 3.1rem); line-height: 1.1; margin: 0 0 14px; overflow-wrap: anywhere }
.details { display: flex; align-items: center; flex-wrap: wrap; gap: 10px 16px; color: var(--muted); font-size: .92rem }
.status { display: inline-block; border-radius: 999px; padding: 3px 10px; font-weight: 650; color: #3b3b8f; background: #e4e7ff }
.status[data-status="failed"] { color: #931437; background: #fbe1e9 }
.status[data-status="passed"], .status[data-status="approved"] { color: #135c43; background: #dbf3e9 }
.screenshots { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; align-items: stretch }
figure, .box { background: #fff; border: 1px solid var(--edge); border-radius: 12px; margin: 0; overflow: hidden }
figure { display: flex; flex-direction: column }
figcaption { padding: 14px 16px; border-bottom: 1px solid var(--edge) }
h2 { font-size: 1rem; margin: 0 }
figcaption span { font-size: .83rem; color: var(--muted) }
.preview { flex: 1; display: grid; place-items: start center; padding: 12px; background: #e9edf4; min-height: 160px }
img { display: block; max-width: 100%; height: auto; background: #fff }
.placeholder { place-self: center; color: var(--muted); margin: 0; text-align: center; font-size: .92rem }
.box { margin-top: 16px; padding: 16px }
.box p, .box ul { margin: 8px 0 0; overflow-wrap: anywhere }
.box ul { padding-left: 20px }
.box li + li { margin-top: 6px }
button { margin-top: 12px; border: 0; border-radius: 8px; background: var(--accent); color: #fff; padding: 8px 14px; font: inherit; font-weight: 650; cursor: pointer }
button:focus-visible { outline: 2px solid var(--ink); outline-offset: 3px }
button:disabled { opacity: .65; cursor: default }
code { color: var(--ink); background: #edf0f7; padding: 2px 4px; border-radius: 4px; font-size: .88em }
#approval-message:empty { margin: 0 }
#approval-message[data-error="true"] { color: #931437 }
@media (max-width: 720px) {
    main { padding-top: 28px }
    .screenshots { grid-template-columns: minmax(0, 1fr) }
}
`

const approvalScript = `
const button = document.querySelector('#approve')
const message = document.querySelector('#approval-message')
button.addEventListener('click', async () => {
    button.disabled = true
    message.dataset.error = 'false'
    message.textContent = 'Approving…'
    try {
        const response = await fetch(button.dataset.path, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: '{}',
            redirect: 'error',
        })
        const result = await response.json().catch(() => ({}))
        if (!response.ok || result.status !== 'approved') {
            throw Error(result.error || result.message || 'Approval failed. Try again.')
        }
        const status = document.querySelector('.status')
        status.dataset.status = 'approved'
        status.textContent = 'Approved'
        button.hidden = true
        message.textContent = 'This screenshot is now the baseline.'
    } catch (error) {
        message.dataset.error = 'true'
        message.textContent = error.message
        button.disabled = false
    }
})
`

function renderReport({ name, png, metadata = {} }, result, approvalPath) {
    const current = decode(png)
    const baseline = result.baselinePng && decode(result.baselinePng)
    const diff = baseline && comparePixels(baseline, current)
    const dimensions = image => `${image.width} × ${image.height} px`
    const findings = result.findings ?? []
    const canApprove = result.status === 'new' || result.status === 'failed'
    if (approvalPath && !/^\/?[a-zA-Z0-9._~][a-zA-Z0-9._~/-]*$/.test(approvalPath)) {
        throw Error('Expected a relative approval path')
    }
    const interactive = canApprove && Boolean(approvalPath)
    const scriptHash = createHash('sha256').update(approvalScript).digest('base64')
    const scriptSource = interactive ? `'sha256-${scriptHash}'` : "'none'"
    const connectSource = interactive ? "'self'" : "'none'"
    const displayMetadata = [metadata.browserName, metadata.browserVersion, metadata.os]
        .filter(value => typeof value === 'string' && value.trim())
        .map(escapeHtml)
        .join(' · ')
    const approvalToken = result.approvalId ?? digest(png)
    if (canApprove && !interactive && !/^[a-f0-9-]+$/.test(approvalToken)) {
        throw Error('Invalid report approval ID')
    }
    const approval = interactive
        ? `<button type="button" id="approve" data-path="${escapeHtml(approvalPath)}">Approve as baseline</button>
           <p id="approval-message" role="status"></p>`
        : `<p>Run from the project directory to approve this screenshot.</p>
           <p><code>syngrisi approve-report ${escapeHtml(approvalToken)}</code></p>`
    const diffCaption = diff
        ? `${diff.changed.toLocaleString('en')} of ${(current.width * current.height).toLocaleString('en')} pixels changed`
        : 'Pixel comparison'

    return `<!doctype html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src ${scriptSource}; connect-src ${connectSource}; base-uri 'none'; form-action 'none'">
    <title>${escapeHtml(name)} · Syngrisi</title>
    <style>${style}</style>
</head>
<body>
    <header><div><span class="mark" aria-hidden="true"></span>Syngrisi</div></header>
    <main>
        <section class="summary" aria-label="Check summary">
            <p class="eyebrow">Visual check</p>
            <h1>${escapeHtml(name)}</h1>
            <div class="details">
                <span class="status" data-status="${escapeHtml(result.status)}">${escapeHtml(statuses[result.status] ?? result.status)}</span>
                <time datetime="${escapeHtml(result.time)}">${escapeHtml(result.time.replace('T', ' ').replace(/\.\d+Z$/, ' UTC'))}</time>
                ${displayMetadata ? `<span>${displayMetadata}</span>` : ''}
            </div>
        </section>
        <section class="screenshots" aria-label="Screenshot comparison">
            ${screenshot('Baseline', result.baselinePng, baseline ? dimensions(baseline) : 'Reference image', 'No baseline yet', baseline?.width)}
            ${screenshot('Current', png, dimensions(current), '', current.width)}
            ${screenshot('Diff', diff?.png, diffCaption, baseline ? 'Image dimensions differ' : 'Approve a baseline to compare', current.width)}
        </section>
        ${canApprove ? `<section class="box"><h2>Baseline approval</h2>${approval}</section>` : ''}
        ${findings.length ? `<section class="box"><h2>Capture findings</h2><ul>${findings.map(finding => `<li>${escapeHtml(finding.message)}</li>`).join('')}</ul></section>` : ''}
    </main>
    ${interactive ? `<script>${approvalScript}</script>` : ''}
</body>
</html>`
}

function writeReport(report, result) {
    const dir = resolve(report.root ?? process.cwd(), '.syngrisi', 'runs')
    fs.mkdirSync(dir, { recursive: true })
    if (!fs.lstatSync(dir).isDirectory()) throw Error('Expected a local runs directory')
    const path = join(dir, randomUUID() + '.html')
    fs.writeFileSync(path, renderReport(report, result), { flag: 'wx', mode: 0o600 })
    return path
}

module.exports = { renderReport, writeReport }
