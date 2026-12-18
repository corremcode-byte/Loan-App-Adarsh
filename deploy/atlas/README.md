# LOS old Atlas database: export, then read-only (never delete)

Owner's decision 11 (18 Dec 2026). The live LOS uses its own MongoDB container; Atlas holds only applications from
before that move. Nothing in LOS reads Atlas any more.

1. **Backup first.** On a server whose outbound IP is in the Atlas IP access list (liveserver04 or Hostinger), as root:
   put `ATLAS_URI=...` in `/root/.los-atlas.env` (mode 600), then `bash deploy/atlas/atlas-export.sh`.
   Result: `/var/backups/correm-los/atlas/atlas-<time>.archive.gz` + `.sha256` + `.counts`. Copy the archive and its
   `.sha256` to a second place (owner's choice) and check the sha256 there.
   1b. Test restore (proves the archive is complete), on liveserver04 into a throwaway container, then remove it:
   `docker run -d --name los-atlas-check mongo:7.0` ->
   `docker exec -i los-atlas-check mongorestore --archive --gzip < <archive>` (or `gunzip -c <archive> | docker exec -i los-atlas-check mongorestore --archive`` -> compare
   `docker exec los-atlas-check mongosh --quiet --eval 'db.getMongo().getDBNames()'` and the per-collection counts with
   `.counts` -> `docker rm -f los-atlas-check`.
2. **Owner checks** the `.counts` file (collections and document counts) and says OK.
3. **Read-only (Atlas web UI, owner):** Atlas -> the project -> Database Access -> for EVERY database user: Edit ->
   Built-in role **"Only read any database"** (`readAnyDatabase`) -> Update. Do not delete users, clusters or
   databases. (Optional, if the cluster tier allows it: Network Access -> keep only the IPs that still need to read.)
4. **Check read-only:** run `atlas-export.sh` again (it only reads, so it still works) and compare `.counts`; a write
   test is not needed (the roles above have no write action).
5. Record in SERVER_CONTEXT: date, archive name, sha256, "Atlas read-only, never delete".

Never: drop a database or collection, delete the cluster, or "pause/terminate" it without a new owner decision.
