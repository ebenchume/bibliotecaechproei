import { useState, type FormEvent } from 'react';
import { ArrowRight, Megaphone, Search } from 'lucide-react';
import {
  GRADES,
  isDailyReadingCategory,
  isExamCategory,
  type AnnouncementItem,
  type BookItem,
  type ReadingListItem,
  type User,
} from '../types.ts';
import { BookCard } from './BookCard.tsx';
import type { CatalogMode, CatalogSection } from './CatalogPage.tsx';
import { PWAInstallButton } from './PWAInstallButton.tsx';

interface HomePageProps {
  user: User;
  books: BookItem[];
  offlineIds: Set<number>;
  announcements?: AnnouncementItem[];
  readingLists?: ReadingListItem[];
  onOpenBook: (bookId: number) => void;
  onReadBook: (bookId: number) => void;
  onGoToCatalog: (filters?: {
    q?: string;
    grade?: string;
    mode?: CatalogMode;
    section?: CatalogSection;
  }) => void;
}

export function HomePage({
  user,
  books,
  offlineIds,
  announcements = [],
  readingLists = [],
  onOpenBook,
  onReadBook,
  onGoToCatalog,
}: HomePageProps) {
  const [searchText, setSearchText] = useState('');

  const handleSearch = (e: FormEvent) => {
    e.preventDefault();
    onGoToCatalog({ q: searchText.trim(), mode: 'todos', grade: 'Todas' });
  };

  const myGradeBooks = user.grade
    ? books.filter((b) => b.grade === user.grade || b.grade === 'Todas')
    : [];
  const otherGradeBooks = user.grade
    ? books.filter((b) => b.grade !== user.grade && b.grade !== 'Todas')
    : books;
  const examBooks = books.filter((b) => isExamCategory(b.category));
  const dailyReadingBooks = books.filter((b) => isDailyReadingCategory(b.category));
  const inProgressBooks = books.filter((b) => b.lastPage > 0).slice(0, 3);
  const newBooks = books.filter((b) => b.isNew).slice(0, 4);
  const popularBooks = [...books].sort((a, b) => b.readCount - a.readCount).slice(0, 4);
  const recommendedBooks = books.filter((b) => b.recommendations.length > 0).slice(0, 4);

  const firstName = user.fullName.split(' ')[0] || user.fullName;

  return (
    <div className="space-y-10">
      {/* Compact welcoming hero with direct search & class shortcuts */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 lg:p-10">
        <div className="max-w-3xl">
          <p className="text-sm font-medium text-blue-700">
            Olá, {firstName}
            {user.grade ? ` · ${user.grade} Classe` : ''}
          </p>
          <h1 className="mt-1.5 text-2xl sm:text-3xl lg:text-4xl font-extrabold tracking-tight text-slate-900">
            O que deseja ler hoje na Biblioteca echpro, ei?
          </h1>
          <p className="mt-2.5 text-base text-slate-600">
            Pesquise por título, autor, disciplina, classe ou palavra-chave e abra qualquer livro em PDF sem sair da página.
          </p>

          <form onSubmit={handleSearch} className="mt-6 flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-5 w-5 text-slate-400" />
              <input
                type="search"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="Ex.: Física, 10.ª, Contos, Álgebra, Inhambane..."
                className="w-full min-h-[48px] rounded-lg border border-slate-300 bg-slate-50 pl-11 pr-4 text-base text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:bg-white focus:ring-2 focus:ring-blue-700/20 outline-none"
              />
            </div>
            <button
              type="submit"
              className="min-h-[48px] rounded-lg bg-blue-700 px-6 text-sm font-semibold text-white transition-colors hover:bg-blue-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Procurar livros
            </button>
          </form>

          <div className="mt-5 flex flex-wrap items-center gap-2">
            <span className="text-xs text-slate-500 mr-1">Por classe:</span>
            {GRADES.map((grade) => {
              const isMine = user.grade === grade;
              return (
                <button
                  key={grade}
                  type="button"
                  onClick={() => onGoToCatalog({ grade, mode: 'classes' })}
                  className={`min-h-[38px] rounded-lg border px-3.5 text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    isMine
                      ? 'border-blue-700 bg-blue-50 text-blue-800 hover:bg-blue-100'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-800'
                  }`}
                >
                  {grade}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => onGoToCatalog({ mode: 'exames', grade: 'Todas' })}
              className="min-h-[38px] rounded-lg border border-blue-200 bg-blue-50/70 px-3.5 text-sm font-medium text-blue-800 transition-colors hover:bg-blue-100 whitespace-nowrap cursor-pointer"
            >
              Exames e fichas
            </button>
            <button
              type="button"
              onClick={() => onGoToCatalog({ mode: 'leitura-diaria', grade: 'Todas' })}
              className="min-h-[38px] rounded-lg border border-blue-200 bg-blue-50/70 px-3.5 text-sm font-medium text-blue-800 transition-colors hover:bg-blue-100 whitespace-nowrap cursor-pointer"
            >
              Leitura diária
            </button>
          </div>
        </div>
      </section>

      {/* Library announcements */}
      {announcements.length > 0 && (
        <section className="rounded-2xl border border-blue-200 bg-white p-5 sm:p-6 space-y-3">
          <div className="flex items-center gap-2 text-blue-800">
            <Megaphone className="h-4.5 w-4.5 shrink-0" />
            <h2 className="text-base font-bold text-slate-900">Avisos da biblioteca</h2>
          </div>
          <div className="divide-y divide-slate-100">
            {announcements.slice(0, 3).map((item) => (
              <div key={item.id} className="py-2.5 first:pt-0 last:pb-0">
                <p className="text-sm font-semibold text-slate-900">
                  {item.title}
                  {item.pinned && (
                    <span className="ml-2 text-xs font-medium text-blue-700">· Destaque</span>
                  )}
                </p>
                <p className="mt-0.5 text-sm text-slate-600 leading-relaxed">{item.body}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Continue reading */}
      {inProgressBooks.length > 0 && (
        <section>
          <div className="flex items-end justify-between gap-4 mb-4">
            <h2 className="text-xl font-bold text-slate-900">Continuar a ler</h2>
          </div>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {inProgressBooks.map((book) => {
              const pct = Math.min(
                100,
                Math.round((book.lastPage / Math.max(1, book.pageCount)) * 100),
              );
              return (
                <div
                  key={book.id}
                  className="flex items-center gap-4 rounded-xl border border-slate-200 bg-white p-4"
                >
                  <img
                    src={book.coverUrl}
                    alt={book.title}
                    referrerPolicy="no-referrer"
                    className="h-24 w-18 shrink-0 rounded-lg object-cover bg-blue-900"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-blue-700 font-medium">
                      {book.grade} · {book.subject}
                    </p>
                    <h3 className="mt-0.5 text-sm font-bold text-slate-900 truncate">
                      {book.title}
                    </h3>
                    <p className="mt-1 text-xs text-slate-600 tabular-nums">
                      Página {book.lastPage} de {book.pageCount} ({pct}%)
                    </p>
                    <button
                      type="button"
                      onClick={() => onReadBook(book.id)}
                      className="mt-2.5 inline-flex items-center gap-1.5 text-sm font-semibold text-blue-700 hover:text-blue-900 cursor-pointer"
                    >
                      Retomar leitura
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Student's own class books first */}
      {user.grade && (
        <section>
          <div className="flex flex-wrap items-end justify-between gap-4 mb-4">
            <div>
              <h2 className="text-xl font-bold text-slate-900">
                Para a sua classe ({user.grade})
              </h2>
              <p className="text-sm text-slate-600">
                Os seus livros aparecem primeiro. Pode também consultar qualquer outra classe no catálogo.
              </p>
            </div>
            <div className="flex items-center gap-4">
              <button
                type="button"
                onClick={() => onGoToCatalog({ grade: user.grade ?? 'Todas', mode: 'classes' })}
                className="text-sm font-medium text-blue-700 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                Ver por disciplina
              </button>
              {otherGradeBooks.length > 0 && (
                <button
                  type="button"
                  onClick={() => onGoToCatalog({ grade: 'Todas', mode: 'classes' })}
                  className="text-sm font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Outras classes
                </button>
              )}
            </div>
          </div>
          {myGradeBooks.length > 0 ? (
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-5">
              {myGradeBooks.slice(0, 4).map((book) => (
                <BookCard
                  key={book.id}
                  book={book}
                  isOfflineReady={offlineIds.has(book.id)}
                  onOpen={onOpenBook}
                />
              ))}
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600 flex flex-wrap items-center justify-between gap-3">
              <span>Ainda não há manuais publicados especificamente para a {user.grade} classe.</span>
              <button
                type="button"
                onClick={() => onGoToCatalog({ grade: 'Todas', mode: 'classes' })}
                className="text-sm font-semibold text-blue-700 hover:underline cursor-pointer"
              >
                Consultar outras classes
              </button>
            </div>
          )}
        </section>
      )}

      {/* Leitura diária (aberta a todas as classes) */}
      <section>
        <div className="flex flex-wrap items-end justify-between gap-4 mb-4">
          <div>
            <h2 className="text-xl font-bold text-slate-900">Leitura diária</h2>
            <p className="text-sm text-slate-600">
              Romances, contos, poesia e cultura geral abertos a todas as classes.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onGoToCatalog({ mode: 'leitura-diaria', grade: 'Todas' })}
            className="text-sm font-medium text-blue-700 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
          >
            Ver leitura diária
          </button>
        </div>
        {dailyReadingBooks.length > 0 ? (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-5">
            {dailyReadingBooks.slice(0, 4).map((book) => (
              <BookCard
                key={book.id}
                book={book}
                isOfflineReady={offlineIds.has(book.id)}
                onOpen={onOpenBook}
              />
            ))}
          </div>
        ) : (
          <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
            Novas obras de leitura diária serão adicionadas em breve pelo bibliotecário.
          </div>
        )}
      </section>

      {/* Exames e fichas de apoio */}
      <section>
        <div className="flex flex-wrap items-end justify-between gap-4 mb-4">
          <div>
            <h2 className="text-xl font-bold text-slate-900">Exames e fichas de apoio</h2>
            <p className="text-sm text-slate-600">
              Provas passadas e guias de correcção para revisão, sobretudo da 10.ª e 12.ª classe.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onGoToCatalog({ mode: 'exames', grade: 'Todas' })}
            className="text-sm font-medium text-blue-700 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
          >
            Ver exames e fichas
          </button>
        </div>
        {examBooks.length > 0 ? (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-5">
            {examBooks.slice(0, 4).map((book) => (
              <BookCard
                key={book.id}
                book={book}
                isOfflineReady={offlineIds.has(book.id)}
                onOpen={onOpenBook}
              />
            ))}
          </div>
        ) : (
          <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
            Os exames passados e guias de correcção publicados pela escola aparecerão aqui.
          </div>
        )}
      </section>

      {/* Listas de leitura do professor */}
      {readingLists.length > 0 && (
        <section>
          <div className="flex flex-wrap items-end justify-between gap-4 mb-4">
            <div>
              <h2 className="text-xl font-bold text-slate-900">Listas de leitura do professor</h2>
              <p className="text-sm text-slate-600">
                Selecções organizadas por trimestre e turma.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onGoToCatalog({ mode: 'listas', grade: 'Todas' })}
              className="text-sm font-medium text-blue-700 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Ver todas as listas
            </button>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            {readingLists.slice(0, 2).map((list) => (
              <div
                key={list.id}
                className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col gap-2"
              >
                <p className="text-xs font-medium text-blue-700">
                  {list.trimester} · {list.grade} Classe
                  {list.classGroup ? ` (${list.classGroup})` : ''}
                </p>
                <h3 className="text-base font-bold text-slate-900">{list.title}</h3>
                <p className="text-xs text-slate-600">
                  Prof. {list.teacherName} ·{' '}
                  <span className="tabular-nums">
                    {list.items.length} {list.items.length === 1 ? 'livro' : 'livros'}
                  </span>
                </p>
                <button
                  type="button"
                  onClick={() => onGoToCatalog({ mode: 'listas', grade: list.grade })}
                  className="mt-2 inline-flex items-center gap-1.5 text-sm font-semibold text-blue-700 hover:underline cursor-pointer w-fit"
                >
                  Abrir lista
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Recomendados pelo professor */}
      <section>
        <div className="flex items-end justify-between gap-4 mb-4">
          <h2 className="text-xl font-bold text-slate-900">Recomendados pelo professor</h2>
          <button
            type="button"
            onClick={() => onGoToCatalog({ mode: 'todos', grade: 'Todas', section: 'recomendados' })}
            className="text-sm font-medium text-blue-700 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
          >
            Ver todos
          </button>
        </div>
        {recommendedBooks.length > 0 ? (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-5">
            {recommendedBooks.map((book) => (
              <div key={book.id} className="flex flex-col gap-2">
                <BookCard
                  book={book}
                  isOfflineReady={offlineIds.has(book.id)}
                  onOpen={onOpenBook}
                />
                {book.recommendations[0] && (
                  <p className="text-xs text-slate-600 px-1 line-clamp-2">
                    <span className="font-semibold text-slate-800">
                      {book.recommendations[0].teacherName}
                    </span>
                    : {book.recommendations[0].note || `Recomendado para ${book.recommendations[0].grade} (${book.recommendations[0].subject}).`}
                  </p>
                )}
              </div>
            ))}
          </div>
        ) : (
          <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
            Os professores podem recomendar títulos para cada classe e disciplina no Painel ou na ficha de cada livro.
          </div>
        )}
      </section>

      {/* Novos */}
      <section>
        <div className="flex items-end justify-between gap-4 mb-4">
          <h2 className="text-xl font-bold text-slate-900">Novos</h2>
          <button
            type="button"
            onClick={() => onGoToCatalog({ mode: 'todos', grade: 'Todas', section: 'novos' })}
            className="text-sm font-medium text-blue-700 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
          >
            Ver novos
          </button>
        </div>
        {newBooks.length > 0 ? (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-5">
            {newBooks.map((book) => (
              <BookCard
                key={book.id}
                book={book}
                isOfflineReady={offlineIds.has(book.id)}
                onOpen={onOpenBook}
              />
            ))}
          </div>
        ) : (
          <p className="text-sm text-slate-600">Sem novos livros nesta semana.</p>
        )}
      </section>

      {/* Mais lidos */}
      <section>
        <div className="flex items-end justify-between gap-4 mb-4">
          <h2 className="text-xl font-bold text-slate-900">Mais lidos</h2>
          <button
            type="button"
            onClick={() => onGoToCatalog({ mode: 'todos', grade: 'Todas', section: 'populares' })}
            className="text-sm font-medium text-blue-700 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
          >
            Ver ranking
          </button>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-5">
          {popularBooks.map((book) => (
            <BookCard
              key={book.id}
              book={book}
              isOfflineReady={offlineIds.has(book.id)}
              onOpen={onOpenBook}
            />
          ))}
        </div>
      </section>

      {/* Gentle PWA offline prompt */}
      <section className="rounded-2xl border border-blue-200 bg-blue-50/70 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900">
            Leve a biblioteca para o seu telemóvel
          </h2>
          <p className="mt-1 text-sm text-slate-700 max-w-xl">
            Instale a aplicação e guarde os seus livros preferidos para continuar a ler mesmo quando a internet estiver fraca ou indisponível.
          </p>
        </div>
        <PWAInstallButton />
      </section>
    </div>
  );
}
