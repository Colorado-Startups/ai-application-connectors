# ai-application-connectors

Open-source (`Apache-2.0`) single source of truth for **34 non-PRC AI desktop and CLI applications** (18 open-source and open-weight first, 16 commercial and cloud, with locked Top 7 open and Top 7 closed metadata) and **15 OAuth 2.0 / OIDC auth-capability mappings**, with zero runtime dependencies.

```mermaid
flowchart LR
  R["registry/ai-clients.json<br/>34 non-PRC AI apps"] --> API["Pure ESM API<br/>Zero node:* imports"]
  O["registry/oauth-providers.json<br/>15 OAuth/OIDC providers"] --> API
  API --> CK["character-kit (AAC-4)"]
  API --> PQ["post-quantum-encrypted-logins (AAC-6)"]
  API --> WEB["coloradostartups.org /connect (AAC-8)"]
```

## What Ships Now (`AAC-1`, `AAC-2`, `AAC-3`, `AAC-5`, `AAC-8`, `AAC-9`, `AAC-10`, `AAC-11`, `AAC-12`, `AAC-13`)

| Module | Export / File | Purpose |
| --- | --- | --- |
| Canonical 34-AI-app registry | [`registry/ai-clients.json`](registry/ai-clients.json) | 34 unique open-weight-first entries (`hermes` through `warp`, including `boodlebox`), locked Top 7 Open / Top 7 Closed metadata, legacy `cursor`/`windsurf` aliases, per-OS `configPaths` templates (`darwin`, `linux`, `win32`), CLI/config recipe templates, and auth-capability fields |
| Canonical 15 OAuth/OIDC metadata | [`registry/oauth-providers.json`](registry/oauth-providers.json) | 15 provider endpoint and capability records (`featured`, `ai-app`, `community`) with PKCE, OIDC, `responseMode`, and `clientAuth` metadata; zero secrets |
| Portable pure-ESM SDK | [`registry/index.mjs`](registry/index.mjs), [`index.mjs`](index.mjs) | Lookup, alias resolution, tier grouping, Top 7 featured exports (`getFeaturedClients`), safe recipe rendering (`vibeTomlArray` included), `CONFIG_PLATFORMS` and `configPaths` validation, cross-registry validation, and 23 `PRC_BLOCKED_DOMAINS` egress checks (`node:*`-free, `structuredClone`-free) |
| Atomic `0600` config writers, path detection & CLI (`AAC-2`, `AAC-9`, `AAC-10`) | [`connect/index.mjs`](connect/index.mjs), [`connect/paths.mjs`](connect/paths.mjs), [`connect/writer.mjs`](connect/writer.mjs), [`connect/cli.mjs`](connect/cli.mjs) | Node-only subpath (`@colorado-startups/ai-application-connectors/connect`) and `ai-connectors-connect` CLI `bin` (`list`, `connect`, `disconnect`) for cross-platform `resolveClientConfigPath()` (preferring Kilo `kilo.jsonc` with `kilo.json` fallback), `lstatSync`-only symlink-safe `detectInstalledClients()`, `mcpServersHttp` (`type: "http"` for remote `claude-code` and `jan`), `transport: 'stdio'` writes across all 23 file-based clients (never spawning `npx`), `dryRun: true` previews, and comment-preserving JSONC, TOML (keyed `[mcp_servers.<slug>]` and `[[mcp_servers]]` arrays for Mistral Vibe), and indent-aware YAML upserts/removals with symlink refusal, mode `0600` enforcement, and timestamped `.bak` backups |
| Zero-dep ZIP & directory packagers (`AAC-3`) | [`pack/index.mjs`](pack/index.mjs), [`pack/zip.mjs`](pack/zip.mjs), [`pack/manifests.mjs`](pack/manifests.mjs), [`pack/cli.mjs`](pack/cli.mjs) | Node-only subpath (`@colorado-startups/ai-application-connectors/pack`) and `ai-connectors-pack` CLI `bin` for deterministic ZIP builds (`crc32`, path-traversal guards), `server.json`, `.mcpb`, OpenAI Plugin ZIP, M365 Copilot `v1.24`/`v1.4`/`v2.4` (with `1.19`/`v1.3` option), Claude Directory, and multi-directory CLI (`--directory-bundle`) |
| Release & tarball verification (`AAC-5`) | [`tools/check-pack.mjs`](tools/check-pack.mjs), [`CHANGELOG.md`](CHANGELOG.md), [`.github/workflows/release.yml`](.github/workflows/release.yml) | Offline tarball install, `files` allowlist and subpath verification (`npm run check:pack`), release changelog (`v0.4.0`), and tag-triggered OIDC trusted npm publishing (`--provenance`) |
| Draft 2020-12 JSON Schemas (`AAC-12`) | [`schema/ai-clients.schema.json`](schema/ai-clients.schema.json), [`schema/oauth-providers.schema.json`](schema/oauth-providers.schema.json) | Canonical Draft 2020-12 schemas mirroring `validateRegistry()` and `validateOAuthProvidersRegistry()` for Rust/Tauri, Python/Go, and JSON editors |
| Portability CI (`AAC-11`) | [`test/workerd.test.mjs`](test/workerd.test.mjs), [`test/workerd.capnp`](test/workerd.capnp), [`.github/workflows/ci.yml`](.github/workflows/ci.yml) | Pinned dev-only `workerd` suite (zero `nodejs_compat`) and Node `24`/`26` CI jobs proving zero-`node:*` portability of `.` and `./registry` |
| Freshness & OIDC drift audit (`AAC-13`) | [`tools/check-freshness.mjs`](tools/check-freshness.mjs), [`tools/check-freshness.test.mjs`](tools/check-freshness.test.mjs), [`.github/workflows/freshness-audit.yml`](.github/workflows/freshness-audit.yml) | Zero-dep, read-only doc URL, private/PRC-redirect, exact OIDC Discovery 1.0 `issuer`/endpoint, and stale `checkedAt` audit with offline unit tests and manual/weekly workflow |
| Type declarations | [`registry/index.d.ts`](registry/index.d.ts), [`connect/index.d.ts`](connect/index.d.ts), [`pack/index.d.ts`](pack/index.d.ts), [`index.d.ts`](index.d.ts) | Strict TypeScript definitions |

## Tier Breakdown (34 AI Applications)

| Tier | Count | Canonical IDs |
| --- | --- | --- |
| `oss-team` | `11` | `hermes`, `goose`, `openclaw`, `openhands`, `opencode`, `mistral-vibe`, `kilo`, `cline`, `continue`, `paperclip`, `librechat` |
| `oss-local` | `5` | `jan`, `anythingllm`, `ollama`, `open-webui`, `cherry-studio` |
| `everyday` | `10` | `boodlebox`, `claude`, `gemini`, `antigravity`, `openai`, `grok`, `m365-copilot`, `grok-chat`, `perplexity`, `raycast` |
| `ide` | `8` | `zed`, `lmstudio`, `devin`, `github-copilot`, `kiro`, `codex`, `jetbrains-ai`, `warp` |

## Locked Top 7 Open / Top 7 Closed

| Rank | Open-Source & Open-Weight (`open`) | Closed-Weight & Commercial (`closed`) |
| --- | --- | --- |
| `1` | `hermes` | `devin` |
| `2` | `openclaw` | `openai` |
| `3` | `opencode` | `gemini` |
| `4` | `openhands` | `claude` |
| `5` | `anythingllm` | `m365-copilot` |
| `6` | `goose` | `grok` |
| `7` | `zed` | `codex` |

## OAuth/OIDC Provider Tiers (15 Providers)

| Tier | Count | Canonical IDs |
| --- | --- | --- |
| `featured` | `3` | `huggingface`, `apple`, `github` |
| `ai-app` | `5` | `claude`, `chatgpt`, `google`, `microsoft`, `x` |
| `community` | `7` | `civitai`, `discord`, `gitlab`, `kaggle`, `linkedin`, `slack`, `orcid` |

## Quickstart

```js
import {
  AI_CLIENTS,
  FEATURED_OPEN_CLIENT_IDS,
  getClient,
  getOAuthProvider,
  renderClientRecipe,
  resolveClientId,
  validateRegistry,
} from '@colorado-startups/ai-application-connectors';

const summary = validateRegistry();
// { count: 34, oauthProviderCount: 15, featuredOpenCount: 7, featuredClosedCount: 7, checkedAt: '2026-12-31' }

const canonical = resolveClientId('windsurf'); // 'antigravity'
const hermes = getClient('hermes');
const apple = getOAuthProvider('apple'); // { responseMode: 'form_post', clientAuth: 'apple_client_secret_jwt', ... }

const recipe = renderClientRecipe(hermes, {
  slug: 'my-mcp',
  name: 'My MCP Server',
  mcpUrl: 'https://mcp.example.org/mcp',
  stdioPackage: '@example/my-mcp',
});
```

## Roadmap ([Board #56](https://github.com/orgs/Colorado-Startups/projects/56))

| Card | Priority | Milestone | Status |
| --- | --- | --- | --- |
| `AAC-1` | `P0` | Canonical AI-app registry and 15 OAuth/OIDC metadata | Done ([#1](https://github.com/Colorado-Startups/ai-application-connectors/pull/1)) |
| `AAC-2` | `P0` | Atomic `0600` JSONC/TOML/YAML local MCP config writers with `.bak` backups | Done ([#4](https://github.com/Colorado-Startups/ai-application-connectors/pull/4), [#32](https://github.com/Colorado-Startups/ai-application-connectors/pull/32)) |
| `AAC-3` | `P1` | Zero-dep ZIP builder and multi-directory MCP packagers | Done ([#6](https://github.com/Colorado-Startups/ai-application-connectors/pull/6), [#23](https://github.com/Colorado-Startups/ai-application-connectors/pull/23), [#33](https://github.com/Colorado-Startups/ai-application-connectors/pull/33)) |
| `AAC-4` | `P0` | Re-export `ai-application-connectors` via `character-kit` facade | Done ([character-kit#116](https://github.com/Colorado-Startups/character-kit/pull/116), `v0.3.2` sync [character-kit#159](https://github.com/Colorado-Startups/character-kit/pull/159)) |
| `AAC-5` | `P0` | Package release readiness, CLI `bin` entrypoints, and trusted npm publish | Done ([#22](https://github.com/Colorado-Startups/ai-application-connectors/pull/22), `v0.3.2` [#52](https://github.com/Colorado-Startups/ai-application-connectors/pull/52)) |
| `AAC-6` | `P1` | Adopt `ai-application-connectors` in `post-quantum-encrypted-logins` | Done ([post-quantum-encrypted-logins#48](https://github.com/Colorado-Startups/post-quantum-encrypted-logins/pull/48), `v0.3.2` sync [post-quantum-encrypted-logins#69](https://github.com/Colorado-Startups/post-quantum-encrypted-logins/pull/69)) |
| `AAC-7` | `P1` | Retire duplicated client lists and packagers across Hero Agent fleet | Done (`family-report.mjs`: `30 in 16 -> 0 in 0 repos`, [legallas#278](https://github.com/Colorado-Startups/legallas/pull/278), [webseidon#105](https://github.com/Colorado-Startups/webseidon/pull/105), [character-kit#147](https://github.com/Colorado-Startups/character-kit/pull/147), [colympus#72](https://github.com/Colorado-Startups/colympus/pull/72), [foloki#3](https://github.com/Colorado-Startups/foloki/pull/3), [magelin#3](https://github.com/Colorado-Startups/magelin/pull/3), [songstrider#3](https://github.com/Colorado-Startups/songstrider/pull/3), [vidionys#3](https://github.com/Colorado-Startups/vidionys/pull/3), [vocalrie#3](https://github.com/Colorado-Startups/vocalrie/pull/3), plus 2 private store-app PRs) |
| `AAC-8` | `P0` | Sync 23-app registry, publish npm & wire `coloradostartups.org/connect` parity | Done (`v0.1.2` live on npm, [#27](https://github.com/Colorado-Startups/ai-application-connectors/pull/27), [#28](https://github.com/Colorado-Startups/ai-application-connectors/pull/28), [#30](https://github.com/Colorado-Startups/ai-application-connectors/pull/30), [#35](https://github.com/Colorado-Startups/ai-application-connectors/pull/35), [post-quantum-encrypted-logins#67](https://github.com/Colorado-Startups/post-quantum-encrypted-logins/pull/67), [website#675](https://github.com/Colorado-Startups/website/pull/675)) |
| `AAC-9` | `P1` | Add cross-platform OS config path resolution and installed client detection | Done ([#38](https://github.com/Colorado-Startups/ai-application-connectors/pull/38), `v0.2.0`; Kilo `kilo.jsonc`/`kilo.json` fallback [#51](https://github.com/Colorado-Startups/ai-application-connectors/pull/51), `v0.3.2`) |
| `AAC-10` | `P1` | Add stdio transport writes, dry-run diffs, and universal `connect` CLI | Done ([#39](https://github.com/Colorado-Startups/ai-application-connectors/pull/39), `v0.2.0`; `claude-code`/`jan` `type: "http"` [#51](https://github.com/Colorado-Startups/ai-application-connectors/pull/51), `v0.3.2`) |
| `AAC-11` | `P2` | Add Cloudflare `workerd` and Node 24/26 portability verification to CI | Done ([#41](https://github.com/Colorado-Startups/ai-application-connectors/pull/41), `v0.3.0`) |
| `AAC-12` | `P2` | Publish Draft 2020-12 JSON Schemas for non-JS and Rust consumers | Done ([#42](https://github.com/Colorado-Startups/ai-application-connectors/pull/42), `v0.3.0`) |
| `AAC-13` | `P3` | Add registry freshness, doc URL, and OIDC discovery drift audit | Done ([#43](https://github.com/Colorado-Startups/ai-application-connectors/pull/43), `v0.3.0`) |

## Local Checks

```bash
npm run check:dashes
npm run typecheck
npm test
npm run test:workerd
npm run check:pack
```

Optional live audit (never runs during `npm test` or PR CI):

```bash
npm run audit:freshness
```

## Security & License

- Apache-2.0 (`LICENSE`).
- Zero runtime dependencies, zero OAuth client secrets, zero product branding.
- See [`CHANGELOG.md`](CHANGELOG.md), [`SECURITY.md`](SECURITY.md), and [`THREAT-MODEL.md`](THREAT-MODEL.md).
