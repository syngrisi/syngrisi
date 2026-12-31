import { createHash } from 'node:crypto'
import log from 'loglevel'
import { LogLevelDesc } from 'loglevel'
import { errorObject, paramsGuard, prettyCheckResult, printErrorResponseBody } from './utils'
import { prepareDomDumpForTransfer } from './compression'
// @ts-ignore - package.json import for version
import { version as SDK_VERSION } from '../package.json'
import {
    BaselineParams,
    BaselineParamsSchema,
    BaselineResponse,
    CheckParams,
    CheckParamsSchema,
    CheckResponse,
    Snapshot,
    SnapshotResponse,
    SnapshotSchema,
    ApiSessionParams,
    ApiSessionParamsSchema,
    Config,
    ConfigSchema,
    SessionResponse, ConstructorParam, ErrorObject,
} from '../schemas/SyngrisiApi.schema'

// Initialize logger
log.setDefaultLevel('info')
// 0 | 4 | 2 | 1 | 3 | 5 | "trace" | "debug" | "info" | "warn" | "error" |
if (process.env.SYNGRISI_LOG_LEVEL) {
    log.setLevel(process.env.SYNGRISI_LOG_LEVEL as LogLevelDesc)
}

const isDomDataDisabled = (): boolean => {
    return process.env.SYNGRISI_DISABLE_DOM_DATA === 'true'
}

/**
 * Creates a SHA-512 hash of the input string (replaces hasha library)
 * Note: hasha library uses SHA-512 by default, so we must use SHA-512 here
 * to maintain compatibility with existing API keys stored in the database
 */
function hasha(input: string): string {
    return createHash('sha512').update(input).digest('hex')
}

/**
 * Performs an HTTP request using the native `fetch` API and returns the parsed JSON body.
 * Mimics the error shape that `got` used to throw so downstream error handling
 * (which inspects `e.response.statusCode` / `e.response.body`) keeps working unchanged.
 *
 * @throws {Error} An error with a `response` property (`statusCode`, `statusMessage`, `body`)
 *                 when the server responds with a non-2xx status code.
 */
async function requestJson(url: string, init: RequestInit): Promise<any> {
    const res = await fetch(url, init)

    const text = await res.text()
    let parsedBody: any
    if (text) {
        try {
            parsedBody = JSON.parse(text)
        } catch {
            parsedBody = text
        }
    }

    if (!res.ok) {
        const err: any = new Error(`Response code ${res.status} (${res.statusText})`)
        err.response = {
            statusCode: res.status,
            statusMessage: res.statusText,
            body: parsedBody,
        }
        throw err
    }

    return parsedBody
}

/**
 * Represents the API client for the Syngrisi visual regression testing service.
 * It provides various methods to interact with the Syngrisi service, including
 * starting and stopping test sessions, creating checks, and retrieving information
 * about baselines and snapshots.
 * @class
 * @param {Config} cfg - The configuration object for the API client.
 * @property {Config} config - The internal configuration object for the API client.
 * @example
 * ```ts
 * const clientConfig = {
 *     url: 'http://<your-domain>/',
 *     apiKey: 'your-api-key'
 * };
 * const apiClient = new SyngrisiApi(clientConfig);
 * ```
 */
class SyngrisiApi {
    private config: Config

    constructor(cfg: ConstructorParam) {
        paramsGuard(cfg, 'SyngrisiApi, constructor, cfg', ConfigSchema)
        this.config = {
            ...cfg,
            url: cfg.url.endsWith('/') ? cfg.url : `${cfg.url}/`,
            apiHash: hasha(cfg.apiKey || ''),
        }
    }

    /**
     * Returns common headers for API requests including API key and SDK version.
     * @returns {Record<string, string>} Headers object with apikey and x-syngrisi-sdk-version.
     */
    private get headers(): Record<string, string> {
        const headers: Record<string, string> = {
            'x-syngrisi-sdk-version': SDK_VERSION,
            ...(this.config.headers || {}),
        }
        if (this.config.apiKey) {
            headers.apikey = this.config.apiHash!
        }

        // Hybrid Auth: Fallback to ENV variable if not explicitly set
        if (!headers.Authorization && !headers.authorization && process.env.SYNGRISI_AUTH_TOKEN) {
            headers.Authorization = `Bearer ${process.env.SYNGRISI_AUTH_TOKEN}`
        }

        return headers
    }

    /**
     * Constructs the URL for the given item name by appending it to the API endpoint.
     * @param {string} itemName - The name of the API item to access.
     * @returns {string} The full URL for the API item.
     * @example
     * const url = apiClient.url('startSession');
     * // 'http://<your-domain>/v1/client/startSession'
     */
    private url(itemName: string) {
        return `${this.config.url}v1/client/${itemName}`
    }

    private async requestWithRetry<T>(
        requestFn: () => Promise<T>,
        methodName: string,
        errorMessage: string,
        idempotent = false
    ): Promise<T | ErrorObject> {
        const maxRetries = 3
        const retryDelayMs = 2000
        // got's default retry status list for idempotent methods.
        const retryableStatus = new Set([408, 413, 429, 500, 502, 503, 504, 521, 522, 524])

        for (let attempt = 1; attempt <= maxRetries; attempt++) {
            try {
                return await requestFn()
            } catch (e: any) {
                const is401 = e.response?.statusCode === 401
                // No `response` => network-level failure (ETIMEDOUT/ECONNRESET/EAI_AGAIN/…).
                const isTransient = idempotent
                    && (e.response === undefined || retryableStatus.has(e.response?.statusCode))
                const isLastAttempt = attempt === maxRetries

                if ((is401 || isTransient) && !isLastAttempt) {
                    log.warn(`⚠️ ${is401 ? '401' : 'transient'} error on ${methodName}, retrying in ${retryDelayMs}ms (attempt ${attempt}/${maxRetries})`)
                    await new Promise(resolve => setTimeout(resolve, retryDelayMs))
                    continue
                }

                log.error(`${errorMessage}, error: '${e.stack || e}'`)
                if (e.response) printErrorResponseBody(e)
                return errorObject(e)
            }
        }
        return errorObject(new Error('Max retries exceeded'))
    }

    /**
     * Starts a new session with the Syngrisi service using provided parameters.
     * @param {ApiSessionParams} params - Parameters for starting a new session.
     * @returns {Promise<SessionResponse>} A promise that resolves with the session data or ErrorObject.
     * @example
     * const sessionParams = {
     *     run: 'run-id',
     *     suite: 'suite-name',
     *     runident: 'run-identifier',
     *     name: 'test-name',
     *     viewport: '1200x800',
     *     browser: 'chrome',
     *     browserVersion: '113',
     *     os: 'macOS',
     *     app: 'MyProject'
     * };
     * const response  apiClient.startSession(sessionParams)
     */
    public async startSession(params: ApiSessionParams): Promise<SessionResponse | ErrorObject> {
        paramsGuard(params, 'startSession, params', ApiSessionParamsSchema)

        return this.requestWithRetry(async () => {
            const form = new FormData()
            const required = ['run', 'suite', 'runident', 'name', 'viewport', 'browser', 'browserVersion', 'os', 'app']
            // @ts-ignore
            required.forEach(param => form.append(param, String(params[param])))

            // optional
            if (params.tags) form.append('tags', JSON.stringify(params.tags))
            if (params.branch) form.append('branch', params.branch)
            if (params.commit) form.append('commit', params.commit)

            return requestJson(this.url('startSession'), {
                method: 'POST',
                body: form,
                headers: this.headers,
            }) as Promise<SessionResponse>
        }, 'startSession', '❌ Error posting start session data')
    }

    /**
     * Stops the session associated with the given test ID.
     * @param {string} testId - The unique identifier of the test session to stop.
     * @returns {Promise<SessionResponse | ErrorObject>} A promise that resolves with the session data or ErrorObject.
     * @example
     * const result = await apiClient.stopSession('<test-id>')
     */
    public async stopSession(testId: string): Promise<SessionResponse | ErrorObject> {
        return this.requestWithRetry(async () => {
            const form = new FormData()
            return requestJson(`${this.url('stopSession')}/${testId}`, {
                method: 'POST',
                body: form,
                headers: this.headers,
            }) as Promise<SessionResponse>
        }, 'stopSession', `❌ Error posting stop session data for test: '${testId}'`)
    }

    private addMessageIfCheckFailed(result: any) {
        const patchedResult = result
        // Skip if result is an error object or status is not a string
        if (patchedResult.error || typeof patchedResult.status !== 'string') {
            return patchedResult
        }
        if (patchedResult.status.includes('failed')) {
            const checkView = `'${this.config.url}?checkId=${patchedResult._id}&modalIsOpen=true'`
            patchedResult.message = `To evaluate the results of the check, follow the link: '${checkView}'`
            // basically the links is useless - backward compatibility
            patchedResult.vrsGroupLink = checkView
            patchedResult.vrsDiffLink = checkView
        }
        return patchedResult
    }

    /**
     * Performs a visual regression check by sending an image and associated parameters to the Syngrisi service.
     * If a baseline exists, it compares the image against the baseline; otherwise, it marks the image as new.
     *
     * @param {Buffer} imageBuffer - The image buffer of the screenshot for visual regression check.
     * @param {CheckParams} params - Parameters for the check which include identifiers like name, viewport, etc.
     * @returns {Promise<CheckResponse | ErrorObject>} A promise that resolves with the result of the check or ErrorObject.
     * @example
     * // Assume `imageBuffer` is a Buffer instance of a screenshot taken from the browser
     * // Syngrisi API client initialization with user provided configuration
     * const clientConfig = {
     *     url: 'http://<your-domain>/',
     *     apiKey: 'your-api-key'
     * };
     * const apiClient = new SyngrisiApi(clientConfig);
     *
     * // Starting a new test session before performing coreCheck
     * const startSessionParams = {
     *     run: 'run-id',
     *     suite: 'suite-name',
     *     runident: 'run-identifier',
     *     name: 'test-name',
     *     viewport: '1200x800',
     *     browser: 'chrome',
     *     browserVersion: '89.0',
     *     os: 'Windows',
     *     app: 'MyApp',
     *     branch: 'master'
     * };
     * const sessionResponse = await apiClient.startSession(startSessionParams);
     *
     * // Perform the coreCheck using testId from the start session response
     * const checkParams = {
     *     name: 'homepage', // name of the visual test
     *     viewport: '1200x800', // viewport size of the test
     *     browserName: 'chrome', // browser used for the test
     *     os: 'macOS', // operating system used for the test
     *     app: 'MyProject', // name of the application under test or project name
     *     branch: 'master', // the branch name in the version control
     *     testId: sessionResponse.testId, // testId returned by startSession
     *     suite: 'suite-name', // name of the suite this test belongs to
     *     browserVersion: '89', // version of the browser used
     *     browserFullVersion: '89.0.4389.82', // full version of the browser used
     *     hashCode: '<sha-512-or-sha-256-hex-of-imageBuffer>', // required; e.g. createHash('sha512').update(imageBuffer).digest('hex')
     *                firstly the method try to send only hashcode without imageBuffer to speed up process
     *                if server response with `requiredFileData` status it send request with `imageBuffer` again
     * };
     * const checkResponse = await apiClient.coreCheck(imageBuffer, checkParams);
     *
     * // Once check is complete, stop the session using the testId from the start session response
     * await apiClient.stopSession(sessionResponse.testId);
     */
    public async coreCheck(imageBuffer: Buffer, params: CheckParams): Promise<CheckResponse | ErrorObject> {
        let resultWithHash = await this.performCheck(params, null, params.hashCode)
        resultWithHash = this.addMessageIfCheckFailed(resultWithHash)

        log.debug(`Check result Phase #1: ${prettyCheckResult(resultWithHash)}`)
        // @ts-ignore
        if (resultWithHash.status === 'requiredFileData') {
            let resultWithFile = await this.performCheck(params, imageBuffer, params.hashCode)
            log.debug(`Check result Phase #2: ${prettyCheckResult(resultWithFile)}`)
            resultWithFile = this.addMessageIfCheckFailed(resultWithFile)
            return resultWithFile
        }
        return resultWithHash
    }

    private async performCheck(params: CheckParams, imageBuffer: Buffer | null, hashCode: string | undefined): Promise<CheckResponse | ErrorObject> {
        paramsGuard(params, 'createCheck, params', CheckParamsSchema)

        const url = `${this.url('createCheck')}`
        // Note: domDump is handled separately for compression
        const fieldsMapping = {
            branch: 'branch',
            app: 'appName',
            suite: 'suitename',
            vShifting: 'vShifting',
            testId: 'testid',
            name: 'name',
            viewport: 'viewport',
            browserName: 'browserName',
            browserVersion: 'browserVersion',
            browserFullVersion: 'browserFullVersion',
            os: 'os',
            toleranceThreshold: 'toleranceThreshold',
        }

        return this.requestWithRetry(async () => {
            const form = new FormData()
            const requestHeaders: Record<string, string> = { ...this.headers }

            Object.keys(fieldsMapping).forEach(key => {
                // @ts-ignore
                if (params[key] !== undefined && params[key] !== null) {
                    // @ts-ignore
                    form.append(fieldsMapping[key], String(params[key]))
                }
            })

            // Handle domDump with compression for RCA
            // Skip if SYNGRISI_DISABLE_DOM_DATA env var is set or skipDomData option is true
            const shouldSkipDom = isDomDataDisabled() || params.skipDomData === true
            if (params.domDump && !shouldSkipDom) {
                const { data, isCompressed } = prepareDomDumpForTransfer(params.domDump)
                form.append('domdump', data)
                if (isCompressed) {
                    requestHeaders['x-domdump-compressed'] = 'gzip'
                }
            }

            if (hashCode) form.append('hashcode', hashCode)
            if (imageBuffer) form.append('file', new Blob([new Uint8Array(imageBuffer)]), 'file')

            return requestJson(url, {
                method: 'POST',
                body: form,
                headers: requestHeaders,
            }) as Promise<CheckResponse>
        }, 'createCheck', `❌ Error posting create check data params: '${JSON.stringify(params)}'`)
    }

    public async getIdent(): Promise<string[] | ErrorObject> {
        const url = this.config.apiKey
            ? `${this.url('getIdent')}?apikey=${this.config.apiHash}`
            : `${this.url('getIdent')}`
        return this.requestWithRetry(
            () => requestJson(url, { headers: this.headers }) as Promise<string[]>,
            'getIdent',
            '❌ Error getting ident data',
            true
        )
    }

    /**
     * Retrieves the baselines associated with given filter from the Syngrisi service.
     *
     * @param {BaselineParams} params - Parameters to find the baselines.
     * @returns {Promise<BaselineResponse | ErrorObject>} A promise that resolves with the baselines data or ErrorObject.
     * @example
     * const apiClient = new SyngrisiApi({
     *     url: 'http://<your-domain>/',
     *     apiKey: 'your-api-key'
     * });
     * const baselineParams = {
     *     name: 'test-name',
     *     app: 'MyApp',
     *     branch: 'main',
     *     // ... other optional baseline filters ...
     * };
     * const baselines = await apiClient.getBaselines(baselineParams);
     */
    public async getBaselines(params: BaselineParams): Promise<BaselineResponse | ErrorObject> {
        paramsGuard(params, 'getBaselines, params', BaselineParamsSchema)
        const filter = encodeURIComponent(JSON.stringify(params))
        const url = this.config.apiKey
            ? `${this.url('baselines')}?filter=${filter}&apikey=${this.config.apiHash}`
            : `${this.url('baselines')}?filter=${filter}`

        return this.requestWithRetry(
            () => requestJson(url, { headers: this.headers }) as Promise<BaselineResponse>,
            'getBaselines',
            `❌ Error getting baselines, params: '${JSON.stringify(params)}' data`,
            true
        )
    }

    /**
     * Fetches snapshots related to a specific test session from the Syngrisi service using provided parameters.
     *
     * @param {Snapshot} params - The parameters to query snapshots, including identifiers like testId, branch, etc.
     * @returns {Promise<SnapshotResponse | ErrorObject>} A promise that resolves with the fetched snapshots data or ErrorObject.
     * @example
     * const apiClient = new SyngrisiApi({
     *     url: 'http://<your-domain>/',
     *     apiKey: 'your-api-key'
     * });
     * const snapshotParams = {
     *     testId: 'your-test-id',
     *     // ... other identifiers ...
     * };
     * const snapshots = await apiClient.getSnapshots(snapshotParams);
     */

    public async getSnapshots(params: Snapshot): Promise<SnapshotResponse | ErrorObject> {
        paramsGuard(params, 'getSnapshots, params', SnapshotSchema)
        const filter = encodeURIComponent(JSON.stringify(params))
        const url = this.config.apiKey
            ? `${this.url('snapshots')}?filter=${filter}&apikey=${this.config.apiHash}`
            : `${this.url('snapshots')}?filter=${filter}`

        return this.requestWithRetry(
            () => requestJson(url, { headers: this.headers }) as Promise<SnapshotResponse>,
            'getSnapshots',
            `❌ Error getting snapshots, params: '${JSON.stringify(params)}' data`,
            true
        )
    }

    /**
     * Accepts a check by setting a new baseline for it.
     *
     * @param {string} checkId - The unique identifier of the check to accept.
     * @param {string} baselineId - The unique identifier of the baseline to set as the new accepted baseline.
     * @returns {Promise<CheckResponse | ErrorObject>} A promise that resolves with the updated check data or ErrorObject.
     * @example
     * const apiClient = new SyngrisiApi({
     *     url: 'http://<your-domain>/',
     *     apiKey: 'your-api-key'
     * });
     * const result = await apiClient.acceptCheck('check-id-123', 'baseline-id-456');
     */
    public async acceptCheck(checkId: string, baselineId: string): Promise<CheckResponse | ErrorObject> {
        if (!checkId) {
            return errorObject(new Error('checkId is required'))
        }
        if (!baselineId) {
            return errorObject(new Error('baselineId is required'))
        }

        return this.requestWithRetry(async () => {
            const url = `${this.config.url}v1/checks/${checkId}/accept`
            return requestJson(url, {
                method: 'PUT',
                body: JSON.stringify({ baselineId }),
                headers: { ...this.headers, 'content-type': 'application/json' },
            }) as Promise<CheckResponse>
        }, 'acceptCheck', `❌ Error accepting check, checkId: '${checkId}', baselineId: '${baselineId}'`, true)
    }

    /**
     * Updates a baseline with the provided properties.
     *
     * @param {string} baselineId - The unique identifier of the baseline to update.
     * @param {object} updates - The properties to update on the baseline.
     * @param {string} [updates.ignoreRegions] - JSON string of regions to ignore during comparison.
     * @returns {Promise<any | ErrorObject>} A promise that resolves with the updated baseline or ErrorObject.
     * @example
     * const apiClient = new SyngrisiApi({
     *     url: 'http://<your-domain>/',
     *     apiKey: 'your-api-key'
     * });
     * const result = await apiClient.updateBaseline('baseline-id-123', {
     *     ignoreRegions: JSON.stringify([{ left: 0, top: 0, right: 100, bottom: 50 }])
     * });
     */
    public async updateBaseline(baselineId: string, updates: { ignoreRegions?: string }): Promise<any | ErrorObject> {
        if (!baselineId) {
            return errorObject(new Error('baselineId is required'))
        }

        const url = `${this.config.url}v1/baselines/${baselineId}`

        return this.requestWithRetry(async () => {
            return requestJson(url, {
                method: 'PUT',
                body: JSON.stringify(updates),
                headers: { ...this.headers, 'content-type': 'application/json' },
            })
        }, 'updateBaseline', `❌ Error updating baseline, baselineId: '${baselineId}', updates: '${JSON.stringify(updates)}'`, true)
    }
}

export { SyngrisiApi }
export { transformOs, paramsGuard } from './utils'
export * from '../schemas/SyngrisiApi.schema'
export * from './compression'
export { collectDomTree, getCollectDomTreeScript, COLLECT_DOM_TREE_SCRIPT } from './domCollector'
