// SPDX-License-Identifier: Apache-2.0

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { AI_CLIENTS, renderClientRecipe } from '../registry/index.mjs';
import {
  detectInstalledClients,
  parseConnectCli,
  removeClientConfig,
  resolveClientConfigPath,
  runConnectCli,
  writeClientConfig,
} from './index.mjs';

test('writeClientConfig and removeClientConfig enforce 0600, backups, and format preservation across JSON/TOML/YAML', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aac-connect-'));
  try {
    // 1. JSON (preserves existing servers, creates backup, enforces 0600, cleanly removes only slug)
    const jsonPath = path.join(dir, 'claude_desktop_config.json');
    fs.writeFileSync(jsonPath, JSON.stringify({ theme: 'dark', mcpServers: { existing: { url: 'https://keep.example.com/mcp' } } }, null, 2));
    const jsonWrite = writeClientConfig({
      filePath: jsonPath,
      clientId: 'claude',
      slug: 'demo-mcp',
      name: 'Demo MCP',
      mcpUrl: 'https://demo.example.org/mcp',
    });
    assert.equal(jsonWrite.changed, true);
    assert.ok(jsonWrite.backupPath && fs.existsSync(jsonWrite.backupPath));
    assert.equal(fs.statSync(jsonPath).mode & 0o777, 0o600);
    assert.equal(fs.statSync(jsonWrite.backupPath).mode & 0o777, 0o600);
    const parsedJson = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
    assert.equal(parsedJson.theme, 'dark');
    assert.equal(parsedJson.mcpServers.existing.url, 'https://keep.example.com/mcp');
    assert.equal(parsedJson.mcpServers['demo-mcp'].url, 'https://demo.example.org/mcp');

    const jsonRm = removeClientConfig({ filePath: jsonPath, slug: 'demo-mcp', format: 'json', remoteConfigKind: 'mcpServers' });
    assert.equal(jsonRm.changed, true);
    const afterRmJson = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
    assert.equal(Object.hasOwn(afterRmJson.mcpServers, 'demo-mcp'), false);
    assert.equal(afterRmJson.mcpServers.existing.url, 'https://keep.example.com/mcp');

    // 2. TOML (preserves unrelated tables & settings)
    const tomlPath = path.join(dir, 'config.toml');
    fs.writeFileSync(tomlPath, 'model = "gpt-5"\n\n[mcp_servers.other]\nurl = "https://other.example.com/mcp"\n');
    writeClientConfig({
      filePath: tomlPath,
      clientId: 'openai',
      slug: 'demo-mcp',
      name: 'Demo MCP',
      mcpUrl: 'https://demo.example.org/mcp',
    });
    const tomlText = fs.readFileSync(tomlPath, 'utf8');
    assert.ok(tomlText.includes('[mcp_servers.other]'));
    assert.ok(tomlText.includes('[mcp_servers.demo-mcp]'));
    assert.equal(fs.statSync(tomlPath).mode & 0o777, 0o600);
    removeClientConfig({ filePath: tomlPath, slug: 'demo-mcp', format: 'toml' });
    const afterRmToml = fs.readFileSync(tomlPath, 'utf8');
    assert.ok(afterRmToml.includes('[mcp_servers.other]'));
    assert.equal(afterRmToml.includes('[mcp_servers.demo-mcp]'), false);

    // 3. YAML (Goose extensions upsert & clean uninstall)
    const yamlPath = path.join(dir, 'config.yaml');
    fs.writeFileSync(yamlPath, 'extensions:\n  keep_me:\n    enabled: true\n');
    writeClientConfig({
      filePath: yamlPath,
      clientId: 'goose',
      slug: 'demo-mcp',
      name: 'Demo MCP',
      mcpUrl: 'https://demo.example.org/mcp',
    });
    const yamlText = fs.readFileSync(yamlPath, 'utf8');
    assert.ok(yamlText.includes('keep_me:'));
    assert.ok(yamlText.includes('# ai-application-connectors:begin demo-mcp'));
    assert.ok(yamlText.includes('uri: "https://demo.example.org/mcp"'));
    removeClientConfig({ filePath: yamlPath, slug: 'demo-mcp', format: 'yaml' });
    const afterRmYaml = fs.readFileSync(yamlPath, 'utf8');
    assert.ok(afterRmYaml.includes('keep_me:'));
    assert.equal(afterRmYaml.includes('demo-mcp:'), false);

    // 3b. Hermes YAML (`mcp_servers:` section upsert & clean uninstall) + 4-space YAML indentation safety
    const hermesPath = path.join(dir, 'hermes.yaml');
    fs.writeFileSync(hermesPath, 'mcp_servers:\n  keep_hermes:\n    url: "https://keep.example.com/mcp"\n    auth: oauth\n');
    writeClientConfig({
      filePath: hermesPath,
      clientId: 'hermes',
      slug: 'demo-mcp',
      name: 'Demo MCP',
      mcpUrl: 'https://demo.example.org/mcp',
    });
    const hermesText = fs.readFileSync(hermesPath, 'utf8');
    assert.ok(hermesText.includes('keep_hermes:'));
    assert.ok(hermesText.includes('url: "https://demo.example.org/mcp"'));
    assert.ok(hermesText.includes('auth: oauth'));
    removeClientConfig({ filePath: hermesPath, slug: 'demo-mcp', clientId: 'hermes' });
    const afterRmHermes = fs.readFileSync(hermesPath, 'utf8');
    assert.ok(afterRmHermes.includes('keep_hermes:'));
    assert.equal(afterRmHermes.includes('demo-mcp:'), false);

    // 3c. 4-space YAML sections preserve sibling indentation and cleanly remove unmarked 4-space entries.
    const fourSpaceYamlPath = path.join(dir, 'four-space.yaml');
    fs.writeFileSync(
      fourSpaceYamlPath,
      'mcp_servers:\n    keep_four:\n        url: "https://keep4.example.com/mcp"\n    old-srv:\n        url: "https://old.example.com/mcp"\n        auth: oauth\n',
    );
    writeClientConfig({
      filePath: fourSpaceYamlPath,
      clientId: 'hermes',
      slug: 'new-srv',
      name: 'New Srv',
      mcpUrl: 'https://new.example.org/mcp',
    });
    const fourAfterWrite = fs.readFileSync(fourSpaceYamlPath, 'utf8');
    assert.ok(fourAfterWrite.includes('    keep_four:\n        url: "https://keep4.example.com/mcp"'));
    assert.ok(fourAfterWrite.includes('    new-srv:\n      url: "https://new.example.org/mcp"\n      auth: oauth'));
    removeClientConfig({ filePath: fourSpaceYamlPath, slug: 'old-srv', clientId: 'hermes' });
    const fourAfterRm = fs.readFileSync(fourSpaceYamlPath, 'utf8');
    assert.equal(fourAfterRm.includes('old-srv:'), false);
    assert.ok(fourAfterRm.includes('    keep_four:'));
    assert.ok(fourAfterRm.includes('    new-srv:'));

    // 3d. Legacy `# character-kit:begin/end` YAML markers are recognized and cleanly removed.
    const legacyMarkerPath = path.join(dir, 'legacy-marker.yaml');
    fs.writeFileSync(
      legacyMarkerPath,
      'extensions:\n  # character-kit:begin old-ck\n  old-ck:\n    name: "Old CK"\n    type: streamable_http\n    uri: "https://old.example.org/mcp"\n    enabled: true\n  # character-kit:end old-ck\n  keep_me:\n    enabled: true\n',
    );
    const legacyRm = removeClientConfig({ filePath: legacyMarkerPath, slug: 'old-ck', clientId: 'goose' });
    assert.equal(legacyRm.changed, true);
    const legacyAfter = fs.readFileSync(legacyMarkerPath, 'utf8');
    assert.equal(legacyAfter.includes('old-ck'), false);
    assert.equal(legacyAfter.includes('character-kit'), false);
    assert.ok(legacyAfter.includes('keep_me:'));

    // 3d-ii. Cross-section markers outside rootKey are left intact, and unclosed markers throw.
    const crossSectionPath = path.join(dir, 'cross-section.yaml');
    fs.writeFileSync(
      crossSectionPath,
      'other_section:\n  # ai-application-connectors:begin demo-mcp\n  keep_other: true\n  # ai-application-connectors:end demo-mcp\nextensions:\n  keep_ext:\n    enabled: true\n',
    );
    const crossRm = removeClientConfig({ filePath: crossSectionPath, slug: 'demo-mcp', clientId: 'goose' });
    assert.equal(crossRm.changed, false);
    assert.ok(fs.readFileSync(crossSectionPath, 'utf8').includes('keep_other: true'));

    const unclosedMarkerPath = path.join(dir, 'unclosed-marker.yaml');
    fs.writeFileSync(
      unclosedMarkerPath,
      'extensions:\n  # ai-application-connectors:begin demo-mcp\n  demo-mcp:\n    enabled: true\nother:\n  keep: true\n',
    );
    assert.throws(
      () => removeClientConfig({ filePath: unclosedMarkerPath, slug: 'demo-mcp', clientId: 'goose' }),
      /Unclosed YAML connector marker/,
    );

    // 3e. OpenClaw nested `mcp.servers` and AnythingLLM `type: streamable` JSON writers.
    const openclawPath = path.join(dir, 'openclaw.json');
    fs.writeFileSync(openclawPath, JSON.stringify({ theme: 'light', mcp: { servers: { keep: { url: 'https://keep.example.com/mcp', transport: 'streamable-http' } } } }, null, 2));
    writeClientConfig({
      filePath: openclawPath,
      clientId: 'openclaw',
      slug: 'demo-mcp',
      name: 'Demo MCP',
      mcpUrl: 'https://demo.example.org/mcp',
    });
    const parsedOpenclaw = JSON.parse(fs.readFileSync(openclawPath, 'utf8'));
    assert.deepEqual(parsedOpenclaw.mcp.servers['demo-mcp'], {
      url: 'https://demo.example.org/mcp',
      transport: 'streamable-http',
      auth: 'oauth',
    });
    assert.equal(parsedOpenclaw.mcp.servers.keep.url, 'https://keep.example.com/mcp');
    const freshOpenclawPath = path.join(dir, 'openclaw-fresh.json');
    fs.writeFileSync(freshOpenclawPath, JSON.stringify({ theme: 'dark' }, null, 2));
    writeClientConfig({
      filePath: freshOpenclawPath,
      clientId: 'openclaw',
      slug: 'demo-mcp',
      name: 'Demo MCP',
      mcpUrl: 'https://demo.example.org/mcp',
    });
    const parsedFreshOpenclaw = JSON.parse(fs.readFileSync(freshOpenclawPath, 'utf8'));
    assert.equal(parsedFreshOpenclaw.theme, 'dark');
    assert.equal(parsedFreshOpenclaw.mcp.servers['demo-mcp'].transport, 'streamable-http');
    removeClientConfig({ filePath: openclawPath, slug: 'demo-mcp', clientId: 'openclaw' });
    const openclawAfterRm = JSON.parse(fs.readFileSync(openclawPath, 'utf8'));
    assert.equal(Object.hasOwn(openclawAfterRm.mcp.servers, 'demo-mcp'), false);
    assert.equal(openclawAfterRm.mcp.servers.keep.url, 'https://keep.example.com/mcp');

    const anythingPath = path.join(dir, 'anythingllm_mcp_servers.json');
    writeClientConfig({
      filePath: anythingPath,
      clientId: 'anythingllm',
      slug: 'sample',
      name: 'Sample',
      mcpUrl: 'https://sample.example.org/mcp',
    });
    assert.deepEqual(JSON.parse(fs.readFileSync(anythingPath, 'utf8')), {
      mcpServers: { sample: { type: 'streamable', url: 'https://sample.example.org/mcp' } },
    });

    // 4. Client aliases & case sensitivity use canonical remoteConfigKind; VS Code JSONC comments & trailing commas survive edits & reconnects.
    const vscodePath = path.join(dir, 'vscode.json');
    fs.writeFileSync(
      vscodePath,
      '// Project MCP servers\n{\n  /* kept comment */\n  "servers": {\n    // Staging server note\n    "keep": { "type": "http", "url": "https://keep.example.com/mcp", },\n  },\n}\n',
    );
    const vscodeWrite = writeClientConfig({
      filePath: vscodePath,
      clientId: 'copilot-vscode',
      slug: 'demo-mcp',
      name: 'Demo MCP',
      mcpUrl: 'https://demo.example.org/mcp',
    });
    assert.equal(vscodeWrite.remoteConfigKind, 'vscodeServers');
    const afterVscodeWrite = fs.readFileSync(vscodePath, 'utf8');
    assert.ok(afterVscodeWrite.includes('// Project MCP servers'));
    assert.ok(afterVscodeWrite.includes('/* kept comment */'));
    assert.ok(afterVscodeWrite.includes('// Staging server note'));

    // 5. Byte-identical reconnect leaves comments intact and tightens permissions (0644 -> 0600).
    fs.chmodSync(vscodePath, 0o644);
    const noopWrite = writeClientConfig({
      filePath: vscodePath,
      clientId: 'GitHub-Copilot',
      slug: 'demo-mcp',
      name: 'Demo MCP',
      mcpUrl: 'https://demo.example.org/mcp',
    });
    assert.equal(noopWrite.changed, false);
    assert.equal(fs.readFileSync(vscodePath, 'utf8'), afterVscodeWrite);
    assert.equal(fs.statSync(vscodePath).mode & 0o777, 0o600);
    removeClientConfig({ filePath: vscodePath, slug: 'demo-mcp', clientId: 'copilot-vscode' });
    const afterVscodeRm = fs.readFileSync(vscodePath, 'utf8');
    assert.ok(afterVscodeRm.includes('// Project MCP servers'));
    assert.ok(afterVscodeRm.includes('// Staging server note'));
    assert.equal(afterVscodeRm.includes('demo-mcp'), false);

    // 6. Quoted TOML section headers & multiline array values do not leave duplicate tables.
    const quotedTomlPath = path.join(dir, 'quoted.toml');
    fs.writeFileSync(quotedTomlPath, '[other]\nargs = [\n  "[mcp_servers.other]"\n]\n\n[ mcp_servers . "demo-mcp" ] # old\nurl = "https://previous.example/deprecated-mcp"\n');
    writeClientConfig({
      filePath: quotedTomlPath,
      clientId: 'OpenAI',
      slug: 'demo-mcp',
      name: 'Demo MCP',
      mcpUrl: 'https://demo.example.org/mcp',
    });
    const updatedQuotedToml = fs.readFileSync(quotedTomlPath, 'utf8');
    assert.equal(updatedQuotedToml.includes('/deprecated-mcp'), false);
    assert.equal(updatedQuotedToml.includes('[ mcp_servers . "demo-mcp" ]'), false);
    assert.ok(updatedQuotedToml.includes('[mcp_servers.other]'));
    assert.equal(updatedQuotedToml.match(/\[mcp_servers\.demo-mcp\]/g)?.length, 1);

    // 7. YAML with `extensions: {} # comment`, nested `    extensions:`, and blank line inside unmarked extension keeps valid YAML.
    const complexYamlPath = path.join(dir, 'complex.yaml');
    fs.writeFileSync(
      complexYamlPath,
      'profile:\n  nested:\n    extensions: true\nextensions: {} # local\n  demo-mcp:\n    name: "Old"\n\n    enabled: false\n  # keep sibling note\n  keep_other:\n    enabled: true\n',
    );
    writeClientConfig({
      filePath: complexYamlPath,
      clientId: 'Goose',
      slug: 'demo-mcp',
      name: 'Demo MCP',
      mcpUrl: 'https://demo.example.org/mcp',
    });
    const complexYaml = fs.readFileSync(complexYamlPath, 'utf8');
    assert.equal(complexYaml.match(/^extensions:/gm)?.length, 1);
    assert.ok(complexYaml.includes('extensions: # local'));
    assert.ok(complexYaml.includes('    extensions: true'));
    assert.equal(complexYaml.includes('enabled: false'), false);
    assert.ok(complexYaml.includes('  # keep sibling note'));
    assert.ok(complexYaml.includes('  keep_other:'));

    // 8. Column-0 YAML comment after unmarked extension + blank line survives removal/replacement.
    const colZeroYamlPath = path.join(dir, 'colzero.yaml');
    fs.writeFileSync(colZeroYamlPath, 'extensions:\n  demo-mcp:\n    enabled: true\n\n# Office provider note\nprovider: office\n');
    removeClientConfig({ filePath: colZeroYamlPath, slug: 'demo-mcp', clientId: 'goose' });
    const colZeroAfter = fs.readFileSync(colZeroYamlPath, 'utf8');
    assert.ok(colZeroAfter.includes('# Office provider note'));
    assert.ok(colZeroAfter.includes('provider: office'));
    assert.equal(colZeroAfter.includes('demo-mcp:'), false);

    // 9. Single-line JSONC closing brace after `//`, trailing comma + comment, and empty object inner comments all survive edits.
    const compactJsoncPath = path.join(dir, 'compact.json');
    fs.writeFileSync(compactJsoncPath, '{"servers":{\n// Project servers\n"demo-mcp": {"type":"http","url":"https://demo.example.org/mcp"}}}\n');
    removeClientConfig({ filePath: compactJsoncPath, slug: 'demo-mcp', clientId: 'copilot-vscode' });
    const compactAfterRm = fs.readFileSync(compactJsoncPath, 'utf8');
    assert.ok(compactAfterRm.includes('// Project servers'));
    writeClientConfig({
      filePath: compactJsoncPath,
      clientId: 'copilot-vscode',
      slug: 'demo-mcp',
      name: 'Demo MCP',
      mcpUrl: 'https://demo.example.org/mcp',
    });
    const compactAfterAdd = fs.readFileSync(compactJsoncPath, 'utf8');
    assert.ok(compactAfterAdd.includes('// Project servers'));

    const trailingInlineCommentPath = path.join(dir, 'inline-comment.json');
    fs.writeFileSync(
      trailingInlineCommentPath,
      '{\n  "servers": {\n    "keep": {"type": "http", "url": "https://keep.example.com/mcp"}, // keep note\n    "demo-mcp": {"type": "http", "url": "https://demo.example.org/mcp"}\n  }\n}\n',
    );
    removeClientConfig({ filePath: trailingInlineCommentPath, slug: 'demo-mcp', clientId: 'copilot-vscode' });
    const inlineCommentAfter = fs.readFileSync(trailingInlineCommentPath, 'utf8');
    assert.ok(inlineCommentAfter.includes('// keep note'));
    const parsedInlineAfter = JSON.parse(inlineCommentAfter.replace('// keep note', ''));
    assert.equal(parsedInlineAfter.servers.keep.url, 'https://keep.example.com/mcp');
    assert.equal(Object.hasOwn(parsedInlineAfter.servers, 'demo-mcp'), false);

    // 10. Marker pair inside an unmarked YAML extension does not strand child fields after end marker.
    const splitMarkerYamlPath = path.join(dir, 'split-marker.yaml');
    fs.writeFileSync(
      splitMarkerYamlPath,
      'extensions:\n  demo-mcp:\n    enabled: true\n  # ai-application-connectors:begin demo-mcp\n  # ai-application-connectors:end demo-mcp\n    uri: "https://previous.example/split-mcp"\n  keep:\n    enabled: true\n',
    );
    removeClientConfig({ filePath: splitMarkerYamlPath, slug: 'demo-mcp', clientId: 'goose' });
    const splitAfterRm = fs.readFileSync(splitMarkerYamlPath, 'utf8');
    assert.equal(splitAfterRm.includes('/split-mcp'), false);
    assert.equal(splitAfterRm.includes('demo-mcp:'), false);
    assert.ok(splitAfterRm.includes('  keep:\n    enabled: true'));

    const flowYamlPath = path.join(dir, 'flow.yaml');
    fs.writeFileSync(flowYamlPath, 'extensions: { existing: { enabled: true } }\n');
    assert.throws(() => writeClientConfig({
      filePath: flowYamlPath,
      clientId: 'goose',
      slug: 'demo-mcp',
      name: 'Demo MCP',
      mcpUrl: 'https://demo.example.org/mcp',
    }), /Unsupported inline YAML value/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('writeClientConfig works without clientId across custom json/toml/yaml formats', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aac-connect-custom-'));
  try {
    for (const [format, ext] of [['json', 'json'], ['toml', 'toml'], ['yaml', 'yaml']]) {
      const target = path.join(dir, `custom.${ext}`);
      const written = writeClientConfig({
        filePath: target,
        format,
        slug: 'custom-srv',
        name: 'Custom Server',
        mcpUrl: 'https://custom.example.org/mcp',
      });
      assert.equal(written.changed, true);
      assert.equal(written.format, format);
      assert.equal(fs.statSync(target).mode & 0o777, 0o600);
      const removed = removeClientConfig({ filePath: target, format, slug: 'custom-srv' });
      assert.equal(removed.changed, true);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('all 33 AI clients complete round-trip or reject portal-only clients', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aac-connect-all33-'));
  try {
    assert.equal(AI_CLIENTS.length, 33);
    let portalCount = 0;
    let fileCount = 0;

    for (const client of AI_CLIENTS) {
      const target = path.join(dir, `${client.id}.${client.configFormat}`);
      if (client.configFormat === 'portal') {
        portalCount += 1;
        assert.throws(() => writeClientConfig({
          filePath: target,
          clientId: client.id,
          slug: 'demo-srv',
          name: 'Demo Server',
          mcpUrl: 'https://demo.example.org/mcp',
        }), TypeError);
        assert.throws(() => removeClientConfig({
          filePath: target,
          clientId: client.id,
          slug: 'demo-srv',
        }), TypeError);
        continue;
      }

      fileCount += 1;
      const first = writeClientConfig({
        filePath: target,
        clientId: client.id,
        slug: 'demo-srv',
        name: 'Demo Server',
        mcpUrl: 'https://demo.example.org/mcp',
      });
      assert.equal(first.changed, true);
      assert.equal(first.mode, 0o600);
      assert.equal(fs.statSync(target).mode & 0o777, 0o600);

      // Idempotent reconnect
      const noop = writeClientConfig({
        filePath: target,
        clientId: client.id,
        slug: 'demo-srv',
        name: 'Demo Server',
        mcpUrl: 'https://demo.example.org/mcp',
      });
      assert.equal(noop.changed, false);

      // Update with backup
      const updated = writeClientConfig({
        filePath: target,
        clientId: client.id,
        slug: 'demo-srv',
        name: 'Demo Server',
        mcpUrl: 'https://updated.example.org/mcp',
      });
      assert.equal(updated.changed, true);
      assert.ok(updated.backupPath && fs.existsSync(updated.backupPath));
      assert.equal(fs.statSync(updated.backupPath).mode & 0o777, 0o600);
      assert.ok(fs.readFileSync(target, 'utf8').includes('https://updated.example.org/mcp'));

      // Clean remove
      const removed = removeClientConfig({
        filePath: target,
        clientId: client.id,
        slug: 'demo-srv',
      });
      assert.equal(removed.changed, true);
      assert.equal(fs.readFileSync(target, 'utf8').includes('https://updated.example.org/mcp'), false);
    }

    assert.equal(portalCount, 10);
    assert.equal(fileCount, 23);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('writeClientConfig refuses symlinks, portal clients, and unsafe URLs', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aac-connect-sec-'));
  try {
    const realFile = path.join(dir, 'real.json');
    const linkFile = path.join(dir, 'link.json');
    fs.writeFileSync(realFile, '{}');
    fs.symlinkSync(realFile, linkFile);

    assert.throws(() => writeClientConfig({
      filePath: linkFile,
      clientId: 'claude',
      slug: 'demo-mcp',
      name: 'Demo MCP',
      mcpUrl: 'https://demo.example.org/mcp',
    }), /symbolic link/);

    const realSubdir = path.join(dir, 'real-dir');
    const linkSubdir = path.join(dir, 'link-dir');
    fs.mkdirSync(realSubdir);
    fs.symlinkSync(realSubdir, linkSubdir);
    assert.throws(() => writeClientConfig({
      filePath: path.join(linkSubdir, 'mcp.json'),
      clientId: 'claude',
      slug: 'demo-mcp',
      name: 'Demo MCP',
      mcpUrl: 'https://demo.example.org/mcp',
    }), /symbolic link/);

    assert.throws(() => writeClientConfig({
      filePath: path.join(linkSubdir, 'newsub', 'deep', 'mcp.json'),
      clientId: 'claude',
      slug: 'demo-mcp',
      name: 'Demo MCP',
      mcpUrl: 'https://demo.example.org/mcp',
    }), /symbolic link/);
    assert.equal(fs.existsSync(path.join(realSubdir, 'newsub')), false);

    assert.throws(() => writeClientConfig({
      filePath: path.join(dir, 'portal.json'),
      clientId: 'm365-copilot',
      slug: 'demo-mcp',
      name: 'Demo MCP',
      mcpUrl: 'https://demo.example.org/mcp',
    }), TypeError);

    assert.throws(() => writeClientConfig({
      filePath: path.join(dir, 'bad.json'),
      clientId: 'claude',
      slug: 'demo-mcp',
      name: 'Demo MCP',
      mcpUrl: 'https://chat.deepseek.com/mcp',
    }), TypeError);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('TOML writer handles escaped quoted headers, dotted keys, and inline tables cleanly', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aac-connect-toml-'));
  try {
    // 1. Basic double-quoted unicode escapes decode properly on upsert and remove.
    const unicodePath = path.join(dir, 'unicode.toml');
    const unicodeSource = [
      '[mcp_servers."d\\u0065mo"]',
      'url = "https://old-u4.example.org/mcp"',
      '',
      '[mcp_servers."d\\U00000065mo"]',
      'url = "https://old-u8.example.org/mcp"',
      '',
      '["mcp\\u005fservers"."d\\u0065mo"]',
      'url = "https://old-both.example.org/mcp"',
      '',
      '[mcp_servers.keep]',
      'url = "https://keep.example.org/mcp"',
      '',
    ].join('\n');
    fs.writeFileSync(unicodePath, unicodeSource);
    writeClientConfig({
      filePath: unicodePath,
      clientId: 'openai',
      slug: 'demo',
      name: 'Demo',
      mcpUrl: 'https://demo.example.org/mcp',
    });
    const afterUnicodeUpsert = fs.readFileSync(unicodePath, 'utf8');
    assert.equal(afterUnicodeUpsert.includes('old-u4.example.org'), false);
    assert.equal(afterUnicodeUpsert.includes('old-u8.example.org'), false);
    assert.equal(afterUnicodeUpsert.includes('old-both.example.org'), false);
    assert.equal(afterUnicodeUpsert.match(/\[mcp_servers\.demo\]/g)?.length, 1);
    assert.ok(afterUnicodeUpsert.includes('[mcp_servers.keep]'));

    fs.writeFileSync(unicodePath, '[mcp_servers."d\\u0065mo"]\nurl = "https://old.example.org/mcp"\n');
    const unicodeRm = removeClientConfig({ filePath: unicodePath, slug: 'demo', format: 'toml' });
    assert.equal(unicodeRm.changed, true);
    assert.equal(fs.readFileSync(unicodePath, 'utf8').includes('old.example.org'), false);

    // 2. Single-quoted literal headers stay untouched; control escapes do not falsely match.
    const literalPath = path.join(dir, 'literal.toml');
    fs.writeFileSync(
      literalPath,
      "[mcp_servers.'d\\u0065mo']\nurl = \"https://literal.example.org/mcp\"\n\n[mcp_servers.\"demo\\t1\"]\nurl = \"https://tab.example.org/mcp\"\n",
    );
    writeClientConfig({
      filePath: literalPath,
      clientId: 'openai',
      slug: 'demo',
      name: 'Demo',
      mcpUrl: 'https://demo.example.org/mcp',
    });
    const afterLiteralUpsert = fs.readFileSync(literalPath, 'utf8');
    assert.ok(afterLiteralUpsert.includes("[mcp_servers.'d\\u0065mo']"));
    assert.ok(afterLiteralUpsert.includes('literal.example.org'));
    assert.ok(afterLiteralUpsert.includes('tab.example.org'));
    assert.equal(afterLiteralUpsert.match(/\[mcp_servers\.demo\]/g)?.length, 1);

    const literalRmDemot1 = removeClientConfig({ filePath: literalPath, slug: 'demot1', format: 'toml' });
    assert.equal(literalRmDemot1.changed, false);

    const literalRmDemo = removeClientConfig({ filePath: literalPath, slug: 'demo', format: 'toml' });
    assert.equal(literalRmDemo.changed, true);
    const afterLiteralRm = fs.readFileSync(literalPath, 'utf8');
    assert.ok(afterLiteralRm.includes('literal.example.org'));
    assert.ok(afterLiteralRm.includes('tab.example.org'));
    assert.equal(afterLiteralRm.includes('demo.example.org'), false);

    // 3. Dotted keys under [mcp_servers] and at root are cleanly replaced/removed.
    const dottedPath = path.join(dir, 'dotted.toml');
    fs.writeFileSync(
      dottedPath,
      [
        'mcp_servers.demo.url = "https://root-old.example.org/mcp"',
        'mcp_servers.other.url = "https://root-other.example.org/mcp"',
        '',
        '[mcp_servers]',
        'demo.url = "https://old.example.org/mcp"',
        'demo.timeout = 30',
        '"d\\u0065mo".enabled = true',
        'other.url = "https://other.example.org/mcp"',
        '',
      ].join('\n'),
    );
    writeClientConfig({
      filePath: dottedPath,
      clientId: 'openai',
      slug: 'demo',
      name: 'Demo',
      mcpUrl: 'https://demo.example.org/mcp',
    });
    const afterDottedUpsert = fs.readFileSync(dottedPath, 'utf8');
    assert.equal(afterDottedUpsert.includes('root-old.example.org'), false);
    assert.equal(afterDottedUpsert.includes('old.example.org'), false);
    assert.equal(afterDottedUpsert.includes('demo.timeout'), false);
    assert.equal(afterDottedUpsert.includes('"d\\u0065mo".enabled'), false);
    assert.ok(afterDottedUpsert.includes('mcp_servers.other.url = "https://root-other.example.org/mcp"'));
    assert.ok(afterDottedUpsert.includes('other.url = "https://other.example.org/mcp"'));
    assert.equal(afterDottedUpsert.match(/\[mcp_servers\.demo\]/g)?.length, 1);

    const dottedRm = removeClientConfig({ filePath: dottedPath, slug: 'demo', format: 'toml' });
    assert.equal(dottedRm.changed, true);
    const afterDottedRm = fs.readFileSync(dottedPath, 'utf8');
    assert.equal(afterDottedRm.includes('demo'), false);
    assert.ok(afterDottedRm.includes('root-other.example.org'));
    assert.ok(afterDottedRm.includes('other.example.org'));

    // 4. Inline table entry and multiline array dotted key under [mcp_servers] are cleanly replaced/removed.
    const inlineEntryPath = path.join(dir, 'inline-entry.toml');
    fs.writeFileSync(
      inlineEntryPath,
      [
        '[mcp_servers]',
        'demo = { url = "https://old.example.org/mcp" }',
        'demo.args = [',
        '  "-y",',
        '  "pkg"',
        ']',
        'keep = { url = "https://keep.example.org/mcp" }',
        '',
      ].join('\n'),
    );
    writeClientConfig({
      filePath: inlineEntryPath,
      clientId: 'openai',
      slug: 'demo',
      name: 'Demo',
      mcpUrl: 'https://demo.example.org/mcp',
    });
    const afterInlineUpsert = fs.readFileSync(inlineEntryPath, 'utf8');
    assert.equal(afterInlineUpsert.includes('old.example.org'), false);
    assert.equal(afterInlineUpsert.includes('"pkg"'), false);
    assert.ok(afterInlineUpsert.includes('keep = { url = "https://keep.example.org/mcp" }'));
    assert.equal(afterInlineUpsert.match(/\[mcp_servers\.demo\]/g)?.length, 1);

    // 5. Root inline table mcp_servers with target slug rejects both upsert and remove without modifying disk.
    const rootInlineWithSlugPath = path.join(dir, 'root-inline-demo.toml');
    const rootInlineWithSlugRaw = 'mcp_servers = { demo = { url = "https://old.example.org/mcp" }, other = { url = "https://other.example.org/mcp" } }\n';
    fs.writeFileSync(rootInlineWithSlugPath, rootInlineWithSlugRaw);
    assert.throws(
      () => writeClientConfig({
        filePath: rootInlineWithSlugPath,
        clientId: 'openai',
        slug: 'demo',
        name: 'Demo',
        mcpUrl: 'https://demo.example.org/mcp',
      }),
      /Unsupported inline TOML value for mcp_servers/,
    );
    assert.equal(fs.readFileSync(rootInlineWithSlugPath, 'utf8'), rootInlineWithSlugRaw);
    assert.throws(
      () => removeClientConfig({ filePath: rootInlineWithSlugPath, slug: 'demo', format: 'toml' }),
      /Unsupported inline TOML value for mcp_servers/,
    );
    assert.equal(fs.readFileSync(rootInlineWithSlugPath, 'utf8'), rootInlineWithSlugRaw);

    // 6. Root inline table mcp_servers without target slug rejects upsert, no-ops remove without modifying disk.
    const rootInlineOtherPath = path.join(dir, 'root-inline-other.toml');
    const rootInlineOtherRaw = 'mcp_servers = { other = { url = "https://other.example.org/mcp" } }\n';
    fs.writeFileSync(rootInlineOtherPath, rootInlineOtherRaw);
    assert.throws(
      () => writeClientConfig({
        filePath: rootInlineOtherPath,
        clientId: 'openai',
        slug: 'demo',
        name: 'Demo',
        mcpUrl: 'https://demo.example.org/mcp',
      }),
      /Unsupported inline TOML value for mcp_servers/,
    );
    assert.equal(fs.readFileSync(rootInlineOtherPath, 'utf8'), rootInlineOtherRaw);
    const rootInlineRm = removeClientConfig({ filePath: rootInlineOtherPath, slug: 'demo', format: 'toml' });
    assert.equal(rootInlineRm.changed, false);
    assert.equal(fs.readFileSync(rootInlineOtherPath, 'utf8'), rootInlineOtherRaw);

    // 7. Triple-quoted strings inside root inline table mcp_servers and root scalar mcp_servers fail closed without modifying disk.
    for (const raw of [
      'mcp_servers = { other = { note = """a" } } # """ }, demo = { url = "https://old.example.org/mcp" } }\n',
      "mcp_servers = { other = { note = '''a' } } # ''' }, demo = { url = \"https://old.example.org/mcp\" } }\n",
      'mcp_servers = "not-a-table"\n',
    ]) {
      const failClosedPath = path.join(dir, 'root-inline-fail-closed.toml');
      fs.writeFileSync(failClosedPath, raw);
      assert.throws(
        () => writeClientConfig({
          filePath: failClosedPath,
          clientId: 'openai',
          slug: 'demo',
          name: 'Demo',
          mcpUrl: 'https://demo.example.org/mcp',
        }),
        /Unsupported inline TOML value for mcp_servers/,
      );
      assert.equal(fs.readFileSync(failClosedPath, 'utf8'), raw);
      assert.throws(
        () => removeClientConfig({ filePath: failClosedPath, slug: 'demo', format: 'toml' }),
        /Unsupported inline TOML value for mcp_servers/,
      );
      assert.equal(fs.readFileSync(failClosedPath, 'utf8'), raw);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('YAML writer handles quoted keys, document boundaries, and rejects multi-document files', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aac-connect-yaml-'));
  try {
    // 1. Double-quoted and single-quoted top-level keys match without duplicating sections.
    for (const [label, clientId, rootKey, quotedKey] of [
      ['double-ext', 'goose', 'extensions', '"extensions"'],
      ['single-ext', 'goose', 'extensions', "'extensions'"],
      ['double-mcp', 'hermes', 'mcp_servers', '"mcp_servers"'],
    ]) {
      const target = path.join(dir, `${label}.yaml`);
      fs.writeFileSync(target, `${quotedKey}:\n  keep: {}\n  "demo-mcp":\n    enabled: false\n`);
      writeClientConfig({
        filePath: target,
        clientId,
        slug: 'demo-mcp',
        name: 'Demo MCP',
        mcpUrl: 'https://demo.example.org/mcp',
      });
      const afterUpsert = fs.readFileSync(target, 'utf8');
      assert.equal(afterUpsert.match(new RegExp(`^["']?${rootKey}["']?:`, 'gm'))?.length, 1);
      assert.equal(afterUpsert.includes('enabled: false'), false);
      assert.ok(afterUpsert.includes('keep: {}'));
      assert.ok(afterUpsert.includes('demo-mcp:'));

      const rm = removeClientConfig({ filePath: target, slug: 'demo-mcp', clientId });
      assert.equal(rm.changed, true);
      const afterRm = fs.readFileSync(target, 'utf8');
      assert.equal(afterRm.includes('demo-mcp'), false);
      assert.ok(afterRm.includes('keep: {}'));
    }

    // 2. Quoted child keys (single, double, escaped double) match; literal single-quoted escape stays untouched.
    const childKeysPath = path.join(dir, 'child-keys.yaml');
    fs.writeFileSync(
      childKeysPath,
      [
        'extensions:',
        "  'demo-mcp':",
        '    enabled: false',
        '  "d\\u0065mo-mcp":',
        '    uri: "https://old-escaped.example.org/mcp"',
        "  'd\\u0065mo-mcp':",
        '    uri: "https://literal.example.org/mcp"',
        '  keep: {}',
        '',
      ].join('\n'),
    );
    writeClientConfig({
      filePath: childKeysPath,
      clientId: 'goose',
      slug: 'demo-mcp',
      name: 'Demo MCP',
      mcpUrl: 'https://demo.example.org/mcp',
    });
    const afterChildUpsert = fs.readFileSync(childKeysPath, 'utf8');
    assert.equal(afterChildUpsert.includes('enabled: false'), false);
    assert.equal(afterChildUpsert.includes('old-escaped.example.org'), false);
    assert.ok(afterChildUpsert.includes("'d\\u0065mo-mcp':"));
    assert.ok(afterChildUpsert.includes('literal.example.org'));
    assert.ok(afterChildUpsert.includes('keep: {}'));
    assert.equal(afterChildUpsert.match(/# ai-application-connectors:begin demo-mcp/g)?.length, 1);

    // 3. Single document ending with ... inserts and removes BEFORE ...
    const docEndPath = path.join(dir, 'doc-end.yaml');
    fs.writeFileSync(docEndPath, 'extensions:\n  keep: {}\n...\n');
    writeClientConfig({
      filePath: docEndPath,
      clientId: 'goose',
      slug: 'demo-mcp',
      name: 'Demo MCP',
      mcpUrl: 'https://demo.example.org/mcp',
    });
    const afterDocEndUpsert = fs.readFileSync(docEndPath, 'utf8');
    const demoIdx = afterDocEndUpsert.indexOf('# ai-application-connectors:begin demo-mcp');
    const endIdx = afterDocEndUpsert.indexOf('\n...');
    assert.ok(demoIdx > 0 && endIdx > demoIdx, 'entry must be inserted before ...');

    const docEndRm = removeClientConfig({ filePath: docEndPath, slug: 'demo-mcp', clientId: 'goose' });
    assert.equal(docEndRm.changed, true);
    const afterDocEndRm = fs.readFileSync(docEndPath, 'utf8');
    assert.equal(afterDocEndRm.includes('demo-mcp'), false);
    assert.ok(afterDocEndRm.includes('keep: {}'));
    assert.ok(afterDocEndRm.trimEnd().endsWith('...'));

    // 4. Single document with --- and ... without extensions: inserts extensions: BEFORE ...
    const docNoSectionPath = path.join(dir, 'doc-no-section.yaml');
    fs.writeFileSync(docNoSectionPath, '---\nprovider: openai\n...\n');
    writeClientConfig({
      filePath: docNoSectionPath,
      clientId: 'goose',
      slug: 'demo-mcp',
      name: 'Demo MCP',
      mcpUrl: 'https://demo.example.org/mcp',
    });
    const afterNoSec = fs.readFileSync(docNoSectionPath, 'utf8');
    const extIdx = afterNoSec.indexOf('extensions:');
    const endNoSecIdx = afterNoSec.indexOf('\n...');
    assert.ok(extIdx > 0 && endNoSecIdx > extIdx, 'extensions: must be inserted before ...');
    assert.ok(afterNoSec.startsWith('---\nprovider: openai\n'));

    // 5. Multi-document YAML files throw on both upsert and remove without modifying disk.
    for (const [name, raw] of [
      ['multi-start', '---\na: 1\n---\nb: 2\n'],
      ['mid-start', 'a: 1\n---\nb: 2\n'],
      ['after-end', 'extensions:\n  keep: {}\n...\nextensions:\n  other: {}\n'],
    ]) {
      const target = path.join(dir, `${name}.yaml`);
      fs.writeFileSync(target, raw);
      assert.throws(
        () => writeClientConfig({
          filePath: target,
          clientId: 'goose',
          slug: 'demo-mcp',
          name: 'Demo MCP',
          mcpUrl: 'https://demo.example.org/mcp',
        }),
        /Unsupported multi-document YAML file/,
      );
      assert.equal(fs.readFileSync(target, 'utf8'), raw);
      assert.throws(
        () => removeClientConfig({ filePath: target, slug: 'demo-mcp', clientId: 'goose' }),
        /Unsupported multi-document YAML file/,
      );
      assert.equal(fs.readFileSync(target, 'utf8'), raw);
    }

    // 6. Unclosed marker before ... throws without modifying disk.
    const unclosedEndPath = path.join(dir, 'unclosed-end.yaml');
    const unclosedEndRaw = 'extensions:\n  # ai-application-connectors:begin demo-mcp\n  demo-mcp:\n    enabled: true\n...\n';
    fs.writeFileSync(unclosedEndPath, unclosedEndRaw);
    assert.throws(
      () => removeClientConfig({ filePath: unclosedEndPath, slug: 'demo-mcp', clientId: 'goose' }),
      /Unclosed YAML connector marker/,
    );
    assert.equal(fs.readFileSync(unclosedEndPath, 'utf8'), unclosedEndRaw);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Mistral Vibe vibeTomlArray writer manages [[mcp_servers]] safely and fails closed on conflicts', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aac-connect-vibe-'));
  try {
    // 1. Fresh file creates a single [[mcp_servers]] entry and stays idempotent on reconnect.
    const freshPath = path.join(dir, 'config.toml');
    const first = writeClientConfig({
      filePath: freshPath,
      clientId: 'mistral-vibe',
      slug: 'demo',
      name: 'Demo',
      mcpUrl: 'https://demo.example.org/mcp',
    });
    assert.equal(first.changed, true);
    assert.equal(first.remoteConfigKind, 'vibeTomlArray');
    assert.equal(
      fs.readFileSync(freshPath, 'utf8'),
      '[[mcp_servers]]\nname = "demo"\ntransport = "streamable-http"\nurl = "https://demo.example.org/mcp"\n',
    );
    assert.equal(fs.statSync(freshPath).mode & 0o777, 0o600);
    const noop = writeClientConfig({
      filePath: freshPath,
      clientId: 'vibe',
      slug: 'demo',
      name: 'Demo',
      mcpUrl: 'https://demo.example.org/mcp',
    });
    assert.equal(noop.changed, false);

    // 2. Empty mcp_servers = [] (single-line and multiline) is replaced cleanly.
    const emptyArrPath = path.join(dir, 'empty.toml');
    fs.writeFileSync(emptyArrPath, 'active_model = "devstral"\nmcp_servers = [] # default\n');
    writeClientConfig({
      filePath: emptyArrPath,
      clientId: 'mistral-vibe',
      slug: 'demo',
      name: 'Demo',
      mcpUrl: 'https://demo.example.org/mcp',
    });
    const afterEmpty = fs.readFileSync(emptyArrPath, 'utf8');
    assert.equal(afterEmpty.includes('mcp_servers = []'), false);
    assert.ok(afterEmpty.includes('active_model = "devstral"'));
    assert.ok(afterEmpty.includes('[[mcp_servers]]\nname = "demo"'));

    const emptyMultilinePath = path.join(dir, 'empty-multiline.toml');
    fs.writeFileSync(emptyMultilinePath, 'mcp_servers = [\n  # none yet\n]\n');
    writeClientConfig({
      filePath: emptyMultilinePath,
      clientId: 'mistral-vibe',
      slug: 'demo',
      name: 'Demo',
      mcpUrl: 'https://demo.example.org/mcp',
    });
    const afterEmptyMulti = fs.readFileSync(emptyMultilinePath, 'utf8');
    assert.equal(afterEmptyMulti.includes('mcp_servers = ['), false);
    assert.ok(afterEmptyMulti.includes('[[mcp_servers]]\nname = "demo"'));

    // 3. Sibling [[mcp_servers]] entries survive; escaped quoted name and sub-table are replaced/removed cleanly.
    const multiPath = path.join(dir, 'multi.toml');
    fs.writeFileSync(
      multiPath,
      [
        '[[mcp_servers]]',
        'name = "keep"',
        'transport = "streamable-http"',
        'url = "https://keep.example.org/mcp"',
        '',
        '[mcp_servers.headers]',
        'name = "demo"',
        'X-Keep = "1"',
        '',
        '[[mcp_servers]]',
        'name = "d\\u0065mo"',
        'transport = "streamable-http"',
        'url = "https://old.example.org/mcp"',
        '',
        '[mcp_servers.headers]',
        'X-Old = "1"',
        '',
      ].join('\n'),
    );
    writeClientConfig({
      filePath: multiPath,
      clientId: 'mistral-vibe',
      slug: 'demo',
      name: 'Demo',
      mcpUrl: 'https://demo.example.org/mcp',
    });
    const afterMultiUpsert = fs.readFileSync(multiPath, 'utf8');
    assert.ok(afterMultiUpsert.includes('name = "keep"'));
    assert.ok(afterMultiUpsert.includes('X-Keep = "1"'));
    assert.equal(afterMultiUpsert.includes('old.example.org'), false);
    assert.equal(afterMultiUpsert.includes('X-Old = "1"'), false);
    assert.equal(afterMultiUpsert.match(/\[\[mcp_servers\]\]/g)?.length, 2);

    const rm = removeClientConfig({ filePath: multiPath, clientId: 'mistral-vibe', slug: 'demo' });
    assert.equal(rm.changed, true);
    const afterMultiRm = fs.readFileSync(multiPath, 'utf8');
    assert.ok(afterMultiRm.includes('name = "keep"'));
    assert.ok(afterMultiRm.includes('X-Keep = "1"'));
    assert.equal(afterMultiRm.includes('demo.example.org'), false);
    assert.equal(afterMultiRm.match(/\[\[mcp_servers\]\]/g)?.length, 1);

    // 4. Non-empty inline array and keyed [mcp_servers.other] fail closed without modifying disk.
    const inlineNonEmptyPath = path.join(dir, 'inline-non-empty.toml');
    const inlineRaw = 'mcp_servers = [{ name = "other", url = "https://other.example.org/mcp" }]\n';
    fs.writeFileSync(inlineNonEmptyPath, inlineRaw);
    assert.throws(
      () => writeClientConfig({
        filePath: inlineNonEmptyPath,
        clientId: 'mistral-vibe',
        slug: 'demo',
        name: 'Demo',
        mcpUrl: 'https://demo.example.org/mcp',
      }),
      /Unsupported inline TOML value for mcp_servers/,
    );
    assert.throws(
      () => removeClientConfig({ filePath: inlineNonEmptyPath, clientId: 'mistral-vibe', slug: 'demo' }),
      /Unsupported inline TOML value for mcp_servers/,
    );
    assert.equal(fs.readFileSync(inlineNonEmptyPath, 'utf8'), inlineRaw);

    const keyedTablePath = path.join(dir, 'keyed.toml');
    const keyedRaw = '[mcp_servers.other]\nurl = "https://other.example.org/mcp"\n';
    fs.writeFileSync(keyedTablePath, keyedRaw);
    assert.throws(
      () => writeClientConfig({
        filePath: keyedTablePath,
        clientId: 'mistral-vibe',
        slug: 'demo',
        name: 'Demo',
        mcpUrl: 'https://demo.example.org/mcp',
      }),
      /Unsupported keyed TOML table for mcp_servers array/,
    );
    assert.equal(fs.readFileSync(keyedTablePath, 'utf8'), keyedRaw);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Gemini CLI emits httpUrl and Cline emits type streamableHttp across fresh, JSONC, update, and remove flows', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aac-connect-gem-cline-'));
  try {
    // Gemini CLI fresh write via canonical id and alias.
    const geminiPath = path.join(dir, 'gemini-settings.json');
    const geminiWrite = writeClientConfig({
      filePath: geminiPath,
      clientId: 'gemini',
      slug: 'demo-srv',
      name: 'Demo Server',
      mcpUrl: 'https://demo.example.org/mcp',
    });
    assert.equal(geminiWrite.changed, true);
    assert.equal(geminiWrite.format, 'json');
    assert.equal(geminiWrite.remoteConfigKind, 'geminiHttpUrl');
    assert.equal(fs.statSync(geminiPath).mode & 0o777, 0o600);
    assert.deepEqual(JSON.parse(fs.readFileSync(geminiPath, 'utf8')), {
      mcpServers: {
        'demo-srv': {
          httpUrl: 'https://demo.example.org/mcp',
        },
      },
    });
    assert.equal(
      writeClientConfig({
        filePath: geminiPath,
        clientId: 'gemini-cli',
        slug: 'demo-srv',
        name: 'Demo Server',
        mcpUrl: 'https://demo.example.org/mcp',
      }).changed,
      false,
    );

    // Gemini CLI JSONC sibling preservation, update backup, and clean removal.
    const geminiJsoncPath = path.join(dir, 'gemini-jsonc.json');
    fs.writeFileSync(
      geminiJsoncPath,
      '// Gemini CLI config\n{\n  "mcpServers": {\n    "keep": { "httpUrl": "https://keep.example.org/mcp" }\n  }\n}\n',
    );
    const geminiJsoncWrite = writeClientConfig({
      filePath: geminiJsoncPath,
      clientId: 'gemini-cli',
      slug: 'demo-srv',
      name: 'Demo Server',
      mcpUrl: 'https://demo.example.org/mcp',
    });
    assert.equal(geminiJsoncWrite.changed, true);
    assert.ok(geminiJsoncWrite.backupPath && fs.existsSync(geminiJsoncWrite.backupPath));
    const geminiJsoncRaw = fs.readFileSync(geminiJsoncPath, 'utf8');
    assert.ok(geminiJsoncRaw.includes('// Gemini CLI config'));
    const geminiParsed = JSON.parse(geminiJsoncRaw.replace('// Gemini CLI config', ''));
    assert.deepEqual(geminiParsed, {
      mcpServers: {
        keep: { httpUrl: 'https://keep.example.org/mcp' },
        'demo-srv': { httpUrl: 'https://demo.example.org/mcp' },
      },
    });
    const geminiUpdate = writeClientConfig({
      filePath: geminiJsoncPath,
      clientId: 'gemini',
      slug: 'demo-srv',
      name: 'Demo Server',
      mcpUrl: 'https://updated.example.org/mcp',
    });
    assert.equal(geminiUpdate.changed, true);
    assert.ok(geminiUpdate.backupPath && fs.existsSync(geminiUpdate.backupPath));
    const geminiRm = removeClientConfig({ filePath: geminiJsoncPath, clientId: 'gemini', slug: 'demo-srv' });
    assert.equal(geminiRm.changed, true);
    assert.deepEqual(JSON.parse(fs.readFileSync(geminiJsoncPath, 'utf8').replace('// Gemini CLI config', '')), {
      mcpServers: {
        keep: { httpUrl: 'https://keep.example.org/mcp' },
      },
    });

    // Cline fresh write via canonical id and alias.
    const clinePath = path.join(dir, 'cline_mcp_settings.json');
    const clineWrite = writeClientConfig({
      filePath: clinePath,
      clientId: 'cline',
      slug: 'demo-srv',
      name: 'Demo Server',
      mcpUrl: 'https://demo.example.org/mcp',
    });
    assert.equal(clineWrite.changed, true);
    assert.equal(clineWrite.format, 'json');
    assert.equal(clineWrite.remoteConfigKind, 'clineStreamableHttp');
    assert.equal(fs.statSync(clinePath).mode & 0o777, 0o600);
    assert.deepEqual(JSON.parse(fs.readFileSync(clinePath, 'utf8')), {
      mcpServers: {
        'demo-srv': {
          type: 'streamableHttp',
          url: 'https://demo.example.org/mcp',
        },
      },
    });
    assert.equal(
      writeClientConfig({
        filePath: clinePath,
        clientId: 'cline-cli',
        slug: 'demo-srv',
        name: 'Demo Server',
        mcpUrl: 'https://demo.example.org/mcp',
      }).changed,
      false,
    );

    // Cline JSONC sibling preservation, update backup, and clean removal.
    const clineJsoncPath = path.join(dir, 'cline-jsonc.json');
    fs.writeFileSync(
      clineJsoncPath,
      '// Cline MCP settings\n{\n  "mcpServers": {\n    "keep": { "type": "streamableHttp", "url": "https://keep.example.org/mcp" }\n  }\n}\n',
    );
    writeClientConfig({
      filePath: clineJsoncPath,
      clientId: 'cline-cli',
      slug: 'demo-srv',
      name: 'Demo Server',
      mcpUrl: 'https://demo.example.org/mcp',
    });
    const clineJsoncRaw = fs.readFileSync(clineJsoncPath, 'utf8');
    assert.ok(clineJsoncRaw.includes('// Cline MCP settings'));
    assert.deepEqual(JSON.parse(clineJsoncRaw.replace('// Cline MCP settings', '')), {
      mcpServers: {
        keep: { type: 'streamableHttp', url: 'https://keep.example.org/mcp' },
        'demo-srv': { type: 'streamableHttp', url: 'https://demo.example.org/mcp' },
      },
    });
    const clineUpdate = writeClientConfig({
      filePath: clineJsoncPath,
      clientId: 'cline',
      slug: 'demo-srv',
      name: 'Demo Server',
      mcpUrl: 'https://updated.example.org/mcp',
    });
    assert.equal(clineUpdate.changed, true);
    assert.ok(clineUpdate.backupPath && fs.existsSync(clineUpdate.backupPath));
    const clineRm = removeClientConfig({ filePath: clineJsoncPath, clientId: 'cline', slug: 'demo-srv' });
    assert.equal(clineRm.changed, true);
    assert.deepEqual(JSON.parse(fs.readFileSync(clineJsoncPath, 'utf8').replace('// Cline MCP settings', '')), {
      mcpServers: {
        keep: { type: 'streamableHttp', url: 'https://keep.example.org/mcp' },
      },
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('writeClientConfig and removeClientConfig reject mismatched format and remoteConfigKind', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aac-connect-mismatch-'));
  try {
    const mismatches = [
      { format: 'yaml', remoteConfigKind: 'mcpServers' },
      { format: 'yaml', remoteConfigKind: 'tomlMcpServers' },
      { format: 'toml', remoteConfigKind: 'mcpServers' },
      { format: 'toml', remoteConfigKind: 'gooseYaml' },
      { format: 'json', remoteConfigKind: 'gooseYaml' },
      { format: 'json', remoteConfigKind: 'tomlMcpServers' },
      { format: 'json', remoteConfigKind: 'vibeTomlArray' },
      { clientId: 'gemini', format: 'yaml' },
      { clientId: 'gemini', remoteConfigKind: 'gooseYaml' },
      { clientId: 'goose', remoteConfigKind: 'mcpServers' },
      { clientId: 'openai', remoteConfigKind: 'hermesYaml' },
    ];

    for (let i = 0; i < mismatches.length; i += 1) {
      const spec = mismatches[i];
      const missingPath = path.join(dir, `missing-${i}.cfg`);
      assert.throws(
        () => writeClientConfig({
          filePath: missingPath,
          slug: 'demo-srv',
          name: 'Demo Server',
          mcpUrl: 'https://demo.example.org/mcp',
          ...spec,
        }),
        TypeError,
      );
      assert.equal(fs.existsSync(missingPath), false);
      assert.throws(
        () => removeClientConfig({
          filePath: missingPath,
          slug: 'demo-srv',
          ...spec,
        }),
        TypeError,
      );

      const existingPath = path.join(dir, `existing-${i}.cfg`);
      const initial = 'keep = true\n';
      fs.writeFileSync(existingPath, initial);
      assert.throws(
        () => writeClientConfig({
          filePath: existingPath,
          slug: 'demo-srv',
          name: 'Demo Server',
          mcpUrl: 'https://demo.example.org/mcp',
          ...spec,
        }),
        TypeError,
      );
      assert.equal(fs.readFileSync(existingPath, 'utf8'), initial);
      assert.throws(
        () => removeClientConfig({
          filePath: existingPath,
          slug: 'demo-srv',
          ...spec,
        }),
        TypeError,
      );
      assert.equal(fs.readFileSync(existingPath, 'utf8'), initial);
    }

    // Valid explicit format/kind pairs succeed.
    const validPairs = [
      ['toml', 'tomlMcpServers'],
      ['toml', 'vibeTomlArray'],
      ['yaml', 'gooseYaml'],
      ['yaml', 'hermesYaml'],
      ['json', 'mcpServersHttp'],
      ['json', 'geminiHttpUrl'],
      ['json', 'clineStreamableHttp'],
    ];
    for (const [format, remoteConfigKind] of validPairs) {
      const target = path.join(dir, `valid-${format}-${remoteConfigKind}.${format}`);
      const written = writeClientConfig({
        filePath: target,
        format,
        remoteConfigKind,
        slug: 'demo-srv',
        name: 'Demo Server',
        mcpUrl: 'https://demo.example.org/mcp',
      });
      assert.equal(written.changed, true);
      assert.equal(written.format, format);
      assert.equal(written.remoteConfigKind, remoteConfigKind);
      const removed = removeClientConfig({ filePath: target, format, remoteConfigKind, slug: 'demo-srv' });
      assert.equal(removed.changed, true);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('writeAtomic0600 unlinks temp files when writeFileSync, fchmodSync, or renameSync throws', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aac-connect-tmpclean-'));
  try {
    const target = path.join(dir, 'config.json');
    for (const method of ['writeFileSync', 'fchmodSync', 'renameSync']) {
      const sentinel = new Error(`simulated ${method} failure`);
      const mock = t.mock.method(fs, method, () => {
        throw sentinel;
      });
      try {
        assert.throws(
          () => writeClientConfig({
            filePath: target,
            clientId: 'claude',
            slug: 'demo-srv',
            name: 'Demo Server',
            mcpUrl: 'https://demo.example.org/mcp',
          }),
          (err) => err === sentinel,
        );
      } finally {
        mock.mock.restore();
      }
      const leftovers = fs.readdirSync(dir).filter((name) => name.startsWith('.ai-connectors-') && name.endsWith('.tmp'));
      assert.deepEqual(leftovers, [], `expected no temp files after ${method} failure`);
      assert.equal(fs.existsSync(target), false);
    }

    // If closeSync throws after releasing the descriptor, cleanup must not retry closeSync.
    const closeSentinel = new Error('simulated closeSync EIO after release');
    let closeCalls = 0;
    const origCloseSync = fs.closeSync.bind(fs);
    const closeMock = t.mock.method(fs, 'closeSync', (fd) => {
      closeCalls += 1;
      origCloseSync(fd);
      throw closeSentinel;
    });
    try {
      assert.throws(
        () => writeClientConfig({
          filePath: target,
          clientId: 'claude',
          slug: 'demo-srv',
          name: 'Demo Server',
          mcpUrl: 'https://demo.example.org/mcp',
        }),
        (err) => err === closeSentinel,
      );
    } finally {
      closeMock.mock.restore();
    }
    assert.equal(closeCalls, 1, 'closeSync must not be retried after throwing');
    const closeLeftovers = fs.readdirSync(dir).filter((name) => name.startsWith('.ai-connectors-') && name.endsWith('.tmp'));
    assert.deepEqual(closeLeftovers, [], 'expected no temp files after closeSync failure');
    assert.equal(fs.existsSync(target), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('writeClientConfig enforces transport/url/stdioPackage mutual exclusion and rejects invalid inputs without modifying disk', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aac-connect-stdio-'));
  try {
    const missingPath = path.join(dir, 'missing.json');
    assert.throws(
      () => writeClientConfig({
        filePath: missingPath,
        clientId: 'claude',
        slug: 'demo-srv',
        name: 'Demo Server',
        mcpUrl: 'https://demo.example.org/mcp',
        stdioPackage: '@example/demo',
      }),
      (err) => err instanceof TypeError && /stdioPackage/.test(err.message),
    );
    assert.equal(fs.existsSync(missingPath), false);

    // Reject mcpUrl when transport is 'stdio'.
    assert.throws(
      () => writeClientConfig({
        filePath: missingPath,
        clientId: 'claude',
        slug: 'demo-srv',
        name: 'Demo Server',
        transport: 'stdio',
        stdioPackage: '@example/demo',
        mcpUrl: 'https://demo.example.org/mcp',
      }),
      (err) => err instanceof TypeError && /mcpUrl/.test(err.message),
    );
    assert.equal(fs.existsSync(missingPath), false);

    // Reject unsupported transport and non-boolean dryRun.
    assert.throws(
      () => writeClientConfig({
        filePath: missingPath,
        clientId: 'claude',
        slug: 'demo-srv',
        name: 'Demo Server',
        transport: 'sse',
        mcpUrl: 'https://demo.example.org/mcp',
      }),
      (err) => err instanceof TypeError && /Unsupported transport/.test(err.message),
    );
    assert.throws(
      () => writeClientConfig({
        filePath: missingPath,
        clientId: 'claude',
        slug: 'demo-srv',
        name: 'Demo Server',
        mcpUrl: 'https://demo.example.org/mcp',
        dryRun: 'yes',
      }),
      (err) => err instanceof TypeError && /dryRun/.test(err.message),
    );
    assert.throws(
      () => removeClientConfig({
        filePath: missingPath,
        clientId: 'claude',
        slug: 'demo-srv',
        dryRun: 1,
      }),
      (err) => err instanceof TypeError && /dryRun/.test(err.message),
    );

    // Reject portal-only clients for stdio transport.
    for (const portalId of ['boodlebox', 'm365-copilot']) {
      assert.throws(
        () => writeClientConfig({
          filePath: path.join(dir, `${portalId}.json`),
          clientId: portalId,
          slug: 'demo-srv',
          name: 'Demo Server',
          transport: 'stdio',
          stdioPackage: '@example/demo',
        }),
        (err) => err instanceof TypeError && /portal/.test(err.message),
      );
    }

    const existingPath = path.join(dir, 'existing.json');
    const initial = '{"mcpServers":{}}\n';
    fs.writeFileSync(existingPath, initial);
    for (const stdioPackage of ['@example/demo', '   ']) {
      assert.throws(
        () => writeClientConfig({
          filePath: existingPath,
          format: 'json',
          slug: 'demo-srv',
          name: 'Demo Server',
          mcpUrl: 'https://demo.example.org/mcp',
          stdioPackage,
        }),
        (err) => err instanceof TypeError && /stdioPackage/.test(err.message),
      );
      assert.equal(fs.readFileSync(existingPath, 'utf8'), initial);
    }

    for (const badPkg of ['', '   ', '../evil', '@scope/../evil', 'bad pkg', 'pkg;id', 'UPPERCASE', 123, null, undefined]) {
      assert.throws(
        () => writeClientConfig({
          filePath: existingPath,
          clientId: 'claude',
          slug: 'demo-srv',
          name: 'Demo Server',
          transport: 'stdio',
          stdioPackage: badPkg,
        }),
        TypeError,
        `expected TypeError for stdioPackage=${String(badPkg)}`,
      );
      assert.equal(fs.readFileSync(existingPath, 'utf8'), initial);
    }

    for (const badName of ['', '   ', 'bad\nname', 42]) {
      assert.throws(
        () => writeClientConfig({
          filePath: existingPath,
          clientId: 'claude',
          slug: 'demo-srv',
          name: badName,
          transport: 'stdio',
          stdioPackage: '@example/demo',
        }),
        TypeError,
      );
    }

    for (const stdioPackage of [null, undefined, '']) {
      const target = path.join(dir, `ok-${String(stdioPackage)}.json`);
      const written = writeClientConfig({
        filePath: target,
        clientId: 'claude',
        slug: 'demo-srv',
        name: 'Demo Server',
        mcpUrl: 'https://demo.example.org/mcp',
        ...(stdioPackage === undefined ? {} : { stdioPackage }),
      });
      assert.equal(written.changed, true);
      assert.equal(written.transport, 'streamable-http');
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('YAML writer preserves trailing blank lines for |+ and >+ block scalars at EOF and inside sections', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aac-connect-yaml-block-'));
  try {
    // 1. EOF |+ with existing section (goose and hermes).
    for (const [clientId, rootKey] of [['goose', 'extensions'], ['hermes', 'mcp_servers']]) {
      const target = path.join(dir, `eof-${clientId}.yaml`);
      fs.writeFileSync(target, `${rootKey}:\n  demo-mcp:\n    enabled: true\nprompt: |+\n  Keep this\n\n`);
      const first = writeClientConfig({
        filePath: target,
        clientId,
        slug: 'demo-mcp',
        name: 'Demo MCP',
        mcpUrl: 'https://demo.example.org/mcp',
      });
      assert.equal(first.changed, true);
      const afterWrite = fs.readFileSync(target, 'utf8');
      assert.ok(afterWrite.endsWith('prompt: |+\n  Keep this\n\n'));

      const noop = writeClientConfig({
        filePath: target,
        clientId,
        slug: 'demo-mcp',
        name: 'Demo MCP',
        mcpUrl: 'https://demo.example.org/mcp',
      });
      assert.equal(noop.changed, false);

      const rm = removeClientConfig({ filePath: target, clientId, slug: 'demo-mcp' });
      assert.equal(rm.changed, true);
      assert.equal(fs.readFileSync(target, 'utf8'), `${rootKey}:\nprompt: |+\n  Keep this\n\n`);
    }

    // 2. EOF |+ without existing extensions: section preserves exact trailing newline count.
    const withBlankPath = path.join(dir, 'no-sec-blank.yaml');
    fs.writeFileSync(withBlankPath, 'prompt: |+\n  Keep this\n\n');
    writeClientConfig({
      filePath: withBlankPath,
      clientId: 'goose',
      slug: 'demo-mcp',
      name: 'Demo MCP',
      mcpUrl: 'https://demo.example.org/mcp',
    });
    const withBlankOut = fs.readFileSync(withBlankPath, 'utf8');
    assert.ok(withBlankOut.startsWith('prompt: |+\n  Keep this\n\nextensions:\n'));

    const noBlankPath = path.join(dir, 'no-sec-no-blank.yaml');
    fs.writeFileSync(noBlankPath, 'prompt: |+\n  Keep this\n');
    writeClientConfig({
      filePath: noBlankPath,
      clientId: 'goose',
      slug: 'demo-mcp',
      name: 'Demo MCP',
      mcpUrl: 'https://demo.example.org/mcp',
    });
    const noBlankOut = fs.readFileSync(noBlankPath, 'utf8');
    assert.ok(noBlankOut.startsWith('prompt: |+\n  Keep this\nextensions:\n'));

    // 3. Sibling |+ / >+ / |2+ block scalar inside extensions: at EOF and before another key.
    const siblingEofPath = path.join(dir, 'sibling-eof.yaml');
    const siblingEofInitial = 'extensions:\n  keep_me:\n    note: |+\n      Keep this\n\n';
    fs.writeFileSync(siblingEofPath, siblingEofInitial);
    writeClientConfig({
      filePath: siblingEofPath,
      clientId: 'goose',
      slug: 'demo-mcp',
      name: 'Demo MCP',
      mcpUrl: 'https://demo.example.org/mcp',
    });
    const siblingEofOut = fs.readFileSync(siblingEofPath, 'utf8');
    assert.ok(siblingEofOut.includes('      Keep this\n\n  # ai-application-connectors:begin demo-mcp'));
    assert.equal(
      writeClientConfig({
        filePath: siblingEofPath,
        clientId: 'goose',
        slug: 'demo-mcp',
        name: 'Demo MCP',
        mcpUrl: 'https://demo.example.org/mcp',
      }).changed,
      false,
    );
    removeClientConfig({ filePath: siblingEofPath, clientId: 'goose', slug: 'demo-mcp' });
    assert.equal(fs.readFileSync(siblingEofPath, 'utf8'), siblingEofInitial);

    const siblingMidPath = path.join(dir, 'sibling-mid.yaml');
    const siblingMidInitial = 'extensions:\n  keep_me:\n    note: >+\n      Keep folded\n\n# Office note\nprovider: office\n';
    fs.writeFileSync(siblingMidPath, siblingMidInitial);
    writeClientConfig({
      filePath: siblingMidPath,
      clientId: 'goose',
      slug: 'demo-mcp',
      name: 'Demo MCP',
      mcpUrl: 'https://demo.example.org/mcp',
    });
    const siblingMidOut = fs.readFileSync(siblingMidPath, 'utf8');
    assert.ok(siblingMidOut.includes('      Keep folded\n\n  # ai-application-connectors:begin demo-mcp'));
    assert.ok(siblingMidOut.includes('  # ai-application-connectors:end demo-mcp\n# Office note\nprovider: office\n'));
    removeClientConfig({ filePath: siblingMidPath, clientId: 'goose', slug: 'demo-mcp' });
    assert.equal(fs.readFileSync(siblingMidPath, 'utf8'), siblingMidInitial);

    // 4. Sequence mapping |+ with trailing whitespace preserves exact blank lines and parent indent.
    const seqSiblingPath = path.join(dir, 'seq-sibling.yaml');
    const seqSiblingInitial = 'extensions:\n  keep_me:\n    items:\n      - note: |+   \n          Keep seq\n\n';
    fs.writeFileSync(seqSiblingPath, seqSiblingInitial);
    writeClientConfig({
      filePath: seqSiblingPath,
      clientId: 'goose',
      slug: 'demo-mcp',
      name: 'Demo MCP',
      mcpUrl: 'https://demo.example.org/mcp',
    });
    const seqSiblingOut = fs.readFileSync(seqSiblingPath, 'utf8');
    assert.ok(seqSiblingOut.includes('          Keep seq\n\n  # ai-application-connectors:begin demo-mcp'));
    removeClientConfig({ filePath: seqSiblingPath, clientId: 'goose', slug: 'demo-mcp' });
    assert.equal(fs.readFileSync(seqSiblingPath, 'utf8'), seqSiblingInitial);

    const seqTopPath = path.join(dir, 'seq-top.yaml');
    fs.writeFileSync(seqTopPath, 'notes:\n  - note: |+ # c  \n      Keep top\n');
    writeClientConfig({
      filePath: seqTopPath,
      clientId: 'goose',
      slug: 'demo-mcp',
      name: 'Demo MCP',
      mcpUrl: 'https://demo.example.org/mcp',
    });
    const seqTopOut = fs.readFileSync(seqTopPath, 'utf8');
    assert.ok(seqTopOut.startsWith('notes:\n  - note: |+ # c  \n      Keep top\nextensions:\n'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('resolveClientConfigPath resolves all 33 clients across darwin, linux, and win32 with env isolation and validation', () => {
  const darwinOpts = { platform: 'darwin', homeDir: '/Users/alice', cwd: '/Users/alice/work/app', env: {} };
  const linuxOpts = { platform: 'linux', homeDir: '/home/alice', cwd: '/home/alice/work/app', env: {} };
  const winOpts = { platform: 'win32', homeDir: 'C:\\Users\\alice', cwd: 'C:\\Users\\alice\\work\\app', env: {} };

  const expected = {
    hermes: {
      darwin: '/Users/alice/.hermes/config.yaml',
      linux: '/home/alice/.hermes/config.yaml',
      win32: 'C:\\Users\\alice\\.hermes\\config.yaml',
    },
    goose: {
      darwin: '/Users/alice/.config/goose/config.yaml',
      linux: '/home/alice/.config/goose/config.yaml',
      win32: 'C:\\Users\\alice\\AppData\\Roaming\\Block\\goose\\config\\config.yaml',
    },
    openclaw: {
      darwin: '/Users/alice/.openclaw/openclaw.json',
      linux: '/home/alice/.openclaw/openclaw.json',
      win32: 'C:\\Users\\alice\\.openclaw\\openclaw.json',
    },
    openhands: {
      darwin: '/Users/alice/.openhands/mcp.json',
      linux: '/home/alice/.openhands/mcp.json',
      win32: 'C:\\Users\\alice\\.openhands\\mcp.json',
    },
    opencode: {
      darwin: '/Users/alice/.config/opencode/opencode.json',
      linux: '/home/alice/.config/opencode/opencode.json',
      win32: 'C:\\Users\\alice\\.config\\opencode\\opencode.json',
    },
    'mistral-vibe': {
      darwin: '/Users/alice/.vibe/config.toml',
      linux: '/home/alice/.vibe/config.toml',
      win32: 'C:\\Users\\alice\\.vibe\\config.toml',
    },
    kilo: {
      darwin: '/Users/alice/.config/kilo/kilo.jsonc',
      linux: '/home/alice/.config/kilo/kilo.jsonc',
      win32: 'C:\\Users\\alice\\.config\\kilo\\kilo.jsonc',
    },
    cline: {
      darwin: '/Users/alice/.cline/data/settings/cline_mcp_settings.json',
      linux: '/home/alice/.cline/data/settings/cline_mcp_settings.json',
      win32: 'C:\\Users\\alice\\.cline\\data\\settings\\cline_mcp_settings.json',
    },
    jan: {
      darwin: '/Users/alice/Library/Application Support/Jan/data/mcp_config.json',
      linux: '/home/alice/.local/share/Jan/data/mcp_config.json',
      win32: 'C:\\Users\\alice\\AppData\\Roaming\\Jan\\data\\mcp_config.json',
    },
    zed: {
      darwin: '/Users/alice/.config/zed/settings.json',
      linux: '/home/alice/.config/zed/settings.json',
      win32: 'C:\\Users\\alice\\AppData\\Roaming\\Zed\\settings.json',
    },
    anythingllm: {
      darwin: '/Users/alice/Library/Application Support/anythingllm-desktop/storage/plugins/anythingllm_mcp_servers.json',
      linux: '/home/alice/.config/anythingllm-desktop/storage/plugins/anythingllm_mcp_servers.json',
      win32: 'C:\\Users\\alice\\AppData\\Roaming\\anythingllm-desktop\\storage\\plugins\\anythingllm_mcp_servers.json',
    },
    ollama: {
      darwin: '/Users/alice/.ollama/mcp_config.json',
      linux: '/home/alice/.ollama/mcp_config.json',
      win32: 'C:\\Users\\alice\\.ollama\\mcp_config.json',
    },
    lmstudio: {
      darwin: '/Users/alice/.lmstudio/mcp.json',
      linux: '/home/alice/.lmstudio/mcp.json',
      win32: 'C:\\Users\\alice\\.lmstudio\\mcp.json',
    },
    boodlebox: { darwin: null, linux: null, win32: null },
    'open-webui': { darwin: null, linux: null, win32: null },
    continue: { darwin: null, linux: null, win32: null },
    paperclip: { darwin: null, linux: null, win32: null },
    librechat: { darwin: null, linux: null, win32: null },
    'grok-chat': { darwin: null, linux: null, win32: null },
    perplexity: { darwin: null, linux: null, win32: null },
    'jetbrains-ai': { darwin: null, linux: null, win32: null },
    raycast: { darwin: null, linux: null, win32: null },
    codex: {
      darwin: '/Users/alice/.codex/config.toml',
      linux: '/home/alice/.codex/config.toml',
      win32: 'C:\\Users\\alice\\.codex\\config.toml',
    },
    warp: {
      darwin: '/Users/alice/.warp/.mcp.json',
      linux: '/home/alice/.warp/.mcp.json',
      win32: 'C:\\Users\\alice\\.warp\\.mcp.json',
    },
    claude: {
      darwin: '/Users/alice/Library/Application Support/Claude/claude_desktop_config.json',
      linux: '/home/alice/.config/Claude/claude_desktop_config.json',
      win32: 'C:\\Users\\alice\\AppData\\Roaming\\Claude\\claude_desktop_config.json',
    },
    gemini: {
      darwin: '/Users/alice/.gemini/settings.json',
      linux: '/home/alice/.gemini/settings.json',
      win32: 'C:\\Users\\alice\\.gemini\\settings.json',
    },
    antigravity: {
      darwin: '/Users/alice/.gemini/antigravity/mcp_config.json',
      linux: '/home/alice/.gemini/antigravity/mcp_config.json',
      win32: 'C:\\Users\\alice\\.gemini\\antigravity\\mcp_config.json',
    },
    openai: {
      darwin: '/Users/alice/.codex/config.toml',
      linux: '/home/alice/.codex/config.toml',
      win32: 'C:\\Users\\alice\\.codex\\config.toml',
    },
    grok: {
      darwin: '/Users/alice/.grok/config.toml',
      linux: '/home/alice/.grok/config.toml',
      win32: 'C:\\Users\\alice\\.grok\\config.toml',
    },
    devin: {
      darwin: '/Users/alice/.config/devin/mcp_config.json',
      linux: '/home/alice/.config/devin/mcp_config.json',
      win32: 'C:\\Users\\alice\\.config\\devin\\mcp_config.json',
    },
    'github-copilot': {
      darwin: '/Users/alice/work/app/.vscode/mcp.json',
      linux: '/home/alice/work/app/.vscode/mcp.json',
      win32: 'C:\\Users\\alice\\work\\app\\.vscode\\mcp.json',
    },
    'm365-copilot': { darwin: null, linux: null, win32: null },
    kiro: {
      darwin: '/Users/alice/.kiro/settings/mcp.json',
      linux: '/home/alice/.kiro/settings/mcp.json',
      win32: 'C:\\Users\\alice\\.kiro\\settings\\mcp.json',
    },
  };

  assert.equal(Object.keys(expected).length, AI_CLIENTS.length);
  for (const client of AI_CLIENTS) {
    assert.ok(Object.hasOwn(expected, client.id), `Missing matrix expectation for ${client.id}`);
    assert.equal(resolveClientConfigPath(client.id, darwinOpts), expected[client.id].darwin);
    assert.equal(resolveClientConfigPath(client.id, linuxOpts), expected[client.id].linux);
    assert.equal(resolveClientConfigPath(client.id, winOpts), expected[client.id].win32);
  }

  // Alias resolution (including claude-code CLI variant path).
  assert.equal(resolveClientConfigPath('claude-desktop', darwinOpts), expected.claude.darwin);
  assert.equal(resolveClientConfigPath('claude-code', darwinOpts), '/Users/alice/.claude.json');
  assert.equal(resolveClientConfigPath('claude-code', linuxOpts), '/home/alice/.claude.json');
  assert.equal(resolveClientConfigPath('claude-code', winOpts), 'C:\\Users\\alice\\.claude.json');
  assert.equal(resolveClientConfigPath('windsurf', linuxOpts), expected.antigravity.linux);
  assert.equal(resolveClientConfigPath('cursor', winOpts), expected.grok.win32);
  assert.equal(resolveClientConfigPath('vscode', linuxOpts), expected['github-copilot'].linux);
  assert.equal(resolveClientConfigPath('codex', darwinOpts), expected.codex.darwin);
  assert.equal(resolveClientConfigPath('vibe', linuxOpts), expected['mistral-vibe'].linux);
  assert.equal(resolveClientConfigPath('wiqd', darwinOpts), null);

  // XDG overrides and relative-value fallback per XDG spec.
  assert.equal(
    resolveClientConfigPath('goose', {
      platform: 'linux',
      homeDir: '/home/alice',
      env: { XDG_CONFIG_HOME: '/opt/xdg/config' },
    }),
    '/opt/xdg/config/goose/config.yaml',
  );
  assert.equal(
    resolveClientConfigPath('goose', {
      platform: 'linux',
      homeDir: '/home/alice',
      env: { XDG_CONFIG_HOME: 'relative/config' },
    }),
    '/home/alice/.config/goose/config.yaml',
  );
  assert.equal(
    resolveClientConfigPath('jan', {
      platform: 'linux',
      homeDir: '/home/alice',
      env: { XDG_DATA_HOME: '/srv/xdg/data' },
    }),
    '/srv/xdg/data/Jan/data/mcp_config.json',
  );
  assert.equal(
    resolveClientConfigPath('jan', {
      platform: 'linux',
      homeDir: '/home/alice',
      env: { XDG_DATA_HOME: '' },
    }),
    '/home/alice/.local/share/Jan/data/mcp_config.json',
  );

  // Windows env overrides (including case-insensitive AppData) and USERPROFILE override.
  assert.equal(
    resolveClientConfigPath('claude', {
      platform: 'win32',
      homeDir: 'C:\\Users\\alice',
      env: { AppData: 'D:\\Roaming' },
    }),
    'D:\\Roaming\\Claude\\claude_desktop_config.json',
  );
  assert.equal(
    resolveClientConfigPath('hermes', {
      platform: 'win32',
      env: { USERPROFILE: 'D:\\Profiles\\alice' },
    }),
    'D:\\Profiles\\alice\\.hermes\\config.yaml',
  );

  // Passing custom homeDir without env must not leak host XDG_CONFIG_HOME.
  const prevXdg = process.env.XDG_CONFIG_HOME;
  process.env.XDG_CONFIG_HOME = '/leaked/host/xdg';
  try {
    assert.equal(
      resolveClientConfigPath('goose', { platform: 'linux', homeDir: '/home/isolated' }),
      '/home/isolated/.config/goose/config.yaml',
    );
  } finally {
    if (prevXdg === undefined) {
      delete process.env.XDG_CONFIG_HOME;
    } else {
      process.env.XDG_CONFIG_HOME = prevXdg;
    }
  }

  // Negative validation checks.
  assert.throws(() => resolveClientConfigPath('unknown-client', darwinOpts), TypeError);
  assert.throws(() => resolveClientConfigPath('deepseek', darwinOpts), TypeError);
  assert.throws(() => resolveClientConfigPath('claude', { platform: 'freebsd', homeDir: '/home/alice' }), TypeError);
  assert.throws(() => resolveClientConfigPath('claude', { platform: 'linux', homeDir: 'relative/home' }), TypeError);
  assert.throws(() => resolveClientConfigPath('claude', { platform: 'win32', homeDir: '/Users/alice' }), TypeError);
  assert.throws(() => resolveClientConfigPath('boodlebox', { platform: 'linux', homeDir: 'relative/home' }), TypeError);
  assert.throws(() => resolveClientConfigPath('github-copilot', { platform: 'linux', cwd: 'relative/cwd' }), TypeError);
  assert.throws(() => resolveClientConfigPath('claude', { platform: 'linux', homeDir: '/home/alice\0' }), TypeError);
  assert.throws(() => resolveClientConfigPath('goose', { platform: 'linux', homeDir: '/home/alice', env: { XDG_CONFIG_HOME: '/bad\npath' } }), TypeError);
  assert.throws(() => resolveClientConfigPath('claude', { platform: 'win32', homeDir: 'C:\\Users\\alice', env: { APPDATA: 'relative\\appdata' } }), TypeError);
  if (process.platform !== 'win32') {
    assert.throws(() => resolveClientConfigPath('hermes', { platform: 'win32' }), TypeError);
    assert.throws(() => resolveClientConfigPath('github-copilot', { platform: 'win32' }), TypeError);
  }
});

test('connect/paths.mjs performs lstatSync-only inspection with zero read, open, stat, realpath, or write calls', () => {
  const source = fs.readFileSync(new URL('./paths.mjs', import.meta.url), 'utf8');
  assert.equal(source.includes('fs.lstatSync'), true);
  for (const forbidden of [
    'readFile',
    'openSync',
    'statSync',
    'realpathSync',
    'writeFile',
    'mkdirSync',
    'chmodSync',
    'unlinkSync',
    'renameSync',
    'appendFile',
    'createReadStream',
  ]) {
    assert.equal(
      source.includes(`fs.${forbidden}`),
      false,
      `connect/paths.mjs must not call fs.${forbidden}`,
    );
  }
});

test('detectInstalledClients detects files and dirs without reading contents and refuses symlinks', () => {
  if (process.platform === 'win32') return;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aac-detect-'));
  const homeDir = path.join(root, 'home');
  const cwd = path.join(root, 'workspace');
  const xdgConfig = path.join(root, 'xdg-config');
  const xdgData = path.join(root, 'xdg-data');
  const externalDir = path.join(root, 'external');
  fs.mkdirSync(homeDir, { recursive: true });
  fs.mkdirSync(cwd, { recursive: true });
  fs.mkdirSync(xdgConfig, { recursive: true });
  fs.mkdirSync(xdgData, { recursive: true });
  fs.mkdirSync(externalDir, { recursive: true });

  const unreadablePath = path.join(homeDir, '.hermes', 'config.yaml');
  try {
    // 1. Empty dirs -> [] by default, 33 entries with includeMissing.
    assert.deepEqual(detectInstalledClients({ platform: 'linux', homeDir, cwd, env: { XDG_CONFIG_HOME: xdgConfig, XDG_DATA_HOME: xdgData } }), []);
    const allEmpty = detectInstalledClients({
      platform: 'linux',
      homeDir,
      cwd,
      env: { XDG_CONFIG_HOME: xdgConfig, XDG_DATA_HOME: xdgData },
      includeMissing: true,
    });
    assert.equal(allEmpty.length, 33);
    assert.equal(allEmpty.filter((e) => e.reason === 'portal_only').length, 11);
    assert.equal(allEmpty.filter((e) => e.reason === 'missing').length, 22);

    // 2. Unreadable 0o000 config file is detected without reading contents.
    fs.mkdirSync(path.dirname(unreadablePath), { recursive: true });
    fs.writeFileSync(unreadablePath, 'secret: must-not-be-read\n', { mode: 0o000 });

    // 3. Existing config dir without file -> installed: true, reason: 'config_dir'.
    fs.mkdirSync(path.join(xdgConfig, 'goose'), { recursive: true });

    // 4. Directory at config file path -> invalid_target.
    fs.mkdirSync(path.join(homeDir, '.lmstudio', 'mcp.json'), { recursive: true });

    // 5. Valid config file under .ollama and regular file at .openclaw parent dir -> invalid_target.
    fs.mkdirSync(path.join(homeDir, '.ollama'), { recursive: true });
    fs.writeFileSync(path.join(homeDir, '.ollama', 'mcp_config.json'), 'ok');
    fs.writeFileSync(path.join(homeDir, '.openclaw'), 'not-a-dir');

    // 6. Workspace-relative .vscode/mcp.json for github-copilot.
    fs.mkdirSync(path.join(cwd, '.vscode'), { recursive: true });
    fs.writeFileSync(path.join(cwd, '.vscode', 'mcp.json'), '{}');

    // 7. Symlinked config file, dangling symlink config file, and symlinked config dir.
    const realTarget = path.join(externalDir, 'real.json');
    fs.writeFileSync(realTarget, '{}');
    fs.mkdirSync(path.join(homeDir, '.openhands'), { recursive: true });
    fs.symlinkSync(realTarget, path.join(homeDir, '.openhands', 'mcp.json'));

    fs.mkdirSync(path.join(homeDir, '.codex'), { recursive: true });
    fs.symlinkSync(path.join(externalDir, 'does-not-exist.toml'), path.join(homeDir, '.codex', 'config.toml'));

    const realDirTarget = path.join(externalDir, 'grok-real');
    fs.mkdirSync(realDirTarget, { recursive: true });
    fs.writeFileSync(path.join(realDirTarget, 'config.toml'), '');
    fs.symlinkSync(realDirTarget, path.join(homeDir, '.grok'));

    // 8. Darwin path detection with real Claude dir.
    const darwinClaudeDir = path.join(homeDir, 'Library', 'Application Support', 'Claude');
    fs.mkdirSync(darwinClaudeDir, { recursive: true });
    fs.writeFileSync(path.join(darwinClaudeDir, 'claude_desktop_config.json'), '{}');

    const detectedLinux = detectInstalledClients({
      platform: 'linux',
      homeDir,
      cwd,
      env: { XDG_CONFIG_HOME: xdgConfig, XDG_DATA_HOME: xdgData },
      includeMissing: true,
    });
    const byId = new Map(detectedLinux.map((e) => [e.id, e]));

    assert.equal(byId.get('hermes')?.installed, true);
    assert.equal(byId.get('hermes')?.configExists, true);
    assert.equal(byId.get('hermes')?.reason, 'config_file');

    assert.equal(byId.get('goose')?.installed, true);
    assert.equal(byId.get('goose')?.configExists, false);
    assert.equal(byId.get('goose')?.configDirExists, true);
    assert.equal(byId.get('goose')?.reason, 'config_dir');

    assert.equal(byId.get('github-copilot')?.installed, true);
    assert.equal(byId.get('github-copilot')?.reason, 'config_file');

    assert.equal(byId.get('lmstudio')?.installed, false);
    assert.equal(byId.get('lmstudio')?.reason, 'invalid_target');

    assert.equal(byId.get('openclaw')?.installed, false);
    assert.equal(byId.get('openclaw')?.reason, 'invalid_target');

    for (const symId of ['openhands', 'codex', 'grok']) {
      assert.equal(byId.get(symId)?.installed, false, `${symId} must not be treated as installed`);
      assert.equal(byId.get(symId)?.symlinkRefused, true, `${symId} must flag symlinkRefused`);
      assert.equal(byId.get(symId)?.reason, 'symlink_refused', `${symId} must report symlink_refused`);
    }

    const detectedLinuxOnlyInstalled = detectInstalledClients({
      platform: 'linux',
      homeDir,
      cwd,
      env: { XDG_CONFIG_HOME: xdgConfig, XDG_DATA_HOME: xdgData },
    });
    assert.deepEqual(
      detectedLinuxOnlyInstalled.map((e) => e.id).sort(),
      ['github-copilot', 'goose', 'hermes', 'ollama'],
    );

    // 9. Symlinked intermediate ancestor directory (.config -> externalDir) refuses all clients under it.
    fs.symlinkSync(externalDir, path.join(homeDir, '.config'));
    const ancestorRefused = detectInstalledClients({
      platform: 'linux',
      homeDir,
      cwd,
      env: {},
      clientIds: ['zed', 'claude-desktop', 'hermes'],
      includeMissing: true,
    });
    const ancById = new Map(ancestorRefused.map((e) => [e.id, e]));
    assert.equal(ancById.get('zed')?.symlinkRefused, true);
    assert.equal(ancById.get('zed')?.reason, 'symlink_refused');
    assert.equal(ancById.get('claude')?.symlinkRefused, true);
    assert.equal(ancById.get('claude')?.reason, 'symlink_refused');
    assert.equal(ancById.get('hermes')?.installed, true);

    // 10. Darwin detection + end-to-end resolve -> writeClientConfig -> detectInstalledClients.
    const geminiPath = resolveClientConfigPath('gemini', { platform: 'darwin', homeDir, env: {} });
    assert.ok(geminiPath);
    writeClientConfig({
      filePath: geminiPath,
      clientId: 'gemini',
      slug: 'demo-srv',
      name: 'Demo Server',
      mcpUrl: 'https://demo.example.org/mcp',
    });
    const darwinDetected = detectInstalledClients({
      platform: 'darwin',
      homeDir,
      cwd,
      env: {},
      clientIds: ['claude', 'gemini', 'boodlebox'],
    });
    assert.deepEqual(darwinDetected.map((e) => e.id), ['claude', 'gemini']);

    // 11. Guardrails: PRC-blocked clientId and mismatched host OS family.
    assert.throws(() => detectInstalledClients({ platform: 'linux', homeDir, clientIds: ['deepseek'] }), /China-hosted/);
    assert.throws(() => detectInstalledClients({ platform: 'win32', homeDir: 'C:\\Users\\alice' }), /cannot inspect win32/);
  } finally {
    try {
      fs.chmodSync(unreadablePath, 0o600);
    } catch {
      // Ignore if file was not created.
    }
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('detectInstalledClients handles claude-code variant paths and avoids shared-parent false positives', () => {
  if (process.platform === 'win32') return;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aac-variants-'));
  const cliHome = path.join(root, 'cli-only');
  const desktopHome = path.join(root, 'desktop-only');
  const symlinkCliHome = path.join(root, 'symlink-cli');
  const sharedHome = path.join(root, 'shared-parents');
  const sharedCwd = path.join(root, 'shared-workspace');
  const externalDir = path.join(root, 'external');
  for (const dir of [cliHome, desktopHome, symlinkCliHome, sharedHome, sharedCwd, externalDir]) {
    fs.mkdirSync(dir, { recursive: true });
  }

  try {
    // 1. CLI-only Claude (~/.claude.json without Desktop dir).
    const cliConfig = path.join(cliHome, '.claude.json');
    fs.writeFileSync(cliConfig, '{}');
    const cliDefault = detectInstalledClients({ platform: 'linux', homeDir: cliHome, cwd: sharedCwd, env: {} });
    assert.deepEqual(cliDefault.map((e) => ({ id: e.id, configPath: e.configPath, reason: e.reason })), [
      { id: 'claude', configPath: cliConfig, reason: 'config_file' },
    ]);
    const cliAlias = detectInstalledClients({ platform: 'linux', homeDir: cliHome, cwd: sharedCwd, env: {}, clientIds: ['claude-code'] });
    assert.equal(cliAlias.length, 1);
    assert.equal(cliAlias[0]?.configPath, cliConfig);
    const cliDesktopOnly = detectInstalledClients({ platform: 'linux', homeDir: cliHome, cwd: sharedCwd, env: {}, clientIds: ['claude-desktop'] });
    assert.deepEqual(cliDesktopOnly, []);

    // 2. Desktop-only Claude (Desktop file without ~/.claude.json).
    const desktopConfig = resolveClientConfigPath('claude-desktop', { platform: 'darwin', homeDir: desktopHome, env: {} });
    assert.ok(desktopConfig);
    fs.mkdirSync(path.dirname(desktopConfig), { recursive: true });
    fs.writeFileSync(desktopConfig, '{}');
    const desktopDefault = detectInstalledClients({ platform: 'darwin', homeDir: desktopHome, cwd: sharedCwd, env: {} });
    assert.deepEqual(desktopDefault.map((e) => ({ id: e.id, configPath: e.configPath, reason: e.reason })), [
      { id: 'claude', configPath: desktopConfig, reason: 'config_file' },
    ]);
    const desktopAlias = detectInstalledClients({ platform: 'darwin', homeDir: desktopHome, cwd: sharedCwd, env: {}, clientIds: ['claude-desktop'] });
    assert.equal(desktopAlias.length, 1);
    assert.equal(desktopAlias[0]?.configPath, desktopConfig);
    const desktopCliOnly = detectInstalledClients({ platform: 'darwin', homeDir: desktopHome, cwd: sharedCwd, env: {}, clientIds: ['claude-code'] });
    assert.deepEqual(desktopCliOnly, []);

    // 3. Symlinked ~/.claude.json on CLI-only machine refuses symlink.
    const realCli = path.join(externalDir, 'claude.json');
    fs.writeFileSync(realCli, '{}');
    fs.symlinkSync(realCli, path.join(symlinkCliHome, '.claude.json'));
    const symCli = detectInstalledClients({
      platform: 'linux',
      homeDir: symlinkCliHome,
      cwd: sharedCwd,
      env: {},
      clientIds: ['claude'],
      includeMissing: true,
    });
    assert.equal(symCli[0]?.installed, false);
    assert.equal(symCli[0]?.symlinkRefused, true);
    assert.equal(symCli[0]?.reason, 'symlink_refused');
    assert.equal(symCli[0]?.configPath, path.join(symlinkCliHome, '.claude.json'));

    // 3b. Empty Desktop dir or symlinked Desktop config must not hide a valid ~/.claude.json.
    const emptyDesktopCliHome = path.join(root, 'empty-desktop-and-cli');
    fs.mkdirSync(path.join(emptyDesktopCliHome, '.config', 'Claude'), { recursive: true });
    const emptyDesktopCliCfg = path.join(emptyDesktopCliHome, '.claude.json');
    fs.writeFileSync(emptyDesktopCliCfg, '{}');
    const emptyDesktopCliResult = detectInstalledClients({
      platform: 'linux',
      homeDir: emptyDesktopCliHome,
      cwd: sharedCwd,
      env: {},
    });
    assert.deepEqual(emptyDesktopCliResult.map((e) => ({ id: e.id, configPath: e.configPath, reason: e.reason })), [
      { id: 'claude', configPath: emptyDesktopCliCfg, reason: 'config_file' },
    ]);

    const symDesktopCliHome = path.join(root, 'sym-desktop-and-cli');
    fs.mkdirSync(path.join(symDesktopCliHome, '.config', 'Claude'), { recursive: true });
    fs.symlinkSync(realCli, path.join(symDesktopCliHome, '.config', 'Claude', 'claude_desktop_config.json'));
    const symDesktopCliCfg = path.join(symDesktopCliHome, '.claude.json');
    fs.writeFileSync(symDesktopCliCfg, '{}');
    const symDesktopCliResult = detectInstalledClients({
      platform: 'linux',
      homeDir: symDesktopCliHome,
      cwd: sharedCwd,
      env: {},
    });
    assert.deepEqual(symDesktopCliResult.map((e) => ({ id: e.id, configPath: e.configPath, reason: e.reason })), [
      { id: 'claude', configPath: symDesktopCliCfg, reason: 'config_file' },
    ]);

    // 3c. Symlinked Desktop config with missing ~/.claude.json still reports symlink_refused.
    const symDesktopOnlyHome = path.join(root, 'sym-desktop-only');
    fs.mkdirSync(path.join(symDesktopOnlyHome, '.config', 'Claude'), { recursive: true });
    fs.symlinkSync(realCli, path.join(symDesktopOnlyHome, '.config', 'Claude', 'claude_desktop_config.json'));
    const symDesktopOnlyResult = detectInstalledClients({
      platform: 'linux',
      homeDir: symDesktopOnlyHome,
      cwd: sharedCwd,
      env: {},
      clientIds: ['claude'],
      includeMissing: true,
    });
    assert.equal(symDesktopOnlyResult[0]?.symlinkRefused, true);
    assert.equal(symDesktopOnlyResult[0]?.reason, 'symlink_refused');
    assert.equal(
      symDesktopOnlyResult[0]?.configPath,
      path.join(symDesktopOnlyHome, '.config', 'Claude', 'claude_desktop_config.json'),
    );

    // 4. Shared parent dirs: Antigravity inside ~/.gemini does not falsely detect Gemini;
    //    plain .vscode/settings.json does not falsely detect GitHub Copilot.
    fs.mkdirSync(path.join(sharedHome, '.gemini', 'antigravity'), { recursive: true });
    fs.writeFileSync(path.join(sharedHome, '.gemini', 'antigravity', 'mcp_config.json'), '{}');
    fs.mkdirSync(path.join(sharedCwd, '.vscode'), { recursive: true });
    fs.writeFileSync(path.join(sharedCwd, '.vscode', 'settings.json'), '{}');

    const sharedInstalled = detectInstalledClients({ platform: 'linux', homeDir: sharedHome, cwd: sharedCwd, env: {} });
    assert.deepEqual(sharedInstalled.map((e) => e.id), ['antigravity']);

    const sharedAll = detectInstalledClients({
      platform: 'linux',
      homeDir: sharedHome,
      cwd: sharedCwd,
      env: {},
      clientIds: ['gemini', 'github-copilot', 'antigravity'],
      includeMissing: true,
    });
    const sharedById = new Map(sharedAll.map((e) => [e.id, e]));
    assert.equal(sharedById.get('gemini')?.installed, false);
    assert.equal(sharedById.get('gemini')?.configDirExists, true);
    assert.equal(sharedById.get('gemini')?.configExists, false);
    assert.equal(sharedById.get('gemini')?.reason, 'missing');
    assert.equal(sharedById.get('github-copilot')?.installed, false);
    assert.equal(sharedById.get('github-copilot')?.configDirExists, true);
    assert.equal(sharedById.get('github-copilot')?.configExists, false);
    assert.equal(sharedById.get('github-copilot')?.reason, 'missing');
    assert.equal(sharedById.get('antigravity')?.installed, true);
    assert.equal(sharedById.get('antigravity')?.reason, 'config_file');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('all 33 AI clients complete stdio round-trip or reject portal-only clients', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aac-connect-stdio-all33-'));
  try {
    let portalCount = 0;
    let fileCount = 0;

    for (const client of AI_CLIENTS) {
      const target = path.join(dir, `${client.id}.${client.configFormat}`);
      if (client.configFormat === 'portal') {
        portalCount += 1;
        assert.throws(() => writeClientConfig({
          filePath: target,
          clientId: client.id,
          slug: 'demo-srv',
          name: 'Demo Server',
          transport: 'stdio',
          stdioPackage: '@example/demo-mcp',
        }), TypeError);
        continue;
      }

      fileCount += 1;
      const recipe = renderClientRecipe(client.id, {
        slug: 'demo-srv',
        name: 'Demo Server',
        mcpUrl: 'https://demo.example.org/mcp',
        stdioPackage: '@example/demo-mcp',
      });
      assert.ok(recipe.stdioConfig, `Missing stdioConfig for ${client.id}`);

      const first = writeClientConfig({
        filePath: target,
        clientId: client.id,
        slug: 'demo-srv',
        name: 'Demo Server',
        transport: 'stdio',
        stdioPackage: '@example/demo-mcp',
      });
      assert.equal(first.changed, true);
      assert.equal(first.transport, 'stdio');
      assert.equal(first.mode, 0o600);
      assert.equal(fs.statSync(target).mode & 0o777, 0o600);

      const writtenText = fs.readFileSync(target, 'utf8');
      if (client.configFormat === 'json') {
        assert.deepEqual(JSON.parse(writtenText), JSON.parse(recipe.stdioConfig), `JSON stdio mismatch for ${client.id}`);
      } else if (client.configFormat === 'toml') {
        assert.equal(writtenText.trim(), recipe.stdioConfig.trim(), `TOML stdio mismatch for ${client.id}`);
      } else {
        const strippedMarkers = writtenText
          .split('\n')
          .filter((line) => !line.includes('# ai-application-connectors:'))
          .join('\n')
          .trim();
        assert.equal(strippedMarkers, recipe.stdioConfig.trim(), `YAML stdio mismatch for ${client.id}`);
      }

      // Idempotent repeat stdio write (including JSON array equality check).
      const noop = writeClientConfig({
        filePath: target,
        clientId: client.id,
        slug: 'demo-srv',
        name: 'Demo Server',
        transport: 'stdio',
        stdioPackage: '@example/demo-mcp',
      });
      assert.equal(noop.changed, false, `Expected idempotent stdio write for ${client.id}`);

      // Update package with backup.
      const updated = writeClientConfig({
        filePath: target,
        clientId: client.id,
        slug: 'demo-srv',
        name: 'Demo Server',
        transport: 'stdio',
        stdioPackage: '@example/demo-mcp-v2',
      });
      assert.equal(updated.changed, true);
      assert.ok(updated.backupPath && fs.existsSync(updated.backupPath));
      assert.equal(fs.statSync(updated.backupPath).mode & 0o777, 0o600);
      assert.ok(fs.readFileSync(target, 'utf8').includes('@example/demo-mcp-v2'));

      // Switch stdio -> streamable-http -> stdio cleanly.
      const toHttp = writeClientConfig({
        filePath: target,
        clientId: client.id,
        slug: 'demo-srv',
        name: 'Demo Server',
        mcpUrl: 'https://demo.example.org/mcp',
      });
      assert.equal(toHttp.changed, true);
      assert.equal(toHttp.transport, 'streamable-http');
      assert.equal(fs.readFileSync(target, 'utf8').includes('@example/demo-mcp-v2'), false);
      assert.ok(fs.readFileSync(target, 'utf8').includes('https://demo.example.org/mcp'));

      const backToStdio = writeClientConfig({
        filePath: target,
        clientId: client.id,
        slug: 'demo-srv',
        name: 'Demo Server',
        transport: 'stdio',
        stdioPackage: '@example/demo-mcp-v2',
      });
      assert.equal(backToStdio.changed, true);
      assert.equal(backToStdio.transport, 'stdio');
      assert.equal(fs.readFileSync(target, 'utf8').includes('https://demo.example.org/mcp'), false);
      assert.ok(fs.readFileSync(target, 'utf8').includes('@example/demo-mcp-v2'));

      // Clean remove.
      const removed = removeClientConfig({
        filePath: target,
        clientId: client.id,
        slug: 'demo-srv',
      });
      assert.equal(removed.changed, true);
      assert.equal(fs.readFileSync(target, 'utf8').includes('@example/demo-mcp-v2'), false);
    }

    assert.equal(portalCount, 10);
    assert.equal(fileCount, 23);

    // Format preservation for JSONC comments, Vibe empty array, and YAML 4-space + |+ block scalars.
    const jsoncPath = path.join(dir, 'vscode-stdio.json');
    fs.writeFileSync(jsoncPath, '// Keep header\n{\n  "servers": {\n    "keep": { "type": "http", "url": "https://keep.example.org/mcp" }\n  }\n}\n');
    writeClientConfig({
      filePath: jsoncPath,
      clientId: 'github-copilot',
      slug: 'local-srv',
      name: 'Local Srv',
      transport: 'stdio',
      stdioPackage: '@example/local',
    });
    const jsoncOut = fs.readFileSync(jsoncPath, 'utf8');
    assert.ok(jsoncOut.includes('// Keep header'));
    assert.ok(jsoncOut.includes('"type": "stdio"'));
    assert.ok(jsoncOut.includes('"https://keep.example.org/mcp"'));

    const vibePath = path.join(dir, 'vibe-stdio.toml');
    fs.writeFileSync(vibePath, 'active_model = "devstral"\nmcp_servers = []\n');
    writeClientConfig({
      filePath: vibePath,
      clientId: 'mistral-vibe',
      slug: 'local-srv',
      name: 'Local Srv',
      transport: 'stdio',
      stdioPackage: '@example/local',
    });
    const vibeOut = fs.readFileSync(vibePath, 'utf8');
    assert.ok(vibeOut.includes('active_model = "devstral"'));
    assert.equal(vibeOut.includes('mcp_servers = []'), false);
    assert.ok(vibeOut.includes('transport = "stdio"'));
    assert.ok(vibeOut.includes('args = ["-y", "@example/local"]'));

    const yamlPath = path.join(dir, 'hermes-stdio.yaml');
    const yamlInitial = 'mcp_servers:\n    keep_four:\n        url: "https://keep.example.org/mcp"\n    unmarked-stdio:\n        command: npx\n        args:\n            - "-y"\n            - "@example/old"\nprompt: |+\n  Keep blank\n\n';
    fs.writeFileSync(yamlPath, yamlInitial);
    writeClientConfig({
      filePath: yamlPath,
      clientId: 'hermes',
      slug: 'local-srv',
      name: 'Local Srv',
      transport: 'stdio',
      stdioPackage: '@example/local',
    });
    const yamlOut = fs.readFileSync(yamlPath, 'utf8');
    assert.ok(yamlOut.includes('    keep_four:'));
    assert.ok(yamlOut.includes('    local-srv:\n      command: npx\n      args:\n        - "-y"\n        - "@example/local"'));
    assert.ok(yamlOut.endsWith('prompt: |+\n  Keep blank\n\n'));
    removeClientConfig({ filePath: yamlPath, clientId: 'hermes', slug: 'unmarked-stdio' });
    const yamlAfterRm = fs.readFileSync(yamlPath, 'utf8');
    assert.equal(yamlAfterRm.includes('unmarked-stdio'), false);
    assert.equal(yamlAfterRm.includes('@example/old'), false);
    assert.ok(yamlAfterRm.includes('    local-srv:'));
    assert.ok(yamlAfterRm.endsWith('prompt: |+\n  Keep blank\n\n'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('writeClientConfig and removeClientConfig dryRun previews make zero disk mutations', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aac-connect-dryrun-'));
  try {
    // 1. Non-existent nested path creates neither parent dir nor file.
    const nestedPath = path.join(dir, 'does-not-exist', 'nested', 'mcp.json');
    const createPreview = writeClientConfig({
      filePath: nestedPath,
      clientId: 'claude',
      slug: 'demo-srv',
      name: 'Demo Server',
      transport: 'stdio',
      stdioPackage: '@example/demo',
      dryRun: true,
    });
    assert.equal(createPreview.changed, true);
    assert.equal(createPreview.backupPath, null);
    assert.equal(createPreview.transport, 'stdio');
    assert.deepEqual(JSON.parse(createPreview.preview), {
      mcpServers: { 'demo-srv': { command: 'npx', args: ['-y', '@example/demo'] } },
    });
    assert.equal(fs.existsSync(path.join(dir, 'does-not-exist')), false);

    // removeClientConfig dryRun on missing file.
    const removeMissing = removeClientConfig({
      filePath: nestedPath,
      clientId: 'claude',
      slug: 'demo-srv',
      dryRun: true,
    });
    assert.equal(removeMissing.changed, false);
    assert.equal(removeMissing.backupPath, null);
    assert.equal(removeMissing.preview, null);

    // 2. Existing 0o644 file stays untouched (content, mode, and zero backups) across change and no-op dry runs.
    const existingPath = path.join(dir, 'existing.json');
    const initial = JSON.stringify({ mcpServers: { keep: { url: 'https://keep.example.org/mcp' } } }, null, 2) + '\n';
    fs.writeFileSync(existingPath, initial, { mode: 0o644 });
    fs.chmodSync(existingPath, 0o644);

    const writePreview = writeClientConfig({
      filePath: existingPath,
      clientId: 'claude',
      slug: 'demo-srv',
      name: 'Demo Server',
      transport: 'stdio',
      stdioPackage: '@example/demo',
      dryRun: true,
    });
    assert.equal(writePreview.changed, true);
    assert.equal(writePreview.backupPath, null);
    assert.equal(fs.readFileSync(existingPath, 'utf8'), initial);
    assert.equal(fs.statSync(existingPath).mode & 0o777, 0o644);
    assert.equal(fs.readdirSync(dir).filter((f) => f.includes('.bak.')).length, 0);

    // Apply write, widen mode to 0644, verify no-op dry run does not chmod or back up.
    writeClientConfig({
      filePath: existingPath,
      clientId: 'claude',
      slug: 'demo-srv',
      name: 'Demo Server',
      transport: 'stdio',
      stdioPackage: '@example/demo',
      backup: false,
    });
    const afterRealWrite = fs.readFileSync(existingPath, 'utf8');
    fs.chmodSync(existingPath, 0o644);

    const noopPreview = writeClientConfig({
      filePath: existingPath,
      clientId: 'claude',
      slug: 'demo-srv',
      name: 'Demo Server',
      transport: 'stdio',
      stdioPackage: '@example/demo',
      dryRun: true,
    });
    assert.equal(noopPreview.changed, false);
    assert.equal(noopPreview.backupPath, null);
    assert.equal(noopPreview.preview, afterRealWrite);
    assert.equal(fs.statSync(existingPath).mode & 0o777, 0o644);
    assert.equal(fs.readdirSync(dir).filter((f) => f.includes('.bak.')).length, 0);

    const removePreview = removeClientConfig({
      filePath: existingPath,
      clientId: 'claude',
      slug: 'demo-srv',
      dryRun: true,
    });
    assert.equal(removePreview.changed, true);
    assert.equal(removePreview.backupPath, null);
    assert.equal(removePreview.preview.includes('demo-srv'), false);
    assert.equal(removePreview.preview.includes('keep'), true);
    assert.equal(fs.readFileSync(existingPath, 'utf8'), afterRealWrite);
    assert.equal(fs.readdirSync(dir).filter((f) => f.includes('.bak.')).length, 0);

    const removeNoopPreview = removeClientConfig({
      filePath: existingPath,
      clientId: 'claude',
      slug: 'not-present',
      dryRun: true,
    });
    assert.equal(removeNoopPreview.changed, false);
    assert.equal(removeNoopPreview.backupPath, null);
    assert.equal(removeNoopPreview.preview, afterRealWrite);

    // 3. Symlink refusal still applies during dryRun.
    if (process.platform !== 'win32') {
      const linkPath = path.join(dir, 'link.json');
      fs.symlinkSync(existingPath, linkPath);
      assert.throws(
        () => writeClientConfig({
          filePath: linkPath,
          clientId: 'claude',
          slug: 'demo-srv',
          name: 'Demo Server',
          transport: 'stdio',
          stdioPackage: '@example/demo',
          dryRun: true,
        }),
        /symbolic link/,
      );
      assert.throws(
        () => removeClientConfig({
          filePath: linkPath,
          clientId: 'claude',
          slug: 'demo-srv',
          dryRun: true,
        }),
        /symbolic link/,
      );
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('connect/writer.mjs and connect/cli.mjs never import child_process or spawn npx', () => {
  for (const rel of ['./writer.mjs', './cli.mjs']) {
    const source = fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
    assert.equal(source.includes('child_process'), false, `${rel} must not reference child_process`);
    assert.equal(/\b(?:spawn|spawnSync|exec|execSync|execFile|execFileSync)\s*\(/.test(source), false, `${rel} must not invoke process spawners`);
  }
});

test('parseConnectCli and runConnectCli handle list, connect, disconnect, help, and error cases', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aac-connect-cli-'));
  const homeDir = path.join(dir, 'home');
  const cwd = path.join(dir, 'cwd');
  const xdgConfig = path.join(dir, 'xdg-config');
  const xdgData = path.join(dir, 'xdg-data');
  for (const d of [homeDir, cwd, xdgConfig, xdgData]) {
    fs.mkdirSync(d, { recursive: true });
  }

  const runtimeOpts = {
    platform: process.platform === 'win32' ? 'win32' : (process.platform === 'darwin' ? 'darwin' : 'linux'),
    homeDir,
    cwd,
    env: { XDG_CONFIG_HOME: xdgConfig, XDG_DATA_HOME: xdgData },
  };

  try {
    // Parse checks (including --flag=value).
    assert.equal(parseConnectCli(['--help']).command, 'help');
    assert.equal(parseConnectCli(['list', '--installed']).installed, true);
    const parsedConnect = parseConnectCli([
      'connect',
      '--client=claude-code',
      '--slug', 'demo-srv',
      '--name', 'Demo Server',
      '--stdio=@example/demo',
      '--dry-run',
      '--no-backup',
    ]);
    assert.deepEqual(parsedConnect, {
      command: 'connect',
      clientId: 'claude-code',
      slug: 'demo-srv',
      name: 'Demo Server',
      transport: 'stdio',
      mcpUrl: null,
      stdioPackage: '@example/demo',
      filePath: null,
      dryRun: true,
      backup: false,
      quiet: false,
    });

    // Error paths.
    assert.throws(() => parseConnectCli([]), /Missing command/);
    assert.throws(() => parseConnectCli(['bogus']), /Unknown command/);
    assert.throws(() => parseConnectCli(['list', '--bogus']), /Unknown flag/);
    assert.throws(() => parseConnectCli(['connect', '--client', 'claude', '--slug', 'a', '--name', 'A']), /--url.*--stdio/);
    assert.throws(() => parseConnectCli(['connect', '--client', 'claude', '--slug', 'a', '--name', 'A', '--url', 'https://a.example/mcp', '--stdio', '@a/b']), /not both/);
    assert.throws(() => parseConnectCli(['connect', '--client', 'claude', '--slug', 'a', '--name', 'A', '--url']), /Missing value/);
    assert.throws(() => parseConnectCli(['connect', '--client=claude', '--slug=a', '--name=A', '--url=']), /Missing value/);
    assert.throws(() => parseConnectCli(['connect', '--client', 'claude', '--slug', 'a', '--name', 'A', '--url', 'https://a.example/mcp', '--file', '   ']), /Missing value/);
    assert.throws(() => parseConnectCli(['connect', '--client', 'claude', '--client', 'gemini', '--slug', 'a', '--name', 'A', '--url', 'https://a.example/mcp']), /Duplicate --client/);
    assert.throws(() => parseConnectCli(['disconnect', '--client', 'claude', '--slug', 'a', '--slug', 'b']), /Duplicate --slug/);
    assert.throws(() => parseConnectCli(['disconnect', '--client', 'claude']), /--slug/);
    assert.throws(() => runConnectCli(['connect', '--client', 'boodlebox', '--slug', 'demo', '--name', 'Demo', '--url', 'https://demo.example.org/mcp'], runtimeOpts), /portal/);
    assert.throws(() => runConnectCli(['disconnect', '--client', 'm365-copilot', '--slug', 'demo'], runtimeOpts), /portal/);

    // Help & list.
    assert.equal(runConnectCli(['--help']).command, 'help');
    const allList = runConnectCli(['list'], runtimeOpts);
    assert.equal(allList.count, 33);
    assert.equal(allList.clients.filter((c) => c.writable).length, 23);
    assert.equal(runConnectCli(['list', '--installed'], runtimeOpts).count, 0);

    // Default OS path resolution including claude-code alias (~/.claude.json).
    const claudeCodePath = resolveClientConfigPath('claude-code', runtimeOpts);
    assert.ok(claudeCodePath);
    const dryRes = runConnectCli([
      'connect', '--client', 'claude-code', '--slug', 'demo-srv', '--name', 'Demo Server',
      '--stdio', '@example/demo', '--dry-run',
    ], runtimeOpts);
    assert.equal(dryRes.changed, true);
    assert.equal(dryRes.filePath, claudeCodePath);
    assert.equal(fs.existsSync(claudeCodePath), false);

    const writeRes = runConnectCli([
      'connect', '--client', 'claude-code', '--slug', 'demo-srv', '--name', 'Demo Server',
      '--stdio', '@example/demo',
    ], runtimeOpts);
    assert.equal(writeRes.changed, true);
    assert.equal(writeRes.clientId, 'claude');
    assert.equal(writeRes.filePath, claudeCodePath);
    assert.equal(fs.existsSync(claudeCodePath), true);

    const installedAfter = runConnectCli(['list', '--installed'], runtimeOpts);
    assert.deepEqual(installedAfter.clients.map((c) => c.id), ['claude']);
    assert.equal(installedAfter.clients[0]?.configPath, claudeCodePath);

    // Reusing the canonical id returned by `list --installed` targets ~/.claude.json, not Desktop.
    const claudeDesktopPath = resolveClientConfigPath('claude-desktop', runtimeOpts);
    assert.ok(claudeDesktopPath);
    const canonicalConnect = runConnectCli([
      'connect', '--client', installedAfter.clients[0].id, '--slug', 'via-list', '--name', 'Via List',
      '--stdio', '@example/via-list',
    ], runtimeOpts);
    assert.equal(canonicalConnect.changed, true);
    assert.equal(canonicalConnect.filePath, claudeCodePath);
    assert.equal(fs.existsSync(claudeDesktopPath), false);
    assert.deepEqual(
      JSON.parse(fs.readFileSync(claudeCodePath, 'utf8')).mcpServers['via-list'],
      { command: 'npx', args: ['-y', '@example/via-list'] },
    );
    const canonicalDisconnect = runConnectCli([
      'disconnect', '--client', installedAfter.clients[0].id, '--slug', 'via-list',
    ], runtimeOpts);
    assert.equal(canonicalDisconnect.changed, true);
    assert.equal(canonicalDisconnect.filePath, claudeCodePath);
    assert.equal(Object.hasOwn(JSON.parse(fs.readFileSync(claudeCodePath, 'utf8')).mcpServers, 'via-list'), false);

    // Explicit --client claude-desktop still targets Desktop config directly.
    const desktopDry = runConnectCli([
      'connect', '--client', 'claude-desktop', '--slug', 'desktop-srv', '--name', 'Desktop Srv',
      '--stdio', '@example/desktop', '--dry-run',
    ], runtimeOpts);
    assert.equal(desktopDry.filePath, claudeDesktopPath);

    const rmRes = runConnectCli(['disconnect', '--client', 'claude-code', '--slug', 'demo-srv'], runtimeOpts);
    assert.equal(rmRes.changed, true);
    assert.equal(rmRes.filePath, claudeCodePath);
    assert.equal(Object.hasOwn(JSON.parse(fs.readFileSync(claudeCodePath, 'utf8')).mcpServers, 'demo-srv'), false);

    // Explicit --file override with remote --url and --no-backup.
    const explicitFile = path.join(dir, 'custom.json');
    const urlRes = runConnectCli([
      'connect', '--client', 'gemini', '--slug', 'remote-srv', '--name', 'Remote Server',
      '--url', 'https://remote.example.org/mcp', '--file', explicitFile, '--no-backup',
    ], runtimeOpts);
    assert.equal(urlRes.changed, true);
    assert.equal(urlRes.transport, 'streamable-http');
    assert.equal(urlRes.remoteConfigKind, 'geminiHttpUrl');
    assert.equal(urlRes.backupPath, null);
    assert.deepEqual(JSON.parse(fs.readFileSync(explicitFile, 'utf8')), {
      mcpServers: { 'remote-srv': { httpUrl: 'https://remote.example.org/mcp' } },
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('connect/cli.mjs executes directly through a symlink like npm .bin', () => {
  if (process.platform === 'win32') return;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aac-connect-bin-'));
  const homeDir = path.join(dir, 'home');
  const xdgConfig = path.join(dir, 'xdg-config');
  const xdgData = path.join(dir, 'xdg-data');
  const cwd = path.join(dir, 'cwd');
  for (const d of [homeDir, xdgConfig, xdgData, cwd]) {
    fs.mkdirSync(d, { recursive: true });
  }

  try {
    const cliTarget = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'cli.mjs');
    const symlinkBin = path.join(dir, 'ai-connectors-connect');
    fs.symlinkSync(cliTarget, symlinkBin);

    const env = {
      PATH: process.env.PATH,
      HOME: homeDir,
      XDG_CONFIG_HOME: xdgConfig,
      XDG_DATA_HOME: xdgData,
    };

    const helpRun = spawnSync(symlinkBin, ['--help'], { cwd, env, encoding: 'utf8' });
    assert.equal(helpRun.status, 0, helpRun.stderr);
    assert.match(helpRun.stdout, /ai-connectors-connect/);

    const listStdout = execFileSync(symlinkBin, ['list'], { cwd, env, encoding: 'utf8' });
    assert.equal(JSON.parse(listStdout).count, 33);

    const targetFile = path.join(dir, 'hermes.yaml');
    const dryStdout = execFileSync(
      symlinkBin,
      ['connect', '--client', 'hermes', '--slug', 'demo-srv', '--name', 'Demo', '--stdio', '@example/demo', '--file', targetFile, '--dry-run'],
      { cwd, env, encoding: 'utf8' },
    );
    assert.equal(JSON.parse(dryStdout).changed, true);
    assert.equal(fs.existsSync(targetFile), false);

    const connectStdout = execFileSync(
      symlinkBin,
      ['connect', '--client', 'hermes', '--slug', 'demo-srv', '--name', 'Demo', '--stdio', '@example/demo', '--file', targetFile],
      { cwd, env, encoding: 'utf8' },
    );
    assert.equal(JSON.parse(connectStdout).changed, true);
    assert.equal(fs.statSync(targetFile).mode & 0o777, 0o600);

    const disconnectStdout = execFileSync(
      symlinkBin,
      ['disconnect', '--client', 'hermes', '--slug', 'demo-srv', '--file', targetFile],
      { cwd, env, encoding: 'utf8' },
    );
    assert.equal(JSON.parse(disconnectStdout).changed, true);

    const badRun = spawnSync(symlinkBin, [], { cwd, env, encoding: 'utf8' });
    assert.equal(badRun.status, 2);
    assert.match(badRun.stderr, /Missing command/);

    const portalRun = spawnSync(
      symlinkBin,
      ['connect', '--client', 'boodlebox', '--slug', 'demo', '--name', 'Demo', '--url', 'https://demo.example.org/mcp'],
      { cwd, env, encoding: 'utf8' },
    );
    assert.equal(portalRun.status, 2);
    assert.match(portalRun.stderr, /portal/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('claude-code and jan emit type: http for remote Streamable HTTP while claude-desktop keeps url-only (#49)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aac-http-type-'));
  const homeDir = path.join(dir, 'home');
  const xdgConfig = path.join(dir, 'xdg-config');
  const xdgData = path.join(dir, 'xdg-data');
  const cwd = path.join(dir, 'cwd');
  for (const d of [homeDir, xdgConfig, xdgData, cwd]) {
    fs.mkdirSync(d, { recursive: true });
  }
  const runtimeOpts = {
    platform: process.platform === 'win32' ? 'win32' : (process.platform === 'darwin' ? 'darwin' : 'linux'),
    homeDir,
    cwd,
    env: { XDG_CONFIG_HOME: xdgConfig, XDG_DATA_HOME: xdgData },
  };
  const mcpUrl = 'https://remote.example.org/mcp';

  try {
    // Direct writer calls preserve claude-code variant vs claude/claude-desktop.
    const claudeCodeFile = path.join(dir, 'claude-code.json');
    const claudeCodeWrite = writeClientConfig({
      filePath: claudeCodeFile,
      clientId: 'CLAUDE-CODE',
      slug: 'demo-srv',
      name: 'Demo Server',
      mcpUrl,
    });
    assert.equal(claudeCodeWrite.remoteConfigKind, 'mcpServersHttp');
    assert.deepEqual(JSON.parse(fs.readFileSync(claudeCodeFile, 'utf8')), {
      mcpServers: { 'demo-srv': { type: 'http', url: mcpUrl } },
    });

    const claudeFile = path.join(dir, 'claude.json');
    const claudeWrite = writeClientConfig({
      filePath: claudeFile,
      clientId: 'claude',
      slug: 'demo-srv',
      name: 'Demo Server',
      mcpUrl,
    });
    assert.equal(claudeWrite.remoteConfigKind, 'mcpServers');
    assert.deepEqual(JSON.parse(fs.readFileSync(claudeFile, 'utf8')), {
      mcpServers: { 'demo-srv': { url: mcpUrl } },
    });

    const desktopFile = path.join(dir, 'claude-desktop.json');
    const desktopWrite = writeClientConfig({
      filePath: desktopFile,
      clientId: 'claude-desktop',
      slug: 'demo-srv',
      name: 'Demo Server',
      mcpUrl,
    });
    assert.equal(desktopWrite.remoteConfigKind, 'mcpServers');
    assert.deepEqual(JSON.parse(fs.readFileSync(desktopFile, 'utf8')), {
      mcpServers: { 'demo-srv': { url: mcpUrl } },
    });

    const janFile = path.join(dir, 'jan.json');
    const janWrite = writeClientConfig({
      filePath: janFile,
      clientId: 'jan',
      slug: 'demo-srv',
      name: 'Demo Server',
      mcpUrl,
    });
    assert.equal(janWrite.remoteConfigKind, 'mcpServersHttp');
    assert.deepEqual(JSON.parse(fs.readFileSync(janFile, 'utf8')), {
      mcpServers: { 'demo-srv': { type: 'http', url: mcpUrl } },
    });

    // CLI dry-run assertions for claude-code, jan, and claude-desktop.
    const cliClaudeCodeDry = runConnectCli([
      'connect', '--client', 'claude-code', '--slug', 'demo-srv', '--name', 'Demo Server',
      '--url', mcpUrl, '--dry-run',
    ], runtimeOpts);
    assert.equal(cliClaudeCodeDry.clientId, 'claude');
    assert.equal(cliClaudeCodeDry.remoteConfigKind, 'mcpServersHttp');
    assert.equal(cliClaudeCodeDry.filePath, resolveClientConfigPath('claude-code', runtimeOpts));
    assert.deepEqual(JSON.parse(cliClaudeCodeDry.preview), {
      mcpServers: { 'demo-srv': { type: 'http', url: mcpUrl } },
    });

    const explicitFile = path.join(dir, 'explicit-claude-code.json');
    const cliClaudeCodeExplicit = runConnectCli([
      'connect', '--client', 'claude-code', '--slug', 'demo-srv', '--name', 'Demo Server',
      '--url', mcpUrl, '--file', explicitFile, '--dry-run',
    ], runtimeOpts);
    assert.equal(cliClaudeCodeExplicit.remoteConfigKind, 'mcpServersHttp');
    assert.deepEqual(JSON.parse(cliClaudeCodeExplicit.preview), {
      mcpServers: { 'demo-srv': { type: 'http', url: mcpUrl } },
    });

    const cliJanDry = runConnectCli([
      'connect', '--client', 'jan', '--slug', 'demo-srv', '--name', 'Demo Server',
      '--url', mcpUrl, '--dry-run',
    ], runtimeOpts);
    assert.equal(cliJanDry.clientId, 'jan');
    assert.equal(cliJanDry.remoteConfigKind, 'mcpServersHttp');
    assert.deepEqual(JSON.parse(cliJanDry.preview), {
      mcpServers: { 'demo-srv': { type: 'http', url: mcpUrl } },
    });

    const cliDesktopDry = runConnectCli([
      'connect', '--client', 'claude-desktop', '--slug', 'demo-srv', '--name', 'Demo Server',
      '--url', mcpUrl, '--dry-run',
    ], runtimeOpts);
    assert.equal(cliDesktopDry.remoteConfigKind, 'mcpServers');
    assert.deepEqual(JSON.parse(cliDesktopDry.preview), {
      mcpServers: { 'demo-srv': { url: mcpUrl } },
    });

    // Canonical --client claude on a Claude-Code-only machine emits type: http.
    const claudeCodeDefaultPath = resolveClientConfigPath('claude-code', runtimeOpts);
    assert.ok(claudeCodeDefaultPath);
    fs.writeFileSync(claudeCodeDefaultPath, '{}');
    const cliCanonicalOnCodeOnly = runConnectCli([
      'connect', '--client', 'claude', '--slug', 'demo-srv', '--name', 'Demo Server',
      '--url', mcpUrl, '--dry-run',
    ], runtimeOpts);
    assert.equal(cliCanonicalOnCodeOnly.filePath, claudeCodeDefaultPath);
    assert.equal(cliCanonicalOnCodeOnly.remoteConfigKind, 'mcpServersHttp');
    assert.deepEqual(JSON.parse(cliCanonicalOnCodeOnly.preview), {
      mcpServers: { 'demo-srv': { type: 'http', url: mcpUrl } },
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('kilo resolves default kilo.jsonc with kilo.json fallback and symlink safety (#50)', () => {
  if (process.platform === 'win32') return;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aac-kilo-fallback-'));
  const platform = process.platform === 'darwin' ? 'darwin' : 'linux';
  const mcpUrl = 'https://kilo.example.org/mcp';

  const makeCase = (name) => {
    const homeDir = path.join(root, name, 'home');
    const xdgConfig = path.join(root, name, 'xdg-config');
    const cwd = path.join(root, name, 'cwd');
    const kiloDir = platform === 'darwin'
      ? path.join(homeDir, '.config', 'kilo')
      : path.join(xdgConfig, 'kilo');
    for (const d of [homeDir, xdgConfig, cwd, kiloDir]) {
      fs.mkdirSync(d, { recursive: true });
    }
    return {
      kiloDir,
      jsoncPath: path.join(kiloDir, 'kilo.jsonc'),
      jsonPath: path.join(kiloDir, 'kilo.json'),
      opts: { platform, homeDir, cwd, env: { XDG_CONFIG_HOME: xdgConfig } },
    };
  };

  try {
    // 1. Neither file present -> defaults to kilo.jsonc.
    const neither = makeCase('neither');
    assert.equal(resolveClientConfigPath('kilo', neither.opts), neither.jsoncPath);
    const neitherDry = runConnectCli([
      'connect', '--client', 'kilo', '--slug', 'demo-srv', '--name', 'Demo',
      '--url', mcpUrl, '--dry-run',
    ], neither.opts);
    assert.equal(neitherDry.filePath, neither.jsoncPath);

    // 2. kilo.jsonc alone (with JSONC comment) -> targets kilo.jsonc and preserves comment.
    const jsoncOnly = makeCase('jsonc-only');
    fs.writeFileSync(jsoncOnly.jsoncPath, '// Kilo default comment\n{\n  "mcp": {}\n}\n');
    assert.equal(resolveClientConfigPath('kilo', jsoncOnly.opts), jsoncOnly.jsoncPath);
    const [jsoncDetected] = detectInstalledClients({ ...jsoncOnly.opts, clientIds: ['kilo'], includeMissing: true });
    assert.equal(jsoncDetected?.installed, true);
    assert.equal(jsoncDetected?.configPath, jsoncOnly.jsoncPath);
    assert.equal(jsoncDetected?.reason, 'config_file');
    const jsoncConnect = runConnectCli([
      'connect', '--client', 'kilo', '--slug', 'demo-srv', '--name', 'Demo',
      '--url', mcpUrl, '--no-backup',
    ], jsoncOnly.opts);
    assert.equal(jsoncConnect.filePath, jsoncOnly.jsoncPath);
    const jsoncAfter = fs.readFileSync(jsoncOnly.jsoncPath, 'utf8');
    assert.ok(jsoncAfter.includes('// Kilo default comment'));
    assert.ok(jsoncAfter.includes(mcpUrl));
    const jsoncRm = runConnectCli(['disconnect', '--client', 'kilo', '--slug', 'demo-srv', '--no-backup'], jsoncOnly.opts);
    assert.equal(jsoncRm.filePath, jsoncOnly.jsoncPath);
    assert.equal(fs.readFileSync(jsoncOnly.jsoncPath, 'utf8').includes(mcpUrl), false);

    // 3. kilo.json alone -> falls back to kilo.json for kilo and aliases.
    const jsonOnly = makeCase('json-only');
    fs.writeFileSync(jsonOnly.jsonPath, JSON.stringify({ mcp: { existing: { type: 'remote', url: 'https://keep.example.org/mcp' } } }, null, 2));
    assert.equal(resolveClientConfigPath('kilo', jsonOnly.opts), jsonOnly.jsonPath);
    assert.equal(resolveClientConfigPath('kilo-code', jsonOnly.opts), jsonOnly.jsonPath);
    const [jsonDetected] = detectInstalledClients({ ...jsonOnly.opts, clientIds: ['kilo'], includeMissing: true });
    assert.equal(jsonDetected?.installed, true);
    assert.equal(jsonDetected?.configPath, jsonOnly.jsonPath);
    assert.equal(jsonDetected?.reason, 'config_file');
    const jsonConnect = runConnectCli([
      'connect', '--client', 'kilo', '--slug', 'demo-srv', '--name', 'Demo',
      '--url', mcpUrl, '--no-backup',
    ], jsonOnly.opts);
    assert.equal(jsonConnect.filePath, jsonOnly.jsonPath);
    assert.equal(JSON.parse(fs.readFileSync(jsonOnly.jsonPath, 'utf8')).mcp['demo-srv'].url, mcpUrl);
    const jsonRm = runConnectCli(['disconnect', '--client', 'kilo', '--slug', 'demo-srv', '--no-backup'], jsonOnly.opts);
    assert.equal(jsonRm.filePath, jsonOnly.jsonPath);
    assert.equal(Object.hasOwn(JSON.parse(fs.readFileSync(jsonOnly.jsonPath, 'utf8')).mcp, 'demo-srv'), false);

    // 4. Both present -> prefers kilo.jsonc and leaves kilo.json untouched.
    const both = makeCase('both');
    const jsonInitial = JSON.stringify({ mcp: { legacy: { type: 'remote', url: 'https://legacy.example.org/mcp' } } }, null, 2);
    fs.writeFileSync(both.jsonPath, jsonInitial);
    fs.writeFileSync(both.jsoncPath, JSON.stringify({ mcp: {} }, null, 2));
    assert.equal(resolveClientConfigPath('kilo', both.opts), both.jsoncPath);
    const [bothDetected] = detectInstalledClients({ ...both.opts, clientIds: ['kilo'], includeMissing: true });
    assert.equal(bothDetected?.configPath, both.jsoncPath);
    const bothConnect = runConnectCli([
      'connect', '--client', 'kilo', '--slug', 'demo-srv', '--name', 'Demo',
      '--url', mcpUrl, '--no-backup',
    ], both.opts);
    assert.equal(bothConnect.filePath, both.jsoncPath);
    assert.equal(fs.readFileSync(both.jsonPath, 'utf8'), jsonInitial);
    assert.equal(JSON.parse(fs.readFileSync(both.jsoncPath, 'utf8')).mcp['demo-srv'].url, mcpUrl);
    const bothRm = runConnectCli(['disconnect', '--client', 'kilo', '--slug', 'demo-srv', '--no-backup'], both.opts);
    assert.equal(bothRm.filePath, both.jsoncPath);
    assert.equal(fs.readFileSync(both.jsonPath, 'utf8'), jsonInitial);
    assert.equal(Object.hasOwn(JSON.parse(fs.readFileSync(both.jsoncPath, 'utf8')).mcp, 'demo-srv'), false);

    // 5. Symlinked kilo.jsonc (even when kilo.json exists) reports symlink_refused.
    const symJsonc = makeCase('sym-jsonc');
    const targetFile = path.join(root, 'target.json');
    fs.writeFileSync(targetFile, '{}');
    fs.writeFileSync(symJsonc.jsonPath, '{}');
    fs.symlinkSync(targetFile, symJsonc.jsoncPath);
    assert.equal(resolveClientConfigPath('kilo', symJsonc.opts), symJsonc.jsoncPath);
    const [symJsoncDetected] = detectInstalledClients({ ...symJsonc.opts, clientIds: ['kilo'], includeMissing: true });
    assert.equal(symJsoncDetected?.installed, false);
    assert.equal(symJsoncDetected?.symlinkRefused, true);
    assert.equal(symJsoncDetected?.reason, 'symlink_refused');
    assert.equal(symJsoncDetected?.configPath, symJsonc.jsoncPath);

    // 6. Missing kilo.jsonc + symlinked kilo.json reports symlink_refused.
    const symJson = makeCase('sym-json');
    fs.symlinkSync(targetFile, symJson.jsonPath);
    assert.equal(resolveClientConfigPath('kilo', symJson.opts), symJson.jsonPath);
    const [symJsonDetected] = detectInstalledClients({ ...symJson.opts, clientIds: ['kilo'], includeMissing: true });
    assert.equal(symJsonDetected?.installed, false);
    assert.equal(symJsonDetected?.symlinkRefused, true);
    assert.equal(symJsonDetected?.reason, 'symlink_refused');
    assert.equal(symJsonDetected?.configPath, symJson.jsonPath);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('detectInstalledClients and CLI deduplicate shared Codex TOML path when scanning openai and codex', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aac-codex-dedupe-'));
  const homeDir = path.join(dir, 'home');
  const cwd = path.join(dir, 'cwd');
  const xdgConfig = path.join(dir, 'xdg-config');
  const xdgData = path.join(dir, 'xdg-data');
  for (const d of [homeDir, cwd, xdgConfig, xdgData]) {
    fs.mkdirSync(d, { recursive: true });
  }
  const codexFile = path.join(homeDir, '.codex', 'config.toml');
  fs.mkdirSync(path.dirname(codexFile), { recursive: true });
  fs.writeFileSync(codexFile, '# existing codex config\n');

  try {
    const env = { XDG_CONFIG_HOME: xdgConfig, XDG_DATA_HOME: xdgData };
    const detected = detectInstalledClients({ platform: 'linux', homeDir, cwd, env });
    assert.deepEqual(detected.map((e) => e.id), ['codex']);

    const cliInstalled = runConnectCli(['list', '--installed'], { platform: 'linux', homeDir, cwd, env });
    assert.deepEqual(cliInstalled.clients.map((c) => c.id), ['codex']);

    // Explicit legacy openai lookup and direct write still target the Codex TOML file.
    const explicitOpenai = detectInstalledClients({
      platform: 'linux',
      homeDir,
      cwd,
      env,
      clientIds: ['openai'],
      includeMissing: true,
    });
    assert.equal(explicitOpenai.length, 1);
    assert.equal(explicitOpenai[0]?.id, 'openai');
    assert.equal(explicitOpenai[0]?.installed, true);
    assert.equal(explicitOpenai[0]?.reason, 'config_file');
    assert.equal(explicitOpenai[0]?.configPath, codexFile);

    const written = writeClientConfig({
      filePath: codexFile,
      clientId: 'openai',
      slug: 'legacy-srv',
      name: 'Legacy Server',
      mcpUrl: 'https://legacy.example.org/mcp',
    });
    assert.equal(written.changed, true);

    // Symlinked Codex TOML is still refused on explicit legacy openai lookup.
    const symDir = path.join(dir, 'sym-home');
    const symCodex = path.join(symDir, '.codex', 'config.toml');
    fs.mkdirSync(path.dirname(symCodex), { recursive: true });
    fs.symlinkSync(codexFile, symCodex);
    const symOpenai = detectInstalledClients({
      platform: 'linux',
      homeDir: symDir,
      cwd,
      env,
      clientIds: ['openai'],
      includeMissing: true,
    });
    assert.equal(symOpenai[0]?.installed, false);
    assert.equal(symOpenai[0]?.symlinkRefused, true);
    assert.equal(symOpenai[0]?.reason, 'symlink_refused');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
