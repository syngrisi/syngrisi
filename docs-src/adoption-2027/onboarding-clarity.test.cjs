'use strict'

const assert = require('node:assert/strict')
const fs = require('node:fs')
const { createRequire } = require('node:module')
const path = require('node:path')
const { after, describe, it } = require('node:test')
const { pathToFileURL } = require('node:url')

function resolvePlaywright() {
    try {
        return require('playwright')
    } catch {
        const qsRequire = createRequire(path.resolve(__dirname, '../../quick-start/package.json'))
        return qsRequire('playwright')
    }
}

const { chromium } = resolvePlaywright()
const REPO_ROOT = path.resolve(__dirname, '../..')
const README_PATH = path.join(REPO_ROOT, 'README.md')
const TRY_HTML_PATH = path.join(__dirname, 'try.html')
const REVIEW_HTML_PATH = path.join(__dirname, 'review.html')
const QUICK_START_README_PATH = path.join(REPO_ROOT, 'quick-start/README.md')

function githubSlug(heading) {
    return heading
        .trim()
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s-]/gu, '')
        .replace(/\s/g, '-')
}

describe('Goal #8 Check 3: zero-hint discoverability of demo entry and install path', () => {
    let browser

    after(async () => {
        if (browser) await browser.close()
    })

    it('README.md exposes above-video demo entry, valid anchors/links, and CI-safe Playwright status check', () => {
        const readme = fs.readFileSync(README_PATH, 'utf8')
        const quickStartReadme = fs.readFileSync(QUICK_START_README_PATH, 'utf8')

        // 1. Value proposition and zero-install demo links appear BEFORE the video section.
        const pitchIdx = readme.indexOf('Three failed checks. One missing checkout button.')
        const tryIdx = readme.indexOf('(docs-src/adoption-2027/try.html)')
        const reviewIdx = readme.indexOf('(docs-src/adoption-2027/review.html)')
        const localQsIdx = readme.indexOf('(quick-start/README.md)')
        const serverAnchorIdx = readme.indexOf('(#-quick-start)')
        const videoIdx = readme.indexOf('## 🎬 Demo')

        assert.ok(pitchIdx > 0, 'README must contain the 10-second checkout value proposition')
        assert.ok(tryIdx > pitchIdx && tryIdx < videoIdx, 'try.html link must appear above the video section')
        assert.ok(reviewIdx > pitchIdx && reviewIdx < videoIdx, 'review.html link must appear above the video section')
        assert.ok(localQsIdx > pitchIdx && localQsIdx < videoIdx, 'quick-start/README.md link must appear above the video section')
        assert.ok(serverAnchorIdx > pitchIdx && serverAnchorIdx < videoIdx, '#-quick-start link must appear above the video section')

        // 2. Verify #-quick-start matches the GitHub heading slug for "## 🚀 Quick Start".
        const headings = [...readme.matchAll(/^#{1,6}\s+(.+)$/gm)].map(m => '#' + githubSlug(m[1]))
        assert.ok(headings.includes('#-quick-start'), `Expected #-quick-start among README headings: ${headings.slice(0, 12).join(', ')}`)

        // 3. Verify all relative markdown file links in README.md resolve to existing repo files.
        const linkRe = /\]\((?!https?:\/\/|mailto:|#)([^)#]+)(?:#[^)]*)?\)/g
        for (const match of readme.matchAll(linkRe)) {
            const rel = match[1].trim()
            const target = path.resolve(REPO_ROOT, rel)
            assert.ok(fs.existsSync(target), `Broken relative link in README.md: ${rel}`)
        }

        // 4. Verify Playwright snippet in README.md asserts ['passed'] and closes session in finally.
        assert.match(readme, /expect\(\[result\.status\]\.flat\(\).*toEqual\(\['passed'\]\)/)
        assert.match(readme, /finally\s*\{\s*await driver\.stopTestSession\(\);/s)

        // 5. Verify quick-start/README.md documents both zero-install npx/checkout run and standalone 0.1.2 package install.
        assert.match(quickStartReadme, /npx @syngrisi\/quick-start/)
        assert.match(quickStartReadme, /quick-start\/syngrisi/)
        assert.match(quickStartReadme, /syngrisi-quick-start-0\.1\.2\.tgz/)
    })

    it('try.html and review.html expose demo entry and setup path above the fold with keyboard navigation on desktop and mobile', async () => {
        browser = await chromium.launch({
            headless: true,
            executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
        })

        for (const viewport of [
            { width: 1440, height: 900, label: 'desktop' },
            { width: 390, height: 844, label: 'mobile' },
        ]) {
            const page = await browser.newPage({ viewport: { width: viewport.width, height: viewport.height } })
            const errors = []
            page.on('pageerror', err => errors.push(err.message))
            page.on('request', req => {
                if (!req.url().startsWith('file:')) errors.push(`Unexpected network request: ${req.url()}`)
            })

            try {
                await page.goto(pathToFileURL(TRY_HTML_PATH).href)

                // Above-the-fold check without scrolling or hints.
                const fold = await page.evaluate(() => {
                    const vh = window.innerHeight
                    const vw = window.innerWidth
                    const checkEl = (sel) => {
                        const el = document.querySelector(sel)
                        if (!el) return null
                        const r = el.getBoundingClientRect()
                        const style = getComputedStyle(el)
                        const visible = style.display !== 'none' && style.visibility !== 'hidden' && r.width > 0 && r.height > 0
                        return {
                            visible,
                            aboveFold: visible && r.top >= 0 && r.bottom <= vh,
                            width: r.width,
                            height: r.height,
                            text: (el.innerText || el.textContent || '').trim(),
                        }
                    }
                    return {
                        noHorizontalOverflow: document.documentElement.scrollWidth <= vw,
                        headline: checkEl('h1'),
                        compareCta: checkEl('.actions a[href="#compare"]'),
                        reviewCta: checkEl('.actions a[href="review.html"]'),
                        quickStartHeaderLink: checkEl('header a[href="#setup"]'),
                        interactiveViewer: checkEl('.viewer'),
                    }
                })

                assert.equal(fold.noHorizontalOverflow, true, `[${viewport.label}] horizontal overflow detected`)
                assert.ok(fold.headline?.aboveFold, `[${viewport.label}] headline must be above the fold`)
                assert.match(fold.headline.text, /Three failed checks/i)
                assert.ok(fold.compareCta?.aboveFold, `[${viewport.label}] Compare CTA must be above the fold`)
                assert.ok(fold.reviewCta?.aboveFold, `[${viewport.label}] Try review CTA must be above the fold`)
                assert.ok(fold.quickStartHeaderLink?.aboveFold, `[${viewport.label}] Quick start header link must be above the fold`)
                assert.ok(fold.interactiveViewer && fold.interactiveViewer.visible, `[${viewport.label}] interactive viewer must be visible`)

                // Keyboard Tab reachability from top of document reaches Quick start ↗ and demo CTAs within 6 tabs.
                const visitedHrefs = []
                for (let i = 0; i < 6; i += 1) {
                    await page.keyboard.press('Tab')
                    const activeHref = await page.evaluate(() => document.activeElement?.getAttribute('href') || document.activeElement?.id || '')
                    visitedHrefs.push(activeHref)
                }
                assert.ok(visitedHrefs.includes('#setup'), `[${viewport.label}] Tab navigation must reach #setup link within 6 tabs (got ${visitedHrefs.join(', ')})`)
                assert.ok(
                    visitedHrefs.includes('#compare') || visitedHrefs.includes('review.html'),
                    `[${viewport.label}] Tab navigation must reach demo CTA within 6 tabs (got ${visitedHrefs.join(', ')})`,
                )

                // Clicking Quick start ↗ opens #setup with both zero-DB local Quick Start and team server commands.
                await page.click('header a[href="#setup"]')
                const setupDetails = await page.evaluate(() => {
                    const details = document.querySelector('#setup')
                    return {
                        open: Boolean(details?.open),
                        codes: Array.from(details.querySelectorAll('code')).map(c => c.textContent.trim()),
                        hrefs: Array.from(details.querySelectorAll('a')).map(a => a.getAttribute('href')),
                    }
                })
                assert.equal(setupDetails.open, true)
                assert.ok(setupDetails.codes.some(c => c.includes('./quick-start/syngrisi')), 'Expected zero-DB ./quick-start/syngrisi command in #setup')
                assert.ok(setupDetails.codes.some(c => c.includes('yarn create sy')), 'Expected team starter command yarn create sy in #setup')

                for (const href of setupDetails.hrefs) {
                    const resolved = path.resolve(path.dirname(TRY_HTML_PATH), href.split('#')[0])
                    assert.ok(fs.statSync(resolved).isFile(), `Broken link in try.html #setup: ${href}`)
                }

                // Follow demo CTA to review.html and verify back-link to try.html and zero errors.
                await page.click('.actions a[href="review.html"]')
                await page.waitForSelector('#check-title')
                const reviewBackHref = await page.getAttribute('header a[href="try.html"]', 'href')
                assert.equal(reviewBackHref, 'try.html')
                assert.deepEqual(errors, [], `[${viewport.label}] unexpected errors: ${errors.join('; ')}`)
            } finally {
                await page.close()
            }
        }
    })
})
