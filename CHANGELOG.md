# Changelog

All notable changes to `@colorado-startups/ai-application-connectors` are recorded here.

## Versioning Policy

- Pre-1.0 (`0.x.y`): minor bumps may introduce breaking changes; patch bumps are backwards-compatible fixes.
- Starting at `1.0.0`: follows [Semantic Versioning 2.0.0](https://semver.org/).
- Git release tags use the form `vX.Y.Z` and must match `package.json` `version`.

## [0.4.1] - 2027-01-01

Patch release deduplicating `openai` / `codex` shared Codex TOML discovery and aligning `librechat` setup-step wording with its `mcpServersHttp` recipe.

### Fixed

- **Deduplicated Codex TOML discovery (`connect/paths.mjs`):** When both `openai` and `codex` are present in a `detectInstalledClients()` / `list --installed` scan, `openai` reports `reason: 'portal_only'` instead of double-counting `~/.codex/config.toml` alongside `codex`. Explicit legacy `clientIds: ['openai']`, `resolveClientConfigPath('openai')`, and `writeClientConfig({ clientId: 'openai' })` remain unchanged.
- **LibreChat step wording (`registry/ai-clients.json`):** Updated `librechat.stepsTemplate` to specify `type http (Streamable HTTP)` matching its `mcpServersHttp` recipe.

## [0.4.0] - 2027-01-01

Minor release expanding the canonical non-PRC AI client registry from 23 to 33 applications (`schemaVersion` `1.3.0`), adding 10 non-PRC apps from Colorado Startups' Q4 2026 roster while preserving strict `PRC_BLOCKED_DOMAINS` and `PRC_EXCLUDED_TOKENS` guardrails, promoting `codex` into Top 7 closed slot 7, and keeping `boodlebox` as a non-featured compatibility entry.

### Added

- **4 Light Side (`localOpenWeight: true`, `oss: true`) entries (`17` total):** `open-webui`, `continue` (recipe-only `continueYaml` sequence), `paperclip`, and `librechat` (`mcpServersHttp` emitting `type: "http"` for Streamable HTTP). (`cherry-studio` is excluded because it is PRC-headquartered and its docs redirect to a `.cn` domain.)
- **6 Dark Side (`localOpenWeight: false`, `oss: false`) entries (`16` total):** `codex` (file-based TOML, `recommended: false` matching all closed clients), `grok-chat`, `perplexity`, `jetbrains-ai`, `raycast`, and `warp` (file-based JSON).
- **New recipe kind `continueYaml`:** Added to `registry/index.mjs`, `registry/index.d.ts`, and `schema/ai-clients.schema.json` to emit Continue's documented `mcpServers:` YAML list format (`- name: ...`, `type: streamable-http`, `url:` for remote; `command: npx`, `args:` for stdio).

### Changed

- **Featured Top 7 closed roster:** Replaced `boodlebox` with `codex` at rank `7` (`boodlebox` remains in the registry with `recommended: false`, `featuredGroup: null`, `featuredRank: null` for backwards compatibility).
- **Alias split for `codex`:** Removed `codex`, `codex-desktop`, and `codex-cli` aliases from `openai` (now owned by `codex`). Both `openai` and `codex` intentionally keep `configFormat: "toml"` targeting `~/.codex/config.toml` for backwards compatibility with existing `openai` connect callers and tests.
- **Tiers and counts:** `33` clients total (`11` `oss-team`, `4` `oss-local`, `10` `everyday`, `8` `ide`; `23` file-based, `10` portal).

## [0.3.2] - 2026-12-30

Patch release emitting `type: "http"` for remote `claude-code` and `jan` Streamable HTTP configs (`#49`) and preferring Kilo Code's default `kilo.jsonc` with `kilo.json` fallback (`#50`) (`#51`).

### Fixed

- **Remote `claude-code` and `jan` Streamable HTTP configs (`#49`, `#51`)**: Added `mcpServersHttp` (`{ mcpServers: { [slug]: { type: "http", url } } }`) to `registry/ai-clients.json` (`jan`), `schema/ai-clients.schema.json`, `registry/index.d.ts`, `registry/index.mjs`, and `connect/writer.mjs`. Preserved the `claude-code` variant in `connect/cli.mjs` and `connect/writer.mjs` (`ALIAS_REMOTE_CONFIG_KINDS`) so remote `claude-code` and `jan` configs emit `type: "http"` while `claude` and `claude-desktop` keep url-only `mcpServers`.
- **Kilo default `kilo.jsonc` with `kilo.json` fallback (`#50`, `#51`)**: Updated `kilo` `configPath`, per-OS `configPaths`, and `stepsTemplate` in `registry/ai-clients.json` to `~/.config/kilo/kilo.jsonc` (refreshing `checkedAt` to `2026-12-30`) and added `lstatSync`-only fallback resolution in `connect/paths.mjs` (`CLIENT_FALLBACK_CONFIG_PATHS`) so `resolveClientConfigPath` and `detectInstalledClients` prefer `kilo.jsonc`, fall back to `kilo.json` when `kilo.jsonc` is missing, and refuse symlinked `kilo.jsonc` or `kilo.json`.

## [0.3.1] - 2026-12-29

Patch release replacing 4 broken documentation URLs across the AI client and OAuth provider registries and populating OIDC `issuer` and `jwksUrl` metadata for 6 OIDC providers (`#47`).

### Fixed

- **4 broken `docUrl` entries (`#47`)**: Updated `kilo` (`https://kilo.ai/docs/automate/mcp/using-in-kilo-code`), `boodlebox` (`https://help.boodlebox.ai/article/connect-mcp-server`), `civitai` (`https://developer.civitai.com/site/oauth/`), and `orcid` (`https://info.orcid.org/documentation/api-tutorials/`), refreshing `checkedAt` to `2026-12-29`.

### Added

- **6 OIDC `issuer` and `jwksUrl` entries (`#47`)**: Populated canonical OIDC discovery `issuer` and `jwksUrl` values for `huggingface`, `google`, `gitlab`, `linkedin`, `slack`, and `orcid` in `registry/oauth-providers.json` (keeping `microsoft` `issuer: null` for multi-tenant `/common`).

## [0.3.0] - 2026-12-29

Minor release adding Cloudflare `workerd` and Node `24`/`26` CI portability checks (`AAC-11`), Draft `2020-12` JSON Schemas (`AAC-12`), and the offline-tested registry freshness, doc URL, and OIDC discovery drift audit (`AAC-13`) (`#41`, `#42`, `#43`).

### Added

- **Cloudflare `workerd` and Node `24`/`26` portability CI (`AAC-11`, `#41`)**: Added pinned dev-only `workerd@1.20261227.1` (zero runtime `dependencies`), pure zero-`nodejs_compat` portability suite (`test/workerd.test.mjs`, `test/workerd.capnp`, `npm run test:workerd`), and Node `24` LTS + Node `26` jobs in `.github/workflows/ci.yml` (`ci` and `ci-node24`).
- **Draft `2020-12` JSON Schemas (`AAC-12`, `#42`)**: Exported `./schema/ai-clients.schema.json` and `./schema/oauth-providers.schema.json` (`25` packed files, `8` exports), matching `validateRegistry()` and `validateOAuthProvidersRegistry()` rules including portable POSIX/Win32 `configPaths`, portal `configPaths: null`, featured metadata parity, and case-insensitive internationalized `httpsUrl` syntax, with offline parity tests in `registry/registry.test.mjs` and tarball checks in `tools/check-pack.mjs`.
- **Registry freshness and OIDC discovery drift audit (`AAC-13`, `#43`)**: Added zero-dep, read-only `tools/check-freshness.mjs` (`npm run audit:freshness`) with manual redirect guards (`<= 5` hops, rejecting non-`https:`, embedded credentials, private/loopback/metadata/IPv6-mapped IPs, and PRC hosts before each hop), `HEAD` -> `GET` fallback on `403`/`404`/`405`/`501`, exact OIDC Discovery 1.0 `issuer` and endpoint matching, `oidcSkipped` reporting for issuer-less `oidc: true` providers, stale `checkedAt` (`> 90d`) checks, `mdCell()`-escaped Markdown summaries, offline `tools/check-freshness.test.mjs`, and manual/weekly `.github/workflows/freshness-audit.yml` (never runs on PRs or `npm test`).

## [0.2.0] - 2026-12-29

Minor release shipping cross-platform OS config path resolution and symlink-safe detection (`AAC-9`), `transport: 'stdio'` config writes and `dryRun: true` previews (`AAC-10`), and the zero-dependency `ai-connectors-connect` CLI `bin` (`#38`, `#39`).

### Added

- **Per-OS `configPaths` and symlink-safe detection (`AAC-9`, `#38`)**: Added `configPaths` (`darwin`, `linux`, `win32`) templates to all 21 file-based clients (`null` on both portal-only clients) and `CONFIG_PLATFORMS` in `@colorado-startups/ai-application-connectors/registry` (and root `.`), plus `resolveClientConfigPath()` (with `claude-code` alias handling and isolated env lookups) and `lstatSync`-only symlink-safe `detectInstalledClients()` in `@colorado-startups/ai-application-connectors/connect`.
- **Stdio transport writes and `dryRun: true` previews (`AAC-10`, `#39`)**: Added `transport: 'stdio'` support across all 13 `remoteConfigKind`s (all 21 file-based clients) matching `renderClientRecipe(...).stdioConfig`, zero `child_process` imports and zero `npx` spawning, strict `PACKAGE_RE` / `..` / control-char guards, fail-closed `transport`/`mcpUrl`/`stdioPackage` mutual exclusion before disk access, array-aware `jsonDeepEqual`, and `dryRun: true` previews on both `writeClientConfig` and `removeClientConfig` with zero disk mutations.
- **`ai-connectors-connect` CLI `bin` (`AAC-10`, `#39`)**: Added executable zero-dep `connect/cli.mjs` supporting `list [--installed]`, `connect`, and `disconnect` (reusing `resolveClientConfigPath()` and installed Claude Code fallback when `--file` is omitted), rejecting blank/duplicate flags and portal-only clients with exit code `2`.

### Changed

- **Roadmap docs sync (`AAC-7`, `#36`, `#37`)**: Marked `AAC-7` `Done` (`0 in 0 repos`) and synced `AAC-8` status in `README.md`.

## [0.1.2] - 2026-12-29

Patch release fixing unsupported stdioPackage validation, YAML |+/>+ trailing blank-line preservation, CLI top-level tools inheritance, pack/index.d.ts typecheck coverage, and TypeScript 7.0.2 dev tooling (#32, #33, #2).

### Fixed

- **Unsupported `stdioPackage` guard (`#8`, `#32`)**: Removed `stdioPackage` from `WriteClientConfigOptions` in `connect/index.d.ts`, rejected non-null, non-empty `stdioPackage` in `writeClientConfig()` with a `TypeError` before touching disk, and passed `stdioPackage: null` to `renderClientRecipe()`.
- **YAML `|+`/`>+` block-scalar preservation (`#13`, `#32`)**: Replaced `.trimEnd()` truncation in `upsertYamlConfig` and `removeYamlConfig` with exact `splitYamlLines` / `formatYamlLines`, added keep-chomping block-scalar detection (including untrimmed `parentIndent` for sequence mappings), and preserved untouched trailing blank lines at EOF, before `...`, and inside sections.
- **CLI top-level `tools` inheritance (`#12`, `#33`)**: Updated `runPackCli()` in `pack/cli.mjs` to fall back to `raw.tools` when nested `mcpb.tools`, `openai.tools`, or `m365.tools` is `undefined` while preserving explicit override and empty `[]` arrays.
- **`pack/index.d.ts` typecheck coverage (`#15`, `#33`)**: Added `pack/index.d.ts` to `tsconfig.json` `include`, updated `DirectoryPackageConfig` to accept either top-level `ServerJsonConfig` fields or nested `serverJson: ServerJsonConfig` with top-level `name | title`, and added compile-time `@ts-expect-error` checks in `test/types.test.ts`.

### Changed

- **Dev dependency bump (`#2`)**: Upgraded `typescript` from `6.0.3` to `7.0.2` (zero runtime dependencies).

## [0.1.1] - 2026-12-29

Patch release fixing Streamable HTTP config output for Gemini CLI and Cline (`#29`) and format/kind validation plus temp-file cleanup in `./connect` (`#14`).

### Fixed

- **Gemini CLI and Cline Streamable HTTP configs (`#29`)**: Added `geminiHttpUrl` (`{ "httpUrl": "<mcpUrl>" }`) for `gemini` and `clineStreamableHttp` (`{ "type": "streamableHttp", "url": "<mcpUrl>" }`) for `cline` across `registry/ai-clients.json`, `registry/index.{mjs,d.ts}`, and `connect/writer.mjs`, preserving `stdio` rendering (`command: "npx"`).
- **Format/kind mismatch guards (`#14`)**: Validated `remoteConfigKind` against `format` in `writeClientConfig` and `removeClientConfig` (`JSON_KINDS` for `json`, `tomlMcpServers`/`vibeTomlArray` for `toml`, `gooseYaml`/`hermesYaml` for `yaml`), throwing `TypeError` on mismatches or `clientId`/`format` conflicts before reading or writing disk.
- **Atomic write cleanup (`#14`)**: Closed open descriptors on error and unlinked `.ai-connectors-*.tmp` files (ignoring `ENOENT`) inside `writeAtomic0600` when `writeFileSync`, `fchmodSync`, or `renameSync` throws.

## [0.1.0] - 2026-12-28

Initial release covering the canonical 23-app registry (with locked Top 7 open/closed metadata), atomic config writers, deterministic MCP packagers, CLI `bin`, and OIDC trusted publishing workflow.

| Milestone | PRs | Summary |
| --- | --- | --- |
| `AAC-1` | [#1](https://github.com/Colorado-Startups/ai-application-connectors/pull/1) | Canonical non-PRC AI app registry, 15 OAuth/OIDC provider capability mappings, and portable pure-ESM SDK |
| `AAC-2` | [#4](https://github.com/Colorado-Startups/ai-application-connectors/pull/4), [#17](https://github.com/Colorado-Startups/ai-application-connectors/pull/17), [#19](https://github.com/Colorado-Startups/ai-application-connectors/pull/19) | Node-only `./connect` atomic `0600` JSONC, TOML, and YAML local MCP config writer |
| `AAC-3` | [#6](https://github.com/Colorado-Startups/ai-application-connectors/pull/6), [#18](https://github.com/Colorado-Startups/ai-application-connectors/pull/18), [#20](https://github.com/Colorado-Startups/ai-application-connectors/pull/20), [#23](https://github.com/Colorado-Startups/ai-application-connectors/pull/23) | Node-only `./pack` zero-dep ZIP builder, multi-directory packagers, and CLI |
| `AAC-5` | [#22](https://github.com/Colorado-Startups/ai-application-connectors/pull/22) | `ai-connectors-pack` CLI `bin`, `npm run check:pack`, `CHANGELOG.md`, and OIDC trusted npm publish workflow |
| `AAC-8` | Issue [#26](https://github.com/Colorado-Startups/ai-application-connectors/issues/26) | Sync canonical 23 2026 AI app families, locked Top 7 open/closed metadata, legacy `cursor`/`windsurf` aliases, and `vibeTomlArray` writer |

### Added

- **Registry & portable SDK (`AAC-1`, `AAC-8`)**: `registry/ai-clients.json` (`schemaVersion` `1.1.0`, 23 unique non-PRC AI desktop and CLI apps, 13 open-weight first and 10 commercial/cloud, locked Top 7 Open / Top 7 Closed featured sets, legacy `cursor` -> `grok` and `windsurf` -> `antigravity` aliases), `registry/oauth-providers.json` (15 OAuth 2.0 / OIDC provider capability mappings with zero secrets), `.` and `./registry` pure-ESM exports (zero `node:*` imports, zero `structuredClone`), `FEATURED_*` constants and `getFeaturedClients()`, 23 `PRC_BLOCKED_DOMAINS` egress checks, and strict TypeScript declarations.
- **Local config writer (`AAC-2`, `AAC-8`)**: `@colorado-startups/ai-application-connectors/connect` for comment-preserving JSONC, TOML (keyed `[mcp_servers.<slug>]` and `[[mcp_servers]]` array-of-tables via `vibeTomlArray`), and indent-aware YAML upserts and removals with symlink refusal, `0600` enforcement via `O_CREAT | O_EXCL` temp file + `fchmod` + atomic rename, timestamped `.bak` backups, escaped/quoted TOML and YAML key handling, inline-table support, and YAML document-boundary guards.
- **ZIP & multi-directory packagers (`AAC-3`)**: `@colorado-startups/ai-application-connectors/pack` for deterministic ZIP builds (`crc32`, path-traversal guards), `server.json`, `.mcpb`, OpenAI Plugin ZIP, M365 Copilot (`v1.24`/`v1.4`/`v2.4` and `1.19`/`v1.3`), Claude Directory, `buildDirectoryPackage()` with alias resolution and `clientIds` validation, and `pack/cli.mjs` with `realpathSync` asset containment and manifest ID/path validation.
- **M365 `developer.name` cap (`#23`)**: Truncates `manifestJson.developer.name` to 32 Unicode code points without splitting UTF-16 surrogate pairs for both explicit values and `name` fallbacks across Teams `v1.19` and `v1.24`.
- **Packaging, CLI `bin`, and trusted publishing (`AAC-5`)**:
  - `#!/usr/bin/env node` shebang, executable mode, and symlink-safe direct-invocation guard on `pack/cli.mjs`, exposed as `"bin": { "ai-connectors-pack": "pack/cli.mjs" }`.
  - `tools/check-pack.mjs` (`npm run check:pack`) verifying the exact `package.json` `files` allowlist, offline tarball install, all 6 exported subpaths, and direct `ai-connectors-pack` CLI execution.
  - `.github/workflows/release.yml` for tag-triggered (`v*`) OIDC trusted npm publishing (`id-token: write`, `--provenance`, zero stored npm tokens) and GitHub Release creation.
