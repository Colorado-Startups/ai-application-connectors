// SPDX-License-Identifier: Apache-2.0

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { AI_CLIENTS } from '../registry/index.mjs';
import { removeClientConfig, writeClientConfig } from './index.mjs';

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

test('all 23 AI clients complete round-trip or reject portal-only clients', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aac-connect-all23-'));
  try {
    assert.equal(AI_CLIENTS.length, 23);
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

    assert.equal(portalCount, 2);
    assert.equal(fileCount, 21);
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

test('writeClientConfig rejects non-empty stdioPackage without modifying disk', () => {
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
