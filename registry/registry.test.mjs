// SPDX-License-Identifier: Apache-2.0

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as rootApi from '../index.mjs';
import {
  AI_CLIENT_AUTH_MODES,
  AI_CLIENT_IDS,
  AI_CLIENTS,
  CHECKED_AT,
  CLIENT_TIERS,
  CONFIG_PLATFORMS,
  DEFAULT_AI_CONNECTOR_SCOPES,
  FEATURED_CLIENT_IDS,
  FEATURED_CLOSED_CLIENT_IDS,
  FEATURED_CLOSED_CLIENTS,
  FEATURED_GROUPS,
  FEATURED_OPEN_CLIENT_IDS,
  FEATURED_OPEN_CLIENTS,
  filterClientsForApp,
  getClient,
  getFeaturedClients,
  getOAuthProvider,
  groupClientsByTier,
  groupOAuthProvidersByTier,
  isAllowedAiClient,
  isBlockedPrcHost,
  isOAuthProviderId,
  OAUTH_PROVIDER_IDS,
  OAUTH_PROVIDER_TIERS,
  OAUTH_PROVIDERS,
  OAUTH_PROVIDERS_CHECKED_AT,
  OAUTH_PROVIDERS_VERSION,
  PRC_BLOCKED_DOMAINS,
  PRC_EXCLUDED_TOKENS,
  REGISTRY_VERSION,
  renderClientRecipe,
  resolveClientId,
  validateOAuthProvidersRegistry,
  validateRegistry,
} from './index.mjs';

test('root index.mjs re-exports registry API cleanly and has zero node:* imports', () => {
  assert.equal(rootApi.AI_CLIENTS, AI_CLIENTS);
  assert.equal(rootApi.OAUTH_PROVIDERS, OAUTH_PROVIDERS);
  assert.equal(rootApi.PRC_BLOCKED_DOMAINS, PRC_BLOCKED_DOMAINS);

  for (const rel of ['../index.mjs', './index.mjs']) {
    const source = readFileSync(new URL(rel, import.meta.url), 'utf8');
    assert.equal(/(?:from|import\s*\()\s*['"]node:/.test(source), false, `${rel} must not import node:* builtins`);
    assert.equal(source.includes('structuredClone'), false, `${rel} must not rely on structuredClone`);
  }
});

test('registry/ai-clients.json validates with 33 unique non-PRC open-weight-first entries and locked Top 7 metadata', () => {
  const summary = validateRegistry();
  assert.equal(summary.count, 33);
  assert.equal(summary.oauthProviderCount, 15);
  assert.equal(summary.featuredOpenCount, 7);
  assert.equal(summary.featuredClosedCount, 7);
  assert.equal(summary.checkedAt, '2026-12-31');
  assert.equal(REGISTRY_VERSION, '1.3.0');
  assert.equal(CHECKED_AT, '2026-12-31');
  assert.equal(AI_CLIENTS.length, 33);
  assert.equal(new Set(AI_CLIENT_IDS).size, 33);
  assert.deepEqual(AI_CLIENT_IDS, [
    'hermes',
    'goose',
    'openclaw',
    'openhands',
    'opencode',
    'mistral-vibe',
    'kilo',
    'cline',
    'jan',
    'zed',
    'anythingllm',
    'ollama',
    'lmstudio',
    'open-webui',
    'continue',
    'paperclip',
    'librechat',
    'boodlebox',
    'claude',
    'gemini',
    'antigravity',
    'openai',
    'grok',
    'devin',
    'github-copilot',
    'm365-copilot',
    'kiro',
    'codex',
    'grok-chat',
    'perplexity',
    'jetbrains-ai',
    'raycast',
    'warp',
  ]);
  assert.equal(AI_CLIENTS.slice(0, 17).every((c) => c.localOpenWeight === true), true);
  assert.equal(AI_CLIENTS.slice(17).every((c) => c.localOpenWeight === false), true);
  assert.deepEqual(AI_CLIENT_AUTH_MODES, ['oauth21_dcr', 'pairing_code']);
  assert.deepEqual(DEFAULT_AI_CONNECTOR_SCOPES, ['mcp:read', 'mcp:tools']);

  const groups = groupClientsByTier();
  assert.deepEqual(Object.keys(groups), [...CLIENT_TIERS]);
  assert.equal(groups['oss-team'].length, 11);
  assert.equal(groups['oss-local'].length, 4);
  assert.equal(groups.everyday.length, 10);
  assert.equal(groups.ide.length, 8);

  assert.deepEqual(FEATURED_GROUPS, ['open', 'closed']);
  assert.deepEqual(FEATURED_OPEN_CLIENT_IDS, [
    'hermes',
    'openclaw',
    'opencode',
    'openhands',
    'anythingllm',
    'goose',
    'zed',
  ]);
  assert.deepEqual(FEATURED_CLOSED_CLIENT_IDS, [
    'devin',
    'openai',
    'gemini',
    'claude',
    'm365-copilot',
    'grok',
    'codex',
  ]);
  assert.deepEqual(FEATURED_CLIENT_IDS, [...FEATURED_OPEN_CLIENT_IDS, ...FEATURED_CLOSED_CLIENT_IDS]);
  assert.deepEqual(FEATURED_OPEN_CLIENTS.map((c) => c.id), [...FEATURED_OPEN_CLIENT_IDS]);
  assert.deepEqual(FEATURED_CLOSED_CLIENTS.map((c) => c.id), [...FEATURED_CLOSED_CLIENT_IDS]);
  assert.equal(Object.isFrozen(FEATURED_OPEN_CLIENT_IDS), true);
  assert.equal(Object.isFrozen(FEATURED_CLOSED_CLIENT_IDS), true);
  assert.equal(Object.isFrozen(FEATURED_OPEN_CLIENTS), true);
  assert.equal(Object.isFrozen(FEATURED_CLOSED_CLIENTS), true);

  const featured = getFeaturedClients();
  assert.deepEqual(featured.open.map((c) => c.id), [...FEATURED_OPEN_CLIENT_IDS]);
  assert.deepEqual(featured.closed.map((c) => c.id), [...FEATURED_CLOSED_CLIENT_IDS]);
  assert.deepEqual(featured.open.map((c) => c.featuredRank), [1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(featured.closed.map((c) => c.featuredRank), [1, 2, 3, 4, 5, 6, 7]);
  assert.throws(() => getFeaturedClients('not-an-array'), TypeError);

  const boodlebox = getClient('boodlebox');
  assert.ok(boodlebox);
  assert.equal(boodlebox.name, 'BoodleBox');
  assert.equal(boodlebox.configFormat, 'portal');
  assert.deepEqual(boodlebox.transports, ['streamable-http']);
  assert.equal(boodlebox.docUrl, 'https://help.boodlebox.ai/article/connect-mcp-server');

  const kilo = getClient('kilo');
  assert.equal(kilo?.docUrl, 'https://kilo.ai/docs/automate/mcp/using-in-kilo-code');
  assert.equal(kilo?.configPath, '~/.config/kilo/kilo.jsonc');
  assert.deepEqual(kilo?.configPaths, {
    darwin: '~/.config/kilo/kilo.jsonc',
    linux: '$XDG_CONFIG_HOME/kilo/kilo.jsonc',
    win32: '%USERPROFILE%\\.config\\kilo\\kilo.jsonc',
  });
  assert.equal(getClient('jan')?.remoteConfigKind, 'mcpServersHttp');

  const openhands = getClient('openhands');
  assert.equal(openhands?.configPath, '~/.openhands/mcp.json');
  assert.equal(openhands?.configFormat, 'json');
  assert.equal(openhands?.remoteCliTemplate, 'openhands mcp add {slug} --transport http {url}');

  const zed = getClient('zed');
  assert.equal(zed?.docUrl, 'https://zed.dev/docs/ai/mcp');
  assert.equal(zed?.recommendedOAuthProvider, 'github');

  for (const client of AI_CLIENTS) {
    assert.ok(client.docUrl.startsWith('https://'));
    assert.match(client.checkedAt, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(isAllowedAiClient(client.id), true);
    assert.ok(client.authModes.length > 0);
    assert.ok(client.fallbackOAuthProviders.length > 0);
    if (client.configFormat === 'portal') {
      assert.equal(client.configPaths, null);
    } else {
      assert.ok(client.configPaths && typeof client.configPaths === 'object');
      assert.equal(Object.isFrozen(client.configPaths), true);
      for (const platform of CONFIG_PLATFORMS) {
        assert.equal(typeof client.configPaths[platform], 'string');
        assert.ok(client.configPaths[platform].length > 0);
      }
    }
  }
  assert.deepEqual(CONFIG_PLATFORMS, ['darwin', 'linux', 'win32']);
  assert.equal(Object.isFrozen(CONFIG_PLATFORMS), true);
});

test('aliases resolve legacy cursor/windsurf and split Google/Microsoft vendors without double-counting', () => {
  assert.equal(resolveClientId('gemini'), 'gemini');
  assert.equal(resolveClientId('gemini-cli'), 'gemini');
  assert.equal(resolveClientId('gemini-desktop'), 'gemini');
  assert.equal(resolveClientId('windsurf'), 'antigravity');
  assert.equal(resolveClientId('agy'), 'antigravity');
  assert.equal(resolveClientId('antigravity-cli'), 'antigravity');
  assert.equal(resolveClientId('cursor'), 'grok');
  assert.equal(resolveClientId('cursor-ide'), 'grok');
  assert.equal(resolveClientId('grok-build'), 'grok');
  assert.equal(resolveClientId('vibe'), 'mistral-vibe');
  assert.equal(resolveClientId('mistral'), 'mistral-vibe');
  assert.equal(resolveClientId('kilo-code'), 'kilo');
  assert.equal(resolveClientId('kilocode'), 'kilo');
  assert.equal(resolveClientId('cline-cli'), 'cline');
  assert.equal(resolveClientId('kiro-cli'), 'kiro');
  assert.equal(resolveClientId('wiqd'), 'm365-copilot');
  assert.equal(resolveClientId('mcphost'), 'ollama');
  assert.equal(resolveClientId('anythingllm'), 'anythingllm');
  assert.equal(resolveClientId('anythingllm-desktop'), 'anythingllm');
  assert.equal(resolveClientId('claude-code'), 'claude');
  assert.equal(resolveClientId('claude-desktop'), 'claude');
  assert.equal(resolveClientId('chatgpt'), 'openai');
  assert.equal(resolveClientId('codex'), 'codex');
  assert.equal(resolveClientId('codex-desktop'), 'codex');
  assert.equal(resolveClientId('grok-web'), 'grok-chat');
  assert.equal(resolveClientId('comet'), 'perplexity');
  assert.equal(resolveClientId('junie'), 'jetbrains-ai');
  assert.equal(resolveClientId('warp-terminal'), 'warp');
  assert.equal(resolveClientId('copilot'), 'm365-copilot');
  assert.equal(resolveClientId('vscode'), 'github-copilot');
  assert.equal(resolveClientId('hermes-agent'), 'hermes');
  assert.equal(resolveClientId('agent-canvas'), 'openhands');

  const deduped = filterClientsForApp([
    'gemini',
    'gemini-cli',
    'windsurf',
    'antigravity',
    'agy',
    'cursor',
    'grok',
    'vibe',
    'mistral-vibe',
    'anythingllm-desktop',
    'anythingllm',
    'codex',
    'codex-desktop',
    'openai',
  ]);
  assert.deepEqual(deduped.map((c) => c.id), ['gemini', 'antigravity', 'grok', 'mistral-vibe', 'anythingllm', 'codex', 'openai']);

  assert.throws(() => filterClientsForApp([]), TypeError);
  assert.throws(() => filterClientsForApp(['deepseek']), /China-hosted/);
  assert.throws(() => filterClientsForApp(['unknown-app']), /Unknown AI client ID/);
});

test('registry/oauth-providers.json validates 15 unique providers across featured, ai-app, and community tiers', () => {
  const summary = validateOAuthProvidersRegistry();
  assert.equal(summary.count, 15);
  assert.equal(summary.checkedAt, '2026-12-29');
  assert.equal(OAUTH_PROVIDERS_VERSION, '1.0.0');
  assert.equal(OAUTH_PROVIDERS_CHECKED_AT, '2026-12-29');
  assert.equal(OAUTH_PROVIDERS.length, 15);
  assert.equal(new Set(OAUTH_PROVIDER_IDS).size, 15);

  const tiers = groupOAuthProvidersByTier();
  assert.deepEqual(Object.keys(tiers), [...OAUTH_PROVIDER_TIERS]);
  assert.deepEqual(tiers.featured.map((p) => p.id), ['huggingface', 'apple', 'github']);
  assert.deepEqual(tiers['ai-app'].map((p) => p.id), ['claude', 'chatgpt', 'google', 'microsoft', 'x']);
  assert.deepEqual(tiers.community.map((p) => p.id), ['civitai', 'discord', 'gitlab', 'kaggle', 'linkedin', 'slack', 'orcid']);

  assert.equal(isOAuthProviderId('apple'), true);
  assert.equal(isOAuthProviderId('nonexistent'), false);
  assert.equal(getOAuthProvider('APPLE')?.responseMode, 'form_post');
  assert.equal(getOAuthProvider('apple')?.clientAuth, 'apple_client_secret_jwt');
  assert.equal(getOAuthProvider('kaggle')?.clientAuth, 'pkce_public_or_basic');
  assert.equal(getOAuthProvider('linkedin')?.pkce, false);
  assert.equal(getOAuthProvider('civitai')?.docUrl, 'https://developer.civitai.com/site/oauth/');
  assert.equal(getOAuthProvider('orcid')?.docUrl, 'https://info.orcid.org/documentation/api-tutorials/');
  assert.equal(getOAuthProvider('microsoft')?.issuer, null);
  for (const [id, issuer, jwksUrl] of [
    ['huggingface', 'https://huggingface.co', 'https://huggingface.co/oauth/jwks'],
    ['google', 'https://accounts.google.com', 'https://www.googleapis.com/oauth2/v3/certs'],
    ['gitlab', 'https://gitlab.com', 'https://gitlab.com/oauth/discovery/keys'],
    ['linkedin', 'https://www.linkedin.com/oauth', 'https://www.linkedin.com/oauth/openid/jwks'],
    ['slack', 'https://slack.com', 'https://slack.com/openid/connect/keys'],
    ['orcid', 'https://orcid.org', 'https://orcid.org/oauth/jwks'],
  ]) {
    const provider = getOAuthProvider(id);
    assert.equal(provider?.issuer, issuer, `${id} issuer`);
    assert.equal(provider?.jwksUrl, jwksUrl, `${id} jwksUrl`);
  }
  assert.equal(getOAuthProvider('bad\uD800id'), null);

  for (const provider of OAUTH_PROVIDERS) {
    assert.ok(provider.authorizeUrl.startsWith('https://'));
    assert.ok(provider.tokenUrl.startsWith('https://'));
    assert.ok(provider.docUrl.startsWith('https://'));
    assert.match(provider.checkedAt, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(isAllowedAiClient(provider.id), true);
  }
});

test('validateRegistry rejects duplicate IDs, alias collisions, OAuth mismatches, and invalid featured metadata', () => {
  const cloneClients = () => JSON.parse(JSON.stringify({
    schemaVersion: REGISTRY_VERSION,
    checkedAt: CHECKED_AT,
    featured: {
      open: [...FEATURED_OPEN_CLIENT_IDS],
      closed: [...FEATURED_CLOSED_CLIENT_IDS],
    },
    clients: AI_CLIENTS,
  }));

  const badDup = cloneClients();
  badDup.clients.push({ ...badDup.clients[0] });
  assert.throws(() => validateRegistry(badDup), /Duplicate client id/);

  const badAlias = cloneClients();
  badAlias.clients[1].aliases = ['hermes-agent'];
  assert.throws(() => validateRegistry(badAlias), /Duplicate alias/);

  const badOAuth = cloneClients();
  badOAuth.clients[0].recommendedOAuthProvider = 'unknown-idp';
  assert.throws(() => validateRegistry(badOAuth), /unknown recommendedOAuthProvider/);

  const badFallback = cloneClients();
  badFallback.clients[0].fallbackOAuthProviders = ['unknown-idp'];
  assert.throws(() => validateRegistry(badFallback), /unknown fallbackOAuthProvider/);

  const badUnpairedFeatured = cloneClients();
  badUnpairedFeatured.clients[5].featuredGroup = 'open';
  assert.throws(() => validateRegistry(badUnpairedFeatured), /both featuredGroup and featuredRank/);

  const badOpenClosedMismatch = cloneClients();
  badOpenClosedMismatch.clients[5].featuredGroup = 'closed';
  badOpenClosedMismatch.clients[5].featuredRank = 8;
  assert.throws(() => validateRegistry(badOpenClosedMismatch), /requires oss: false/);

  const badDuplicateRank = cloneClients();
  badDuplicateRank.clients[5].featuredGroup = 'open';
  badDuplicateRank.clients[5].featuredRank = 1;
  assert.throws(() => validateRegistry(badDuplicateRank), /Duplicate featuredRank/);

  const badFeaturedOrder = cloneClients();
  badFeaturedOrder.featured.open = [...FEATURED_OPEN_CLIENT_IDS].reverse();
  assert.throws(() => validateRegistry(badFeaturedOrder), /Featured mismatch/);

  const badFeaturedUnknown = cloneClients();
  badFeaturedUnknown.featured.open[0] = 'nonexistent';
  assert.throws(() => validateRegistry(badFeaturedUnknown), /unknown client id/);

  const badFeaturedDup = cloneClients();
  badFeaturedDup.featured.closed[0] = 'hermes';
  assert.throws(() => validateRegistry(badFeaturedDup), /Duplicate featured client id/);

  const badPortalPaths = cloneClients();
  const boodleIdx = badPortalPaths.clients.findIndex((c) => c.id === 'boodlebox');
  badPortalPaths.clients[boodleIdx].configPaths = { darwin: '~/.boodle/config.json', linux: null, win32: null };
  assert.throws(() => validateRegistry(badPortalPaths), /Portal client boodlebox must not define configPaths/);

  const badMissingPlatform = cloneClients();
  delete badMissingPlatform.clients[0].configPaths.win32;
  assert.throws(() => validateRegistry(badMissingPlatform), /missing required platform key: win32/);

  const badExtraPlatform = cloneClients();
  badExtraPlatform.clients[0].configPaths.freebsd = '~/.hermes/config.yaml';
  assert.throws(() => validateRegistry(badExtraPlatform), /unsupported platform key: freebsd/);

  const badAllNullPaths = cloneClients();
  badAllNullPaths.clients[0].configPaths = { darwin: null, linux: null, win32: null };
  assert.throws(() => validateRegistry(badAllNullPaths), /at least one non-null platform template/);

  for (const [platform, badTemplate, pattern] of [
    ['darwin', '../escape.json', /traversal/],
    ['linux', '~/./config.json', /traversal/],
    ['darwin', '/etc/passwd', /portable relative/],
    ['linux', '~/.config\\app.json', /portable relative/],
    ['linux', '$HOME/app.json', /disallowed env placeholder/],
    ['linux', '$XDG_CONFIG_HOME/$OTHER/app.json', /extra "\$"/],
    ['win32', '%TEMP%\\app.json', /disallowed env placeholder/],
    ['win32', '%APPDATA%\\%USERPROFILE%\\app.json', /extra "%"/],
    ['win32', 'C:\\Users\\demo\\app.json', /Windows syntax/],
    ['win32', '\\\\server\\share\\app.json', /Windows syntax/],
    ['win32', '.vscode/mcp.json', /Windows syntax/],
    ['win32', '%APPDATA%\\..\\escape.json', /traversal/],
    ['darwin', '~/.hermes/config.yaml\0', /control characters/],
    ['linux', '~/.hermes/bad\uD800.yaml', /control characters/],
  ]) {
    const badTpl = cloneClients();
    badTpl.clients[0].configPaths[platform] = badTemplate;
    assert.throws(() => validateRegistry(badTpl), pattern, `Expected rejection for ${platform}: ${badTemplate}`);
  }
});

test('PRC_BLOCKED_DOMAINS preserves 23 blocked domains and blocks subdomains, .cn, and excluded tokens', () => {
  assert.equal(Object.isFrozen(PRC_BLOCKED_DOMAINS), true);
  assert.equal(PRC_BLOCKED_DOMAINS.length, 23);
  for (const domain of [
    'deepseek.com',
    'zhipuai.com',
    'bcebos.com',
    'qcloud.com',
    'huaweicloud.com',
    'gitee.com',
  ]) {
    assert.ok(PRC_BLOCKED_DOMAINS.includes(domain));
    assert.equal(isBlockedPrcHost(domain), true);
    assert.equal(isBlockedPrcHost(`sub.${domain}.`), true);
  }
  assert.equal(isBlockedPrcHost('api.example.cn'), true);
  assert.equal(isBlockedPrcHost('mcp.qwen-proxy.example.com'), true);
  assert.equal(isBlockedPrcHost('example.org'), false);

  for (const blocked of ['deepseek', 'qwen', 'kimi', 'moonshot', 'zhipu', 'glm', 'minimax', 'ernie', 'doubao', 'trae', 'foo&01.ai']) {
    assert.equal(isAllowedAiClient(blocked), false);
  }

  assert.throws(() => PRC_EXCLUDED_TOKENS.delete('qwen'), TypeError);
  assert.throws(() => PRC_EXCLUDED_TOKENS.clear(), TypeError);
  assert.throws(() => PRC_EXCLUDED_TOKENS.add('test'), TypeError);
  assert.equal(PRC_EXCLUDED_TOKENS.has('qwen'), true);
  assert.equal(isAllowedAiClient('qwen'), false);
  assert.equal(isBlockedPrcHost('mcp.qwen-proxy.example.com'), true);
});

test('renderClientRecipe renders JSON, TOML, YAML, deeplinks, and auth metadata while rejecting unsafe inputs', () => {
  const cfg = {
    slug: 'demo',
    name: 'Demo "App"',
    mcpUrl: 'https://demo.example.org/mcp',
    stdioPackage: '@example/demo-mcp',
  };

  const hermes = renderClientRecipe('hermes', cfg);
  assert.equal(hermes.remoteCli, 'hermes mcp add demo --url https://demo.example.org/mcp --auth oauth');
  assert.ok(hermes.remoteConfig.includes('mcp_servers:\n  demo:\n    url: "https://demo.example.org/mcp"\n    auth: oauth'));
  assert.deepEqual(hermes.authModes, ['oauth21_dcr', 'pairing_code']);
  assert.equal(hermes.featuredGroup, 'open');
  assert.equal(hermes.featuredRank, 1);
  assert.deepEqual(hermes.configPaths, {
    darwin: '~/.hermes/config.yaml',
    linux: '~/.hermes/config.yaml',
    win32: '%USERPROFILE%\\.hermes\\config.yaml',
  });
  assert.notEqual(hermes.configPaths, getClient('hermes')?.configPaths);

  const vibe = renderClientRecipe('mistral-vibe', cfg);
  assert.equal(vibe.remoteCli, null);
  assert.equal(vibe.featuredGroup, null);
  assert.equal(vibe.featuredRank, null);
  assert.equal(
    vibe.remoteConfig,
    '[[mcp_servers]]\nname = "demo"\ntransport = "streamable-http"\nurl = "https://demo.example.org/mcp"',
  );
  assert.equal(
    vibe.stdioConfig,
    '[[mcp_servers]]\nname = "demo"\ntransport = "stdio"\ncommand = "npx"\nargs = ["-y", "@example/demo-mcp"]',
  );

  const kilo = renderClientRecipe('kilo', cfg);
  assert.equal(kilo.remoteCli, 'kilo mcp add demo --url https://demo.example.org/mcp');
  assert.deepEqual(JSON.parse(kilo.remoteConfig), { mcp: { demo: { type: 'remote', url: cfg.mcpUrl } } });

  const jan = renderClientRecipe('jan', cfg);
  assert.deepEqual(JSON.parse(jan.remoteConfig), { mcpServers: { demo: { type: 'http', url: cfg.mcpUrl } } });
  assert.deepEqual(JSON.parse(jan.stdioConfig), { mcpServers: { demo: { command: 'npx', args: ['-y', cfg.stdioPackage] } } });

  const claudeCode = renderClientRecipe('claude-code', cfg);
  assert.deepEqual(JSON.parse(claudeCode.remoteConfig), { mcpServers: { demo: { type: 'http', url: cfg.mcpUrl } } });
  const claudeDefault = renderClientRecipe('claude', cfg);
  assert.deepEqual(JSON.parse(claudeDefault.remoteConfig), { mcpServers: { demo: { url: cfg.mcpUrl } } });
  const claudeDesktop = renderClientRecipe('claude-desktop', cfg);
  assert.deepEqual(JSON.parse(claudeDesktop.remoteConfig), { mcpServers: { demo: { url: cfg.mcpUrl } } });

  const cline = renderClientRecipe('cline', cfg);
  assert.equal(getClient('cline')?.remoteConfigKind, 'clineStreamableHttp');
  assert.equal(cline.remoteCli, 'cline mcp add --transport http demo https://demo.example.org/mcp');
  assert.deepEqual(JSON.parse(cline.remoteConfig), {
    mcpServers: { demo: { type: 'streamableHttp', url: cfg.mcpUrl } },
  });
  assert.deepEqual(JSON.parse(cline.stdioConfig), {
    mcpServers: { demo: { command: 'npx', args: ['-y', cfg.stdioPackage] } },
  });

  const gemini = renderClientRecipe('gemini', cfg);
  assert.equal(gemini.id, 'gemini');
  assert.equal(getClient('gemini')?.remoteConfigKind, 'geminiHttpUrl');
  assert.equal(gemini.featuredGroup, 'closed');
  assert.equal(gemini.featuredRank, 3);
  assert.equal(gemini.remoteCli, 'gemini mcp add -t http demo https://demo.example.org/mcp');
  assert.deepEqual(JSON.parse(gemini.remoteConfig), {
    mcpServers: { demo: { httpUrl: cfg.mcpUrl } },
  });
  assert.equal(Object.hasOwn(JSON.parse(gemini.remoteConfig).mcpServers.demo, 'url'), false);
  assert.deepEqual(JSON.parse(gemini.stdioConfig), {
    mcpServers: { demo: { command: 'npx', args: ['-y', cfg.stdioPackage] } },
  });

  const kiro = renderClientRecipe('kiro', cfg);
  assert.equal(kiro.remoteCli, 'kiro-cli mcp add --name demo --url https://demo.example.org/mcp');
  assert.equal(kiro.stdioCli, null);

  const goose = renderClientRecipe('goose', cfg);
  assert.ok(goose.deeplink?.startsWith('goose://extension?url=https%3A%2F%2Fdemo.example.org%2Fmcp&type=streamable_http&id=demo'));

  const openclaw = renderClientRecipe('openclaw', cfg);
  assert.deepEqual(JSON.parse(openclaw.remoteConfig), {
    mcp: { servers: { demo: { url: cfg.mcpUrl, transport: 'streamable-http', auth: 'oauth' } } },
  });

  const anythingllm = renderClientRecipe('anythingllm', cfg);
  assert.deepEqual(JSON.parse(anythingllm.remoteConfig), {
    mcpServers: { demo: { type: 'streamable', url: cfg.mcpUrl } },
  });

  const zed = renderClientRecipe('zed', cfg);
  assert.deepEqual(JSON.parse(zed.remoteConfig), { context_servers: { demo: { url: cfg.mcpUrl } } });

  const opencode = renderClientRecipe('opencode', cfg);
  assert.deepEqual(JSON.parse(opencode.remoteConfig), { mcp: { demo: { type: 'remote', url: cfg.mcpUrl } } });

  const vscode = renderClientRecipe('github-copilot', cfg);
  assert.deepEqual(JSON.parse(vscode.remoteConfig), { servers: { demo: { type: 'http', url: cfg.mcpUrl } } });

  const windsurf = renderClientRecipe('windsurf', cfg);
  assert.equal(windsurf.id, 'antigravity');
  assert.deepEqual(JSON.parse(windsurf.remoteConfig), { mcpServers: { demo: { serverUrl: cfg.mcpUrl } } });

  const cursor = renderClientRecipe('cursor', cfg);
  assert.equal(cursor.id, 'grok');
  assert.equal(cursor.remoteConfig, '[mcp_servers.demo]\nurl = "https://demo.example.org/mcp"');
  assert.equal(cursor.featuredGroup, 'closed');
  assert.equal(cursor.featuredRank, 6);

  const openai = renderClientRecipe('openai', cfg);
  assert.equal(openai.remoteConfig, '[mcp_servers.demo]\nurl = "https://demo.example.org/mcp"');
  assert.equal(openai.stdioConfig, '[mcp_servers.demo]\ncommand = "npx"\nargs = ["-y", "@example/demo-mcp"]');

  const m365 = renderClientRecipe('m365-copilot', cfg);
  assert.equal(m365.stdioCli, null);
  assert.equal(m365.stdioConfig, null);
  assert.equal(m365.configPaths, null);

  const boodlebox = renderClientRecipe('boodlebox', cfg);
  assert.equal(boodlebox.stdioCli, null);
  assert.equal(boodlebox.stdioConfig, null);
  assert.equal(boodlebox.configPaths, null);

  const cont = renderClientRecipe('continue', cfg);
  assert.equal(
    cont.remoteConfig,
    'mcpServers:\n  - name: "demo"\n    type: streamable-http\n    url: "https://demo.example.org/mcp"',
  );
  assert.equal(
    cont.stdioConfig,
    'mcpServers:\n  - name: "demo"\n    command: npx\n    args:\n      - "-y"\n      - "@example/demo-mcp"',
  );

  const librechat = renderClientRecipe('librechat', cfg);
  assert.deepEqual(JSON.parse(librechat.remoteConfig), {
    mcpServers: { demo: { type: 'http', url: cfg.mcpUrl } },
  });
  assert.deepEqual(JSON.parse(librechat.stdioConfig), {
    mcpServers: { demo: { command: 'npx', args: ['-y', '@example/demo-mcp'] } },
  });

  assert.equal(getClient('codex')?.recommended, false);

  assert.throws(() => renderClientRecipe('claude', { ...cfg, mcpUrl: 'http://demo.example.org/mcp' }), TypeError);
  assert.throws(() => renderClientRecipe('claude', { ...cfg, mcpUrl: 'https://user:pass@demo.example.org/mcp' }), TypeError);
  assert.throws(() => renderClientRecipe('claude', { ...cfg, mcpUrl: 'https://chat.deepseek.com/mcp' }), TypeError);
  assert.throws(() => renderClientRecipe('claude', { ...cfg, mcpUrl: 'https://demo.example.org/mcp;rm' }), TypeError);
  assert.throws(() => renderClientRecipe('claude', { ...cfg, slug: 'bad slug!' }), TypeError);
  assert.throws(() => renderClientRecipe('claude', { ...cfg, stdioPackage: '../evil' }), TypeError);
  assert.throws(() => renderClientRecipe('goose', { ...cfg, name: 'Bad\uD800App' }), TypeError);
});

test('exports are deeply frozen and load without globalThis.structuredClone', async () => {
  assert.equal(Object.isFrozen(AI_CLIENTS), true);
  assert.equal(Object.isFrozen(AI_CLIENTS[0]), true);
  assert.equal(Object.isFrozen(AI_CLIENTS[0]?.aliases), true);
  assert.equal(Object.isFrozen(OAUTH_PROVIDERS), true);
  assert.equal(Object.isFrozen(OAUTH_PROVIDERS[0]), true);

  assert.throws(() => {
    AI_CLIENTS[0].name = 'Mutated';
  }, TypeError);
  assert.throws(() => {
    OAUTH_PROVIDERS[0].label = 'Mutated';
  }, TypeError);

  const prevDesc = Object.getOwnPropertyDescriptor(globalThis, 'structuredClone');
  delete globalThis.structuredClone;
  try {
    const mod = await import('./index.mjs?no-structured-clone=1');
    assert.equal(mod.validateRegistry().count, 33);
    assert.equal(mod.validateOAuthProvidersRegistry().count, 15);
  } finally {
    if (prevDesc) {
      Object.defineProperty(globalThis, 'structuredClone', prevDesc);
    }
  }
});

// Zero-dep Draft 2020-12 schema subset validator for offline parity checks (AAC-12).
function resolveJsonPointer(root, ref) {
  if (!ref.startsWith('#/')) {
    throw new Error(`Unsupported $ref: ${ref}`);
  }
  const target = ref.slice(2).split('/').reduce((cur, part) => cur?.[part], root);
  if (target === undefined) {
    throw new Error(`Unresolved $ref: ${ref}`);
  }
  return target;
}

function validateAgainstSchema(value, schema, root = schema, path = '$') {
  const errors = [];
  if (schema.$ref) {
    return validateAgainstSchema(value, resolveJsonPointer(root, schema.$ref), root, path);
  }
  if (schema.anyOf) {
    if (!schema.anyOf.some((branch) => validateAgainstSchema(value, branch, root, path).length === 0)) {
      errors.push(`${path}: value did not match anyOf branch`);
    }
  }
  if (schema.allOf) {
    for (const branch of schema.allOf) {
      errors.push(...validateAgainstSchema(value, branch, root, path));
    }
  }
  if (schema.if && validateAgainstSchema(value, schema.if, root, path).length === 0 && schema.then) {
    errors.push(...validateAgainstSchema(value, schema.then, root, path));
  }
  if (schema.const !== undefined && !Object.is(value, schema.const)) {
    errors.push(`${path}: expected const ${JSON.stringify(schema.const)}`);
  }
  if (schema.enum && !schema.enum.some((opt) => Object.is(value, opt))) {
    errors.push(`${path}: value ${JSON.stringify(value)} not in enum`);
  }
  if (schema.type) {
    const actualType = value === null
      ? 'null'
      : Array.isArray(value)
        ? 'array'
        : Number.isInteger(value)
          ? 'integer'
          : typeof value;
    const typeOk = schema.type === actualType || (schema.type === 'number' && actualType === 'integer');
    if (!typeOk) {
      errors.push(`${path}: expected type ${schema.type}, got ${actualType}`);
      return errors;
    }
  }
  if (typeof value === 'string') {
    if (schema.minLength !== undefined && value.length < schema.minLength) {
      errors.push(`${path}: string shorter than ${schema.minLength}`);
    }
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) {
      errors.push(`${path}: string "${value}" failed pattern ${schema.pattern}`);
    }
  }
  if (typeof value === 'number' && schema.minimum !== undefined && value < schema.minimum) {
    errors.push(`${path}: number ${value} < minimum ${schema.minimum}`);
  }
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) {
      errors.push(`${path}: array length ${value.length} < minItems ${schema.minItems}`);
    }
    if (schema.uniqueItems) {
      const seen = new Set(value.map((item) => JSON.stringify(item)));
      if (seen.size !== value.length) {
        errors.push(`${path}: array items must be unique`);
      }
    }
    if (schema.items) {
      for (let i = 0; i < value.length; i += 1) {
        errors.push(...validateAgainstSchema(value[i], schema.items, root, `${path}[${i}]`));
      }
    }
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    if (schema.required) {
      for (const reqKey of schema.required) {
        if (!Object.hasOwn(value, reqKey)) {
          errors.push(`${path}: missing required key "${reqKey}"`);
        }
      }
    }
    const props = schema.properties || {};
    for (const key of Object.keys(value)) {
      if (Object.hasOwn(props, key)) {
        errors.push(...validateAgainstSchema(value[key], props[key], root, `${path}.${key}`));
      } else if (schema.additionalProperties === false) {
        errors.push(`${path}: unexpected property "${key}"`);
      }
    }
  }
  return errors;
}

test('Draft 2020-12 JSON Schemas validate both live registries and reject invalid fixtures (AAC-12)', () => {
  const aiClientsRaw = JSON.parse(readFileSync(new URL('./ai-clients.json', import.meta.url), 'utf8'));
  const oauthRaw = JSON.parse(readFileSync(new URL('./oauth-providers.json', import.meta.url), 'utf8'));
  const aiSchema = JSON.parse(readFileSync(new URL('../schema/ai-clients.schema.json', import.meta.url), 'utf8'));
  const oauthSchema = JSON.parse(readFileSync(new URL('../schema/oauth-providers.schema.json', import.meta.url), 'utf8'));

  assert.equal(aiSchema.$schema, 'https://json-schema.org/draft/2020-12/schema');
  assert.equal(oauthSchema.$schema, 'https://json-schema.org/draft/2020-12/schema');

  assert.deepEqual(validateAgainstSchema(aiClientsRaw, aiSchema), []);
  assert.deepEqual(validateAgainstSchema(oauthRaw, oauthSchema), []);

  // Enum parity with runtime constants.
  const clientProps = aiSchema.$defs.aiClient.properties;
  assert.deepEqual(clientProps.tier.enum, [...CLIENT_TIERS]);
  assert.deepEqual(clientProps.authModes.items.enum, [...AI_CLIENT_AUTH_MODES]);
  assert.deepEqual(Object.keys(aiSchema.$defs.configPaths.properties), [...CONFIG_PLATFORMS]);
  assert.deepEqual(clientProps.featuredGroup.anyOf[1].enum, [...FEATURED_GROUPS]);
  assert.deepEqual(oauthSchema.$defs.oauthProvider.properties.tier.enum, [...OAUTH_PROVIDER_TIERS]);
  assert.equal(clientProps.remoteConfigKind.enum.length, 15);

  // Negative fixtures for ai-clients.schema.json.
  const badClientSlug = structuredClone(aiClientsRaw);
  badClientSlug.clients[0].id = 'Bad Slug!';
  assert.ok(validateAgainstSchema(badClientSlug, aiSchema).length > 0);

  const badClientDate = structuredClone(aiClientsRaw);
  badClientDate.checkedAt = '2026/12/29';
  assert.ok(validateAgainstSchema(badClientDate, aiSchema).length > 0);

  const badClientExtra = structuredClone(aiClientsRaw);
  badClientExtra.clients[0].unexpectedKey = true;
  assert.ok(validateAgainstSchema(badClientExtra, aiSchema).length > 0);

  const badPortalWithPaths = structuredClone(aiClientsRaw);
  const boodle = badPortalWithPaths.clients.find((c) => c.id === 'boodlebox');
  boodle.configPaths = { darwin: '~/.boodle/config.json', linux: null, win32: null };
  assert.ok(validateAgainstSchema(badPortalWithPaths, aiSchema).length > 0);

  const badWin32Traversal = structuredClone(aiClientsRaw);
  badWin32Traversal.clients[0].configPaths.win32 = '%APPDATA%\\..\\escape.json';
  assert.ok(validateAgainstSchema(badWin32Traversal, aiSchema).length > 0);

  const badWin32Drive = structuredClone(aiClientsRaw);
  badWin32Drive.clients[0].configPaths.win32 = 'C:\\Users\\demo\\config.json';
  assert.ok(validateAgainstSchema(badWin32Drive, aiSchema).length > 0);

  const badPosixEscape = structuredClone(aiClientsRaw);
  badPosixEscape.clients[0].configPaths.linux = '$HOME/config.json';
  assert.ok(validateAgainstSchema(badPosixEscape, aiSchema).length > 0);

  for (const [platform, badVal] of [
    ['linux', '~'],
    ['linux', '~foo/bar.json'],
    ['linux', ' ~/.config/app.json'],
    ['linux', '~/.config/app.json '],
    ['linux', '   '],
    ['win32', '~'],
    ['win32', '~foo\\bar.json'],
    ['win32', ' %APPDATA%\\app.json'],
    ['win32', '%APPDATA%\\app.json '],
    ['win32', '   '],
  ]) {
    const badPathCase = structuredClone(aiClientsRaw);
    badPathCase.clients[0].configPaths[platform] = badVal;
    assert.ok(validateAgainstSchema(badPathCase, aiSchema).length > 0, `Expected schema rejection for ${platform}: ${JSON.stringify(badVal)}`);
  }

  const badAllNullPaths = structuredClone(aiClientsRaw);
  badAllNullPaths.clients[0].configPaths = { darwin: null, linux: null, win32: null };
  assert.ok(validateAgainstSchema(badAllNullPaths, aiSchema).length > 0);

  const badUnpairedFeaturedGroup = structuredClone(aiClientsRaw);
  badUnpairedFeaturedGroup.clients[0].featuredRank = null;
  assert.ok(validateAgainstSchema(badUnpairedFeaturedGroup, aiSchema).length > 0);

  const badUnpairedFeaturedRank = structuredClone(aiClientsRaw);
  badUnpairedFeaturedRank.clients[0].featuredGroup = null;
  assert.ok(validateAgainstSchema(badUnpairedFeaturedRank, aiSchema).length > 0);

  const badOpenOss = structuredClone(aiClientsRaw);
  badOpenOss.clients[0].oss = false;
  assert.ok(validateAgainstSchema(badOpenOss, aiSchema).length > 0);

  const badClosedLocalWeight = structuredClone(aiClientsRaw);
  const closedClient = badClosedLocalWeight.clients.find((c) => c.featuredGroup === 'closed');
  closedClient.localOpenWeight = true;
  assert.ok(validateAgainstSchema(badClosedLocalWeight, aiSchema).length > 0);

  const badDeeplinkCtrl = structuredClone(aiClientsRaw);
  const gooseClient = badDeeplinkCtrl.clients.find((c) => c.id === 'goose');
  gooseClient.deeplinkTemplate = 'goose://extension\u0007?id=demo';
  assert.ok(validateAgainstSchema(badDeeplinkCtrl, aiSchema).length > 0);

  // Negative fixtures for oauth-providers.schema.json.
  const badOAuthUrl = structuredClone(oauthRaw);
  badOAuthUrl.providers[0].authorizeUrl = 'http://insecure.example.org/auth';
  assert.ok(validateAgainstSchema(badOAuthUrl, oauthSchema).length > 0);

  const badOAuthPort = structuredClone(oauthRaw);
  badOAuthPort.providers[0].authorizeUrl = 'https://example.org:abc/auth';
  assert.ok(validateAgainstSchema(badOAuthPort, oauthSchema).length > 0);

  const badOAuthCreds = structuredClone(oauthRaw);
  badOAuthCreds.providers[0].authorizeUrl = 'https://user:pass@example.org/auth';
  assert.ok(validateAgainstSchema(badOAuthCreds, oauthSchema).length > 0);

  const upperSchemeOAuth = structuredClone(oauthRaw);
  upperSchemeOAuth.providers[0].authorizeUrl = 'HTTPS://example.org/auth';
  assert.deepEqual(validateAgainstSchema(upperSchemeOAuth, oauthSchema), []);

  const i18nDocClient = structuredClone(aiClientsRaw);
  i18nDocClient.clients[0].docUrl = 'https://example.org/docs/instalación';
  assert.deepEqual(validateAgainstSchema(i18nDocClient, aiSchema), []);
  assert.equal(aiSchema.$defs.httpsUrl.format, undefined);
  assert.equal(oauthSchema.$defs.httpsUrl.format, undefined);

  const badOAuthAuth = structuredClone(oauthRaw);
  badOAuthAuth.providers[0].clientAuth = 'magic_auth';
  assert.ok(validateAgainstSchema(badOAuthAuth, oauthSchema).length > 0);

  const badOAuthExtra = structuredClone(oauthRaw);
  badOAuthExtra.providers[0].clientSecret = 'must-not-exist';
  assert.ok(validateAgainstSchema(badOAuthExtra, oauthSchema).length > 0);
});
