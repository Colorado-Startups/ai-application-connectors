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
| Deep immutability | Exported registry arrays and objects are recursively frozen at module load |
| Fork PR isolation | `pull_request` trigger only; no secrets exposed to forks |
| Secret scanning | CI `secret-scan` runs pinned `gitleaks 8.30.1` with SHA-256 verification and `--self-test` |
