// SPDX-License-Identifier: Apache-2.0

export interface ZipEntry {
  path: string;
  content: string | Uint8Array;
}

export interface PackToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: {
    title: string;
    readOnlyHint?: boolean;
    destructiveHint?: boolean;
    idempotentHint?: boolean;
    openWorldHint?: boolean;
    [key: string]: unknown;
  };
}

export interface ServerJsonConfig {
  name: string;
  title: string;
  description: string;
  version: string;
  websiteUrl: string;
  repository: {
    url: string;
    source?: string;
  };
  remotes: Array<{
    type?: string;
    url: string;
    variables?: Record<string, unknown>;
  }>;
  tools?: PackToolDefinition[];
}

export interface McpbPlatformOverride {
  command?: string;
  args?: string[];
  env?: Record<string, string>;
}

export interface McpbServerConfig {
  type: 'node' | 'python' | 'binary';
  entry_point: string;
  mcp_config: {
    command: string;
    args?: string[];
    env?: Record<string, string>;
    platform_overrides?: Record<string, McpbPlatformOverride>;
  };
}

export interface McpbConfig {
  id: string;
  displayName?: string;
  title?: string;
  version: string;
  description: string;
  license?: string;
  homepage?: string;
  documentation?: string;
  author?: {
    name?: string;
    url?: string;
  };
  server: McpbServerConfig;
  tools?: PackToolDefinition[];
  files?: ZipEntry[];
}

export interface OpenAiOAuthConfig {
  client: {
    mode: 'dcr' | 'provided' | 'cimd';
    clientId?: string;
    tokenEndpointAuthMethod?: string;
  };
  authorizationUrl: string;
  tokenUrl: string;
  registrationUrl?: string;
  authorizationServerBase?: string;
  resource?: string;
  baseScopes?: string[];
  defaultScopes?: string[];
}

export interface OpenAiPluginConfig {
  id: string;
  displayName?: string;
  title?: string;
  shortDescription: string;
  longDescription?: string;
  description?: string;
  version: string;
  author?: {
    name?: string;
    url?: string;
  };
  homepage?: string;
  repository?: string;
  keywords?: string[];
  developerName?: string;
  category?: string;
  capabilities?: string[];
  license?: string;
  websiteURL?: string;
  websiteUrl?: string;
  supportURL: string;
  privacyPolicyURL: string;
  termsOfServiceURL?: string;
  termsUrl?: string;
  mcpUrl: string;
  authType?: 'none' | 'oauth';
  oauth?: OpenAiOAuthConfig;
  defaultPrompt?: string[];
  composerIconPath?: string;
  logoPath?: string;
  brandColor?: string;
  onboardingSkill?: string;
  review?: Record<string, unknown>;
  publication?: Record<string, unknown>;
  pluginSchema?: string;
  mcpSchema?: string;
  skillMarkdown?: string;
  tools?: PackToolDefinition[];
  assets?: ZipEntry[];
}

export interface M365Config {
  id: string;
  appId: string;
  name?: string;
  title?: string;
  shortDescription: string;
  longDescription?: string;
  instructions?: string;
  version: string;
  developerName?: string;
  websiteUrl: string;
  privacyUrl: string;
  termsOfUseUrl?: string;
  termsUrl?: string;
  mcpUrl: string;
  colorIcon?: string;
  outlineIcon?: string;
  accentColor?: string;
  manifestVersion?: '1.19' | '1.24';
  declarativeAgentVersion?: 'v1.3' | 'v1.4';
  auth?: {
    type: 'none' | 'oauth';
    referenceId?: string;
  };
  tools: PackToolDefinition[];
  assets?: ZipEntry[];
}

export interface ClaudeDirectorySubmissionConfig {
  serverName?: string;
  name?: string;
  remoteMcpUrl?: string;
  mcpUrl?: string;
  privacyPolicyUrl?: string;
  privacyUrl?: string;
  authentication?: 'none' | 'oauth';
  directoryUrl?: string;
  tools: PackToolDefinition[];
}

export interface ClaudeDirectorySubmission {
  directoryUrl?: string;
  serverName: string;
  remoteMcpUrl: string;
  authentication: 'none' | 'oauth';
  privacyPolicyUrl: string;
  toolTitlesVerified: boolean;
  toolHintsVerified: boolean;
}

export interface OpenAiAppsManifestConfig {
  name?: string;
  title?: string;
  registryId?: string;
  id?: string;
  mcpEndpoint?: string;
  mcpUrl?: string;
  privacyPolicyUrl?: string;
  privacyUrl?: string;
  termsOfServiceUrl?: string;
  termsUrl?: string;
  tools: PackToolDefinition[];
  testCases?: unknown[];
}

export interface OpenAiAppsManifest {
  name: string;
  registryId: string;
  mcpEndpoint: string;
  transport: 'streamable-http';
  privacyPolicyUrl: string;
  termsOfServiceUrl: string;
  toolAnnotations: Array<{
    name: string;
    title: string;
    annotations: Record<string, unknown>;
  }>;
  testCases?: unknown[];
}

export interface DirectoryPackageBaseConfig {
  slug?: string;
  id?: string;
  name?: string;
  title?: string;
  mcpUrl: string;
  privacyPolicyUrl?: string;
  privacyUrl?: string;
  termsOfServiceUrl?: string;
  termsUrl?: string;
  authentication?: 'none' | 'oauth';
  auth?: { type: 'none' | 'oauth'; referenceId?: string };
  claudeDirectoryUrl?: string;
  stdioPackage?: string | null;
  clientIds?: string[];
  testCases?: unknown[];
  m365?: Omit<M365Config, 'tools'>;
  tools: PackToolDefinition[];
}

export type DirectoryPackageConfig =
  | (DirectoryPackageBaseConfig & ServerJsonConfig & { serverJson?: ServerJsonConfig })
  | (DirectoryPackageBaseConfig & { serverJson: ServerJsonConfig } & ({ name: string } | { title: string }));

export interface DirectoryPackage {
  serverJson: Record<string, unknown>;
  toolAnnotations: Array<{
    name: string;
    title: string;
    annotations: Record<string, unknown>;
  }>;
  clientConfigs: Record<string, {
    path: string;
    format: string;
    content: string;
    stdioConfig?: string;
  }>;
  openaiAppsManifest: OpenAiAppsManifest;
  claudeDirectorySubmission: ClaudeDirectorySubmission;
  m365?: {
    manifestJson: Record<string, unknown>;
    declarativeAgentJson: Record<string, unknown>;
    aiPluginJson: Record<string, unknown>;
  };
}

export const SERVER_SCHEMA_URL: string;
export const PRC_BLOCKED_DOMAINS: readonly string[];

export function crc32(bytes: Uint8Array): number;
export function normalizeZipPath(rawPath: string): string;
export function buildZip(entries: ZipEntry[]): Uint8Array;
export function isBlockedPrcHost(hostname: string): boolean;
export function assertSafePublicUrl(rawUrl: string, label?: string, opts?: { allowLocalhostHttp?: boolean }): URL;
export function validateToolAnnotations(tools: PackToolDefinition[]): PackToolDefinition[];
export function buildServerJson(config: ServerJsonConfig): Record<string, unknown>;
export function buildMcpbBundle(config: McpbConfig): {
  manifest: Record<string, unknown>;
  entries: ZipEntry[];
  zip: Uint8Array;
};
export function buildOpenAiPluginBundle(config: OpenAiPluginConfig): {
  pluginJson: Record<string, unknown>;
  mcpJson: Record<string, unknown>;
  entries: ZipEntry[];
  zip: Uint8Array;
};
export function buildM365Bundle(config: M365Config): {
  manifestJson: Record<string, unknown>;
  declarativeAgentJson: Record<string, unknown>;
  aiPluginJson: Record<string, unknown>;
  entries: ZipEntry[];
  zip: Uint8Array;
};
export function buildClaudeDirectorySubmission(config: ClaudeDirectorySubmissionConfig): ClaudeDirectorySubmission;
export function buildOpenAiAppsManifest(config: OpenAiAppsManifestConfig): OpenAiAppsManifest;
export function buildDirectoryPackage(config: DirectoryPackageConfig): DirectoryPackage;
export function parsePackCli(argv: string[]): {
  configPath: string;
  outDir: string;
  termsUrl: string;
  serverJson: boolean;
  mcpb: boolean;
  openaiZip: boolean;
  m365: boolean;
  directoryBundle: boolean;
  quiet: boolean;
};
export function runPackCli(argv: string[], cwd?: string): {
  outDir: string;
  written: string[];
};
