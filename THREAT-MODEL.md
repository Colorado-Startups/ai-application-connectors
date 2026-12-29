# Threat Model

## Scope

`@colorado-startups/ai-application-connectors` ships three surfaces with zero runtime dependencies:

- **Portable registry (`.` and `./registry`, `AAC-1`):** Static, deeply frozen registries and pure recipe-rendering functions with zero `node:*` imports and zero filesystem or network access.
- **Local config writer & path detector (`./connect`, `AAC-2`, `AAC-9`):** Node-only cross-platform OS config path resolver, `lstatSync`-only symlink-safe installed client detector, and atomic `0600` JSONC, TOML, and YAML config writer for local MCP setup on non-sandboxed desktop and CLI hosts.
- **ZIP & directory packagers (`./pack`, `AAC-3`):** Node-only deterministic ZIP builder, multi-directory manifest builders, and CLI (`pack/cli.mjs`) with zero network access.

## Trust Boundaries & Mitigations

| Threat | Mitigation |
| --- | --- |
| Command or config injection via `mcpUrl`, `name`, `slug`, or `stdioPackage` | `renderClientRecipe()` enforces strict `SLUG_RE`, `PACKAGE_RE`, `..` rejection, `https://` without credentials, `UNSAFE_CLI_CHARS` / control-character / lone-surrogate rejection, and TOML/YAML string escaping |
| Unsafe deeplink URI schemes (`javascript:`, `http:`, `data:`) or double-interpolation | `assertSafeDeeplinkTemplate()` allows only explicit safe schemes, blocks forbidden schemes, verifies `https://` hosts against PRC rules, and restricts placeholders to `{slug}`, `{encodedUrl}`, and `{encodedName}` |
| Unintended egress to blocked PRC domains or `.cn` hosts | `isBlockedPrcHost()` blocks all `23` `PRC_BLOCKED_DOMAINS`, subdomains, `.cn`, and `PRC_EXCLUDED_TOKENS` across client IDs, doc URLs, OAuth endpoints, recipe URLs, and packager URLs (`assertSafePublicUrl()`) |
| Symlink traversal, insecure permissions, or partial writes in `./connect` (`AAC-2`, `AAC-9`) | Validates `configPaths` templates against an allowlist of `XDG_*` and `%APPDATA%`/`%LOCALAPPDATA%`/`%USERPROFILE%` placeholders with traversal and absolute-path rejection; `detectInstalledClients()` uses `fs.lstatSync` only (never opens, reads, parses, or modifies user configs) and refuses symlinks across every path component (allowing macOS system root symlinks `/var`, `/tmp`, `/etc` on real `darwin` hosts only); `writeClientConfig()` refuses symlinks across every path component, opens existing files with `O_NOFOLLOW`, enforces `0600` on no-op writes, writes via `O_CREAT \| O_EXCL` temp file + `fchmod(0o600)` + atomic rename with descriptor close and temp-file unlink cleanup on error (`#14`), validates `format` against `clientId` and `remoteConfigKind` against `format` before reading or writing the config file (`#14`), rejects unsupported non-empty `stdioPackage` fail-closed (`#8`), filters prototype-pollution keys, decodes TOML basic-string escapes while handling dotted keys, inline tables, and `vibeTomlArray` (`[[mcp_servers]]`) entries (failing closed on root inline/scalar `mcp_servers`, non-empty inline arrays, keyed `[mcp_servers.*]` conflicts in `vibeTomlArray` mode on upsert, and triple-quoted inline values), enforces YAML quoted-key normalization, column-0 `---`/`...` boundaries, and `\|+`/`>+` block-scalar trailing-blank-line preservation (`#13`) (failing closed on multi-document YAML and duplicate top-level root keys (`extensions`/`mcp_servers`) on upsert), and fails closed on malformed marker blocks |
| ZIP-slip traversal, asset escape, or secret leakage in `./pack` (`AAC-3`) | `normalizeZipPath()` rejects absolute paths, `..`/`.` segments, backslashes, and NUL bytes; `buildZip()` rejects duplicate entries; `pack/cli.mjs` enforces `realpathSync` asset containment inside the config directory; `buildOpenAiPluginBundle()` delegates secret-field rejection to `buildOpenAiOAuthAuth()` when `authType === 'oauth'`; `requireSafeManifestId()` blocks path separators, `..`, whitespace, and prototype keys; `requireSafeRelativePath()` guards manifest entry/asset paths; `buildDirectoryPackage()` enforces PRC/unknown-ID validation via `filterClientsForApp()` |
| Runtime mutation poisoning shared registries | Module exports are cloned and deeply frozen via `deepFreeze()` before export |
| Duplicate alias or broken OAuth provider reference | `validateRegistry()` rejects duplicate IDs, alias collisions, and unknown `recommendedOAuthProvider` / `fallbackOAuthProviders` entries |
| Secret leakage into public Git history | `registry/oauth-providers.json` holds public URLs and protocol flags only; CI runs SHA-256-verified `gitleaks 8.30.1` on every PR and push |
| Tarball leakage or publish-token theft (`AAC-5`) | `tools/check-pack.mjs` (`npm run check:pack`) fails if any non-allowlisted, test, tool, or workflow file enters the tarball; `.github/workflows/release.yml` publishes via keyless GitHub OIDC (`id-token: write`, `--provenance`, no `NPM_TOKEN` secret), verifies the tag matches `package.json`, pins action SHAs, and isolates GitHub Release creation to a separate `contents: write` job |

## Residual Risks

- Store-sandboxed macOS and Windows builds must continue using paste/CLI/save-panel flows rather than invoking `./connect` on other apps' config files.
- Upstream AI app docs and OAuth endpoints can change after `checkedAt`; consumers should periodically review `checkedAt` dates.
