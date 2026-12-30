// SPDX-License-Identifier: Apache-2.0
// Compile-time type check for public declarations via package exports.

import {
  AI_CLIENTS,
  CONFIG_PLATFORMS,
  FEATURED_CLIENT_IDS,
  FEATURED_CLOSED_CLIENT_IDS,
  FEATURED_CLOSED_CLIENTS,
  FEATURED_GROUPS,
  FEATURED_OPEN_CLIENT_IDS,
  FEATURED_OPEN_CLIENTS,
  OAUTH_PROVIDERS,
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
  type AiClientEntry,
  type ClientConfigPaths,
  type ConfigPlatform,
  type FeaturedClientGroup,
  type OAuthProviderEntry,
  type RemoteConfigKind,
  type RenderedClientRecipe,
} from '@colorado-startups/ai-application-connectors';

import {
  detectInstalledClients,
  parseConnectCli,
  removeClientConfig,
  resolveClientConfigPath,
  runConnectCli,
  writeClientConfig,
  type ClientDetectionReason,
  type ConnectCliResult,
  type ConnectTransport,
  type DetectInstalledClientsOptions,
  type DetectedClientEntry,
  type ParsedConnectCli,
  type RemoveClientConfigDryRunResult,
  type ResolveClientConfigPathOptions,
  type WritableConfigFormat,
  type WriteClientConfigDryRunResult,
  type WriteClientConfigOptions,
} from '@colorado-startups/ai-application-connectors/connect';

import {
  buildClaudeDirectorySubmission,
  buildDirectoryPackage,
  buildM365Bundle,
  buildMcpbBundle,
  buildOpenAiAppsManifest,
  buildOpenAiPluginBundle,
  buildServerJson,
  buildZip,
  crc32,
  normalizeZipPath,
  parsePackCli,
  runPackCli,
  type DirectoryPackage,
  type DirectoryPackageConfig,
  type PackToolDefinition,
  type ServerJsonConfig,
} from '@colorado-startups/ai-application-connectors/pack';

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
  void recipe.featuredGroup;
  void recipe.featuredRank;
}

const featuredGroupCheck: FeaturedClientGroup = 'open';
void featuredGroupCheck;
const geminiKindCheck: RemoteConfigKind = 'geminiHttpUrl';
const clineKindCheck: RemoteConfigKind = 'clineStreamableHttp';
const mcpServersHttpKindCheck: RemoteConfigKind = 'mcpServersHttp';
void geminiKindCheck;
void clineKindCheck;
void mcpServersHttpKindCheck;
void FEATURED_GROUPS;
void FEATURED_OPEN_CLIENT_IDS;
void FEATURED_CLOSED_CLIENT_IDS;
void FEATURED_CLIENT_IDS;
void FEATURED_OPEN_CLIENTS;
void FEATURED_CLOSED_CLIENTS;
void getFeaturedClients();
void resolveClientId('gemini');
void resolveClientId('windsurf');
void resolveClientId('cursor');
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
const platformCheck: ConfigPlatform = CONFIG_PLATFORMS[0] ?? 'linux';
const pathsOpts: ResolveClientConfigPathOptions = { platform: platformCheck, homeDir: '/home/demo', cwd: '/home/demo/app', env: {} };
const resolvedPathCheck: string | null = resolveClientConfigPath('claude', pathsOpts);
void resolvedPathCheck;
const detectOpts: DetectInstalledClientsOptions = { ...pathsOpts, clientIds: ['claude'], includeMissing: true };
const detectedEntries: DetectedClientEntry[] = detectInstalledClients(detectOpts);
const reasonCheck: ClientDetectionReason | undefined = detectedEntries[0]?.reason;
void reasonCheck;
const clientPathsCheck: ClientConfigPaths | null | undefined = firstClient?.configPaths;
void clientPathsCheck;
// @ts-expect-error platform must be darwin, linux, or win32
const invalidPlatformOpts: ResolveClientConfigPathOptions = { platform: 'freebsd' };
void invalidPlatformOpts;
const toolCheck: PackToolDefinition = {
  name: 'demo_tool',
  description: 'Demo read-only tool.',
  inputSchema: { type: 'object' },
  annotations: { title: 'Demo Tool', readOnlyHint: true },
};
void toolCheck;
void buildClaudeDirectorySubmission;
void buildDirectoryPackage;
void buildM365Bundle;
void buildMcpbBundle;
void buildOpenAiAppsManifest;
void buildOpenAiPluginBundle;
void buildServerJson;
void buildZip;
void crc32;
void normalizeZipPath;
void parsePackCli;
void runPackCli;
type _DirPkgCheck = DirectoryPackage;

const nestedServerJson: ServerJsonConfig = {
  name: 'io.github.example/demo',
  title: 'Demo App',
  description: 'Nested server.json config.',
  version: '1.0.0',
  websiteUrl: 'https://demo.example.org',
  repository: { url: 'https://github.com/example/demo' },
  remotes: [{ url: 'https://demo.example.org/mcp' }],
};

const serverJsonOnlyConfig: DirectoryPackageConfig = {
  slug: 'demo',
  name: 'io.github.example/demo',
  title: 'Demo App',
  mcpUrl: 'https://demo.example.org/mcp',
  serverJson: nestedServerJson,
  tools: [toolCheck],
};
void serverJsonOnlyConfig;

const flatDirectoryConfig: DirectoryPackageConfig = {
  slug: 'demo',
  name: 'io.github.example/demo',
  title: 'Demo App',
  description: 'Flat directory config.',
  version: '1.0.0',
  websiteUrl: 'https://demo.example.org',
  repository: { url: 'https://github.com/example/demo' },
  remotes: [{ url: 'https://demo.example.org/mcp' }],
  mcpUrl: 'https://demo.example.org/mcp',
  tools: [toolCheck],
};
void flatDirectoryConfig;

// @ts-expect-error DirectoryPackageConfig requires top-level ServerJsonConfig fields or nested serverJson
const invalidDirectoryConfig: DirectoryPackageConfig = {
  slug: 'demo',
  mcpUrl: 'https://demo.example.org/mcp',
  tools: [toolCheck],
};
void invalidDirectoryConfig;

// @ts-expect-error serverJson-only DirectoryPackageConfig still requires top-level name or title for buildDirectoryPackage()
const invalidServerJsonOnlyConfig: DirectoryPackageConfig = {
  slug: 'demo',
  mcpUrl: 'https://demo.example.org/mcp',
  serverJson: nestedServerJson,
  tools: [toolCheck],
};
void invalidServerJsonOnlyConfig;

// @ts-expect-error stdioPackage cannot be combined with default streamable-http transport
const invalidWriteOptions: WriteClientConfigOptions = {
  filePath: '/tmp/mcp.json',
  slug: 'demo',
  name: 'Demo',
  mcpUrl: 'https://demo.example.org/mcp',
  stdioPackage: '@example/demo',
};
void invalidWriteOptions;

const validStdioOptions: WriteClientConfigOptions = {
  filePath: '/tmp/mcp.json',
  slug: 'demo',
  name: 'Demo',
  transport: 'stdio',
  stdioPackage: '@example/demo',
  dryRun: true,
};
void validStdioOptions;

// @ts-expect-error transport: 'stdio' requires stdioPackage
const missingStdioPkg: WriteClientConfigOptions = {
  filePath: '/tmp/mcp.json',
  slug: 'demo',
  name: 'Demo',
  transport: 'stdio',
};
void missingStdioPkg;

// @ts-expect-error transport: 'stdio' rejects non-empty mcpUrl
const stdioWithUrl: WriteClientConfigOptions = {
  filePath: '/tmp/mcp.json',
  slug: 'demo',
  name: 'Demo',
  transport: 'stdio',
  stdioPackage: '@example/demo',
  mcpUrl: 'https://demo.example.org/mcp',
};
void stdioWithUrl;

const transportCheck: ConnectTransport = 'stdio';
void transportCheck;

const writeDryCheck: WriteClientConfigDryRunResult = writeClientConfig({
  filePath: '/tmp/mcp.json',
  slug: 'demo',
  name: 'Demo',
  transport: 'stdio',
  stdioPackage: '@example/demo',
  dryRun: true,
});
const previewTextCheck: string = writeDryCheck.preview;
void previewTextCheck;

const removeDryCheck: RemoveClientConfigDryRunResult = removeClientConfig({
  filePath: '/tmp/mcp.json',
  slug: 'demo',
  dryRun: true,
});
const removePreviewCheck: string | null = removeDryCheck.preview;
void removePreviewCheck;

const parsedCliCheck: ParsedConnectCli = parseConnectCli(['list', '--installed']);
const cliResultCheck: ConnectCliResult = runConnectCli(['list'], { platform: 'linux', homeDir: '/home/demo' });
void parsedCliCheck;
void cliResultCheck;
