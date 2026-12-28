import { useEffect, useState, type FormEvent } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import {
  CATEGORIES,
  formatBytes,
  formatRoleLabel,
  GRADES,
  LICENSE_TYPES,
  SUBJECTS,
  type AdminStats,
  type BookItem,
  type ContactMessageItem,
  type SuggestionItem,
  type User,
  type UserRole,
} from '../types.ts';

interface AdminPanelPageProps {
  user: User;
  books: BookItem[];
  onRefreshBooks: () => Promise<void>;
}

type PanelTab = 'livros' | 'sugestoes' | 'utilizadores' | 'mensagens';

export function AdminPanelPage({ user, books, onRefreshBooks }: AdminPanelPageProps) {
  const isAdmin = user.role === 'admin';
  const [tab, setTab] = useState<PanelTab>(isAdmin ? 'livros' : 'sugestoes');

  const [stats, setStats] = useState<AdminStats | null>(null);
  const [usersList, setUsersList] = useState<User[]>([]);
  const [suggestions, setSuggestions] = useState<SuggestionItem[]>([]);
  const [messages, setMessages] = useState<ContactMessageItem[]>([]);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  // Book add/edit form
  const [editingBookId, setEditingBookId] = useState<number | null>(null);
  const [bookTitle, setBookTitle] = useState('');
  const [bookAuthor, setBookAuthor] = useState('');
  const [bookDescription, setBookDescription] = useState('');
  const [bookGrade, setBookGrade] = useState('10.ª');
  const [bookSubject, setBookSubject] = useState('Português');
  const [bookCategory, setBookCategory] = useState('Manuais');
  const [bookKeywords, setBookKeywords] = useState('');
  const [bookCoverUrl, setBookCoverUrl] = useState('');
  const [bookLicense, setBookLicense] = useState<string>(LICENSE_TYPES[1]);
  const [bookSource, setBookSource] = useState('');
  const [bookAllowDownload, setBookAllowDownload] = useState(false);
  const [bookIsNew, setBookIsNew] = useState(true);
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [savingBook, setSavingBook] = useState(false);

  // Teacher suggestion form
  const [sugTitle, setSugTitle] = useState('');
  const [sugAuthor, setSugAuthor] = useState('');
  const [sugGrade, setSugGrade] = useState('10.ª');
  const [sugSubject, setSugSubject] = useState('Português');
  const [sugSource, setSugSource] = useState('');
  const [savingSug, setSavingSug] = useState(false);

  // Admin create user form
  const [newUserNumber, setNewUserNumber] = useState('');
  const [newUserName, setNewUserName] = useState('');
  const [newUserRole, setNewUserRole] = useState<UserRole>('aluno');
  const [newUserGrade, setNewUserGrade] = useState('10.ª');
  const [newUserPassword, setNewUserPassword] = useState('');
  const [savingUser, setSavingUser] = useState(false);

  const loadData = async () => {
    try {
      const sugRes = await apiFetch<{ suggestions: SuggestionItem[] }>('/api/suggestions');
      setSuggestions(sugRes.suggestions);

      if (isAdmin) {
        const [statsRes, usersRes, msgRes] = await Promise.all([
          apiFetch<AdminStats>('/api/admin/stats'),
          apiFetch<{ users: User[] }>('/api/admin/users'),
          apiFetch<{ messages: ContactMessageItem[] }>('/api/admin/messages'),
        ]);
        setStats(statsRes);
        setUsersList(usersRes.users);
        setMessages(msgRes.messages);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar dados do painel.');
    }
  };

  useEffect(() => {
    loadData();
  }, [isAdmin]);

  const resetBookForm = () => {
    setEditingBookId(null);
    setBookTitle('');
    setBookAuthor('');
    setBookDescription('');
    setBookGrade('10.ª');
    setBookSubject('Português');
    setBookCategory('Manuais');
    setBookKeywords('');
    setBookCoverUrl('');
    setBookLicense(LICENSE_TYPES[1]);
    setBookSource('');
    setBookAllowDownload(false);
    setBookIsNew(true);
    setPdfFile(null);
  };

  const handleEditBook = (b: BookItem) => {
    setEditingBookId(b.id);
    setBookTitle(b.title);
    setBookAuthor(b.author);
    setBookDescription(b.description);
    setBookGrade(b.grade);
    setBookSubject(b.subject);
    setBookCategory(b.category);
    setBookKeywords(b.keywords);
    setBookCoverUrl(b.coverUrl);
    setBookLicense(b.licenseType);
    setBookSource(b.sourceInfo);
    setBookAllowDownload(b.allowDownload);
    setBookIsNew(b.isNew);
    setPdfFile(null);
    setTab('livros');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSaveBook = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setFeedback('');

    if (!editingBookId && !pdfFile) {
      setError('Seleccione um ficheiro PDF para publicar o novo livro.');
      return;
    }

    setSavingBook(true);
    try {
      const formData = new FormData();
      formData.append('title', bookTitle);
      formData.append('author', bookAuthor);
      formData.append('description', bookDescription);
      formData.append('grade', bookGrade);
      formData.append('subject', bookSubject);
      formData.append('category', bookCategory);
      formData.append('keywords', bookKeywords);
      formData.append('coverUrl', bookCoverUrl);
      formData.append('licenseType', bookLicense);
      formData.append('sourceInfo', bookSource);
      formData.append('allowDownload', String(bookAllowDownload));
      formData.append('isNew', String(bookIsNew));
      if (pdfFile) {
        formData.append('pdf', pdfFile);
      }

      if (editingBookId) {
        await apiFetch(`/api/admin/books/${editingBookId}`, { method: 'PUT', body: formData });
        setFeedback('Livro actualizado com sucesso.');
      } else {
        await apiFetch('/api/admin/books', { method: 'POST', body: formData });
        setFeedback('Novo livro publicado no catálogo.');
      }

      resetBookForm();
      await onRefreshBooks();
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao guardar o livro.');
    } finally {
      setSavingBook(false);
    }
  };

  const handleDeleteBook = async (id: number, title: string) => {
    setError('');
    setFeedback('');
    try {
      await apiFetch(`/api/admin/books/${id}`, { method: 'DELETE' });
      setFeedback(`Livro "${title}" removido do catálogo.`);
      await onRefreshBooks();
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao remover o livro.');
    }
  };

  const handleSubmitSuggestion = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setFeedback('');
    setSavingSug(true);
    try {
      await apiFetch('/api/suggestions', {
        method: 'POST',
        body: JSON.stringify({
          title: sugTitle,
          author: sugAuthor,
          grade: sugGrade,
          subject: sugSubject,
          sourceNote: sugSource,
        }),
      });
      setSugTitle('');
      setSugAuthor('');
      setSugSource('');
      setFeedback('Sugestão enviada ao bibliotecário.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao enviar sugestão.');
    } finally {
      setSavingSug(false);
    }
  };

  const handleSuggestionStatus = async (id: number, status: 'aprovado' | 'recusado') => {
    setError('');
    try {
      await apiFetch(`/api/admin/suggestions/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao actualizar sugestão.');
    }
  };

  const handleCreateUser = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setFeedback('');
    setSavingUser(true);
    try {
      await apiFetch('/api/admin/users', {
        method: 'POST',
        body: JSON.stringify({
          studentNumber: newUserNumber,
          fullName: newUserName,
          role: newUserRole,
          grade: newUserRole === 'aluno' ? newUserGrade : null,
          password: newUserPassword,
        }),
      });
      setNewUserNumber('');
      setNewUserName('');
      setNewUserPassword('');
      setFeedback('Conta criada com sucesso.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao criar conta.');
    } finally {
      setSavingUser(false);
    }
  };

  const handleToggleUserActive = async (target: User) => {
    setError('');
    try {
      await apiFetch(`/api/admin/users/${target.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ active: !target.active }),
      });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao actualizar conta.');
    }
  };

  const handleChangeUserRole = async (target: User, role: UserRole) => {
    setError('');
    try {
      await apiFetch(`/api/admin/users/${target.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ role }),
      });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao alterar perfil.');
    }
  };

  const handleDeleteUser = async (target: User) => {
    setError('');
    try {
      await apiFetch(`/api/admin/users/${target.id}`, { method: 'DELETE' });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao remover conta.');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900">
          {isAdmin ? 'Painel do Administrador' : 'Área do Professor'}
        </h1>
        <p className="mt-1 text-base text-slate-600">
          {isAdmin
            ? 'Gira o catálogo de livros em PDF, direitos de autor, sugestões e contas da escola.'
            : 'Sugira novos títulos para a biblioteca e recomende livros nas fichas do catálogo.'}
        </p>
      </div>

      {isAdmin && stats && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs text-slate-500">Livros publicados</p>
            <p className="mt-1 font-display text-2xl font-bold text-slate-900 tabular-nums">
              {stats.totalBooks}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs text-slate-500">Contas activas</p>
            <p className="mt-1 font-display text-2xl font-bold text-slate-900 tabular-nums">
              {stats.totalUsers}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs text-slate-500">Leituras registadas</p>
            <p className="mt-1 font-display text-2xl font-bold text-slate-900 tabular-nums">
              {stats.totalReads}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs text-slate-500">Sugestões pendentes</p>
            <p className="mt-1 font-display text-2xl font-bold text-blue-700 tabular-nums">
              {stats.pendingSuggestions}
            </p>
          </div>
        </div>
      )}

      {feedback && (
        <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900">
          {feedback}
        </div>
      )}
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          {error}
        </div>
      )}

      {/* Navigation tabs */}
      <div className="flex flex-wrap gap-1 rounded-xl bg-slate-200/70 p-1 w-fit">
        {isAdmin && (
          <button
            type="button"
            onClick={() => setTab('livros')}
            className={`min-h-[40px] rounded-lg px-4 text-sm font-medium whitespace-nowrap cursor-pointer ${
              tab === 'livros' ? 'bg-white text-blue-800 shadow-sm' : 'text-slate-600'
            }`}
          >
            Livros ({books.length})
          </button>
        )}
        <button
          type="button"
          onClick={() => setTab('sugestoes')}
          className={`min-h-[40px] rounded-lg px-4 text-sm font-medium whitespace-nowrap cursor-pointer ${
            tab === 'sugestoes' ? 'bg-white text-blue-800 shadow-sm' : 'text-slate-600'
          }`}
        >
          Sugestões ({suggestions.length})
        </button>
        {isAdmin && (
          <>
            <button
              type="button"
              onClick={() => setTab('utilizadores')}
              className={`min-h-[40px] rounded-lg px-4 text-sm font-medium whitespace-nowrap cursor-pointer ${
                tab === 'utilizadores' ? 'bg-white text-blue-800 shadow-sm' : 'text-slate-600'
              }`}
            >
              Contas ({usersList.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('mensagens')}
              className={`min-h-[40px] rounded-lg px-4 text-sm font-medium whitespace-nowrap cursor-pointer ${
                tab === 'mensagens' ? 'bg-white text-blue-800 shadow-sm' : 'text-slate-600'
              }`}
            >
              Mensagens ({messages.length})
            </button>
          </>
        )}
      </div>

      {/* Tab: Livros (Admin only) */}
      {isAdmin && tab === 'livros' && (
        <div className="space-y-8">
          <form
            onSubmit={handleSaveBook}
            className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4"
          >
            <div className="flex items-center justify-between gap-4">
              <h2 className="text-lg font-bold text-slate-900">
                {editingBookId ? 'Editar livro' : 'Adicionar novo livro'}
              </h2>
              {editingBookId && (
                <button
                  type="button"
                  onClick={resetBookForm}
                  className="text-sm font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  Cancelar edição
                </button>
              )}
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Título</label>
                <input
                  type="text"
                  required
                  value={bookTitle}
                  onChange={(e) => setBookTitle(e.target.value)}
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Autor</label>
                <input
                  type="text"
                  required
                  value={bookAuthor}
                  onChange={(e) => setBookAuthor(e.target.value)}
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Descrição</label>
              <textarea
                rows={3}
                required
                value={bookDescription}
                onChange={(e) => setBookDescription(e.target.value)}
                className="w-full rounded-lg border border-slate-300 p-3 text-sm"
              />
            </div>

            <div className="grid sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Classe</label>
                <select
                  value={bookGrade}
                  onChange={(e) => setBookGrade(e.target.value)}
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm"
                >
                  {GRADES.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                  <option value="Todas">Todas</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Disciplina</label>
                <select
                  value={bookSubject}
                  onChange={(e) => setBookSubject(e.target.value)}
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm"
                >
                  {SUBJECTS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Categoria</label>
                <select
                  value={bookCategory}
                  onChange={(e) => setBookCategory(e.target.value)}
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Licença / Direitos de autor
                </label>
                <select
                  value={bookLicense}
                  onChange={(e) => setBookLicense(e.target.value)}
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm"
                >
                  {LICENSE_TYPES.map((l) => (
                    <option key={l} value={l}>
                      {l}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Palavras-chave (separadas por vírgula)
                </label>
                <input
                  type="text"
                  value={bookKeywords}
                  onChange={(e) => setBookKeywords(e.target.value)}
                  placeholder="ex.: exame, leitura, exercícios"
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Registo obrigatório da fonte / autorização
              </label>
              <input
                type="text"
                required
                value={bookSource}
                onChange={(e) => setBookSource(e.target.value)}
                placeholder="Ex.: Domínio público / Autorizado pela editora em 2026 / Link de origem"
                className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 text-sm"
              />
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Ficheiro PDF {editingBookId ? '(opcional ao editar)' : '(obrigatório, máx. 15 MB)'}
                </label>
                <input
                  type="file"
                  accept="application/pdf,.pdf"
                  onChange={(e) => setPdfFile(e.target.files?.[0] ?? null)}
                  className="w-full rounded-lg border border-slate-300 p-2 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-blue-50 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-blue-700"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  URL da capa (opcional)
                </label>
                <input
                  type="text"
                  value={bookCoverUrl}
                  onChange={(e) => setBookCoverUrl(e.target.value)}
                  placeholder="https://... (opcional)"
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-6 pt-1 text-sm">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={bookAllowDownload}
                  onChange={(e) => setBookAllowDownload(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-blue-700"
                />
                <span>Permitir descarregar o PDF</span>
              </label>

              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={bookIsNew}
                  onChange={(e) => setBookIsNew(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-blue-700"
                />
                <span>Destacar na secção "Novos"</span>
              </label>
            </div>

            <button
              type="submit"
              disabled={savingBook}
              className="inline-flex items-center gap-2 min-h-[46px] rounded-lg bg-blue-700 px-6 text-sm font-semibold text-white hover:bg-blue-800 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              {savingBook
                ? 'A guardar...'
                : editingBookId
                  ? 'Guardar alterações'
                  : 'Publicar livro'}
            </button>
          </form>

          {/* Books table */}
          <div className="rounded-2xl border border-slate-200 bg-white overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600">
                <tr>
                  <th className="px-4 py-3 font-semibold">Título</th>
                  <th className="px-4 py-3 font-semibold">Classe / Disciplina</th>
                  <th className="px-4 py-3 font-semibold">Tamanho</th>
                  <th className="px-4 py-3 font-semibold">Descarregar</th>
                  <th className="px-4 py-3 font-semibold text-right">Acções</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {books.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-900">{b.title}</p>
                      <p className="text-xs text-slate-500">{b.author} · {b.licenseType}</p>
                    </td>
                    <td className="px-4 py-3 text-slate-700 whitespace-nowrap">
                      {b.grade} · {b.subject}
                    </td>
                    <td className="px-4 py-3 text-slate-600 tabular-nums whitespace-nowrap">
                      {b.pageCount} págs · {formatBytes(b.fileSizeBytes)}
                    </td>
                    <td className="px-4 py-3 text-xs font-medium whitespace-nowrap">
                      {b.allowDownload ? (
                        <span className="text-emerald-700">Permitido</span>
                      ) : (
                        <span className="text-slate-500">Só leitura</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleEditBook(b)}
                        className="p-2 text-slate-600 hover:text-blue-700 cursor-pointer"
                        aria-label={`Editar ${b.title}`}
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteBook(b.id, b.title)}
                        className="p-2 text-slate-500 hover:text-red-600 cursor-pointer"
                        aria-label={`Remover ${b.title}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab: Sugestões (Professor & Admin) */}
      {tab === 'sugestoes' && (
        <div className="space-y-6">
          <form
            onSubmit={handleSubmitSuggestion}
            className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4"
          >
            <h2 className="text-lg font-bold text-slate-900">Sugerir novo título</h2>
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Título sugerido
                </label>
                <input
                  type="text"
                  required
                  value={sugTitle}
                  onChange={(e) => setSugTitle(e.target.value)}
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Autor</label>
                <input
                  type="text"
                  required
                  value={sugAuthor}
                  onChange={(e) => setSugAuthor(e.target.value)}
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>
            </div>
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Classe</label>
                <select
                  value={sugGrade}
                  onChange={(e) => setSugGrade(e.target.value)}
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm"
                >
                  {GRADES.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Disciplina</label>
                <select
                  value={sugSubject}
                  onChange={(e) => setSugSubject(e.target.value)}
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm"
                >
                  {SUBJECTS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Fonte ou nota sobre licença
              </label>
              <input
                type="text"
                value={sugSource}
                onChange={(e) => setSugSource(e.target.value)}
                placeholder="Ex.: Obra em domínio público disponível em..."
                className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={savingSug}
              className="min-h-[44px] rounded-lg bg-blue-700 px-5 text-sm font-semibold text-white hover:bg-blue-800 cursor-pointer"
            >
              {savingSug ? 'A enviar...' : 'Enviar sugestão'}
            </button>
          </form>

          <div className="divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white overflow-hidden">
            {suggestions.length > 0 ? (
              suggestions.map((s) => (
                <div
                  key={s.id}
                  className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div>
                    <p className="text-sm font-bold text-slate-900">
                      {s.title} <span className="font-normal text-slate-500">· {s.author}</span>
                    </p>
                    <p className="text-xs text-slate-600 mt-0.5">
                      {s.grade} · {s.subject} · Sugerido por {s.teacherName} · Estado:{' '}
                      <strong className="capitalize">{s.status}</strong>
                    </p>
                    <p className="text-xs text-slate-500 mt-1">{s.sourceNote}</p>
                  </div>
                  {isAdmin && s.status === 'pendente' && (
                    <div className="flex gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleSuggestionStatus(s.id, 'aprovado')}
                        className="min-h-[38px] rounded-lg bg-blue-700 px-3.5 text-xs font-semibold text-white hover:bg-blue-800 cursor-pointer"
                      >
                        Aprovar
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSuggestionStatus(s.id, 'recusado')}
                        className="min-h-[38px] rounded-lg border border-slate-300 px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        Recusar
                      </button>
                    </div>
                  )}
                </div>
              ))
            ) : (
              <p className="p-6 text-sm text-slate-500 text-center">
                Ainda não existem sugestões registadas.
              </p>
            )}
          </div>
        </div>
      )}

      {/* Tab: Utilizadores (Admin only) */}
      {isAdmin && tab === 'utilizadores' && (
        <div className="space-y-6">
          <form
            onSubmit={handleCreateUser}
            className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4"
          >
            <h2 className="text-lg font-bold text-slate-900">Criar conta de aluno ou professor</h2>
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <input
                type="text"
                required
                value={newUserNumber}
                onChange={(e) => setNewUserNumber(e.target.value)}
                placeholder="Nº estudante / ID"
                className="min-h-[44px] rounded-lg border border-slate-300 px-3 text-sm font-mono"
              />
              <input
                type="text"
                required
                value={newUserName}
                onChange={(e) => setNewUserName(e.target.value)}
                placeholder="Nome completo"
                className="min-h-[44px] rounded-lg border border-slate-300 px-3 text-sm"
              />
              <select
                value={newUserRole}
                onChange={(e) => setNewUserRole(e.target.value as UserRole)}
                className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm"
              >
                <option value="aluno">Aluno</option>
                <option value="professor">Professor</option>
                <option value="admin">Administrador</option>
              </select>
              {newUserRole === 'aluno' ? (
                <select
                  value={newUserGrade}
                  onChange={(e) => setNewUserGrade(e.target.value)}
                  className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm"
                >
                  {GRADES.map((g) => (
                    <option key={g} value={g}>
                      {g} Classe
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="password"
                  required
                  minLength={6}
                  value={newUserPassword}
                  onChange={(e) => setNewUserPassword(e.target.value)}
                  placeholder="Palavra-passe (mín. 6)"
                  className="min-h-[44px] rounded-lg border border-slate-300 px-3 text-sm"
                />
              )}
            </div>
            {newUserRole === 'aluno' && (
              <input
                type="password"
                required
                minLength={6}
                value={newUserPassword}
                onChange={(e) => setNewUserPassword(e.target.value)}
                placeholder="Palavra-passe inicial (mínimo 6 caracteres)"
                className="w-full sm:w-72 min-h-[44px] rounded-lg border border-slate-300 px-3 text-sm"
              />
            )}
            <div>
              <button
                type="submit"
                disabled={savingUser}
                className="min-h-[44px] rounded-lg bg-blue-700 px-5 text-sm font-semibold text-white hover:bg-blue-800 cursor-pointer"
              >
                {savingUser ? 'A criar...' : 'Criar conta'}
              </button>
            </div>
          </form>

          <div className="rounded-2xl border border-slate-200 bg-white overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600">
                <tr>
                  <th className="px-4 py-3 font-semibold">Identificador</th>
                  <th className="px-4 py-3 font-semibold">Nome</th>
                  <th className="px-4 py-3 font-semibold">Perfil</th>
                  <th className="px-4 py-3 font-semibold">Estado</th>
                  <th className="px-4 py-3 font-semibold text-right">Acções</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {usersList.map((u) => (
                  <tr key={u.id}>
                    <td className="px-4 py-3 font-mono text-xs text-slate-700 whitespace-nowrap">
                      {u.studentNumber}
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-900">{u.fullName}</p>
                      {u.grade && <p className="text-xs text-slate-500">{u.grade} Classe</p>}
                    </td>
                    <td className="px-4 py-3">
                      <select
                        value={u.role}
                        onChange={(e) => handleChangeUserRole(u, e.target.value as UserRole)}
                        disabled={u.id === user.id}
                        className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs"
                        aria-label={`Perfil de ${u.fullName}`}
                      >
                        <option value="aluno">{formatRoleLabel('aluno')}</option>
                        <option value="professor">{formatRoleLabel('professor')}</option>
                        <option value="admin">{formatRoleLabel('admin')}</option>
                      </select>
                    </td>
                    <td className="px-4 py-3 text-xs font-medium whitespace-nowrap">
                      {u.active ? (
                        <span className="text-emerald-700">Activa</span>
                      ) : (
                        <span className="text-red-700">Desactivada</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap space-x-2">
                      {u.id !== user.id && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleToggleUserActive(u)}
                            className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                          >
                            {u.active ? 'Desactivar' : 'Activar'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteUser(u)}
                            className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer align-middle"
                            aria-label={`Remover ${u.fullName}`}
                          >
                            <Trash2 className="h-4 w-4 inline" />
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab: Mensagens (Admin only) */}
      {isAdmin && tab === 'mensagens' && (
        <div className="divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white overflow-hidden">
          {messages.length > 0 ? (
            messages.map((m) => (
              <div key={m.id} className="p-5 space-y-1">
                <p className="text-sm font-bold text-slate-900">{m.subject}</p>
                <p className="text-xs text-slate-500">
                  {m.senderName} · {m.senderContact}
                </p>
                <p className="pt-1 text-sm text-slate-700 leading-relaxed">{m.message}</p>
              </div>
            ))
          ) : (
            <p className="p-8 text-sm text-slate-500 text-center">
              Sem mensagens enviadas através da página de Contactos.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
