import { Response } from 'express';
import { catchAsync, ApiError, HttpStatus } from '@utils';
import { ExtRequest } from '@types';
import { appSettings } from '@settings';
import {
    CORS_EMBED_SETTING_NAME,
    getCorsEmbedSettings,
    normalizeCorsEmbedSettings,
    isAllowedCorsOrigin,
} from '../lib/corsEmbed';
import {
    issueCorsEmbedCsrfToken,
    prepareCorsEmbedSessionCookie,
} from '../middlewares/corsEmbed';

/**
 * GET /v1/cors-embed — admin: current settings.
 */
export const getSettings = catchAsync(async (_req: ExtRequest, res: Response) => {
    await appSettings.ensureDefault(CORS_EMBED_SETTING_NAME);
    const value = await getCorsEmbedSettings();
    res.send({ name: CORS_EMBED_SETTING_NAME, value });
});

/**
 * PUT /v1/cors-embed — admin: replace settings.
 */
export const updateSettings = catchAsync(async (req: ExtRequest, res: Response) => {
    const normalized = normalizeCorsEmbedSettings(req.body?.value ?? req.body);
    if (normalized.enabled && normalized.allowedOrigins.length === 0) {
        throw new ApiError(
            HttpStatus.BAD_REQUEST,
            'allowedOrigins must contain at least one origin when CORS & Embed is enabled',
        );
    }
    if (normalized.sameSite === 'none' && !normalized.csrfRequired) {
        throw new ApiError(
            HttpStatus.BAD_REQUEST,
            'csrfRequired must be true when sameSite is "none"',
        );
    }
    await appSettings.ensureDefault(CORS_EMBED_SETTING_NAME);
    await appSettings.set(CORS_EMBED_SETTING_NAME, normalized);
    res.send({ name: CORS_EMBED_SETTING_NAME, value: normalized });
});

/**
 * GET /v1/cors-embed/csrf — logged-in user: CSRF token for cross-origin Accept.
 */
export const getCsrf = catchAsync(async (req: ExtRequest, res: Response) => {
    const settings = await getCorsEmbedSettings();
    if (!settings.enabled) {
        throw new ApiError(HttpStatus.FORBIDDEN, 'CORS & Embed is disabled');
    }
    const token = issueCorsEmbedCsrfToken(req);
    res.send({ csrfToken: token });
});

/**
 * POST /v1/cors-embed/prepare-cookie — logged-in user on Syngrisi origin:
 * re-issue session cookie with SameSite=None so subsequent cross-site fetches work.
 */
export const prepareCookie = catchAsync(async (req: ExtRequest, res: Response) => {
    const settings = await getCorsEmbedSettings();
    if (!settings.enabled) {
        throw new ApiError(HttpStatus.FORBIDDEN, 'CORS & Embed is disabled');
    }
    prepareCorsEmbedSessionCookie(req, settings);
    // Touch session so express-session rewrites Set-Cookie.
    if (req.session) {
        (req.session as { touch?: () => void }).touch?.();
        req.session.cookie.maxAge = req.session.cookie.maxAge;
    }
    const csrfToken = issueCorsEmbedCsrfToken(req);
    res.send({
        ok: true,
        sameSite: settings.sameSite,
        csrfToken,
        message: settings.sameSite === 'none'
            ? 'Session cookie upgraded for cross-site credentialed requests'
            : 'Session cookie kept as SameSite=Lax (cross-site fetch will not send cookies)',
    });
});

/**
 * GET /v1/cors-embed/status — logged-in: whether current Origin is allowlisted (for clients).
 */
export const getStatus = catchAsync(async (req: ExtRequest, res: Response) => {
    const settings = await getCorsEmbedSettings();
    const origin = req.headers.origin as string | undefined;
    res.send({
        enabled: settings.enabled,
        originAllowed: isAllowedCorsOrigin(origin, settings),
        csrfRequired: settings.csrfRequired,
        sameSite: settings.sameSite,
        allowedAcceptRoles: settings.allowedAcceptRoles,
        allowedAcceptStatuses: settings.allowedAcceptStatuses,
    });
});
