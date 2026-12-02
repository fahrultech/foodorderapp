import {
  INTEGRITY_INVARIANTS,
  DEFAULT_INTEGRITY_RESTOCK_GRACE_MINUTES,
  DEFAULT_INTEGRITY_SAMPLE_CAP,
  MAX_INTEGRITY_SAMPLE_CAP,
  integrityExitCode,
  resolveIntegrityConfig,
  runIntegrityAudit,
} from './integrity';

/**
 * Unit gate for the Phase 20 integrity scanner (session 163). The stub
 * runner records EVERY sql/param pair the audit emits, so the derived
 * count/sample arms ("the count and its samples can never drift") are
 * executable claims, not comments. The live cross-table truth (real rows
 * violating each invariant) is proven by the scratch-DB smoke in DEVLOG —
 * unit mocks cannot catch SQL-shape mistakes (standing lesson).
 */

type Probe = {
  cnt?: unknown; // returned by the COUNT arm
  rows?: Array<Record<string, unknown>>; // returned by the SAMPLE arm
  throws?: string;
};

function stubRunner(perId: Record<string, Probe> = {}) {
  const calls: Array<{ sql: string; params: unknown[] }> = [];
  // Invariant bodies are unique strings; map COUNT/SAMPLE sql back to the
  // invariant by substring search of its bodySql inside the derived sql.
  const find = (sql: string): [string, Probe] => {
    for (const inv of INTEGRITY_INVARIANTS) {
      if (sql.includes(inv.bodySql)) return [inv.id, perId[inv.id] ?? {}];
    }
    throw new Error(`sql for an unknown invariant: ${sql.slice(0, 80)}`);
  };
  return {
    calls,
    query: async (sql: string, params: unknown[] = []) => {
      calls.push({ sql, params });
      const [id, probe] = find(sql);
      void id;
      if (probe.throws) throw new Error(probe.throws);
      if (sql.startsWith('SELECT COUNT(1)')) return [{ cnt: probe.cnt ?? '0' }];
      return probe.rows ?? [];
    },
  };
}

describe('resolveIntegrityConfig', () => {
  it('defaults: grace 120 min, sample cap 10', () => {
    expect(resolveIntegrityConfig({})).toEqual({
      restockGraceMinutes: DEFAULT_INTEGRITY_RESTOCK_GRACE_MINUTES,
      sampleCap: DEFAULT_INTEGRITY_SAMPLE_CAP,
    });
  });

  it('explicit overrides ride through', () => {
    expect(
      resolveIntegrityConfig({
        INTEGRITY_RESTOCK_GRACE_MINUTES: '30',
        INTEGRITY_SAMPLE_CAP: '25',
      }),
    ).toEqual({ restockGraceMinutes: 30, sampleCap: 25 });
  });

  it('garbage / non-positive falls back to the default (same idiom as the repair knobs)', () => {
    expect(
      resolveIntegrityConfig({
        INTEGRITY_RESTOCK_GRACE_MINUTES: 'abc',
        INTEGRITY_SAMPLE_CAP: '0',
      }),
    ).toEqual({ restockGraceMinutes: 120, sampleCap: 10 });
    expect(resolveIntegrityConfig({ INTEGRITY_SAMPLE_CAP: '-5' }).sampleCap).toBe(10);
    expect(resolveIntegrityConfig({ INTEGRITY_SAMPLE_CAP: '1.5' }).sampleCap).toBe(10);
  });

  it('the cap is CLAMPED to 100 — a runaway env cannot turn the audit into a dump', () => {
    expect(resolveIntegrityConfig({ INTEGRITY_SAMPLE_CAP: '99999' }).sampleCap).toBe(
      MAX_INTEGRITY_SAMPLE_CAP,
    );
  });
});

describe('invariant registry (static contract)', () => {
  it('ships the documented ids, unique and in order', () => {
    expect(INTEGRITY_INVARIANTS.map((i) => i.id)).toEqual([
      'order_without_items',
      'foreign_dish_line',
      'promo_usage_without_order',
      'terminal_status_without_timestamp',
      'payment_without_order',
      'review_off_non_completed',
      'restock_marker_without_cancel',
      'restock_backlog_overdue',
      'order_total_mismatch',
      'subtotal_mismatch',
    ]);
    expect(new Set(INTEGRITY_INVARIANTS.map((i) => i.id)).size).toBe(
      INTEGRITY_INVARIANTS.length,
    );
  });

  it('every probe is SELECT-only and keys its first column as the row PK', () => {
    for (const inv of INTEGRITY_INVARIANTS) {
      expect(inv.bodySql.trim()).toMatch(/^SELECT /);
      expect(inv.bodySql.trim()).not.toMatch(
        /\b(INSERT|UPDATE|DELETE|ALTER|DROP|TRUNCATE|CREATE)\b/,
      );
      // First projection is `<alias>.id` — the sample ORDER BY q.id depends on it.
      expect(inv.bodySql.trim()).toMatch(/^SELECT \w+\.id,/);
      expect(inv.description.length).toBeGreaterThan(20);
    }
  });

  it('camelCase schema columns are ALWAYS double-quoted (psql folds bare ones to lowercase)', () => {
    for (const inv of INTEGRITY_INVARIANTS) {
      const unquoted = inv.bodySql.replace(/"[^"]*"/g, '');
      // After stripping quoted spans, no bare camelCase identifier may remain
      // (SQL keywords/functions used here are all lowercase snake).
      expect(unquoted).not.toMatch(/[a-z][a-z0-9_]*[A-Z]/);
    }
  });

  it('exactly the grace-window probe consumes $1', () => {
    const using = INTEGRITY_INVARIANTS.filter((i) => i.bodySql.includes('$1'));
    expect(using.map((i) => i.id)).toEqual(['restock_backlog_overdue']);
    expect(using[0].usesGrace).toBe(true);
  });
});

describe('runIntegrityAudit', () => {
  it('clean DB: every probe readable, zero total, status clean, exit class 0', async () => {
    const runner = stubRunner();
    const report = await runIntegrityAudit(runner, {
      restockGraceMinutes: 120,
      sampleCap: 10,
    });
    expect(report.status).toBe('clean');
    expect(report.ok).toBe(true);
    expect(report.totalViolations).toBe(0);
    expect(report.invariants).toHaveLength(INTEGRITY_INVARIANTS.length);
    expect(report.invariants.every((i) => i.count === 0 && i.samples.length === 0 && i.error === null)).toBe(
      true,
    );
    expect(Date.parse(report.generatedAt)).not.toBeNaN();
    expect(integrityExitCode(report)).toBe(0);
  });

  it('derives BOTH arms from the SAME bodySql; samples only fetched when count > 0', async () => {
    const runner = stubRunner({
      order_without_items: {
        cnt: '2',
        rows: [
          { id: 'u1', code: 'FO-AAAAAA', status: 'pending' },
          { id: 'u2', code: 'FO-BBBBBB', status: 'completed' },
        ],
      },
    });
    const report = await runIntegrityAudit(runner, { restockGraceMinutes: 120, sampleCap: 10 });
    const inv = INTEGRITY_INVARIANTS[0];
    const countCall = runner.calls.filter(
      (c) => c.sql.startsWith('SELECT COUNT(1)') && c.sql.includes(inv.bodySql),
    );
    const sampleCall = runner.calls.filter(
      (c) => !c.sql.startsWith('SELECT COUNT(1)') && c.sql.includes(inv.bodySql),
    );
    expect(countCall).toHaveLength(1);
    expect(sampleCall).toHaveLength(1); // count 2 > 0 -> samples fetched
    // The clean invariant ran its COUNT arm but never its SAMPLE arm.
    const other = INTEGRITY_INVARIANTS[1];
    expect(
      runner.calls.filter(
        (c) => !c.sql.startsWith('SELECT COUNT(1)') && c.sql.includes(other.bodySql),
      ),
    ).toHaveLength(0);
    // Deterministic order + internally-resolved integer cap.
    expect(sampleCall[0].sql).toMatch(/ORDER BY q\.id LIMIT 10$/);

    const entry = report.invariants[0];
    expect(entry.count).toBe(2); // pg bigint STRING '2' normalized to a number
    expect(entry.samples).toHaveLength(2);
    expect(report.status).toBe('violations');
    expect(report.ok).toBe(false);
    expect(report.totalViolations).toBe(2);
    expect(integrityExitCode(report)).toBe(1);
  });

  it('the cap rides the sample SQL; the grace probe binds its minutes as $1 on BOTH arms', async () => {
    const runner = stubRunner();
    await runIntegrityAudit(runner, { restockGraceMinutes: 33, sampleCap: 5 });
    const grace = INTEGRITY_INVARIANTS.find((i) => i.usesGrace)!;
    const graceCalls = runner.calls.filter((c) => c.sql.includes(grace.bodySql));
    expect(graceCalls).toHaveLength(1); // count only (clean)
    expect(graceCalls[0].params).toEqual([33]);
    const nonGrace = runner.calls.filter(
      (c) => !INTEGRITY_INVARIANTS.some((i) => i.usesGrace && c.sql.includes(i.bodySql)),
    );
    expect(nonGrace.length).toBeGreaterThan(0);
    expect(nonGrace.every((c) => c.params.length === 0)).toBe(true);

    const runner2 = stubRunner({
      order_total_mismatch: { cnt: '9', rows: [{ id: 'x', code: 'FO-X' }] },
    });
    await runIntegrityAudit(runner2, { restockGraceMinutes: 120, sampleCap: 3 });
    expect(
      runner2.calls.some((c) => !c.sql.startsWith('SELECT COUNT(1)') && c.sql.endsWith('LIMIT 3')),
    ).toBe(true);
  });

  it('a probe error downgrades the WHOLE report to broken (exit class 2) while healthy rows still report', async () => {
    const runner = stubRunner({
      payment_without_order: { throws: 'relation "payments" does not exist' },
      order_total_mismatch: { cnt: '4', rows: [{ id: 'x' }] },
    });
    const report = await runIntegrityAudit(runner, { restockGraceMinutes: 120, sampleCap: 10 });
    expect(report.status).toBe('broken');
    expect(report.ok).toBe(false);
    // broken OUTRANKS violations: a broken detector never reads as healthy.
    expect(integrityExitCode(report)).toBe(2);
    const brokenEntry = report.invariants.find((i) => i.id === 'payment_without_order')!;
    expect(brokenEntry.count).toBeNull();
    expect(brokenEntry.samples).toEqual([]);
    expect(brokenEntry.error).toContain('relation "payments" does not exist');
    // The readable probes still contribute their real numbers.
    expect(
      report.invariants.find((i) => i.id === 'order_total_mismatch')!.count,
    ).toBe(4);
    expect(report.totalViolations).toBe(4); // broken probe contributes 0, not junk
  });

  it('tolerates the driver [rows, rowCount] tuple shape on the count arm', async () => {
    const runner = {
      query: async (sql: string) =>
        sql.startsWith('SELECT COUNT(1)') ? [[{ cnt: 1 }], 1] : [],
    };
    const report = await runIntegrityAudit(runner, { restockGraceMinutes: 120, sampleCap: 10 });
    // cnt is the NUMBER 1 here (pg sometimes hands bigint as numeric on
    // aggregates) — normalization is via Number(), both shapes must land.
    expect(report.totalViolations).toBe(INTEGRITY_INVARIANTS.length);
    expect(report.status).toBe('violations');
  });
});
