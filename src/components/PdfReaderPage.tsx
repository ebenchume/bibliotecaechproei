import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  ArrowLeft,
  Bookmark,
  BookmarkPlus,
  ChevronLeft,
  ChevronRight,
  Download,
  HardDriveDownload,
  Maximize2,
  Minimize2,
  Moon,
  Search,
  StickyNote,
  Sun,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { apiFetch, fetchAuthorizedBlob, getAuthToken } from '../lib/api.ts';
import {
  getOfflineBook,
  getOfflineProgress,
  markOfflineProgressSynced,
  saveOfflineProgress,
} from '../lib/offlineStore.ts';
import type { BookItem, BookmarkItem, ReadingNoteItem } from '../types.ts';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface PdfReaderPageProps {
  book: BookItem;
  onClose: () => void;
  onProgressUpdated: (bookId: number, lastPage: number) => void;
}

interface SearchHit {
  page: number;
  snippet: string;
}

export function PdfReaderPage({ book, onClose, onProgressUpdated }: PdfReaderPageProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const renderTaskRef = useRef<{ cancel: () => void } | null>(null);
  const saveTimerRef = useRef<number | null>(null);

  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [sourceMode, setSourceMode] = useState<'online' | 'offline'>('online');
  const [numPages, setNumPages] = useState(book.pageCount || 1);
  const [currentPage, setCurrentPage] = useState(Math.max(1, book.lastPage || 1));
  const [pageInput, setPageInput] = useState(String(Math.max(1, book.lastPage || 1)));
  const [scale, setScale] = useState(1.15);
  const [nightMode, setNightMode] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const [loadingDoc, setLoadingDoc] = useState(true);
  const [loadingPage, setLoadingPage] = useState(false);
  const [error, setError] = useState('');

  // Bookmarks
  const [showBookmarks, setShowBookmarks] = useState(false);
  const [bookmarksList, setBookmarksList] = useState<BookmarkItem[]>(book.bookmarks ?? []);
  const [bookmarkLabel, setBookmarkLabel] = useState('');
  const [savingBookmark, setSavingBookmark] = useState(false);

  // Personal study notes
  const [showNotes, setShowNotes] = useState(false);
  const [notesList, setNotesList] = useState<ReadingNoteItem[]>(book.notes ?? []);
  const [noteContent, setNoteContent] = useState('');
  const [savingNote, setSavingNote] = useState(false);
  const [noteFeedback, setNoteFeedback] = useState('');

  // Text search inside PDF
  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchHits, setSearchHits] = useState<SearchHit[]>([]);
  const [activeHitIdx, setActiveHitIdx] = useState(0);

  // Load PDF document (prefer offline IndexedDB copy when available!)
  useEffect(() => {
    let cancelled = false;
    let activeTask: pdfjsLib.PDFDocumentLoadingTask | null = null;

    async function load() {
      setLoadingDoc(true);
      setError('');
      try {
        // Resolve initial resume page from server or local offline progress
        let startPage = Math.max(1, book.lastPage || 1);
        const offlineProg = await getOfflineProgress(book.id);
        if (offlineProg && offlineProg.lastPage > startPage) {
          startPage = offlineProg.lastPage;
        }

        const offlineRec = await getOfflineBook(book.id);
        if (offlineRec && offlineRec.pdfData) {
          const copy = offlineRec.pdfData.slice(0);
          activeTask = pdfjsLib.getDocument({ data: new Uint8Array(copy) });
          setSourceMode('offline');
        } else {
          const token = getAuthToken();
          activeTask = pdfjsLib.getDocument({
            url: `/api/books/${book.id}/pdf`,
            httpHeaders: token ? { Authorization: `Bearer ${token}` } : undefined,
            rangeChunkSize: 65536, // 64 KB chunks for weak internet
            disableAutoFetch: false,
            disableStream: false,
          });
          setSourceMode('online');
        }

        const doc = await activeTask.promise;
        if (cancelled) {
          await doc.cleanup();
          return;
        }

        const safePage = Math.min(Math.max(1, startPage), doc.numPages);
        setPdfDoc(doc);
        setNumPages(doc.numPages);
        setCurrentPage(safePage);
        setPageInput(String(safePage));

        // Load latest bookmarks and notes if online
        if (navigator.onLine) {
          apiFetch<{ book: BookItem }>(`/api/books/${book.id}`)
            .then((res) => {
              if (!cancelled) {
                if (res.book.bookmarks) setBookmarksList(res.book.bookmarks);
                if (res.book.notes) setNotesList(res.book.notes);
              }
            })
            .catch(() => {});
          apiFetch(`/api/books/${book.id}/read-start`, { method: 'POST' }).catch(() => {});
        }
      } catch (err) {
        if (!cancelled) {
          console.error('PDF load error:', err);
          setError(
            navigator.onLine
              ? 'Não foi possível abrir o PDF deste livro. Tente novamente.'
              : 'Está sem internet e este livro ainda não foi guardado neste dispositivo.',
          );
        }
      } finally {
        if (!cancelled) setLoadingDoc(false);
      }
    }

    load();

    return () => {
      cancelled = true;
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch {
          // ignore
        }
      }
      if (activeTask) {
        activeTask.destroy().catch(() => {});
      }
    };
  }, [book.id, book.lastPage]);

  // Render active page to canvas
  const renderPage = useCallback(async () => {
    if (!pdfDoc || !canvasRef.current) return;

    if (renderTaskRef.current) {
      try {
        renderTaskRef.current.cancel();
      } catch {
        // ignore
      }
      renderTaskRef.current = null;
    }

    setLoadingPage(true);
    try {
      const page = await pdfDoc.getPage(currentPage);
      const baseViewport = page.getViewport({ scale: 1 });
      const containerWidth = containerRef.current
        ? Math.max(280, Math.min(920, containerRef.current.clientWidth - 32))
        : 640;
      const fitScale = containerWidth / baseViewport.width;
      const effectiveScale = fitScale * scale;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const viewport = page.getViewport({ scale: effectiveScale });

      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      canvas.width = Math.floor(viewport.width * dpr);
      canvas.height = Math.floor(viewport.height * dpr);
      canvas.style.width = `${Math.floor(viewport.width)}px`;
      canvas.style.height = `${Math.floor(viewport.height)}px`;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, viewport.width, viewport.height);

      const task = page.render({ canvasContext: ctx, viewport, canvas });
      renderTaskRef.current = task;
      await task.promise;
    } catch (err: unknown) {
      const name = (err as { name?: string })?.name;
      if (name !== 'RenderingCancelledException') {
        console.error('Render page error:', err);
      }
    } finally {
      setLoadingPage(false);
    }
  }, [pdfDoc, currentPage, scale]);

  useEffect(() => {
    renderPage();
  }, [renderPage]);

  // Persist reading progress automatically (IndexedDB immediately + debounced server sync)
  useEffect(() => {
    if (!pdfDoc) return;
    setPageInput(String(currentPage));
    saveOfflineProgress(book.id, currentPage, true);
    onProgressUpdated(book.id, currentPage);

    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      if (navigator.onLine) {
        apiFetch(`/api/books/${book.id}/progress`, {
          method: 'PUT',
          body: JSON.stringify({ lastPage: currentPage }),
        })
          .then(() => markOfflineProgressSynced(book.id))
          .catch(() => {
            // Keep pendingSync=true for automatic sync on reconnection
          });
      }
    }, 600);

    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, [book.id, currentPage, pdfDoc, onProgressUpdated]);

  // Track fullscreen changes
  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await containerRef.current?.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // ignore if unsupported in iframe
    }
  };

  const goToPage = (target: number) => {
    const clamped = Math.max(1, Math.min(numPages, target));
    setCurrentPage(clamped);
    setPageInput(String(clamped));
  };

  const handlePageJumpSubmit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = parseInt(pageInput, 10);
    if (!Number.isNaN(parsed)) {
      goToPage(parsed);
    } else {
      setPageInput(String(currentPage));
    }
  };

  const handleSearchSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!pdfDoc) return;
    const term = searchQuery.trim().toLowerCase();
    if (!term) {
      setSearchHits([]);
      return;
    }

    setSearching(true);
    try {
      const hits: SearchHit[] = [];
      for (let p = 1; p <= pdfDoc.numPages; p++) {
        const page = await pdfDoc.getPage(p);
        const content = await page.getTextContent();
        const text = content.items
          .map((item) => ('str' in item ? item.str : ''))
          .join(' ')
          .replace(/\s+/g, ' ');
        const idx = text.toLowerCase().indexOf(term);
        if (idx !== -1) {
          const start = Math.max(0, idx - 32);
          const end = Math.min(text.length, idx + term.length + 48);
          hits.push({
            page: p,
            snippet: `${start > 0 ? '…' : ''}${text.slice(start, end)}${end < text.length ? '…' : ''}`,
          });
        }
      }
      setSearchHits(hits);
      setActiveHitIdx(0);
      if (hits[0]) goToPage(hits[0].page);
    } finally {
      setSearching(false);
    }
  };

  const handleAddBookmark = async (e: FormEvent) => {
    e.preventDefault();
    setSavingBookmark(true);
    try {
      const res = await apiFetch<{ bookmark: BookmarkItem }>(`/api/books/${book.id}/bookmarks`, {
        method: 'POST',
        body: JSON.stringify({
          page: currentPage,
          label: bookmarkLabel.trim() || `Página ${currentPage}`,
        }),
      });
      setBookmarksList((prev) => [...prev, res.bookmark].sort((a, b) => a.page - b.page));
      setBookmarkLabel('');
    } catch {
      // Offline bookmark feedback could be added here
    } finally {
      setSavingBookmark(false);
    }
  };

  const handleDeleteBookmark = async (id: number) => {
    try {
      await apiFetch(`/api/bookmarks/${id}`, { method: 'DELETE' });
      setBookmarksList((prev) => prev.filter((b) => b.id !== id));
    } catch {
      // ignore
    }
  };

  const handleAddNote = async (e: FormEvent) => {
    e.preventDefault();
    const content = noteContent.trim();
    if (content.length < 2) return;
    setNoteFeedback('');
    if (!navigator.onLine) {
      setNoteFeedback('Ligue-se à internet para guardar novas notas pessoais.');
      return;
    }
    setSavingNote(true);
    try {
      const res = await apiFetch<{ note: ReadingNoteItem }>(`/api/books/${book.id}/notes`, {
        method: 'POST',
        body: JSON.stringify({ page: currentPage, content }),
      });
      setNotesList((prev) => [...prev, res.note].sort((a, b) => a.page - b.page));
      setNoteContent('');
    } catch (err) {
      setNoteFeedback(err instanceof Error ? err.message : 'Erro ao guardar a nota.');
    } finally {
      setSavingNote(false);
    }
  };

  const handleDeleteNote = async (id: number) => {
    try {
      await apiFetch(`/api/notes/${id}`, { method: 'DELETE' });
      setNotesList((prev) => prev.filter((n) => n.id !== id));
    } catch {
      // ignore
    }
  };

  const handleDownload = async () => {
    if (!book.allowDownload) return;
    try {
      const blob = await fetchAuthorizedBlob(`/api/books/${book.id}/download`);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${book.title.replace(/[^a-zA-Z0-9_-]+/g, '_')}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      // ignore
    }
  };

  const isCurrentPageBookmarked = bookmarksList.some((b) => b.page === currentPage);

  return (
    <div
      ref={containerRef}
      className={`fixed inset-0 z-50 flex flex-col ${
        nightMode ? 'bg-slate-950 text-slate-100' : 'bg-slate-100 text-slate-900'
      }`}
    >
      {/* Top reader toolbar */}
      <header
        className={`flex items-center justify-between gap-2 px-3 sm:px-5 h-14 border-b shrink-0 ${
          nightMode
            ? 'bg-slate-900 border-slate-800 text-slate-100'
            : 'bg-white border-slate-200 text-slate-900'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onClose}
            className={`min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg cursor-pointer ${
              nightMode ? 'hover:bg-slate-800' : 'hover:bg-slate-100'
            }`}
            aria-label="Fechar leitor"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div className="min-w-0">
            <h1 className="text-sm font-bold truncate">{book.title}</h1>
            <p className={`text-[11px] truncate flex items-center gap-1.5 ${nightMode ? 'text-slate-400' : 'text-slate-500'}`}>
              <span>{book.author}</span>
              {sourceMode === 'offline' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 text-blue-500 font-medium">
                    <HardDriveDownload className="h-3 w-3" />
                    Offline
                  </span>
                </>
              )}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => {
              setShowSearch((prev) => !prev);
              setShowBookmarks(false);
              setShowNotes(false);
            }}
            className={`min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg cursor-pointer ${
              showSearch
                ? 'bg-blue-700 text-white'
                : nightMode
                  ? 'hover:bg-slate-800'
                  : 'hover:bg-slate-100'
            }`}
            title="Pesquisar no texto"
            aria-label="Pesquisar no texto"
          >
            <Search className="h-4.5 w-4.5" />
          </button>

          <button
            type="button"
            onClick={() => {
              setShowBookmarks((prev) => !prev);
              setShowSearch(false);
              setShowNotes(false);
            }}
            className={`min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg cursor-pointer ${
              showBookmarks
                ? 'bg-blue-700 text-white'
                : nightMode
                  ? 'hover:bg-slate-800'
                  : 'hover:bg-slate-100'
            }`}
            title="Marcadores"
            aria-label="Marcadores"
          >
            <Bookmark
              className="h-4.5 w-4.5"
              fill={isCurrentPageBookmarked ? 'currentColor' : 'none'}
            />
          </button>

          <button
            type="button"
            onClick={() => {
              setShowNotes((prev) => !prev);
              setShowBookmarks(false);
              setShowSearch(false);
            }}
            className={`min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg cursor-pointer ${
              showNotes
                ? 'bg-blue-700 text-white'
                : nightMode
                  ? 'hover:bg-slate-800'
                  : 'hover:bg-slate-100'
            }`}
            title="Notas pessoais"
            aria-label="Notas pessoais"
          >
            <StickyNote className="h-4.5 w-4.5" />
          </button>

          <button
            type="button"
            onClick={() => setNightMode((prev) => !prev)}
            className={`min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg cursor-pointer ${
              nightMode ? 'hover:bg-slate-800 text-amber-300' : 'hover:bg-slate-100'
            }`}
            title={nightMode ? 'Modo diurno' : 'Modo nocturno'}
            aria-label={nightMode ? 'Activar modo diurno' : 'Activar modo nocturno'}
          >
            {nightMode ? <Sun className="h-4.5 w-4.5" /> : <Moon className="h-4.5 w-4.5" />}
          </button>

          <button
            type="button"
            onClick={toggleFullscreen}
            className={`hidden sm:inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg cursor-pointer ${
              nightMode ? 'hover:bg-slate-800' : 'hover:bg-slate-100'
            }`}
            title="Ecrã inteiro"
            aria-label="Alternar ecrã inteiro"
          >
            {isFullscreen ? (
              <Minimize2 className="h-4.5 w-4.5" />
            ) : (
              <Maximize2 className="h-4.5 w-4.5" />
            )}
          </button>

          {book.allowDownload && (
            <button
              type="button"
              onClick={handleDownload}
              className={`min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg cursor-pointer ${
                nightMode ? 'hover:bg-slate-800 text-blue-400' : 'hover:bg-slate-100 text-blue-700'
              }`}
              title="Descarregar PDF"
              aria-label="Descarregar PDF"
            >
              <Download className="h-4.5 w-4.5" />
            </button>
          )}
        </div>
      </header>

      {/* Search bar drawer */}
      {showSearch && (
        <div
          className={`px-4 py-3 border-b shrink-0 ${
            nightMode ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
          }`}
        >
          <form onSubmit={handleSearchSubmit} className="mx-auto max-w-2xl flex items-center gap-2">
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Procurar palavra ou frase neste livro..."
              className={`flex-1 min-h-[40px] rounded-lg border px-3 text-sm outline-none ${
                nightMode
                  ? 'bg-slate-800 border-slate-700 text-white placeholder:text-slate-400'
                  : 'bg-slate-50 border-slate-300 text-slate-900'
              }`}
            />
            <button
              type="submit"
              disabled={searching}
              className="min-h-[40px] rounded-lg bg-blue-700 px-4 text-sm font-medium text-white hover:bg-blue-800 cursor-pointer whitespace-nowrap"
            >
              {searching ? 'A procurar...' : 'Procurar'}
            </button>
            <button
              type="button"
              onClick={() => setShowSearch(false)}
              className="p-2 text-slate-500 hover:text-slate-900 cursor-pointer"
              aria-label="Fechar pesquisa"
            >
              <X className="h-4 w-4" />
            </button>
          </form>

          {searchHits.length > 0 && (
            <div className="mx-auto max-w-2xl mt-2.5 flex items-center justify-between gap-3 text-xs">
              <span className="tabular-nums">
                {searchHits.length} {searchHits.length === 1 ? 'página encontrada' : 'páginas encontradas'} (resultado {activeHitIdx + 1})
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    const next = (activeHitIdx - 1 + searchHits.length) % searchHits.length;
                    setActiveHitIdx(next);
                    if (searchHits[next]) goToPage(searchHits[next].page);
                  }}
                  className="rounded border border-slate-300 px-2.5 py-1 hover:bg-slate-100 cursor-pointer"
                >
                  Anterior
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const next = (activeHitIdx + 1) % searchHits.length;
                    setActiveHitIdx(next);
                    if (searchHits[next]) goToPage(searchHits[next].page);
                  }}
                  className="rounded border border-slate-300 px-2.5 py-1 hover:bg-slate-100 cursor-pointer"
                >
                  Seguinte
                </button>
              </div>
            </div>
          )}
          {!searching && searchQuery.trim() && searchHits.length === 0 && (
            <p className="mx-auto max-w-2xl mt-2 text-xs text-slate-500">
              Nenhuma ocorrência encontrada para "{searchQuery}".
            </p>
          )}
        </div>
      )}

      {/* Main content area + optional bookmarks side panel */}
      <div className="relative flex-1 flex overflow-hidden">
        <div className="flex-1 overflow-auto p-4 sm:p-6 flex flex-col items-center">
          {loadingDoc ? (
            <div className="my-auto text-center space-y-3">
              <div className="mx-auto h-8 w-8 rounded-full border-2 border-blue-700 border-t-transparent animate-spin" />
              <p className="text-sm text-slate-500">A carregar livro em PDF…</p>
            </div>
          ) : error ? (
            <div className="my-auto max-w-md rounded-2xl border border-red-200 bg-white p-6 text-center text-slate-900">
              <p className="font-semibold text-red-700">{error}</p>
              <button
                type="button"
                onClick={onClose}
                className="mt-4 min-h-[42px] rounded-lg bg-blue-700 px-5 text-sm font-semibold text-white cursor-pointer"
              >
                Voltar
              </button>
            </div>
          ) : (
            <div className="relative shadow-md rounded-lg overflow-hidden bg-white">
              <canvas
                ref={canvasRef}
                className={`block ${nightMode ? 'reader-night-canvas' : ''}`}
              />
              {loadingPage && (
                <div className="absolute inset-0 bg-white/30 pointer-events-none" />
              )}
            </div>
          )}
        </div>

        {/* Bookmarks panel */}
        {showBookmarks && (
          <aside
            className={`absolute sm:static right-0 inset-y-0 z-20 w-72 border-l p-4 overflow-y-auto flex flex-col gap-4 ${
              nightMode
                ? 'bg-slate-900 border-slate-800 text-slate-100'
                : 'bg-white border-slate-200 text-slate-900'
            }`}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold">Marcadores</h2>
              <button
                type="button"
                onClick={() => setShowBookmarks(false)}
                className="p-1.5 text-slate-500 hover:text-slate-900 cursor-pointer"
                aria-label="Fechar marcadores"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleAddBookmark} className="space-y-2">
              <input
                type="text"
                value={bookmarkLabel}
                onChange={(e) => setBookmarkLabel(e.target.value)}
                placeholder={`Nota para a pág. ${currentPage}...`}
                className={`w-full min-h-[40px] rounded-lg border px-3 text-sm outline-none ${
                  nightMode
                    ? 'bg-slate-800 border-slate-700 text-white'
                    : 'bg-slate-50 border-slate-300 text-slate-900'
                }`}
              />
              <button
                type="submit"
                disabled={savingBookmark}
                className="w-full min-h-[40px] inline-flex items-center justify-center gap-2 rounded-lg bg-blue-700 text-xs font-semibold text-white hover:bg-blue-800 cursor-pointer"
              >
                <BookmarkPlus className="h-4 w-4" />
                Marcar página {currentPage}
              </button>
            </form>

            {bookmarksList.length > 0 ? (
              <ul className="divide-y divide-slate-200/40">
                {bookmarksList.map((bm) => (
                  <li key={bm.id} className="py-2.5 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => goToPage(bm.page)}
                      className="min-w-0 text-left flex-1 cursor-pointer hover:text-blue-600"
                    >
                      <p className="text-xs font-bold tabular-nums">Página {bm.page}</p>
                      <p className="text-xs opacity-80 truncate">{bm.label}</p>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteBookmark(bm.id)}
                      className="p-1.5 text-slate-400 hover:text-red-500 cursor-pointer"
                      aria-label="Apagar marcador"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-slate-500">
                Ainda não marcou nenhuma página neste livro.
              </p>
            )}
          </aside>
        )}

        {/* Personal study notes panel */}
        {showNotes && (
          <aside
            className={`absolute sm:static right-0 inset-y-0 z-20 w-80 max-w-[90vw] border-l p-4 overflow-y-auto flex flex-col gap-4 ${
              nightMode
                ? 'bg-slate-900 border-slate-800 text-slate-100'
                : 'bg-white border-slate-200 text-slate-900'
            }`}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold">Notas pessoais</h2>
              <button
                type="button"
                onClick={() => setShowNotes(false)}
                className="p-1.5 text-slate-500 hover:text-slate-900 cursor-pointer"
                aria-label="Fechar notas pessoais"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleAddNote} className="space-y-2">
              <textarea
                rows={3}
                value={noteContent}
                onChange={(e) => setNoteContent(e.target.value)}
                maxLength={600}
                placeholder={`Apontamento para a página ${currentPage}…`}
                className={`w-full rounded-lg border p-2.5 text-sm outline-none resize-none ${
                  nightMode
                    ? 'bg-slate-800 border-slate-700 text-white placeholder:text-slate-400'
                    : 'bg-slate-50 border-slate-300 text-slate-900'
                }`}
              />
              {noteFeedback && (
                <p className="text-xs text-red-500">{noteFeedback}</p>
              )}
              <button
                type="submit"
                disabled={savingNote || noteContent.trim().length < 2}
                className="w-full min-h-[40px] inline-flex items-center justify-center gap-2 rounded-lg bg-blue-700 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
              >
                <StickyNote className="h-4 w-4" />
                {savingNote ? 'A guardar…' : `Guardar nota na pág. ${currentPage}`}
              </button>
            </form>

            {notesList.length > 0 ? (
              <ul className="divide-y divide-slate-200/40">
                {notesList.map((note) => (
                  <li key={note.id} className="py-3 flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => goToPage(note.page)}
                      className="min-w-0 text-left flex-1 cursor-pointer hover:text-blue-600"
                    >
                      <p className="text-xs font-bold tabular-nums">Página {note.page}</p>
                      <p className="mt-1 text-xs opacity-90 whitespace-pre-wrap break-words">
                        {note.content}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteNote(note.id)}
                      className="p-1.5 text-slate-400 hover:text-red-500 cursor-pointer shrink-0"
                      aria-label="Apagar nota"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-slate-500">
                Ainda não guardou apontamentos neste livro. Use este espaço para rever antes dos testes.
              </p>
            )}
          </aside>
        )}
      </div>

      {/* Bottom navigation & zoom bar */}
      <footer
        className={`flex items-center justify-between gap-2 px-3 sm:px-5 h-14 border-t shrink-0 pb-safe ${
          nightMode
            ? 'bg-slate-900 border-slate-800 text-slate-100'
            : 'bg-white border-slate-200 text-slate-900'
        }`}
      >
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => goToPage(currentPage - 1)}
            disabled={currentPage <= 1}
            className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg border border-slate-300/60 disabled:opacity-40 cursor-pointer"
            aria-label="Página anterior"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>

          <form onSubmit={handlePageJumpSubmit} className="flex items-center gap-1.5 px-1">
            <input
              type="text"
              inputMode="numeric"
              value={pageInput}
              onChange={(e) => setPageInput(e.target.value)}
              aria-label="Número da página"
              className={`w-12 min-h-[38px] rounded-lg border text-center text-sm font-semibold tabular-nums outline-none ${
                nightMode
                  ? 'bg-slate-800 border-slate-700 text-white'
                  : 'bg-slate-50 border-slate-300 text-slate-900'
              }`}
            />
            <span className="text-xs opacity-75 tabular-nums whitespace-nowrap">
              de {numPages}
            </span>
          </form>

          <button
            type="button"
            onClick={() => goToPage(currentPage + 1)}
            disabled={currentPage >= numPages}
            className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg border border-slate-300/60 disabled:opacity-40 cursor-pointer"
            aria-label="Página seguinte"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setScale((s) => Math.max(0.6, +(s - 0.15).toFixed(2)))}
            className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg hover:bg-slate-200/50 cursor-pointer"
            aria-label="Reduzir zoom"
          >
            <ZoomOut className="h-4.5 w-4.5" />
          </button>
          <span className="hidden sm:inline text-xs font-medium tabular-nums w-11 text-center">
            {Math.round(scale * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setScale((s) => Math.min(2.2, +(s + 0.15).toFixed(2)))}
            className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg hover:bg-slate-200/50 cursor-pointer"
            aria-label="Aumentar zoom"
          >
            <ZoomIn className="h-4.5 w-4.5" />
          </button>
        </div>
      </footer>
    </div>
  );
}
