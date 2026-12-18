# LOS: Hostinger -> liveserver04 (suite mode) — cutover runbook

Owner's rules (18 Dec 2026): one app per night, start after **22:00 IST**; the Hostinger copy is kept (stopped, not
deleted) for **30 days**; nothing runs without the owner's OK; one block at a time. Secrets are copied server to server
only, never through the PC, never printed. LOS deploys are manual (`deploy.yml` is disabled in GitHub).

Fixed values: liveserver04 `103.201.140.77` (SSH 5726), app `/opt/correm-los`, host port `127.0.0.1:7176`, internal
port 3000, suite network alias `los-gateway` (platform internal_url `http://los-gateway:3000`), internal subnet
`10.210.176.0/24`, data `/var/data/correm-los/mongo`, backups `/var/backups/correm-los`, domain `los.corremadvisory.com`.

## A. Days before (no downtime)
1. Pre-checks on liveserver04 (read-only): `ss -ltnp | grep -c ':7176 '` = 0; no docker network uses 10.210.176.0/24
   (`docker network inspect $(docker network ls -q) --format '{{.Name}} {{range .IPAM.Config}}{{.Subnet}}{{end}}' | grep 10.210.176`
   = nothing); `docker network inspect correm-suite` exists; free disk >= 3x the LOS backup size.
2. `git clone` (or bundle) into `/opt/correm-los`; `mkdir -p /var/data/correm-los/mongo /var/backups/correm-los` (700).
3. `deploy/prod/mongo.env` and `deploy/prod/los.env`: copy from Hostinger `/opt/correm-los/deploy/prod/` over SSH
   between the servers (mode 600). In `los.env`: `CRM_INTAKE_URL` stays the public Lender CRM URL until the CRM moves.
4. Platform: `los` in the catalogue (done in the platform PR), `node tools/connect-suite.ts los` -> registry restart.
   Then `sudo CORREM_SUITE=1 bash deploy/setup-env.sh` in `/opt/correm-los` (writes SUITE_* + PUBLIC_URL, backup kept).
5. Nginx vhost (not enabled for traffic yet), `/etc/nginx/sites-available/los.corremadvisory.com`:
   ```nginx
   server {
     listen 443 ssl http2; server_name los.corremadvisory.com;
     # ssl_certificate lines: certbot fills them in (step C3)
     client_max_body_size 30m;           # the apply form uploads documents
     location / { proxy_pass http://127.0.0.1:7176; proxy_set_header Host $host;
       proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for; proxy_set_header X-Forwarded-Proto https; }
   }
   ```
6. DNS: lower the TTL of `los` to 300 s at least one day before.
7. Rehearsal: Hostinger `deploy/backup.sh` -> copy to liveserver04 -> restore into the new stack -> counts (PLAN_los.md
   block A) on both match -> wipe the rehearsal data (`/var/data/correm-los/mongo`) before the real night.

## B. Cutover night (after 22:00 IST) — about 30-45 min, borrower form off ~20 min
1. **Hostinger, freeze:** stop new applications: `cd /opt/correm-los && docker compose -p correm-los stop los-app`
   (nginx shows 502; or a maintenance page if preferred). Disable the Hostinger retry cron:
   `mv /etc/cron.d/correm-los-crm-retry /root/correm-los-crm-retry.disabled`.
2. **Hostinger, final backup:** `bash deploy/backup.sh` -> note the file and `sha256sum` it.
3. **Copy** the archive Hostinger -> liveserver04 (`scp` server to server), `sha256sum` again: must match.
4. **liveserver04, restore:** `docker compose -p correm-los -f deploy/docker-compose.suite.yml up -d los-mongo` (healthy)
   -> restore exactly as in the header of `deploy/backup.sh` (`gunzip -c <file> | docker compose ... exec -T los-mongo
   sh -c 'mongorestore --archive --drop -u "$MONGO_INITDB_ROOT_USERNAME" -p ... --authenticationDatabase admin'`, with
   `-f deploy/docker-compose.suite.yml`).
5. Counts block A on liveserver04 = the Hostinger numbers from step 2's moment.
6. Database step (owner's OK): `docker compose ... run --rm los-app node scripts/suite/001_suite_collections.mjs --apply`.
7. Mapping (owner's OK, map file from the decision: Console "Correm" -> suite Org 15, every other Console org -> its NEW
   suite org): `... node scripts/suite/map_suite_orgs.mjs --map /root/los-map.json` (dry run) -> check ->
   `--apply --i-have-backup`.
8. **Start:** bundle of `origin/main` at the release sha -> `sudo correm-los-deploy deploy <sha>` -> exit 0;
   `curl -s http://127.0.0.1:7176/api/health` = ok.
9. **Traffic:** Hostinger nginx `los` vhost -> `proxy_pass https://103.201.140.77` with `proxy_set_header Host
   los.corremadvisory.com` (so no request writes to the old copy while DNS moves), then DNS A `los` -> 103.201.140.77.
10. **Certificate on liveserver04:** once DNS answers the new IP: `certbot --nginx -d los.corremadvisory.com`, enable the
    vhost, `nginx -t && systemctl reload nginx`.
11. **Checks:** `https://los.corremadvisory.com/` and one org link open; a test application with the test inbox (owner)
    -> it reaches Lender CRM (in-app retry runs every 10 min in suite mode; no cron needed); staff sign-in from the
    suite launcher lands on `/staff`; Operator console org-delete preview lists `los` with counts.
12. Nightly backup: `deploy/liveserver04/correm-los-backup.cron` -> `/etc/cron.d/correm-los-backup` (owner's OK).

## C. After
- Hostinger: `los-app` and `los-mongo` stay **stopped** (not removed), data folder and backups kept **30 days**
  (calendar reminder); the proxy vhost from B9 removed after 48 h; then `/etc/cron.d/correm-backup-hostinger` LOS part off.
- Record in SERVER_CONTEXT: date, sha, backup file + sha256, counts, mapping applied.

## Rollback (any time on the night)
Hostinger: `docker compose -p correm-los start los-app`, restore the retry cron file, point DNS/proxy back. If anything was
written on liveserver04 after step 8, dump it there first and decide with the owner before restoring it to Hostinger.
Suite side: `sudo CORREM_SUITE=0 bash deploy/setup-env.sh` turns suite mode off without touching data.
