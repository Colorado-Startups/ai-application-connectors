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
  DEFAULT_AI_CONNECTOR_SCOPES,
  filterClientsForApp,
  getClient,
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

test('registry/ai-clients.json validates with 20 unique non-PRC open-weight-first entries and boodlebox', () => {
  const summary = validateRegistry();
  assert.equal(summary.count, 20);
  assert.equal(summary.oauthProviderCount, 15);
  assert.equal(summary.checkedAt, '2026-12-25');
  assert.equal(REGISTRY_VERSION, '1.0.0');
  assert.equal(CHECKED_AT, '2026-12-25');
  assert.equal(AI_CLIENTS.length, 20);
  assert.equal(new Set(AI_CLIENT_IDS).size, 20);
  assert.equal(AI_CLIENTS[0]?.id, 'hermes');
  assert.deepEqual(AI_CLIENT_AUTH_MODES, ['oauth21_dcr', 'pairing_code']);
  assert.deepEqual(DEFAULT_AI_CONNECTOR_SCOPES, ['mcp:read', 'mcp:tools']);

  const groups = groupClientsByTier();
  assert.deepEqual(Object.keys(groups), [...CLIENT_TIERS]);
  assert.equal(groups['oss-team'].length, 5);
  assert.equal(groups['oss-local'].length, 3);
  assert.equal(groups.everyday.length, 6);
  assert.equal(groups.ide.length, 6);

  const boodlebox = getClient('boodlebox');
  assert.ok(boodlebox);
  assert.equal(boodlebox.name, 'BoodleBox');
  assert.equal(boodlebox.configFormat, 'portal');
  assert.deepEqual(boodlebox.transports, ['streamable-http']);
  assert.equal(boodlebox.docUrl, 'https://boodlebox.ai/kb/how-to-connect-an-mcp-server');

  const openhands = getClient('openhands');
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
  }
});

test('aliases eliminate double-counting across antigravity/gemini, anythingllm, claude, openai, and copilot', () => {
  assert.equal(resolveClientId('gemini'), 'antigravity');
  assert.equal(resolveClientId('gemini-cli'), 'antigravity');
  assert.equal(resolveClientId('agy'), 'antigravity');
  assert.equal(resolveClientId('anythingllm'), 'anythingllm');
  assert.equal(resolveClientId('anythingllm-desktop'), 'anythingllm');
  assert.equal(resolveClientId('claude-code'), 'claude');
  assert.equal(resolveClientId('claude-desktop'), 'claude');
  assert.equal(resolveClientId('chatgpt'), 'openai');
  assert.equal(resolveClientId('codex'), 'openai');
  assert.equal(resolveClientId('copilot'), 'm365-copilot');
  assert.equal(resolveClientId('vscode'), 'github-copilot');
  assert.equal(resolveClientId('grok-build'), 'grok');
  assert.equal(resolveClientId('hermes-agent'), 'hermes');
  assert.equal(resolveClientId('agent-canvas'), 'openhands');

  const deduped = filterClientsForApp(['gemini', 'antigravity', 'agy', 'anythingllm-desktop', 'anythingllm', 'codex', 'openai']);
  assert.deepEqual(deduped.map((c) => c.id), ['antigravity', 'anythingllm', 'openai']);

  assert.throws(() => filterClientsForApp([]), TypeError);
  assert.throws(() => filterClientsForApp(['deepseek']), /China-hosted/);
  assert.throws(() => filterClientsForApp(['unknown-app']), /Unknown AI client ID/);
});

test('registry/oauth-providers.json validates 15 unique providers across featured, ai-app, and community tiers', () => {
  const summary = validateOAuthProvidersRegistry();
  assert.equal(summary.count, 15);
  assert.equal(summary.checkedAt, '2026-12-25');
  assert.equal(OAUTH_PROVIDERS_VERSION, '1.0.0');
  assert.equal(OAUTH_PROVIDERS_CHECKED_AT, '2026-12-25');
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
  assert.equal(getOAuthProvider('bad\uD800id'), null);

  for (const provider of OAUTH_PROVIDERS) {
    assert.ok(provider.authorizeUrl.startsWith('https://'));
    assert.ok(provider.tokenUrl.startsWith('https://'));
    assert.ok(provider.docUrl.startsWith('https://'));
    assert.match(provider.checkedAt, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(isAllowedAiClient(provider.id), true);
  }
});

test('validateRegistry rejects duplicate IDs, alias collisions, and unknown OAuth provider references', () => {
  const cloneClients = () => JSON.parse(JSON.stringify({
    schemaVersion: REGISTRY_VERSION,
    checkedAt: CHECKED_AT,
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
  assert.deepEqual(JSON.parse(windsurf.remoteConfig), { mcpServers: { demo: { serverUrl: cfg.mcpUrl } } });

  const openai = renderClientRecipe('openai', cfg);
  assert.equal(openai.remoteConfig, '[mcp_servers.demo]\nurl = "https://demo.example.org/mcp"');
  assert.equal(openai.stdioConfig, '[mcp_servers.demo]\ncommand = "npx"\nargs = ["-y", "@example/demo-mcp"]');

  const m365 = renderClientRecipe('m365-copilot', cfg);
  assert.equal(m365.stdioCli, null);
  assert.equal(m365.stdioConfig, null);

  const boodlebox = renderClientRecipe('boodlebox', cfg);
  assert.equal(boodlebox.stdioCli, null);
  assert.equal(boodlebox.stdioConfig, null);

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
    assert.equal(mod.validateRegistry().count, 20);
    assert.equal(mod.validateOAuthProvidersRegistry().count, 15);
  } finally {
    if (prevDesc) {
      Object.defineProperty(globalThis, 'structuredClone', prevDesc);
    }
  }
});
