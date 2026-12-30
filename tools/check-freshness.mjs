#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Read-only freshness, doc URL, PRC-redirect, OIDC discovery, and stale checkedAt audit (AAC-13).
// Never called during npm test or PR CI; never auto-edits registry files.

import { realpathSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { AI_CLIENTS, OAUTH_PROVIDERS, isBlockedPrcHost } from '../registry/index.mjs';

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const HEAD_FALLBACK_STATUSES = new Set([403, 405, 501]);
const MS_PER_DAY = 24 * 60 * 60 * 1000;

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
      ['authorization_endpoint', provider.authorizeUrl],
      ['token_endpoint', provider.tokenUrl],
      ...(provider.jwksUrl ? [['jwks_uri', provider.jwksUrl]] : []),
    ];
    for (const [field, expected] of checks) {
      const actual = doc?.[field];
      if (typeof actual !== 'string' || normalizeEndpointUrl(actual) !== normalizeEndpointUrl(expected)) {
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
      oidcFailures: oidcFailures.length,
      datesChecked: staleResults.length,
      staleDates: staleFailures.length,
      totalFindings,
    },
    docResults,
    oidcResults,
    staleResults,
  };
}

export function formatMarkdownSummary(report) {
  const lines = [
    '## Registry Freshness Audit',
    '',
    '| Check | Checked | Findings |',
    '| --- | --- | --- |',
    `| Doc URLs | ${report.counts.docsChecked} | ${report.counts.docFailures} |`,
    `| OIDC discovery | ${report.counts.oidcChecked} | ${report.counts.oidcFailures} |`,
    `| \`checkedAt\` (> ${report.maxAgeDays}d) | ${report.counts.datesChecked} | ${report.counts.staleDates} |`,
    '',
  ];

  const docFailures = report.docResults.filter((r) => !r.ok);
  if (docFailures.length > 0) {
    lines.push('### Doc URL Findings', '', '| Kind | ID | Status | URL | Issue |', '| --- | --- | --- | --- | --- |');
    for (const f of docFailures) {
      lines.push(`| ${f.kind} | \`${f.id}\` | ${f.status ?? 'ERR'} | ${f.url} | ${f.error} |`);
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
      lines.push(`| \`${f.id}\` | ${f.discoveryUrl} | ${detail} |`);
    }
    lines.push('');
  }

  const staleFailures = report.staleResults.filter((r) => r.stale);
  if (staleFailures.length > 0) {
    lines.push('### Stale Dates', '', '| Kind | ID | `checkedAt` | Age (days) |', '| --- | --- | --- | --- |');
    for (const f of staleFailures) {
      lines.push(`| ${f.kind} | \`${f.id}\` | \`${f.checkedAt}\` | ${f.ageDays ?? 'invalid'} |`);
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
