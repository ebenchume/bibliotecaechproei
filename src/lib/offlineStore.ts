import type { BookItem } from '../types.ts';

const DB_NAME = 'biblio_echpro_offline_v1';
const DB_VERSION = 1;
const STORE_BOOKS = 'offline_books';
const STORE_PROGRESS = 'offline_progress';

export interface OfflineBookRecord {
  id: number;
  meta: Pick<
    BookItem,
    | 'id'
    | 'title'
    | 'author'
    | 'description'
    | 'grade'
    | 'subject'
    | 'category'
    | 'coverUrl'
    | 'pageCount'
    | 'fileSizeBytes'
    | 'allowDownload'
    | 'licenseType'
    | 'sourceInfo'
  >;
  pdfData: ArrayBuffer;
  savedAt: string;
}

export interface OfflineProgressRecord {
  bookId: number;
  lastPage: number;
  updatedAt: string;
  pendingSync?: boolean;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_BOOKS)) {
        db.createObjectStore(STORE_BOOKS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_PROGRESS)) {
        db.createObjectStore(STORE_PROGRESS, { keyPath: 'bookId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Erro ao abrir armazenamento local.'));
  });
}

export async function saveBookOffline(book: BookItem, pdfData: ArrayBuffer): Promise<void> {
  const db = await openDb();
  const record: OfflineBookRecord = {
    id: book.id,
    meta: {
      id: book.id,
      title: book.title,
      author: book.author,
      description: book.description,
      grade: book.grade,
      subject: book.subject,
      category: book.category,
      coverUrl: book.coverUrl,
      pageCount: book.pageCount,
      fileSizeBytes: pdfData.byteLength || book.fileSizeBytes,
      allowDownload: book.allowDownload,
      licenseType: book.licenseType,
      sourceInfo: book.sourceInfo,
    },
    pdfData,
    savedAt: new Date().toISOString(),
  };

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_BOOKS, 'readwrite');
    tx.objectStore(STORE_BOOKS).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Erro ao guardar livro offline.'));
  });
}

export async function getOfflineBook(bookId: number): Promise<OfflineBookRecord | null> {
  try {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_BOOKS, 'readonly');
      const req = tx.objectStore(STORE_BOOKS).get(bookId);
      req.onsuccess = () => resolve((req.result as OfflineBookRecord) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function listOfflineBooks(): Promise<Array<Omit<OfflineBookRecord, 'pdfData'>>> {
  try {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_BOOKS, 'readonly');
      const req = tx.objectStore(STORE_BOOKS).getAll();
      req.onsuccess = () => {
        const rows = (req.result as OfflineBookRecord[]) ?? [];
        resolve(rows.map(({ id, meta, savedAt }) => ({ id, meta, savedAt })));
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function removeOfflineBook(bookId: number): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_BOOKS, 'readwrite');
    tx.objectStore(STORE_BOOKS).delete(bookId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function clearAllOfflineBooks(): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_BOOKS, 'readwrite');
    tx.objectStore(STORE_BOOKS).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Erro ao limpar cache offline.'));
  });
}

export async function saveOfflineProgress(
  bookId: number,
  lastPage: number,
  pendingSync = true,
): Promise<void> {
  try {
    const db = await openDb();
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_PROGRESS, 'readwrite');
      tx.objectStore(STORE_PROGRESS).put({
        bookId,
        lastPage,
        updatedAt: new Date().toISOString(),
        pendingSync,
      } satisfies OfflineProgressRecord);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore
  }
}

export async function markOfflineProgressSynced(bookId: number): Promise<void> {
  try {
    const existing = await getOfflineProgress(bookId);
    if (!existing || !existing.pendingSync) return;
    await saveOfflineProgress(bookId, existing.lastPage, false);
  } catch {
    // ignore
  }
}

export async function getOfflineProgress(bookId: number): Promise<OfflineProgressRecord | null> {
  try {
    const db = await openDb();
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_PROGRESS, 'readonly');
      const req = tx.objectStore(STORE_PROGRESS).get(bookId);
      req.onsuccess = () => resolve((req.result as OfflineProgressRecord) ?? null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function getPendingProgressRecords(): Promise<OfflineProgressRecord[]> {
  try {
    const db = await openDb();
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_PROGRESS, 'readonly');
      const req = tx.objectStore(STORE_PROGRESS).getAll();
      req.onsuccess = () => {
        const rows = (req.result as OfflineProgressRecord[]) ?? [];
        resolve(rows.filter((row) => row.pendingSync === true && row.lastPage > 0));
      };
      req.onerror = () => resolve([]);
    });
  } catch {
    return [];
  }
}

export async function syncPendingOfflineProgress(
  pushFn: (bookId: number, lastPage: number) => Promise<void>,
): Promise<number> {
  if (!navigator.onLine) return 0;
  const pending = await getPendingProgressRecords();
  let syncedCount = 0;

  for (const record of pending) {
    try {
      await pushFn(record.bookId, record.lastPage);
      await markOfflineProgressSynced(record.bookId);
      syncedCount += 1;
    } catch {
      // Leave pendingSync=true for the next reconnection
    }
  }

  return syncedCount;
}
