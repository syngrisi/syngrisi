import { HttpStatus } from '@utils';
import passport from 'passport';
import { Response, NextFunction } from "express";
import {
    generateApiKey as generateUserApiKey,
    changeUserPassword,
    changePasswordFirstRun as updateFirstRunPassword,
} from '@services/auth.service';
import { ApiError, catchAsync, errMsg } from '@utils';
import log from "@logger";
import { ExtRequest } from '@types';

const apikey = catchAsync(async (req: ExtRequest, res: Response) => {
    if (!req.user?.username) throw new Error('Username is empty');
    const apiKey = await generateUserApiKey(req.user.username);
    res.status(200).json({ apikey: apiKey });
});

const login = catchAsync(async (req: ExtRequest, res: Response, next: NextFunction) => {
    const logOpts = {
        scope: 'login',
        msgType: 'AUTHENTICATION',
    };

    // Log login attempt
    log.info(`Login attempt for user: ${req.body.username}`, logOpts);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    passport.authenticate('local', (err: unknown, user: any, info: any) => {
        if (err) {
            log.error(`Authentication error: '${err}'`, logOpts);
            return res.status(HttpStatus.UNAUTHORIZED).json({ message: 'authentication error' });
        }
        if (!user) {
            log.error(`Authentication failed for '${req.body.username}': '${info.message}'`, logOpts);
            log.error(`Info object: ${JSON.stringify(info)}`, logOpts);
            return res.status(HttpStatus.UNAUTHORIZED).json({ message: `Authentication error: '${info.message}'` });
        }

        log.info(`User authenticated successfully: ${user.username}`, logOpts);
        req.logIn(user, (e: unknown) => {
            if (e) {
                log.error(e, logOpts);
                return next(e);
            }
            log.info('user is logged in', { user: user.username });
            return res.status(200).json({ message: 'success' });
        });
    })(req, res, next);
});

const logout = catchAsync(async (req: ExtRequest, res: Response) => {
    const logOpts = {
        scope: 'logout',
        msgType: 'AUTHENTICATION',
    };
    try {
        log.debug(`try to log out user: '${req?.user?.username}'`, logOpts);
        await req.logout({}, () => res.status(HttpStatus.OK).json({ message: 'success' }));
    } catch (e: unknown) {
        log.error(e, logOpts);
        res.status(HttpStatus.INTERNAL_SERVER_ERROR).json({ message: 'fail' });
    }
});

const changePassword = catchAsync(async (req: ExtRequest, res: Response) => {
    const logOpts = {
        scope: 'changePassword',
        msgType: 'CHANGE_PASSWORD',
        itemType: 'user',
        ref: req?.user?.username,
    };

    const { currentPassword, newPassword } = req.body;
    const username = req?.user?.username;

    if (!username) {
        log.error('user is not logged in', logOpts);
        return res.status(HttpStatus.UNAUTHORIZED).json({ message: 'user is not logged in' });
    }

    try {
        await changeUserPassword(username, currentPassword, newPassword);
    } catch (e: unknown) {
        const message = errMsg(e);
        if (message === 'user is not logged in') {
            return res.status(HttpStatus.UNAUTHORIZED).json({ message });
        }
        log.error(e, logOpts);
        return res.status(HttpStatus.INTERNAL_SERVER_ERROR).json({ message });
    }

    log.debug(`password was successfully changed for user: ${req.user?.username}`, logOpts);
    return res.status(200).json({ message: 'success' });
});

const changePasswordFirstRun = catchAsync(async (req: ExtRequest, res: Response) => {
    const { newPassword } = req.body;
    try {
        await updateFirstRunPassword(newPassword);
        res.status(200).json({ message: 'success' });
    } catch (e: unknown) {
        if (e instanceof ApiError) {
            throw e;
        }
        if (errMsg(e) === 'forbidden') {
            res.status(HttpStatus.FORBIDDEN).json({ message: 'forbidden' });
            return;
        }
        throw e;
    }
});

export {
    login,
    changePassword,
    changePasswordFirstRun,
    logout,
    apikey,
};
