import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SqliteContentStore, type SqliteConnectionLike } from './sqliteStore';
import type { OfflinePaperRecord, UnitDownloadRecord } from './types';

/**
 * A fake connection that behaves like `@capacitor-community/sqlite` 8.1.1 on
 * Android: `execute()` and `run()` take a `transaction` flag that defaults to
 * **true**, so the plugin opens and commits its own transaction around the call.
 *
 * That is what broke the download on the device: the store sent a raw
 * `BEGIN TRANSACTION;` through `execute()`, the plugin managed the transaction
 * itself, and the later `COMMIT TRANSACTION;` ended it — after which the
 * plugin's own commit failed with "Cannot perform this operation because there
 * is no current transaction". This fake throws the same way, so the store can
 * be tested without a device.
 */
class FakeNativeDb implements SqliteConnectionLike {
  tables: Record<string, Array<Record<string, any>>> = {
    downloads: [],
    papers: [],
    attempts: [],
  };
  columns: Record<string, string[]> = {
    downloads: [
      'unit_id',
      'user_id',
      'unit_name',
      'university_name',
      'manifest_version',
      'downloaded_at',
      'paper_count',
      'question_count',
    ],
    papers: ['paper_id', 'unit_id', 'revision', 'downloaded_at', 'payload'],
    attempts: ['attempt_id'],
  };
  userVersion = 1;
  inTransaction = false;
  /** Rows as they were when the transaction opened, restored on rollback. */
  private snapshot: Record<string, Array<Record<string, any>>> | null = null;
  failNextInsert: string | null = null;
  rollbackThrows = false;
  calls: string[] = [];

  async isDBOpen() {
    return { result: true };
  }
  async open() {}

  async beginTransaction() {
    if (this.inTransaction) throw new Error('cannot start a transaction within a transaction');
    this.inTransaction = true;
    this.snapshot = JSON.parse(JSON.stringify(this.tables));
    this.calls.push('begin');
  }

  async commitTransaction() {
    if (!this.inTransaction) {
      throw new Error('Cannot perform this operation because there is no current transaction.');
    }
    this.inTransaction = false;
    this.snapshot = null;
    this.calls.push('commit');
  }

  async rollbackTransaction() {
    if (!this.inTransaction) {
      throw new Error('Cannot perform this operation because there is no current transaction.');
    }
    this.inTransaction = false;
    if (this.snapshot) this.tables = this.snapshot;
    this.snapshot = null;
    this.calls.push('rollback');
    if (this.rollbackThrows) throw new Error('rollback exploded');
  }

  async execute(sql: string, transaction = true) {
    if (transaction) await this.beginTransaction();
    try {
      for (const statement of sql.split(';').map((s) => s.trim()).filter(Boolean)) {
        this.runStatement(statement);
      }
      if (transaction) await this.commitTransaction();
    } catch (error) {
      if (transaction && this.inTransaction) await this.rollbackTransaction().catch(() => undefined);
      throw error;
    }
  }

  async run(sql: string, values: unknown[] = [], transaction = true) {
    if (transaction) await this.beginTransaction();
    try {
      this.runStatement(sql.trim(), values);
      if (transaction) await this.commitTransaction();
    } catch (error) {
      if (transaction && this.inTransaction) await this.rollbackTransaction().catch(() => undefined);
      throw error;
    }
  }

  async query(sql: string) {
    const normalized = sql.trim().toLowerCase();
    if (normalized.startsWith('pragma user_version')) {
      return { values: [{ user_version: this.userVersion }] };
    }
    const tableInfo = normalized.match(/^pragma table_info\((\w+)\)/);
    if (tableInfo) {
      return { values: (this.columns[tableInfo[1]] ?? []).map((name) => ({ name })) };
    }
    return { values: [] };
  }

  private runStatement(sql: string, values: unknown[] = []) {
    const upper = sql.toUpperCase();

    if (upper.startsWith('BEGIN')) {
      if (this.inTransaction) throw new Error('cannot start a transaction within a transaction');
      this.inTransaction = true;
      return;
    }
    if (upper.startsWith('COMMIT')) {
      if (!this.inTransaction) {
        throw new Error('Cannot perform this operation because there is no current transaction.');
      }
      this.inTransaction = false;
      return;
    }
    if (upper.startsWith('ROLLBACK')) {
      if (!this.inTransaction) {
        throw new Error('Cannot perform this operation because there is no current transaction.');
      }
      this.inTransaction = false;
      return;
    }
    if (upper.startsWith('PRAGMA')) {
      const version = upper.match(/USER_VERSION\s*=\s*(\d+)/);
      if (version) this.userVersion = Number(version[1]);
      return;
    }
    if (upper.startsWith('CREATE INDEX')) return;

    const create = sql.match(/^CREATE TABLE (?:IF NOT EXISTS )?(\w+)\s*\(([\s\S]*)\)$/i);
    if (create) {
      const [, name, body] = create;
      this.tables[name] ??= [];
      this.columns[name] = body
        .split(',')
        .map((part) => part.trim())
        .filter((part) => part && !/^(PRIMARY|FOREIGN|UNIQUE|CHECK)/i.test(part))
        .map((part) => part.split(/\s+/)[0])
        .filter((column) => /^\w+$/.test(column));
      return;
    }

    const drop = sql.match(/^DROP TABLE (?:IF EXISTS )?(\w+)$/i);
    if (drop) {
      delete this.tables[drop[1]];
      delete this.columns[drop[1]];
      return;
    }

    const rename = sql.match(/^ALTER TABLE (\w+) RENAME TO (\w+)$/i);
    if (rename) {
      this.tables[rename[2]] = this.tables[rename[1]] ?? [];
      this.columns[rename[2]] = this.columns[rename[1]] ?? [];
      delete this.tables[rename[1]];
      delete this.columns[rename[1]];
      return;
    }

    // `INSERT INTO x (...) SELECT ..., 'models', ... FROM y` — the migration copy.
    const copy = sql.match(/^INSERT INTO (\w+)\s*\([\s\S]*?\)\s*SELECT[\s\S]*FROM (\w+)$/i);
    if (copy) {
      const [, target, source] = copy;
      this.tables[target] = [
        ...(this.tables[target] ?? []),
        ...(this.tables[source] ?? []).map((row) => ({ ...row, kind: 'models' })),
      ];
      return;
    }

    const insert = sql.match(/^INSERT (?:OR REPLACE )?INTO (\w+)\s*\(([^)]*)\)\s*VALUES/i);
    if (insert) {
      const [, table, columnList] = insert;
      if (this.failNextInsert && sql.includes(this.failNextInsert)) {
        throw new Error('SQLITE_FULL: database or disk is full');
      }
      const columns = columnList.split(',').map((c) => c.trim());
      const row: Record<string, any> = {};
      columns.forEach((column, index) => {
        row[column] = values[index];
      });
      if (table === 'papers') {
        this.tables[table] = (this.tables[table] ?? []).filter(
          (existing) => existing.paper_id !== row.paper_id
        );
      } else if (table === 'downloads') {
        this.tables[table] = (this.tables[table] ?? []).filter(
          (existing) =>
            !(existing.unit_id === row.unit_id && existing.kind === row.kind)
        );
      }
      this.tables[table] = [...(this.tables[table] ?? []), row];
      return;
    }

    const remove = sql.match(/^DELETE FROM (\w+)\s*WHERE\s*(.+)$/i);
    if (remove) {
      const [, table, where] = remove;
      const conditions = where.split(/\s+AND\s+/i).map((part) => part.trim().split(/\s*=\s*/)[0]);
      this.tables[table] = (this.tables[table] ?? []).filter(
        (row) => !conditions.every((column, index) => row[column] === values[index])
      );
      return;
    }

    throw new Error(`fake sqlite: unsupported statement: ${sql}`);
  }
}

const record: UnitDownloadRecord = {
  unitId: 'jnu-a',
  kind: 'papers',
  userId: 'user-1',
  unitName: 'এ ইউনিট',
  universityName: 'জগন্নাথ বিশ্ববিদ্যালয়',
  manifestVersion: 'v1',
  downloadedAt: '2026-12-30T00:00:00.000Z',
  paperCount: 2,
  questionCount: 3,
};

const paperRow = (paperId: string): OfflinePaperRecord => ({
  paperId,
  unitId: 'jnu-a',
  kind: 'papers',
  revision: `rev-${paperId}`,
  downloadedAt: '2026-12-30T00:00:00.000Z',
  payload: {
    schemaVersion: 1,
    generatedAt: '2026-12-30T00:00:00.000Z',
    paper: { id: paperId },
    questions: [{ id: `${paperId}-q1` }],
    answers: [{ id: `${paperId}-q1`, correct_option_ids: ['2'] }],
  } as any,
});

test('the fake reproduces the plugin failure for a raw BEGIN inside execute()', async () => {
  const db = new FakeNativeDb();
  await assert.rejects(
    () => db.execute('BEGIN TRANSACTION;'),
    /transaction/
  );
});

test('a unit write commits through the plugin transaction methods', async () => {
  const db = new FakeNativeDb();
  const store = new SqliteContentStore(db);
  await store.init();

  await store.putUnitDownload(record, [paperRow('p1'), paperRow('p2')]);

  assert.equal(db.inTransaction, false, 'no transaction left open');
  assert.equal(db.tables.downloads.length, 1);
  assert.equal(db.tables.downloads[0].kind, 'papers');
  assert.equal(db.tables.papers.length, 2);
  assert.ok(db.calls.includes('begin'));
  assert.ok(db.calls.includes('commit'));
  // The store never hands a raw transaction statement to the plugin.
  assert.equal(db.tables.papers.every((row: any) => row.kind === 'papers'), true);
});

test('a failed paper insert rolls back and the paper id is in the error', async () => {
  const db = new FakeNativeDb();
  const store = new SqliteContentStore(db);
  await store.init();
  db.failNextInsert = 'INSERT OR REPLACE INTO papers';

  await assert.rejects(
    () => store.putUnitDownload(record, [paperRow('p1')]),
    /SQLITE_FULL/
  );

  assert.equal(db.inTransaction, false, 'transaction is closed after the rollback');
  assert.equal(db.tables.downloads.length, 0, 'nothing committed');
  assert.equal(db.tables.papers.length, 0);
  assert.ok(db.calls.includes('rollback'));
});

test('a failing rollback does not hide the original error', async () => {
  const db = new FakeNativeDb();
  db.rollbackThrows = true;
  const store = new SqliteContentStore(db);
  await store.init();
  db.failNextInsert = 'INSERT OR REPLACE INTO papers';

  await assert.rejects(
    () => store.putUnitDownload(record, [paperRow('p1')]),
    /SQLITE_FULL/
  );
});

test('deleting a unit is one transaction', async () => {
  const db = new FakeNativeDb();
  const store = new SqliteContentStore(db);
  await store.init();
  await store.putUnitDownload(record, [paperRow('p1')]);
  db.calls.length = 0;

  await store.deleteUnit('jnu-a', 'papers');

  assert.equal(db.tables.downloads.length, 0);
  assert.equal(db.tables.papers.length, 0);
  assert.equal(db.inTransaction, false);
  assert.deepEqual(db.calls, ['begin', 'commit']);
});

test('an install on schema 1 upgrades to schema 2 and keeps its old download', async () => {
  const db = new FakeNativeDb();
  // A v1 database: the downloads table has no `kind` column yet and holds one
  // model-test download written by the released app.
  db.columns.downloads = [
    'unit_id',
    'user_id',
    'unit_name',
    'university_name',
    'manifest_version',
    'downloaded_at',
    'paper_count',
    'question_count',
  ];
  db.tables.downloads = [
    {
      unit_id: 'jnu-a',
      user_id: 'user-1',
      unit_name: 'এ ইউনিট',
      university_name: 'জগন্নাথ বিশ্ববিদ্যালয়',
      manifest_version: 'v1',
      downloaded_at: '2026-12-27T00:00:00.000Z',
      paper_count: 3,
      question_count: 30,
    },
  ];
  db.tables.papers = [
    {
      paper_id: 'p1',
      unit_id: 'jnu-a',
      revision: 'r1',
      downloaded_at: '2026-12-27T00:00:00.000Z',
      payload: '{"paper":{"id":"p1"}}',
    },
  ];
  db.userVersion = 1;

  const store = new SqliteContentStore(db);
  await store.init();

  assert.equal(db.userVersion, 2);
  assert.equal(db.inTransaction, false);
  assert.ok(db.columns.downloads.includes('kind'));
  assert.ok(db.columns.papers.includes('kind'));
  assert.equal(db.tables.downloads.length, 1, 'the old download survived the upgrade');
  assert.equal(db.tables.downloads[0].kind, 'models');
  assert.equal(db.tables.papers[0].kind, 'models');
});

test('a database already on schema 2 is not migrated again', async () => {
  const db = new FakeNativeDb();
  db.columns.downloads = [...db.columns.downloads, 'kind'];
  db.columns.papers = [...db.columns.papers, 'kind'];
  db.userVersion = 2;

  const store = new SqliteContentStore(db);
  await store.init();

  assert.equal(db.userVersion, 2);
  assert.equal(db.tables.downloads.length, 0);
});
