# Agents

Machine-checked contracts live in tests — not in this file.

| Concern | Enforcement |
|--------|-------------|
| Product name, tagline, routes | `frontend/src/product-contract.test.ts`, `frontend/src/brand.ts` |
| Roles (mentee / mentor / admin) | `backend/src/product-contract.test.ts` |
| No fabricated marketing stats | `frontend/src/forbidden-copy.test.ts`, `frontend/src/app.test.tsx` |
| Design tokens | `frontend/src/design-tokens.ts` + `design-tokens.test.ts` |
| Security / admin password / uploads | `backend/src/security.test.ts`, `backend/src/product-contract.test.ts` |
| Repo toolchain | `scripts/repo-policy.test.ts`, root `package.json` `packageManager` |

## Judgment only humans/agents provide

- UX and layout choices within the design token system (see home session-slip pattern in code).
- Whether a new feature belongs in scope for an isolated per-team deployment vs future multi-tenant SaaS.
- Copy tone for new screens: official ledger / verification instrument — not generic SaaS or neon STEM tropes.

Run `./test.sh` or `bun run test` before finishing substantive changes.