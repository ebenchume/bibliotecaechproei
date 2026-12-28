import { useMemo, useState } from 'react';
import { RotateCcw, Search } from 'lucide-react';
import { CATEGORIES, GRADES, SUBJECTS, type BookItem } from '../types.ts';
import { BookCard } from './BookCard.tsx';

interface CatalogPageProps {
  books: BookItem[];
  offlineIds: Set<number>;
  initialQuery?: string;
  initialGrade?: string;
  onOpenBook: (bookId: number) => void;
}

export function CatalogPage({
  books,
  offlineIds,
  initialQuery = '',
  initialGrade = 'Todas',
  onOpenBook,
}: CatalogPageProps) {
  const [query, setQuery] = useState(initialQuery);
  const [grade, setGrade] = useState(initialGrade);
  const [subject, setSubject] = useState('Todas');
  const [category, setCategory] = useState('Todas');

  const filteredBooks = useMemo(() => {
    const q = query.trim().toLowerCase();
    return books.filter((b) => {
      if (grade !== 'Todas' && b.grade !== grade && b.grade !== 'Todas') return false;
      if (subject !== 'Todas' && b.subject !== subject) return false;
      if (category !== 'Todas' && b.category !== category) return false;
      if (q) {
        const haystack =
          `${b.title} ${b.author} ${b.subject} ${b.category} ${b.keywords} ${b.description}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [books, query, grade, subject, category]);

  const hasFilters =
    query.trim() !== '' || grade !== 'Todas' || subject !== 'Todas' || category !== 'Todas';

  const resetFilters = () => {
    setQuery('');
    setGrade('Todas');
    setSubject('Todas');
    setCategory('Todas');
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900">
          Catálogo de Livros
        </h1>
        <p className="mt-1 text-base text-slate-600">
          Filtre por classe, disciplina, categoria ou procure pelo título, autor e palavras-chave.
        </p>
      </div>

      {/* Filters toolbar */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-5 w-5 text-slate-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Pesquisar título, autor, disciplina ou palavra-chave..."
            className="w-full min-h-[46px] rounded-lg border border-slate-300 bg-slate-50 pl-11 pr-4 text-base text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:bg-white focus:ring-2 focus:ring-blue-700/20 outline-none"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label htmlFor="cat-grade" className="block text-xs font-medium text-slate-600 mb-1">
              Classe
            </label>
            <select
              id="cat-grade"
              value={grade}
              onChange={(e) => setGrade(e.target.value)}
              className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-blue-700 outline-none"
            >
              <option value="Todas">Todas as classes</option>
              {GRADES.map((g) => (
                <option key={g} value={g}>
                  {g} Classe
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="cat-subject" className="block text-xs font-medium text-slate-600 mb-1">
              Disciplina
            </label>
            <select
              id="cat-subject"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-blue-700 outline-none"
            >
              <option value="Todas">Todas as disciplinas</option>
              {SUBJECTS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="cat-category" className="block text-xs font-medium text-slate-600 mb-1">
              Categoria
            </label>
            <select
              id="cat-category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-blue-700 outline-none"
            >
              <option value="Todas">Todas as categorias</option>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex items-center justify-between gap-4 pt-1 text-sm text-slate-600">
          <span className="tabular-nums">
            {filteredBooks.length}{' '}
            {filteredBooks.length === 1 ? 'livro encontrado' : 'livros encontrados'}
          </span>
          {hasFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-blue-700 hover:underline cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Limpar filtros
            </button>
          )}
        </div>
      </div>

      {/* Results grid */}
      {filteredBooks.length > 0 ? (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-5">
          {filteredBooks.map((book) => (
            <BookCard
              key={book.id}
              book={book}
              isOfflineReady={offlineIds.has(book.id)}
              onOpen={onOpenBook}
            />
          ))}
        </div>
      ) : (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
          <p className="text-base font-semibold text-slate-900">
            Nenhum livro corresponde à sua pesquisa.
          </p>
          <p className="mt-1 text-sm text-slate-600">
            Experimente limpar os filtros ou procurar por outro termo.
          </p>
          <button
            type="button"
            onClick={resetFilters}
            className="mt-4 min-h-[44px] rounded-lg bg-blue-700 px-5 text-sm font-semibold text-white hover:bg-blue-800 cursor-pointer"
          >
            Mostrar todos os livros
          </button>
        </div>
      )}
    </div>
  );
}
