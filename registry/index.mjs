// SPDX-License-Identifier: Apache-2.0
// Pure portable ESM interface over registry/ai-clients.json and registry/oauth-providers.json.
// Zero node:* imports: safe for Node >=24, Cloudflare Workers (workerd), and WebKit/browsers.

import aiClientsData from './ai-clients.json' with { type: 'json' };
import oauthProvidersData from './oauth-providers.json' with { type: 'json' };

function cloneJsonValue(value) {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => cloneJsonValue(item));
  }
  const copy = {};
  for (const key of Object.keys(value)) {
    Object.defineProperty(copy, key, {
      value: cloneJsonValue(value[key]),
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return copy;
}

function deepFreeze(value) {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      deepFreeze(item);
    }
    return Object.freeze(value);
  }
  for (const key of Object.keys(value)) {
    deepFreeze(value[key]);
  }
  return Object.freeze(value);
}

const FROZEN_AI_CLIENTS_DATA = deepFreeze(cloneJsonValue(aiClientsData));
const FROZEN_OAUTH_PROVIDERS_DATA = deepFreeze(cloneJsonValue(oauthProvidersData));

export const REGISTRY_VERSION = FROZEN_AI_CLIENTS_DATA.schemaVersion;
export const CHECKED_AT = FROZEN_AI_CLIENTS_DATA.checkedAt;
export const AI_CLIENTS = FROZEN_AI_CLIENTS_DATA.clients;
export const AI_CLIENT_IDS = Object.freeze(AI_CLIENTS.map((client) => client.id));

export const OAUTH_PROVIDERS_VERSION = FROZEN_OAUTH_PROVIDERS_DATA.schemaVersion;
export const OAUTH_PROVIDERS_CHECKED_AT = FROZEN_OAUTH_PROVIDERS_DATA.checkedAt;
export const OAUTH_PROVIDERS = FROZEN_OAUTH_PROVIDERS_DATA.providers;
export const OAUTH_PROVIDER_IDS = Object.freeze(OAUTH_PROVIDERS.map((provider) => provider.id));

export const CLIENT_TIERS = Object.freeze(['oss-team', 'oss-local', 'everyday', 'ide']);
export const FEATURED_GROUPS = Object.freeze(['open', 'closed']);
export const CONFIG_PLATFORMS = Object.freeze(['darwin', 'linux', 'win32']);
export const AI_CLIENT_AUTH_MODES = Object.freeze(['oauth21_dcr', 'pairing_code']);
export const DEFAULT_AI_CONNECTOR_SCOPES = Object.freeze(['mcp:read', 'mcp:tools']);
export const OAUTH_PROVIDER_TIERS = Object.freeze(['featured', 'ai-app', 'community']);

const PRC_EXCLUDED_TOKEN_LIST = [
  'deepseek',
  'qwen',
  'kimi',
  'moonshot',
  'zhipu',
  'zhipuai',
  'bigmodel',
  'glm',
  'minimax',
  'minimaxi',
  'ernie',
  'doubao',
  'trae',
  'baidu',
  'alibaba',
  'aliyun',
  'alibabacloud',
  'aliyuncs',
  'tencent',
  'bytedance',
  'volces',
  'baichuan',
  'sensetime',
  'lingyiwanwu',
];

const PRC_EXCLUDED_TOKEN_SET = new Set(PRC_EXCLUDED_TOKEN_LIST);

function createReadonlySet(values) {
  const set = new Set(values);
  const blockMutation = () => {
    throw new TypeError('Cannot mutate readonly PRC_EXCLUDED_TOKENS set');
  };
  Object.defineProperties(set, {
    add: { value: blockMutation, enumerable: false, writable: false, configurable: false },
    delete: { value: blockMutation, enumerable: false, writable: false, configurable: false },
    clear: { value: blockMutation, enumerable: false, writable: false, configurable: false },
  });
  return Object.freeze(set);
}

export const PRC_EXCLUDED_TOKENS = createReadonlySet(PRC_EXCLUDED_TOKEN_LIST);

export const PRC_BLOCKED_DOMAINS = Object.freeze([
  'deepseek.com',
  'moonshot.ai',
  'moonshot.cn',
  'zhipuai.cn',
  'zhipuai.com',
  'bigmodel.cn',
  'baichuan-ai.com',
  'minimax.chat',
  'minimaxi.com',
  '01.ai',
  'aliyun.com',
  'alibabacloud.com',
  'aliyuncs.com',
  'volces.com',
  'bytedance.com',
  'baidu.com',
  'bcebos.com',
  'tencent.com',
  'qcloud.com',
  'huaweicloud.com',
  'sensetime.com',
  'lingyiwanwu.com',
  'gitee.com',
]);

const VALID_CONFIG_FORMATS = new Set(['json', 'toml', 'yaml', 'portal']);
const VALID_CONFIG_PLATFORMS = new Set(CONFIG_PLATFORMS);
const ALLOWED_POSIX_PATH_VARS = new Set(['XDG_CONFIG_HOME', 'XDG_DATA_HOME']);
const ALLOWED_WIN32_PATH_VARS = new Set(['APPDATA', 'LOCALAPPDATA', 'USERPROFILE']);
const POSIX_VAR_PREFIX_RE = /^\$([A-Z0-9_]+)\//;
const WIN32_VAR_PREFIX_RE = /^%([A-Z0-9_]+)%\\/;
const WIN32_DRIVE_PREFIX_RE = /^[A-Za-z]:/;
const VALID_TRANSPORTS = new Set(['streamable-http', 'stdio']);
const VALID_TIERS = new Set(CLIENT_TIERS);
const VALID_FEATURED_GROUPS = new Set(FEATURED_GROUPS);
const VALID_AUTH_MODES = new Set(AI_CLIENT_AUTH_MODES);
const VALID_OAUTH_TIERS = new Set(OAUTH_PROVIDER_TIERS);
const VALID_OAUTH_CLIENT_AUTH = new Set([
  'client_secret_post',
  'client_secret_basic',
  'apple_client_secret_jwt',
  'pkce_public_or_basic',
]);
const VALID_RESPONSE_MODES = new Set(['form_post']);
const VALID_REMOTE_KINDS = new Set([
  'mcpServers',
  'mcpServersHttp',
  'geminiHttpUrl',
  'clineStreamableHttp',
  'anythingllmMcp',
  'openclawMcp',
  'zedContextServers',
  'opencodeMcp',
  'gooseYaml',
  'hermesYaml',
  'continueYaml',
  'tomlMcpServers',
  'vibeTomlArray',
  'vscodeServers',
  'windsurfServerUrl',
]);
const ALLOWED_DEEPLINK_VARS = new Set(['slug', 'encodedUrl', 'encodedName']);
const ALLOWED_DEEPLINK_SCHEMES = new Set(['goose', 'https']);
const FORBIDDEN_URL_SCHEMES = new Set(['javascript', 'data', 'vbscript', 'file', 'blob', 'about', 'http']);
const SLUG_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const PACKAGE_RE = /^(?:@[a-z0-9._-]+\/)?[a-z0-9][a-z0-9._-]*$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const SCHEME_RE = /^([a-z][a-z0-9+.-]{1,31}):\/\//;
const PLACEHOLDER_RE = /\{([a-zA-Z0-9_]+)\}/g;
const UNSAFE_CLI_CHARS = new Set(['`', '$', '\\', ';', '|', '&', '<', '>', '(', ')', '{', '}', '!', '*', '?', '"', "'", '\r', '\n', '\t', ' ']);
const UNSAFE_URI_CHARS = new Set(['`', '$', '\\', ';', '|', '<', '>', '{', '}', '"', "'", ' ']);

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function hasControlOrLoneSurrogate(text) {
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f) || code === 0x2028 || code === 0x2029) {
      return true;
    }
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(i + 1);
      if (Number.isNaN(next) || next < 0xdc00 || next > 0xdfff) {
        return true;
      }
      i += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}

function tokenizeWords(input) {
  const words = [];
  let current = '';
  const lower = input.toLowerCase();
  for (let i = 0; i < lower.length; i += 1) {
    const ch = lower.charCodeAt(i);
    const isAlnum = (ch >= 48 && ch <= 57) || (ch >= 97 && ch <= 122);
    if (isAlnum) {
      current += lower[i];
    } else if (current) {
      words.push(current);
      current = '';
    }
  }
  if (current) words.push(current);
  return words;
}

function stripTrailingDots(value) {
  let end = value.length;
  while (end > 0 && value.charCodeAt(end - 1) === 46) {
    end -= 1;
  }
  return value.slice(0, end);
}

export function isBlockedPrcHost(hostname) {
  const normalized = stripTrailingDots(String(hostname || '').trim().toLowerCase());
  if (!normalized) return false;
  if (normalized === 'cn' || normalized.endsWith('.cn')) return true;
  if (PRC_BLOCKED_DOMAINS.some((domain) => normalized === domain || normalized.endsWith(`.${domain}`))) {
    return true;
  }
  return normalized.split('.').some((label) => (
    label.split('-').some((part) => PRC_EXCLUDED_TOKEN_SET.has(part))
  ));
}

function hasUnsafeCliOrControlChars(text) {
  if (hasControlOrLoneSurrogate(text)) return true;
  for (let i = 0; i < text.length; i += 1) {
    if (UNSAFE_CLI_CHARS.has(text[i])) {
      return true;
    }
  }
  return false;
}

function hasUnsafeUriOrControlChars(text) {
  if (hasControlOrLoneSurrogate(text)) return true;
  for (let i = 0; i < text.length; i += 1) {
    if (text.charCodeAt(i) <= 32 || UNSAFE_URI_CHARS.has(text[i])) {
      return true;
    }
  }
  return false;
}

function isSafeHttpsUrl(rawUrl, opts = {}) {
  if (typeof rawUrl !== 'string' || rawUrl.slice(0, 8).toLowerCase() !== 'https://') {
    return false;
  }
  const unsafe = opts.allowQueryChars ? hasUnsafeUriOrControlChars(rawUrl) : hasUnsafeCliOrControlChars(rawUrl);
  if (unsafe) {
    return false;
  }
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
    return false;
  }
  return Boolean(parsed.hostname) && !isBlockedPrcHost(parsed.hostname);
}

export function isAllowedAiClient(nameOrId) {
  if (typeof nameOrId !== 'string') return false;
  const raw = nameOrId.trim();
  if (!raw || hasControlOrLoneSurrogate(raw)) return false;
  const words = tokenizeWords(raw);
  if (words.length === 0) return false;
  if (words.some((w) => PRC_EXCLUDED_TOKEN_SET.has(w))) return false;
  const lower = raw.toLowerCase();
  const tokens = lower.split(/[\s/?#:@&()[\],;'"<>=\\]+/);
  return !tokens.some((token) => token && isBlockedPrcHost(token));
}

function buildClientLookup(clients) {
  const byId = new Map();
  const aliasToId = new Map();
  for (const client of clients) {
    byId.set(client.id, client);
    aliasToId.set(client.id, client.id);
    if (Array.isArray(client.aliases)) {
      for (const alias of client.aliases) {
        aliasToId.set(alias, client.id);
      }
    }
  }
  return { byId, aliasToId };
}

function buildOAuthLookup(providers) {
  const byId = new Map();
  for (const provider of providers) {
    byId.set(provider.id, provider);
  }
  return byId;
}

const DEFAULT_CLIENT_LOOKUP = buildClientLookup(AI_CLIENTS);
const DEFAULT_OAUTH_LOOKUP = buildOAuthLookup(OAUTH_PROVIDERS);

export const FEATURED_OPEN_CLIENT_IDS = Object.freeze([
  ...(Array.isArray(FROZEN_AI_CLIENTS_DATA.featured?.open) ? FROZEN_AI_CLIENTS_DATA.featured.open : []),
]);
export const FEATURED_CLOSED_CLIENT_IDS = Object.freeze([
  ...(Array.isArray(FROZEN_AI_CLIENTS_DATA.featured?.closed) ? FROZEN_AI_CLIENTS_DATA.featured.closed : []),
]);
export const FEATURED_CLIENT_IDS = Object.freeze([
  ...FEATURED_OPEN_CLIENT_IDS,
  ...FEATURED_CLOSED_CLIENT_IDS,
]);
export const FEATURED_OPEN_CLIENTS = Object.freeze(
  FEATURED_OPEN_CLIENT_IDS.map((id) => DEFAULT_CLIENT_LOOKUP.byId.get(id)).filter(Boolean),
);
export const FEATURED_CLOSED_CLIENTS = Object.freeze(
  FEATURED_CLOSED_CLIENT_IDS.map((id) => DEFAULT_CLIENT_LOOKUP.byId.get(id)).filter(Boolean),
);

export function resolveClientId(idOrAlias) {
  const clean = String(idOrAlias || '').trim().toLowerCase();
  if (!clean) return null;
  return DEFAULT_CLIENT_LOOKUP.aliasToId.get(clean) || null;
}

export function getClient(idOrAlias) {
  const canonical = resolveClientId(idOrAlias);
  return canonical ? (DEFAULT_CLIENT_LOOKUP.byId.get(canonical) || null) : null;
}

export function isOAuthProviderId(id) {
  if (typeof id !== 'string') return false;
  return DEFAULT_OAUTH_LOOKUP.has(id.trim().toLowerCase());
}

export function getOAuthProvider(id) {
  if (typeof id !== 'string') return null;
  const clean = id.trim().toLowerCase();
  if (!clean || hasControlOrLoneSurrogate(clean)) return null;
  return DEFAULT_OAUTH_LOOKUP.get(clean) || null;
}

export function filterClientsForApp(ids) {
  if (!Array.isArray(ids) || ids.length === 0) {
    throw new TypeError('filterClientsForApp requires a non-empty array of client IDs');
  }
  const seen = new Set();
  const out = [];
  for (const rawId of ids) {
    if (!isAllowedAiClient(rawId)) {
      throw new TypeError(`China-hosted AI platforms remain excluded: ${rawId}`);
    }
    const resolved = getClient(rawId);
    if (!resolved) {
      throw new TypeError(`Unknown AI client ID: ${rawId}`);
    }
    if (!seen.has(resolved.id)) {
      seen.add(resolved.id);
      out.push(resolved);
    }
  }
  return out;
}

function escapeTomlString(value) {
  return String(value)
    .replaceAll('\\', '\\\\')
    .replaceAll('"', '\\"')
    .replaceAll('\n', '\\n')
    .replaceAll('\r', '\\r')
    .replaceAll('\t', '\\t');
}

function escapeYamlDoubleQuoted(value) {
  return escapeTomlString(value);
}

function fillTemplate(template, vars) {
  if (template === null || template === undefined) return null;
  return String(template).replace(PLACEHOLDER_RE, (match, key) => (
    Object.hasOwn(vars, key) ? String(vars[key]) : match
  ));
}

function assertSafeNullableText(value, label) {
  if (value === null) return;
  if (typeof value !== 'string' || !value.trim() || hasControlOrLoneSurrogate(value)) {
    throw new TypeError(`${label} must be null or a non-empty string without control characters`);
  }
}

function assertSafeDeeplinkTemplate(template, label) {
  if (template === null) return;
  if (typeof template !== 'string' || !template.trim() || hasControlOrLoneSurrogate(template)) {
    throw new TypeError(`${label} must be null or a safe deeplink URI template`);
  }
  for (let i = 0; i < template.length; i += 1) {
    if (template.charCodeAt(i) <= 32) {
      throw new TypeError(`${label} cannot contain whitespace`);
    }
  }
  const lower = template.toLowerCase();
  const schemeMatch = SCHEME_RE.exec(lower);
  if (!schemeMatch) {
    throw new TypeError(`${label} must include an explicit URI scheme (e.g. goose://)`);
  }
  const scheme = schemeMatch[1];
  if (FORBIDDEN_URL_SCHEMES.has(scheme) || !ALLOWED_DEEPLINK_SCHEMES.has(scheme)) {
    throw new TypeError(`${label} uses disallowed scheme: ${scheme}`);
  }
  if (scheme === 'https') {
    const sampleUrl = template.replace(PLACEHOLDER_RE, 'demo');
    if (!isSafeHttpsUrl(sampleUrl, { allowQueryChars: true })) {
      throw new TypeError(`${label} https:// target must be a safe non-PRC host`);
    }
  }
  for (const match of template.matchAll(PLACEHOLDER_RE)) {
    if (!ALLOWED_DEEPLINK_VARS.has(match[1])) {
      throw new TypeError(`${label} contains unsafe deeplink placeholder: {${match[1]}}`);
    }
  }
}

function isValidDateString(value) {
  return typeof value === 'string' && DATE_RE.test(value);
}

function validateOAuthProviderEntry(provider) {
  if (!isPlainObject(provider) || typeof provider.id !== 'string' || !SLUG_RE.test(provider.id)) {
    throw new TypeError(`Invalid OAuth provider id: ${provider?.id}`);
  }
  if (typeof provider.label !== 'string' || !provider.label.trim() || hasControlOrLoneSurrogate(provider.label)) {
    throw new TypeError(`OAuth provider ${provider.id} label must be a non-empty string`);
  }
  if (!VALID_OAUTH_TIERS.has(provider.tier)) {
    throw new TypeError(`OAuth provider ${provider.id} has invalid tier: ${provider.tier}`);
  }
  if (typeof provider.shortNote !== 'string' || !provider.shortNote.trim() || hasControlOrLoneSurrogate(provider.shortNote)) {
    throw new TypeError(`OAuth provider ${provider.id} shortNote must be a non-empty string`);
  }
  if (!isSafeHttpsUrl(provider.authorizeUrl, { allowQueryChars: true })) {
    throw new TypeError(`OAuth provider ${provider.id} authorizeUrl must be a safe https:// URL`);
  }
  if (!isSafeHttpsUrl(provider.tokenUrl, { allowQueryChars: true })) {
    throw new TypeError(`OAuth provider ${provider.id} tokenUrl must be a safe https:// URL`);
  }
  for (const optionalUrlField of ['userinfoUrl', 'jwksUrl', 'issuer']) {
    const val = provider[optionalUrlField];
    if (val !== null && val !== undefined && !isSafeHttpsUrl(val, { allowQueryChars: true })) {
      throw new TypeError(`OAuth provider ${provider.id} ${optionalUrlField} must be null or a safe https:// URL`);
    }
  }
  if (!isSafeHttpsUrl(provider.docUrl, { allowQueryChars: true })) {
    throw new TypeError(`OAuth provider ${provider.id} docUrl must be a safe https:// URL`);
  }
  if (typeof provider.scope !== 'string' || !provider.scope.trim() || hasControlOrLoneSurrogate(provider.scope)) {
    throw new TypeError(`OAuth provider ${provider.id} scope must be a non-empty string`);
  }
  if (typeof provider.pkce !== 'boolean') {
    throw new TypeError(`OAuth provider ${provider.id} pkce must be boolean`);
  }
  if (typeof provider.oidc !== 'boolean') {
    throw new TypeError(`OAuth provider ${provider.id} oidc must be boolean`);
  }
  if (provider.responseMode !== null && !VALID_RESPONSE_MODES.has(provider.responseMode)) {
    throw new TypeError(`OAuth provider ${provider.id} has invalid responseMode: ${provider.responseMode}`);
  }
  if (!VALID_OAUTH_CLIENT_AUTH.has(provider.clientAuth)) {
    throw new TypeError(`OAuth provider ${provider.id} has invalid clientAuth: ${provider.clientAuth}`);
  }
  if (!isValidDateString(provider.checkedAt)) {
    throw new TypeError(`OAuth provider ${provider.id} checkedAt must use YYYY-MM-DD`);
  }
  if (!isAllowedAiClient(provider.id) || !isAllowedAiClient(provider.label)) {
    throw new TypeError(`OAuth provider violates PRC guardrail: ${provider.id}`);
  }
}

export function validateOAuthProvidersRegistry(registry = FROZEN_OAUTH_PROVIDERS_DATA) {
  if (!isPlainObject(registry)) {
    throw new TypeError('OAuth providers registry must be an object');
  }
  if (typeof registry.schemaVersion !== 'string' || !registry.schemaVersion.trim()) {
    throw new TypeError('OAuth providers registry missing schemaVersion');
  }
  if (!isValidDateString(registry.checkedAt)) {
    throw new TypeError('OAuth providers registry checkedAt must use YYYY-MM-DD');
  }
  if (!Array.isArray(registry.providers) || registry.providers.length === 0) {
    throw new TypeError('OAuth providers registry providers must be a non-empty array');
  }
  const ids = new Set();
  for (const provider of registry.providers) {
    validateOAuthProviderEntry(provider);
    if (ids.has(provider.id)) {
      throw new TypeError(`Duplicate OAuth provider id: ${provider.id}`);
    }
    ids.add(provider.id);
  }
  return { count: registry.providers.length, checkedAt: registry.checkedAt, ids };
}

export function groupOAuthProvidersByTier(providers = OAUTH_PROVIDERS) {
  if (!Array.isArray(providers)) {
    throw new TypeError('groupOAuthProvidersByTier requires an array of providers');
  }
  const groups = {
    featured: [],
    'ai-app': [],
    community: [],
  };
  for (const provider of providers) {
    if (!VALID_OAUTH_TIERS.has(provider?.tier)) {
      throw new TypeError(`Invalid OAuth provider tier: ${provider?.tier}`);
    }
    groups[provider.tier].push(provider);
  }
  return groups;
}

function validateConfigPathTemplate(template, platform, clientId) {
  if (template === null) return;
  if (typeof template !== 'string' || !template.trim() || template !== template.trim() || hasControlOrLoneSurrogate(template)) {
    throw new TypeError(`Client ${clientId} configPaths.${platform} must be null or a non-empty trimmed string without control characters`);
  }
  if (platform === 'darwin' || platform === 'linux') {
    if (template.includes('\\') || template.startsWith('/') || template.includes('%')) {
      throw new TypeError(`Client ${clientId} configPaths.${platform} must use portable relative, ~/, or XDG POSIX syntax`);
    }
    let remainder = template;
    if (template.startsWith('$')) {
      const match = POSIX_VAR_PREFIX_RE.exec(template);
      if (!match || !ALLOWED_POSIX_PATH_VARS.has(match[1])) {
        throw new TypeError(`Client ${clientId} configPaths.${platform} uses disallowed env placeholder: ${template}`);
      }
      remainder = template.slice(match[0].length);
      if (remainder.includes('$')) {
        throw new TypeError(`Client ${clientId} configPaths.${platform} contains extra "$" placeholder syntax`);
      }
    } else if (template.includes('$')) {
      throw new TypeError(`Client ${clientId} configPaths.${platform} contains disallowed "$" placeholder syntax`);
    } else if (template.startsWith('~')) {
      if (!template.startsWith('~/')) {
        throw new TypeError(`Client ${clientId} configPaths.${platform} must use "~/" prefix`);
      }
      remainder = template.slice(2);
    }
    const segments = remainder.split('/');
    if (segments.length === 0 || segments.some((seg) => !seg || seg === '.' || seg === '..')) {
      throw new TypeError(`Client ${clientId} configPaths.${platform} contains invalid or traversal path segment: ${template}`);
    }
    return;
  }

  if (template.includes('/') || template.startsWith('\\') || WIN32_DRIVE_PREFIX_RE.test(template) || template.includes('$')) {
    throw new TypeError(`Client ${clientId} configPaths.win32 must use portable relative, ~\\, or %VAR%\\ Windows syntax`);
  }
  let remainder = template;
  if (template.startsWith('%')) {
    const match = WIN32_VAR_PREFIX_RE.exec(template);
    if (!match || !ALLOWED_WIN32_PATH_VARS.has(match[1])) {
      throw new TypeError(`Client ${clientId} configPaths.win32 uses disallowed env placeholder: ${template}`);
    }
    remainder = template.slice(match[0].length);
    if (remainder.includes('%')) {
      throw new TypeError(`Client ${clientId} configPaths.win32 contains extra "%" placeholder syntax`);
    }
  } else if (template.includes('%')) {
    throw new TypeError(`Client ${clientId} configPaths.win32 contains disallowed "%" placeholder syntax`);
  } else if (template.startsWith('~')) {
    if (!template.startsWith('~\\')) {
      throw new TypeError(`Client ${clientId} configPaths.win32 must use "~\\" prefix`);
    }
    remainder = template.slice(2);
  }
  const segments = remainder.split('\\');
  if (segments.length === 0 || segments.some((seg) => !seg || seg === '.' || seg === '..')) {
    throw new TypeError(`Client ${clientId} configPaths.win32 contains invalid or traversal path segment: ${template}`);
  }
}

function validateConfigPaths(configPaths, configFormat, clientId) {
  if (configPaths === undefined || configPaths === null) return;
  if (configFormat === 'portal') {
    throw new TypeError(`Portal client ${clientId} must not define configPaths`);
  }
  if (!isPlainObject(configPaths)) {
    throw new TypeError(`Client ${clientId} configPaths must be null or an object with darwin, linux, and win32 keys`);
  }
  for (const key of Object.keys(configPaths)) {
    if (!VALID_CONFIG_PLATFORMS.has(key)) {
      throw new TypeError(`Client ${clientId} configPaths contains unsupported platform key: ${key}`);
    }
  }
  let nonNullCount = 0;
  for (const platform of CONFIG_PLATFORMS) {
    if (!Object.hasOwn(configPaths, platform)) {
      throw new TypeError(`Client ${clientId} configPaths missing required platform key: ${platform}`);
    }
    const template = configPaths[platform];
    validateConfigPathTemplate(template, platform, clientId);
    if (template !== null) {
      nonNullCount += 1;
    }
  }
  if (nonNullCount === 0) {
    throw new TypeError(`Client ${clientId} configPaths must specify at least one non-null platform template`);
  }
}

function validateClientEntry(client, knownOAuthIds = DEFAULT_OAUTH_LOOKUP) {
  if (!isPlainObject(client) || typeof client.id !== 'string' || !SLUG_RE.test(client.id)) {
    throw new TypeError(`Invalid client id: ${client?.id}`);
  }
  if (typeof client.name !== 'string' || !client.name.trim() || hasControlOrLoneSurrogate(client.name)) {
    throw new TypeError(`Client ${client.id} name must be a non-empty string without control characters`);
  }
  if (!isAllowedAiClient(client.id) || !isAllowedAiClient(client.name)) {
    throw new TypeError(`Client violates PRC guardrail: ${client.id}`);
  }
  if (!isValidDateString(client.checkedAt)) {
    throw new TypeError(`Client ${client.id} checkedAt must use YYYY-MM-DD`);
  }
  if (!isSafeHttpsUrl(client.docUrl, { allowQueryChars: true })) {
    throw new TypeError(`Client ${client.id} docUrl must be a safe https:// URL`);
  }
  if (typeof client.configPath !== 'string' || !client.configPath.trim() || hasControlOrLoneSurrogate(client.configPath)) {
    throw new TypeError(`Client ${client.id} configPath must be a non-empty string without control characters`);
  }
  if (!VALID_CONFIG_FORMATS.has(client.configFormat)) {
    throw new TypeError(`Client ${client.id} has invalid configFormat: ${client.configFormat}`);
  }
  validateConfigPaths(client.configPaths, client.configFormat, client.id);
  if (!VALID_REMOTE_KINDS.has(client.remoteConfigKind)) {
    throw new TypeError(`Client ${client.id} has invalid remoteConfigKind: ${client.remoteConfigKind}`);
  }
  if (!Array.isArray(client.transports) || client.transports.length === 0 || !client.transports.every((t) => VALID_TRANSPORTS.has(t))) {
    throw new TypeError(`Client ${client.id} has invalid transports`);
  }
  if (typeof client.storeSafe !== 'boolean') {
    throw new TypeError(`Client ${client.id} storeSafe must be boolean`);
  }
  if (!Array.isArray(client.aliases)) {
    throw new TypeError(`Client ${client.id} aliases must be an array`);
  }
  for (const alias of client.aliases) {
    if (typeof alias !== 'string' || !SLUG_RE.test(alias) || !isAllowedAiClient(alias)) {
      throw new TypeError(`Client ${client.id} has invalid alias: ${alias}`);
    }
  }
  assertSafeNullableText(client.remoteCliTemplate, `Client ${client.id} remoteCliTemplate`);
  assertSafeNullableText(client.stdioCliTemplate, `Client ${client.id} stdioCliTemplate`);
  assertSafeDeeplinkTemplate(client.deeplinkTemplate, `Client ${client.id} deeplinkTemplate`);
  if (!Array.isArray(client.stepsTemplate)) {
    throw new TypeError(`Client ${client.id} stepsTemplate must be an array`);
  }
  for (let i = 0; i < client.stepsTemplate.length; i += 1) {
    const step = client.stepsTemplate[i];
    if (typeof step !== 'string' || !step.trim() || hasControlOrLoneSurrogate(step)) {
      throw new TypeError(`Client ${client.id} stepsTemplate[${i}] must be a non-empty string without control characters`);
    }
  }
  if (client.tier !== undefined && !VALID_TIERS.has(client.tier)) {
    throw new TypeError(`Client ${client.id} has invalid tier: ${client.tier}`);
  }
  for (const flag of ['oss', 'localOpenWeight', 'mcpApps', 'recommended']) {
    if (client[flag] !== undefined && typeof client[flag] !== 'boolean') {
      throw new TypeError(`Client ${client.id} ${flag} must be boolean when provided`);
    }
  }
  const hasFeaturedGroup = client.featuredGroup !== undefined && client.featuredGroup !== null;
  const hasFeaturedRank = client.featuredRank !== undefined && client.featuredRank !== null;
  if (hasFeaturedGroup !== hasFeaturedRank) {
    throw new TypeError(`Client ${client.id} must set both featuredGroup and featuredRank or neither`);
  }
  if (hasFeaturedGroup) {
    if (!VALID_FEATURED_GROUPS.has(client.featuredGroup)) {
      throw new TypeError(`Client ${client.id} has invalid featuredGroup: ${client.featuredGroup}`);
    }
    if (!Number.isInteger(client.featuredRank) || client.featuredRank < 1) {
      throw new TypeError(`Client ${client.id} featuredRank must be a positive integer`);
    }
    if (client.featuredGroup === 'open' && (client.oss !== true || client.localOpenWeight !== true)) {
      throw new TypeError(`Client ${client.id} featuredGroup "open" requires oss: true and localOpenWeight: true`);
    }
    if (client.featuredGroup === 'closed' && (client.oss !== false || client.localOpenWeight !== false)) {
      throw new TypeError(`Client ${client.id} featuredGroup "closed" requires oss: false and localOpenWeight: false`);
    }
  }
  if (client.licenseNote !== undefined) {
    assertSafeNullableText(client.licenseNote, `Client ${client.id} licenseNote`);
  }
  if (!Array.isArray(client.authModes) || client.authModes.length === 0 || !client.authModes.every((m) => VALID_AUTH_MODES.has(m))) {
    throw new TypeError(`Client ${client.id} has invalid authModes`);
  }
  if (client.recommendedOAuthProvider !== null && !knownOAuthIds.has(client.recommendedOAuthProvider)) {
    throw new TypeError(`Client ${client.id} references unknown recommendedOAuthProvider: ${client.recommendedOAuthProvider}`);
  }
  if (!Array.isArray(client.fallbackOAuthProviders) || client.fallbackOAuthProviders.length === 0) {
    throw new TypeError(`Client ${client.id} fallbackOAuthProviders must be a non-empty array`);
  }
  for (const providerId of client.fallbackOAuthProviders) {
    if (typeof providerId !== 'string' || !knownOAuthIds.has(providerId)) {
      throw new TypeError(`Client ${client.id} references unknown fallbackOAuthProvider: ${providerId}`);
    }
  }
  if (!Array.isArray(client.defaultScopes) || client.defaultScopes.length === 0) {
    throw new TypeError(`Client ${client.id} defaultScopes must be a non-empty array`);
  }
  for (const scope of client.defaultScopes) {
    if (typeof scope !== 'string' || !scope.trim() || hasControlOrLoneSurrogate(scope)) {
      throw new TypeError(`Client ${client.id} has invalid scope: ${scope}`);
    }
  }
}

function renderRemoteConfig(client, { slug, name, url }) {
  switch (client.remoteConfigKind) {
    case 'mcpServers':
      return JSON.stringify({ mcpServers: { [slug]: { url } } }, null, 2);
    case 'mcpServersHttp':
      return JSON.stringify({ mcpServers: { [slug]: { type: 'http', url } } }, null, 2);
    case 'geminiHttpUrl':
      return JSON.stringify({ mcpServers: { [slug]: { httpUrl: url } } }, null, 2);
    case 'clineStreamableHttp':
      return JSON.stringify({ mcpServers: { [slug]: { type: 'streamableHttp', url } } }, null, 2);
    case 'anythingllmMcp':
      return JSON.stringify({ mcpServers: { [slug]: { type: 'streamable', url } } }, null, 2);
    case 'openclawMcp':
      return JSON.stringify(
        { mcp: { servers: { [slug]: { url, transport: 'streamable-http', auth: 'oauth' } } } },
        null,
        2,
      );
    case 'zedContextServers':
      return JSON.stringify({ context_servers: { [slug]: { url } } }, null, 2);
    case 'opencodeMcp':
      return JSON.stringify({ mcp: { [slug]: { type: 'remote', url } } }, null, 2);
    case 'vscodeServers':
      return JSON.stringify({ servers: { [slug]: { type: 'http', url } } }, null, 2);
    case 'windsurfServerUrl':
      return JSON.stringify({ mcpServers: { [slug]: { serverUrl: url } } }, null, 2);
    case 'tomlMcpServers':
      return `[mcp_servers.${slug}]\nurl = "${escapeTomlString(url)}"`;
    case 'vibeTomlArray':
      return `[[mcp_servers]]\nname = "${escapeTomlString(slug)}"\ntransport = "streamable-http"\nurl = "${escapeTomlString(url)}"`;
    case 'gooseYaml':
      return [
        'extensions:',
        `  ${slug}:`,
        `    name: "${escapeYamlDoubleQuoted(name)}"`,
        '    type: streamable_http',
        `    uri: "${escapeYamlDoubleQuoted(url)}"`,
        '    enabled: true',
      ].join('\n');
    case 'hermesYaml':
      return [
        'mcp_servers:',
        `  ${slug}:`,
        `    url: "${escapeYamlDoubleQuoted(url)}"`,
        '    auth: oauth',
      ].join('\n');
    case 'continueYaml':
      return [
        'mcpServers:',
        `  - name: "${escapeYamlDoubleQuoted(slug)}"`,
        '    type: streamable-http',
        `    url: "${escapeYamlDoubleQuoted(url)}"`,
      ].join('\n');
    default:
      throw new TypeError(`Unsupported remoteConfigKind: ${client.remoteConfigKind}`);
  }
}

function renderStdioConfig(client, { slug, name, pkg }) {
  if (!pkg) return null;
  switch (client.remoteConfigKind) {
    case 'mcpServers':
    case 'mcpServersHttp':
    case 'geminiHttpUrl':
    case 'clineStreamableHttp':
    case 'anythingllmMcp':
    case 'windsurfServerUrl':
      return JSON.stringify({ mcpServers: { [slug]: { command: 'npx', args: ['-y', pkg] } } }, null, 2);
    case 'openclawMcp':
      return JSON.stringify({ mcp: { servers: { [slug]: { command: 'npx', args: ['-y', pkg] } } } }, null, 2);
    case 'zedContextServers':
      return JSON.stringify({ context_servers: { [slug]: { command: 'npx', args: ['-y', pkg] } } }, null, 2);
    case 'opencodeMcp':
      return JSON.stringify({ mcp: { [slug]: { type: 'local', command: ['npx', '-y', pkg], environment: {} } } }, null, 2);
    case 'vscodeServers':
      return JSON.stringify({ servers: { [slug]: { type: 'stdio', command: 'npx', args: ['-y', pkg] } } }, null, 2);
    case 'tomlMcpServers':
      return `[mcp_servers.${slug}]\ncommand = "npx"\nargs = ["-y", "${escapeTomlString(pkg)}"]`;
    case 'vibeTomlArray':
      return `[[mcp_servers]]\nname = "${escapeTomlString(slug)}"\ntransport = "stdio"\ncommand = "npx"\nargs = ["-y", "${escapeTomlString(pkg)}"]`;
    case 'gooseYaml':
      return [
        'extensions:',
        `  ${slug}:`,
        `    name: "${escapeYamlDoubleQuoted(name)}"`,
        '    type: stdio',
        '    cmd: npx',
        '    args:',
        '      - "-y"',
        `      - "${escapeYamlDoubleQuoted(pkg)}"`,
        '    enabled: true',
      ].join('\n');
    case 'hermesYaml':
      return [
        'mcp_servers:',
        `  ${slug}:`,
        '    command: npx',
        '    args:',
        '      - "-y"',
        `      - "${escapeYamlDoubleQuoted(pkg)}"`,
      ].join('\n');
    case 'continueYaml':
      return [
        'mcpServers:',
        `  - name: "${escapeYamlDoubleQuoted(slug)}"`,
        '    command: npx',
        '    args:',
        '      - "-y"',
        `      - "${escapeYamlDoubleQuoted(pkg)}"`,
      ].join('\n');
    default:
      return null;
  }
}

export function renderClientRecipe(clientOrId, appConfig) {
  const client = typeof clientOrId === 'string' ? getClient(clientOrId) : clientOrId;
  if (!client || !isPlainObject(client)) {
    throw new TypeError(`Unknown AI client: ${String(clientOrId)}`);
  }
  validateClientEntry(client);
  if (!isPlainObject(appConfig)) {
    throw new TypeError('appConfig must be an object');
  }
  const slug = String(appConfig.slug || '').trim().toLowerCase();
  if (!SLUG_RE.test(slug)) {
    throw new TypeError(`Invalid appConfig.slug: ${appConfig.slug}`);
  }
  if (typeof appConfig.name !== 'string') {
    throw new TypeError('appConfig.name must be a non-empty string');
  }
  const name = appConfig.name.trim();
  if (!name || hasControlOrLoneSurrogate(name)) {
    throw new TypeError('appConfig.name must be a non-empty string without control characters or unpaired surrogates');
  }
  const url = String(appConfig.mcpUrl || '').trim();
  if (!isSafeHttpsUrl(url)) {
    throw new TypeError(`appConfig.mcpUrl must be a valid non-PRC https:// URL without spaces, quotes, or credentials: ${appConfig.mcpUrl}`);
  }
  let pkg = null;
  if (appConfig.stdioPackage !== undefined && appConfig.stdioPackage !== null && appConfig.stdioPackage !== '') {
    const cleanPkg = String(appConfig.stdioPackage).trim();
    if (!PACKAGE_RE.test(cleanPkg) || cleanPkg.includes('..')) {
      throw new TypeError(`Invalid appConfig.stdioPackage: ${cleanPkg}`);
    }
    pkg = cleanPkg;
  }

  const vars = {
    slug,
    name,
    url,
    pkg: pkg || '',
    encodedUrl: encodeURIComponent(url),
    encodedName: encodeURIComponent(name),
  };

  const supportsStdio = client.transports.includes('stdio');

  const rawAlias = typeof clientOrId === 'string' ? clientOrId.trim().toLowerCase() : '';
  const remoteClient = rawAlias === 'claude-code'
    ? { ...client, remoteConfigKind: 'mcpServersHttp' }
    : client;

  return {
    id: client.id,
    name: client.name,
    configPath: client.configPath,
    configPaths: client.configPaths ? { ...client.configPaths } : null,
    configFormat: client.configFormat,
    docUrl: client.docUrl,
    checkedAt: client.checkedAt,
    tier: client.tier ?? 'everyday',
    oss: Boolean(client.oss),
    localOpenWeight: Boolean(client.localOpenWeight),
    mcpApps: Boolean(client.mcpApps),
    recommended: Boolean(client.recommended),
    featuredGroup: client.featuredGroup ?? null,
    featuredRank: client.featuredRank ?? null,
    licenseNote: client.licenseNote ?? null,
    authModes: [...client.authModes],
    recommendedOAuthProvider: client.recommendedOAuthProvider ?? null,
    fallbackOAuthProviders: [...client.fallbackOAuthProviders],
    defaultScopes: [...client.defaultScopes],
    deeplink: fillTemplate(client.deeplinkTemplate, vars),
    remoteCli: fillTemplate(client.remoteCliTemplate, vars),
    stdioCli: supportsStdio && pkg ? fillTemplate(client.stdioCliTemplate, vars) : null,
    remoteConfig: renderRemoteConfig(remoteClient, { slug, name, url }),
    stdioConfig: supportsStdio ? renderStdioConfig(client, { slug, name, pkg }) : null,
    steps: client.stepsTemplate.map((step) => fillTemplate(step, vars)),
  };
}

export function groupClientsByTier(clients = AI_CLIENTS) {
  if (!Array.isArray(clients)) {
    throw new TypeError('groupClientsByTier requires an array of clients');
  }
  const groups = {
    'oss-team': [],
    'oss-local': [],
    everyday: [],
    ide: [],
  };
  for (const client of clients) {
    const tier = VALID_TIERS.has(client?.tier) ? client.tier : 'everyday';
    groups[tier].push(client);
  }
  return groups;
}

export function getFeaturedClients(clients = AI_CLIENTS) {
  if (!Array.isArray(clients)) {
    throw new TypeError('getFeaturedClients requires an array of clients');
  }
  const sortByRank = (a, b) => (a.featuredRank ?? Number.MAX_SAFE_INTEGER) - (b.featuredRank ?? Number.MAX_SAFE_INTEGER);
  const open = clients.filter((client) => client?.featuredGroup === 'open').sort(sortByRank);
  const closed = clients.filter((client) => client?.featuredGroup === 'closed').sort(sortByRank);
  return { open, closed };
}

export function validateRegistry(registry = FROZEN_AI_CLIENTS_DATA, oauthRegistry = FROZEN_OAUTH_PROVIDERS_DATA) {
  if (!isPlainObject(registry)) {
    throw new TypeError('Registry must be an object');
  }
  if (typeof registry.schemaVersion !== 'string' || !registry.schemaVersion.trim()) {
    throw new TypeError('Registry missing schemaVersion');
  }
  if (!isValidDateString(registry.checkedAt)) {
    throw new TypeError('Registry checkedAt must use YYYY-MM-DD');
  }
  if (!Array.isArray(registry.clients) || registry.clients.length === 0) {
    throw new TypeError('Registry clients must be a non-empty array');
  }
  const oauthSummary = validateOAuthProvidersRegistry(oauthRegistry);
  const ids = new Set();
  const aliases = new Set();
  const byId = new Map();
  const featuredRanks = {
    open: new Set(),
    closed: new Set(),
  };

  for (const client of registry.clients) {
    validateClientEntry(client, oauthSummary.ids);
    if (ids.has(client.id) || aliases.has(client.id)) {
      throw new TypeError(`Duplicate client id or alias collision: ${client.id}`);
    }
    ids.add(client.id);
    aliases.add(client.id);
    byId.set(client.id, client);
    if (client.featuredGroup) {
      const rankSet = featuredRanks[client.featuredGroup];
      if (rankSet.has(client.featuredRank)) {
        throw new TypeError(`Duplicate featuredRank ${client.featuredRank} in group "${client.featuredGroup}"`);
      }
      rankSet.add(client.featuredRank);
    }
    for (const alias of client.aliases) {
      if (ids.has(alias) || aliases.has(alias)) {
        throw new TypeError(`Duplicate alias in registry: ${alias}`);
      }
      aliases.add(alias);
    }
  }

  let featuredOpenCount = featuredRanks.open.size;
  let featuredClosedCount = featuredRanks.closed.size;

  if (registry.featured !== undefined) {
    if (!isPlainObject(registry.featured)) {
      throw new TypeError('Registry featured must be an object with open and closed arrays');
    }
    const seenFeatured = new Set();
    for (const group of FEATURED_GROUPS) {
      const list = registry.featured[group];
      if (!Array.isArray(list) || list.length === 0) {
        throw new TypeError(`Registry featured.${group} must be a non-empty array`);
      }
      for (let i = 0; i < list.length; i += 1) {
        const featuredId = list[i];
        if (typeof featuredId !== 'string' || !byId.has(featuredId)) {
          throw new TypeError(`Registry featured.${group}[${i}] references unknown client id: ${featuredId}`);
        }
        if (seenFeatured.has(featuredId)) {
          throw new TypeError(`Duplicate featured client id: ${featuredId}`);
        }
        seenFeatured.add(featuredId);
        const client = byId.get(featuredId);
        if (client.featuredGroup !== group || client.featuredRank !== i + 1) {
          throw new TypeError(
            `Featured mismatch for "${featuredId}": expected (${group}, ${i + 1}), got (${client.featuredGroup}, ${client.featuredRank})`,
          );
        }
      }
      if (featuredRanks[group].size !== list.length) {
        throw new TypeError(`Registry featured.${group} count (${list.length}) does not match client metadata (${featuredRanks[group].size})`);
      }
    }
    featuredOpenCount = registry.featured.open.length;
    featuredClosedCount = registry.featured.closed.length;
  }

  return {
    count: registry.clients.length,
    oauthProviderCount: oauthSummary.count,
    featuredOpenCount,
    featuredClosedCount,
    checkedAt: registry.checkedAt,
  };
}
