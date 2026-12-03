<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

# Branching strategy

- `main` is production and `develop` is the integration/testing environment. Never commit directly to either.
- Every feature or fix gets its own branch, cut from the latest `develop`: `feature/<short-name>` or `fix/<short-name>`. One feature per branch; keep unrelated changes out.
- Flow: feature branch → pull request into `develop` (tests and build pass, verified on the develop deployment) → pull request `develop` → `main` to release.
- Urgent production fix: `hotfix/<short-name>` cut from `main`, merged into `main` and then into `develop`.
- After anything lands on `main`, merge `main` back into `develop` so the two never drift.
- Database changes ship as additive, idempotent SQL in `prisma/sql/` with the feature that needs them. Apply them to the develop database before merging into `develop`; production applies them during its build.
- Delete the feature branch after it is merged.
