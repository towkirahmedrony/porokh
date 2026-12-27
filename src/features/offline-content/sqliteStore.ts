import { CapacitorSQLite, SQLiteConnection, type SQLiteDBConnection } from '@capacitor-community/sqlite';
import type { OfflineContentStore } from './store';
import type {
  OfflineAttemptRecord,
  OfflinePaperRecord,
  UnitDownloadRecord,
} from './types';

const DB_NAME = 'porokh_offline';
const DB_VERSION = 1;

const SCHEMA = `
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
 * SQLite store for downloaded units on Android.
 *
 * IndexedDB inside a WebView can be cleared by the OS when storage is tight;
 * SQLite in the app's private database directory is the durable place for a
 * student's downloaded papers. Attempts live in the same file so a submission
 * queues and syncs with the content it belongs to.
 */
export class SqliteContentStore implements OfflineContentStore {
  private sqlite = new SQLiteConnection(CapacitorSQLite);
  private db: SQLiteDBConnection | null = null;

  async init(): Promise<void> {
    const consistent = await this.sqlite.checkConnectionsConsistency().catch(() => ({
      result: false,
    }));
    const isConn = (await this.sqlite.isConnection(DB_NAME, false)).result;
    this.db =
      consistent.result && isConn
        ? await this.sqlite.retrieveConnection(DB_NAME, false)
        : await this.sqlite.createConnection(DB_NAME, false, 'no-encryption', DB_VERSION, false);

    const open = await this.db.isDBOpen();
    if (!open.result) await this.db.open();
    await this.db.execute(SCHEMA);
  }

  private connection(): SQLiteDBConnection {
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
      userId: row.user_id,
      unitName: row.unit_name,
      universityName: row.university_name,
      manifestVersion: row.manifest_version,
      downloadedAt: row.downloaded_at,
      paperCount: Number(row.paper_count),
      questionCount: Number(row.question_count),
    }));
  }

  async getDownload(userId: string, unitId: string): Promise<UnitDownloadRecord | null> {
    const all = await this.listDownloads(userId);
    return all.find((item) => item.unitId === unitId) ?? null;
  }

  async putUnitDownload(
    record: UnitDownloadRecord,
    papers: OfflinePaperRecord[]
  ): Promise<void> {
    const db = this.connection();
    await db.execute('BEGIN TRANSACTION;');
    try {
      await db.run(
        `INSERT OR REPLACE INTO downloads
         (unit_id, user_id, unit_name, university_name, manifest_version, downloaded_at, paper_count, question_count)
         VALUES (?,?,?,?,?,?,?,?)`,
        [
          record.unitId,
          record.userId,
          record.unitName,
          record.universityName,
          record.manifestVersion,
          record.downloadedAt,
          record.paperCount,
          record.questionCount,
        ]
      );
      await db.run('DELETE FROM papers WHERE unit_id = ?', [record.unitId]);
      for (const paper of papers) {
        await db.run(
          `INSERT OR REPLACE INTO papers (paper_id, unit_id, revision, downloaded_at, payload)
           VALUES (?,?,?,?,?)`,
          [
            paper.paperId,
            paper.unitId,
            paper.revision,
            paper.downloadedAt,
            JSON.stringify(paper.payload),
          ]
        );
      }
      await db.execute('COMMIT TRANSACTION;');
    } catch (error) {
      await db.execute('ROLLBACK TRANSACTION;').catch(() => undefined);
      throw error;
    }
  }

  async listPapers(unitId: string): Promise<OfflinePaperRecord[]> {
    const rows = await this.rows<any>('SELECT * FROM papers WHERE unit_id = ?', [unitId]);
    return rows.map((row) => ({
      paperId: row.paper_id,
      unitId: row.unit_id,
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
      revision: row.revision,
      downloadedAt: row.downloaded_at,
      payload: JSON.parse(row.payload),
    };
  }

  async deleteUnit(unitId: string): Promise<void> {
    const db = this.connection();
    await db.run('DELETE FROM papers WHERE unit_id = ?', [unitId]);
    await db.run('DELETE FROM downloads WHERE unit_id = ?', [unitId]);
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
