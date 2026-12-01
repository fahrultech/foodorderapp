# Logging & Disk Retention Policy (session 158, Phase 19 Ops)

Every log stream this app produces, where it lands, what caps its growth,
and what alerts when a cap fails. The caps below are the PROMISE; the
`disk_usage` floor alert (§5) is the PROOF.

Measured on the dev host 2026-12-01 (40 GB root fs, 62% used):

| Stream | Where it lands | Today | Policy |
|---|---|---|---|
| PostgreSQL cluster log (incl. slow-statement SAMPLE) | `/var/log/postgresql/postgresql-16-main.log` | Debian **weekly** rotate ×10 — one busy week measured **141 MB** raw (`.1`, kept uncompressed a cycle by `delaycompress`) | **size-based**: rotate at 64M, keep 8 (§2) |
| API app log (pino, session 80) | stdout → systemd journal (`journalctl -u UNIT`) | journald auto-trims at ~10% of the fs (~4 GB here); measured 721 MB | explicit `SystemMaxUse=1G` (§3) |
| Slow-statement CAPTURE | same cluster log (PG13+ `log_min_duration_sample`, session 153) | bounded by the SAMPLE itself: only statements past the ms floor, coin-flip rate | generator-side cap stays; rotation inherits (§4) |
| DB dumps (`ops/backup-db.sh`, session 33) | `ops/backups/` (override `BACKUP_DIR`) | count-based `BACKUP_KEEP` (default 14) + verify-before-keep | unchanged — already bounded (§4) |

## 1. Why size beats time for the cluster log

Debian's stock `/etc/logrotate.d/postgresql-common` rotates `weekly` with
`rotate 10`. Time-based caps bound the NUMBER of generations, not the
bytes between two rotations: a load-test week or a chatty `log_min_duration`
window can put 141 MB into one generation, so the retention "promise" is
anywhere from 5 KB (idle weeks, measured `.5.gz`) to ~1 GB hot on
disk. `size 64M` bounds the CURRENT file's age and the delayed `.1` to the
same order; idle weeks compress down to single-digit KB (measured:
`.5.gz` = 5,370 B).

## 2. Install the size-based policy

The ready drop-in is [`ops/logrotate/foodorder-postgresql`](../ops/logrotate/foodorder-postgresql)
(`size 64M`, `rotate 8`, `copytruncate` — safe with the Debian collector
that keeps the fd open, `su root adm` so the `postgres:adm 0640` mode keeps
the ops group readable for `slow-statements.mjs`).

```sh
sudo cp ops/logrotate/foodorder-postgresql /etc/logrotate.d/foodorder-postgresql
sudo rm /etc/logrotate.d/postgresql-common   # same glob - one owner only
sudo logrotate -d /etc/logrotate.d/foodorder-postgresql  # dry-run review
sudo logrotate -f /etc/logrotate.d/foodorder-postgresql  # apply once
```

Expected worst-case footprint: ≤ ~64 MB live + ~64 MB delayed `.1` + 8
compressed generations (measured idle ratios: 5 KB .. 0.8 MB each). The
residual gap — a >64 MB spike WITHIN one daily-cron day — is unbounded by
design; that is precisely what §5 catches.

## 3. App log (journal) cap

pino writes to stdout; under systemd the journal is the store. journald's
default free-space heuristic already trims (KeepFree) but the SIZE ceiling
is fs-proportional — pin it explicitly so a different disk shape never
silently doubles the cap:

```sh
sudo mkdir -p /etc/systemd/journald.conf.d
printf '[Journal]\nSystemMaxUse=1G\n' | sudo tee /etc/systemd/journald.conf.d/foodorder.conf
sudo systemctl restart systemd-journald   # or: journalctl --flush
```

The API's own `ACCESS` lines are the bulk (one per request). `req.url`
carries query strings by design (session 76/133 note); if redaction ever
matters it is one logger-mixin scrub, not retention.

## 4. Generator-side caps already in place

- **Slow statements**: `ops/enable-slow-sampling.sh` arms
  `log_min_duration_sample` + `log_statement_sample_rate` per-DATABASE, so
  the capture volume is bounded at the source (a 100 ms floor at full rate
  is the default; drop `SLOW_SAMPLE_RATE` on a noisy cluster). The report
  itself (`ops/slow-statements.mjs`) is on-demand and tail-bounded
  (`SLOW_TAIL_MB`, default 64) — it stores nothing.
- **Backups**: `ops/backup-db.sh` keeps the newest `BACKUP_KEEP` dumps
  (default 14) plus their `.sha256` sidecars, and never keeps a dump it
  cannot verify. Move the target off the root fs with `BACKUP_DIR=/mnt/nas/fo-backups`
  when dumps grow (a seeded dump is KBs; a production dump is the real
  disk tenant).

## 5. The `disk_usage` floor alert (the proof)

`ops/disk-usage.mjs` (session 158) measures the filesystems behind
`DISK_USAGE_PATHS` (default `/var/log/postgresql`, `/var/lib/postgresql`)
with statvfs, df-compatible (bavail excludes reserved blocks), and goes
ALERTING when used% is STRICTLY above `DISK_USED_PCT_MAX` (default 85) or
free MiB is STRICTLY below `DISK_FREE_MB_MIN` (default 512). Exit codes
`0 ok · 1 alerting · 2 unavailable`, the ops-script vocabulary; tightened
`0` ceilings are legal to prove the chain, garbage falls back — a typo
never silently disarms the detector.

`alert-scan` runs it as a side-read (the exact session-153
slow-statements contract): an alerting report merges `disk_usage` into
`firingRules` and forces exit **1** on top of an otherwise-healthy HTTP
verdict; an UNAVAILABLE read (no configured path measurable — off-host
cron, renamed mount) rides `diskUsage.status` in the stdout JSON and
**never** pages: a silent detector must be spotted, not felt.
`ALERT_SCAN_DISK_USAGE=off` opts out; `ALERT_SCAN_DISK_SCRIPT` overrides
the path. The unit contract lives in `ops/disk-usage.test.mjs` (node:test,
stubbed statfs — CI-safe in a clean env) and the merge contract is pinned
in `apps/api/src/scripts/alert-scan.spec.ts`.

### Runbook when `disk_usage` fires

1. Read the report: `node ops/disk-usage.mjs` names the path, used% and
   free MiB; `df -h <path>` agrees by construction.
2. Find the tenant: `sudo du -xh --max-depth=2 /var/log /var/lib | sort -h | tail`
   (and `journalctl --disk-usage`, `ls -la ops/backups`).
3. Logs too big → verify §2 installed (`logrotate -d` prints the plan;
   `logrotate -f` forces a rotate now).
4. Journal too big → verify §3 cap, `journalctl --vacuum-size=200M`.
5. Dumps → shorten `BACKUP_KEEP` or move `BACKUP_DIR` off the fs (§4).
6. Intraday spike, nothing reclaimable → raise the fs or lower the
   sampling rate (§4) — and note: the alert is cumulative-since-cron like
   the rest; it clears on the next scan once the bound holds.
