import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { describe, it } from 'node:test';
import {
  OAuthProtocolError,
  OAuthService,
} from '../src/infrastructure/adapters/inbound/mcp/oauth/oauth-service.js';

function createService() {
  return new OAuthService({
    issuerUrl: 'https://higgsfield-mcp.victorcastro.es',
    resourceUrl: 'https://higgsfield-mcp.victorcastro.es/mcp',
    signingSecret: 'super_secret_signing_key_at_least_32_chars_long',
    loginPassword: 'owner_password_1234',
    accessTokenTtlSec: 3600,
    refreshTokenTtlSec: 86400,
    staticClientId: 'static-client',
    staticClientSecret: 'static-secret',
    staticClientRedirectUris: [
      'https://chatgpt.com/connector_platform_oauth_redirect',
    ],
  });
}

describe('OAuthService (OAuth 2.1 + PKCE S256 + DCR)', () => {
  it('completa el ciclo DCR -> authorize -> token -> verify -> refresh con state largo', () => {
    const service = createService();
    const redirectUri = 'https://chatgpt.com/connector_platform_oauth_redirect';
    const dcr = service.registerDynamicClient({
      client_name: 'ChatGPT',
      redirect_uris: [redirectUri],
      token_endpoint_auth_method: 'none',
    });

    assert.ok(dcr.client_id.startsWith('dcr_'));
    assert.equal(dcr.client_secret, undefined);

    const verifier = crypto.randomBytes(48).toString('base64url');
    const challenge = crypto
      .createHash('sha256')
      .update(verifier)
      .digest('base64url');
    const longOpenAiState = 's'.repeat(600);

    const validated = service.validateAuthorizeRequest({
      clientId: dcr.client_id,
      redirectUri,
      responseType: 'code',
      codeChallenge: challenge,
      codeChallengeMethod: 'S256',
      scope: 'mcp:tools',
      state: longOpenAiState,
      resource: 'https://higgsfield-mcp.victorcastro.es/mcp',
    });

    const csrf = service.createConsentCsrfToken(validated);
    assert.equal(service.verifyConsentCsrfToken(csrf, validated), true);
    assert.equal(service.verifyOwnerPassword('owner_password_1234'), true);
    assert.equal(service.verifyOwnerPassword('wrong'), false);

    const code = service.issueAuthorizationCode(validated);
    const tokens = service.exchangeAuthorizationCode({
      code,
      clientId: dcr.client_id,
      redirectUri,
      codeVerifier: verifier,
      resource: 'https://higgsfield-mcp.victorcastro.es/mcp',
    });

    assert.ok(tokens.access_token.startsWith('hfa_'));
    assert.ok(tokens.refresh_token.startsWith('hfr_'));

    const verified = service.verifyAccessToken(tokens.access_token);
    assert.equal(verified?.clientId, dcr.client_id);

    // El código es de un solo uso
    assert.throws(
      () =>
        service.exchangeAuthorizationCode({
          code,
          clientId: dcr.client_id,
          redirectUri,
          codeVerifier: verifier,
        }),
      OAuthProtocolError,
    );

    // Refresh funciona incluso en una nueva instancia (stateless tras reinicio Docker)
    const afterRestart = createService();
    const refreshed = afterRestart.exchangeRefreshToken({
      refreshToken: tokens.refresh_token,
      clientId: dcr.client_id,
    });
    assert.ok(afterRestart.verifyAccessToken(refreshed.access_token));
  });

  it('rechaza PKCE plain y redirect_uri no registrado', () => {
    const service = createService();
    const dcr = service.registerDynamicClient({
      redirect_uris: ['https://chatgpt.com/connector_platform_oauth_redirect'],
    });

    assert.throws(
      () =>
        service.validateAuthorizeRequest({
          clientId: dcr.client_id,
          redirectUri: 'https://chatgpt.com/connector_platform_oauth_redirect',
          responseType: 'code',
          codeChallenge: 'a'.repeat(43),
          codeChallengeMethod: 'plain',
          scope: 'mcp:tools',
        }),
      OAuthProtocolError,
    );

    assert.throws(
      () =>
        service.validateAuthorizeRequest({
          clientId: dcr.client_id,
          redirectUri: 'https://evil.example.com/cb',
          responseType: 'code',
          codeChallenge: 'a'.repeat(43),
          codeChallengeMethod: 'S256',
          scope: 'mcp:tools',
        }),
      OAuthProtocolError,
    );
  });

  it('exige client_secret cuando el cliente es confidencial', () => {
    const service = createService();
    const redirectUri = 'https://chatgpt.com/connector_platform_oauth_redirect';
    const dcr = service.registerDynamicClient({
      redirect_uris: [redirectUri],
      token_endpoint_auth_method: 'client_secret_post',
    });

    assert.ok(dcr.client_secret?.startsWith('hfs_'));

    const verifier = crypto.randomBytes(48).toString('base64url');
    const challenge = crypto
      .createHash('sha256')
      .update(verifier)
      .digest('base64url');

    const validated = service.validateAuthorizeRequest({
      clientId: dcr.client_id,
      redirectUri,
      responseType: 'code',
      codeChallenge: challenge,
      codeChallengeMethod: 'S256',
      scope: 'mcp:tools',
    });

    const code = service.issueAuthorizationCode(validated);
    assert.throws(
      () =>
        service.exchangeAuthorizationCode({
          code,
          clientId: dcr.client_id,
          clientSecret: 'wrong-secret',
          redirectUri,
          codeVerifier: verifier,
        }),
      OAuthProtocolError,
    );
  });
});
