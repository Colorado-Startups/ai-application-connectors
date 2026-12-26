# Threat Model

## Scope

`@colorado-startups/ai-application-connectors` (`AAC-1`) publishes static, deeply frozen registries and pure recipe-rendering functions with zero runtime dependencies and zero network/filesystem access.

## Trust Boundaries & Mitigations

| Threat | Mitigation |
| --- | --- |
| Command or config injection via `mcpUrl`, `name`, `slug`, or `stdioPackage` | `renderClientRecipe()` enforces strict `SLUG_RE`, `PACKAGE_RE`, `..` rejection, `https://` without credentials, `UNSAFE_CLI_CHARS` / control-character / lone-surrogate rejection, and TOML/YAML string escaping |
| Unsafe deeplink URI schemes (`javascript:`, `http:`, `data:`) or double-interpolation | `assertSafeDeeplinkTemplate()` allows only explicit safe schemes, blocks forbidden schemes, verifies `https://` hosts against PRC rules, and restricts placeholders to `{slug}`, `{encodedUrl}`, and `{encodedName}` |
| Unintended egress to blocked PRC domains or `.cn` hosts | `isBlockedPrcHost()` blocks all `23` `PRC_BLOCKED_DOMAINS`, subdomains, `.cn`, and `PRC_EXCLUDED_TOKENS` across client IDs, doc URLs, OAuth endpoints, and recipe URLs |
| Runtime mutation poisoning shared registries | Module exports are cloned and deeply frozen via `deepFreeze()` before export |
| Duplicate alias or broken OAuth provider reference | `validateRegistry()` rejects duplicate IDs, alias collisions, and unknown `recommendedOAuthProvider` / `fallbackOAuthProviders` entries |
| Secret leakage into public Git history | `registry/oauth-providers.json` holds public URLs and protocol flags only; CI runs SHA-256-verified `gitleaks 8.30.1` on every PR and push |

## Residual Risks

- Store-sandboxed macOS and Windows builds must continue using paste/CLI/save-panel flows rather than invoking `./connect` on other apps' config files.
- Upstream AI app docs and OAuth endpoints can change after `checkedAt`; consumers should periodically review `checkedAt` dates.
