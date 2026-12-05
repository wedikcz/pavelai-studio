export interface TrustedBaseUrlResult {
  baseUrl: string;
  origin: string;
  source: 'PUBLIC_BASE_URL' | 'APP_URL' | 'loopback-default';
  trusted: boolean;
  isHttps: boolean;
  warnings: string[];
}

export interface CanonicalServiceUrls {
  baseUrl: string;
  openapiUrl: string;
  mcpUrl: string;
  apiV6MetaUrl: string;
  apiV10ManifestUrl: string;
  workerDispatchUrl: string;
  wsUrl: string;
}

function sanitizeCandidateOrigin(raw: string | undefined): { valid: boolean; origin?: string; error?: string } {
  const trimmed = (raw || '').trim();
  if (!trimmed || trimmed === 'MY_APP_URL' || trimmed === 'MY_PUBLIC_BASE_URL') {
    return { valid: false };
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return {
        valid: false,
        error: `Rejected non-HTTP(S) trusted URL scheme "${parsed.protocol}"`,
      };
    }
    if (!parsed.hostname) {
      return { valid: false, error: 'Rejected URL without hostname.' };
    }
    // Strip embedded credentials, query strings, fragments, and trailing slashes.
    parsed.username = '';
    parsed.password = '';
    parsed.search = '';
    parsed.hash = '';
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    const base = `${parsed.protocol}//${parsed.host}${cleanPath === '/' ? '' : cleanPath}`;
    return { valid: true, origin: base };
  } catch {
    return { valid: false, error: `Invalid URL format "${trimmed}".` };
  }
}

/**
 * Resolves the single trusted canonical public base URL for portal links,
 * OpenAPI servers[], MCP endpoints, and pairing commands.
 *
 * Security invariant: NEVER reads req.headers.host or unvalidated X-Forwarded-Host,
 * eliminating Host Header Poisoning behind reverse TLS proxies (Caddy, Cloudflare, Cloud Run).
 */
export function resolveTrustedPublicBaseUrl(env?: {
  PUBLIC_BASE_URL?: string;
  APP_URL?: string;
  PORT?: string | number;
}): TrustedBaseUrlResult {
  const sourceEnv = env ?? (typeof process !== 'undefined' ? process.env : {});
  const warnings: string[] = [];

  const publicCheck = sanitizeCandidateOrigin(sourceEnv.PUBLIC_BASE_URL);
  if (publicCheck.valid && publicCheck.origin) {
    return {
      baseUrl: publicCheck.origin,
      origin: new URL(publicCheck.origin).origin,
      source: 'PUBLIC_BASE_URL',
      trusted: true,
      isHttps: publicCheck.origin.startsWith('https://'),
      warnings,
    };
  }
  if (publicCheck.error) warnings.push(publicCheck.error);

  const appUrlCheck = sanitizeCandidateOrigin(sourceEnv.APP_URL);
  if (appUrlCheck.valid && appUrlCheck.origin) {
    return {
      baseUrl: appUrlCheck.origin,
      origin: new URL(appUrlCheck.origin).origin,
      source: 'APP_URL',
      trusted: true,
      isHttps: appUrlCheck.origin.startsWith('https://'),
      warnings,
    };
  }
  if (appUrlCheck.error) warnings.push(appUrlCheck.error);

  const portNum = Number(sourceEnv.PORT || 3000);
  const safePort = Number.isFinite(portNum) && portNum > 0 && portNum <= 65535 ? portNum : 3000;
  const fallback = `http://localhost:${safePort}`;
  warnings.push('PUBLIC_BASE_URL and APP_URL are unset; using loopback default.');

  return {
    baseUrl: fallback,
    origin: fallback,
    source: 'loopback-default',
    trusted: false,
    isHttps: false,
    warnings,
  };
}

export function buildCanonicalServiceUrls(baseUrl: string): CanonicalServiceUrls {
  const clean = baseUrl.replace(/\/+$/, '');
  const wsProto = clean.startsWith('https://') ? 'wss://' : 'ws://';
  const withoutScheme = clean.replace(/^https?:\/\//, '');
  return {
    baseUrl: clean,
    openapiUrl: `${clean}/api/openapi.json`,
    mcpUrl: `${clean}/mcp`,
    apiV6MetaUrl: `${clean}/api/v6/meta`,
    apiV10ManifestUrl: `${clean}/api/v10/manifest`,
    workerDispatchUrl: `${clean}/api/worker/dispatch`,
    wsUrl: `${wsProto}${withoutScheme}/ws`,
  };
}

export function buildPairingCommand(
  baseUrl: string,
  tenantId = 'tenant-redhat-sec',
  apiVersion: 'v6' | 'v10' = 'v6'
): {
  curlCommand: string;
  mcpConfigJson: string;
  envSnippet: string;
} {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const safeTenant = tenantId.replace(/[^a-zA-Z0-9._-]/g, '') || 'tenant-redhat-sec';
  const endpoint = apiVersion === 'v10' ? `${cleanBase}/api/v10/manifest` : `${cleanBase}/api/v6/meta`;

  const curlCommand = `curl -fsSL -H "X-Tenant-Id: ${safeTenant}" "${endpoint}"`;
  const mcpConfigJson = JSON.stringify(
    {
      mcpServers: {
        'pavelai-studio': {
          transport: 'streamable-http',
          url: `${cleanBase}/mcp`,
          headers: {
            'X-Tenant-Id': safeTenant,
          },
        },
      },
    },
    null,
    2
  );
  const envSnippet = `PUBLIC_BASE_URL="${cleanBase}"\nPAVELAI_MCP_URL="${cleanBase}/mcp"\nPAVELAI_TENANT_ID="${safeTenant}"`;

  return { curlCommand, mcpConfigJson, envSnippet };
}
