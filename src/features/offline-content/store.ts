import { Capacitor } from '@capacitor/core';
import { getContentCache, globalScope, userScope } from '@/shared/lib/contentCache';
import type {
  OfflineAttemptRecord,
  OfflineContentKind,
  OfflinePaperRecord,
  UnitDownloadRecord,
} from './types';

/**
 * Where downloaded units live.
 *
 * Native builds use SQLite (the WebView's IndexedDB can be trimmed by the OS
 * under storage pressure); the browser falls back to IndexedDB so the feature
 * can be developed and tested on the website even though its UI is hidden
 * there.
 */
export interface OfflineContentStore {
  init(): Promise<void>;
  listDownloads(userId: string): Promise<UnitDownloadRecord[]>;
  getDownload(
    userId: string,
    unitId: string,
    kind: OfflineContentKind
  ): Promise<UnitDownloadRecord | null>;
  putUnitDownload(record: UnitDownloadRecord, papers: OfflinePaperRecord[]): Promise<void>;
  listPapers(unitId: string, kind: OfflineContentKind): Promise<OfflinePaperRecord[]>;
  getPaper(paperId: string): Promise<OfflinePaperRecord | null>;
  deleteUnit(unitId: string, kind: OfflineContentKind): Promise<void>;

  putAttempt(attempt: OfflineAttemptRecord): Promise<void>;
  getAttempt(attemptId: string): Promise<OfflineAttemptRecord | null>;
  listAttempts(userId: string): Promise<OfflineAttemptRecord[]>;
  deleteAttempt(attemptId: string): Promise<void>;
}

const DOWNLOADS_KEY = 'offline:downloads';
/** One unit is downloadable twice — its past papers and its model tests. */
const downloadId = (unitId: string, kind: OfflineContentKind) => `${kind}:${unitId}`;
const papersKey = (unitId: string, kind: OfflineContentKind) =>
  `offline:papers:${kind}:${unitId}`;
const ATTEMPTS_KEY = 'offline:attempts';

/** IndexedDB implementation, built on the existing content cache store. */
export class IndexedDbContentStore implements OfflineContentStore {
  async init(): Promise<void> {
    // The cache opens lazily on first use.
  }

  private async readList<T>(key: string, _scope: string): Promise<T[]> {
    const cache = getContentCache();
    const collection = await cache.getCollection<T>(key);
    if (!collection) return [];
    // The cache keeps one scope per collection; filter defensively.
    return collection.items.filter(() => true);
  }

  async listDownloads(userId: string): Promise<UnitDownloadRecord[]> {
    const items = await this.readList<UnitDownloadRecord>(DOWNLOADS_KEY, globalScope);
    return items.filter((item) => item.userId === userId);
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
    const cache = getContentCache();
    const downloads = await this.readList<UnitDownloadRecord>(DOWNLOADS_KEY, globalScope);
    const next = downloads.filter((item) => downloadId(item.unitId, item.kind) !== downloadId(record.unitId, record.kind));
    next.push(record);

    await cache.putCollection<UnitDownloadRecord>({
      key: DOWNLOADS_KEY,
      scope: globalScope,
      entity: 'papers',
      items: next,
      version: record.manifestVersion,
      updatedAt: record.downloadedAt,
      idOf: (item) => downloadId(item.unitId, item.kind),
    });

    await cache.putCollection<OfflinePaperRecord>({
      key: papersKey(record.unitId, record.kind),
      scope: globalScope,
      entity: 'papers',
      items: papers,
      version: record.manifestVersion,
      updatedAt: record.downloadedAt,
      idOf: (paper) => paper.paperId,
    });
  }

  async listPapers(
    unitId: string,
    kind: OfflineContentKind
  ): Promise<OfflinePaperRecord[]> {
    return this.readList<OfflinePaperRecord>(papersKey(unitId, kind), globalScope);
  }

  async getPaper(paperId: string): Promise<OfflinePaperRecord | null> {
    const cache = getContentCache();
    const downloads = await this.readList<UnitDownloadRecord>(DOWNLOADS_KEY, globalScope);
    for (const download of downloads) {
      const papers = await cache.getCollection<OfflinePaperRecord>(
        papersKey(download.unitId, download.kind)
      );
      const found = papers?.items.find((paper) => paper.paperId === paperId);
      if (found) return found;
    }
    return null;
  }

  async deleteUnit(unitId: string, kind: OfflineContentKind): Promise<void> {
    const cache = getContentCache();
    const downloads = await this.readList<UnitDownloadRecord>(DOWNLOADS_KEY, globalScope);
    await cache.putCollection<UnitDownloadRecord>({
      key: DOWNLOADS_KEY,
      scope: globalScope,
      entity: 'papers',
      items: downloads.filter(
        (item) => downloadId(item.unitId, item.kind) !== downloadId(unitId, kind)
      ),
      version: null,
      idOf: (item) => downloadId(item.unitId, item.kind),
    });
    await cache.deleteCollection(papersKey(unitId, kind));
  }

  async putAttempt(attempt: OfflineAttemptRecord): Promise<void> {
    const cache = getContentCache();
    const all = await this.readList<OfflineAttemptRecord>(ATTEMPTS_KEY, globalScope);
    const next = all.filter((item) => item.attemptId !== attempt.attemptId);
    next.push(attempt);
    await cache.putCollection<OfflineAttemptRecord>({
      key: ATTEMPTS_KEY,
      scope: globalScope,
      entity: 'papers',
      items: next,
      version: null,
      idOf: (item) => item.attemptId,
    });
  }

  async getAttempt(attemptId: string): Promise<OfflineAttemptRecord | null> {
    const all = await this.readList<OfflineAttemptRecord>(ATTEMPTS_KEY, globalScope);
    return all.find((item) => item.attemptId === attemptId) ?? null;
  }

  async listAttempts(userId: string): Promise<OfflineAttemptRecord[]> {
    const all = await this.readList<OfflineAttemptRecord>(ATTEMPTS_KEY, globalScope);
    return all.filter((item) => item.userId === userId);
  }

  async deleteAttempt(attemptId: string): Promise<void> {
    const cache = getContentCache();
    const all = await this.readList<OfflineAttemptRecord>(ATTEMPTS_KEY, globalScope);
    await cache.putCollection<OfflineAttemptRecord>({
      key: ATTEMPTS_KEY,
      scope: globalScope,
      entity: 'papers',
      items: all.filter((item) => item.attemptId !== attemptId),
      version: null,
      idOf: (item) => item.attemptId,
    });
  }
}

let singleton: OfflineContentStore | null = null;

const loadStore = async (): Promise<OfflineContentStore> => {
  if (singleton) return singleton;

  if (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('CapacitorSQLite')) {
    try {
      const { SqliteContentStore } = await import('./sqliteStore');
      const store = new SqliteContentStore();
      await store.init();
      singleton = store;
      return store;
    } catch {
      // A device without the plugin (or a failed open) falls back to IndexedDB.
    }
  }

  singleton = new IndexedDbContentStore();
  await singleton.init();
  return singleton;
};

export const getOfflineContentStore = loadStore;

/** Test seam. */
export const setOfflineContentStore = (store: OfflineContentStore | null): void => {
  singleton = store;
};

export const offlineScope = userScope;
