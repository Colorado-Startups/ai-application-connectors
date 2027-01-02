// SPDX-License-Identifier: Apache-2.0
// Node-only cross-platform OS config path resolver and symlink-safe client detector (AAC-9).
// Uses fs.lstatSync only: never opens, reads, parses, creates, or modifies user config files.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AI_CLIENTS, CONFIG_PLATFORMS, filterClientsForApp, getClient, resolveClientId } from '../registry/index.mjs';

const VALID_PLATFORMS = new Set(CONFIG_PLATFORMS);
const DARWIN_SYSTEM_SYMLINKS = new Set(['/var', '/tmp', '/etc']);
const FORBIDDEN_ENV_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const REQUIRE_CONFIG_FILE_CLIENT_IDS = new Set(['gemini', 'github-copilot']);
const DETECTION_REASON_RANK = Object.freeze({
  config_file: 4,
  config_dir: 3,
  symlink_refused: 2,
  permission_denied: 2,
  invalid_target: 2,
  missing: 1,
  portal_only: 0,
});
const ALIAS_CONFIG_PATHS = Object.freeze({
  'claude-code': Object.freeze({
    darwin: '~/.claude.json',
    linux: '~/.claude.json',
    win32: '%USERPROFILE%\\.claude.json',
    allowDirOnly: false,
  }),
});
const CANONICAL_FALLBACK_ALIASES = Object.freeze({
  claude: Object.freeze(['claude-code']),
});
const CLIENT_FALLBACK_CONFIG_PATHS = Object.freeze({
  kilo: Object.freeze([
    Object.freeze({
      darwin: '~/.config/kilo/kilo.json',
      linux: '$XDG_CONFIG_HOME/kilo/kilo.json',
      win32: '%USERPROFILE%\\.config\\kilo\\kilo.json',
    }),
  ]),
});
const WIN32_ABS_RE = /^(?:[A-Za-z]:[\\/]|\\\\[^\\/]+[\\/][^\\/]+)/;
const POSIX_VAR_PREFIX_RE = /^\$([A-Z0-9_]+)\//;
const WIN32_VAR_PREFIX_RE = /^%([A-Z0-9_]+)%\\/;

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

function isAbsoluteForPlatform(value, platform) {
  if (typeof value !== 'string' || !value) return false;
  if (platform === 'win32') {
    return WIN32_ABS_RE.test(value);
  }
  return value.startsWith('/');
}

function assertValidPathInput(value, label, platform) {
  if (typeof value !== 'string' || !value.trim() || hasControlOrLoneSurrogate(value)) {
    throw new TypeError(`${label} must be a non-empty string without control characters`);
  }
  if (!isAbsoluteForPlatform(value, platform)) {
    throw new TypeError(`${label} must be an absolute ${platform} path`);
  }
  return value;
}

function getEnvVar(env, key, platform) {
  if (Object.hasOwn(env, key)) {
    return env[key];
  }
  if (platform === 'win32') {
    const lowerTarget = key.toLowerCase();
    for (const ownKey of Object.keys(env)) {
      if (!FORBIDDEN_ENV_KEYS.has(ownKey) && ownKey.toLowerCase() === lowerTarget) {
        return env[ownKey];
      }
    }
  }
  return undefined;
}

function resolveEnvObject(opts, platform) {
  if (opts.env !== undefined) {
    if (!isPlainObject(opts.env)) {
      throw new TypeError('env must be a plain object when provided');
    }
    return opts.env;
  }
  if (platform === process.platform && opts.homeDir === undefined) {
    return process.env;
  }
  return {};
}

function resolveHomeDir(platform, opts, effectiveEnv) {
  if (opts.homeDir !== undefined) {
    return assertValidPathInput(opts.homeDir, 'homeDir', platform);
  }
  const envHome = platform === 'win32'
    ? (getEnvVar(effectiveEnv, 'USERPROFILE', platform) || getEnvVar(effectiveEnv, 'HOME', platform))
    : getEnvVar(effectiveEnv, 'HOME', platform);
  if (typeof envHome === 'string' && envHome.length > 0) {
    return assertValidPathInput(envHome, 'env home directory', platform);
  }
  const hostHome = os.homedir();
  if (isAbsoluteForPlatform(hostHome, platform)) {
    return hostHome;
  }
  throw new TypeError(`homeDir is required to resolve ${platform} paths on ${process.platform}`);
}

function resolveCwd(platform, opts) {
  if (opts.cwd !== undefined) {
    return assertValidPathInput(opts.cwd, 'cwd', platform);
  }
  const hostCwd = process.cwd();
  if (isAbsoluteForPlatform(hostCwd, platform)) {
    return hostCwd;
  }
  throw new TypeError(`cwd is required to resolve workspace-relative ${platform} paths on ${process.platform}`);
}

function expandPosixTemplate(template, platform, opts, effectiveEnv) {
  if (template.startsWith('~/')) {
    return path.posix.join(resolveHomeDir(platform, opts, effectiveEnv), template.slice(2));
  }
  const varMatch = POSIX_VAR_PREFIX_RE.exec(template);
  if (varMatch) {
    const varName = varMatch[1];
    const remainder = template.slice(varMatch[0].length);
    const raw = getEnvVar(effectiveEnv, varName, platform);
    let base = null;
    if (typeof raw === 'string' && raw.length > 0) {
      if (hasControlOrLoneSurrogate(raw)) {
        throw new TypeError(`env.${varName} must not contain control characters`);
      }
      // Per XDG Base Directory Specification, relative values are ignored in favor of defaults.
      if (raw.startsWith('/')) {
        base = path.posix.normalize(raw);
      }
    }
    if (base === null) {
      const home = resolveHomeDir(platform, opts, effectiveEnv);
      base = varName === 'XDG_DATA_HOME'
        ? path.posix.join(home, '.local', 'share')
        : path.posix.join(home, '.config');
    }
    return path.posix.join(base, remainder);
  }
  return path.posix.resolve(resolveCwd(platform, opts), template);
}

function expandWin32Template(template, opts, effectiveEnv) {
  if (template.startsWith('~\\')) {
    return path.win32.join(resolveHomeDir('win32', opts, effectiveEnv), template.slice(2));
  }
  const varMatch = WIN32_VAR_PREFIX_RE.exec(template);
  if (varMatch) {
    const varName = varMatch[1];
    const remainder = template.slice(varMatch[0].length);
    const raw = getEnvVar(effectiveEnv, varName, 'win32');
    let base;
    if (typeof raw === 'string' && raw.length > 0) {
      base = path.win32.normalize(assertValidPathInput(raw, `env.${varName}`, 'win32'));
    } else {
      const home = resolveHomeDir('win32', opts, effectiveEnv);
      if (varName === 'APPDATA') {
        base = path.win32.join(home, 'AppData', 'Roaming');
      } else if (varName === 'LOCALAPPDATA') {
        base = path.win32.join(home, 'AppData', 'Local');
      } else {
        base = home;
      }
    }
    return path.win32.join(base, remainder);
  }
  return path.win32.resolve(resolveCwd('win32', opts), template);
}

function expandTemplateForPlatform(template, platform, opts, effectiveEnv) {
  return platform === 'win32'
    ? expandWin32Template(template, opts, effectiveEnv)
    : expandPosixTemplate(template, platform, opts, effectiveEnv);
}

export function resolveClientConfigPath(clientId, opts = {}) {
  if (opts !== undefined && !isPlainObject(opts)) {
    throw new TypeError('opts must be an object when provided');
  }
  const safeOpts = opts ?? {};
  const rawKey = typeof clientId === 'string' ? clientId.trim().toLowerCase() : '';
  const client = rawKey ? getClient(rawKey) : null;
  if (!client) {
    throw new TypeError(`Unknown AI client: ${String(clientId)}`);
  }
  const platform = safeOpts.platform ?? process.platform;
  if (!VALID_PLATFORMS.has(platform)) {
    throw new TypeError(`Unsupported platform: ${String(platform)}`);
  }
  if (safeOpts.homeDir !== undefined) {
    assertValidPathInput(safeOpts.homeDir, 'homeDir', platform);
  }
  if (safeOpts.env !== undefined && !isPlainObject(safeOpts.env)) {
    throw new TypeError('env must be a plain object when provided');
  }
  if (safeOpts.cwd !== undefined) {
    assertValidPathInput(safeOpts.cwd, 'cwd', platform);
  }
  if (client.configFormat === 'portal' || !client.configPaths) {
    return null;
  }
  const template = Object.hasOwn(ALIAS_CONFIG_PATHS, rawKey)
    ? ALIAS_CONFIG_PATHS[rawKey][platform]
    : client.configPaths[platform];
  if (!template) {
    return null;
  }
  const effectiveEnv = resolveEnvObject(safeOpts, platform);
  const primaryPath = expandTemplateForPlatform(template, platform, safeOpts, effectiveEnv);
  if (
    !Object.hasOwn(ALIAS_CONFIG_PATHS, rawKey)
    && Object.hasOwn(CLIENT_FALLBACK_CONFIG_PATHS, client.id)
    && (process.platform === 'win32') === (platform === 'win32')
  ) {
    const primaryInspection = inspectConfigPathSymlinkSafe(primaryPath, platform, false);
    if (primaryInspection.reason === 'missing') {
      for (const fallbackTemplates of CLIENT_FALLBACK_CONFIG_PATHS[client.id]) {
        const fallbackTemplate = fallbackTemplates[platform];
        if (!fallbackTemplate) continue;
        const fallbackPath = expandTemplateForPlatform(fallbackTemplate, platform, safeOpts, effectiveEnv);
        const fallbackInspection = inspectConfigPathSymlinkSafe(fallbackPath, platform, false);
        if (fallbackInspection.reason === 'config_file' || fallbackInspection.reason === 'symlink_refused') {
          return fallbackPath;
        }
      }
    }
  }
  return primaryPath;
}

function inspectConfigPathSymlinkSafe(resolvedPath, platform, allowDirOnly = true) {
  const pathMod = platform === 'win32' ? path.win32 : path.posix;
  const configDir = pathMod.dirname(resolvedPath);
  const parsed = pathMod.parse(resolvedPath);
  const rel = pathMod.relative(parsed.root, resolvedPath);
  const parts = rel ? rel.split(pathMod.sep).filter(Boolean) : [];
  let cursor = parsed.root;

  for (let i = 0; i < parts.length; i += 1) {
    cursor = pathMod.join(cursor, parts[i]);
    const isLeaf = i === parts.length - 1;
    let st;
    try {
      st = fs.lstatSync(cursor);
    } catch (err) {
      if (err && err.code === 'ENOTDIR') {
        return {
          configDir,
          installed: false,
          configExists: false,
          configDirExists: false,
          symlinkRefused: false,
          reason: 'invalid_target',
        };
      }
      if (err && err.code === 'ENOENT') {
        if (isLeaf) {
          if (allowDirOnly) {
            return {
              configDir,
              installed: true,
              configExists: false,
              configDirExists: true,
              symlinkRefused: false,
              reason: 'config_dir',
            };
          }
          return {
            configDir,
            installed: false,
            configExists: false,
            configDirExists: true,
            symlinkRefused: false,
            reason: 'missing',
          };
        }
        return {
          configDir,
          installed: false,
          configExists: false,
          configDirExists: false,
          symlinkRefused: false,
          reason: 'missing',
        };
      }
      if (err && (err.code === 'EACCES' || err.code === 'EPERM')) {
        return {
          configDir,
          installed: false,
          configExists: false,
          configDirExists: isLeaf,
          symlinkRefused: false,
          reason: 'permission_denied',
        };
      }
      throw err;
    }

    if (st.isSymbolicLink()) {
      // Allow macOS root system symlinks (/var, /tmp, /etc) on real darwin hosts only.
      if (!isLeaf && process.platform === 'darwin' && DARWIN_SYSTEM_SYMLINKS.has(cursor)) {
        continue;
      }
      return {
        configDir,
        installed: false,
        configExists: false,
        configDirExists: isLeaf,
        symlinkRefused: true,
        reason: 'symlink_refused',
      };
    }

    if (!isLeaf) {
      if (!st.isDirectory()) {
        return {
          configDir,
          installed: false,
          configExists: false,
          configDirExists: false,
          symlinkRefused: false,
          reason: 'invalid_target',
        };
      }
    } else if (st.isFile()) {
      return {
        configDir,
        installed: true,
        configExists: true,
        configDirExists: true,
        symlinkRefused: false,
        reason: 'config_file',
      };
    } else {
      return {
        configDir,
        installed: false,
        configExists: false,
        configDirExists: true,
        symlinkRefused: false,
        reason: 'invalid_target',
      };
    }
  }

  return {
    configDir,
    installed: false,
    configExists: false,
    configDirExists: false,
    symlinkRefused: false,
    reason: 'missing',
  };
}

export function detectInstalledClients(opts = {}) {
  if (opts !== undefined && !isPlainObject(opts)) {
    throw new TypeError('opts must be an object when provided');
  }
  const safeOpts = opts ?? {};
  const platform = safeOpts.platform ?? process.platform;
  if (!VALID_PLATFORMS.has(platform)) {
    throw new TypeError(`Unsupported platform: ${String(platform)}`);
  }
  if ((process.platform === 'win32') !== (platform === 'win32')) {
    throw new TypeError(`detectInstalledClients cannot inspect ${platform} filesystem paths on host platform ${process.platform}`);
  }
  if (safeOpts.includeMissing !== undefined && typeof safeOpts.includeMissing !== 'boolean') {
    throw new TypeError('includeMissing must be a boolean when provided');
  }
  const includeMissing = safeOpts.includeMissing === true;
  const clients = safeOpts.clientIds !== undefined ? filterClientsForApp(safeOpts.clientIds) : AI_CLIENTS;
  const requestedTokensById = new Map();
  if (safeOpts.clientIds !== undefined) {
    for (const rawId of safeOpts.clientIds) {
      const token = String(rawId || '').trim().toLowerCase();
      const canonical = resolveClientId(token);
      if (!canonical) continue;
      let list = requestedTokensById.get(canonical);
      if (!list) {
        list = [];
        requestedTokensById.set(canonical, list);
      }
      if (!list.includes(token)) {
        list.push(token);
      }
    }
  }
  const resolveOpts = {
    platform,
    ...(safeOpts.homeDir !== undefined ? { homeDir: safeOpts.homeDir } : {}),
    ...(safeOpts.env !== undefined ? { env: safeOpts.env } : {}),
    ...(safeOpts.cwd !== undefined ? { cwd: safeOpts.cwd } : {}),
  };

  function probeEntry(client, lookupKey, allowDirOnly) {
    const resolvedPath = resolveClientConfigPath(lookupKey, resolveOpts);
    if (resolvedPath === null) {
      return {
        id: client.id,
        name: client.name,
        configFormat: client.configFormat,
        configPath: null,
        configDir: null,
        installed: false,
        configExists: false,
        configDirExists: false,
        symlinkRefused: false,
        reason: 'portal_only',
      };
    }
    const inspection = inspectConfigPathSymlinkSafe(resolvedPath, platform, allowDirOnly);
    return {
      id: client.id,
      name: client.name,
      configFormat: client.configFormat,
      configPath: resolvedPath,
      ...inspection,
    };
  }

  const hasCodexInScan = clients.some((c) => c.id === 'codex');
  const results = [];
  for (const client of clients) {
    const canonicalAllowDirOnly = !REQUIRE_CONFIG_FILE_CLIENT_IDS.has(client.id);
    const tokens = requestedTokensById.get(client.id);
    const fallbackAliases = CANONICAL_FALLBACK_ALIASES[client.id] || [];
    let entry;

    if (client.id === 'openai' && hasCodexInScan) {
      // Avoid double-counting ~/.codex/config.toml when both openai and codex are in the scan.
      entry = {
        id: client.id,
        name: client.name,
        configFormat: client.configFormat,
        configPath: null,
        configDir: null,
        installed: false,
        configExists: false,
        configDirExists: false,
        symlinkRefused: false,
        reason: 'portal_only',
      };
    } else if (tokens && tokens.length > 0 && tokens.every((t) => Object.hasOwn(ALIAS_CONFIG_PATHS, t))) {
      // Caller explicitly requested only variant alias(es) (e.g. ['claude-code']).
      entry = probeEntry(client, tokens[0], ALIAS_CONFIG_PATHS[tokens[0]].allowDirOnly);
      for (const variantKey of tokens.slice(1)) {
        if (entry.reason === 'config_file') break;
        const candidate = probeEntry(client, variantKey, ALIAS_CONFIG_PATHS[variantKey].allowDirOnly);
        if ((DETECTION_REASON_RANK[candidate.reason] ?? 0) > (DETECTION_REASON_RANK[entry.reason] ?? 0)) {
          entry = candidate;
        }
      }
    } else {
      entry = probeEntry(client, client.id, canonicalAllowDirOnly);
      const allowFallbacks = !tokens || tokens.includes(client.id) || tokens.some((t) => Object.hasOwn(ALIAS_CONFIG_PATHS, t));
      if (allowFallbacks && entry.reason !== 'config_file') {
        for (const fallbackKey of fallbackAliases) {
          if (tokens && !tokens.includes(client.id) && !tokens.includes(fallbackKey)) {
            continue;
          }
          const candidate = probeEntry(client, fallbackKey, ALIAS_CONFIG_PATHS[fallbackKey].allowDirOnly);
          if ((DETECTION_REASON_RANK[candidate.reason] ?? 0) > (DETECTION_REASON_RANK[entry.reason] ?? 0)) {
            entry = candidate;
          }
          if (entry.reason === 'config_file') break;
        }
      }
    }

    if (includeMissing || entry.installed) {
      results.push(entry);
    }
  }
  return results;
}
