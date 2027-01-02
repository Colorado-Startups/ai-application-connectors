#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Verify npm pack allowlist, offline tarball install, all exported subpaths, and CLI bin execution.

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const NPM_CMD = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const EXPECTED_EXPORTS = [
  '.',
  './registry',
  './registry/ai-clients.json',
  './registry/oauth-providers.json',
  './schema/ai-clients.schema.json',
  './schema/oauth-providers.schema.json',
  './connect',
  './pack',
];
const FORBIDDEN_PATHS = new Set([
  'tsconfig.json',
  'package-lock.json',
  '.gitleaks.toml',
  '.nvmrc',
  'AGENTS.md',
  'CLAUDE.md',
]);

function isForbiddenPackedPath(filePath) {
  return (
    /^(test|tools|\.github)\//.test(filePath) ||
    /\.test\.(m?js|ts)$/.test(filePath) ||
    FORBIDDEN_PATHS.has(filePath) ||
    filePath.startsWith('.env')
  );
}

function main() {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  const exportKeys = Object.keys(pkg.exports ?? {}).sort();
  assert.deepEqual(
    exportKeys,
    [...EXPECTED_EXPORTS].sort(),
    `Unexpected package.json exports: ${exportKeys.join(', ')}`,
  );

  const tmpRoot = mkdtempSync(join(tmpdir(), 'aac-pack-check-'));
  const packDir = join(tmpRoot, 'pack');
  const consumerDir = join(tmpRoot, 'consumer');
  const fixtureDir = join(tmpRoot, 'cli-fixture');

  try {
    mkdirSync(packDir, { recursive: true });
    mkdirSync(consumerDir, { recursive: true });
    mkdirSync(fixtureDir, { recursive: true });

    const packJson = execFileSync(NPM_CMD, ['pack', '--json', '--pack-destination', packDir], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    const parsedPack = JSON.parse(packJson);
    const entries = Array.isArray(parsedPack)
      ? parsedPack
      : (parsedPack && typeof parsedPack === 'object' ? Object.values(parsedPack) : []);
    assert.equal(entries.length, 1, 'Expected single npm pack JSON entry');
    const [entry] = entries;
    assert.ok(
      entry && typeof entry.filename === 'string' && Array.isArray(entry.files),
      'Invalid npm pack JSON entry',
    );
    const tarballPath = join(packDir, entry.filename);
    assert.ok(existsSync(tarballPath), `Missing tarball: ${tarballPath}`);

    const expected = new Set(['package.json', ...pkg.files.map((f) => f.replace(/^\.\//, ''))]);
    const actual = new Set(entry.files.map((f) => f.path));

    const unexpected = [...actual].filter((p) => !expected.has(p)).sort();
    const missing = [...expected].filter((p) => !actual.has(p)).sort();
    assert.equal(unexpected.length, 0, `Unexpected files in tarball: ${unexpected.join(', ')}`);
    assert.equal(missing.length, 0, `Missing allowlisted files in tarball: ${missing.join(', ')}`);

    const forbidden = [...actual].filter(isForbiddenPackedPath).sort();
    assert.equal(forbidden.length, 0, `Forbidden files leaked into tarball: ${forbidden.join(', ')}`);

    writeFileSync(
      join(consumerDir, 'package.json'),
      `${JSON.stringify({ name: 'aac-pack-consumer', private: true, type: 'module' }, null, 2)}\n`,
      'utf8',
    );

    execFileSync(
      NPM_CMD,
      ['install', '--offline', '--no-audit', '--no-fund', '--ignore-scripts', tarballPath],
      { cwd: consumerDir, encoding: 'utf8' },
    );

    const verifyScript = `
import assert from 'node:assert/strict';
import {
  AI_CLIENTS,
  FEATURED_CLOSED_CLIENT_IDS,
  FEATURED_OPEN_CLIENT_IDS,
  OAUTH_PROVIDERS,
  resolveClientId,
  validateRegistry,
} from '@colorado-startups/ai-application-connectors';
import { getClient, getOAuthProvider, isBlockedPrcHost } from '@colorado-startups/ai-application-connectors/registry';
import clientsJson from '@colorado-startups/ai-application-connectors/registry/ai-clients.json' with { type: 'json' };
import oauthJson from '@colorado-startups/ai-application-connectors/registry/oauth-providers.json' with { type: 'json' };
import clientsSchema from '@colorado-startups/ai-application-connectors/schema/ai-clients.schema.json' with { type: 'json' };
import oauthSchema from '@colorado-startups/ai-application-connectors/schema/oauth-providers.schema.json' with { type: 'json' };
import {
  detectInstalledClients,
  parseConnectCli,
  removeClientConfig,
  resolveClientConfigPath,
  runConnectCli,
  writeClientConfig,
} from '@colorado-startups/ai-application-connectors/connect';
import { buildDirectoryPackage, buildServerJson, buildZip, parsePackCli, runPackCli } from '@colorado-startups/ai-application-connectors/pack';

assert.equal(AI_CLIENTS.length, 33);
assert.equal(FEATURED_OPEN_CLIENT_IDS.length, 7);
assert.equal(FEATURED_CLOSED_CLIENT_IDS.length, 7);
assert.equal(OAUTH_PROVIDERS.length, 15);
const summary = validateRegistry();
assert.equal(summary.count, 33);
assert.equal(summary.oauthProviderCount, 15);
assert.equal(summary.featuredOpenCount, 7);
assert.equal(summary.featuredClosedCount, 7);
assert.equal(resolveClientId('gemini'), 'gemini');
assert.equal(resolveClientId('windsurf'), 'antigravity');
assert.equal(resolveClientId('cursor'), 'grok');

assert.equal(getClient('hermes')?.id, 'hermes');
assert.equal(getOAuthProvider('apple')?.id, 'apple');
assert.equal(isBlockedPrcHost('deepseek.com'), true);

assert.equal(clientsJson.clients.length, 33);
assert.equal(oauthJson.providers.length, 15);
assert.equal(clientsSchema.$schema, 'https://json-schema.org/draft/2020-12/schema');
assert.equal(oauthSchema.$schema, 'https://json-schema.org/draft/2020-12/schema');

assert.equal(typeof writeClientConfig, 'function');
assert.equal(typeof removeClientConfig, 'function');
assert.equal(typeof resolveClientConfigPath, 'function');
assert.equal(typeof detectInstalledClients, 'function');
assert.equal(
  resolveClientConfigPath('claude', { platform: 'darwin', homeDir: '/Users/demo' }),
  '/Users/demo/Library/Application Support/Claude/claude_desktop_config.json',
);
assert.equal(resolveClientConfigPath('boodlebox', { platform: 'linux', homeDir: '/home/demo' }), null);
assert.equal(typeof parseConnectCli, 'function');
assert.equal(typeof runConnectCli, 'function');
const dryStdio = writeClientConfig({
  filePath: '/tmp/aac-pack-dry-run.json',
  clientId: 'claude',
  slug: 'smoke-app',
  name: 'Smoke App',
  transport: 'stdio',
  stdioPackage: '@example/smoke-app',
  dryRun: true,
});
assert.equal(dryStdio.transport, 'stdio');
assert.equal(dryStdio.backupPath, null);
assert.equal(JSON.parse(dryStdio.preview).mcpServers['smoke-app'].command, 'npx');

assert.equal(typeof buildZip, 'function');
assert.equal(typeof buildServerJson, 'function');
assert.equal(typeof buildDirectoryPackage, 'function');
assert.equal(typeof parsePackCli, 'function');
assert.equal(typeof runPackCli, 'function');
`;

    execFileSync(process.execPath, ['--input-type=module', '-e', verifyScript], {
      cwd: consumerDir,
      encoding: 'utf8',
    });

    const installedCli = join(
      consumerDir,
      'node_modules',
      ...pkg.name.split('/'),
      'pack',
      'cli.mjs',
    );
    const cliSource = readFileSync(installedCli, 'utf8');
    assert.ok(cliSource.startsWith('#!/usr/bin/env node\n'), 'Installed pack/cli.mjs missing shebang');

    const binPath = join(
      consumerDir,
      'node_modules',
      '.bin',
      process.platform === 'win32' ? 'ai-connectors-pack.cmd' : 'ai-connectors-pack',
    );
    assert.ok(existsSync(binPath), `Missing installed bin: ${binPath}`);

    const configPath = join(fixtureDir, 'config.json');
    const outDir = join(fixtureDir, 'out');
    writeFileSync(
      configPath,
      JSON.stringify({
        slug: 'smoke-app',
        name: 'io.github.example/smoke-app',
        title: 'Smoke App',
        description: 'Tarball smoke test app.',
        version: '1.0.0',
        websiteUrl: 'https://smoke.example.org',
        privacyPolicyUrl: 'https://smoke.example.org/privacy',
        termsOfServiceUrl: 'https://smoke.example.org/terms',
        repository: { url: 'https://github.com/example/smoke-app' },
        remotes: [{ url: 'https://smoke.example.org/mcp' }],
        mcpUrl: 'https://smoke.example.org/mcp',
        tools: [
          {
            name: 'smoke_tool',
            description: 'Smoke read-only tool.',
            inputSchema: { type: 'object' },
            annotations: { title: 'Smoke Tool', readOnlyHint: true },
          },
        ],
      }),
      'utf8',
    );

    const cliStdout = execFileSync(
      binPath,
      ['--config', configPath, '--out', outDir, '--server-json', '--directory-bundle'],
      { cwd: fixtureDir, encoding: 'utf8' },
    );
    const cliResult = JSON.parse(cliStdout);
    assert.equal(cliResult.written.length, 2);

    const serverJson = JSON.parse(readFileSync(join(outDir, 'server.json'), 'utf8'));
    assert.equal(serverJson.name, 'io.github.example/smoke-app');

    const bundleJson = JSON.parse(readFileSync(join(outDir, 'directories-bundle.json'), 'utf8'));
    assert.equal(Object.keys(bundleJson.clientConfigs).length, 33);

    const missingFlagRun = spawnSync(binPath, [], { cwd: fixtureDir, encoding: 'utf8' });
    assert.equal(missingFlagRun.status, 2);
    assert.match(missingFlagRun.stderr, /--config/);

    const installedConnectCli = join(
      consumerDir,
      'node_modules',
      ...pkg.name.split('/'),
      'connect',
      'cli.mjs',
    );
    const connectCliSource = readFileSync(installedConnectCli, 'utf8');
    assert.ok(connectCliSource.startsWith('#!/usr/bin/env node\n'), 'Installed connect/cli.mjs missing shebang');

    const connectBinPath = join(
      consumerDir,
      'node_modules',
      '.bin',
      process.platform === 'win32' ? 'ai-connectors-connect.cmd' : 'ai-connectors-connect',
    );
    assert.ok(existsSync(connectBinPath), `Missing installed bin: ${connectBinPath}`);

    const connectEnv = {
      PATH: process.env.PATH,
      HOME: join(fixtureDir, 'home'),
      USERPROFILE: join(fixtureDir, 'home'),
      XDG_CONFIG_HOME: join(fixtureDir, 'xdg-config'),
      XDG_DATA_HOME: join(fixtureDir, 'xdg-data'),
    };
    const listOut = JSON.parse(execFileSync(connectBinPath, ['list'], { cwd: fixtureDir, env: connectEnv, encoding: 'utf8' }));
    assert.equal(listOut.count, 33);

    const smokeTarget = join(fixtureDir, 'smoke-claude.json');
    const dryOut = JSON.parse(execFileSync(
      connectBinPath,
      ['connect', '--client', 'claude', '--slug', 'smoke-app', '--name', 'Smoke App', '--stdio', '@example/smoke-app', '--file', smokeTarget, '--dry-run'],
      { cwd: fixtureDir, env: connectEnv, encoding: 'utf8' },
    ));
    assert.equal(dryOut.changed, true);
    assert.equal(existsSync(smokeTarget), false);

    const connectOut = JSON.parse(execFileSync(
      connectBinPath,
      ['connect', '--client', 'claude', '--slug', 'smoke-app', '--name', 'Smoke App', '--stdio', '@example/smoke-app', '--file', smokeTarget],
      { cwd: fixtureDir, env: connectEnv, encoding: 'utf8' },
    ));
    assert.equal(connectOut.changed, true);
    assert.equal(existsSync(smokeTarget), true);

    const disconnectOut = JSON.parse(execFileSync(
      connectBinPath,
      ['disconnect', '--client', 'claude', '--slug', 'smoke-app', '--file', smokeTarget],
      { cwd: fixtureDir, env: connectEnv, encoding: 'utf8' },
    ));
    assert.equal(disconnectOut.changed, true);

    const connectMissingRun = spawnSync(connectBinPath, [], { cwd: fixtureDir, env: connectEnv, encoding: 'utf8' });
    assert.equal(connectMissingRun.status, 2);
    assert.match(connectMissingRun.stderr, /Missing command/);

    process.stdout.write(
      `check-pack: OK (${entry.filename}, ${actual.size} files, ${EXPECTED_EXPORTS.length} exports, bins ai-connectors-pack, ai-connectors-connect verified)\n`,
    );
  } finally {
    rmSync(tmpRoot, { recursive: true, force: true });
  }
}

main();
