#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Read-only freshness, doc URL, PRC-redirect, OIDC discovery, and stale checkedAt audit (AAC-13).
// Never called during npm test or PR CI; never auto-edits registry files.

import { realpathSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { AI_CLIENTS, OAUTH_PROVIDERS, isBlockedPrcHost } from '../registry/index.mjs';

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const HEAD_FALLBACK_STATUSES = new Set([403, 404, 405, 501]);
const MS_PER_DAY = 24 * 60 * 60 * 1000;

function isPrivateOrLoopbackIpv4(octets) {
  const [a, b] = octets;
  return (
    a === 0
    || a === 10
    || a === 127
    || (a === 100 && b >= 64 && b <= 127)
    || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168)
  );
}

function parseIpv4Octets(host) {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!match) return null;
  const octets = match.slice(1).map((part) => Number(part));
  return octets.every((n) => n >= 0 && n <= 255) ? octets : null;
}

function isPrivateOrLoopbackHost(rawHostname) {
  const host = String(rawHostname || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (!host) return true;
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    return true;
  }
  const v4 = parseIpv4Octets(host);
  if (v4) {
    return isPrivateOrLoopbackIpv4(v4);
  }
  if (host.includes(':')) {
    if (host === '::' || host === '::1' || /^0*(?::0*){0,7}:0*1?$/.test(host)) {
      return true;
    }
    const firstHextet = Number.parseInt(host.split(':')[0] || '0', 16);
    if ((firstHextet & 0xfe00) === 0xfc00 || (firstHextet & 0xffc0) === 0xfe80) {
      return true;
    }
    const mappedDotted = /^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/.exec(host);
    if (mappedDotted) {
      const mappedV4 = parseIpv4Octets(mappedDotted[1]);
      if (mappedV4 && isPrivateOrLoopbackIpv4(mappedV4)) return true;
    }
    const mappedHex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(host);
    if (mappedHex) {
      const hi = Number.parseInt(mappedHex[1], 16);
      const lo = Number.parseInt(mappedHex[2], 16);
      const mappedV4 = [(hi >> 8) & 0xff, hi & 0xff, (lo >> 8) & 0xff, lo & 0xff];
      if (isPrivateOrLoopbackIpv4(mappedV4)) return true;
    }
  }
  return false;
}

function assertSafeTargetUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`Invalid URL: ${String(rawUrl)}`);
  }
  if (parsed.protocol !== 'https:') {
    throw new Error(`Non-HTTPS URL blocked: ${parsed.toString()}`);
  }
  if (parsed.username || parsed.password) {
    throw new Error(`URL with embedded credentials blocked: ${parsed.origin}${parsed.pathname}`);
  }
  if (isPrivateOrLoopbackHost(parsed.hostname)) {
    throw new Error(`Private or loopback host refused: ${parsed.hostname}`);
  }
  if (isBlockedPrcHost(parsed.hostname)) {
    throw new Error(`PRC-blocked host refused: ${parsed.hostname}`);
  }
  return parsed.toString();
}

export async function safeFetchWithRedirectGuard(url, {
  fetchImpl = globalThis.fetch,
  method = 'GET',
  maxRedirects = 5,
  timeoutMs = 10000,
} = {}) {
  if (typeof fetchImpl !== 'function') {
    throw new TypeError('fetchImpl must be a function');
  }
  let currentUrl = assertSafeTargetUrl(url);
  let currentMethod = method;
  let hops = 0;

  while (true) {
    const reqInit = {
      method: currentMethod,
      redirect: 'manual',
      headers: {
        'user-agent': 'ai-application-connectors-freshness-audit/1.0',
      },
      ...(timeoutMs > 0 && typeof AbortSignal?.timeout === 'function'
        ? { signal: AbortSignal.timeout(timeoutMs) }
        : {}),
    };
    const res = await fetchImpl(currentUrl, reqInit);
    if (!REDIRECT_STATUSES.has(res.status)) {
      return { res, finalUrl: currentUrl, hops };
    }
    res.body?.cancel?.().catch(() => {});
    const location = res.headers?.get?.('location');
    if (!location) {
      throw new Error(`Redirect HTTP ${res.status} missing Location header at ${currentUrl}`);
    }
    if (hops >= maxRedirects) {
      throw new Error(`Exceeded max redirects (${maxRedirects}) starting from ${url}`);
    }
    const nextUrl = new URL(location, currentUrl).toString();
    currentUrl = assertSafeTargetUrl(nextUrl);
    if (res.status === 303 && currentMethod !== 'GET' && currentMethod !== 'HEAD') {
      currentMethod = 'GET';
    }
    hops += 1;
  }
}

export async function checkDocUrl(entry, opts = {}) {
  const kind = opts.kind || 'client';
  const targetUrl = entry.docUrl;
  try {
    let { res, finalUrl, hops } = await safeFetchWithRedirectGuard(targetUrl, {
      ...opts,
      method: 'HEAD',
    });
    if (HEAD_FALLBACK_STATUSES.has(res.status)) {
      res.body?.cancel?.().catch(() => {});
      ({ res, finalUrl, hops } = await safeFetchWithRedirectGuard(targetUrl, {
        ...opts,
        method: 'GET',
      }));
    }
    res.body?.cancel?.().catch(() => {});
    const ok = res.status >= 200 && res.status < 300;
    return {
      kind,
      id: entry.id,
      url: targetUrl,
      finalUrl,
      status: res.status,
      hops,
      ok,
      error: ok ? null : `Unexpected HTTP status ${res.status}`,
    };
  } catch (err) {
    return {
      kind,
      id: entry.id,
      url: targetUrl,
      finalUrl: null,
      status: null,
      hops: 0,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

function normalizeEndpointUrl(rawUrl) {
  return String(rawUrl || '').trim().replace(/\/+$/, '');
}

export async function checkOidcDiscovery(provider, opts = {}) {
  const issuerBase = String(provider.issuer || '').replace(/\/+$/, '');
  const discoveryUrl = `${issuerBase}/.well-known/openid-configuration`;
  try {
    const { res, finalUrl } = await safeFetchWithRedirectGuard(discoveryUrl, {
      ...opts,
      method: 'GET',
    });
    if (res.status < 200 || res.status >= 300) {
      res.body?.cancel?.().catch(() => {});
      return {
        id: provider.id,
        discoveryUrl,
        finalUrl,
        status: res.status,
        ok: false,
        mismatches: [],
        error: `Unexpected HTTP status ${res.status}`,
      };
    }
    const doc = await res.json();
    const mismatches = [];
    const checks = [
      ['issuer', provider.issuer],
      ['authorization_endpoint', provider.authorizeUrl],
      ['token_endpoint', provider.tokenUrl],
      ...(provider.jwksUrl ? [['jwks_uri', provider.jwksUrl]] : []),
    ];
    for (const [field, expected] of checks) {
      const actual = doc?.[field];
      const matches = typeof actual === 'string' && (
        field === 'issuer'
          ? actual === expected
          : normalizeEndpointUrl(actual) === normalizeEndpointUrl(expected)
      );
      if (!matches) {
        mismatches.push({
          field,
          expected,
          actual: actual ?? null,
        });
      }
    }
    return {
      id: provider.id,
      discoveryUrl,
      finalUrl,
      status: res.status,
      ok: mismatches.length === 0,
      mismatches,
      error: mismatches.length === 0 ? null : `${mismatches.length} OIDC endpoint mismatch(es)`,
    };
  } catch (err) {
    return {
      id: provider.id,
      discoveryUrl,
      finalUrl: null,
      status: null,
      ok: false,
      mismatches: [],
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export function checkStaleDates(entries, kind, { now = new Date(), maxAgeDays = 90 } = {}) {
  const nowMs = now instanceof Date ? now.getTime() : Date.parse(String(now));
  if (Number.isNaN(nowMs)) {
    throw new TypeError(`Invalid now timestamp: ${String(now)}`);
  }
  if (!Number.isFinite(maxAgeDays) || maxAgeDays < 0) {
    throw new TypeError(`maxAgeDays must be a non-negative number: ${String(maxAgeDays)}`);
  }
  return entries.map((entry) => {
    const parsedMs = Date.parse(`${entry.checkedAt}T00:00:00Z`);
    if (Number.isNaN(parsedMs)) {
      return {
        kind,
        id: entry.id,
        checkedAt: entry.checkedAt,
        ageDays: null,
        stale: true,
        error: `Invalid checkedAt date: ${entry.checkedAt}`,
      };
    }
    const ageDays = Math.floor((nowMs - parsedMs) / MS_PER_DAY);
    const stale = ageDays > maxAgeDays;
    return {
      kind,
      id: entry.id,
      checkedAt: entry.checkedAt,
      ageDays,
      stale,
      error: stale ? `checkedAt is ${ageDays} days old (> ${maxAgeDays})` : null,
    };
  });
}

export async function runFreshnessAudit({
  clients = AI_CLIENTS,
  providers = OAUTH_PROVIDERS,
  fetchImpl = globalThis.fetch,
  now = new Date(),
  maxAgeDays = 90,
  timeoutMs = 10000,
  maxRedirects = 5,
} = {}) {
  const fetchOpts = { fetchImpl, timeoutMs, maxRedirects };
  const docResults = [];
  for (const client of clients) {
    docResults.push(await checkDocUrl(client, { ...fetchOpts, kind: 'client' }));
  }
  for (const provider of providers) {
    docResults.push(await checkDocUrl(provider, { ...fetchOpts, kind: 'oauth' }));
  }

  const oidcTargets = providers.filter((p) => p.oidc === true && typeof p.issuer === 'string' && p.issuer.length > 0);
  const oidcSkipped = providers
    .filter((p) => p.oidc === true && (typeof p.issuer !== 'string' || p.issuer.length === 0))
    .map((p) => ({ id: p.id, reason: 'issuer unset in registry' }));
  const oidcResults = [];
  for (const provider of oidcTargets) {
    oidcResults.push(await checkOidcDiscovery(provider, fetchOpts));
  }

  const staleResults = [
    ...checkStaleDates(clients, 'client', { now, maxAgeDays }),
    ...checkStaleDates(providers, 'oauth', { now, maxAgeDays }),
  ];

  const docFailures = docResults.filter((r) => !r.ok);
  const oidcFailures = oidcResults.filter((r) => !r.ok);
  const staleFailures = staleResults.filter((r) => r.stale);
  const totalFindings = docFailures.length + oidcFailures.length + staleFailures.length;

  return {
    ok: totalFindings === 0,
    checkedAt: (now instanceof Date ? now : new Date(now)).toISOString(),
    maxAgeDays,
    counts: {
      docsChecked: docResults.length,
      docFailures: docFailures.length,
      oidcChecked: oidcResults.length,
      oidcSkipped: oidcSkipped.length,
      oidcFailures: oidcFailures.length,
      datesChecked: staleResults.length,
      staleDates: staleFailures.length,
      totalFindings,
    },
    docResults,
    oidcResults,
    oidcSkipped,
    staleResults,
  };
}

function mdCell(value, maxLen = 240) {
  const flat = String(value ?? '').replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim();
  const capped = flat.length > maxLen ? `${flat.slice(0, maxLen - 3)}...` : flat;
  return capped
    .replaceAll('\\', '\\\\')
    .replaceAll('|', '\\|')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('`', '\\`');
}

export function formatMarkdownSummary(report) {
  const lines = [
    '## Registry Freshness Audit',
    '',
    '| Check | Checked | Findings |',
    '| --- | --- | --- |',
    `| Doc URLs | ${report.counts.docsChecked} | ${report.counts.docFailures} |`,
    `| OIDC discovery | ${report.counts.oidcChecked} (${report.counts.oidcSkipped ?? 0} skipped) | ${report.counts.oidcFailures} |`,
    `| \`checkedAt\` (> ${report.maxAgeDays}d) | ${report.counts.datesChecked} | ${report.counts.staleDates} |`,
    '',
  ];

  const docFailures = report.docResults.filter((r) => !r.ok);
  if (docFailures.length > 0) {
    lines.push('### Doc URL Findings', '', '| Kind | ID | Status | URL | Issue |', '| --- | --- | --- | --- | --- |');
    for (const f of docFailures) {
      lines.push(`| ${mdCell(f.kind)} | \`${mdCell(f.id)}\` | ${mdCell(f.status ?? 'ERR')} | ${mdCell(f.url)} | ${mdCell(f.error)} |`);
    }
    lines.push('');
  }

  const oidcFailures = report.oidcResults.filter((r) => !r.ok);
  if (oidcFailures.length > 0) {
    lines.push('### OIDC Discovery Findings', '', '| Provider | Discovery URL | Issue |', '| --- | --- | --- |');
    for (const f of oidcFailures) {
      const detail = f.mismatches.length > 0
        ? f.mismatches.map((m) => `${m.field}: expected ${m.expected}, got ${m.actual}`).join('; ')
        : f.error;
      lines.push(`| \`${mdCell(f.id)}\` | ${mdCell(f.discoveryUrl)} | ${mdCell(detail)} |`);
    }
    lines.push('');
  }

  if (Array.isArray(report.oidcSkipped) && report.oidcSkipped.length > 0) {
    lines.push('### OIDC Discovery Skipped (No Issuer Configured)', '', '| Provider | Reason |', '| --- | --- |');
    for (const s of report.oidcSkipped) {
      lines.push(`| \`${mdCell(s.id)}\` | ${mdCell(s.reason)} |`);
    }
    lines.push('');
  }

  const staleFailures = report.staleResults.filter((r) => r.stale);
  if (staleFailures.length > 0) {
    lines.push('### Stale Dates', '', '| Kind | ID | `checkedAt` | Age (days) |', '| --- | --- | --- | --- |');
    for (const f of staleFailures) {
      lines.push(`| ${mdCell(f.kind)} | \`${mdCell(f.id)}\` | \`${mdCell(f.checkedAt)}\` | ${mdCell(f.ageDays ?? 'invalid')} |`);
    }
    lines.push('');
  }

  if (report.ok) {
    lines.push('All doc URLs, OIDC discovery endpoints, and `checkedAt` dates passed.');
  }
  return `${lines.join('\n')}\n`;
}

function parseFreshnessCli(argv) {
  let markdown = false;
  let json = false;
  let maxAgeDays = 90;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--markdown') markdown = true;
    else if (arg === '--json') json = true;
    else if (arg === '--max-age-days') {
      const raw = argv[i + 1];
      if (!raw || !/^\d+$/.test(raw)) {
        throw new Error('Expected non-negative integer after --max-age-days');
      }
      maxAgeDays = Number(raw);
      i += 1;
    } else {
      throw new Error(`Unknown flag: ${arg}`);
    }
  }
  return { markdown, json, maxAgeDays };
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
    const opts = parseFreshnessCli(process.argv.slice(2));
    const report = await runFreshnessAudit({ maxAgeDays: opts.maxAgeDays });
    if (opts.json) {
      process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    } else {
      process.stdout.write(formatMarkdownSummary(report));
    }
    process.exitCode = report.ok ? 0 : 1;
  } catch (err) {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    process.exitCode = 2;
  }
}
