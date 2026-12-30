# ai-application-connectors

Instructions for every coding agent working in this repository. Claude Code reads this file through `CLAUDE.md`.

```mermaid
flowchart LR
  C["Board #56 Card / Issue"] --> B["Branch"] --> T["Checks + DCO -s"] --> P["Draft PR -> Ready"] --> CI["CI + secret-scan"] --> R["Fresh review at head SHA"] --> M["Squash merge at SHA"]
```

| Topic | Rule |
| --- | --- |
| What this repo is | Standalone Apache-2.0 registry (`@colorado-startups/ai-application-connectors`) of 23 non-PRC AI desktop/CLI apps (with locked Top 7 open/closed metadata), 15 OAuth/OIDC capability mappings, atomic `0600` JSONC/TOML/YAML MCP config writers (`AAC-2`), and zero-dep ZIP and multi-directory MCP packagers (`AAC-3`) |
| Scope boundary | Reusable connector registry and plumbing only. Zero OAuth client secrets, zero product-specific branding, zero Hero Agent copy |
| Portability | `index.mjs` and `registry/index.mjs` must have zero `node:*` imports and zero `structuredClone` calls so they run in Node, `workerd`, and WebKit |
| Build and test | `npm run check:dashes`, `npm run typecheck`, `npm test`, `npm run test:workerd`, `npm run check:pack` |
| Shipping | Branch from `main`, commit with `-s` (DCO), push, open a draft PR, mark ready, pass CI and `secret-scan`, get one fresh independent exact-SHA review, and squash-merge with `--match-head-commit <sha>`. Never push to `main` or force-push |
| Tracking | Roadmap cards live on [Board #56](https://github.com/orgs/Colorado-Startups/projects/56) (`Card: PVTI_...`). Bugs and small fixes live in GitHub Issues (`Closes #N`) |
| Public repo | Zero private names, local paths, account IDs, client IDs, or key names/values |
| Writing | Diagrams and tables first. Plain, direct sentences. No em dashes or spaced en dashes |
