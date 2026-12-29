// SPDX-License-Identifier: Apache-2.0

import type { ClientConfigFormat, ConfigPlatform, RemoteConfigKind } from '../registry/index.d.ts';

export type WritableConfigFormat = 'json' | 'toml' | 'yaml';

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

export interface WriteClientConfigOptions {
  filePath: string;
  slug: string;
  name: string;
  mcpUrl: string;
  clientId?: string;
  format?: WritableConfigFormat;
  remoteConfigKind?: RemoteConfigKind;
  backup?: boolean;
}

export interface RemoveClientConfigOptions {
  filePath: string;
  slug: string;
  clientId?: string;
  format?: WritableConfigFormat;
  remoteConfigKind?: RemoteConfigKind;
  backup?: boolean;
}

export function writeClientConfig(opts: WriteClientConfigOptions): {
  changed: boolean;
  filePath: string;
  backupPath: string | null;
  format: WritableConfigFormat;
  remoteConfigKind: RemoteConfigKind;
  mode: number;
};

export function resolveClientConfigPath(
  clientId: string,
  opts?: ResolveClientConfigPathOptions,
): string | null;

export function detectInstalledClients(
  opts?: DetectInstalledClientsOptions,
): DetectedClientEntry[];

export function removeClientConfig(opts: RemoveClientConfigOptions): {
  changed: boolean;
  filePath: string;
  backupPath: string | null;
};
