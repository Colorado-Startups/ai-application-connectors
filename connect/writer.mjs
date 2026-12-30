// SPDX-License-Identifier: Apache-2.0
// Atomic mode 0600 local MCP config-file writer for Linux desktop builds and CLI helpers.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getClient, renderClientRecipe } from '../registry/index.mjs';

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const SLUG_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const PACKAGE_RE = /^(?:@[a-z0-9._-]+\/)?[a-z0-9][a-z0-9._-]*$/;
const VALID_TRANSPORTS = new Set(['streamable-http', 'stdio']);
const DARWIN_SYSTEM_SYMLINKS = new Set(['/var', '/tmp', '/etc']);

const JSON_KINDS = Object.freeze({
  mcpServers: { path: ['mcpServers'], rootKey: 'mcpServers', mode: 'url' },
  mcpServersHttp: { path: ['mcpServers'], rootKey: 'mcpServers', mode: 'http' },
  geminiHttpUrl: { path: ['mcpServers'], rootKey: 'mcpServers', mode: 'httpUrl' },
  clineStreamableHttp: { path: ['mcpServers'], rootKey: 'mcpServers', mode: 'clineStreamableHttp' },
  anythingllmMcp: { path: ['mcpServers'], rootKey: 'mcpServers', mode: 'anythingllm' },
  openclawMcp: { path: ['mcp', 'servers'], rootKey: 'mcp', mode: 'openclaw' },
  windsurfServerUrl: { path: ['mcpServers'], rootKey: 'mcpServers', mode: 'serverUrl' },
  zedContextServers: { path: ['context_servers'], rootKey: 'context_servers', mode: 'url' },
  opencodeMcp: { path: ['mcp'], rootKey: 'mcp', mode: 'opencode' },
  vscodeServers: { path: ['servers'], rootKey: 'servers', mode: 'vscode' },
});

const ALIAS_REMOTE_CONFIG_KINDS = Object.freeze({
  'claude-code': 'mcpServersHttp',
});

const TOML_KINDS = new Set(['tomlMcpServers', 'vibeTomlArray']);
const YAML_KINDS = new Set(['gooseYaml', 'hermesYaml']);

function assertValidFormatAndKind(format, remoteConfigKind) {
  if (format === 'json') {
    if (!Object.hasOwn(JSON_KINDS, remoteConfigKind)) {
      throw new TypeError(`Incompatible remoteConfigKind "${remoteConfigKind}" for format "json"`);
    }
    return;
  }
  if (format === 'toml') {
    if (!TOML_KINDS.has(remoteConfigKind)) {
      throw new TypeError(`Incompatible remoteConfigKind "${remoteConfigKind}" for format "toml"`);
    }
    return;
  }
  if (format === 'yaml') {
    if (!YAML_KINDS.has(remoteConfigKind)) {
      throw new TypeError(`Incompatible remoteConfigKind "${remoteConfigKind}" for format "yaml"`);
    }
    return;
  }
  throw new TypeError(`Unsupported config format: ${format}`);
}

function checkSymlinkIfExists(candidate) {
  let st;
  try {
    st = fs.lstatSync(candidate);
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return false;
    }
    throw err;
  }
  if (st.isSymbolicLink()) {
    if (process.platform === 'darwin' && DARWIN_SYSTEM_SYMLINKS.has(candidate)) {
      return true;
    }
    throw new Error(`Refusing symbolic link in config path: ${candidate}`);
  }
  return true;
}

function assertSafeFilePath(filePath) {
  if (typeof filePath !== 'string' || !filePath.trim()) {
    throw new TypeError('filePath must be a non-empty string');
  }
  if (filePath.includes('\0')) {
    throw new TypeError('filePath contains null byte');
  }
  const resolved = path.resolve(filePath);
  const parsed = path.parse(resolved);
  const rel = path.relative(parsed.root, resolved);
  const parts = rel ? rel.split(path.sep) : [];
  let cursor = parsed.root;
  for (const part of parts) {
    cursor = path.join(cursor, part);
    if (!checkSymlinkIfExists(cursor)) {
      break;
    }
  }
  return resolved;
}

function writeAtomic0600(targetPath, content) {
  assertSafeFilePath(targetPath);
  const dir = path.dirname(targetPath);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  assertSafeFilePath(targetPath);
  const tmpName = `.ai-connectors-${process.pid}-${crypto.randomBytes(6).toString('hex')}.tmp`;
  const tmpPath = path.join(dir, tmpName);
  const fd = fs.openSync(tmpPath, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL, 0o600);
  let fdClosed = false;
  try {
    fs.writeFileSync(fd, content, { encoding: 'utf8' });
    fs.fchmodSync(fd, 0o600);
    fdClosed = true;
    fs.closeSync(fd);
    fs.renameSync(tmpPath, targetPath);
  } catch (err) {
    if (!fdClosed) {
      try {
        fs.closeSync(fd);
      } catch {
        // Preserve original write/chmod failure.
      }
    }
    try {
      fs.unlinkSync(tmpPath);
    } catch {
      // Ignore ENOENT and preserve original failure even if temp cleanup fails.
    }
    throw err;
  }
}

function enforceMode0600(resolvedPath) {
  const noFollowFlag = fs.constants.O_NOFOLLOW || 0;
  const fd = fs.openSync(resolvedPath, fs.constants.O_RDONLY | noFollowFlag);
  try {
    const st = fs.fstatSync(fd);
    if ((st.mode & 0o777) !== 0o600) {
      fs.fchmodSync(fd, 0o600);
    }
  } finally {
    fs.closeSync(fd);
  }
}

function createBackupIfExists(targetPath, existingRaw) {
  if (existingRaw === null) return null;
  const stamp = new Date().toISOString().replaceAll(':', '-').replaceAll('.', '-');
  let backupPath = `${targetPath}.bak.${stamp}`;
  if (fs.existsSync(backupPath)) {
    backupPath = `${targetPath}.bak.${stamp}-${crypto.randomBytes(3).toString('hex')}`;
  }
  writeAtomic0600(backupPath, existingRaw);
  return backupPath;
}

function escapeTomlString(value) {
  return String(value)
    .replaceAll('\\', '\\\\')
    .replaceAll('"', '\\"')
    .replaceAll('\n', '\\n')
    .replaceAll('\r', '\\r')
    .replaceAll('\t', '\\t');
}

function sanitizeJsonObject(obj) {
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (!FORBIDDEN_KEYS.has(k)) {
      out[k] = v;
    }
  }
  return out;
}

// Linear JSONC scanner stripping // line comments, /* */ block comments, and trailing commas before } or ].
function parseJsonc(raw) {
  let noComments = '';
  let inString = false;
  let escaped = false;
  let inLineComment = false;
  let inBlockComment = false;

  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    const next = raw[i + 1];

    if (inLineComment) {
      if (ch === '\n' || ch === '\r') {
        inLineComment = false;
        noComments += ch;
      }
      continue;
    }
    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i += 1;
      }
      continue;
    }
    if (inString) {
      noComments += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      noComments += ch;
    } else if (ch === '/' && next === '/') {
      inLineComment = true;
      i += 1;
    } else if (ch === '/' && next === '*') {
      inBlockComment = true;
      i += 1;
    } else {
      noComments += ch;
    }
  }

  let out = '';
  inString = false;
  escaped = false;
  for (let i = 0; i < noComments.length; i += 1) {
    const ch = noComments[i];
    if (inString) {
      out += ch;
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }
    if (ch === ',') {
      let j = i + 1;
      while (j < noComments.length && (noComments[j] === ' ' || noComments[j] === '\t' || noComments[j] === '\n' || noComments[j] === '\r')) {
        j += 1;
      }
      if (noComments[j] === '}' || noComments[j] === ']') {
        continue;
      }
    }
    out += ch;
  }

  return JSON.parse(out);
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

function assertValidStdioInputs({ slug, name, stdioPackage }) {
  if (!SLUG_RE.test(slug)) {
    throw new TypeError(`Invalid slug: ${slug}`);
  }
  if (typeof name !== 'string') {
    throw new TypeError('name must be a non-empty string');
  }
  const cleanName = name.trim();
  if (!cleanName || hasControlOrLoneSurrogate(cleanName)) {
    throw new TypeError('name must be a non-empty string without control characters or unpaired surrogates');
  }
  if (typeof stdioPackage !== 'string') {
    throw new TypeError('stdioPackage must be a non-empty npm package name when transport is "stdio"');
  }
  const cleanPkg = stdioPackage.trim();
  if (!cleanPkg || !PACKAGE_RE.test(cleanPkg) || cleanPkg.includes('..')) {
    throw new TypeError(`Invalid stdioPackage: ${cleanPkg}`);
  }
  return { slug, name: cleanName, stdioPackage: cleanPkg };
}

function jsonEntryForKind(kind, payload) {
  if (payload.transport === 'stdio') {
    const pkg = payload.stdioPackage;
    switch (kind) {
      case 'mcpServers':
      case 'mcpServersHttp':
      case 'geminiHttpUrl':
      case 'clineStreamableHttp':
      case 'anythingllmMcp':
      case 'windsurfServerUrl':
      case 'openclawMcp':
      case 'zedContextServers':
        return { command: 'npx', args: ['-y', pkg] };
      case 'opencodeMcp':
        return { type: 'local', command: ['npx', '-y', pkg], environment: {} };
      case 'vscodeServers':
        return { type: 'stdio', command: 'npx', args: ['-y', pkg] };
      default:
        throw new TypeError(`Unsupported JSON remoteConfigKind: ${kind}`);
    }
  }
  const { url } = payload;
  switch (kind) {
    case 'mcpServers':
    case 'zedContextServers':
      return { url };
    case 'mcpServersHttp':
      return { type: 'http', url };
    case 'geminiHttpUrl':
      return { httpUrl: url };
    case 'clineStreamableHttp':
      return { type: 'streamableHttp', url };
    case 'anythingllmMcp':
      return { type: 'streamable', url };
    case 'openclawMcp':
      return { url, transport: 'streamable-http', auth: 'oauth' };
    case 'windsurfServerUrl':
      return { serverUrl: url };
    case 'opencodeMcp':
      return { type: 'remote', url };
    case 'vscodeServers':
      return { type: 'http', url };
    default:
      throw new TypeError(`Unsupported JSON remoteConfigKind: ${kind}`);
  }
}

function jsonDeepEqual(a, b) {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') {
    return false;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) {
      return false;
    }
    return a.every((item, idx) => jsonDeepEqual(item, b[idx]));
  }
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  return keysA.every((k) => Object.hasOwn(b, k) && jsonDeepEqual(a[k], b[k]));
}

function skipJsoncTrivia(raw, i) {
  const len = raw.length;
  while (i < len) {
    const ch = raw[i];
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      i += 1;
      continue;
    }
    if (ch === '/' && raw[i + 1] === '/') {
      i += 2;
      while (i < len && raw[i] !== '\n' && raw[i] !== '\r') i += 1;
      continue;
    }
    if (ch === '/' && raw[i + 1] === '*') {
      i += 2;
      while (i < len && !(raw[i] === '*' && raw[i + 1] === '/')) i += 1;
      i += 2;
      continue;
    }
    break;
  }
  return i;
}

function skipJsonString(raw, start) {
  let i = start + 1;
  while (i < raw.length) {
    if (raw[i] === '\\') {
      i += 2;
    } else if (raw[i] === '"') {
      return i + 1;
    } else {
      i += 1;
    }
  }
  return i;
}

function skipJsonValue(raw, start) {
  let i = start;
  const ch = raw[i];
  if (ch === '"') return skipJsonString(raw, i);
  if (ch === '{' || ch === '[') {
    const closeCh = ch === '{' ? '}' : ']';
    let depth = 1;
    i += 1;
    while (i < raw.length && depth > 0) {
      i = skipJsoncTrivia(raw, i);
      if (i >= raw.length) break;
      const cur = raw[i];
      if (cur === '"') {
        i = skipJsonString(raw, i);
      } else if (cur === ch) {
        depth += 1;
        i += 1;
      } else if (cur === closeCh) {
        depth -= 1;
        i += 1;
      } else {
        i += 1;
      }
    }
    return i;
  }
  while (i < raw.length && !',}] \t\n\r/'.includes(raw[i])) {
    i += 1;
  }
  return i;
}

function findJsonObjectProperties(raw, openBraceIdx) {
  const props = [];
  let i = skipJsoncTrivia(raw, openBraceIdx + 1);
  while (i < raw.length && raw[i] !== '}') {
    if (raw[i] === ',') {
      i = skipJsoncTrivia(raw, i + 1);
      continue;
    }
    if (raw[i] !== '"') break;
    const keyStart = i;
    const keyEnd = skipJsonString(raw, i);
    const key = JSON.parse(raw.slice(keyStart, keyEnd));
    i = skipJsoncTrivia(raw, keyEnd);
    if (raw[i] !== ':') break;
    const valStart = skipJsoncTrivia(raw, i + 1);
    const valEnd = skipJsonValue(raw, valStart);
    const afterVal = skipJsoncTrivia(raw, valEnd);
    const commaIdx = raw[afterVal] === ',' ? afterVal : -1;
    props.push({ key, keyStart, valStart, valEnd, commaIdx });
    i = commaIdx !== -1 ? skipJsoncTrivia(raw, commaIdx + 1) : afterVal;
  }
  return { closeBraceIdx: i, props };
}

function findLineIndentStart(raw, idx) {
  let pos = idx;
  while (pos > 0 && (raw[pos - 1] === ' ' || raw[pos - 1] === '\t')) {
    pos -= 1;
  }
  return pos;
}

function insertIntoJsonObject(raw, openBraceIdx, closeBraceIdx, props, propText) {
  if (props.length === 0) {
    const closeIndentStart = findLineIndentStart(raw, closeBraceIdx);
    if (raw.slice(openBraceIdx + 1, closeBraceIdx).trim() === '') {
      return `${raw.slice(0, openBraceIdx + 1)}\n${propText}\n${raw.slice(closeIndentStart)}`;
    }
    const beforeClose = raw.slice(0, closeIndentStart);
    const sep = beforeClose.endsWith('\n') || beforeClose.endsWith('\r') ? '' : '\n';
    return `${beforeClose}${sep}${propText}\n${raw.slice(closeIndentStart)}`;
  }
  const last = props[props.length - 1];
  if (last.commaIdx !== -1) {
    return `${raw.slice(0, last.commaIdx + 1)}\n${propText}${raw.slice(last.commaIdx + 1)}`;
  }
  return `${raw.slice(0, last.valEnd)},\n${propText}${raw.slice(last.valEnd)}`;
}

function buildNestedSectionObject(pathSegments, slug, entry) {
  let inner = { [slug]: entry };
  for (let i = pathSegments.length - 1; i >= 1; i -= 1) {
    inner = { [pathSegments[i]]: inner };
  }
  return inner;
}

function getAtPath(obj, pathSegments) {
  let cur = obj;
  for (const key of pathSegments) {
    if (cur === undefined) return undefined;
    if (!cur || typeof cur !== 'object' || Array.isArray(cur)) {
      throw new Error(`Existing JSON key "${key}" must be an object`);
    }
    cur = cur[key];
  }
  if (cur !== undefined && (!cur || typeof cur !== 'object' || Array.isArray(cur))) {
    throw new Error(`Existing JSON key "${pathSegments.join('.')}" must be an object`);
  }
  return cur;
}

function upsertJsoncAtPath(existingRaw, pathSegments, slug, entry) {
  const rootOpen = skipJsoncTrivia(existingRaw, 0);
  if (existingRaw[rootOpen] !== '{') return null;

  let containerOpen = rootOpen;
  for (let i = 0; i < pathSegments.length; i += 1) {
    const seg = pathSegments[i];
    const obj = findJsonObjectProperties(existingRaw, containerOpen);
    const prop = obj.props.find((p) => p.key === seg);
    const baseIndent = '  '.repeat(i + 1);
    if (!prop) {
      const valueObj = buildNestedSectionObject(pathSegments.slice(i), slug, entry);
      const formatted = JSON.stringify(valueObj, null, 2).replaceAll('\n', `\n${baseIndent}`);
      return insertIntoJsonObject(existingRaw, containerOpen, obj.closeBraceIdx, obj.props, `${baseIndent}${JSON.stringify(seg)}: ${formatted}`);
    }
    if (existingRaw[prop.valStart] !== '{') return null;
    containerOpen = prop.valStart;
  }

  const leafObj = findJsonObjectProperties(existingRaw, containerOpen);
  const entryIndent = '  '.repeat(pathSegments.length + 1);
  const slugProp = leafObj.props.find((p) => p.key === slug);
  const formattedVal = JSON.stringify(entry, null, 2).replaceAll('\n', `\n${entryIndent}`);
  if (slugProp) {
    return `${existingRaw.slice(0, slugProp.valStart)}${formattedVal}${existingRaw.slice(slugProp.valEnd)}`;
  }
  return insertIntoJsonObject(existingRaw, containerOpen, leafObj.closeBraceIdx, leafObj.props, `${entryIndent}${JSON.stringify(slug)}: ${formattedVal}`);
}

function upsertJsonConfig(existingRaw, kind, slug, payload) {
  const spec = JSON_KINDS[kind];
  if (!spec) {
    throw new TypeError(`Unsupported JSON remoteConfigKind: ${kind}`);
  }
  const entry = jsonEntryForKind(kind, payload);
  if (existingRaw === null || !existingRaw.trim()) {
    return `${JSON.stringify({ [spec.path[0]]: buildNestedSectionObject(spec.path, slug, entry) }, null, 2)}\n`;
  }
  const parsed = parseJsonc(existingRaw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`Existing JSON config root must be an object (${spec.path.join('.')})`);
  }
  const existingLeaf = getAtPath(parsed, spec.path);
  if (existingLeaf && Object.hasOwn(existingLeaf, slug) && jsonDeepEqual(existingLeaf[slug], entry)) {
    return existingRaw;
  }

  const candidate = upsertJsoncAtPath(existingRaw, spec.path, slug, entry);
  if (candidate !== null) {
    const validated = parseJsonc(candidate);
    if (!validated || typeof validated !== 'object' || Array.isArray(validated)) {
      throw new Error('Failed to validate updated JSONC document');
    }
    return candidate;
  }

  const doc = sanitizeJsonObject(parsed);
  let cursor = doc;
  for (const seg of spec.path) {
    cursor[seg] = cursor[seg] ? sanitizeJsonObject(cursor[seg]) : {};
    cursor = cursor[seg];
  }
  cursor[slug] = entry;
  return `${JSON.stringify(doc, null, 2)}\n`;
}

function removeJsonConfig(existingRaw, kind, slug) {
  const spec = JSON_KINDS[kind];
  if (!spec) {
    throw new TypeError(`Unsupported JSON remoteConfigKind: ${kind}`);
  }
  if (existingRaw === null || !existingRaw.trim()) {
    return { changed: false, content: existingRaw };
  }
  const parsed = parseJsonc(existingRaw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`Existing JSON config root must be an object (${spec.path.join('.')})`);
  }
  const section = getAtPath(parsed, spec.path);
  if (!section || !Object.hasOwn(section, slug)) {
    return { changed: false, content: existingRaw };
  }

  const rootOpen = skipJsoncTrivia(existingRaw, 0);
  if (existingRaw[rootOpen] === '{') {
    let containerOpen = rootOpen;
    let foundLeafContainer = true;
    for (const seg of spec.path) {
      const obj = findJsonObjectProperties(existingRaw, containerOpen);
      const prop = obj.props.find((p) => p.key === seg);
      if (!prop || existingRaw[prop.valStart] !== '{') {
        foundLeafContainer = false;
        break;
      }
      containerOpen = prop.valStart;
    }
    if (foundLeafContainer) {
      const secObj = findJsonObjectProperties(existingRaw, containerOpen);
      const idx = secObj.props.findIndex((p) => p.key === slug);
      if (idx !== -1) {
        const target = secObj.props[idx];
        const start = findLineIndentStart(existingRaw, target.keyStart);
        let end = target.commaIdx !== -1 ? target.commaIdx + 1 : target.valEnd;
        let checkAfter = end;
        while (checkAfter < existingRaw.length && (existingRaw[checkAfter] === ' ' || existingRaw[checkAfter] === '\t')) {
          checkAfter += 1;
        }
        if (existingRaw[checkAfter] === '\r' && existingRaw[checkAfter + 1] === '\n') {
          end = checkAfter + 2;
        } else if (existingRaw[checkAfter] === '\n') {
          end = checkAfter + 1;
        }
        let candidate = `${existingRaw.slice(0, start)}${existingRaw.slice(end)}`;
        if (target.commaIdx === -1 && idx > 0 && secObj.props[idx - 1].commaIdx !== -1) {
          const prevComma = secObj.props[idx - 1].commaIdx;
          candidate = `${candidate.slice(0, prevComma)}${candidate.slice(prevComma + 1)}`;
        }
        const validated = parseJsonc(candidate);
        if (!validated || typeof validated !== 'object' || Array.isArray(validated)) {
          throw new Error('Failed to validate JSONC document after removal');
        }
        return {
          changed: true,
          content: candidate,
        };
      }
    }
  }

  const doc = sanitizeJsonObject(parsed);
  let cursor = doc;
  for (let i = 0; i < spec.path.length - 1; i += 1) {
    cursor[spec.path[i]] = sanitizeJsonObject(cursor[spec.path[i]]);
    cursor = cursor[spec.path[i]];
  }
  const nextSection = sanitizeJsonObject(section);
  delete nextSection[slug];
  cursor[spec.path[spec.path.length - 1]] = nextSection;
  return { changed: true, content: `${JSON.stringify(doc, null, 2)}\n` };
}

function decodeTomlBasicString(text, startIdx) {
  let i = startIdx + 1;
  const len = text.length;
  let val = '';
  while (i < len && text[i] !== '"') {
    const ch = text[i];
    if (ch === '\\') {
      i += 1;
      if (i >= len) return null;
      const esc = text[i];
      if (esc === 'b') val += '\b';
      else if (esc === 't') val += '\t';
      else if (esc === 'n') val += '\n';
      else if (esc === 'f') val += '\f';
      else if (esc === 'r') val += '\r';
      else if (esc === '"') val += '"';
      else if (esc === '\\') val += '\\';
      else if (esc === 'e') val += '\u001b';
      else if (esc === 'x' || esc === 'u' || esc === 'U') {
        const digits = esc === 'x' ? 2 : esc === 'u' ? 4 : 8;
        const hex = text.slice(i + 1, i + 1 + digits);
        if (hex.length !== digits || !/^[0-9a-fA-F]+$/.test(hex)) return null;
        const code = Number.parseInt(hex, 16);
        if (code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return null;
        val += String.fromCodePoint(code);
        i += digits;
      } else {
        return null;
      }
    } else {
      val += ch;
    }
    i += 1;
  }
  if (text[i] !== '"') return null;
  return { value: val, nextIndex: i + 1 };
}

function parseTomlKeySegments(text, stopAtEquals = false) {
  const segments = [];
  let i = 0;
  const len = text.length;
  while (i < len) {
    while (i < len && (text[i] === ' ' || text[i] === '\t')) i += 1;
    if (i >= len) return null;
    const ch = text[i];
    if (ch === '"') {
      const decoded = decodeTomlBasicString(text, i);
      if (!decoded) return null;
      segments.push(decoded.value);
      i = decoded.nextIndex;
    } else if (ch === "'") {
      i += 1;
      let val = '';
      while (i < len && text[i] !== "'") {
        val += text[i];
        i += 1;
      }
      if (text[i] !== "'") return null;
      i += 1;
      segments.push(val);
    } else {
      let val = '';
      while (i < len && /[A-Za-z0-9_-]/.test(text[i])) {
        val += text[i];
        i += 1;
      }
      if (!val) return null;
      segments.push(val);
    }
    while (i < len && (text[i] === ' ' || text[i] === '\t')) i += 1;
    if (i < len && text[i] === '.') {
      i += 1;
      continue;
    }
    break;
  }
  if (segments.length === 0) return null;
  if (stopAtEquals) {
    return text[i] === '=' ? { segments, equalsIdx: i } : null;
  }
  return i === len ? segments : null;
}

function parseTomlHeaderSegments(headerText) {
  return parseTomlKeySegments(headerText, false);
}

function inlineTableHasKey(rhs, slug) {
  const trimmed = rhs.trimStart();
  if (!trimmed.startsWith('{')) return true;
  let i = 1;
  const len = trimmed.length;
  while (i < len) {
    while (i < len && (trimmed[i] === ' ' || trimmed[i] === '\t')) i += 1;
    if (i >= len) return true;
    if (trimmed[i] === '}') {
      const after = trimmed.slice(i + 1).trim();
      return Boolean(after && !after.startsWith('#'));
    }
    const parsed = parseTomlKeySegments(trimmed.slice(i), true);
    if (!parsed) return true;
    if (parsed.segments[0] === slug) return true;
    i += parsed.equalsIdx + 1;
    let braceDepth = 0;
    let bracketDepth = 0;
    let inSingle = false;
    let inDouble = false;
    let escaped = false;
    let endedEntry = false;
    while (i < len) {
      const ch = trimmed[i];
      if (inDouble) {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === '"') inDouble = false;
      } else if (inSingle) {
        if (ch === "'") inSingle = false;
      } else if (trimmed.slice(i, i + 3) === '"""' || trimmed.slice(i, i + 3) === "'''") {
        return true;
      } else if (ch === '"') {
        inDouble = true;
      } else if (ch === "'") {
        inSingle = true;
      } else if (ch === '{') {
        braceDepth += 1;
      } else if (ch === '}') {
        if (braceDepth === 0 && bracketDepth === 0) {
          const after = trimmed.slice(i + 1).trim();
          return Boolean(after && !after.startsWith('#'));
        }
        if (braceDepth > 0) braceDepth -= 1;
      } else if (ch === '[') {
        bracketDepth += 1;
      } else if (ch === ']') {
        if (bracketDepth > 0) bracketDepth -= 1;
      } else if (ch === ',' && braceDepth === 0 && bracketDepth === 0) {
        i += 1;
        endedEntry = true;
        break;
      }
      i += 1;
    }
    if (!endedEntry) return true;
  }
  return true;
}

function parseTomlHeader(line) {
  const trimmed = line.trim();
  if (!trimmed.startsWith('[')) return null;
  const isArrayTable = trimmed.startsWith('[[');
  const start = isArrayTable ? 2 : 1;
  let inSingle = false;
  let inDouble = false;
  let escaped = false;
  let closeIdx = -1;

  for (let i = start; i < trimmed.length; i += 1) {
    const ch = trimmed[i];
    if (inDouble) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inDouble = false;
      continue;
    }
    if (inSingle) {
      if (ch === "'") inSingle = false;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
    } else if (ch === "'") {
      inSingle = true;
    } else if (ch === ']') {
      if (isArrayTable) {
        if (trimmed[i + 1] !== ']') return null;
        closeIdx = i;
        break;
      }
      closeIdx = i;
      break;
    }
  }
  if (closeIdx === -1) return null;
  const afterStart = isArrayTable ? closeIdx + 2 : closeIdx + 1;
  const after = trimmed.slice(afterStart).trim();
  if (after && !after.startsWith('#')) return null;
  const segments = parseTomlHeaderSegments(trimmed.slice(start, closeIdx));
  if (!segments) return null;
  return { isArrayTable, segments };
}

function removeTomlSectionLines(lines, slug) {
  const out = [];
  let currentTable = [];
  let skippingSection = false;
  let skippingAssignment = false;
  let removed = false;
  let hasInlineMcpServers = false;
  let inlineMcpServersHasSlug = false;
  let bracketDepth = 0;
  let braceDepth = 0;
  let multilineQuote = null;

  for (const line of lines) {
    const atStatementStart = bracketDepth === 0 && braceDepth === 0 && multilineQuote === null;
    const header = atStatementStart ? parseTomlHeader(line) : null;
    if (header !== null) {
      skippingAssignment = false;
      currentTable = header.isArrayTable ? null : header.segments;
      const segs = header.segments;
      if (!header.isArrayTable && segs.length >= 2 && segs[0] === 'mcp_servers' && segs[1] === slug) {
        skippingSection = true;
        removed = true;
        continue;
      }
      skippingSection = false;
    } else if (atStatementStart && !skippingSection && currentTable !== null) {
      const assignment = parseTomlKeySegments(line, true);
      if (assignment !== null) {
        const fullKey = [...currentTable, ...assignment.segments];
        if (fullKey.length >= 2 && fullKey[0] === 'mcp_servers' && fullKey[1] === slug) {
          skippingAssignment = true;
          removed = true;
        } else if (fullKey.length === 1 && fullKey[0] === 'mcp_servers') {
          hasInlineMcpServers = true;
          if (inlineTableHasKey(line.slice(assignment.equalsIdx + 1), slug)) {
            inlineMcpServersHasSlug = true;
          }
        }
      }
    }

    // Update multiline string / array / inline-table depth cleanly so nested values are never mistaken for statements.
    let inSingle = false;
    let inDouble = false;
    let escaped = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (multilineQuote) {
        if (multilineQuote === '"""' && escaped) {
          escaped = false;
          continue;
        }
        if (multilineQuote === '"""' && ch === '\\') {
          escaped = true;
          continue;
        }
        if (line.slice(i, i + 3) === multilineQuote) {
          multilineQuote = null;
          i += 2;
        }
        continue;
      }
      if (inDouble) {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === '"') inDouble = false;
        continue;
      }
      if (inSingle) {
        if (ch === "'") inSingle = false;
        continue;
      }
      if (ch === '#') break;
      if (line.slice(i, i + 3) === '"""') {
        multilineQuote = '"""';
        i += 2;
      } else if (line.slice(i, i + 3) === "'''") {
        multilineQuote = "'''";
        i += 2;
      } else if (ch === '"') {
        inDouble = true;
      } else if (ch === "'") {
        inSingle = true;
      } else if (ch === '[') {
        bracketDepth += 1;
      } else if (ch === ']' && bracketDepth > 0) {
        bracketDepth -= 1;
      } else if (ch === '{') {
        braceDepth += 1;
      } else if (ch === '}' && braceDepth > 0) {
        braceDepth -= 1;
      }
    }

    if (!skippingSection && !skippingAssignment) {
      out.push(line);
    }
    if (skippingAssignment && bracketDepth === 0 && braceDepth === 0 && multilineQuote === null) {
      skippingAssignment = false;
    }
  }
  while (out.length > 0 && out[out.length - 1] === '' && out[out.length - 2] === '') {
    out.pop();
  }
  return { lines: out, removed, hasInlineMcpServers, inlineMcpServersHasSlug };
}

function upsertTomlConfig(existingRaw, slug, payload) {
  const sectionName = `mcp_servers.${slug}`;
  const baseLines = existingRaw ? existingRaw.replaceAll('\r\n', '\n').split('\n') : [];
  const { lines: stripped, hasInlineMcpServers } = removeTomlSectionLines(baseLines, slug);
  if (hasInlineMcpServers) {
    throw new Error('Unsupported inline TOML value for mcp_servers');
  }
  const nonEmptyTail = stripped.length > 0 && stripped[stripped.length - 1] !== '';
  const block = payload.transport === 'stdio'
    ? [
      `[${sectionName}]`,
      'command = "npx"',
      `args = ["-y", "${escapeTomlString(payload.stdioPackage)}"]`,
    ]
    : [
      `[${sectionName}]`,
      `url = "${escapeTomlString(payload.url)}"`,
    ];
  const next = [...stripped];
  if (nonEmptyTail) next.push('');
  next.push(...block);
  return `${next.join('\n').replace(/\n+$/, '')}\n`;
}

function removeTomlConfig(existingRaw, slug) {
  if (existingRaw === null) {
    return { changed: false, content: null };
  }
  const baseLines = existingRaw.replaceAll('\r\n', '\n').split('\n');
  const { lines, removed, inlineMcpServersHasSlug } = removeTomlSectionLines(baseLines, slug);
  if (inlineMcpServersHasSlug) {
    throw new Error('Unsupported inline TOML value for mcp_servers');
  }
  if (!removed) {
    return { changed: false, content: existingRaw };
  }
  const text = lines.join('\n').trimEnd();
  return { changed: true, content: text ? `${text}\n` : '' };
}

function decodeTomlStringLiteral(rhs) {
  const trimmed = rhs.trimStart();
  if (!trimmed) return null;
  if (trimmed.startsWith('"""') || trimmed.startsWith("'''")) {
    return null;
  }
  if (trimmed[0] === '"') {
    const decoded = decodeTomlBasicString(trimmed, 0);
    if (!decoded) return null;
    const after = trimmed.slice(decoded.nextIndex).trim();
    if (after && !after.startsWith('#')) return null;
    return decoded.value;
  }
  if (trimmed[0] === "'") {
    const endIdx = trimmed.indexOf("'", 1);
    if (endIdx === -1) return null;
    const after = trimmed.slice(endIdx + 1).trim();
    if (after && !after.startsWith('#')) return null;
    return trimmed.slice(1, endIdx);
  }
  return null;
}

function isEmptyTomlArrayRhs(lines, startIdx, equalsIdx) {
  let chunk = lines[startIdx].slice(equalsIdx + 1).trimStart();
  if (!chunk.startsWith('[')) {
    return { isEmpty: false };
  }
  let lineIdx = startIdx;
  let colIdx = 1;
  while (lineIdx < lines.length) {
    while (colIdx < chunk.length) {
      const ch = chunk[colIdx];
      if (ch === ' ' || ch === '\t') {
        colIdx += 1;
        continue;
      }
      if (ch === '#') {
        break;
      }
      if (ch === ']') {
        const after = chunk.slice(colIdx + 1).trim();
        if (after && !after.startsWith('#')) {
          return { isEmpty: false };
        }
        return { isEmpty: true, endIdx: lineIdx };
      }
      return { isEmpty: false };
    }
    lineIdx += 1;
    if (lineIdx >= lines.length) break;
    chunk = lines[lineIdx];
    colIdx = 0;
  }
  return { isEmpty: false };
}

function updateTomlLineDepth(line, state) {
  let inSingle = false;
  let inDouble = false;
  let escaped = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (state.multilineQuote) {
      if (state.multilineQuote === '"""' && escaped) {
        escaped = false;
        continue;
      }
      if (state.multilineQuote === '"""' && ch === '\\') {
        escaped = true;
        continue;
      }
      if (line.slice(i, i + 3) === state.multilineQuote) {
        state.multilineQuote = null;
        i += 2;
      }
      continue;
    }
    if (inDouble) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inDouble = false;
      continue;
    }
    if (inSingle) {
      if (ch === "'") inSingle = false;
      continue;
    }
    if (ch === '#') break;
    if (line.slice(i, i + 3) === '"""') {
      state.multilineQuote = '"""';
      i += 2;
    } else if (line.slice(i, i + 3) === "'''") {
      state.multilineQuote = "'''";
      i += 2;
    } else if (ch === '"') {
      inDouble = true;
    } else if (ch === "'") {
      inSingle = true;
    } else if (ch === '[') {
      state.bracketDepth += 1;
    } else if (ch === ']' && state.bracketDepth > 0) {
      state.bracketDepth -= 1;
    } else if (ch === '{') {
      state.braceDepth += 1;
    } else if (ch === '}' && state.braceDepth > 0) {
      state.braceDepth -= 1;
    }
  }
}

function removeVibeTomlArrayLines(lines, slug, { stripEmptyArray = false } = {}) {
  const out = [];
  let currentTable = [];
  let inVibeArrayItem = false;
  let inVibeItemRoot = false;
  let currentItemLines = [];
  let currentItemMatches = false;
  let removed = false;
  let emptyArrayRemoved = false;
  let hasUnsupportedInline = false;
  let hasConflictingTable = false;
  const depth = { bracketDepth: 0, braceDepth: 0, multilineQuote: null };

  const flushItem = () => {
    if (!inVibeArrayItem) return;
    if (currentItemMatches) {
      removed = true;
    } else {
      out.push(...currentItemLines);
    }
    inVibeArrayItem = false;
    inVibeItemRoot = false;
    currentItemLines = [];
    currentItemMatches = false;
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const atStatementStart = depth.bracketDepth === 0 && depth.braceDepth === 0 && depth.multilineQuote === null;
    const header = atStatementStart ? parseTomlHeader(line) : null;

    if (header !== null) {
      const segs = header.segments;
      if (header.isArrayTable && segs.length === 1 && segs[0] === 'mcp_servers') {
        flushItem();
        inVibeArrayItem = true;
        inVibeItemRoot = true;
        currentTable = segs;
        currentItemLines = [line];
        currentItemMatches = false;
        updateTomlLineDepth(line, depth);
        continue;
      }
      if (inVibeArrayItem && segs.length >= 2 && segs[0] === 'mcp_servers') {
        inVibeItemRoot = false;
        currentTable = segs;
        currentItemLines.push(line);
        updateTomlLineDepth(line, depth);
        continue;
      }
      flushItem();
      currentTable = header.isArrayTable ? null : segs;
      if (!header.isArrayTable && segs.length >= 1 && segs[0] === 'mcp_servers') {
        hasConflictingTable = true;
      }
      out.push(line);
      updateTomlLineDepth(line, depth);
      continue;
    }

    if (atStatementStart && inVibeArrayItem) {
      if (inVibeItemRoot) {
        const assignment = parseTomlKeySegments(line, true);
        if (assignment !== null && assignment.segments.length === 1 && assignment.segments[0] === 'name') {
          const decodedName = decodeTomlStringLiteral(line.slice(assignment.equalsIdx + 1));
          if (decodedName === slug) {
            currentItemMatches = true;
          }
        }
      }
      currentItemLines.push(line);
      updateTomlLineDepth(line, depth);
      continue;
    }

    if (atStatementStart && !inVibeArrayItem && currentTable !== null) {
      const assignment = parseTomlKeySegments(line, true);
      if (assignment !== null) {
        const fullKey = [...currentTable, ...assignment.segments];
        if (fullKey.length === 1 && fullKey[0] === 'mcp_servers') {
          const emptyCheck = isEmptyTomlArrayRhs(lines, i, assignment.equalsIdx);
          if (emptyCheck.isEmpty) {
            if (stripEmptyArray) {
              emptyArrayRemoved = true;
              i = emptyCheck.endIdx;
              continue;
            }
            for (let j = i; j <= emptyCheck.endIdx; j += 1) {
              out.push(lines[j]);
            }
            i = emptyCheck.endIdx;
            continue;
          }
          hasUnsupportedInline = true;
        } else if (fullKey.length >= 2 && fullKey[0] === 'mcp_servers') {
          hasConflictingTable = true;
        }
      }
    }

    if (inVibeArrayItem) {
      currentItemLines.push(line);
    } else {
      out.push(line);
    }
    updateTomlLineDepth(line, depth);
  }

  flushItem();
  while (out.length > 0 && out[out.length - 1] === '' && out[out.length - 2] === '') {
    out.pop();
  }
  return { lines: out, removed, emptyArrayRemoved, hasUnsupportedInline, hasConflictingTable };
}

function upsertVibeTomlArrayConfig(existingRaw, slug, payload) {
  const baseLines = existingRaw ? existingRaw.replaceAll('\r\n', '\n').split('\n') : [];
  const { lines: stripped, hasUnsupportedInline, hasConflictingTable } = removeVibeTomlArrayLines(
    baseLines,
    slug,
    { stripEmptyArray: true },
  );
  if (hasUnsupportedInline) {
    throw new Error('Unsupported inline TOML value for mcp_servers');
  }
  if (hasConflictingTable) {
    throw new Error('Unsupported keyed TOML table for mcp_servers array');
  }
  const next = [...stripped];
  while (next.length > 0 && next[next.length - 1] === '') {
    next.pop();
  }
  if (next.length > 0) {
    next.push('');
  }
  if (payload.transport === 'stdio') {
    next.push(
      '[[mcp_servers]]',
      `name = "${escapeTomlString(slug)}"`,
      'transport = "stdio"',
      'command = "npx"',
      `args = ["-y", "${escapeTomlString(payload.stdioPackage)}"]`,
    );
  } else {
    next.push(
      '[[mcp_servers]]',
      `name = "${escapeTomlString(slug)}"`,
      'transport = "streamable-http"',
      `url = "${escapeTomlString(payload.url)}"`,
    );
  }
  return `${next.join('\n')}\n`;
}

function removeVibeTomlArrayConfig(existingRaw, slug) {
  if (existingRaw === null) {
    return { changed: false, content: null };
  }
  const baseLines = existingRaw.replaceAll('\r\n', '\n').split('\n');
  const { lines, removed, hasUnsupportedInline } = removeVibeTomlArrayLines(
    baseLines,
    slug,
    { stripEmptyArray: false },
  );
  if (hasUnsupportedInline) {
    throw new Error('Unsupported inline TOML value for mcp_servers');
  }
  if (!removed) {
    return { changed: false, content: existingRaw };
  }
  const text = lines.join('\n').trimEnd();
  return { changed: true, content: text ? `${text}\n` : '' };
}

function isYamlDocStart(line) {
  return line === '---' || line.startsWith('--- ') || line.startsWith('---\t');
}

function isYamlDocEnd(line) {
  return line === '...' || line.startsWith('... ') || line.startsWith('...\t');
}

function analyzeYamlDocumentBounds(lines) {
  let docStartIdx = -1;
  let docEndIdx = -1;
  let sawContentBeforeStart = false;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();
    if (docEndIdx !== -1) {
      if (trimmed !== '' && !trimmed.startsWith('#')) {
        throw new Error('Unsupported multi-document YAML file');
      }
      continue;
    }
    if (isYamlDocStart(line)) {
      if (docStartIdx !== -1 || sawContentBeforeStart) {
        throw new Error('Unsupported multi-document YAML file');
      }
      const rest = line.slice(3).trim();
      if (rest && !rest.startsWith('#')) {
        throw new Error(`Unsupported inline YAML document value: ${line}`);
      }
      docStartIdx = i;
      continue;
    }
    if (isYamlDocEnd(line)) {
      const rest = line.slice(3).trim();
      if (rest && !rest.startsWith('#')) {
        throw new Error(`Unsupported YAML document terminator line: ${line}`);
      }
      docEndIdx = i;
      continue;
    }
    if (docStartIdx === -1 && trimmed !== '' && !trimmed.startsWith('#') && !line.startsWith('%')) {
      sawContentBeforeStart = true;
    }
  }

  return { docStartIdx, docEndIdx };
}

function decodeYamlDoubleQuotedKey(text) {
  if (text[0] !== '"') return null;
  let i = 1;
  const len = text.length;
  let val = '';
  while (i < len && text[i] !== '"') {
    const ch = text[i];
    if (ch === '\\') {
      i += 1;
      if (i >= len) return null;
      const esc = text[i];
      if (esc === '0') val += '\0';
      else if (esc === 'a') val += '\x07';
      else if (esc === 'b') val += '\b';
      else if (esc === 't' || esc === '\t') val += '\t';
      else if (esc === 'n') val += '\n';
      else if (esc === 'v') val += '\v';
      else if (esc === 'f') val += '\f';
      else if (esc === 'r') val += '\r';
      else if (esc === 'e') val += '\x1b';
      else if (esc === ' ') val += ' ';
      else if (esc === '"') val += '"';
      else if (esc === '/') val += '/';
      else if (esc === '\\') val += '\\';
      else if (esc === 'N') val += '\u0085';
      else if (esc === '_') val += '\u00a0';
      else if (esc === 'L') val += '\u2028';
      else if (esc === 'P') val += '\u2029';
      else if (esc === 'x' || esc === 'u' || esc === 'U') {
        const digits = esc === 'x' ? 2 : esc === 'u' ? 4 : 8;
        const hex = text.slice(i + 1, i + 1 + digits);
        if (hex.length !== digits || !/^[0-9a-fA-F]+$/.test(hex)) return null;
        const code = Number.parseInt(hex, 16);
        if (code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return null;
        val += String.fromCodePoint(code);
        i += digits;
      } else {
        return null;
      }
    } else {
      val += ch;
    }
    i += 1;
  }
  if (text[i] !== '"') return null;
  return { value: val, nextIndex: i + 1 };
}

function decodeYamlSingleQuotedKey(text) {
  if (text[0] !== "'") return null;
  let i = 1;
  const len = text.length;
  let val = '';
  while (i < len) {
    const ch = text[i];
    if (ch === "'") {
      if (text[i + 1] === "'") {
        val += "'";
        i += 2;
        continue;
      }
      return { value: val, nextIndex: i + 1 };
    }
    val += ch;
    i += 1;
  }
  return null;
}

function splitYamlInlineComment(restRaw) {
  let inSingle = false;
  let inDouble = false;
  let escaped = false;
  let commentIdx = -1;
  for (let i = 0; i < restRaw.length; i += 1) {
    const ch = restRaw[i];
    if (inDouble) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inDouble = false;
    } else if (inSingle) {
      if (ch === "'") inSingle = false;
    } else if (ch === '"') {
      inDouble = true;
    } else if (ch === "'") {
      inSingle = true;
    } else if (ch === '#' && (i === 0 || restRaw[i - 1] === ' ' || restRaw[i - 1] === '\t')) {
      commentIdx = i;
      break;
    }
  }
  return {
    valuePart: (commentIdx === -1 ? restRaw : restRaw.slice(0, commentIdx)).trim(),
    commentPart: commentIdx === -1 ? '' : restRaw.slice(commentIdx).trimEnd(),
  };
}

function stripYamlInlineComment(text) {
  return splitYamlInlineComment(text).valuePart;
}

const YAML_BLOCK_SCALAR_HEADER_RE = /^[|>](?:[1-9][+-]?|[+-][1-9]?)?$/;

function parseYamlBlockScalarHeader(valuePart) {
  if (!YAML_BLOCK_SCALAR_HEADER_RE.test(valuePart)) return null;
  return { keep: valuePart.includes('+') };
}

function detectYamlBlockScalarStart(line, indent) {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith('#') || isYamlDocStart(line) || isYamlDocEnd(line)) {
    return null;
  }
  if (trimmed.startsWith('- ') || trimmed.startsWith('-\t')) {
    const afterDash = trimmed.slice(2).trimStart();
    const directHeader = parseYamlBlockScalarHeader(stripYamlInlineComment(afterDash));
    if (directHeader) {
      return { parentIndent: indent, keep: directHeader.keep };
    }
    const mapping = parseYamlMappingLine(afterDash);
    const mappedHeader = mapping ? parseYamlBlockScalarHeader(mapping.valuePart) : null;
    if (mappedHeader) {
      return { parentIndent: line.length - line.slice(indent + 2).trimStart().length, keep: mappedHeader.keep };
    }
    return null;
  }
  const mapping = parseYamlMappingLine(trimmed);
  const header = mapping ? parseYamlBlockScalarHeader(mapping.valuePart) : null;
  return header ? { parentIndent: indent, keep: header.keep } : null;
}

function advanceYamlBlockScalarState(line, activeBlock) {
  const trimmed = line.trim();
  const indent = measureLeadingSpaces(line);
  if (activeBlock !== null && (trimmed === '' || indent > activeBlock.parentIndent)) {
    return activeBlock;
  }
  return detectYamlBlockScalarStart(line, indent);
}

function endsWithKeepBlockScalar(lines, startIdx, endExclusiveIdx) {
  let activeBlock = null;
  for (let i = startIdx; i < endExclusiveIdx; i += 1) {
    activeBlock = advanceYamlBlockScalarState(lines[i], activeBlock);
  }
  return Boolean(activeBlock?.keep);
}

function splitYamlLines(raw) {
  const normalized = raw.replaceAll('\r\n', '\n');
  const lines = normalized.split('\n');
  if (normalized.endsWith('\n')) {
    lines.pop();
  }
  return lines;
}

function formatYamlLines(lines) {
  if (lines.length === 0) return '';
  return `${lines.join('\n')}\n`;
}

function parseYamlMappingLine(line, { throwOnMalformedQuotedKey = false } = {}) {
  if (!line || line[0] === '#' || isYamlDocStart(line) || isYamlDocEnd(line)) return null;
  let key;
  let colonIdx = -1;
  if (line[0] === '"' || line[0] === "'") {
    const decoded = line[0] === '"' ? decodeYamlDoubleQuotedKey(line) : decodeYamlSingleQuotedKey(line);
    if (!decoded) {
      if (throwOnMalformedQuotedKey) {
        throw new Error('Unsupported quoted YAML key syntax');
      }
      return null;
    }
    let i = decoded.nextIndex;
    while (i < line.length && (line[i] === ' ' || line[i] === '\t')) i += 1;
    if (line[i] !== ':') {
      if (throwOnMalformedQuotedKey) {
        throw new Error('Unsupported quoted YAML key syntax');
      }
      return null;
    }
    key = decoded.value;
    colonIdx = i;
  } else {
    for (let i = 0; i < line.length; i += 1) {
      if (line[i] === ':' && (i + 1 === line.length || line[i + 1] === ' ' || line[i + 1] === '\t')) {
        colonIdx = i;
        break;
      }
    }
    if (colonIdx <= 0) return null;
    key = line.slice(0, colonIdx).trim();
    if (!key || key === '---' || key === '...') return null;
  }

  const restRaw = line.slice(colonIdx + 1);
  const { valuePart, commentPart } = splitYamlInlineComment(restRaw);
  return { key, valuePart, commentPart };
}

function splitYamlTopLevelHeader(line) {
  if (!line || line[0] === ' ' || line[0] === '\t' || line[0] === '#' || isYamlDocStart(line) || isYamlDocEnd(line)) {
    return null;
  }
  return parseYamlMappingLine(line, { throwOnMalformedQuotedKey: true });
}

function measureLeadingSpaces(line) {
  let count = 0;
  while (count < line.length && line[count] === ' ') {
    count += 1;
  }
  return count;
}

function detectYamlSectionChildIndent(lines, rootIdx) {
  for (let i = rootIdx + 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (isYamlDocStart(line) || isYamlDocEnd(line) || splitYamlTopLevelHeader(line) !== null) break;
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const indentLen = measureLeadingSpaces(line);
    if (indentLen > 0) {
      return ' '.repeat(indentLen);
    }
  }
  return '  ';
}

function findYamlSectionInsertIndex(lines, rootIdx) {
  let lastContentIdx = rootIdx;
  let activeBlock = null;
  for (let i = rootIdx + 1; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();
    const indent = measureLeadingSpaces(line);
    if (activeBlock !== null && trimmed !== '' && indent <= activeBlock.parentIndent) {
      activeBlock = null;
    }
    if (activeBlock === null && (isYamlDocStart(line) || isYamlDocEnd(line) || splitYamlTopLevelHeader(line) !== null)) {
      return lastContentIdx + 1;
    }
    if (activeBlock === null) {
      activeBlock = detectYamlBlockScalarStart(line, indent);
    }
    if ((trimmed !== '' && (indent > 0 || !line.startsWith('#'))) || (trimmed === '' && activeBlock !== null && activeBlock.keep)) {
      lastContentIdx = i;
    }
  }
  return lastContentIdx + 1;
}

function removeYamlSectionEntry(raw, slug, rootKey = 'extensions') {
  const lines = splitYamlLines(raw);
  analyzeYamlDocumentBounds(lines);
  const startMarkers = new Set([
    `# ai-application-connectors:begin ${slug}`,
    `# character-kit:begin ${slug}`,
  ]);
  const endMarkers = new Set([
    `# ai-application-connectors:end ${slug}`,
    `# character-kit:end ${slug}`,
  ]);
  const out = [];
  let buffered = [];
  let inSection = false;
  let sectionChildIndent = null;
  let skipping = false;
  let skippingMarkers = false;
  let removed = false;

  const endSkipAndFlush = () => {
    skipping = false;
    if (buffered.length > 0) {
      out.push(...buffered);
      buffered = [];
    }
  };

  for (const line of lines) {
    const trimmed = line.trim();
    const indentLen = measureLeadingSpaces(line);
    const isBoundary = isYamlDocStart(line) || isYamlDocEnd(line);
    const topHeader = isBoundary ? null : splitYamlTopLevelHeader(line);
    if (skippingMarkers) {
      if (endMarkers.has(trimmed)) {
        skippingMarkers = false;
        continue;
      }
      if (topHeader !== null || isBoundary) {
        const boundaryLabel = isBoundary ? trimmed : `${topHeader.key}:`;
        throw new Error(`Unclosed YAML connector marker for slug "${slug}" before "${boundaryLabel}"`);
      }
      continue;
    }
    if (inSection && indentLen > 0 && startMarkers.has(trimmed)) {
      skippingMarkers = true;
      removed = true;
      continue;
    }

    if (isBoundary) {
      inSection = false;
      sectionChildIndent = null;
      if (skipping) endSkipAndFlush();
      out.push(line);
      continue;
    }

    if (topHeader !== null) {
      inSection = topHeader.key === rootKey;
      sectionChildIndent = null;
      if (skipping) endSkipAndFlush();
      out.push(line);
      continue;
    }

    if (inSection) {
      if (sectionChildIndent === null && trimmed !== '' && !trimmed.startsWith('#') && indentLen > 0) {
        sectionChildIndent = indentLen;
      }
      const childIndent = sectionChildIndent ?? 2;
      if (trimmed === '' || (trimmed.startsWith('#') && (sectionChildIndent === null || indentLen <= childIndent))) {
        if (skipping) {
          buffered.push(line);
        } else {
          out.push(line);
        }
        continue;
      }
      if (indentLen === childIndent) {
        const childHeader = parseYamlMappingLine(trimmed, { throwOnMalformedQuotedKey: true });
        if (childHeader !== null && childHeader.key === slug) {
          if (skipping) buffered = [];
          skipping = true;
          removed = true;
          continue;
        }
        if (skipping) {
          endSkipAndFlush();
        }
      }
    }

    if (skipping) {
      // Child field inside the removed extension discards any preceding blank/comment buffer within it.
      buffered = [];
      continue;
    }

    out.push(line);
  }
  if (skippingMarkers) {
    throw new Error(`Unclosed YAML connector marker for slug "${slug}"`);
  }
  if (skipping && buffered.length > 0) {
    out.push(...buffered);
  }
  return { lines: out, removed };
}

function yamlEntryLinesForKind(kind, slug, name, payload, childIndent = '  ') {
  const fieldIndent = `${childIndent}  `;
  const listIndent = `${fieldIndent}  `;
  if (payload.transport === 'stdio') {
    const escapedPkg = escapeTomlString(payload.stdioPackage);
    if (kind === 'hermesYaml') {
      return [
        `${childIndent}# ai-application-connectors:begin ${slug}`,
        `${childIndent}${slug}:`,
        `${fieldIndent}command: npx`,
        `${fieldIndent}args:`,
        `${listIndent}- "-y"`,
        `${listIndent}- "${escapedPkg}"`,
        `${childIndent}# ai-application-connectors:end ${slug}`,
      ];
    }
    return [
      `${childIndent}# ai-application-connectors:begin ${slug}`,
      `${childIndent}${slug}:`,
      `${fieldIndent}name: "${escapeTomlString(name)}"`,
      `${fieldIndent}type: stdio`,
      `${fieldIndent}cmd: npx`,
      `${fieldIndent}args:`,
      `${listIndent}- "-y"`,
      `${listIndent}- "${escapedPkg}"`,
      `${fieldIndent}enabled: true`,
      `${childIndent}# ai-application-connectors:end ${slug}`,
    ];
  }
  const { url } = payload;
  if (kind === 'hermesYaml') {
    return [
      `${childIndent}# ai-application-connectors:begin ${slug}`,
      `${childIndent}${slug}:`,
      `${fieldIndent}url: "${escapeTomlString(url)}"`,
      `${fieldIndent}auth: oauth`,
      `${childIndent}# ai-application-connectors:end ${slug}`,
    ];
  }
  return [
    `${childIndent}# ai-application-connectors:begin ${slug}`,
    `${childIndent}${slug}:`,
    `${fieldIndent}name: "${escapeTomlString(name)}"`,
    `${fieldIndent}type: streamable_http`,
    `${fieldIndent}uri: "${escapeTomlString(url)}"`,
    `${fieldIndent}enabled: true`,
    `${childIndent}# ai-application-connectors:end ${slug}`,
  ];
}

function upsertYamlConfig(existingRaw, kind, slug, name, payload) {
  if (!YAML_KINDS.has(kind)) {
    throw new TypeError(`Unsupported YAML remoteConfigKind: ${kind}`);
  }
  const rootKey = kind === 'hermesYaml' ? 'mcp_servers' : 'extensions';
  if (existingRaw === null || !existingRaw.trim()) {
    return [`${rootKey}:`, ...yamlEntryLinesForKind(kind, slug, name, payload, '  '), ''].join('\n');
  }
  const { lines: cleanLines } = removeYamlSectionEntry(existingRaw, slug, rootKey);
  const { docEndIdx } = analyzeYamlDocumentBounds(cleanLines);
  const extMatches = [];
  for (let i = 0; i < cleanLines.length; i += 1) {
    if (splitYamlTopLevelHeader(cleanLines[i])?.key === rootKey) {
      extMatches.push(i);
    }
  }
  if (extMatches.length > 1) {
    throw new Error(`Duplicate top-level YAML key: ${rootKey}`);
  }
  const extIdx = extMatches.length === 1 ? extMatches[0] : -1;
  if (extIdx === -1) {
    const out = [...cleanLines];
    if (docEndIdx !== -1) {
      const insert = [];
      if (
        docEndIdx > 0
        && out[docEndIdx - 1] !== ''
        && !isYamlDocStart(out[docEndIdx - 1])
        && !endsWithKeepBlockScalar(out, 0, docEndIdx)
      ) {
        insert.push('');
      }
      insert.push(`${rootKey}:`, ...yamlEntryLinesForKind(kind, slug, name, payload, '  '));
      out.splice(docEndIdx, 0, ...insert);
    } else {
      if (out.length > 0 && out[out.length - 1] !== '' && !endsWithKeepBlockScalar(out, 0, out.length)) {
        out.push('');
      }
      out.push(`${rootKey}:`, ...yamlEntryLinesForKind(kind, slug, name, payload, '  '));
    }
    return formatYamlLines(out);
  }

  const extHeader = splitYamlTopLevelHeader(cleanLines[extIdx]);
  if (extHeader.valuePart && extHeader.valuePart !== '{}' && extHeader.valuePart !== 'null' && extHeader.valuePart !== '~') {
    throw new Error(`Unsupported inline YAML value for ${rootKey}: ${extHeader.valuePart}`);
  }
  const childIndent = detectYamlSectionChildIndent(cleanLines, extIdx);
  const entryLines = yamlEntryLinesForKind(kind, slug, name, payload, childIndent);
  const normalizedHeader = extHeader.commentPart ? `${rootKey}: ${extHeader.commentPart}` : `${rootKey}:`;
  const updatedLines = [...cleanLines];
  updatedLines[extIdx] = normalizedHeader;
  const insertIdx = findYamlSectionInsertIndex(updatedLines, extIdx);
  updatedLines.splice(insertIdx, 0, ...entryLines);
  return formatYamlLines(updatedLines);
}

function removeYamlConfig(existingRaw, kind, slug) {
  if (!YAML_KINDS.has(kind)) {
    throw new TypeError(`Unsupported YAML remoteConfigKind: ${kind}`);
  }
  const rootKey = kind === 'hermesYaml' ? 'mcp_servers' : 'extensions';
  if (existingRaw === null) {
    return { changed: false, content: null };
  }
  const { lines, removed } = removeYamlSectionEntry(existingRaw, slug, rootKey);
  if (!removed) {
    return { changed: false, content: existingRaw };
  }
  return { changed: true, content: formatYamlLines(lines) };
}

function readExisting(resolvedPath) {
  const noFollowFlag = fs.constants.O_NOFOLLOW || 0;
  let fd;
  try {
    fd = fs.openSync(resolvedPath, fs.constants.O_RDONLY | noFollowFlag);
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return null;
    }
    throw err;
  }
  try {
    const st = fs.fstatSync(fd);
    if (!st.isFile()) {
      throw new Error(`Refusing non-regular file at config path: ${resolvedPath}`);
    }
    return fs.readFileSync(fd, 'utf8');
  } finally {
    fs.closeSync(fd);
  }
}

export function writeClientConfig(opts) {
  if (!opts || typeof opts !== 'object' || Array.isArray(opts)) {
    throw new TypeError('writeClientConfig expects an options object');
  }
  const transport = opts.transport === undefined ? 'streamable-http' : opts.transport;
  if (!VALID_TRANSPORTS.has(transport)) {
    throw new TypeError(`Unsupported transport: ${String(transport)}`);
  }
  if (opts.dryRun !== undefined && typeof opts.dryRun !== 'boolean') {
    throw new TypeError('dryRun must be a boolean when provided');
  }
  const dryRun = opts.dryRun === true;
  if (transport === 'streamable-http' && opts.stdioPackage !== undefined && opts.stdioPackage !== null && opts.stdioPackage !== '') {
    throw new TypeError('writeClientConfig rejects stdioPackage when transport is "streamable-http"; pass transport: "stdio" to write a stdio config');
  }
  if (transport === 'stdio' && opts.mcpUrl !== undefined && opts.mcpUrl !== null && opts.mcpUrl !== '') {
    throw new TypeError('writeClientConfig rejects mcpUrl when transport is "stdio"');
  }
  const resolvedPath = assertSafeFilePath(opts.filePath);
  const clientId = typeof opts.clientId === 'string' && opts.clientId.trim() ? opts.clientId.trim() : null;
  let format = opts.format;
  let remoteConfigKind = opts.remoteConfigKind;
  const safeSlug = String(opts.slug || '').trim().toLowerCase();
  let safeName = String(opts.name || '').trim();
  const safeUrl = String(opts.mcpUrl || '').trim();
  let safePkg = null;

  if (clientId) {
    const entry = getClient(clientId);
    if (!entry) {
      throw new TypeError(`Unknown AI client: ${clientId}`);
    }
    if (entry.configFormat === 'portal') {
      throw new TypeError(`Client ${entry.id} uses portal UI and cannot be written as a local config file`);
    }
    if (!entry.transports.includes(transport)) {
      throw new TypeError(`Client ${entry.id} does not support transport "${transport}"`);
    }
    if (opts.format && opts.format !== entry.configFormat) {
      throw new TypeError(`Format "${opts.format}" does not match client "${entry.id}" format "${entry.configFormat}"`);
    }
    if (transport === 'stdio') {
      const validated = assertValidStdioInputs({
        slug: safeSlug,
        name: opts.name,
        stdioPackage: opts.stdioPackage,
      });
      safeName = validated.name;
      safePkg = validated.stdioPackage;
    } else {
      renderClientRecipe(entry.id, {
        slug: safeSlug,
        name: safeName,
        mcpUrl: safeUrl,
        stdioPackage: null,
      });
    }
    const normalizedClientToken = clientId.toLowerCase();
    const defaultRemoteConfigKind = Object.hasOwn(ALIAS_REMOTE_CONFIG_KINDS, normalizedClientToken)
      ? ALIAS_REMOTE_CONFIG_KINDS[normalizedClientToken]
      : entry.remoteConfigKind;
    format = entry.configFormat;
    remoteConfigKind = opts.remoteConfigKind || defaultRemoteConfigKind;
  } else {
    remoteConfigKind = remoteConfigKind || (format === 'toml' ? 'tomlMcpServers' : format === 'yaml' ? 'gooseYaml' : 'mcpServers');
    if (transport === 'stdio') {
      if (format === 'portal') {
        throw new TypeError('Cannot write portal-only configuration to local filesystem');
      }
      assertValidFormatAndKind(format, remoteConfigKind);
      const validated = assertValidStdioInputs({
        slug: safeSlug,
        name: opts.name,
        stdioPackage: opts.stdioPackage,
      });
      safeName = validated.name;
      safePkg = validated.stdioPackage;
    } else {
      renderClientRecipe(
        {
          id: 'custom-connect',
          aliases: [],
          name: 'Custom Connect Client',
          configPath: resolvedPath,
          configFormat: format,
          transports: ['streamable-http'],
          storeSafe: true,
          docUrl: 'https://modelcontextprotocol.io',
          checkedAt: '2026-12-14',
          remoteCliTemplate: null,
          stdioCliTemplate: null,
          deeplinkTemplate: null,
          remoteConfigKind,
          authModes: ['oauth21_dcr'],
          recommendedOAuthProvider: null,
          fallbackOAuthProviders: ['github'],
          defaultScopes: ['mcp:read', 'mcp:tools'],
          stepsTemplate: ['Connect'],
        },
        { slug: safeSlug, name: safeName, mcpUrl: safeUrl },
      );
    }
  }

  if (format === 'portal') {
    throw new TypeError('Cannot write portal-only configuration to local filesystem');
  }
  if (!SLUG_RE.test(safeSlug)) {
    throw new TypeError(`Invalid slug: ${safeSlug}`);
  }
  assertValidFormatAndKind(format, remoteConfigKind);

  const payload = {
    transport,
    url: transport === 'streamable-http' ? safeUrl : null,
    stdioPackage: transport === 'stdio' ? safePkg : null,
  };
  const existingRaw = readExisting(resolvedPath);
  let nextContent;
  if (format === 'json') {
    nextContent = upsertJsonConfig(existingRaw, remoteConfigKind, safeSlug, payload);
  } else if (format === 'toml') {
    nextContent = remoteConfigKind === 'vibeTomlArray'
      ? upsertVibeTomlArrayConfig(existingRaw, safeSlug, payload)
      : upsertTomlConfig(existingRaw, safeSlug, payload);
  } else if (format === 'yaml') {
    nextContent = upsertYamlConfig(existingRaw, remoteConfigKind, safeSlug, safeName, payload);
  } else {
    throw new TypeError(`Unsupported config format: ${format}`);
  }

  const changed = existingRaw !== nextContent;
  if (dryRun) {
    return {
      changed,
      filePath: resolvedPath,
      backupPath: null,
      format,
      remoteConfigKind,
      transport,
      mode: 0o600,
      preview: nextContent,
    };
  }

  let backupPath = null;
  if (changed) {
    if (opts.backup !== false) {
      backupPath = createBackupIfExists(resolvedPath, existingRaw);
    }
    writeAtomic0600(resolvedPath, nextContent);
  } else if (existingRaw !== null) {
    enforceMode0600(resolvedPath);
  }

  return {
    changed,
    filePath: resolvedPath,
    backupPath,
    format,
    remoteConfigKind,
    transport,
    mode: 0o600,
  };
}

export function removeClientConfig(opts) {
  if (!opts || typeof opts !== 'object' || Array.isArray(opts)) {
    throw new TypeError('removeClientConfig expects an options object');
  }
  if (opts.dryRun !== undefined && typeof opts.dryRun !== 'boolean') {
    throw new TypeError('dryRun must be a boolean when provided');
  }
  const dryRun = opts.dryRun === true;
  const resolvedPath = assertSafeFilePath(opts.filePath);
  const slug = String(opts.slug || '').trim().toLowerCase();
  if (!SLUG_RE.test(slug)) {
    throw new TypeError(`Invalid slug: ${slug}`);
  }
  let format = opts.format;
  let remoteConfigKind = opts.remoteConfigKind;
  if (typeof opts.clientId === 'string' && opts.clientId.trim()) {
    const normalizedClientToken = opts.clientId.trim().toLowerCase();
    const entry = getClient(opts.clientId.trim());
    if (!entry) {
      throw new TypeError(`Unknown AI client: ${opts.clientId}`);
    }
    if (entry.configFormat === 'portal') {
      throw new TypeError(`Client ${entry.id} uses portal UI and has no local config file`);
    }
    if (format && format !== entry.configFormat) {
      throw new TypeError(`Format "${format}" does not match client "${entry.id}" format "${entry.configFormat}"`);
    }
    const defaultRemoteConfigKind = Object.hasOwn(ALIAS_REMOTE_CONFIG_KINDS, normalizedClientToken)
      ? ALIAS_REMOTE_CONFIG_KINDS[normalizedClientToken]
      : entry.remoteConfigKind;
    format = entry.configFormat;
    remoteConfigKind = remoteConfigKind || defaultRemoteConfigKind;
  }
  format = format || 'json';
  remoteConfigKind = remoteConfigKind
    || (format === 'toml' ? 'tomlMcpServers' : format === 'yaml' ? 'gooseYaml' : 'mcpServers');
  assertValidFormatAndKind(format, remoteConfigKind);

  const existingRaw = readExisting(resolvedPath);
  if (existingRaw === null) {
    return {
      changed: false,
      filePath: resolvedPath,
      backupPath: null,
      ...(dryRun ? { preview: null } : {}),
    };
  }

  let res;
  if (format === 'json') {
    res = removeJsonConfig(existingRaw, remoteConfigKind, slug);
  } else if (format === 'toml') {
    res = remoteConfigKind === 'vibeTomlArray'
      ? removeVibeTomlArrayConfig(existingRaw, slug)
      : removeTomlConfig(existingRaw, slug);
  } else if (format === 'yaml') {
    res = removeYamlConfig(existingRaw, remoteConfigKind, slug);
  } else {
    throw new TypeError(`Unsupported config format: ${format}`);
  }

  if (dryRun) {
    return {
      changed: res.changed,
      filePath: resolvedPath,
      backupPath: null,
      preview: res.content,
    };
  }

  let backupPath = null;
  if (res.changed) {
    if (opts.backup !== false) {
      backupPath = createBackupIfExists(resolvedPath, existingRaw);
    }
    writeAtomic0600(resolvedPath, res.content);
  }

  return {
    changed: res.changed,
    filePath: resolvedPath,
    backupPath,
  };
}
