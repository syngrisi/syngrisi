const assert = require('node:assert/strict')
const { join } = require('node:path')
const { pathToFileURL } = require('node:url')
const { chromium } = require('playwright')
const { PNG } = require('pngjs')

function sample(width, color) {
    const image = new PNG({ width, height: 2 })
    image.data.fill(255)
    image.data[0] = color
    return { name: 'sample.png', mimeType: 'image/png', buffer: PNG.sync.write(image) }
}

async function verify(browser, width) {
    const page = await browser.newPage({ viewport: { width, height: 880 }, offline: true })
    const errors = []
    page.setDefaultTimeout(5000)
    page.on('pageerror', error => errors.push(error.message))
    page.on('request', request => {
        if (!request.url().startsWith('file:')) errors.push(request.url())
    })
    const fits = async () => assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await page.goto(pathToFileURL(join(__dirname, 'try.html')).href)
    await page.click('#reveal')
    await page.click('nav button:nth-child(2)')
    await page.click('nav button:last-child')
    assert.match(await page.innerText('#answer'), /all three/)
    const inputs = page.locator('input[type=file]')
    await inputs.first().setInputFiles(sample(2, 3))
    for (const [size, color, text] of [[2, 4, '1 of 4'], [2, 3, 'images match'], [3, 3, 'sizes differ']]) {
        await inputs.last().setInputFiles(sample(size, color))
        await page.locator('#report').filter({ hasText: text }).waitFor()
    }
    await page.click('#clear')
    assert.equal(await page.innerText('#report'), '')
    await page.click('a[href="#setup"]')
    assert(await page.locator('#setup').evaluate(element => element.open))
    await fits()
    await page.click('.intro a[href="review.html"]')
    await page.click('#related-toggle')
    const related = page.locator('#related-list button')
    assert.equal(await related.count(), 2)
    await related.first().click()
    assert(page.url().endsWith('#checkout-tablet'))
    await page.reload()
    assert.match(await page.innerText('#check-meta'), /Tablet/)
    await page.click('#defect')
    await page.click('#undo')
    await page.click('#accept')
    await page.click('#cancel')
    assert.equal(await page.innerText('#count'), '12 of 12 remaining')
    await page.click('#accept')
    await page.click('#confirm-accept')
    assert.equal(await page.innerText('#count'), '11 of 12 remaining')
    await fits()
    for (let i = 0; i < 11; i++) await page.click('#defect')
    assert.equal(await page.innerText('#count'), 'All 12 reviewed')
    await page.click('#undo')
    assert.equal(await page.innerText('#count'), '1 of 12 remaining')
    assert.deepEqual(errors, [])
    await page.close()
}

async function main() {
    const browser = await chromium.launch()
    try {
        for (const width of [1280, 390, 320]) await verify(browser, width)
    } finally {
        await browser.close()
    }
}

main().catch(error => { console.error(error); process.exitCode = 1 })
