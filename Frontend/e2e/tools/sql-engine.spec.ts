/** SQL sandbox semantics are checked without a browser or server. */
import { test, expect } from '@playwright/test';
import { SqlSandboxSession } from '../../src/utils/sqlSimulatorEngine';

for (const [condition, expected] of [['score >= 90', 4], ['score <= 92', 2], ['score > 94', 2], ['score < 92', 1], ['score = 94', 1], ['score != 94', 4]] as const) {
  test(`SQL WHERE ${condition} returns the correct students`, () => {
    const result = new SqlSandboxSession().execute(`SELECT name FROM students WHERE ${condition};`);
    expect(result.error).toBeUndefined(); expect(result.rows).toHaveLength(expected);
  });
}

for (const table of ['__proto__', 'constructor', 'toString']) {
  test(`unknown SQL table ${table} returns an error without throwing`, () => {
    const session = new SqlSandboxSession();
    expect(session.execute(`SELECT * FROM ${table};`).error).toBeTruthy();
    expect(session.execute(`INSERT INTO ${table} (name) VALUES ('test');`).error).toBeTruthy();
    expect(session.execute('SELECT * FROM students;').rows).toHaveLength(5);
  });
}
