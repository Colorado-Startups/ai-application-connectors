// SPDX-License-Identifier: Apache-2.0
// Offline unit tests for tools/check-freshness.mjs (zero real network calls).

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  checkDocUrl,
  checkOidcDiscovery,
  checkStaleDates,
  formatMarkdownSummary,
  runFreshnessAudit,
  safeFetchWithRedirectGuard,
} from './check-freshness.mjs';

function makeResponse(status, { headers = {}, jsonBody = null } = {}) {
  const headerMap = new Map(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return {
    status,
    headers: {
      get: (name) => headerMap.get(String(name).toLowerCase()) ?? null,
    },
    body: {
      cancel: async () => {},
    },
    json: async () => jsonBody,
  };
}

test('safeFetchWithRedirectGuard follows safe HTTPS redirects and blocks HTTP, PRC, credentials, and loops', async () => {
  const calls = [];
  const okFetch = async (url) => {
    calls.push(url);
    if (url === 'https://start.example.org/doc') {
      return makeResponse(302, { headers: { location: '/final' } });
    }
    return makeResponse(200);
  };
  const ok = await safeFetchWithRedirectGuard('https://start.example.org/doc', { fetchImpl: okFetch });
  assert.equal(ok.res.status, 200);
  assert.equal(ok.finalUrl, 'https://start.example.org/final');
  assert.equal(ok.hops, 1);
  assert.deepEqual(calls, ['https://start.example.org/doc', 'https://start.example.org/final']);

  // Reject HTTP downgrade redirect without fetching the HTTP URL.
  const downgradeCalls = [];
  await assert.rejects(
    () => safeFetchWithRedirectGuard('https://start.example.org/doc', {
      fetchImpl: async (url) => {
        downgradeCalls.push(url);
        return makeResponse(301, { headers: { location: 'http://insecure.example.org/doc' } });
      },
    }),
    /Non-HTTPS URL blocked/,
  );
  assert.deepEqual(downgradeCalls, ['https://start.example.org/doc']);

  // Reject PRC-host redirect on intermediate hop without sending request to PRC host.
  const prcCalls = [];
  await assert.rejects(
    () => safeFetchWithRedirectGuard('https://start.example.org/doc', {
      fetchImpl: async (url) => {
        prcCalls.push(url);
        return makeResponse(302, { headers: { location: 'https://chat.deepseek.com/redirect' } });
      },
    }),
    /PRC-blocked host refused/,
  );
  assert.deepEqual(prcCalls, ['https://start.example.org/doc']);

  // Reject redirect loop past maxRedirects.
  await assert.rejects(
    () => safeFetchWithRedirectGuard('https://loop.example.org/0', {
      maxRedirects: 2,
      fetchImpl: async (url) => makeResponse(302, { headers: { location: `${url}x` } }),
    }),
    /Exceeded max redirects/,
  );

  // Reject embedded credentials before calling fetch.
  await assert.rejects(
    () => safeFetchWithRedirectGuard('https://user:pass@example.org/doc', {
      fetchImpl: async () => {
        throw new Error('must not be called');
      },
    }),
    /embedded credentials/,
  );

  // Reject private, loopback, metadata, and IPv6-mapped private hosts before fetch.
  for (const blockedUrl of [
    'https://localhost/doc',
    'https://127.0.0.1/doc',
    'https://10.0.0.1/doc',
    'https://172.16.5.4/doc',
    'https://192.168.1.1/doc',
    'https://169.254.169.254/latest/meta-data/',
    'https://[::1]/doc',
    'https://[::ffff:127.0.0.1]/doc',
    'https://[fe80::1]/doc',
    'https://[fc00::1]/doc',
  ]) {
    await assert.rejects(
      () => safeFetchWithRedirectGuard(blockedUrl, {
        fetchImpl: async () => {
          throw new Error('must not be called');
        },
      }),
      /Private or loopback host refused/,
      `Expected private/loopback block for ${blockedUrl}`,
    );
  }
});

test('checkDocUrl handles 2xx, HEAD 405 fallback to GET, and 404/network errors', async () => {
  const methods = [];
  const fallback = await checkDocUrl(
    { id: 'demo', docUrl: 'https://example.org/docs' },
    {
      kind: 'client',
      fetchImpl: async (_url, init) => {
        methods.push(init.method);
        return init.method === 'HEAD' ? makeResponse(405) : makeResponse(200);
      },
    },
  );
  assert.equal(fallback.ok, true);
  assert.equal(fallback.status, 200);
  assert.deepEqual(methods, ['HEAD', 'GET']);

  const fallback404 = await checkDocUrl(
    { id: 'head-404', docUrl: 'https://example.org/docs-404' },
    {
      kind: 'oauth',
      fetchImpl: async (_url, init) => (init.method === 'HEAD' ? makeResponse(404) : makeResponse(200)),
    },
  );
  assert.equal(fallback404.ok, true);
  assert.equal(fallback404.status, 200);

  const notFound = await checkDocUrl(
    { id: 'missing', docUrl: 'https://example.org/404' },
    { kind: 'oauth', fetchImpl: async () => makeResponse(404) },
  );
  assert.equal(notFound.ok, false);
  assert.equal(notFound.status, 404);
  assert.match(notFound.error, /404/);

  const netErr = await checkDocUrl(
    { id: 'offline', docUrl: 'https://example.org/offline' },
    {
      kind: 'client',
      fetchImpl: async () => {
        throw new Error('ECONNREFUSED');
      },
    },
  );
  assert.equal(netErr.ok, false);
  assert.equal(netErr.status, null);
  assert.match(netErr.error, /ECONNREFUSED/);
});

test('checkOidcDiscovery detects endpoint matches and mismatches', async () => {
  const provider = {
    id: 'demo-idp',
    oidc: true,
    issuer: 'https://idp.example.org',
    authorizeUrl: 'https://idp.example.org/oauth/authorize',
    tokenUrl: 'https://idp.example.org/oauth/token',
    jwksUrl: 'https://idp.example.org/jwks.json',
  };

  const matched = await checkOidcDiscovery(provider, {
    fetchImpl: async (url) => {
      assert.equal(url, 'https://idp.example.org/.well-known/openid-configuration');
      return makeResponse(200, {
        jsonBody: {
          issuer: 'https://idp.example.org',
          authorization_endpoint: 'https://idp.example.org/oauth/authorize',
          token_endpoint: 'https://idp.example.org/oauth/token',
          jwks_uri: 'https://idp.example.org/jwks.json',
        },
      });
    },
  });
  assert.equal(matched.ok, true);
  assert.deepEqual(matched.mismatches, []);

  const drifted = await checkOidcDiscovery(provider, {
    fetchImpl: async () => makeResponse(200, {
      jsonBody: {
        issuer: 'https://idp.example.org',
        authorization_endpoint: 'https://idp.example.org/v2/authorize',
        token_endpoint: 'https://idp.example.org/oauth/token',
        jwks_uri: 'https://idp.example.org/jwks.json',
      },
    }),
  });
  assert.equal(drifted.ok, false);
  assert.equal(drifted.mismatches.length, 1);
  assert.equal(drifted.mismatches[0].field, 'authorization_endpoint');

  const trailingSlashIssuer = await checkOidcDiscovery(provider, {
    fetchImpl: async () => makeResponse(200, {
      jsonBody: {
        issuer: 'https://idp.example.org/',
        authorization_endpoint: 'https://idp.example.org/oauth/authorize',
        token_endpoint: 'https://idp.example.org/oauth/token',
        jwks_uri: 'https://idp.example.org/jwks.json',
      },
    }),
  });
  assert.equal(trailingSlashIssuer.ok, false);
  assert.equal(trailingSlashIssuer.mismatches[0].field, 'issuer');

  const badIssuer = await checkOidcDiscovery(provider, {
    fetchImpl: async () => makeResponse(200, {
      jsonBody: {
        issuer: 'https://other-idp.example.org',
        authorization_endpoint: 'https://idp.example.org/oauth/authorize',
        token_endpoint: 'https://idp.example.org/oauth/token',
        jwks_uri: 'https://idp.example.org/jwks.json',
      },
    }),
  });
  assert.equal(badIssuer.ok, false);
  assert.equal(badIssuer.mismatches[0].field, 'issuer');
});

test('checkStaleDates and runFreshnessAudit summarize clean and drifted reports in Markdown', async () => {
  const now = new Date('2026-12-29T00:00:00Z');
  const stale = checkStaleDates(
    [
      { id: 'fresh', checkedAt: '2026-12-01' },
      { id: 'old', checkedAt: '2026-09-01' },
    ],
    'client',
    { now, maxAgeDays: 90 },
  );
  assert.equal(stale[0].stale, false);
  assert.equal(stale[1].stale, true);
  assert.ok(stale[1].ageDays > 90);

  const report = await runFreshnessAudit({
    clients: [{ id: 'c1', docUrl: 'https://c1.example.org/docs', checkedAt: '2026-12-29' }],
    providers: [
      {
        id: 'p1',
        oidc: true,
        issuer: 'https://p1.example.org',
        authorizeUrl: 'https://p1.example.org/auth',
        tokenUrl: 'https://p1.example.org/token',
        jwksUrl: null,
        docUrl: 'https://p1.example.org/docs',
        checkedAt: '2026-08-01',
      },
      {
        id: 'p2',
        oidc: true,
        issuer: null,
        authorizeUrl: 'https://p2.example.org/auth',
        tokenUrl: 'https://p2.example.org/token',
        jwksUrl: null,
        docUrl: 'https://p2.example.org/docs',
        checkedAt: '2026-12-29',
      },
    ],
    now,
    maxAgeDays: 90,
    fetchImpl: async (url) => {
      if (url.endsWith('/.well-known/openid-configuration')) {
        return makeResponse(200, {
          jsonBody: {
            issuer: 'https://p1.example.org',
            authorization_endpoint: 'https://p1.example.org/auth',
            token_endpoint: 'https://p1.example.org/token-v2',
          },
        });
      }
      return makeResponse(200);
    },
  });

  assert.equal(report.ok, false);
  assert.equal(report.counts.docsChecked, 3);
  assert.equal(report.counts.docFailures, 0);
  assert.equal(report.counts.oidcChecked, 1);
  assert.equal(report.counts.oidcSkipped, 1);
  assert.equal(report.counts.oidcFailures, 1);
  assert.equal(report.counts.staleDates, 1);
  assert.equal(report.counts.totalFindings, 2);

  const md = formatMarkdownSummary(report);
  assert.match(md, /## Registry Freshness Audit/);
  assert.match(md, /### OIDC Discovery Findings/);
  assert.match(md, /### OIDC Discovery Skipped/);
  assert.match(md, /`p2`/);
  assert.match(md, /### Stale Dates/);
  assert.match(md, /token_endpoint/);

  // Escape pipes, HTML brackets, backticks, newlines, and cap long untrusted cells.
  const hostileMd = formatMarkdownSummary({
    ok: false,
    maxAgeDays: 90,
    counts: { docsChecked: 1, docFailures: 1, oidcChecked: 1, oidcFailures: 1, datesChecked: 0, staleDates: 0, totalFindings: 2 },
    docResults: [{
      kind: 'client',
      id: 'evil',
      url: 'https://example.org/doc',
      status: 500,
      ok: false,
      error: `line1\n| <script>alert(\`x\`)</script> ${'a'.repeat(300)}`,
    }],
    oidcResults: [{
      id: 'evil-idp',
      discoveryUrl: 'https://idp.example.org/.well-known/openid-configuration',
      ok: false,
      mismatches: [{ field: 'issuer', expected: 'https://idp.example.org', actual: 'x|<img src=x>`y`\nnext' }],
      error: 'mismatch',
    }],
    staleResults: [],
  });
  assert.equal(hostileMd.includes('<script>'), false);
  assert.equal(hostileMd.includes('<img'), false);
  assert.ok(hostileMd.includes('&lt;script&gt;'));
  assert.ok(hostileMd.includes('\\|'));
  assert.ok(hostileMd.includes('...'));
});
