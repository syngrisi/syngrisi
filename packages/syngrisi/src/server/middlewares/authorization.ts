import type { RequestHandler } from 'express';
import { ApiError, catchAsync, HttpStatus } from '@utils';
import log from '@lib/logger';
import { appSettings } from '@settings';
import { isAuthorizationType, isRoleAllowed } from '@schemas/userRoles';

export const authorization = (type: string): RequestHandler => {
    if (!isAuthorizationType(type)) {
        return () => {
            const error = new ApiError(HttpStatus.FORBIDDEN, 'Authorization Error - wrong type of authorization');
            log.error(JSON.stringify(error));
            throw error;
        };
    }

    return catchAsync(async (req, _res, next) => {
        const authEnabled = await appSettings.isAuthEnabled();
        log.info('authorization check', {
            type,
            user: req.user?.username,
            role: req.user?.role,
            authEnabled,
        });

        if (!authEnabled) {
            return next();
        }

        if (isRoleAllowed(type, req.user?.role)) {
            log.silly(`user: '${req.user?.username}' was successfully authorized, type: '${type}'`);
            return next();
        }

        log.warn(`user authorization: '${req.user?.username}' wrong role, type: '${type}'`);
        throw new ApiError(HttpStatus.FORBIDDEN, 'Authorization Error - wrong Role');
    }) as RequestHandler;
};
