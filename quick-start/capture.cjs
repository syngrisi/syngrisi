// Sample the main document immediately before asking Playwright for the screenshot.
async function capture(page, screenshotOptions = {}) {
    const browser = page.context().browser()
    const documentMetadata = await page.evaluate(() => {
        let pendingImages = 0
        let brokenImages = 0

        for (const image of document.images) {
            const hasSource = image.currentSrc || image.getAttribute('src')?.trim() ||
                image.getAttribute('srcset')?.trim()
            if (!hasSource) continue
            if (!image.complete) pendingImages += 1
            else if (image.naturalWidth === 0) brokenImages += 1
        }

        const fonts = [...document.fonts]
            .filter(face => face.status === 'loaded')
            .map(face => face.family)
        return {
            os: navigator.userAgentData?.platform || navigator.platform,
            viewport: { width: window.innerWidth, height: window.innerHeight },
            deviceScaleFactor: window.devicePixelRatio,
            locale: navigator.language,
            timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
            fonts: [...new Set(fonts)].sort(),
            fontsReady: document.fonts.status === 'loaded',
            pendingImages,
            brokenImages,
        }
    })
    const png = await page.screenshot({ ...screenshotOptions, type: 'png' })

    return {
        png,
        metadata: {
            browserName: browser?.browserType().name(),
            browserVersion: browser?.version(),
            ...documentMetadata,
        },
    }
}

module.exports = { capture }
