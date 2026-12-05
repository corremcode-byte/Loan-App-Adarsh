# CI/CD → Hostinger VPS (CRM, LMS, LOS share this flow)

Merge to `main` → **Deploy … (Hostinger)** runs the CI checks, then deploys exactly that commit. No PuTTY/ssh needed.

| Piece | Where | What |
|---|---|---|
| `.github/workflows/ci.yml` | GitHub | PRs to Dev/main; also called by deploy.yml |
| `.github/workflows/deploy.yml` | GitHub | push to `main` + "Run workflow" (optional `allow_migration`) |
| `.github/workflows/rollback.yml` | GitHub | "Run workflow" with a `sha` on `main` |
| `deploy/hostinger-ci/ssh-deploy.sh` | runner | sends the git bundle of `main` over SSH (port 22); maps exit codes to messages; waits while another app deploys |
| `correm-hostinger-ci-gate <app>` | server `/usr/local/sbin/` | forced command of this repo's key: only `deploy\|rollback <sha> [--allow-migration]` or `status` |
| `correm-hostinger-deploy` | server `/usr/local/sbin/` | one lock for all three apps → bundle (sha must be the tip of main; rollback: any commit on main) → migration guard → backup → build → switch → health 200 → else auto-rollback |

## Rules
- Server scripts are **not** updated by CI. A change to them = the setup script again (a person). Source:
  `Integrations/deploy-today/hostinger-ci/` (not in this repo).
- Migration files changed (CRM `backend/services/*/config/migrations`, LMS `node-api/prisma/migrations`) → deploy stops
  with exit 3, nothing changed. After the owner's OK: Actions → Deploy → Run workflow → tick `allow_migration`.
- Secrets only in GitHub repo secrets: `HOSTINGER_DEPLOY_SSH_KEY` (this repo's own key; it can deploy only this app),
  `HOSTINGER_KNOWN_HOSTS`. Env files stay on the server; CI never reads or writes them.
- Rollback images are kept as `correm-keep/<app>-…` (label `correm.keep`, skipped by the daily prune), newest 3 commits.
- Log on the server: `/var/log/correm-hostinger-deploy.log`; syslog tag `correm-hostinger-ci`.

## Exit codes
0 live / already live · 1 failed, rolled back · 2 bad request · 3 migration needs OK · 4 refused before any change ·
5 failed AND rollback failed (look now) · 75 another deploy running (the runner retries for 30 min) · 255 SSH failed.
