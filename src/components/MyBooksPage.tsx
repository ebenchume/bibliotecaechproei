import { useEffect, useState } from 'react';
import { Bookmark, BookOpen, HardDriveDownload, StickyNote, Trash2 } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import {
  clearAllOfflineBooks,
  listOfflineBooks,
  removeOfflineBook,
  type OfflineBookRecord,
} from '../lib/offlineStore.ts';
import { formatBytes, type MyLibraryResponse } from '../types.ts';

interface MyBooksPageProps {
  onOpenBook: (bookId: number) => void;
  onReadBook: (bookId: number) => void;
  onOfflineChange: () => Promise<void>;
}

type TabKey = 'guardados' | 'historico' | 'offline' | 'marcadores' | 'notas';

export function MyBooksPage({
  onOpenBook,
  onReadBook,
  onOfflineChange,
}: MyBooksPageProps) {
  const [tab, setTab] = useState<TabKey>('guardados');
  const [library, setLibrary] = useState<MyLibraryResponse | null>(null);
  const [offlineBooks, setOfflineBooks] = useState<Array<Omit<OfflineBookRecord, 'pdfData'>>>([]);
  const [confirmClearCache, setConfirmClearCache] = useState(false);
  const [clearingCache, setClearingCache] = useState(false);
  const [loading, setLoading] = useState(true);

  const loadAll = async () => {
    setLoading(true);
    try {
      const off = await listOfflineBooks();
      setOfflineBooks(off);
      if (navigator.onLine) {
        const res = await apiFetch<MyLibraryResponse>('/api/my-library');
        setLibrary(res);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleRemoveOffline = async (bookId: number) => {
    await removeOfflineBook(bookId);
    await onOfflineChange();
    await loadAll();
  };

  const handleClearOfflineCache = async () => {
    setClearingCache(true);
    try {
      await clearAllOfflineBooks();
      setConfirmClearCache(false);
      await onOfflineChange();
      await loadAll();
    } finally {
      setClearingCache(false);
    }
  };

  const handleDeleteBookmark = async (id: number) => {
    try {
      await apiFetch(`/api/bookmarks/${id}`, { method: 'DELETE' });
      await loadAll();
    } catch {
      // ignore
    }
  };

  const handleDeleteNote = async (id: number) => {
    try {
      await apiFetch(`/api/notes/${id}`, { method: 'DELETE' });
      await loadAll();
    } catch {
      // ignore
    }
  };

  const totalOfflineBytes = offlineBooks.reduce((sum, b) => sum + (b.meta.fileSizeBytes || 0), 0);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900">
          Meus Livros
        </h1>
        <p className="mt-1 text-base text-slate-600">
          Aceda aos seus livros guardados, histórico de leitura, marcadores e cópias sem internet.
        </p>
      </div>

      {/* Segmented tab bar */}
      <div className="flex flex-wrap gap-1 rounded-xl bg-slate-200/70 p-1 w-fit">
        {(
          [
            { key: 'guardados', label: 'Guardados' },
            { key: 'historico', label: 'Histórico' },
            { key: 'offline', label: `Sem internet (${offlineBooks.length})` },
            { key: 'marcadores', label: 'Marcadores' },
            { key: 'notas', label: `Notas (${library?.notes?.length ?? 0})` },
          ] as Array<{ key: TabKey; label: string }>
        ).map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => setTab(item.key)}
            className={`min-h-[40px] rounded-lg px-4 text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
              tab === item.key
                ? 'bg-white text-blue-800 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
          A carregar os seus livros…
        </div>
      ) : tab === 'guardados' ? (
        library && library.savedBooks.length > 0 ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {library.savedBooks.map((item) => (
              <div
                key={item.progressId}
                className="flex gap-4 rounded-xl border border-slate-200 bg-white p-4"
              >
                <img
                  src={item.book.coverUrl}
                  alt={item.book.title}
                  referrerPolicy="no-referrer"
                  className="h-24 w-18 shrink-0 rounded-lg object-cover bg-blue-900"
                />
                <div className="min-w-0 flex-1 flex flex-col">
                  <p className="text-xs text-blue-700 font-medium">
                    {item.book.grade} · {item.book.subject}
                  </p>
                  <button
                    type="button"
                    onClick={() => onOpenBook(item.book.id)}
                    className="mt-0.5 text-left text-sm font-bold text-slate-900 hover:text-blue-700 line-clamp-2 cursor-pointer"
                  >
                    {item.book.title}
                  </button>
                  <p className="text-xs text-slate-500 truncate">{item.book.author}</p>
                  <button
                    type="button"
                    onClick={() => onReadBook(item.book.id)}
                    className="mt-auto pt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                  >
                    <BookOpen className="h-3.5 w-3.5" />
                    {item.lastPage > 1 ? `Continuar pág. ${item.lastPage}` : 'Ler agora'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
            Ainda não guardou nenhum livro nos favoritos. Abra um livro no catálogo e toque em
            "Guardar nos Meus Livros".
          </div>
        )
      ) : tab === 'historico' ? (
        library && library.history.length > 0 ? (
          <div className="divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white overflow-hidden">
            {library.history.map((item) => {
              const pct = Math.min(
                100,
                Math.round((item.lastPage / Math.max(1, item.book.pageCount)) * 100),
              );
              return (
                <div
                  key={item.progressId}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 sm:p-5"
                >
                  <div className="flex items-center gap-4 min-w-0">
                    <img
                      src={item.book.coverUrl}
                      alt={item.book.title}
                      referrerPolicy="no-referrer"
                      className="h-16 w-12 shrink-0 rounded-md object-cover bg-blue-900"
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 truncate">{item.book.title}</p>
                      <p className="text-xs text-slate-500">
                        {item.book.author} · Página {item.lastPage} de {item.book.pageCount} ({pct}%)
                      </p>
                      <div className="mt-2 h-1.5 w-40 rounded-full bg-slate-100 overflow-hidden">
                        <div className="h-full rounded-full bg-blue-700" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onReadBook(item.book.id)}
                    className="min-h-[42px] rounded-lg bg-blue-700 px-4 text-sm font-semibold text-white hover:bg-blue-800 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Retomar
                  </button>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
            O seu histórico de leitura aparecerá aqui assim que abrir o primeiro PDF.
          </div>
        )
      ) : tab === 'offline' ? (
        <div className="space-y-4">
          <div className="rounded-xl border border-blue-200 bg-blue-50/70 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-sm text-slate-800">
            <span className="inline-flex items-center gap-2 font-medium">
              <HardDriveDownload className="h-4 w-4 text-blue-700" />
              Espaço ocupado neste dispositivo:{' '}
              <span className="font-mono font-semibold tabular-nums">
                {formatBytes(totalOfflineBytes)}
              </span>
            </span>
            {offlineBooks.length > 0 && !confirmClearCache && (
              <button
                type="button"
                onClick={() => setConfirmClearCache(true)}
                className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:border-red-300 hover:text-red-700 cursor-pointer whitespace-nowrap"
              >
                Limpar cache offline
              </button>
            )}
            {confirmClearCache && (
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-700">Remover todas as cópias offline?</span>
                <button
                  type="button"
                  disabled={clearingCache}
                  onClick={handleClearOfflineCache}
                  className="min-h-[36px] rounded-lg bg-red-600 px-3 text-xs font-semibold text-white hover:bg-red-700 cursor-pointer whitespace-nowrap"
                >
                  {clearingCache ? 'A limpar…' : 'Confirmar'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearCache(false)}
                  className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                >
                  Cancelar
                </button>
              </div>
            )}
          </div>

          {offlineBooks.length > 0 ? (
            <div className="divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white overflow-hidden">
              {offlineBooks.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 sm:p-5"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-900 truncate">{item.meta.title}</p>
                    <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                      {item.meta.author} · {item.meta.grade} · {formatBytes(item.meta.fileSizeBytes)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onReadBook(item.id)}
                      className="min-h-[40px] rounded-lg bg-blue-700 px-4 text-sm font-semibold text-white hover:bg-blue-800 cursor-pointer"
                    >
                      Ler offline
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemoveOffline(item.id)}
                      className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg border border-slate-300 text-slate-600 hover:border-red-300 hover:text-red-700 cursor-pointer"
                      aria-label="Remover cópia offline"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
              Ainda não guardou nenhum livro para ler sem internet. Abra qualquer livro e toque em
              "Guardar sem internet".
            </div>
          )}
        </div>
      ) : tab === 'marcadores' ? (
        library && library.bookmarks.length > 0 ? (
          <div className="divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white overflow-hidden">
            {library.bookmarks.map((bm) => (
              <div
                key={bm.id}
                className="flex items-center justify-between gap-4 p-4 sm:p-5"
              >
                <button
                  type="button"
                  onClick={() => onReadBook(bm.bookId)}
                  className="flex items-start gap-3 text-left min-w-0 flex-1 cursor-pointer group"
                >
                  <Bookmark className="h-4 w-4 text-blue-700 shrink-0 mt-0.5" fill="currentColor" />
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-900 group-hover:text-blue-700 truncate">
                      {bm.bookTitle || 'Livro'} · Página {bm.page}
                    </p>
                    <p className="text-xs text-slate-600 truncate">{bm.label}</p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteBookmark(bm.id)}
                  className="p-2 text-slate-400 hover:text-red-600 cursor-pointer"
                  aria-label="Apagar marcador"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        ) : (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
            Os marcadores que criar dentro do leitor de PDF ficarão guardados aqui.
          </div>
        )
      ) : library?.notes && library.notes.length > 0 ? (
        <div className="divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white overflow-hidden">
          {library.notes.map((note) => (
            <div
              key={note.id}
              className="flex items-start justify-between gap-4 p-4 sm:p-5"
            >
              <button
                type="button"
                onClick={() => onReadBook(note.bookId)}
                className="flex items-start gap-3 text-left min-w-0 flex-1 cursor-pointer group"
              >
                <StickyNote className="h-4 w-4 text-blue-700 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-sm font-bold text-slate-900 group-hover:text-blue-700 truncate">
                    {note.bookTitle || 'Livro'} · Página {note.page}
                  </p>
                  <p className="mt-1 text-sm text-slate-700 whitespace-pre-wrap break-words">
                    {note.content}
                  </p>
                </div>
              </button>
              <button
                type="button"
                onClick={() => handleDeleteNote(note.id)}
                className="p-2 text-slate-400 hover:text-red-600 cursor-pointer shrink-0"
                aria-label="Apagar nota"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      ) : (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
          As notas pessoais que escrever dentro do leitor de PDF ficarão reunidas aqui para revisão antes dos testes.
        </div>
      )}
    </div>
  );
}
