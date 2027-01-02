# Security

## Report a Vulnerability

| Channel | Use for |
| --- | --- |
| [Report a vulnerability](https://github.com/Colorado-Startups/ai-application-connectors/security/advisories/new) (GitHub private advisory) | Any vulnerability in `@colorado-startups/ai-application-connectors` |

Do not open a public issue for a security vulnerability. A maintainer will respond privately.

## Controls

| Control | Where |
| --- | --- |
| Zero secrets & zero client IDs | `registry/oauth-providers.json` stores public endpoint and capability metadata only |
| PRC egress & client filtering | `PRC_BLOCKED_DOMAINS` (`23` domains), `PRC_EXCLUDED_TOKENS`, `isBlockedPrcHost()`, `isAllowedAiClient()` |
| Recipe injection guards | Rejects `http://`, embedded URL credentials, shell metacharacters, control chars, lone surrogates, path-traversal stdio package names, and unsafe deeplink schemes/placeholders |
| Cross-platform path resolver & symlink-safe detector (`./connect`, `AAC-9`) | Validates `configPaths` templates in `registry/index.mjs` against strict placeholder allowlists (`XDG_CONFIG_HOME`, `XDG_DATA_HOME`, `APPDATA`, `LOCALAPPDATA`, `USERPROFILE`) with traversal, slash-direction, and hardcoded-root rejection; `connect/paths.mjs` uses `fs.lstatSync` only (never reads or writes config files), isolates cross-platform env lookups, refuses symlinks across all components (allowing `/var`, `/tmp`, `/etc` on real `darwin` hosts only), and checks host OS family before inspecting disk |
| Atomic `0600` local config writer & CLI (`./connect`, `AAC-2`, `AAC-10`) | Refuses symlinks across every path component, writes via `O_CREAT \| O_EXCL` temp file + `fchmod(0o600)` + rename with descriptor close and temp-file unlink cleanup on error, enforces `0600` with `O_NOFOLLOW` on no-op writes, creates timestamped `0600` `.bak` backups, supports `transport: 'stdio'` across all 23 file-based clients with strict `PACKAGE_RE` and `..` rejection and zero `child_process`/no `npx` execution, enforces `transport`/`mcpUrl`/`stdioPackage` mutual exclusion before disk access, guarantees zero disk writes/mkdirs/backups/chmod on `dryRun: true`, exposes `connect/cli.mjs` (`ai-connectors-connect`) reusing `resolveClientConfigPath()` and portal-client refusal, rejects `format`/`remoteConfigKind` and `clientId`/`format` mismatches before reading or writing the config file, filters prototype-pollution keys, decodes TOML/YAML quoted keys, handles TOML dotted/inline-table entries and `vibeTomlArray` (`[[mcp_servers]]`) array-of-tables entries, enforces YAML column-0 `---`/`...` boundaries and `\|+`/`>+` block-scalar trailing-blank-line preservation, fails closed on root inline/scalar TOML `mcp_servers` (unconditionally on upsert; on remove when target slug is present or unparseable), keyed `[mcp_servers.*]` conflicts in `vibeTomlArray` mode (on upsert), and multi-document YAML, and recognizes legacy `# character-kit` YAML markers |
| Zero-dep ZIP & directory packagers (`./pack`) | `normalizeZipPath()` rejects traversal, absolute paths, backslashes, and NUL bytes; `buildZip()` rejects duplicate entries; `pack/cli.mjs` enforces `realpathSync` asset containment inside the config directory; `buildOpenAiPluginBundle()` rejects secret fields for OAuth configs via `buildOpenAiOAuthAuth()`; `requireSafeManifestId()` enforces `MANIFEST_ID_RE`, rejects `..`, and blocks `FORBIDDEN_MANIFEST_IDS`; `requireSafeRelativePath()` guards manifest entry/asset paths; `buildDirectoryPackage()` validates `clientIds` via `filterClientsForApp()`; `assertSafePublicUrl()` blocks unsafe and PRC URLs |
| Deep immutability | Exported registry arrays and objects are recursively frozen at module load |
| Fork PR isolation | `pull_request` trigger only; no secrets exposed to forks |
| Secret scanning | CI `secret-scan` runs pinned `gitleaks 8.30.1` with SHA-256 verification and `--self-test` |
| Trusted npm publishing & tarball allowlist | `tools/check-pack.mjs` (`npm run check:pack`) enforces the exact `package.json` `files` allowlist with zero test/tool leaks; `.github/workflows/release.yml` uses tag-triggered OIDC trusted publishing (`id-token: write`, `--provenance`, pinned action SHAs, `persist-credentials: false`, version-tag verification, zero stored npm tokens) with a separate least-privilege `github-release` job |
