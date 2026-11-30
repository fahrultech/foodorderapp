import 'reflect-metadata';
import 'dotenv/config';
import { DataSource, MigrationInterface } from 'typeorm';
import { AddOwnerDigestLog1795161600000 } from '../database/migrations/1795161600000-AddOwnerDigestLog';
import { FixOwnerDigestUniqueIndex1795251600000 } from '../database/migrations/1795251600000-FixOwnerDigestUniqueIndex';
import { ListSurfaceQueryIndexes1796002800000 } from '../database/migrations/1796002800000-ListSurfaceQueryIndexes';

/**
 * Upgrade-path drill helper (docs/BACKUP.md, session 154): run a NAMED
 * SUBSET of the post-baseline migrations forward through the REAL TypeORM
 * machinery, so a rehearsal can stage data BETWEEN migrations the way a
 * production timeline actually did (release A applies #31, days of traffic
 * write rows, release B applies the #32 constraint-to-index transform on
 * top of them). The API boot path (migrationsRun: true) can only ever run
 * the whole pending tail in one go — this is the missing knob for
 * transform-migration rehearsals, nothing more.
 *
 * Usage (cwd apps/api):
 *   npm run stage-migrations -- list
 *   npm run stage-migrations -- AddOwnerDigestLog
 *   npm run stage-migrations -- FixOwnerDigestUniqueIndex,ListSurfaceQueryIndexes
 *
 * DATABASE_URL selects the target DB (an explicit env wins over .env via
 * dotenv's no-override rule). Prints one JSON line: requested / applied /
 * migrationsTotal. Exit 1 on unknown names or DDL failure.
 */

const REGISTRY: Record<string, new () => MigrationInterface> = {
  AddOwnerDigestLog: AddOwnerDigestLog1795161600000,
  FixOwnerDigestUniqueIndex: FixOwnerDigestUniqueIndex1795251600000,
  ListSurfaceQueryIndexes: ListSurfaceQueryIndexes1796002800000,
};

const KNOWN = Object.keys(REGISTRY).join(',');

async function main(): Promise<void> {
  const arg = (process.argv[2] || '').trim();
  if (arg === 'list') {
    console.log(KNOWN);
    return;
  }
  const names = arg.split(',').map((s) => s.trim()).filter(Boolean);
  if (names.length === 0) {
    console.error(`usage: stage-migrations <name>[,<name>...] | list (known: ${KNOWN})`);
    process.exit(1);
  }
  for (const n of names) {
    if (!REGISTRY[n]) {
      console.error(`unknown migration '${n}'; known: ${KNOWN}`);
      process.exit(1);
    }
  }
  if (!process.env.DATABASE_URL) {
    console.error('DATABASE_URL is required (no silent dev fallback here)');
    process.exit(1);
  }
  const ds = new DataSource({
    type: 'postgres',
    url: process.env.DATABASE_URL,
    synchronize: false,
    migrationsRun: false,
    // Class refs only, no entities: these migrations are pure DDL and the
    // subset array is exactly what TypeORM will consider "pending".
    migrations: names.map((n) => REGISTRY[n]) as unknown as never[],
  });
  await ds.initialize();
  const applied = await ds.runMigrations();
  const rows = await ds.query('SELECT count(*)::int AS c FROM migrations');
  console.log(
    JSON.stringify({
      requested: names,
      applied: applied.map((m) => m.name),
      migrationsTotal: rows[0].c,
    }),
  );
  await ds.destroy();
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
