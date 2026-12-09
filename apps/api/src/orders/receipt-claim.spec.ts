import {
  claimGuestOrdersForEmail,
  MAX_CLAIM_ORDERS_PER_REGISTER,
} from './receipt-claim';

/**
 * Unit pins for the register-time receipt-claim core (Phase 24 #1). The
 * SQL SEMANTICS (partial-index probe, CAS, camelCase quoting) are proven
 * live by the scratch smoke; what THIS file pins is every byte the driver
 * ever sees — statement shape, binding params and the exactly-one-audit
 * accounting — against a recording fake EntityManager.
 */

interface FakeEm {
  query: jest.Mock;
}

function fakeEm(): FakeEm {
  return { query: jest.fn(async () => [[], 0]) };
}

const asEm = (f: FakeEm) => f as unknown as import('typeorm').EntityManager;

const updateCall = (f: FakeEm) => f.query.mock.calls[0];
const insertCalls = (f: FakeEm) => f.query.mock.calls.slice(1);

describe('claimGuestOrdersForEmail', () => {
  it('normalizes the claim email the SAME way checkout and the read ladder do', async () => {
    const f = fakeEm();
    f.query
      .mockResolvedValueOnce([[{ id: 'o1', code: 'FO-A1', status: 'pending' }], 1])
      .mockResolvedValueOnce([[], 1]);
    await claimGuestOrdersForEmail(asEm(f), 'u1', '  Mixed-Case@Example.COM ');
    const [updateSql, updateParams] = updateCall(f);
    expect(updateSql).toContain('"contactEmail" = $2');
    expect(updateParams[1]).toBe('mixed-case@example.com');
    // The audit email snapshot rides the same normalized value, and the
    // actor slot carries the USER id (not the order id — the live smoke
    // pins the FK actually holds).
    expect(insertCalls(f)[0][1][3]).toBe('mixed-case@example.com');
    expect(insertCalls(f)[0][1][2]).toBe('u1');
  });

  it('a blank/whitespace email claims NOTHING — zero statements', async () => {
    for (const junk of ['', '   ', '\t\n', undefined as unknown as string]) {
      const f = fakeEm();
      const claimed = await claimGuestOrdersForEmail(asEm(f), 'u1', junk);
      expect(claimed).toEqual([]);
      expect(f.query).not.toHaveBeenCalled();
    }
  });

  it('zero matches: exactly ONE UPDATE probe, no INSERT, empty result', async () => {
    const f = fakeEm();
    const claimed = await claimGuestOrdersForEmail(asEm(f), 'u1', 'none@example.com');
    expect(claimed).toEqual([]);
    expect(f.query).toHaveBeenCalledTimes(1);
    expect(updateCall(f)[0]).toContain('UPDATE orders SET "userId" = $1');
  });

  it('UPDATE shape: CAS on userId IS NULL + proof equality + bounded cap + RETURNING identity', async () => {
    const f = fakeEm();
    await claimGuestOrdersForEmail(asEm(f), 'u1', 'x@y.com');
    const [sql, params] = updateCall(f);
    // The camelCase columns MUST be quoted (psql folds unquoted identifiers).
    expect(sql).toContain('WHERE "userId" IS NULL AND "contactEmail" = $2');
    expect(sql).toContain('RETURNING id, code, "status"');
    expect(sql).toContain('LIMIT $3');
    expect(params[0]).toBe('u1');
    expect(params[1]).toBe('x@y.com');
    expect(params[2]).toBe(MAX_CLAIM_ORDERS_PER_REGISTER);
  });

  it('one audit INSERT per adopted row: claim source, from == to, actor = the new account', async () => {
    const f = fakeEm();
    f.query
      .mockResolvedValueOnce([
        [
          { id: 'o1', code: 'FO-A1', status: 'pending' },
          { id: 'o2', code: 'FO-A2', status: 'completed' },
        ],
        2,
      ])
      .mockResolvedValue([[], 1]);
    const claimed = await claimGuestOrdersForEmail(asEm(f), 'u9', 'x@y.com');

    expect(f.query).toHaveBeenCalledTimes(3); // UPDATE + 2 INSERTs
    const inserts = insertCalls(f);
    expect(inserts.map(([, params]) => params)).toEqual([
      ['o1', 'pending', 'u9', 'x@y.com'],
      ['o2', 'completed', 'u9', 'x@y.com'],
    ]);
    for (const [sql] of inserts) {
      expect(sql).toContain("VALUES ($1, $2, $2, 'claim', $3, 'customer', $4)");
      expect(sql).toContain('INSERT INTO order_status_audits');
    }
    expect(claimed).toEqual([
      { id: 'o1', code: 'FO-A1', status: 'pending' },
      { id: 'o2', code: 'FO-A2', status: 'completed' },
    ]);
  });

  it('tolerates BOTH raw return shapes: the [rows, rowCount] tuple and a bare rows array', async () => {
    // session-71 trap: DML-with-RETURNING is a TUPLE on this stack, but the
    // normalizer must not invent rows when a driver variant returns a plain
    // array (rowsOfQueryResult is shared with stock-restock for exactly this).
    const tuple = fakeEm();
    tuple.query
      .mockResolvedValueOnce([[{ id: 'o1', code: 'FO-A1', status: 'pending' }], 1])
      .mockResolvedValueOnce([[], 1]);
    await expect(claimGuestOrdersForEmail(asEm(tuple), 'u1', 'x@y.com')).resolves.toHaveLength(1);

    const bare = fakeEm();
    bare.query
      .mockResolvedValueOnce([{ id: 'o1', code: 'FO-A1', status: 'pending' }])
      .mockResolvedValueOnce([]);
    await expect(claimGuestOrdersForEmail(asEm(bare), 'u1', 'x@y.com')).resolves.toHaveLength(1);
  });
});
