// SPDX-License-Identifier: Apache-2.0

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { inflateRawSync } from 'node:zlib';
import {
  assertSafePublicUrl,
  buildClaudeDirectorySubmission,
  buildDirectoryPackage,
  buildM365Bundle,
  buildMcpbBundle,
  buildOpenAiAppsManifest,
  buildOpenAiPluginBundle,
  buildServerJson,
  buildZip,
  crc32,
  isBlockedPrcHost,
  normalizeZipPath,
  parsePackCli,
  PRC_BLOCKED_DOMAINS,
  runPackCli,
  SERVER_SCHEMA_URL,
  validateToolAnnotations,
} from './index.mjs';

function sampleTools(readOnly = true) {
  return [
    {
      name: 'list_items',
      description: 'List public items.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations: {
        title: 'List Public Items',
        readOnlyHint: readOnly,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
  ];
}

function readZipEntries(zip) {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const decoder = new TextDecoder();
  const entries = new Map();
  let offset = 0;
  while (offset + 4 <= zip.length && view.getUint32(offset, true) === 0x04034b50) {
    const method = view.getUint16(offset + 8, true);
    const expectedCrc = view.getUint32(offset + 14, true);
    const compSize = view.getUint32(offset + 18, true);
    const rawSize = view.getUint32(offset + 22, true);
    const nameLen = view.getUint16(offset + 26, true);
    const extraLen = view.getUint16(offset + 28, true);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLen + extraLen;
    const name = decoder.decode(zip.subarray(nameStart, nameStart + nameLen));
    const payload = zip.subarray(dataStart, dataStart + compSize);
    const raw = method === 8 ? inflateRawSync(payload) : payload;
    assert.equal(raw.length, rawSize, `size mismatch for ${name}`);
    assert.equal(crc32(raw), expectedCrc, `crc32 mismatch for ${name}`);
    entries.set(name, new Uint8Array(raw));
    offset = dataStart + compSize;
  }
  return entries;
}

test('crc32 matches standard vector and buildZip produces deterministic valid archives', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);

  const entries = [
    { path: 'z/second.txt', content: 'beta'.repeat(64) },
    { path: 'a/first.json', content: JSON.stringify({ hello: 'world' }) },
    { path: 'empty.txt', content: '' },
  ];
  const zip1 = buildZip(entries);
  const zip2 = buildZip([...entries].reverse());
  assert.equal(Buffer.compare(zip1, zip2), 0);

  const unpacked = readZipEntries(zip1);
  assert.deepEqual([...unpacked.keys()], ['a/first.json', 'empty.txt', 'z/second.txt']);
  assert.equal(new TextDecoder().decode(unpacked.get('a/first.json')), JSON.stringify({ hello: 'world' }));
  assert.equal(new TextDecoder().decode(unpacked.get('empty.txt')), '');
  assert.equal(new TextDecoder().decode(unpacked.get('z/second.txt')), 'beta'.repeat(64));

  assert.throws(() => normalizeZipPath('../evil.txt'), TypeError);
  assert.throws(() => normalizeZipPath('/etc/passwd'), TypeError);
  assert.throws(() => normalizeZipPath('dir\\file.txt'), TypeError);
  assert.throws(() => normalizeZipPath('bad\0path'), TypeError);
  assert.throws(() => normalizeZipPath('a'.repeat(65536)), RangeError);
  assert.throws(() => buildZip([]), TypeError);
  assert.throws(() => buildZip([{ path: 'dup.txt', content: '1' }, { path: 'dup.txt', content: '2' }]), TypeError);
});

test('URL and PRC host validation reject insecure schemes, credentials, and blocked domains', () => {
  assert.equal(Object.isFrozen(PRC_BLOCKED_DOMAINS), true);
  assert.equal(PRC_BLOCKED_DOMAINS.length, 23);
  assert.equal(isBlockedPrcHost('api.deepseek.com'), true);
  assert.equal(isBlockedPrcHost('SUB.EXAMPLE.CN.'), true);
  assert.equal(isBlockedPrcHost('mcp.qwen-proxy.example.com'), true);
  assert.equal(isBlockedPrcHost('example.org'), false);

  assert.throws(() => assertSafePublicUrl('http://example.com', 'website'), /https:\/\//);
  assert.throws(() => assertSafePublicUrl('https://user:pass@example.com', 'website'), /credentials/);
  assert.throws(() => assertSafePublicUrl('https://chat.deepseek.com/mcp', 'mcp'), /PRC-hosted/);
  assert.equal(assertSafePublicUrl('https://mcp.example.org/mcp', 'mcp').hostname, 'mcp.example.org');
});

test('buildServerJson, buildMcpbBundle, buildOpenAiPluginBundle, and buildM365Bundle work with zero org branding', () => {
  const server = buildServerJson({
    name: 'io.github.example/demo',
    title: 'Demo App',
    description: 'Fictional demo MCP server.',
    version: '1.0.0',
    websiteUrl: 'https://demo.example.org/',
    repository: { url: 'https://github.com/example/demo' },
    remotes: [{ url: 'https://{mcp_host}/mcp', variables: { mcp_host: { isRequired: true } } }],
    tools: sampleTools(),
  });
  assert.equal(server.$schema, SERVER_SCHEMA_URL);
  assert.equal(server.websiteUrl, 'https://demo.example.org');

  const mcpb = buildMcpbBundle({
    id: 'demo-app',
    displayName: 'Demo App',
    version: '1.0.0',
    description: 'Fictional MCPB bundle.',
    server: {
      type: 'node',
      entry_point: 'dist/index.js',
      mcp_config: {
        command: 'node',
        args: ['dist/index.js'],
        platform_overrides: {
          win32: { args: ['dist/index-win.js'], env: { MODE: 'win' } },
        },
      },
    },
    tools: sampleTools(),
  });
  assert.equal(mcpb.manifest.manifest_version, '0.3');
  assert.equal(mcpb.manifest.author.name, 'Demo App');

  const openai = buildOpenAiPluginBundle({
    id: 'demo-app',
    displayName: 'Demo App',
    shortDescription: 'Fictional OpenAI plugin',
    version: '1.0.0',
    author: { name: 'Demo Org', url: 'https://demo.example.org' },
    homepage: 'https://demo.example.org',
    repository: 'https://github.com/example/demo',
    keywords: ['demo', 'mcp'],
    onboardingSkill: './skills/demo-app/SKILL.md',
    review: { commerce: false },
    publication: { release_notes: 'Initial release.' },
    websiteURL: 'https://demo.example.org',
    supportURL: 'https://demo.example.org/support',
    privacyPolicyURL: 'https://demo.example.org/privacy',
    termsOfServiceURL: 'https://demo.example.org/terms',
    mcpUrl: 'https://demo.example.org/mcp',
    skillMarkdown: '# Demo Skill\n',
    tools: sampleTools(),
  });
  assert.equal(openai.pluginJson.author.name, 'Demo Org');
  assert.equal(openai.pluginJson.extensions['com.openai'].interface.developerName, 'Demo App');
  assert.equal(openai.pluginJson.extensions['com.openai'].onboardingSkill, './skills/demo-app/SKILL.md');
  assert.deepEqual(openai.pluginJson.extensions['com.openai'].review, { commerce: false });

  assert.throws(
    () => buildOpenAiPluginBundle({
      id: 'bad-secret',
      displayName: 'Bad Secret',
      shortDescription: 'Secret check',
      version: '1.0.0',
      websiteURL: 'https://demo.example.org',
      supportURL: 'https://demo.example.org/support',
      privacyPolicyURL: 'https://demo.example.org/privacy',
      termsOfServiceURL: 'https://demo.example.org/terms',
      mcpUrl: 'https://demo.example.org/mcp',
      authType: 'oauth',
      oauth: {
        client: { mode: 'provided', clientId: 'abc' },
        clientSecret: 'never-allowed',
        authorizationUrl: 'https://demo.example.org/authorize',
        tokenUrl: 'https://demo.example.org/token',
      },
    }),
    /client secrets/,
  );

  const m365Default = buildM365Bundle({
    id: 'demo-app',
    appId: '11111111-2222-4333-8444-555555555555',
    name: 'Demo App',
    shortDescription: 'Fictional M365 agent',
    version: '1.0.0',
    websiteUrl: 'https://demo.example.org',
    privacyUrl: 'https://demo.example.org/privacy',
    termsOfUseUrl: 'https://demo.example.org/terms',
    mcpUrl: 'https://demo.example.org/mcp',
    auth: { type: 'oauth', referenceId: 'vault-ref-1' },
    tools: sampleTools(),
  });
  assert.equal(m365Default.manifestJson.manifestVersion, '1.24');
  assert.equal(m365Default.declarativeAgentJson.version, 'v1.4');
  assert.equal(m365Default.aiPluginJson.schema_version, 'v2.4');
  assert.equal(m365Default.manifestJson.developer.name, 'Demo App');
  assert.equal(m365Default.aiPluginJson.runtimes[0].auth.type, 'OAuthPluginVault');

  const m365Legacy = buildM365Bundle({
    id: 'demo-app',
    appId: '11111111-2222-4333-8444-555555555555',
    name: 'Demo App',
    shortDescription: 'Legacy M365 agent',
    version: '1.0.0',
    manifestVersion: '1.19',
    declarativeAgentVersion: 'v1.3',
    websiteUrl: 'https://demo.example.org',
    privacyUrl: 'https://demo.example.org/privacy',
    termsOfUseUrl: 'https://demo.example.org/terms',
    mcpUrl: 'https://demo.example.org/mcp',
    tools: sampleTools(),
  });
  assert.equal(m365Legacy.manifestJson.manifestVersion, '1.19');
  assert.equal(m365Legacy.declarativeAgentJson.version, 'v1.3');

  // Teams v1.19 and v1.24 cap developer.name at 32 code points without splitting surrogate pairs.
  for (const manifestVersion of ['1.24', '1.19']) {
    const fallbackCap = buildM365Bundle({
      id: 'long-name-fallback',
      appId: '11111111-2222-4333-8444-555555555555',
      name: `${'a'.repeat(31)}🚀extra`,
      shortDescription: 'Fallback developer.name cap check',
      version: '1.0.0',
      manifestVersion,
      declarativeAgentVersion: manifestVersion === '1.19' ? 'v1.3' : 'v1.4',
      websiteUrl: 'https://demo.example.org',
      privacyUrl: 'https://demo.example.org/privacy',
      termsOfUseUrl: 'https://demo.example.org/terms',
      mcpUrl: 'https://demo.example.org/mcp',
      tools: sampleTools(),
    });
    assert.equal(fallbackCap.manifestJson.developer.name, `${'a'.repeat(31)}🚀`);
    assert.equal(Array.from(fallbackCap.manifestJson.developer.name).length, 32);

    const explicitCap = buildM365Bundle({
      id: 'long-dev-explicit',
      appId: '11111111-2222-4333-8444-555555555555',
      name: 'Short App',
      developerName: `${'d'.repeat(31)}✨overflow`,
      shortDescription: 'Explicit developer.name cap check',
      version: '1.0.0',
      manifestVersion,
      declarativeAgentVersion: manifestVersion === '1.19' ? 'v1.3' : 'v1.4',
      websiteUrl: 'https://demo.example.org',
      privacyUrl: 'https://demo.example.org/privacy',
      termsOfUseUrl: 'https://demo.example.org/terms',
      mcpUrl: 'https://demo.example.org/mcp',
      tools: sampleTools(),
    });
    assert.equal(explicitCap.manifestJson.developer.name, `${'d'.repeat(31)}✨`);
    assert.equal(Array.from(explicitCap.manifestJson.developer.name).length, 32);
  }
});

test('multi-directory packagers build Claude, OpenAI Apps, and unified client bundles', () => {
  const claude = buildClaudeDirectorySubmission({
    serverName: 'Demo App',
    remoteMcpUrl: 'https://demo.example.org/mcp',
    privacyPolicyUrl: 'https://demo.example.org/privacy',
    directoryUrl: 'https://claude.ai/directory/manage/demo',
    tools: sampleTools(true),
  });
  assert.equal(claude.toolTitlesVerified, true);
  assert.equal(claude.toolHintsVerified, true);

  const claudeMutating = buildClaudeDirectorySubmission({
    serverName: 'Demo App',
    remoteMcpUrl: 'https://demo.example.org/mcp',
    privacyPolicyUrl: 'https://demo.example.org/privacy',
    tools: sampleTools(false),
  });
  assert.equal(claudeMutating.toolHintsVerified, false);

  const apps = buildOpenAiAppsManifest({
    name: 'Demo App',
    registryId: 'io.github.example/demo',
    mcpEndpoint: 'https://demo.example.org/mcp',
    privacyPolicyUrl: 'https://demo.example.org/privacy',
    termsOfServiceUrl: 'https://demo.example.org/terms',
    tools: sampleTools(),
  });
  assert.equal(apps.transport, 'streamable-http');
  assert.equal(apps.toolAnnotations[0].title, 'List Public Items');

  const pkg = buildDirectoryPackage({
    slug: 'demo-app',
    name: 'io.github.example/demo',
    title: 'Demo App',
    description: 'Unified directory bundle.',
    version: '1.0.0',
    websiteUrl: 'https://demo.example.org',
    privacyPolicyUrl: 'https://demo.example.org/privacy',
    termsOfServiceUrl: 'https://demo.example.org/terms',
    repository: { url: 'https://github.com/example/demo' },
    remotes: [{ url: 'https://demo.example.org/mcp' }],
    mcpUrl: 'https://demo.example.org/mcp',
    tools: sampleTools(),
    m365: {
      id: 'demo-app',
      appId: '11111111-2222-4333-8444-555555555555',
      name: 'Demo App',
      shortDescription: 'Demo M365',
      version: '1.0.0',
      websiteUrl: 'https://demo.example.org',
      privacyUrl: 'https://demo.example.org/privacy',
      termsOfUseUrl: 'https://demo.example.org/terms',
      mcpUrl: 'https://demo.example.org/mcp',
    },
  });
  assert.equal(Object.keys(pkg.clientConfigs).length, 33);
  assert.ok(pkg.clientConfigs.hermes);
  assert.ok(pkg.clientConfigs['mistral-vibe']);
  assert.ok(pkg.clientConfigs.kilo);
  assert.ok(pkg.clientConfigs.cline);
  assert.ok(pkg.clientConfigs.gemini);
  assert.ok(pkg.clientConfigs.kiro);
  assert.ok(pkg.clientConfigs.boodlebox);
  assert.equal(pkg.openaiAppsManifest.name, 'Demo App');
  assert.equal(pkg.claudeDirectorySubmission.serverName, 'Demo App');
  assert.ok(pkg.m365);
  assert.equal(pkg.m365.manifestJson.manifestVersion, '1.24');
  assert.equal(pkg.m365.manifestJson.accentColor, '#1f2937');
  assert.equal(pkg.m365.manifestJson.developer.termsOfUseUrl, 'https://demo.example.org/terms');

  assert.throws(
    () => buildOpenAiPluginBundle({
      id: 'bad-oauth-client',
      displayName: 'Bad OAuth Client',
      shortDescription: 'Primitive client check',
      version: '1.0.0',
      websiteURL: 'https://demo.example.org',
      supportURL: 'https://demo.example.org/support',
      privacyPolicyURL: 'https://demo.example.org/privacy',
      termsOfServiceURL: 'https://demo.example.org/terms',
      mcpUrl: 'https://demo.example.org/mcp',
      authType: 'oauth',
      oauth: {
        client: 'not-an-object',
        authorizationUrl: 'https://demo.example.org/authorize',
        tokenUrl: 'https://demo.example.org/token',
      },
    }),
    /oauth\.client object is required/,
  );

  assert.throws(
    () => validateToolAnnotations([{ name: 'bad', description: 'missing title', inputSchema: { type: 'object' }, annotations: {} }]),
    /annotations\.title/,
  );
});

test('runPackCli writes all targets including --directory-bundle and blocks symlink escapes', () => {
  const outer = mkdtempSync(join(tmpdir(), 'aac-pack-outer-'));
  const dir = join(outer, 'work');
  try {
    mkdirSync(join(dir, 'assets'), { recursive: true });
    writeFileSync(join(outer, 'secret.txt'), 'TOP-SECRET-OUTSIDE');
    writeFileSync(join(dir, 'assets', 'icon-48.png'), 'png48');
    const cfg = {
      slug: 'demo',
      id: 'demo',
      appId: '11111111-2222-4333-8444-555555555555',
      name: 'io.github.example/demo',
      title: 'Demo App',
      shortDescription: 'Demo app short summary',
      description: 'Demo app long summary.',
      version: '1.0.0',
      websiteUrl: 'https://demo.example.org',
      supportURL: 'https://demo.example.org/contact',
      privacyPolicyURL: 'https://demo.example.org/privacy',
      privacyUrl: 'https://demo.example.org/privacy',
      termsUrl: 'https://demo.example.org/terms',
      repository: { url: 'https://github.com/example/demo' },
      remotes: [{ url: 'https://demo.example.org/mcp' }],
      mcpUrl: 'https://demo.example.org/mcp',
      server: { type: 'node', entry_point: 'dist/index.js', mcp_config: { command: 'node', args: ['dist/index.js'] } },
      tools: sampleTools(),
      openai: {
        id: 'demo',
        title: 'Demo App',
        shortDescription: 'Demo app short summary',
        version: '1.0.0',
        websiteUrl: 'https://demo.example.org',
        supportURL: 'https://demo.example.org/contact',
        privacyPolicyURL: 'https://demo.example.org/privacy',
        mcpUrl: 'https://demo.example.org/mcp',
        assets: [{ path: 'assets/icon-48.png', source: 'assets/icon-48.png' }],
      },
    };
    const cfgPath = join(dir, 'pack.json');
    const outDir = join(dir, 'dist');
    writeFileSync(cfgPath, JSON.stringify(cfg));

    const res = runPackCli([
      '--config', cfgPath,
      '--out', outDir,
      '--server-json',
      '--mcpb',
      '--openai-zip',
      '--m365',
      '--directory-bundle',
      '--terms-url', 'https://demo.example.org/terms-override',
      '--quiet',
    ], dir);
    assert.equal(res.written.length, 5);
    for (const file of res.written) {
      assert.ok(existsSync(file), `missing ${file}`);
    }
    const bundle = JSON.parse(readFileSync(join(outDir, 'directories-bundle.json'), 'utf8'));
    assert.equal(bundle.openaiAppsManifest.termsOfServiceUrl, 'https://demo.example.org/terms-override');

    try {
      const listOut = execFileSync('unzip', ['-l', join(outDir, 'demo-openai-plugin.zip')], { encoding: 'utf8' });
      assert.ok(listOut.includes('plugin.json'));
      assert.ok(listOut.includes('assets/icon-48.png'));
    } catch (err) {
      if (err?.code !== 'ENOENT') throw err;
    }

    assert.throws(() => parsePackCli(['--unknown']), /Unknown flag/);
    assert.throws(() => parsePackCli(['--config', cfgPath, '--openai-zip', '--terms-url', 'http://bad.example']), /https:\/\//);

    writeFileSync(cfgPath, JSON.stringify({ ...cfg, openai: { ...cfg.openai, assets: [{ path: 'assets/evil.png', source: '../secret.txt' }] } }));
    assert.throws(() => runPackCli(['--config', cfgPath, '--openai-zip', '--terms-url', 'https://example.org/t'], dir), /escapes config directory/);

    symlinkSync(join(outer, 'secret.txt'), join(dir, 'assets', 'leak.txt'));
    writeFileSync(cfgPath, JSON.stringify({ ...cfg, openai: { ...cfg.openai, assets: [{ path: 'assets/leak.txt', source: 'assets/leak.txt' }] } }));
    assert.throws(() => runPackCli(['--config', cfgPath, '--openai-zip', '--terms-url', 'https://example.org/t'], dir), /escapes config directory/);
  } finally {
    rmSync(outer, { recursive: true, force: true });
  }
});

test('pack builders reject unsafe manifest ids and traversal paths', () => {
  const baseOpenAi = {
    id: 'demo-app',
    displayName: 'Demo App',
    shortDescription: 'Fictional OpenAI plugin',
    version: '1.0.0',
    websiteURL: 'https://demo.example.org',
    supportURL: 'https://demo.example.org/support',
    privacyPolicyURL: 'https://demo.example.org/privacy',
    termsOfServiceURL: 'https://demo.example.org/terms',
    mcpUrl: 'https://demo.example.org/mcp',
    tools: sampleTools(),
  };
  const baseMcpb = {
    id: 'demo-app',
    displayName: 'Demo App',
    version: '1.0.0',
    description: 'Fictional MCPB bundle.',
    server: {
      type: 'node',
      entry_point: 'dist/index.js',
      mcp_config: { command: 'node', args: ['dist/index.js'] },
    },
    tools: sampleTools(),
  };
  const baseM365 = {
    id: 'demo-app',
    appId: '11111111-2222-4333-8444-555555555555',
    name: 'Demo App',
    shortDescription: 'Fictional M365 agent',
    version: '1.0.0',
    websiteUrl: 'https://demo.example.org',
    privacyUrl: 'https://demo.example.org/privacy',
    termsOfUseUrl: 'https://demo.example.org/terms',
    mcpUrl: 'https://demo.example.org/mcp',
    tools: sampleTools(),
  };

  const badIds = [
    '../evil/path',
    'nested/dir',
    'nested\\dir',
    'a..b',
    'has space',
    '__proto__',
    'constructor',
    'prototype',
    '.hidden',
    'trailing.',
  ];
  for (const id of badIds) {
    assert.throws(() => buildOpenAiPluginBundle({ ...baseOpenAi, id }), TypeError, `openai id: ${id}`);
    assert.throws(() => buildMcpbBundle({ ...baseMcpb, id }), TypeError, `mcpb id: ${id}`);
    assert.throws(() => buildM365Bundle({ ...baseM365, id }), TypeError, `m365 id: ${id}`);
  }

  for (const id of ['demo-app', 'demo_app', 'com.example.demo']) {
    assert.equal(buildOpenAiPluginBundle({ ...baseOpenAi, id }).pluginJson.name, id);
    assert.equal(buildMcpbBundle({ ...baseMcpb, id }).manifest.name, id);
    assert.equal(buildM365Bundle({ ...baseM365, id }).declarativeAgentJson.id, id);
  }

  const badEntryPoints = ['../../escape.js', '/abs/index.js', 'dist\\index.js', 'dist/index.js\0', './../escape.js', 'dist//index.js'];
  for (const entryPoint of badEntryPoints) {
    assert.throws(
      () => buildMcpbBundle({ ...baseMcpb, server: { ...baseMcpb.server, entry_point: entryPoint } }),
      TypeError,
      `entry_point: ${entryPoint}`,
    );
  }

  const badOpenAiPaths = ['../evil.png', '/etc/passwd', 'assets\\logo.png', 'skills/a\0b.md', './../escape.md', '././skills/SKILL.md'];
  for (const p of badOpenAiPaths) {
    assert.throws(() => buildOpenAiPluginBundle({ ...baseOpenAi, composerIconPath: p }), TypeError, `composerIconPath: ${p}`);
    assert.throws(() => buildOpenAiPluginBundle({ ...baseOpenAi, logoPath: p }), TypeError, `logoPath: ${p}`);
    assert.throws(() => buildOpenAiPluginBundle({ ...baseOpenAi, onboardingSkill: p }), TypeError, `onboardingSkill: ${p}`);
  }
  const okOpenAi = buildOpenAiPluginBundle({
    ...baseOpenAi,
    composerIconPath: 'assets/icon.png',
    logoPath: './assets/logo.png',
    onboardingSkill: './skills/demo-app/SKILL.md',
  });
  assert.equal(okOpenAi.pluginJson.extensions['com.openai'].interface.composerIcon, 'assets/icon.png');
  assert.equal(okOpenAi.pluginJson.extensions['com.openai'].interface.logo, './assets/logo.png');
  assert.equal(okOpenAi.pluginJson.extensions['com.openai'].onboardingSkill, './skills/demo-app/SKILL.md');

  const badM365Icons = ['../color.png', '/color.png', 'icons\\outline.png', 'color.png\0'];
  for (const icon of badM365Icons) {
    assert.throws(() => buildM365Bundle({ ...baseM365, colorIcon: icon }), TypeError, `colorIcon: ${icon}`);
    assert.throws(() => buildM365Bundle({ ...baseM365, outlineIcon: icon }), TypeError, `outlineIcon: ${icon}`);
  }
  const okM365 = buildM365Bundle({ ...baseM365, colorIcon: 'icons/color.png', outlineIcon: 'outline.png' });
  assert.equal(okM365.manifestJson.icons.color, 'icons/color.png');
  assert.equal(okM365.manifestJson.icons.outline, 'outline.png');
});

test('buildDirectoryPackage resolves clientIds aliases, deduplicates, and rejects PRC/unknown IDs', () => {
  const base = {
    slug: 'demo-app',
    name: 'io.github.example/demo',
    title: 'Demo App',
    description: 'Unified directory bundle.',
    version: '1.0.0',
    websiteUrl: 'https://demo.example.org',
    privacyPolicyUrl: 'https://demo.example.org/privacy',
    termsOfServiceUrl: 'https://demo.example.org/terms',
    repository: { url: 'https://github.com/example/demo' },
    remotes: [{ url: 'https://demo.example.org/mcp' }],
    mcpUrl: 'https://demo.example.org/mcp',
    tools: sampleTools(),
  };

  const aliased = buildDirectoryPackage({ ...base, clientIds: ['gemini', 'codex', 'chatgpt'] });
  assert.deepEqual(Object.keys(aliased.clientConfigs), ['gemini', 'codex', 'openai']);

  const deduped = buildDirectoryPackage({
    ...base,
    clientIds: ['windsurf', 'antigravity', 'agy', 'cursor', 'grok', 'vibe', 'mistral-vibe'],
  });
  assert.deepEqual(Object.keys(deduped.clientConfigs), ['antigravity', 'grok', 'mistral-vibe']);

  const empty = buildDirectoryPackage({ ...base, clientIds: [] });
  assert.equal(Object.keys(empty.clientConfigs).length, 33);

  assert.throws(() => buildDirectoryPackage({ ...base, clientIds: ['deepseek'] }), (err) => (
    err instanceof TypeError && /China-hosted/.test(err.message)
  ));
  assert.throws(() => buildDirectoryPackage({ ...base, clientIds: ['nonexistent'] }), (err) => (
    err instanceof TypeError && /Unknown AI client ID/.test(err.message)
  ));
  assert.throws(() => buildDirectoryPackage({ ...base, clientIds: 'gemini' }), TypeError);
});

test('pack/cli.mjs executes directly through a symlink like npm .bin', () => {
  const dir = mkdtempSync(join(tmpdir(), 'aac-cli-symlink-'));
  try {
    const cliTarget = fileURLToPath(new URL('./cli.mjs', import.meta.url));
    const symlinkPath = join(dir, 'ai-connectors-pack');
    symlinkSync(cliTarget, symlinkPath);

    const cfgPath = join(dir, 'pack.json');
    const outDir = join(dir, 'out');
    writeFileSync(cfgPath, JSON.stringify({
      slug: 'symlink-demo',
      name: 'io.github.example/symlink-demo',
      title: 'Symlink Demo',
      description: 'Tests symlinked bin execution.',
      version: '1.0.0',
      websiteUrl: 'https://demo.example.org',
      repository: { url: 'https://github.com/example/symlink-demo' },
      remotes: [{ url: 'https://demo.example.org/mcp' }],
    }), 'utf8');

    const stdout = execFileSync(symlinkPath, ['--config', cfgPath, '--out', outDir, '--server-json'], {
      cwd: dir,
      encoding: 'utf8',
    });
    const result = JSON.parse(stdout);
    assert.equal(result.written.length, 1);
    const serverJson = JSON.parse(readFileSync(join(outDir, 'server.json'), 'utf8'));
    assert.equal(serverJson.name, 'io.github.example/symlink-demo');

    const missingArgs = spawnSync(symlinkPath, [], { cwd: dir, encoding: 'utf8' });
    assert.equal(missingArgs.status, 2);
    assert.match(missingArgs.stderr, /--config/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('runPackCli inherits top-level tools for nested m365, mcpb, and openai configs', () => {
  const dir = mkdtempSync(join(tmpdir(), 'aac-cli-tools-inherit-'));
  try {
    const cfgPath = join(dir, 'pack.json');
    const outDir = join(dir, 'dist');
    const baseCfg = {
      slug: 'unified-demo',
      id: 'unified-demo',
      tools: sampleTools(),
      mcpb: {
        id: 'unified-demo',
        displayName: 'Unified Demo',
        version: '1.0.0',
        description: 'Nested mcpb without tools.',
        server: {
          type: 'node',
          entry_point: 'dist/index.js',
          mcp_config: { command: 'node', args: ['dist/index.js'] },
        },
      },
      openai: {
        id: 'unified-demo',
        displayName: 'Unified Demo',
        shortDescription: 'Nested openai without tools.',
        version: '1.0.0',
        websiteURL: 'https://demo.example.org',
        supportURL: 'https://demo.example.org/support',
        privacyPolicyURL: 'https://demo.example.org/privacy',
        termsOfServiceURL: 'https://demo.example.org/terms',
        mcpUrl: 'https://demo.example.org/mcp',
      },
      m365: {
        id: 'unified-demo',
        appId: '11111111-2222-4333-8444-555555555555',
        name: 'Unified Demo',
        shortDescription: 'Nested m365 without tools.',
        version: '1.0.0',
        websiteUrl: 'https://demo.example.org',
        privacyUrl: 'https://demo.example.org/privacy',
        termsOfUseUrl: 'https://demo.example.org/terms',
        mcpUrl: 'https://demo.example.org/mcp',
      },
    };
    writeFileSync(cfgPath, JSON.stringify(baseCfg), 'utf8');

    runPackCli(['--config', cfgPath, '--out', outDir, '--m365', '--mcpb', '--openai-zip', '--quiet'], dir);

    const m365Entries = readZipEntries(readFileSync(join(outDir, 'unified-demo-m365.zip')));
    const aiPlugin = JSON.parse(new TextDecoder().decode(m365Entries.get('ai-plugin.json')));
    assert.equal(aiPlugin.functions.length, 1);
    assert.equal(aiPlugin.functions[0].name, 'list_items');

    const mcpbEntries = readZipEntries(readFileSync(join(outDir, 'unified-demo.mcpb')));
    const mcpbManifest = JSON.parse(new TextDecoder().decode(mcpbEntries.get('manifest.json')));
    assert.equal(mcpbManifest.tools.length, 1);
    assert.equal(mcpbManifest.tools[0].name, 'list_items');

    // Inherited raw.tools is validated for --openai-zip.
    writeFileSync(
      cfgPath,
      JSON.stringify({
        ...baseCfg,
        tools: [{ name: 'bad', description: 'Missing title.', inputSchema: { type: 'object' }, annotations: {} }],
      }),
      'utf8',
    );
    assert.throws(
      () => runPackCli(['--config', cfgPath, '--out', outDir, '--openai-zip', '--quiet'], dir),
      /annotations\.title/,
    );

    // Explicit nested m365.tools overrides raw.tools.
    const overrideTool = {
      name: 'override_item',
      description: 'Override tool.',
      inputSchema: { type: 'object', properties: {} },
      annotations: { title: 'Override Item', readOnlyHint: true },
    };
    writeFileSync(cfgPath, JSON.stringify({ ...baseCfg, m365: { ...baseCfg.m365, tools: [overrideTool] } }), 'utf8');
    runPackCli(['--config', cfgPath, '--out', outDir, '--m365', '--quiet'], dir);
    const overrideEntries = readZipEntries(readFileSync(join(outDir, 'unified-demo-m365.zip')));
    const overridePlugin = JSON.parse(new TextDecoder().decode(overrideEntries.get('ai-plugin.json')));
    assert.equal(overridePlugin.functions.length, 1);
    assert.equal(overridePlugin.functions[0].name, 'override_item');

    // Explicit empty nested m365.tools still throws TypeError.
    writeFileSync(cfgPath, JSON.stringify({ ...baseCfg, m365: { ...baseCfg.m365, tools: [] } }), 'utf8');
    assert.throws(
      () => runPackCli(['--config', cfgPath, '--out', outDir, '--m365', '--quiet'], dir),
      (err) => err instanceof TypeError && /tools must be a non-empty array/.test(err.message),
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
