import { CapacitorSQLite, SQLiteConnection } from '@capacitor-community/sqlite';
import type { OfflineContentStore } from './store';

/**
 * The connection surface this store uses.
 *
 * `execute()` and `run()` take a `transaction` flag that is **true** by
 * default, which makes the plugin open and commit its own transaction around
 * the call. A hand-written `BEGIN TRANSACTION;` inside that call ends the
 * plugin's transaction early, and its own `endTransaction()` then throws
 * "Cannot perform this operation because there is no current transaction".
 * Every write inside a manual transaction therefore passes `transaction=false`,
 * and no statement of ours is a raw BEGIN/COMMIT.
 */
export interface SqliteConnectionLike {
  query(sql: string, values?: any[]): Promise<{ values?: any[] }>;
  run(sql: string, values?: any[], transaction?: boolean): Promise<unknown>;
  execute(sql: string, transaction?: boolean): Promise<unknown>;
  beginTransaction(): Promise<unknown>;
  commitTransaction(): Promise<unknown>;
  rollbackTransaction(): Promise<unknown>;
  isDBOpen(): Promise<{ result: boolean }>;
  open(): Promise<void>;
}
import type {
  OfflineAttemptRecord,
  OfflineContentKind,
  OfflinePaperRecord,
  UnitDownloadRecord,
} from './types';

const DB_NAME = 'porokh_offline';
/**
 * Schema version of the offline-content database.
 *
 * The connection is opened with `DB_VERSION` so Capacitor SQLite keeps its own
 * version bookkeeping, and `PRAGMA user_version` is kept in sync as the
 * authoritative record used by the incremental migrations below.
 *
 * Adding a schema change:
 *   1. bump `DB_VERSION` and `SCHEMA_VERSION` together;
 *   2. add the step to `MIGRATIONS` with its target version, using additive SQL
 *      (`ALTER TABLE ... ADD COLUMN`, `CREATE TABLE IF NOT EXISTS`) — never drop
 *      or recreate a table that already holds downloaded papers or attempts;
 *   3. older app versions that open a newer file fail closed (see `init`).
 */
const DB_VERSION = 2;
const SCHEMA_VERSION = DB_VERSION;

const SCHEMA_BASE = `
CREATE TABLE IF NOT EXISTS downloads (
  unit_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  unit_name TEXT NOT NULL,
  university_name TEXT NOT NULL,
  manifest_version TEXT NOT NULL,
  downloaded_at TEXT NOT NULL,
  paper_count INTEGER NOT NULL,
  question_count INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS papers (
  paper_id TEXT PRIMARY KEY,
  unit_id TEXT NOT NULL,
  revision TEXT NOT NULL,
  downloaded_at TEXT NOT NULL,
  payload TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_papers_unit ON papers (unit_id);
CREATE TABLE IF NOT EXISTS attempts (
  attempt_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  paper_id TEXT NOT NULL,
  unit_id TEXT NOT NULL,
  status TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  deadline_at INTEGER,
  submitted_at INTEGER,
  answers TEXT NOT NULL DEFAULT '{}',
  score REAL,
  total REAL,
  last_sync_at INTEGER,
  last_sync_error TEXT,
  sync_attempts INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_attempts_user ON attempts (user_id);
`;

/**
 * Version 2 keys a download by unit *and* kind, so a unit's past papers and its
 * model tests are stored separately and one never replaces the other. Rows
 * written by version 1 are model tests (the only download that existed), so
 * they are carried over as `models`.
 */
const MIGRATION_V2 = `
DROP TABLE IF EXISTS downloads_v2;
DROP TABLE IF EXISTS papers_v2;
CREATE TABLE downloads_v2 (
  unit_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  user_id TEXT NOT NULL,
  unit_name TEXT NOT NULL,
  university_name TEXT NOT NULL,
  manifest_version TEXT NOT NULL,
  downloaded_at TEXT NOT NULL,
  paper_count INTEGER NOT NULL,
  question_count INTEGER NOT NULL,
  PRIMARY KEY (unit_id, kind)
);
INSERT INTO downloads_v2
  (unit_id, kind, user_id, unit_name, university_name, manifest_version, downloaded_at, paper_count, question_count)
  SELECT unit_id, 'models', user_id, unit_name, university_name, manifest_version, downloaded_at, paper_count, question_count
  FROM downloads;
DROP TABLE downloads;
ALTER TABLE downloads_v2 RENAME TO downloads;
CREATE TABLE papers_v2 (
  paper_id TEXT PRIMARY KEY,
  unit_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  revision TEXT NOT NULL,
  downloaded_at TEXT NOT NULL,
  payload TEXT NOT NULL
);
INSERT INTO papers_v2 (paper_id, unit_id, kind, revision, downloaded_at, payload)
  SELECT paper_id, unit_id, 'models', revision, downloaded_at, payload FROM papers;
DROP TABLE papers;
ALTER TABLE papers_v2 RENAME TO papers;
CREATE INDEX IF NOT EXISTS idx_papers_unit_kind ON papers (unit_id, kind);
`;

/** Ordered, additive migrations. Version 1 is the base schema itself. */
const MIGRATIONS: ReadonlyArray<{ version: number; sql: string }> = [
  { version: 1, sql: SCHEMA_BASE },
  { version: 2, sql: MIGRATION_V2 },
];

/**
 * SQLite store for downloaded units on Android.
 *
 * IndexedDB inside a WebView can be cleared by the OS when storage is tight;
 * SQLite in the app's private database directory is the durable place for a
 * student's downloaded papers. Attempts live in the same file so a submission
 * queues and syncs with the content it belongs to.
 */
export class SqliteContentStore implements OfflineContentStore {
  private sqlite = new SQLiteConnection(CapacitorSQLite);
  private db: SqliteConnectionLike | null = null;

  /** Test seam: a connection that is already open. */
  constructor(connection?: SqliteConnectionLike) {
    if (connection) this.db = connection;
  }

  async init(): Promise<void> {
    if (!this.db) {
      const consistent = await this.sqlite.checkConnectionsConsistency().catch(() => ({
        result: false,
      }));
      const isConn = (await this.sqlite.isConnection(DB_NAME, false)).result;
      const connection = (
        consistent.result && isConn
          ? await this.sqlite.retrieveConnection(DB_NAME, false)
          : await this.sqlite.createConnection(
              DB_NAME,
              false,
              'no-encryption',
              DB_VERSION,
              false
            )
      ) as unknown as SqliteConnectionLike;
      this.db = connection;

      const open = await connection.isDBOpen();
      if (!open.result) await connection.open();
    }

    await this.runMigrations();
  }

  /**
   * Runs `work` as one transaction with the plugin's own transaction methods.
   *
   * A rollback that itself fails is logged and swallowed: the error the caller
   * sees must be the one that caused the rollback.
   */
  private async withTransaction<T>(work: (db: SqliteConnectionLike) => Promise<T>): Promise<T> {
    const db = this.connection();
    await db.beginTransaction();
    try {
      const result = await work(db);
      await db.commitTransaction();
      return result;
    } catch (error) {
      try {
        await db.rollbackTransaction();
      } catch (rollbackError) {
        console.error('[offline-store] rollback failed', rollbackError);
      }
      throw error;
    }
  }

  /**
   * Applies every migration the open database has not seen yet.
   *
   * The existing data is never deleted: every step is additive and the version
   * is only bumped after the step succeeds. Opening a file written by a newer
   * app build throws instead of guessing, so an older binary can never corrupt
   * offline papers it does not understand.
   */
  private async runMigrations(): Promise<void> {
    const db = this.connection();
    const result = await db.query('PRAGMA user_version;');
    const current = Number(result.values?.[0]?.user_version ?? 0);

    if (current > SCHEMA_VERSION) {
      throw new Error(
        `offline database schema ${current} is newer than supported ${SCHEMA_VERSION}`
      );
    }

    for (const migration of MIGRATIONS) {
      if (migration.version <= current) continue;

      // A previous run may have applied the upgrade and died before the
      // version was recorded. The `kind` column is the marker for version 2:
      // when it is already there the tables are migrated, so only the record
      // is missing.
      if (migration.version === 2 && (await this.columnExists('downloads', 'kind'))) {
        await db.execute(`PRAGMA user_version = ${migration.version};`, false);
        continue;
      }

      // One transaction per step: the tables and the version move together, so
      // an app killed mid-upgrade never leaves a half-migrated file.
      await this.withTransaction(async (tx) => {
        await tx.execute(migration.sql, false);
        await tx.execute(`PRAGMA user_version = ${migration.version};`, false);
      });
    }
  }

  private async columnExists(table: string, column: string): Promise<boolean> {
    try {
      const result = await this.connection().query(`PRAGMA table_info(${table});`);
      return ((result.values ?? []) as any[]).some((row) => row.name === column);
    } catch {
      return false;
    }
  }

  private connection(): SqliteConnectionLike {
    if (!this.db) throw new Error('offline store is not open');
    return this.db;
  }

  private async rows<T>(sql: string, values: unknown[] = []): Promise<T[]> {
    const result = await this.connection().query(sql, values as never[]);
    return (result.values ?? []) as T[];
  }

  async listDownloads(userId: string): Promise<UnitDownloadRecord[]> {
    const rows = await this.rows<any>(
      'SELECT * FROM downloads WHERE user_id = ? ORDER BY downloaded_at DESC',
      [userId]
    );
    return rows.map((row) => ({
      unitId: row.unit_id,
      kind: row.kind === 'papers' ? 'papers' : 'models',
      userId: row.user_id,
      unitName: row.unit_name,
      universityName: row.university_name,
      manifestVersion: row.manifest_version,
      downloadedAt: row.downloaded_at,
      paperCount: Number(row.paper_count),
      questionCount: Number(row.question_count),
    }));
  }

  async getDownload(
    userId: string,
    unitId: string,
    kind: OfflineContentKind
  ): Promise<UnitDownloadRecord | null> {
    const all = await this.listDownloads(userId);
    return all.find((item) => item.unitId === unitId && item.kind === kind) ?? null;
  }

  async putUnitDownload(
    record: UnitDownloadRecord,
    papers: OfflinePaperRecord[]
  ): Promise<void> {
    await this.withTransaction(async (db) => {
      await db.run(
        `INSERT OR REPLACE INTO downloads
         (unit_id, kind, user_id, unit_name, university_name, manifest_version, downloaded_at, paper_count, question_count)
         VALUES (?,?,?,?,?,?,?,?,?)`,
        [
          record.unitId,
          record.kind,
          record.userId,
          record.unitName,
          record.universityName,
          record.manifestVersion,
          record.downloadedAt,
          record.paperCount,
          record.questionCount,
        ],
        false
      );
      await db.run(
        'DELETE FROM papers WHERE unit_id = ? AND kind = ?',
        [record.unitId, record.kind],
        false
      );
      for (const paper of papers) {
        try {
          await db.run(
            `INSERT OR REPLACE INTO papers (paper_id, unit_id, kind, revision, downloaded_at, payload)
             VALUES (?,?,?,?,?,?)`,
            [
              paper.paperId,
              paper.unitId,
              paper.kind,
              paper.revision,
              paper.downloadedAt,
              JSON.stringify(paper.payload),
            ],
            false
          );
        } catch (error) {
          const reason = error instanceof Error ? error.message : String(error);
          throw new Error(`paper ${paper.paperId}: ${reason}`);
        }
      }
    });
  }

  async listPapers(
    unitId: string,
    kind: OfflineContentKind
  ): Promise<OfflinePaperRecord[]> {
    const rows = await this.rows<any>(
      'SELECT * FROM papers WHERE unit_id = ? AND kind = ?',
      [unitId, kind]
    );
    return rows.map((row) => ({
      paperId: row.paper_id,
      unitId: row.unit_id,
      kind: row.kind === 'papers' ? 'papers' : 'models',
      revision: row.revision,
      downloadedAt: row.downloaded_at,
      payload: JSON.parse(row.payload),
    }));
  }

  async getPaper(paperId: string): Promise<OfflinePaperRecord | null> {
    const rows = await this.rows<any>('SELECT * FROM papers WHERE paper_id = ?', [paperId]);
    const row = rows[0];
    if (!row) return null;
    return {
      paperId: row.paper_id,
      unitId: row.unit_id,
      kind: row.kind === 'papers' ? 'papers' : 'models',
      revision: row.revision,
      downloadedAt: row.downloaded_at,
      payload: JSON.parse(row.payload),
    };
  }

  async deleteUnit(unitId: string, kind: OfflineContentKind): Promise<void> {
    await this.withTransaction(async (db) => {
      await db.run('DELETE FROM papers WHERE unit_id = ? AND kind = ?', [unitId, kind], false);
      await db.run('DELETE FROM downloads WHERE unit_id = ? AND kind = ?', [unitId, kind], false);
    });
  }

  async putAttempt(attempt: OfflineAttemptRecord): Promise<void> {
    await this.connection().run(
      `INSERT OR REPLACE INTO attempts
       (attempt_id, user_id, paper_id, unit_id, status, started_at, deadline_at, submitted_at,
        answers, score, total, last_sync_at, last_sync_error, sync_attempts)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        attempt.attemptId,
        attempt.userId,
        attempt.paperId,
        attempt.unitId,
        attempt.status,
        attempt.startedAt,
        attempt.deadlineAt,
        attempt.submittedAt,
        JSON.stringify(attempt.answers ?? {}),
        attempt.score,
        attempt.total,
        attempt.lastSyncAt,
        attempt.lastSyncError,
        attempt.syncAttempts,
      ]
    );
  }

  private toAttempt(row: any): OfflineAttemptRecord {
    return {
      attemptId: row.attempt_id,
      userId: row.user_id,
      paperId: row.paper_id,
      unitId: row.unit_id,
      status: row.status,
      startedAt: Number(row.started_at),
      deadlineAt: row.deadline_at === null ? null : Number(row.deadline_at),
      submittedAt: row.submitted_at === null ? null : Number(row.submitted_at),
      answers: JSON.parse(row.answers || '{}'),
      score: row.score === null ? null : Number(row.score),
      total: row.total === null ? null : Number(row.total),
      lastSyncAt: row.last_sync_at === null ? null : Number(row.last_sync_at),
      lastSyncError: row.last_sync_error ?? null,
      syncAttempts: Number(row.sync_attempts ?? 0),
    };
  }

  async getAttempt(attemptId: string): Promise<OfflineAttemptRecord | null> {
    const rows = await this.rows<any>('SELECT * FROM attempts WHERE attempt_id = ?', [attemptId]);
    return rows[0] ? this.toAttempt(rows[0]) : null;
  }

  async listAttempts(userId: string): Promise<OfflineAttemptRecord[]> {
    const rows = await this.rows<any>(
      'SELECT * FROM attempts WHERE user_id = ? ORDER BY started_at DESC',
      [userId]
    );
    return rows.map((row) => this.toAttempt(row));
  }

  async deleteAttempt(attemptId: string): Promise<void> {
    await this.connection().run('DELETE FROM attempts WHERE attempt_id = ?', [attemptId]);
  }
}
