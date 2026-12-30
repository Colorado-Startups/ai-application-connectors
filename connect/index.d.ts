// SPDX-License-Identifier: Apache-2.0

import type { ClientConfigFormat, ClientTier, ClientTransport, ConfigPlatform, RemoteConfigKind } from '../registry/index.d.ts';

export type WritableConfigFormat = 'json' | 'toml' | 'yaml';
export type ConnectTransport = ClientTransport;

export interface ResolveClientConfigPathOptions {
  platform?: ConfigPlatform;
  homeDir?: string;
  env?: Record<string, string | undefined>;
  cwd?: string;
}

export interface DetectInstalledClientsOptions extends ResolveClientConfigPathOptions {
  clientIds?: readonly string[];
  includeMissing?: boolean;
}

export type ClientDetectionReason =
  | 'config_file'
  | 'config_dir'
  | 'missing'
  | 'portal_only'
  | 'symlink_refused'
  | 'permission_denied'
  | 'invalid_target';

export interface DetectedClientEntry {
  id: string;
  name: string;
  configFormat: ClientConfigFormat;
  configPath: string | null;
  configDir: string | null;
  installed: boolean;
  configExists: boolean;
  configDirExists: boolean;
  symlinkRefused: boolean;
  reason: ClientDetectionReason;
}

export interface WriteClientConfigBaseOptions {
  filePath: string;
  slug: string;
  name: string;
  clientId?: string;
  format?: WritableConfigFormat;
  remoteConfigKind?: RemoteConfigKind;
  backup?: boolean;
  dryRun?: boolean;
}

export interface WriteRemoteClientConfigOptions extends WriteClientConfigBaseOptions {
  transport?: 'streamable-http';
  mcpUrl: string;
  stdioPackage?: null | '';
}

export interface WriteStdioClientConfigOptions extends WriteClientConfigBaseOptions {
  transport: 'stdio';
  stdioPackage: string;
  mcpUrl?: null | '';
}

export type WriteClientConfigOptions = WriteRemoteClientConfigOptions | WriteStdioClientConfigOptions;

export interface WriteClientConfigResult {
  changed: boolean;
  filePath: string;
  backupPath: string | null;
  format: WritableConfigFormat;
  remoteConfigKind: RemoteConfigKind;
  transport: ConnectTransport;
  mode: number;
}

export interface WriteClientConfigDryRunResult extends WriteClientConfigResult {
  backupPath: null;
  preview: string;
}

export interface RemoveClientConfigOptions {
  filePath: string;
  slug: string;
  clientId?: string;
  format?: WritableConfigFormat;
  remoteConfigKind?: RemoteConfigKind;
  backup?: boolean;
  dryRun?: boolean;
}

export interface RemoveClientConfigResult {
  changed: boolean;
  filePath: string;
  backupPath: string | null;
}

export interface RemoveClientConfigDryRunResult extends RemoveClientConfigResult {
  backupPath: null;
  preview: string | null;
}

export interface ConnectCliRuntimeOptions {
  cwd?: string;
  homeDir?: string;
  env?: Record<string, string | undefined>;
  platform?: ConfigPlatform;
}

export interface ParsedConnectCliHelp {
  command: 'help';
  quiet: boolean;
}

export interface ParsedConnectCliList {
  command: 'list';
  installed: boolean;
  quiet: boolean;
}

export interface ParsedConnectCliConnect {
  command: 'connect';
  clientId: string;
  slug: string;
  name: string;
  transport: ConnectTransport;
  mcpUrl: string | null;
  stdioPackage: string | null;
  filePath: string | null;
  dryRun: boolean;
  backup: boolean;
  quiet: boolean;
}

export interface ParsedConnectCliDisconnect {
  command: 'disconnect';
  clientId: string;
  slug: string;
  filePath: string | null;
  dryRun: boolean;
  backup: boolean;
  quiet: boolean;
}

export type ParsedConnectCli =
  | ParsedConnectCliHelp
  | ParsedConnectCliList
  | ParsedConnectCliConnect
  | ParsedConnectCliDisconnect;

export interface ConnectCliListEntry extends DetectedClientEntry {
  tier: ClientTier;
  oss: boolean;
  transports: ClientTransport[];
  writable: boolean;
}

export type ConnectCliResult =
  | { command: 'help'; usage: string }
  | { command: 'list'; installedOnly: boolean; count: number; clients: ConnectCliListEntry[] }
  | ({ command: 'connect'; clientId: string } & (WriteClientConfigResult | WriteClientConfigDryRunResult))
  | ({ command: 'disconnect'; clientId: string } & (RemoveClientConfigResult | RemoveClientConfigDryRunResult));

export function writeClientConfig(opts: WriteClientConfigOptions & { dryRun: true }): WriteClientConfigDryRunResult;
export function writeClientConfig(opts: WriteClientConfigOptions): WriteClientConfigResult | WriteClientConfigDryRunResult;

export function resolveClientConfigPath(
  clientId: string,
  opts?: ResolveClientConfigPathOptions,
): string | null;

export function detectInstalledClients(
  opts?: DetectInstalledClientsOptions,
): DetectedClientEntry[];

export function removeClientConfig(opts: RemoveClientConfigOptions & { dryRun: true }): RemoveClientConfigDryRunResult;
export function removeClientConfig(opts: RemoveClientConfigOptions): RemoveClientConfigResult | RemoveClientConfigDryRunResult;

export function parseConnectCli(argv: string[]): ParsedConnectCli;
export function runConnectCli(argv: string[], runtimeOpts?: ConnectCliRuntimeOptions): ConnectCliResult;
