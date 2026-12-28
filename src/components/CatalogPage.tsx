import { useMemo, useState } from 'react';
import { ClipboardList, RotateCcw, Search } from 'lucide-react';
import {
  CATEGORIES,
  DAILY_READING_CATEGORIES,
  GRADES,
  isDailyReadingCategory,
  isExamCategory,
  SUBJECTS,
  type BookItem,
  type ReadingListItem,
  type User,
} from '../types.ts';
import { BookCard } from './BookCard.tsx';

export type CatalogMode = 'classes' | 'exames' | 'leitura-diaria' | 'listas' | 'todos';
export type CatalogSection = 'todos' | 'novos' | 'populares' | 'recomendados';

interface CatalogPageProps {
  user: User;
  books: BookItem[];
  offlineIds: Set<number>;
  subjects?: string[];
  categories?: string[];
  readingLists?: ReadingListItem[];
  initialQuery?: string;
  initialGrade?: string;
  initialMode?: CatalogMode;
  initialSection?: CatalogSection;
  onOpenBook: (bookId: number) => void;
}

function matchesSearch(book: BookItem, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;
  const normalizedQ = q.replace(/\./g, '').replace(/ª/g, 'a');
  const gradeNorm = book.grade.toLowerCase().replace(/\./g, '').replace(/ª/g, 'a');
  const haystack =
    `${book.title} ${book.author} ${book.subject} ${book.category} ${book.grade} ${book.keywords} ${book.description}`.toLowerCase();
  return haystack.includes(q) || gradeNorm.includes(normalizedQ);
}

function sortGradesStudentFirst(userGrade: string | null): string[] {
  const all: string[] = [...GRADES];
  if (!userGrade || !all.includes(userGrade)) return all;
  return [userGrade, ...all.filter((g) => g !== userGrade)];
}

export function CatalogPage({
  user,
  books,
  offlineIds,
  subjects: dynamicSubjects,
  categories: dynamicCategories,
  readingLists = [],
  initialQuery = '',
  initialGrade,
  initialMode = 'classes',
  initialSection = 'todos',
  onOpenBook,
}: CatalogPageProps) {
  const subjectList = dynamicSubjects && dynamicSubjects.length > 0 ? dynamicSubjects : [...SUBJECTS];
  const categoryList = dynamicCategories && dynamicCategories.length > 0 ? dynamicCategories : [...CATEGORIES];
  const orderedGrades = useMemo(() => sortGradesStudentFirst(user.grade), [user.grade]);

  const defaultGrade = useMemo(() => {
    if (initialGrade) return initialGrade;
    if (user.grade && (GRADES as readonly string[]).includes(user.grade)) return user.grade;
    return 'Todas';
  }, [initialGrade, user.grade]);

  const [mode, setMode] = useState<CatalogMode>(initialMode);
  const [query, setQuery] = useState(initialQuery);
  const [selectedGrade, setSelectedGrade] = useState<string>(defaultGrade);
  const [subject, setSubject] = useState<string>('Todas');
  const [category, setCategory] = useState<string>('Todas');
  const [section, setSection] = useState<CatalogSection>(initialSection);

  const filteredBooks = useMemo(() => {
    let list = books.filter((b) => matchesSearch(b, query));

    if (mode === 'leitura-diaria') {
      list = list.filter((b) => isDailyReadingCategory(b.category));
      if (category !== 'Todas') {
        list = list.filter((b) => b.category === category);
      }
    } else if (mode === 'exames') {
      list = list.filter((b) => isExamCategory(b.category));
      if (selectedGrade !== 'Todas') {
        list = list.filter((b) => b.grade === selectedGrade || b.grade === 'Todas');
      }
      if (subject !== 'Todas') {
        list = list.filter((b) => b.subject === subject);
      }
    } else if (mode === 'classes') {
      if (selectedGrade !== 'Todas') {
        list = list.filter((b) => b.grade === selectedGrade || b.grade === 'Todas');
      }
      if (subject !== 'Todas') {
        list = list.filter((b) => b.subject === subject);
      }
      if (category !== 'Todas') {
        list = list.filter((b) => b.category === category);
      }
    } else {
      if (selectedGrade !== 'Todas') {
        list = list.filter((b) => b.grade === selectedGrade || b.grade === 'Todas');
      }
      if (subject !== 'Todas') {
        list = list.filter((b) => b.subject === subject);
      }
      if (category !== 'Todas') {
        list = list.filter((b) => b.category === category);
      }
    }

    if (section === 'novos') {
      list = list.filter((b) => b.isNew);
    } else if (section === 'recomendados') {
      list = list.filter((b) => b.recommendations.length > 0);
    } else if (section === 'populares') {
      list = [...list].sort((a, b) => b.readCount - a.readCount);
    } else if (user.grade) {
      // Student always sees own class books first
      list = [...list].sort((a, b) => {
        const aOwn = a.grade === user.grade ? 0 : 1;
        const bOwn = b.grade === user.grade ? 0 : 1;
        return aOwn - bOwn;
      });
    }

    return list;
  }, [books, mode, query, selectedGrade, subject, category, section, user.grade]);

  // Group books by Class -> Subject for the "Por classe" view
  const groupedByGradeAndSubject = useMemo(() => {
    const gradeOrder =
      selectedGrade !== 'Todas' ? [selectedGrade] : [...orderedGrades, 'Todas'];

    return gradeOrder
      .map((g) => {
        const gradeBooks = filteredBooks.filter((b) => b.grade === g);
        if (gradeBooks.length === 0) return null;

        const subjectsPresent = Array.from(new Set(gradeBooks.map((b) => b.subject))).sort(
          (a, b) => {
            const idxA = subjectList.indexOf(a);
            const idxB = subjectList.indexOf(b);
            if (idxA === -1 && idxB === -1) return a.localeCompare(b);
            if (idxA === -1) return 1;
            if (idxB === -1) return -1;
            return idxA - idxB;
          },
        );

        const subjectGroups = subjectsPresent.map((subj) => ({
          subject: subj,
          items: gradeBooks.filter((b) => b.subject === subj),
        }));

        return { grade: g, total: gradeBooks.length, subjectGroups };
      })
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null);
  }, [filteredBooks, orderedGrades, selectedGrade, subjectList]);

  const filteredReadingLists = useMemo(() => {
    const q = query.trim().toLowerCase();
    let lists = readingLists;
    if (selectedGrade !== 'Todas') {
      lists = lists.filter((l) => l.grade === selectedGrade || l.grade === 'Todas');
    }
    if (q) {
      lists = lists.filter((l) =>
        `${l.title} ${l.teacherName} ${l.classGroup} ${l.trimester} ${l.subject} ${l.description}`
          .toLowerCase()
          .includes(q),
      );
    }
    return lists;
  }, [readingLists, selectedGrade, query]);

  // Group books by category inside "Leitura diária"
  const groupedDailyReading = useMemo(() => {
    const cats =
      category !== 'Todas' && isDailyReadingCategory(category)
        ? [category]
        : [...DAILY_READING_CATEGORIES];

    return cats
      .map((cat) => ({
        category: cat,
        items: filteredBooks.filter((b) => b.category === cat),
      }))
      .filter((g) => g.items.length > 0);
  }, [filteredBooks, category]);

  const hasFilters =
    query.trim() !== '' ||
    subject !== 'Todas' ||
    category !== 'Todas' ||
    section !== 'todos' ||
    (mode === 'classes' && selectedGrade !== defaultGrade);

  const resetFilters = () => {
    setQuery('');
    setSelectedGrade(mode === 'classes' ? defaultGrade : 'Todas');
    setSubject('Todas');
    setCategory('Todas');
    setSection('todos');
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900">
          Catálogo da Biblioteca
        </h1>
        <p className="mt-1 text-base text-slate-600">
          Organizado da 8.ª à 12.ª classe por disciplina, mais a secção de leitura diária aberta a todos.
        </p>
      </div>

      {/* Mode Switcher */}
      <div className="flex flex-wrap gap-1 rounded-xl bg-slate-200/70 p-1 w-fit">
        {(
          [
            { key: 'classes', label: 'Por classe e disciplina' },
            { key: 'exames', label: 'Exames e fichas' },
            { key: 'leitura-diaria', label: 'Leitura diária' },
            { key: 'listas', label: `Listas (${readingLists.length})` },
            { key: 'todos', label: 'Todos os livros' },
          ] as Array<{ key: CatalogMode; label: string }>
        ).map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => {
              setMode(tab.key);
              setCategory('Todas');
              setSubject('Todas');
              if (tab.key === 'leitura-diaria' || tab.key === 'exames' || tab.key === 'listas') {
                setSelectedGrade('Todas');
              }
              if (tab.key === 'classes' && selectedGrade === 'Todas' && user.grade) {
                setSelectedGrade(user.grade);
              }
            }}
            className={`min-h-[42px] rounded-lg px-4 text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
              mode === tab.key
                ? 'bg-white text-blue-800 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Search & Filters */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-5 w-5 text-slate-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Pesquisar por título, autor, disciplina, classe (ex.: 10.ª) ou palavra-chave..."
            className="w-full min-h-[46px] rounded-lg border border-slate-300 bg-slate-50 pl-11 pr-4 text-base text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:bg-white focus:ring-2 focus:ring-blue-700/20 outline-none"
          />
        </div>

        {/* Class tabs (student's class comes first) */}
        {(mode === 'classes' || mode === 'exames' || mode === 'listas') && (
          <div className="space-y-2">
            <p className="text-xs font-medium text-slate-600">
              {mode === 'exames'
                ? 'Filtrar exames e fichas de apoio (destaque para a 10.ª e 12.ª classe):'
                : mode === 'listas'
                  ? 'Filtrar listas de leitura por classe:'
                  : `Escolher classe${user.grade ? ` (a sua classe ${user.grade} aparece primeiro)` : ''}:`}
            </p>
            <div className="flex flex-wrap gap-2">
              {mode !== 'classes' && (
                <button
                  type="button"
                  onClick={() => setSelectedGrade('Todas')}
                  className={`min-h-[40px] rounded-lg border px-4 text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    selectedGrade === 'Todas'
                      ? 'border-blue-700 bg-blue-700 text-white'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  Todas as classes
                </button>
              )}
              {orderedGrades.map((g) => {
                const isActive = selectedGrade === g;
                const isMine = user.grade === g;
                const isExamKey = mode === 'exames' && (g === '10.ª' || g === '12.ª');
                return (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setSelectedGrade(g)}
                    className={`min-h-[40px] rounded-lg border px-4 text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      isActive
                        ? 'border-blue-700 bg-blue-700 text-white'
                        : isMine || isExamKey
                          ? 'border-blue-300 bg-blue-50 text-blue-800 hover:bg-blue-100'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {g} Classe{isMine ? ' (minha)' : isExamKey ? ' · Exame' : ''}
                  </button>
                );
              })}
              {mode === 'classes' && (
                <button
                  type="button"
                  onClick={() => setSelectedGrade('Todas')}
                  className={`min-h-[40px] rounded-lg border px-4 text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    selectedGrade === 'Todas'
                      ? 'border-blue-700 bg-blue-700 text-white'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  Todas as classes
                </button>
              )}
            </div>
          </div>
        )}

        {/* Daily reading category buttons */}
        {mode === 'leitura-diaria' && (
          <div className="space-y-2">
            <p className="text-xs font-medium text-slate-600">
              Leitura diária aberta a todas as classes:
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setCategory('Todas')}
                className={`min-h-[40px] rounded-lg border px-4 text-sm font-medium whitespace-nowrap cursor-pointer ${
                  category === 'Todas'
                    ? 'border-blue-700 bg-blue-700 text-white'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                Todas
              </button>
              {DAILY_READING_CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={`min-h-[40px] rounded-lg border px-4 text-sm font-medium whitespace-nowrap cursor-pointer ${
                    category === cat
                      ? 'border-blue-700 bg-blue-700 text-white'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Dropdowns for subject / category / highlight section */}
        {mode !== 'listas' && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {mode !== 'leitura-diaria' && (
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
                  {subjectList.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {mode !== 'leitura-diaria' && mode !== 'exames' && (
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
                  {categoryList.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {mode === 'todos' && (
              <div>
                <label htmlFor="cat-grade" className="block text-xs font-medium text-slate-600 mb-1">
                  Classe
                </label>
                <select
                  id="cat-grade"
                  value={selectedGrade}
                  onChange={(e) => setSelectedGrade(e.target.value)}
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-blue-700 outline-none"
                >
                  <option value="Todas">Todas as classes</option>
                  {orderedGrades.map((g) => (
                    <option key={g} value={g}>
                      {g} Classe{user.grade === g ? ' (minha)' : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label htmlFor="cat-section" className="block text-xs font-medium text-slate-600 mb-1">
                Secção
              </label>
              <select
                id="cat-section"
                value={section}
                onChange={(e) => setSection(e.target.value as CatalogSection)}
                className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-blue-700 outline-none"
              >
                <option value="todos">Todos os títulos</option>
                <option value="novos">Novos</option>
                <option value="populares">Mais lidos</option>
                <option value="recomendados">Recomendados pelo professor</option>
              </select>
            </div>
          </div>
        )}

        <div className="flex items-center justify-between gap-4 pt-1 text-sm text-slate-600">
          <span className="tabular-nums">
            {mode === 'listas'
              ? `${filteredReadingLists.length} ${filteredReadingLists.length === 1 ? 'lista encontrada' : 'listas encontradas'}`
              : `${filteredBooks.length} ${filteredBooks.length === 1 ? 'livro encontrado' : 'livros encontrados'}`}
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

      {/* Results View */}
      {mode === 'listas' ? (
        filteredReadingLists.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center space-y-2">
            <ClipboardList className="mx-auto h-7 w-7 text-slate-400" />
            <p className="text-base font-semibold text-slate-900">
              Nenhuma lista de leitura disponível para esta selecção.
            </p>
            <p className="text-sm text-slate-600">
              Os professores podem criar listas por trimestre e turma no Painel da biblioteca.
            </p>
          </div>
        ) : (
          <div className="space-y-6">
            {filteredReadingLists.map((list) => (
              <article
                key={list.id}
                className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 pb-3">
                  <div>
                    <h2 className="text-lg font-bold text-slate-900">{list.title}</h2>
                    <p className="mt-0.5 text-xs text-slate-600">
                      {list.trimester} · {list.grade} Classe
                      {list.classGroup ? ` (${list.classGroup})` : ''}
                      {list.subject ? ` · ${list.subject}` : ''} · Prof. {list.teacherName}
                    </p>
                  </div>
                  <span className="text-xs text-slate-500 tabular-nums">
                    {list.items.length} {list.items.length === 1 ? 'livro' : 'livros'}
                  </span>
                </div>
                {list.description && (
                  <p className="text-sm text-slate-700 leading-relaxed">{list.description}</p>
                )}
                {list.items.length > 0 ? (
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {list.items.map((item) => (
                      <button
                        key={item.itemId}
                        type="button"
                        onClick={() => onOpenBook(item.bookId)}
                        className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50/60 p-3 text-left transition-colors hover:border-blue-300 hover:bg-blue-50/40 cursor-pointer"
                      >
                        {item.coverUrl ? (
                          <img
                            src={item.coverUrl}
                            alt={item.title}
                            referrerPolicy="no-referrer"
                            className="h-18 w-13 shrink-0 rounded-md object-cover bg-blue-900"
                          />
                        ) : (
                          <div className="h-18 w-13 shrink-0 rounded-md bg-blue-900" />
                        )}
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-slate-900 line-clamp-2">
                            {item.title}
                          </p>
                          <p className="text-xs text-slate-600 truncate">{item.author}</p>
                          <p className="text-[11px] text-blue-700 mt-1">
                            {item.grade} · {item.subject}
                          </p>
                        </div>
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">Esta lista ainda não tem livros associados.</p>
                )}
              </article>
            ))}
          </div>
        )
      ) : filteredBooks.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center space-y-3">
          <p className="text-base font-semibold text-slate-900">
            Nenhum livro encontrado nesta selecção.
          </p>
          <p className="text-sm text-slate-600">
            {mode === 'classes' && selectedGrade !== 'Todas'
              ? `Pode consultar livros de outras classes ou explorar a secção de leitura diária.`
              : 'Experimente limpar os filtros ou procurar por outro termo.'}
          </p>
          <div className="flex flex-wrap justify-center gap-3 pt-1">
            {mode === 'classes' && selectedGrade !== 'Todas' && (
              <button
                type="button"
                onClick={() => setSelectedGrade('Todas')}
                className="min-h-[44px] rounded-lg bg-blue-700 px-5 text-sm font-semibold text-white hover:bg-blue-800 cursor-pointer"
              >
                Ver todas as classes
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setMode('leitura-diaria');
                setCategory('Todas');
                setSelectedGrade('Todas');
              }}
              className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-5 text-sm font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
            >
              Abrir Leitura diária
            </button>
            {hasFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-5 text-sm font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
              >
                Limpar filtros
              </button>
            )}
          </div>
        </div>
      ) : mode === 'classes' ? (
        <div className="space-y-10">
          {groupedByGradeAndSubject.map((gradeGroup) => (
            <section key={gradeGroup.grade} className="space-y-6">
              <div className="flex items-baseline justify-between border-b border-slate-200 pb-2.5">
                <h2 className="text-xl font-bold text-slate-900">
                  {gradeGroup.grade === 'Todas'
                    ? 'Aberto a todas as classes'
                    : `${gradeGroup.grade} Classe`}
                  {user.grade === gradeGroup.grade && (
                    <span className="ml-2 text-sm font-medium text-blue-700">(A sua classe)</span>
                  )}
                </h2>
                <span className="text-xs text-slate-500 tabular-nums">
                  {gradeGroup.total} {gradeGroup.total === 1 ? 'livro' : 'livros'}
                </span>
              </div>

              <div className="space-y-6">
                {gradeGroup.subjectGroups.map((sg) => (
                  <div key={`${gradeGroup.grade}-${sg.subject}`} className="space-y-3">
                    <h3 className="text-base font-semibold text-blue-800">{sg.subject}</h3>
                    <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-5">
                      {sg.items.map((book) => (
                        <BookCard
                          key={book.id}
                          book={book}
                          isOfflineReady={offlineIds.has(book.id)}
                          onOpen={onOpenBook}
                        />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      ) : mode === 'leitura-diaria' ? (
        <div className="space-y-8">
          {groupedDailyReading.map((group) => (
            <section key={group.category} className="space-y-3">
              <div className="flex items-baseline justify-between border-b border-slate-200 pb-2">
                <h2 className="text-xl font-bold text-slate-900">{group.category}</h2>
                <span className="text-xs text-slate-500 tabular-nums">
                  {group.items.length} {group.items.length === 1 ? 'obra' : 'obras'}
                </span>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-5">
                {group.items.map((book) => (
                  <BookCard
                    key={book.id}
                    book={book}
                    isOfflineReady={offlineIds.has(book.id)}
                    onOpen={onOpenBook}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      ) : (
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
      )}
    </div>
  );
}
