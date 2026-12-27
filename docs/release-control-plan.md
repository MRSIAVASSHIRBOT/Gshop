# G_SHOP — Production Release Control Plan

**Status:** Proposed operating procedure; no Cloudflare production settings changed.
**Tracking:** Issues #6, #19, #27.

## 1. Current verified constraints

- The repository's Quality checks workflow runs syntax validation and Node tests on pull requests and pushes to `main`, `hardening/**`, and `security/**`.
- The workflow-security audit runs on pull requests and pushes to `main`.
- Issue #27 records an unintended Cloudflare Pages production deployment after a documentation-only merge. The repository must therefore treat a merge to `main` as potentially production-affecting until the Pages deployment path is explicitly verified and approval-gated.
- Issue #6 records that branch protection and rulesets were not enabled in the earlier inspection. Current protection could not be independently confirmed through the connected GitHub integration.
- Issue #19's last Cloudflare Worker parity evidence is dated 2026-11-09 and is not sufficient to assert current production parity.

## 2. Required release sequence

1. **Change isolation:** implement in a feature/hardening branch; never use direct commits to `main` for application changes.
2. **Pull request:** describe risk, schema impact, rollback implications, test evidence, and exact changed files. Keep high-risk changes in Draft until acceptance tests are complete.
3. **Exact-head CI:** require syntax checks, unit tests, workflow-security checks, and any migration/integration tests to pass on the exact PR head SHA. A successful run on an earlier commit is not sufficient.
4. **Preview acceptance:** test the deployed Preview URL on desktop and mobile, including catalogue, product details, variants, cart, checkout validation, payment redirect/callback, order tracking, and admin order operations. Never use live customer payment credentials or real customer orders for tests.
5. **Production approval:** obtain explicit owner approval after the Preview evidence is reviewed. Confirm which Cloudflare Pages/Worker deployment will be triggered by the merge or manual release. Do not assume a GitHub Environment protects a Cloudflare Pages automatic deployment unless the integration is verified.
6. **Schema-first sequencing:** for D1 changes, review the migration and backup/restore plan, apply only through a separately approved production migration step, then deploy code compatible with the resulting schema. Do not combine an unreviewed schema mutation with an automatic Pages deployment.
7. **Post-release verification:** verify the deployed commit/version, deployment percentage, Worker route, health endpoint, checkout smoke test, and relevant D1 schema version. Record the evidence and timestamp.

## 3. Rollback policy

- **Frontend/Worker code:** redeploy the last known-good version/commit using the documented Cloudflare release mechanism; verify the active version after rollback.
- **D1 schema/data:** do not assume code rollback reverses a schema migration. Prefer forward-compatible, additive migrations; prepare a tested compensating migration and data recovery plan before applying destructive changes.
- **Payment reconciliation:** never mark a payment failed solely because a browser callback is negative or a provider response is ambiguous. Keep the order out of fulfilment until provider verification and amount/order reconciliation succeed.
- **Inventory:** never restore committed stock merely because an order status is edited or an order record is deleted. Restock only through an auditable return/inspection transition.

## 4. Security and observability gates

- Keep GitHub Actions permissions least-privileged and actions pinned to immutable commit SHAs.
- Keep CI checkout credentials disabled unless a job explicitly requires write access.
- Review persistent Worker invocation logging and sampling against customer-data classification. Query-string redaction alone does not redact headers, request bodies, or provider responses.
- Never put merchant credentials, customer payment data, admin tokens, or raw provider payloads in logs, test fixtures, issue comments, or artifacts.
- Verify branch protection/rulesets, required checks, and bypass policy directly in GitHub settings before claiming they are active.

## 5. Explicit non-actions in this PR

This document does not change Cloudflare Pages deployment settings, Worker routes, Cron schedules, D1 data/schema, secrets, DNS, GitHub branch protection, or production deployments. Each remains a separately approved and independently verified operation.


## 6. Read-only production baseline — 2026-12-27

The following facts were verified through the connected GitHub and Cloudflare APIs. No production settings or data were changed.

- Cloudflare Pages project `gshop` still has production deployments enabled, with `main` as its production branch. Preview deployments are enabled for all branches.
- The canonical Production deployment is still based on main commit `a6e25c6e5e6394346a4c374d0d38504267abd9e7`, created on 2026-12-03. The current hardening branch produced a separate successful Preview deployment for commit `9eb38e2ada5e7a2dd9c36ae44487ac2ef9f756f3`; this is not a Production deployment.
- The production Worker architecture was read successfully. The active deployment is at 100%; the Worker has no configured Cron schedule in the discovered relationships. Its D1 binding resolves to the production database named `gshop-db`.
- A read-only query of the bound D1 schema found the existing order, order-item, payment, product, and variant tables. It found no inventory-reservation tables, no SQLite triggers, and no declared foreign-key constraints in the inspected schema.
- GitHub currently reports `main.protected = false` and an empty repository-rulesets list. The connected integration did not expose branch-protection details beyond that metadata.

### Consequences

1. Do not merge this PR to `main` while Pages production deployments remain enabled unless the owner explicitly approves the release.
2. Do not enable inventory reservations until the migration, expiry mechanism, and exact D1 rollback/concurrency tests are complete.
3. The current lack of a Cron schedule means an expiry worker must be implemented and then separately configured before reservations can be enabled in Production.
4. Production Worker source parity with the current main branch must be rechecked immediately before any Worker release; the deployed version is not inferred from the repository head.


### Additional Worker parity finding

A fresh comparison of the active production Worker version's annotated source commit with current main shows that production is behind: 16 commits are ahead on main, and `worker.js` differs. Main contains bounded upload-body streaming protections, safer DigiPay negative-callback handling, and stricter conditional manual stock updates that are not in the active production Worker. Issue #19 has been updated with the evidence. Treat Worker release as a separate approval-gated operation; a successful Pages Preview does not deploy or validate the production Worker.
