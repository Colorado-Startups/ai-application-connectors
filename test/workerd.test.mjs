// SPDX-License-Identifier: Apache-2.0
// Cloudflare workerd portability test (zero nodejs_compat, zero node:* imports).

import * as rootApi from '../index.mjs';
import {
  AI_CLIENTS,
  CONFIG_PLATFORMS,
  FEATURED_CLOSED_CLIENT_IDS,
  FEATURED_OPEN_CLIENT_IDS,
  OAUTH_PROVIDERS,
  PRC_BLOCKED_DOMAINS,
  filterClientsForApp,
  getClient,
  getFeaturedClients,
  getOAuthProvider,
  groupClientsByTier,
  groupOAuthProvidersByTier,
  isAllowedAiClient,
  isBlockedPrcHost,
  isOAuthProviderId,
  renderClientRecipe,
  resolveClientId,
  validateOAuthProvidersRegistry,
  validateRegistry,
} from '../registry/index.mjs';

function assertOk(value, message) {
  if (!value) {
    throw new Error(message || 'Assertion failed');
  }
}

function assertEqual(actual, expected, message) {
  if (!Object.is(actual, expected)) {
    throw new Error(`${message || 'assertEqual failed'}: expected ${String(expected)}, got ${String(actual)}`);
  }
}

function assertThrows(fn, message) {
  let threw = false;
  try {
    fn();
  } catch {
    threw = true;
  }
  if (!threw) {
    throw new Error(message || 'Expected function to throw');
  }
}

export const portability = {
  async test() {
    assertEqual(rootApi.AI_CLIENTS, AI_CLIENTS, 'root re-export AI_CLIENTS');
    assertEqual(rootApi.OAUTH_PROVIDERS, OAUTH_PROVIDERS, 'root re-export OAUTH_PROVIDERS');
    assertEqual(rootApi.PRC_BLOCKED_DOMAINS, PRC_BLOCKED_DOMAINS, 'root re-export PRC_BLOCKED_DOMAINS');

    assertEqual(AI_CLIENTS.length, 33, 'AI_CLIENTS count');
    assertEqual(OAUTH_PROVIDERS.length, 15, 'OAUTH_PROVIDERS count');
    assertEqual(FEATURED_OPEN_CLIENT_IDS.length, 7, 'FEATURED_OPEN_CLIENT_IDS count');
    assertEqual(FEATURED_CLOSED_CLIENT_IDS.length, 7, 'FEATURED_CLOSED_CLIENT_IDS count');
    assertEqual(PRC_BLOCKED_DOMAINS.length, 23, 'PRC_BLOCKED_DOMAINS count');
    assertEqual(CONFIG_PLATFORMS.length, 3, 'CONFIG_PLATFORMS count');

    const regSummary = validateRegistry();
    assertEqual(regSummary.count, 33, 'validateRegistry count');
    assertEqual(regSummary.oauthProviderCount, 15, 'validateRegistry oauthProviderCount');
    assertEqual(regSummary.featuredOpenCount, 7, 'validateRegistry featuredOpenCount');
    assertEqual(regSummary.featuredClosedCount, 7, 'validateRegistry featuredClosedCount');

    const oauthSummary = validateOAuthProvidersRegistry();
    assertEqual(oauthSummary.count, 15, 'validateOAuthProvidersRegistry count');

    assertEqual(getClient('hermes')?.id, 'hermes', 'getClient hermes');
    assertEqual(resolveClientId('windsurf'), 'antigravity', 'alias windsurf');
    assertEqual(resolveClientId('cursor'), 'grok', 'alias cursor');
    assertEqual(filterClientsForApp(['gemini', 'gemini-cli']).length, 1, 'filterClientsForApp dedupe');

    const tiers = groupClientsByTier();
    assertEqual(tiers['oss-team'].length, 11, 'oss-team count');
    assertEqual(tiers['oss-local'].length, 4, 'oss-local count');
    assertEqual(tiers.everyday.length, 10, 'everyday count');
    assertEqual(tiers.ide.length, 8, 'ide count');
    const featured = getFeaturedClients();
    assertEqual(featured.open.length, 7, 'featured open count');
    assertEqual(featured.closed.length, 7, 'featured closed count');

    assertEqual(isOAuthProviderId('apple'), true, 'isOAuthProviderId apple');
    assertEqual(getOAuthProvider('apple')?.responseMode, 'form_post', 'apple responseMode');
    const oauthTiers = groupOAuthProvidersByTier();
    assertEqual(oauthTiers.featured.length, 3, 'oauth featured count');

    assertEqual(isAllowedAiClient('claude'), true, 'allowed client');
    assertEqual(isAllowedAiClient('deepseek'), false, 'blocked PRC client');
    assertEqual(isBlockedPrcHost('chat.deepseek.com'), true, 'blocked PRC host');
    assertEqual(isBlockedPrcHost('example.org'), false, 'allowed non-PRC host');

    const recipeOpts = {
      slug: 'demo',
      name: 'Demo App',
      mcpUrl: 'https://demo.example.org/mcp',
      stdioPackage: '@example/demo-mcp',
    };
    for (const id of ['claude', 'gemini', 'cline', 'opencode', 'github-copilot', 'openai', 'mistral-vibe', 'goose', 'hermes', 'boodlebox']) {
      const recipe = renderClientRecipe(id, recipeOpts);
      assertOk(recipe.remoteConfig.length > 0, `remoteConfig for ${id}`);
      if (id === 'boodlebox') {
        assertEqual(recipe.stdioConfig, null, 'portal client stdioConfig is null');
      } else {
        assertOk(typeof recipe.stdioConfig === 'string' && recipe.stdioConfig.length > 0, `stdioConfig for ${id}`);
      }
    }

    assertEqual(Object.isFrozen(AI_CLIENTS), true, 'AI_CLIENTS frozen');
    assertEqual(Object.isFrozen(AI_CLIENTS[0]), true, 'AI_CLIENTS[0] frozen');
    assertEqual(Object.isFrozen(OAUTH_PROVIDERS), true, 'OAUTH_PROVIDERS frozen');
    assertThrows(() => {
      AI_CLIENTS[0].name = 'Mutated';
    }, 'AI_CLIENTS[0] mutation throws');
  },
};
