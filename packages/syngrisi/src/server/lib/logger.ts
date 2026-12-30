import { Writable } from 'node:stream';
import winston, { Logger as WinstonLogger } from 'winston';
import { colors } from '@utils/colors';
import formatISOToDateTime from '@utils/formatISOToDateTime';
import { config } from '@config';
import { LogOpts } from '@types';
import { ApiError } from '../utils';
import { env } from '@env';
import { getMongoDb } from './mongoStorage';

const logLevel: string = env.SYNGRISI_LOG_LEVEL;

interface LoggerOptions {
    dbConnectionString?: string;
}

type FormattedLogEntry = {
    level: string;
    message: unknown;
    metadata: {
        user?: string;
        ref?: string;
        msgType?: string;
        itemType?: string;
        scope?: string;
        timestamp: string;
        ms?: string;
    };
};

function createMongoLogStream(): Writable {
    return new Writable({
        write(chunk: Buffer | string, _encoding, callback) {
            try {
                const db = getMongoDb();
                if (db) {
                    const parsed = JSON.parse(String(chunk)) as {
                        timestamp?: string;
                        level?: string;
                        message?: unknown;
                        metadata?: Record<string, unknown>;
                    };
                    db.collection('vrslogs').insertOne({
                        timestamp: parsed.timestamp ? new Date(parsed.timestamp) : new Date(),
                        level: String(parsed.level ?? 'info'),
                        message: typeof parsed.message === 'string'
                            ? parsed.message
                            : JSON.stringify(parsed.message ?? ''),
                        meta: parsed.metadata && typeof parsed.metadata === 'object' ? parsed.metadata : {},
                    }).catch(() => {});
                }
            } catch {
                // Never fail logging on malformed payload or transient DB disconnect
            }
            callback();
        },
    });
}

function createWinstonLogger(): WinstonLogger {
    if (env.SYNGRISI_DISABLE_LOGS) {
        return winston.createLogger({ transports: [], silent: true });
    }

    const transports: winston.transport[] = [
        new winston.transports.Console({
            level: logLevel || 'silly',
            format: winston.format.combine(
                winston.format.colorize(),
                winston.format.timestamp(),
                winston.format.ms(),
                winston.format.metadata(),
                winston.format.printf((rawInfo) => {
                    const info = rawInfo as unknown as FormattedLogEntry;
                    const user = info.metadata.user ? colors.blue(` <${info.metadata.user}>`) : '';
                    const ref = info.metadata.ref ? colors.gray(` ${info.metadata.ref}`) : '';
                    const msgType = info.metadata.msgType ? ` ${info.metadata.msgType}` : '';
                    const itemType = info.metadata.itemType ? colors.magenta(` ${info.metadata.itemType}`) : '';
                    const scope = info.metadata.scope ? colors.magenta(` [${info.metadata.scope}]`) : '';
                    const msg = typeof info.message === 'object'
                        ? `\n${JSON.stringify(info.message, null, 2)}`
                        : String(info.message);

                    return `${info.level} ${scope}${formatISOToDateTime(info.metadata.timestamp)} `
                        + `${info.metadata.ms ?? ''}${user}${ref}${msgType}${itemType} '${msg}'`;
                }),
                winston.format.padLevels(),
            ),
        }),
    ];

    // Persist to Mongo only when explicitly enabled (off by default).
    // Always skipped in test mode to avoid polluting vrslogs with framework diagnostics.
    if (!env.SYNGRISI_LOCAL_DIR && env.SYNGRISI_LOG_TO_DB && !env.SYNGRISI_TEST_MODE) {
        transports.push(
            new winston.transports.Stream({
                level: logLevel || 'debug',
                format: winston.format.combine(
                    winston.format.metadata(),
                    winston.format.timestamp(),
                    winston.format.json(),
                ),
                stream: createMongoLogStream(),
            }),
        );
    }

    return winston.createLogger({ transports });
}

class Logger {
    private winstonLogger: WinstonLogger;

    constructor(_opts: LoggerOptions = { dbConnectionString: config.connectionString }) {
        void _opts;
        this.winstonLogger = createWinstonLogger();
    }

    private static mergeMeta(objects: LogOpts[]): LogOpts {
        return objects.reduce((acc, obj) => {
            return { ...acc, ...obj };
        }, {});
    }

    private static sanitizeForLog(obj: unknown): LogOpts {
        try {
            return JSON.parse(JSON.stringify(obj)) as LogOpts;
        } catch {
            return { raw: String(obj) } as unknown as LogOpts;
        }
    }

    private log(severity: string, msg: string | object, meta: LogOpts[]): void {
        const mergedMeta = Logger.sanitizeForLog(Logger.mergeMeta(meta));
        const formattedMsg = typeof msg === 'object' ? JSON.stringify(msg, null, 2) : msg;
        this.winstonLogger.log(severity, formattedMsg, mergedMeta);
    }

    public error(msg: string | object | unknown, ...meta: LogOpts[]): void {
        let message: unknown = String(msg);
        let code = 0;
        if ((msg instanceof Object)) {
            try {
                message = JSON.stringify(Logger.sanitizeForLog(msg));
            } catch {
                message = String(msg);
            }
        }
        if ((msg instanceof Error)) {
            message = msg.stack || msg.message;
        }
        if ((msg instanceof ApiError)) {
            code = msg.statusCode;
        }
        this.log('error', `${code !== 0 ? '[' + code + ']' : ''}${message}\n stacktrace: ${new Error().stack}`, meta);
    }

    public warn(msg: string | object, ...meta: LogOpts[]): void {
        this.log('warn', `${msg}\n stacktrace: ${new Error().stack}`, meta);
    }

    public info(msg: string | object, ...meta: LogOpts[]): void {
        this.log('info', msg, meta);
    }

    public verbose(msg: string | object, ...meta: LogOpts[]): void {
        this.log('verbose', msg, meta);
    }

    public debug(msg: string | object, ...meta: LogOpts[]): void {
        this.log('debug', msg, meta);
    }

    public silly(msg: string | object, ...meta: LogOpts[]): void {
        this.log('silly', msg, meta);
    }
}

export default new Logger();
