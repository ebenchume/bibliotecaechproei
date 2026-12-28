/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  BookOpen,
  Grid2x2,
  Home,
  LogOut,
  Mail,
  Shield,
} from 'lucide-react';
import { apiFetch, setAuthToken } from './lib/api.ts';
import { listOfflineBooks, syncPendingOfflineProgress } from './lib/offlineStore.ts';
import { AuthPage } from './components/AuthPage.tsx';
import { HomePage } from './components/HomePage.tsx';
import { CatalogPage, type CatalogMode, type CatalogSection } from './components/CatalogPage.tsx';
import { BookDetailPage } from './components/BookDetailPage.tsx';
import { PdfReaderPage } from './components/PdfReaderPage.tsx';
import { MyBooksPage } from './components/MyBooksPage.tsx';
import { AdminPanelPage } from './components/AdminPanelPage.tsx';
import { ContactsPage } from './components/ContactsPage.tsx';
import { OfflineBanner } from './components/OfflineBanner.tsx';
import type {
  AnnouncementItem,
  BookItem,
  CatalogOptionItem,
  CatalogOptionsResponse,
  PageRoute,
  ReadingListItem,
  User,
} from './types.ts';

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [route, setRoute] = useState<PageRoute>('inicio');
  const [books, setBooks] = useState<BookItem[]>([]);
  const [offlineIds, setOfflineIds] = useState<Set<number>>(new Set());
  const [loadingBooks, setLoadingBooks] = useState(false);

  const [subjectOptions, setSubjectOptions] = useState<CatalogOptionItem[]>([]);
  const [categoryOptions, setCategoryOptions] = useState<CatalogOptionItem[]>([]);
  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>([]);
  const [readingLists, setReadingLists] = useState<ReadingListItem[]>([]);
  const [syncNotice, setSyncNotice] = useState('');

  const [selectedBookId, setSelectedBookId] = useState<number | null>(null);
  const [catalogInitialQuery, setCatalogInitialQuery] = useState('');
  const [catalogInitialGrade, setCatalogInitialGrade] = useState<string | undefined>(undefined);
  const [catalogInitialMode, setCatalogInitialMode] = useState<CatalogMode>('classes');
  const [catalogInitialSection, setCatalogInitialSection] = useState<CatalogSection>('todos');
  const [previousRoute, setPreviousRoute] = useState<PageRoute>('catalogo');

  const refreshOfflineList = useCallback(async () => {
    const items = await listOfflineBooks();
    setOfflineIds(new Set(items.map((item) => item.id)));
  }, []);

  const refreshBooks = useCallback(async () => {
    setLoadingBooks(true);
    try {
      if (navigator.onLine) {
        const res = await apiFetch<{ books: BookItem[] }>('/api/books');
        setBooks(res.books);
      } else {
        const offlineRows = await listOfflineBooks();
        setBooks(
          offlineRows.map((row) => ({
            ...row.meta,
            keywords: '',
            readCount: 0,
            isNew: false,
            createdAt: row.savedAt,
            lastPage: 1,
            saved: true,
            recommendations: [],
          })),
        );
      }
    } catch {
      // Keep existing state on transient errors
    } finally {
      setLoadingBooks(false);
    }
  }, []);

  const refreshMeta = useCallback(async () => {
    if (!navigator.onLine) return;
    try {
      const [optRes, annRes, listsRes] = await Promise.all([
        apiFetch<CatalogOptionsResponse>('/api/catalog-options'),
        apiFetch<{ announcements: AnnouncementItem[] }>('/api/announcements'),
        apiFetch<{ lists: ReadingListItem[] }>('/api/reading-lists'),
      ]);
      setSubjectOptions(optRes.subjects);
      setCategoryOptions(optRes.categories);
      setAnnouncements(annRes.announcements);
      setReadingLists(listsRes.lists);
    } catch {
      // Keep existing state on transient errors
    }
  }, []);

  const flushOfflineProgress = useCallback(async () => {
    if (!navigator.onLine) return;
    const synced = await syncPendingOfflineProgress(async (bookId, lastPage) => {
      await apiFetch(`/api/books/${bookId}/progress`, {
        method: 'PUT',
        body: JSON.stringify({ lastPage }),
      });
    });
    if (synced > 0) {
      setSyncNotice(
        synced === 1
          ? 'Progresso de leitura offline sincronizado com a sua conta.'
          : `${synced} livros com progresso de leitura offline sincronizados.`,
      );
      window.setTimeout(() => setSyncNotice(''), 5000);
      await refreshBooks();
    }
  }, [refreshBooks]);

  useEffect(() => {
    refreshOfflineList();
  }, [refreshOfflineList]);

  useEffect(() => {
    if (user) {
      refreshBooks();
      refreshMeta();
      refreshOfflineList();
      flushOfflineProgress();
    }
  }, [user, refreshBooks, refreshMeta, refreshOfflineList, flushOfflineProgress]);

  useEffect(() => {
    if (!user) return;
    const handleOnline = () => {
      flushOfflineProgress();
      refreshBooks();
      refreshMeta();
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [user, flushOfflineProgress, refreshBooks, refreshMeta]);

  const handleAuthenticated = (token: string, nextUser: User) => {
    setAuthToken(token);
    setUser(nextUser);
    setRoute('inicio');
  };

  const handleLogout = async () => {
    try {
      if (navigator.onLine) {
        await apiFetch('/api/auth/logout', { method: 'POST' });
      }
    } catch {
      // ignore network error on logout
    }
    setAuthToken(null);
    setUser(null);
    setBooks([]);
    setSubjectOptions([]);
    setCategoryOptions([]);
    setAnnouncements([]);
    setReadingLists([]);
    setSyncNotice('');
    setSelectedBookId(null);
    setRoute('inicio');
  };

  const handleOpenBook = (bookId: number) => {
    setPreviousRoute(route === 'leitor' ? 'catalogo' : route);
    setSelectedBookId(bookId);
    setRoute('livro');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleReadBook = (bookId: number) => {
    setPreviousRoute(route === 'leitor' ? 'livro' : route);
    setSelectedBookId(bookId);
    setRoute('leitor');
  };

  const handleGoToCatalog = (filters?: {
    q?: string;
    grade?: string;
    mode?: CatalogMode;
    section?: CatalogSection;
  }) => {
    setCatalogInitialQuery(filters?.q ?? '');
    setCatalogInitialGrade(filters?.grade);
    setCatalogInitialMode(filters?.mode ?? 'classes');
    setCatalogInitialSection(filters?.section ?? 'todos');
    setRoute('catalogo');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleProgressUpdated = useCallback((bookId: number, lastPage: number) => {
    setBooks((prev) =>
      prev.map((b) => (b.id === bookId ? { ...b, lastPage } : b)),
    );
  }, []);

  const selectedBook = useMemo(
    () => books.find((b) => b.id === selectedBookId) ?? null,
    [books, selectedBookId],
  );

  if (!user) {
    return (
      <>
        <AuthPage onAuthenticated={handleAuthenticated} />
        <OfflineBanner />
      </>
    );
  }

  // Full-screen reader route
  if (route === 'leitor' && selectedBook) {
    return (
      <>
        <PdfReaderPage
          book={selectedBook}
          onClose={() => setRoute(previousRoute === 'leitor' ? 'livro' : previousRoute)}
          onProgressUpdated={handleProgressUpdated}
        />
        <OfflineBanner />
      </>
    );
  }

  const canAccessPanel = user.role === 'admin' || user.role === 'professor';

  const navItems: Array<{ key: PageRoute; label: string; icon: typeof Home }> = [
    { key: 'inicio', label: 'Início', icon: Home },
    { key: 'catalogo', label: 'Catálogo', icon: Grid2x2 },
    { key: 'meus-livros', label: 'Meus Livros', icon: Bookmark },
    ...(canAccessPanel ? [{ key: 'painel' as PageRoute, label: 'Painel', icon: Shield }] : []),
    { key: 'contactos', label: 'Contactos', icon: Mail },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Top Bar Contract: [Brand wordmark] — [4–5 concise single-line links] — [1 primary action] */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-8 px-4 sm:px-6 h-16">
          <button
            type="button"
            onClick={() => setRoute('inicio')}
            className="font-display text-lg font-bold tracking-tight text-blue-800 whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-2"
          >
            <BookOpen className="h-5 w-5 text-blue-700" />
            BiblioEchpro
          </button>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            {navItems.map((item) => {
              const active = route === item.key || (route === 'livro' && item.key === 'catalogo');
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setRoute(item.key)}
                  className={`py-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer border-b-2 ${
                    active
                      ? 'text-blue-800 border-blue-700 font-semibold'
                      : 'border-transparent hover:text-slate-900'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-2 min-h-[40px] rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="h-4 w-4" />
              <span>Sair</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main page container */}
      <main className="flex-1 mx-auto w-full max-w-6xl px-4 sm:px-6 py-6 sm:py-8 pb-24 md:pb-12">
        {syncNotice && (
          <div className="mb-5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
            {syncNotice}
          </div>
        )}
        {loadingBooks && books.length === 0 ? (
          <div className="py-16 text-center text-sm text-slate-500">
            A carregar a biblioteca…
          </div>
        ) : route === 'inicio' ? (
          <HomePage
            user={user}
            books={books}
            offlineIds={offlineIds}
            announcements={announcements}
            readingLists={readingLists}
            onOpenBook={handleOpenBook}
            onReadBook={handleReadBook}
            onGoToCatalog={handleGoToCatalog}
          />
        ) : route === 'catalogo' ? (
          <CatalogPage
            key={`${catalogInitialQuery}-${catalogInitialGrade ?? 'default'}-${catalogInitialMode}-${catalogInitialSection}`}
            user={user}
            books={books}
            offlineIds={offlineIds}
            subjects={subjectOptions.map((s) => s.name)}
            categories={categoryOptions.map((c) => c.name)}
            readingLists={readingLists}
            initialQuery={catalogInitialQuery}
            initialGrade={catalogInitialGrade}
            initialMode={catalogInitialMode}
            initialSection={catalogInitialSection}
            onOpenBook={handleOpenBook}
          />
        ) : route === 'livro' && selectedBook ? (
          <BookDetailPage
            book={selectedBook}
            user={user}
            isOfflineReady={offlineIds.has(selectedBook.id)}
            onBack={() => setRoute('catalogo')}
            onRead={handleReadBook}
            onRefresh={refreshBooks}
            onOfflineChange={refreshOfflineList}
          />
        ) : route === 'meus-livros' ? (
          <MyBooksPage
            onOpenBook={handleOpenBook}
            onReadBook={handleReadBook}
            onOfflineChange={refreshOfflineList}
          />
        ) : route === 'painel' && canAccessPanel ? (
          <AdminPanelPage
            user={user}
            books={books}
            subjectOptions={subjectOptions}
            categoryOptions={categoryOptions}
            announcements={announcements}
            readingLists={readingLists}
            onRefreshBooks={refreshBooks}
            onRefreshMeta={refreshMeta}
          />
        ) : route === 'contactos' ? (
          <ContactsPage user={user} />
        ) : (
          <HomePage
            user={user}
            books={books}
            offlineIds={offlineIds}
            announcements={announcements}
            readingLists={readingLists}
            onOpenBook={handleOpenBook}
            onReadBook={handleReadBook}
            onGoToCatalog={handleGoToCatalog}
          />
        )}
      </main>

      {/* Footer */}
      <footer className="border-t border-slate-200 bg-white pt-5 pb-20 md:py-6">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-2 text-sm text-slate-600 text-center sm:text-left">
          <span>Biblioteca Online – Escola Secundária echpro, ei · Massinga, Inhambane</span>
          <span className="font-medium text-slate-800">Desenvolvido por echpro, ei</span>
        </div>
      </footer>

      {/* Mobile Bottom Tab Bar (Thumb-zone navigation, compact height) */}
      <nav
        aria-label="Navegação principal"
        className="md:hidden fixed bottom-0 inset-x-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur-sm pb-safe"
      >
        <div
          className="grid h-15 items-center"
          style={{ gridTemplateColumns: `repeat(${navItems.length}, minmax(0, 1fr))` }}
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = route === item.key || (route === 'livro' && item.key === 'catalogo');
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => {
                  setRoute(item.key);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className={`flex flex-col items-center justify-center min-h-[44px] gap-0.5 text-[10px] font-medium cursor-pointer ${
                  active ? 'text-blue-700' : 'text-slate-500'
                }`}
              >
                <Icon className="h-5 w-5" />
                <span className="truncate max-w-[70px]">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      <OfflineBanner />
    </div>
  );
}
