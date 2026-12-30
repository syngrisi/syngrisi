/**
 * SAML Provider
 *
 * Implements SSO authentication via SAML 2.0 protocol.
 */

import { Strategy as SamlStrategy, type PassportSamlConfig, type Profile } from '@node-saml/passport-saml';
import type { PassportStatic, Strategy } from 'passport';
import log from '@logger';
import { env } from '../../envConfig';
import { ssoUserService } from './sso-user.service';
import { metadataLoaderService } from './metadata-loader.service';
import type { SSOProvider, NormalizedProfile } from './types';
import { LogOpts } from '@types';

const logMeta: LogOpts = { scope: 'saml-provider', msgType: 'SSO' };

/** SAML strategy name */
export const SAML_STRATEGY_NAME = 'saml';

/**
 * Resolve SAML signature-verification flags.
 * Both signed AuthnResponse and signed assertions are required unless the operator
 * explicitly opts out via SSO_SAML_ALLOW_UNSIGNED (which disables a core control).
 */
export function resolveSamlSigning(allowUnsigned: boolean): {
    wantAuthnResponseSigned: boolean;
    wantAssertionsSigned: boolean;
} {
    return {
        wantAuthnResponseSigned: !allowUnsigned,
        wantAssertionsSigned: !allowUnsigned,
    };
}

/**
 * Normalize SAML assertion profile to common format
 */
function normalizeSAMLProfile(profile: Profile): NormalizedProfile {
    const attribute = (...names: string[]) => {
        for (const name of names) {
            const value = profile[name];
            if (typeof value === 'string' && value) return value;
        }
        return undefined;
    };
    const email = attribute('nameID', 'email',
        'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress', 'urn:oid:0.9.2342.19200300.100.1.3');
    const firstName = attribute('firstName', 'givenName',
        'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/givenname', 'urn:oid:2.5.4.42');
    const lastName = attribute('lastName', 'surname',
        'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/surname', 'urn:oid:2.5.4.4');
    const id = attribute('nameID', 'uid', 'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/nameidentifier');
    if (!id) throw new Error('Missing SAML user identifier');

    return {
        id,
        email,
        emails: email ? [{ value: email }] : [],
        name: {
            givenName: firstName || 'SSO',
            familyName: lastName || 'User',
        },
        displayName: attribute('displayName') || `${firstName || 'SSO'} ${lastName || 'User'}`,
        provider: 'saml',
        _json: profile,
    };
}

class SAMLProvider implements SSOProvider {
    readonly name = 'SAML';
    readonly protocol = 'saml' as const;

    /**
     * Check if provider is properly configured
     * Configuration is valid if:
     * - Manual config: SSO_ENTRY_POINT + SSO_ISSUER + SSO_CERT are set
     * - Metadata URL: SSO_IDP_METADATA_URL + SSO_ISSUER are set (cert and entry point will be loaded)
     */
    isConfigured(): boolean {
        const hasEntryPoint = !!env.SSO_ENTRY_POINT;
        const hasIssuer = !!env.SSO_ISSUER;
        const hasCert = !!env.SSO_CERT;
        const hasMetadataUrl = !!env.SSO_IDP_METADATA_URL;

        // Can be configured via manual settings or metadata URL
        return (hasEntryPoint && hasIssuer && hasCert) || (hasMetadataUrl && hasIssuer);
    }

    /**
     * Get strategy name for passport
     */
    getStrategyName(): string {
        return SAML_STRATEGY_NAME;
    }

    /**
     * Initialize passport strategy
     */
    async initialize(passport: PassportStatic): Promise<void> {
        if (!this.isConfigured()) {
            log.warn('SAML provider not configured - missing required settings', {
                ...logMeta,
                hasEntryPoint: !!env.SSO_ENTRY_POINT,
                hasIssuer: !!env.SSO_ISSUER,
                hasCert: !!env.SSO_CERT,
                hasMetadataUrl: !!env.SSO_IDP_METADATA_URL,
            });
            return;
        }

        // Start with env variables
        let entryPoint = env.SSO_ENTRY_POINT;
        const issuer = env.SSO_ISSUER;
        let cert = env.SSO_CERT;
        let idpIssuer = env.SSO_IDP_ISSUER;

        // If metadata URL is configured, try to load configuration from it
        if (env.SSO_IDP_METADATA_URL) {
            try {
                const metadata = await metadataLoaderService.loadFromUrl(
                    env.SSO_IDP_METADATA_URL,
                    60 // 60 minutes cache TTL
                );

                // Use loaded values (env variables have priority as overrides)
                entryPoint = env.SSO_ENTRY_POINT || metadata.ssoUrl;
                cert = env.SSO_CERT || metadata.certificate;
                idpIssuer = env.SSO_IDP_ISSUER || metadata.entityID;

                log.info('Loaded IdP metadata from URL', {
                    ...logMeta,
                    url: env.SSO_IDP_METADATA_URL,
                    entityID: metadata.entityID,
                    usedEntryPointFromMetadata: !env.SSO_ENTRY_POINT,
                    usedCertFromMetadata: !env.SSO_CERT,
                });
            } catch (error) {
                // Graceful fallback: if URL fails, use env variables
                log.warn('Failed to load IdP metadata from URL, using env variables as fallback', {
                    ...logMeta,
                    url: env.SSO_IDP_METADATA_URL,
                    error: (error as Error).message,
                    hasEntryPointFallback: !!env.SSO_ENTRY_POINT,
                    hasCertFallback: !!env.SSO_CERT,
                });

                // Check that fallback values exist
                if (!env.SSO_ENTRY_POINT || !env.SSO_CERT) {
                    throw new Error(
                        'IdP metadata URL failed and no fallback env variables (SSO_ENTRY_POINT, SSO_CERT) provided'
                    );
                }
            }
        }

        // Final validation
        if (!entryPoint || !cert) {
            log.warn('SAML provider cannot initialize - missing entry point or certificate', {
                ...logMeta,
                hasEntryPoint: !!entryPoint,
                hasCert: !!cert,
            });
            return;
        }

        log.info('Initializing SAML strategy', {
            ...logMeta,
            entryPoint,
            issuer,
            hasIdpIssuer: !!idpIssuer,
        });

        // Build callback URL from SSO_CALLBACK_URL or default
        const callbackPath = '/v1/auth/sso/saml/callback';
        // For @node-saml/passport-saml v5+, callbackUrl must be a full URL
        // We'll use the issuer as base URL since it typically contains the service provider URL
        const callbackUrl = issuer.endsWith('/')
            ? `${issuer.slice(0, -1)}${callbackPath}`
            : `${issuer}${callbackPath}`;

        const signing = resolveSamlSigning(env.SSO_SAML_ALLOW_UNSIGNED);
        const samlConfig: PassportSamlConfig = {
            entryPoint,
            issuer,
            idpCert: cert, // v5: renamed from 'cert' to 'idpCert'
            callbackUrl,
            passReqToCallback: true,
            wantAuthnResponseSigned: signing.wantAuthnResponseSigned,
            wantAssertionsSigned: signing.wantAssertionsSigned,
        };

        if (env.SSO_SAML_ALLOW_UNSIGNED) {
            log.warn(
                'SAML signature verification is DISABLED (SSO_SAML_ALLOW_UNSIGNED=true) — '
                + 'the service will accept UNSIGNED SAML responses/assertions. This is insecure.',
                logMeta,
            );
        }

        // Add IdP issuer if configured (for issuer validation)
        if (idpIssuer) {
            samlConfig.idpIssuer = idpIssuer;
        } else {
            log.warn(
                'SAML idpIssuer is not set (SSO_IDP_ISSUER / metadata entityID) — '
                + 'IdP issuer will not be validated. Set it for stricter security.',
                logMeta,
            );
        }

        log.debug('SAML config', { ...logMeta, callbackUrl, hasIdpIssuer: !!idpIssuer });

        const strategy = new SamlStrategy(
            samlConfig,
            async (_req, profile, done) => {
                try {
                    log.debug('SAML assertion received', {
                        ...logMeta,
                        nameID: profile?.nameID,
                        issuer: profile?.issuer,
                    });

                    if (!profile) throw new Error('Missing SAML profile');
                    const normalizedProfile = normalizeSAMLProfile(profile);

                    // Process user through user service
                    await ssoUserService.processUserCallback(normalizedProfile, 'saml', done);
                } catch (error) {
                    log.error('Error in SAML callback', { ...logMeta, error });
                    done(error instanceof Error ? error : new Error(String(error)));
                }
            },
            // The application only supports local logout.
            (_req, _profile, done) => done(new Error('SAML single logout is not supported')),
        );
        // passport-saml declares Express 4 request types while the server uses Express 5.
        passport.use(SAML_STRATEGY_NAME, strategy as unknown as Strategy);

        log.info('SAML strategy initialized', logMeta);
    }

    /**
     * Generate SAML metadata for this service provider
     *
     * This can be used to configure the IdP
     */
    generateMetadata(passport: PassportStatic): string | null {
        try {
            // Access internal passport strategy registry
            type MetadataStrategy = { generateServiceProviderMetadata(): string };
            const registry = passport as PassportStatic & {
                _strategy?(name: string): MetadataStrategy | undefined;
                _strategies?: Record<string, MetadataStrategy>;
            };
            const strategy = registry._strategy?.(SAML_STRATEGY_NAME) || registry._strategies?.[SAML_STRATEGY_NAME];
            if (strategy && typeof strategy.generateServiceProviderMetadata === 'function') {
                return strategy.generateServiceProviderMetadata();
            }
        } catch (error) {
            log.warn('Could not generate SAML metadata', { ...logMeta, error });
        }
        return null;
    }
}

export const samlProvider = new SAMLProvider();
export { SAMLProvider };
