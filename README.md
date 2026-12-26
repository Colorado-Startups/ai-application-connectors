# ai-application-connectors

Open-source (`Apache-2.0`) single source of truth for **20 non-PRC AI desktop and CLI applications** (open-source and open-weight first) and **15 OAuth 2.0 / OIDC auth-capability mappings**, with zero runtime dependencies.

```mermaid
flowchart LR
  R["registry/ai-clients.json<br/>20 non-PRC AI apps"] --> API["Pure ESM API<br/>Zero node:* imports"]
  O["registry/oauth-providers.json<br/>15 OAuth/OIDC providers"] --> API
  API --> CK["character-kit (AAC-4)"]
  API --> PQ["post-quantum-encrypted-logins"]
  API --> WEB["MCP builders & directories"]
```

## What Ships Now (`AAC-1`, `AAC-2`, `AAC-3`)

| Module | Export / File | Purpose |
| --- | --- | --- |
| Canonical 20-AI-app registry | [`registry/ai-clients.json`](registry/ai-clients.json) | 20 unique open-weight-first entries (`hermes` through `windsurf`, including `boodlebox`), alias deduplication, CLI/config recipe templates, and auth-capability fields |
| Canonical 15 OAuth/OIDC metadata | [`registry/oauth-providers.json`](registry/oauth-providers.json) | 15 provider endpoint and capability records (`featured`, `ai-app`, `community`) with PKCE, OIDC, `responseMode`, and `clientAuth` metadata; zero secrets |
| Portable pure-ESM SDK | [`registry/index.mjs`](registry/index.mjs), [`index.mjs`](index.mjs) | Lookup, alias resolution, tier grouping, safe recipe rendering, cross-registry validation, and 23 `PRC_BLOCKED_DOMAINS` egress checks (`node:*`-free, `structuredClone`-free) |
| Atomic `0600` config writers (`AAC-2`) | [`connect/index.mjs`](connect/index.mjs), [`connect/writer.mjs`](connect/writer.mjs) | Node-only subpath (`@colorado-startups/ai-application-connectors/connect`) for comment-preserving JSONC, TOML, and indent-aware YAML upserts/removals with symlink refusal, mode `0600` enforcement, and timestamped `.bak` backups |
| Zero-dep ZIP & directory packagers (`AAC-3`) | [`pack/index.mjs`](pack/index.mjs), [`pack/zip.mjs`](pack/zip.mjs), [`pack/manifests.mjs`](pack/manifests.mjs), [`pack/cli.mjs`](pack/cli.mjs) | Node-only subpath (`@colorado-startups/ai-application-connectors/pack`) for deterministic ZIP builds (`crc32`, path-traversal guards), `server.json`, `.mcpb`, OpenAI Plugin ZIP, M365 Copilot `v1.24`/`v1.4`/`v2.4` (with `1.19`/`v1.3` option), Claude Directory, and multi-directory CLI (`--directory-bundle`) |
| Type declarations | [`registry/index.d.ts`](registry/index.d.ts), [`connect/index.d.ts`](connect/index.d.ts), [`pack/index.d.ts`](pack/index.d.ts), [`index.d.ts`](index.d.ts) | Strict TypeScript definitions |

## Tier Breakdown (20 AI Applications)

| Tier | Count | Canonical IDs |
| --- | --- | --- |
| `oss-team` | `5` | `hermes`, `goose`, `openclaw`, `openhands`, `opencode` |
| `oss-local` | `3` | `jan`, `anythingllm`, `ollama` |
| `everyday` | `6` | `boodlebox`, `claude`, `antigravity`, `openai`, `m365-copilot`, `grok` |
| `ide` | `6` | `zed`, `lmstudio`, `devin`, `github-copilot`, `cursor`, `windsurf` |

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
  getClient,
  getOAuthProvider,
  renderClientRecipe,
  resolveClientId,
  validateRegistry,
} from '@colorado-startups/ai-application-connectors';

const summary = validateRegistry();
// { count: 20, oauthProviderCount: 15, checkedAt: '2026-12-25' }

const canonical = resolveClientId('gemini'); // 'antigravity'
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

| Card | Milestone | Status |
| --- | --- | --- |
| `AAC-1` | Canonical 20-AI-app registry and 15 OAuth/OIDC metadata | Done (#1) |
| `AAC-2` | Atomic `0600` JSONC/TOML/YAML local MCP config writers with `.bak` backups | Done |
| `AAC-3` | Zero-dep ZIP builder and multi-directory MCP packagers | Done |
| `AAC-4` | Re-export via `character-kit` facade and retire duplicated client lists | Todo |

## Local Checks

```bash
npm run check:dashes
npm run typecheck
npm test
```

## Security & License

- Apache-2.0 (`LICENSE`).
- Zero runtime dependencies, zero OAuth client secrets, zero product branding.
- See [`SECURITY.md`](SECURITY.md) and [`THREAT-MODEL.md`](THREAT-MODEL.md).
