#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Zero-dependency CLI entrypoint for listing, connecting, and disconnecting local MCP configs (AAC-10).
// Never spawns external commands or executes package managers; writes mode 0600 config files atomically.

import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { getClient } from '../registry/index.mjs';
import { detectInstalledClients, resolveClientConfigPath } from './paths.mjs';
import { removeClientConfig, writeClientConfig } from './writer.mjs';

const USAGE = [
  'Usage:',
  '  ai-connectors-connect list [--installed] [--quiet]',
  '  ai-connectors-connect connect --client <id> --slug <slug> --name <name> (--url <https-url> | --stdio <pkg>) [--file <path>] [--dry-run] [--no-backup] [--quiet]',
  '  ai-connectors-connect disconnect --client <id> --slug <slug> [--file <path>] [--dry-run] [--no-backup] [--quiet]',
  '  ai-connectors-connect --help',
  '',
].join('\n');

const CONNECT_VALUE_FLAGS = new Set(['--client', '--slug', '--name', '--url', '--stdio', '--file']);
const CONNECT_BOOL_FLAGS = new Set(['--dry-run', '--no-backup', '--quiet']);
const DISCONNECT_VALUE_FLAGS = new Set(['--client', '--slug', '--file']);
const DISCONNECT_BOOL_FLAGS = new Set(['--dry-run', '--no-backup', '--quiet']);
const LIST_BOOL_FLAGS = new Set(['--installed', '--quiet']);

function readFlagValue(argv, index, rawArg, valueFlags) {
  const eqIdx = rawArg.indexOf('=');
  if (eqIdx !== -1) {
    const flag = rawArg.slice(0, eqIdx);
    if (!valueFlags.has(flag)) return null;
    const value = rawArg.slice(eqIdx + 1);
    if (!value || !value.trim()) {
      throw new Error(`Missing value after ${flag}`);
    }
    return { flag, value, nextIndex: index };
  }
  if (!valueFlags.has(rawArg)) return null;
  const next = argv[index + 1];
  if (!next || !next.trim() || next.startsWith('-')) {
    throw new Error(`Missing value after ${rawArg}`);
  }
  return { flag: rawArg, value: next, nextIndex: index + 1 };
}

export function parseConnectCli(argv) {
  if (!Array.isArray(argv)) {
    throw new TypeError('argv must be an array');
  }
  if (argv.length === 0) {
    throw new Error(`Missing command. Expected one of: list, connect, disconnect.\n${USAGE}`);
  }
  const command = argv[0];
  if (command === '--help' || command === '-h') {
    return { command: 'help', quiet: argv.includes('--quiet') };
  }
  if (command !== 'list' && command !== 'connect' && command !== 'disconnect') {
    throw new Error(`Unknown command: ${command}. Expected one of: list, connect, disconnect.`);
  }

  const rest = argv.slice(1);
  if (rest.includes('--help') || rest.includes('-h')) {
    return { command: 'help', quiet: rest.includes('--quiet') };
  }

  if (command === 'list') {
    let installed = false;
    let quiet = false;
    for (const arg of rest) {
      if (!LIST_BOOL_FLAGS.has(arg)) {
        throw new Error(`Unknown flag for list: ${arg}`);
      }
      if (arg === '--installed') installed = true;
      else if (arg === '--quiet') quiet = true;
    }
    return { command: 'list', installed, quiet };
  }

  if (command === 'connect') {
    let clientId = '';
    let slug = '';
    let name = '';
    let mcpUrl = null;
    let stdioPackage = null;
    let filePath = null;
    let dryRun = false;
    let backup = true;
    let quiet = false;

    for (let i = 0; i < rest.length; i += 1) {
      const arg = rest[i];
      if (CONNECT_BOOL_FLAGS.has(arg)) {
        if (arg === '--dry-run') dryRun = true;
        else if (arg === '--no-backup') backup = false;
        else if (arg === '--quiet') quiet = true;
        continue;
      }
      const kv = readFlagValue(rest, i, arg, CONNECT_VALUE_FLAGS);
      if (!kv) {
        throw new Error(`Unknown flag for connect: ${arg}`);
      }
      i = kv.nextIndex;
      if (kv.flag === '--client') {
        if (clientId) throw new Error('Duplicate --client flag');
        clientId = kv.value;
      } else if (kv.flag === '--slug') {
        if (slug) throw new Error('Duplicate --slug flag');
        slug = kv.value;
      } else if (kv.flag === '--name') {
        if (name) throw new Error('Duplicate --name flag');
        name = kv.value;
      } else if (kv.flag === '--url') {
        if (mcpUrl !== null) throw new Error('Duplicate --url flag');
        mcpUrl = kv.value;
      } else if (kv.flag === '--stdio') {
        if (stdioPackage !== null) throw new Error('Duplicate --stdio flag');
        stdioPackage = kv.value;
      } else if (kv.flag === '--file') {
        if (filePath !== null) throw new Error('Duplicate --file flag');
        filePath = kv.value;
      }
    }

    if (!clientId) throw new Error('Missing required --client <id> flag');
    if (!slug) throw new Error('Missing required --slug <slug> flag');
    if (!name) throw new Error('Missing required --name <name> flag');
    if (mcpUrl !== null && stdioPackage !== null) {
      throw new Error('Specify exactly one of --url <https-url> or --stdio <pkg>, not both');
    }
    if (mcpUrl === null && stdioPackage === null) {
      throw new Error('Missing required transport flag: specify either --url <https-url> or --stdio <pkg>');
    }

    const transport = stdioPackage !== null ? 'stdio' : 'streamable-http';
    return {
      command: 'connect',
      clientId,
      slug,
      name,
      transport,
      mcpUrl,
      stdioPackage,
      filePath,
      dryRun,
      backup,
      quiet,
    };
  }

  let clientId = '';
  let slug = '';
  let filePath = null;
  let dryRun = false;
  let backup = true;
  let quiet = false;

  for (let i = 0; i < rest.length; i += 1) {
    const arg = rest[i];
    if (DISCONNECT_BOOL_FLAGS.has(arg)) {
      if (arg === '--dry-run') dryRun = true;
      else if (arg === '--no-backup') backup = false;
      else if (arg === '--quiet') quiet = true;
      continue;
    }
    const kv = readFlagValue(rest, i, arg, DISCONNECT_VALUE_FLAGS);
    if (!kv) {
      throw new Error(`Unknown flag for disconnect: ${arg}`);
    }
    i = kv.nextIndex;
    if (kv.flag === '--client') {
      if (clientId) throw new Error('Duplicate --client flag');
      clientId = kv.value;
    } else if (kv.flag === '--slug') {
      if (slug) throw new Error('Duplicate --slug flag');
      slug = kv.value;
    } else if (kv.flag === '--file') {
      if (filePath !== null) throw new Error('Duplicate --file flag');
      filePath = kv.value;
    }
  }

  if (!clientId) throw new Error('Missing required --client <id> flag');
  if (!slug) throw new Error('Missing required --slug <slug> flag');

  return {
    command: 'disconnect',
    clientId,
    slug,
    filePath,
    dryRun,
    backup,
    quiet,
  };
}

function buildPathOpts(runtimeOpts) {
  const pathOpts = {};
  if (runtimeOpts.platform !== undefined) pathOpts.platform = runtimeOpts.platform;
  if (runtimeOpts.homeDir !== undefined) pathOpts.homeDir = runtimeOpts.homeDir;
  if (runtimeOpts.env !== undefined) pathOpts.env = runtimeOpts.env;
  if (runtimeOpts.cwd !== undefined) pathOpts.cwd = runtimeOpts.cwd;
  return pathOpts;
}

function resolveTargetFile(clientId, explicitFile, runtimeOpts, pathOpts) {
  const client = getClient(clientId);
  if (!client) {
    throw new TypeError(`Unknown AI client: ${clientId}`);
  }
  if (client.configFormat === 'portal') {
    throw new TypeError(`Client ${client.id} uses portal UI and has no local config file`);
  }
  const normalizedToken = clientId.trim().toLowerCase();
  const explicitVariantWriterId = normalizedToken === 'claude-code' ? 'claude-code' : client.id;
  if (explicitFile !== null) {
    return {
      client,
      filePath: resolve(runtimeOpts.cwd ?? process.cwd(), explicitFile),
      writerClientId: explicitVariantWriterId,
    };
  }
  const targetPlatform = pathOpts.platform ?? process.platform;
  if (normalizedToken === client.id && (process.platform === 'win32') === (targetPlatform === 'win32')) {
    const [detected] = detectInstalledClients({
      ...pathOpts,
      clientIds: [client.id],
      includeMissing: true,
    });
    if (detected?.configPath && (detected.installed || detected.symlinkRefused)) {
      let writerClientId = client.id;
      if (client.id === 'claude' && detected.configPath === resolveClientConfigPath('claude-code', pathOpts)) {
        writerClientId = 'claude-code';
      }
      return { client, filePath: detected.configPath, writerClientId };
    }
  }
  const resolved = resolveClientConfigPath(clientId, pathOpts);
  if (!resolved) {
    throw new TypeError(`Client ${client.id} has no local config file path on this platform`);
  }
  return { client, filePath: resolved, writerClientId: explicitVariantWriterId };
}

export function runConnectCli(argv, runtimeOpts = {}) {
  const opts = parseConnectCli(argv);
  if (opts.command === 'help') {
    return { command: 'help', usage: USAGE };
  }

  const pathOpts = buildPathOpts(runtimeOpts);

  if (opts.command === 'list') {
    const detected = detectInstalledClients({
      ...pathOpts,
      includeMissing: !opts.installed,
    });
    const clients = detected.map((entry) => {
      const meta = getClient(entry.id);
      return {
        ...entry,
        tier: meta?.tier ?? 'everyday',
        oss: Boolean(meta?.oss),
        transports: meta ? [...meta.transports] : [],
        writable: entry.configFormat !== 'portal',
      };
    });
    return {
      command: 'list',
      installedOnly: opts.installed,
      count: clients.length,
      clients,
    };
  }

  const { client, filePath, writerClientId } = resolveTargetFile(opts.clientId, opts.filePath, runtimeOpts, pathOpts);

  if (opts.command === 'connect') {
    const writeOpts = opts.transport === 'stdio'
      ? {
        filePath,
        clientId: writerClientId,
        slug: opts.slug,
        name: opts.name,
        transport: 'stdio',
        stdioPackage: opts.stdioPackage,
        dryRun: opts.dryRun,
        backup: opts.backup,
      }
      : {
        filePath,
        clientId: writerClientId,
        slug: opts.slug,
        name: opts.name,
        transport: 'streamable-http',
        mcpUrl: opts.mcpUrl,
        dryRun: opts.dryRun,
        backup: opts.backup,
      };
    const result = writeClientConfig(writeOpts);
    return {
      command: 'connect',
      clientId: client.id,
      ...result,
    };
  }

  const result = removeClientConfig({
    filePath,
    clientId: writerClientId,
    slug: opts.slug,
    dryRun: opts.dryRun,
    backup: opts.backup,
  });
  return {
    command: 'disconnect',
    clientId: client.id,
    ...result,
  };
}

function isDirectCliInvocation() {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return import.meta.url === pathToFileURL(process.argv[1]).href;
  }
}

if (isDirectCliInvocation()) {
  try {
    const args = process.argv.slice(2);
    const result = runConnectCli(args);
    if (!args.includes('--quiet')) {
      if (result.command === 'help') {
        process.stdout.write(result.usage);
      } else {
        process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
      }
    }
  } catch (err) {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    process.exitCode = 2;
  }
}
