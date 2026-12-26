// SPDX-License-Identifier: Apache-2.0
// Compile-time type check for public declarations via package exports.

import {
  AI_CLIENTS,
  OAUTH_PROVIDERS,
  filterClientsForApp,
  getClient,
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
  type AiClientEntry,
  type OAuthProviderEntry,
  type RenderedClientRecipe,
} from '@colorado-startups/ai-application-connectors';

import {
  removeClientConfig,
  writeClientConfig,
  type WritableConfigFormat,
} from '@colorado-startups/ai-application-connectors/connect';

const firstClient: AiClientEntry | undefined = AI_CLIENTS[0];
const firstProvider: OAuthProviderEntry | undefined = OAUTH_PROVIDERS[0];

if (firstClient && firstProvider) {
  const recipe: RenderedClientRecipe = renderClientRecipe(firstClient, {
    slug: 'demo',
    name: 'Demo',
    mcpUrl: 'https://demo.example.org/mcp',
    stdioPackage: '@example/demo',
  });
  void recipe.authModes;
}

void resolveClientId('gemini');
void getClient('boodlebox');
void isOAuthProviderId('github');
void getOAuthProvider('apple');
void filterClientsForApp(['hermes']);
void groupClientsByTier();
void groupOAuthProvidersByTier();
void isAllowedAiClient('claude');
void isBlockedPrcHost('deepseek.com');
void validateOAuthProvidersRegistry();
void validateRegistry();
const connectFormat: WritableConfigFormat = 'json';
void connectFormat;
void writeClientConfig;
void removeClientConfig;
