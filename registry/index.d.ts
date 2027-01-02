// SPDX-License-Identifier: Apache-2.0

export type ClientConfigFormat = 'json' | 'toml' | 'yaml' | 'portal';
export type ConfigPlatform = 'darwin' | 'linux' | 'win32';
export interface ClientConfigPaths {
  readonly darwin: string | null;
  readonly linux: string | null;
  readonly win32: string | null;
}
export type ClientTransport = 'streamable-http' | 'stdio';
export type ClientTier = 'oss-team' | 'oss-local' | 'everyday' | 'ide';
export type FeaturedClientGroup = 'open' | 'closed';
export type AiClientAuthMode = 'oauth21_dcr' | 'pairing_code';
export type OAuthProviderTier = 'featured' | 'ai-app' | 'community';
export type OAuthClientAuthMethod =
  | 'client_secret_post'
  | 'client_secret_basic'
  | 'apple_client_secret_jwt'
  | 'pkce_public_or_basic';
export type RemoteConfigKind =
  | 'mcpServers'
  | 'mcpServersHttp'
  | 'geminiHttpUrl'
  | 'clineStreamableHttp'
  | 'anythingllmMcp'
  | 'openclawMcp'
  | 'zedContextServers'
  | 'opencodeMcp'
  | 'gooseYaml'
  | 'hermesYaml'
  | 'continueYaml'
  | 'tomlMcpServers'
  | 'vibeTomlArray'
  | 'vscodeServers'
  | 'windsurfServerUrl';

export interface AiClientEntry {
  readonly id: string;
  readonly aliases: readonly string[];
  readonly name: string;
  readonly configPath: string;
  readonly configPaths?: ClientConfigPaths | null;
  readonly configFormat: ClientConfigFormat;
  readonly transports: readonly ClientTransport[];
  readonly storeSafe: boolean;
  readonly tier: ClientTier;
  readonly oss: boolean;
  readonly localOpenWeight: boolean;
  readonly mcpApps: boolean;
  readonly recommended: boolean;
  readonly featuredGroup: FeaturedClientGroup | null;
  readonly featuredRank: number | null;
  readonly licenseNote: string | null;
  readonly authModes: readonly AiClientAuthMode[];
  readonly recommendedOAuthProvider: string | null;
  readonly fallbackOAuthProviders: readonly string[];
  readonly defaultScopes: readonly string[];
  readonly docUrl: string;
  readonly checkedAt: string;
  readonly remoteCliTemplate: string | null;
  readonly stdioCliTemplate: string | null;
  readonly deeplinkTemplate: string | null;
  readonly remoteConfigKind: RemoteConfigKind;
  readonly stepsTemplate: readonly string[];
}

export interface FeaturedClientsConfig {
  readonly open: readonly string[];
  readonly closed: readonly string[];
}

export interface AiClientsRegistry {
  readonly schemaVersion: string;
  readonly checkedAt: string;
  readonly featured?: FeaturedClientsConfig;
  readonly clients: readonly AiClientEntry[];
}

export interface OAuthProviderEntry {
  readonly id: string;
  readonly label: string;
  readonly tier: OAuthProviderTier;
  readonly shortNote: string;
  readonly authorizeUrl: string;
  readonly tokenUrl: string;
  readonly userinfoUrl: string | null;
  readonly jwksUrl: string | null;
  readonly issuer: string | null;
  readonly scope: string;
  readonly pkce: boolean;
  readonly responseMode: 'form_post' | null;
  readonly clientAuth: OAuthClientAuthMethod;
  readonly oidc: boolean;
  readonly docUrl: string;
  readonly checkedAt: string;
}

export interface OAuthProvidersRegistry {
  readonly schemaVersion: string;
  readonly checkedAt: string;
  readonly providers: readonly OAuthProviderEntry[];
}

export interface AppRecipeConfig {
  slug: string;
  name: string;
  mcpUrl: string;
  stdioPackage?: string | null;
}

export interface RenderedClientRecipe {
  id: string;
  name: string;
  configPath: string;
  configPaths: ClientConfigPaths | null;
  configFormat: ClientConfigFormat;
  docUrl: string;
  checkedAt: string;
  tier: ClientTier;
  oss: boolean;
  localOpenWeight: boolean;
  mcpApps: boolean;
  recommended: boolean;
  featuredGroup: FeaturedClientGroup | null;
  featuredRank: number | null;
  licenseNote: string | null;
  authModes: AiClientAuthMode[];
  recommendedOAuthProvider: string | null;
  fallbackOAuthProviders: string[];
  defaultScopes: string[];
  deeplink: string | null;
  remoteCli: string | null;
  stdioCli: string | null;
  remoteConfig: string;
  stdioConfig: string | null;
  steps: string[];
}

export const REGISTRY_VERSION: string;
export const CHECKED_AT: string;
export const AI_CLIENTS: readonly AiClientEntry[];
export const AI_CLIENT_IDS: readonly string[];
export const CLIENT_TIERS: readonly ClientTier[];
export const FEATURED_GROUPS: readonly FeaturedClientGroup[];
export const CONFIG_PLATFORMS: readonly ConfigPlatform[];
export const FEATURED_OPEN_CLIENT_IDS: readonly string[];
export const FEATURED_CLOSED_CLIENT_IDS: readonly string[];
export const FEATURED_CLIENT_IDS: readonly string[];
export const FEATURED_OPEN_CLIENTS: readonly AiClientEntry[];
export const FEATURED_CLOSED_CLIENTS: readonly AiClientEntry[];
export const AI_CLIENT_AUTH_MODES: readonly AiClientAuthMode[];
export const DEFAULT_AI_CONNECTOR_SCOPES: readonly string[];

export const OAUTH_PROVIDERS_VERSION: string;
export const OAUTH_PROVIDERS_CHECKED_AT: string;
export const OAUTH_PROVIDERS: readonly OAuthProviderEntry[];
export const OAUTH_PROVIDER_IDS: readonly string[];
export const OAUTH_PROVIDER_TIERS: readonly OAuthProviderTier[];

export const PRC_EXCLUDED_TOKENS: ReadonlySet<string>;
export const PRC_BLOCKED_DOMAINS: readonly string[];

export function isBlockedPrcHost(hostname: string): boolean;
export function isAllowedAiClient(nameOrId: string): boolean;
export function resolveClientId(idOrAlias: string): string | null;
export function getClient(idOrAlias: string): AiClientEntry | null;
export function isOAuthProviderId(id: string): boolean;
export function getOAuthProvider(id: string): OAuthProviderEntry | null;
export function filterClientsForApp(ids: readonly string[]): AiClientEntry[];
export function groupClientsByTier<T extends { tier?: ClientTier }>(clients?: readonly T[]): Record<ClientTier, T[]>;
export function getFeaturedClients<T extends { featuredGroup?: FeaturedClientGroup | null; featuredRank?: number | null }>(
  clients?: readonly T[],
): Record<FeaturedClientGroup, T[]>;
export function groupOAuthProvidersByTier<T extends { tier: OAuthProviderTier }>(
  providers?: readonly T[],
): Record<OAuthProviderTier, T[]>;
export function renderClientRecipe(clientOrId: string | AiClientEntry, appConfig: AppRecipeConfig): RenderedClientRecipe;
export function validateOAuthProvidersRegistry(registry?: OAuthProvidersRegistry): {
  count: number;
  checkedAt: string;
  ids: Set<string>;
};
export function validateRegistry(
  registry?: AiClientsRegistry,
  oauthRegistry?: OAuthProvidersRegistry,
): {
  count: number;
  oauthProviderCount: number;
  featuredOpenCount: number;
  featuredClosedCount: number;
  checkedAt: string;
};
