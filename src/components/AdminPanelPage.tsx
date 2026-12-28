import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertTriangle,
  Copy,
  Download,
  Image as ImageIcon,
  KeyRound,
  Megaphone,
  Pencil,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import {
  CATEGORIES,
  formatBytes,
  formatRoleLabel,
  GRADES,
  LICENSE_TYPES,
  SUBJECTS,
  TRIMESTERS,
  type AdminStats,
  type AnnouncementItem,
  type BookItem,
  type CatalogOptionItem,
  type ContactMessageItem,
  type CsvImportResult,
  type ReadingListItem,
  type ReadingReportsResponse,
  type SuggestionItem,
  type User,
  type UserRole,
} from '../types.ts';

interface AdminPanelPageProps {
  user: User;
  books: BookItem[];
  subjectOptions?: CatalogOptionItem[];
  categoryOptions?: CatalogOptionItem[];
  announcements?: AnnouncementItem[];
  readingLists?: ReadingListItem[];
  onRefreshBooks: () => Promise<void>;
  onRefreshMeta?: () => Promise<void>;
}

type PanelTab =
  | 'livros'
  | 'listas'
  | 'relatorios'
  | 'sugestoes'
  | 'utilizadores'
  | 'avisos'
  | 'disciplinas'
  | 'mensagens';

const HEAVY_PDF_BYTES = 3 * 1024 * 1024; // 3 MB

async function resizeCoverImage(file: File): Promise<File> {
  return new Promise((resolve) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const maxWidth = 480;
      const scale = img.width > maxWidth ? maxWidth / img.width : 1;
      const targetWidth = Math.max(1, Math.round(img.width * scale));
      const targetHeight = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = targetWidth;
      canvas.height = targetHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(file);
        return;
      }
      ctx.drawImage(img, 0, 0, targetWidth, targetHeight);
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            resolve(file);
            return;
          }
          const safeBase = file.name.replace(/\.[^.]+$/, '') || 'capa';
          resolve(new File([blob], `${safeBase}.jpg`, { type: 'image/jpeg' }));
        },
        'image/jpeg',
        0.8,
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(file);
    };
    img.src = objectUrl;
  });
}

export function AdminPanelPage({
  user,
  books,
  subjectOptions = [],
  categoryOptions = [],
  announcements = [],
  readingLists = [],
  onRefreshBooks,
  onRefreshMeta,
}: AdminPanelPageProps) {
  const isAdmin = user.role === 'admin';
  const [tab, setTab] = useState<PanelTab>(isAdmin ? 'livros' : 'listas');

  const subjectNames =
    subjectOptions.length > 0 ? subjectOptions.map((s) => s.name) : [...SUBJECTS];
  const categoryNames =
    categoryOptions.length > 0 ? categoryOptions.map((c) => c.name) : [...CATEGORIES];

  const [stats, setStats] = useState<AdminStats | null>(null);
  const [usersList, setUsersList] = useState<User[]>([]);
  const [suggestions, setSuggestions] = useState<SuggestionItem[]>([]);
  const [messages, setMessages] = useState<ContactMessageItem[]>([]);
  const [reports, setReports] = useState<ReadingReportsResponse | null>(null);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  // Book add/edit form
  const [editingBookId, setEditingBookId] = useState<number | null>(null);
  const [bookTitle, setBookTitle] = useState('');
  const [bookAuthor, setBookAuthor] = useState('');
  const [bookDescription, setBookDescription] = useState('');
  const [bookGrade, setBookGrade] = useState('10.ª');
  const [bookSubject, setBookSubject] = useState(subjectNames[0] || 'Português');
  const [bookCategory, setBookCategory] = useState(categoryNames[0] || 'Manuais');
  const [bookKeywords, setBookKeywords] = useState('');
  const [bookCoverUrl, setBookCoverUrl] = useState('');
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [coverPreview, setCoverPreview] = useState('');
  const [bookLicense, setBookLicense] = useState<string>(LICENSE_TYPES[1]);
  const [bookSource, setBookSource] = useState('');
  const [bookAllowDownload, setBookAllowDownload] = useState(false);
  const [bookIsNew, setBookIsNew] = useState(true);
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [savingBook, setSavingBook] = useState(false);

  // Reading lists (Professor & Admin)
  const [listTitle, setListTitle] = useState('');
  const [listGrade, setListGrade] = useState('10.ª');
  const [listClassGroup, setListClassGroup] = useState('');
  const [listTrimester, setListTrimester] = useState<string>(TRIMESTERS[0]);
  const [listSubject, setListSubject] = useState(subjectNames[0] || 'Português');
  const [listDescription, setListDescription] = useState('');
  const [savingList, setSavingList] = useState(false);
  const [selectedBookToAdd, setSelectedBookToAdd] = useState<Record<number, string>>({});

  // Teacher suggestion form
  const [sugTitle, setSugTitle] = useState('');
  const [sugAuthor, setSugAuthor] = useState('');
  const [sugGrade, setSugGrade] = useState('10.ª');
  const [sugSubject, setSugSubject] = useState(subjectNames[0] || 'Português');
  const [sugSource, setSugSource] = useState('');
  const [savingSug, setSavingSug] = useState(false);

  // Admin create user form
  const [newUserNumber, setNewUserNumber] = useState('');
  const [newUserName, setNewUserName] = useState('');
  const [newUserRole, setNewUserRole] = useState<UserRole>('aluno');
  const [newUserGrade, setNewUserGrade] = useState('10.ª');
  const [newUserPassword, setNewUserPassword] = useState('');
  const [savingUser, setSavingUser] = useState(false);

  // Quick password reset banner
  const [resetResult, setResetResult] = useState<{
    studentNumber: string;
    fullName: string;
    tempPassword: string;
  } | null>(null);

  // CSV bulk student import
  const [csvText, setCsvText] = useState('');
  const [importingCsv, setImportingCsv] = useState(false);
  const [csvResult, setCsvResult] = useState<CsvImportResult | null>(null);

  // Library announcements (Admin)
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [annPinned, setAnnPinned] = useState(false);
  const [savingAnn, setSavingAnn] = useState(false);

  // Editable catalog options (Admin)
  const [newSubjectName, setNewSubjectName] = useState('');
  const [newCategoryName, setNewCategoryName] = useState('');
  const [savingOption, setSavingOption] = useState(false);

  useEffect(() => {
    return () => {
      if (coverPreview.startsWith('blob:')) {
        URL.revokeObjectURL(coverPreview);
      }
    };
  }, [coverPreview]);

  const loadData = async () => {
    try {
      const [sugRes, repRes] = await Promise.all([
        apiFetch<{ suggestions: SuggestionItem[] }>('/api/suggestions'),
        apiFetch<ReadingReportsResponse>('/api/admin/reports'),
      ]);
      setSuggestions(sugRes.suggestions);
      setReports(repRes);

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

  const refreshAllMeta = async () => {
    if (onRefreshMeta) await onRefreshMeta();
    await loadData();
  };

  const resetBookForm = () => {
    setEditingBookId(null);
    setBookTitle('');
    setBookAuthor('');
    setBookDescription('');
    setBookGrade('10.ª');
    setBookSubject(subjectNames[0] || 'Português');
    setBookCategory(categoryNames[0] || 'Manuais');
    setBookKeywords('');
    setBookCoverUrl('');
    setCoverFile(null);
    if (coverPreview.startsWith('blob:')) URL.revokeObjectURL(coverPreview);
    setCoverPreview('');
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
    setCoverFile(null);
    if (coverPreview.startsWith('blob:')) URL.revokeObjectURL(coverPreview);
    setCoverPreview(b.coverUrl);
    setBookLicense(b.licenseType);
    setBookSource(b.sourceInfo);
    setBookAllowDownload(b.allowDownload);
    setBookIsNew(b.isNew);
    setPdfFile(null);
    setTab('livros');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleCoverFileSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    const resized = await resizeCoverImage(file);
    if (coverPreview.startsWith('blob:')) URL.revokeObjectURL(coverPreview);
    setCoverFile(resized);
    setCoverPreview(URL.createObjectURL(resized));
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
      if (coverFile) {
        formData.append('cover', coverFile);
      }

      if (editingBookId) {
        const res = await apiFetch<{ savedBytes?: number }>(`/api/admin/books/${editingBookId}`, {
          method: 'PUT',
          body: formData,
        });
        const savedNote =
          res.savedBytes && res.savedBytes > 0
            ? ` PDF optimizado (${formatBytes(res.savedBytes)} poupados).`
            : '';
        setFeedback(`Livro actualizado com sucesso.${savedNote}`);
      } else {
        const res = await apiFetch<{ savedBytes?: number }>('/api/admin/books', {
          method: 'POST',
          body: formData,
        });
        const savedNote =
          res.savedBytes && res.savedBytes > 0
            ? ` PDF optimizado automaticamente (${formatBytes(res.savedBytes)} poupados).`
            : '';
        setFeedback(`Novo livro publicado no catálogo.${savedNote}`);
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
      await refreshAllMeta();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao remover o livro.');
    }
  };

  // Reading lists handlers
  const handleCreateReadingList = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setFeedback('');
    setSavingList(true);
    try {
      await apiFetch('/api/reading-lists', {
        method: 'POST',
        body: JSON.stringify({
          title: listTitle,
          grade: listGrade,
          classGroup: listClassGroup,
          trimester: listTrimester,
          subject: listSubject,
          description: listDescription,
        }),
      });
      setListTitle('');
      setListClassGroup('');
      setListDescription('');
      setFeedback('Lista de leitura criada com sucesso.');
      await refreshAllMeta();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao criar lista de leitura.');
    } finally {
      setSavingList(false);
    }
  };

  const handleDeleteReadingList = async (id: number) => {
    setError('');
    try {
      await apiFetch(`/api/reading-lists/${id}`, { method: 'DELETE' });
      await refreshAllMeta();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao remover lista.');
    }
  };

  const handleAddBookToList = async (listId: number) => {
    const bookId = Number(selectedBookToAdd[listId] || 0);
    if (!bookId) return;
    setError('');
    try {
      await apiFetch(`/api/reading-lists/${listId}/items`, {
        method: 'POST',
        body: JSON.stringify({ bookId }),
      });
      setSelectedBookToAdd((prev) => ({ ...prev, [listId]: '' }));
      await refreshAllMeta();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao adicionar livro à lista.');
    }
  };

  const handleRemoveBookFromList = async (listId: number, bookId: number) => {
    setError('');
    try {
      await apiFetch(`/api/reading-lists/${listId}/items/${bookId}`, {
        method: 'DELETE',
      });
      await refreshAllMeta();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao remover livro da lista.');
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

  const handleResetPassword = async (target: User) => {
    setError('');
    setFeedback('');
    try {
      const res = await apiFetch<{
        studentNumber: string;
        fullName: string;
        tempPassword: string;
      }>(`/api/admin/users/${target.id}/reset-password`, { method: 'POST' });
      setResetResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao redefinir palavra-passe.');
    }
  };

  const handleCopyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setFeedback('Palavra-passe temporária copiada.');
    } catch {
      // ignore if clipboard blocked
    }
  };

  const handleCsvFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setCsvText(text);
  };

  const handleDownloadCsvTemplate = () => {
    const sample =
      'numero_estudante;nome_completo;classe;palavra_passe_opcional\n2026001;Amélia Mucavele;10.ª;\n2026002;Carlos Matsinhe;12.ª;Escola2026\n';
    const blob = new Blob([sample], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'modelo_alunos_echpro.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleImportCsv = async (e: FormEvent) => {
    e.preventDefault();
    if (!csvText.trim()) return;
    setError('');
    setFeedback('');
    setCsvResult(null);
    setImportingCsv(true);
    try {
      const res = await apiFetch<CsvImportResult>('/api/admin/users/import-csv', {
        method: 'POST',
        body: JSON.stringify({ csv: csvText }),
      });
      setCsvResult(res);
      setFeedback(
        `${res.created.length} conta(s) importada(s), ${res.skipped.length} linha(s) ignorada(s).`,
      );
      if (res.created.length > 0) {
        setCsvText('');
        await loadData();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao importar CSV.');
    } finally {
      setImportingCsv(false);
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

  // Announcements handlers
  const handleCreateAnnouncement = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setFeedback('');
    setSavingAnn(true);
    try {
      await apiFetch('/api/admin/announcements', {
        method: 'POST',
        body: JSON.stringify({ title: annTitle, body: annBody, pinned: annPinned }),
      });
      setAnnTitle('');
      setAnnBody('');
      setAnnPinned(false);
      setFeedback('Aviso publicado na página inicial.');
      await refreshAllMeta();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao publicar aviso.');
    } finally {
      setSavingAnn(false);
    }
  };

  const handleDeleteAnnouncement = async (id: number) => {
    setError('');
    try {
      await apiFetch(`/api/admin/announcements/${id}`, { method: 'DELETE' });
      await refreshAllMeta();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao remover aviso.');
    }
  };

  // Catalog options handlers
  const handleAddOption = async (kind: 'subject' | 'category', rawName: string) => {
    const name = rawName.trim();
    if (name.length < 2) return;
    setError('');
    setFeedback('');
    setSavingOption(true);
    try {
      await apiFetch('/api/admin/catalog-options', {
        method: 'POST',
        body: JSON.stringify({ kind, name }),
      });
      if (kind === 'subject') setNewSubjectName('');
      else setNewCategoryName('');
      setFeedback(
        kind === 'subject' ? `Disciplina "${name}" adicionada.` : `Categoria "${name}" adicionada.`,
      );
      await refreshAllMeta();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao adicionar opção.');
    } finally {
      setSavingOption(false);
    }
  };

  const handleDeleteOption = async (id: number) => {
    setError('');
    try {
      await apiFetch(`/api/admin/catalog-options/${id}`, { method: 'DELETE' });
      await refreshAllMeta();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao remover opção.');
    }
  };

  const maxSubjectReads = Math.max(1, ...(reports?.bySubject.map((s) => s.reads) ?? [1]));
  const maxGradeReads = Math.max(1, ...(reports?.byGrade.map((g) => g.reads) ?? [1]));

  const tabButtonClass = (active: boolean) =>
    `min-h-[40px] rounded-lg px-3.5 text-sm font-medium whitespace-nowrap cursor-pointer ${
      active ? 'bg-white text-blue-800 shadow-sm' : 'text-slate-600 hover:text-slate-900'
    }`;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900">
          {isAdmin ? 'Painel do Administrador' : 'Área do Professor'}
        </h1>
        <p className="mt-1 text-base text-slate-600">
          {isAdmin
            ? 'Gira livros, listas de leitura, relatórios, contas, avisos e disciplinas da escola.'
            : 'Organize listas de leitura por turma e trimestre, consulte relatórios e sugira novos títulos.'}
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
            className={tabButtonClass(tab === 'livros')}
          >
            Livros ({books.length})
          </button>
        )}
        <button
          type="button"
          onClick={() => setTab('listas')}
          className={tabButtonClass(tab === 'listas')}
        >
          Listas ({readingLists.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('relatorios')}
          className={tabButtonClass(tab === 'relatorios')}
        >
          Relatórios
        </button>
        <button
          type="button"
          onClick={() => setTab('sugestoes')}
          className={tabButtonClass(tab === 'sugestoes')}
        >
          Sugestões ({suggestions.length})
        </button>
        {isAdmin && (
          <>
            <button
              type="button"
              onClick={() => setTab('utilizadores')}
              className={tabButtonClass(tab === 'utilizadores')}
            >
              Contas ({usersList.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('avisos')}
              className={tabButtonClass(tab === 'avisos')}
            >
              Avisos ({announcements.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('disciplinas')}
              className={tabButtonClass(tab === 'disciplinas')}
            >
              Disciplinas
            </button>
            <button
              type="button"
              onClick={() => setTab('mensagens')}
              className={tabButtonClass(tab === 'mensagens')}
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
                  {subjectNames.map((s) => (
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
                  {categoryNames.map((c) => (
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
              <div className="space-y-2">
                <label className="block text-sm font-medium text-slate-700">
                  Ficheiro PDF {editingBookId ? '(opcional ao editar)' : '(obrigatório, máx. 15 MB)'}
                </label>
                <input
                  type="file"
                  accept="application/pdf,.pdf"
                  onChange={(e) => setPdfFile(e.target.files?.[0] ?? null)}
                  className="w-full rounded-lg border border-slate-300 p-2 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-blue-50 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-blue-700"
                />
                {pdfFile && (
                  <p className="text-xs text-slate-600 tabular-nums">
                    Tamanho seleccionado: <strong>{formatBytes(pdfFile.size)}</strong>
                  </p>
                )}
                {pdfFile && pdfFile.size > HEAVY_PDF_BYTES && (
                  <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
                    <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-700" />
                    <p>
                      Este PDF é pesado ({formatBytes(pdfFile.size)}). O servidor tentará optimizá-lo
                      automaticamente ao guardar, mas recomendamos comprimir imagens antes do envio
                      para poupar dados móveis aos alunos.
                    </p>
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <label className="block text-sm font-medium text-slate-700">
                  Capa do livro (enviar ficheiro ou indicar URL)
                </label>
                <div className="flex items-start gap-3">
                  {coverPreview ? (
                    <img
                      src={coverPreview}
                      alt="Pré-visualização da capa"
                      className="h-20 w-15 shrink-0 rounded-md object-cover border border-slate-200 bg-blue-900"
                    />
                  ) : (
                    <div className="h-20 w-15 shrink-0 rounded-md border border-dashed border-slate-300 bg-slate-50 flex items-center justify-center text-slate-400">
                      <ImageIcon className="h-5 w-5" />
                    </div>
                  )}
                  <div className="flex-1 space-y-2 min-w-0">
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handleCoverFileSelected}
                      className="w-full rounded-lg border border-slate-300 p-1.5 text-xs file:mr-2 file:rounded file:border-0 file:bg-blue-50 file:px-2.5 file:py-1 file:text-xs file:font-semibold file:text-blue-700"
                    />
                    <input
                      type="text"
                      value={bookCoverUrl}
                      onChange={(e) => {
                        setBookCoverUrl(e.target.value);
                        if (!coverFile) setCoverPreview(e.target.value);
                      }}
                      placeholder="Ou cole o URL da capa (https://...)"
                      className="w-full min-h-[38px] rounded-lg border border-slate-300 px-3 text-xs"
                    />
                    {coverFile && (
                      <p className="text-[11px] text-emerald-700 tabular-nums">
                        Imagem redimensionada automaticamente ({formatBytes(coverFile.size)}).
                      </p>
                    )}
                  </div>
                </div>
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
                      <p className="text-xs text-slate-500">
                        {b.author} · {b.category} · {b.licenseType}
                      </p>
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

      {/* Tab: Listas de leitura (Professor & Admin) */}
      {tab === 'listas' && (
        <div className="space-y-6">
          <form
            onSubmit={handleCreateReadingList}
            className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4"
          >
            <h2 className="text-lg font-bold text-slate-900">
              Criar lista de leitura por trimestre e turma
            </h2>
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Título da lista
                </label>
                <input
                  type="text"
                  required
                  value={listTitle}
                  onChange={(e) => setListTitle(e.target.value)}
                  placeholder="Ex.: Leituras do 1.º Trimestre – 10.ª B"
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Turma (opcional)
                </label>
                <input
                  type="text"
                  value={listClassGroup}
                  onChange={(e) => setListClassGroup(e.target.value)}
                  placeholder="Ex.: 10.ª B, Turma Única"
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>
            </div>
            <div className="grid sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Trimestre</label>
                <select
                  value={listTrimester}
                  onChange={(e) => setListTrimester(e.target.value)}
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm"
                >
                  {TRIMESTERS.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Classe</label>
                <select
                  value={listGrade}
                  onChange={(e) => setListGrade(e.target.value)}
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm"
                >
                  {GRADES.map((g) => (
                    <option key={g} value={g}>
                      {g} Classe
                    </option>
                  ))}
                  <option value="Todas">Todas</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Disciplina</label>
                <select
                  value={listSubject}
                  onChange={(e) => setListSubject(e.target.value)}
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm"
                >
                  {subjectNames.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Orientações para os alunos (opcional)
              </label>
              <textarea
                rows={2}
                value={listDescription}
                onChange={(e) => setListDescription(e.target.value)}
                placeholder="Ex.: Ler os capítulos 1 e 2 antes do primeiro teste."
                className="w-full rounded-lg border border-slate-300 p-3 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={savingList}
              className="inline-flex items-center gap-2 min-h-[44px] rounded-lg bg-blue-700 px-5 text-sm font-semibold text-white hover:bg-blue-800 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              {savingList ? 'A criar…' : 'Criar lista'}
            </button>
          </form>

          {readingLists.length > 0 ? (
            <div className="space-y-4">
              {readingLists.map((list) => {
                const canEdit = isAdmin || list.teacherId === user.id;
                return (
                  <div
                    key={list.id}
                    className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h3 className="text-base font-bold text-slate-900">{list.title}</h3>
                        <p className="text-xs text-slate-600 mt-0.5">
                          {list.trimester} · {list.grade} Classe
                          {list.classGroup ? ` (${list.classGroup})` : ''}
                          {list.subject ? ` · ${list.subject}` : ''} · Prof. {list.teacherName}
                        </p>
                        {list.description && (
                          <p className="mt-1 text-sm text-slate-700">{list.description}</p>
                        )}
                      </div>
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => handleDeleteReadingList(list.id)}
                          className="p-2 text-slate-400 hover:text-red-600 cursor-pointer"
                          aria-label={`Remover lista ${list.title}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>

                    {list.items.length > 0 ? (
                      <ul className="divide-y divide-slate-100 rounded-xl border border-slate-100 bg-slate-50/50">
                        {list.items.map((item) => (
                          <li
                            key={item.itemId}
                            className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-sm"
                          >
                            <div className="min-w-0">
                              <p className="font-medium text-slate-900 truncate">{item.title}</p>
                              <p className="text-xs text-slate-500">
                                {item.author} · {item.grade} · {item.subject}
                              </p>
                            </div>
                            {canEdit && (
                              <button
                                type="button"
                                onClick={() => handleRemoveBookFromList(list.id, item.bookId)}
                                className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer shrink-0"
                                aria-label={`Remover ${item.title} da lista`}
                              >
                                <X className="h-4 w-4" />
                              </button>
                            )}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-xs text-slate-500">Nenhum livro adicionado ainda.</p>
                    )}

                    {canEdit && (
                      <div className="flex flex-col sm:flex-row gap-2">
                        <select
                          value={selectedBookToAdd[list.id] ?? ''}
                          onChange={(e) =>
                            setSelectedBookToAdd((prev) => ({
                              ...prev,
                              [list.id]: e.target.value,
                            }))
                          }
                          className="flex-1 min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-sm"
                        >
                          <option value="">Seleccionar livro do catálogo…</option>
                          {books.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.title} ({b.grade} · {b.subject})
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => handleAddBookToList(list.id)}
                          disabled={!selectedBookToAdd[list.id]}
                          className="min-h-[42px] rounded-lg bg-blue-700 px-4 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-40 cursor-pointer whitespace-nowrap"
                        >
                          Adicionar livro
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
              Ainda não foram criadas listas de leitura.
            </div>
          )}
        </div>
      )}

      {/* Tab: Relatórios simples de leitura (Professor & Admin) */}
      {tab === 'relatorios' && (
        <div className="space-y-6">
          {!reports ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
              A carregar relatório de leitura…
            </div>
          ) : (
            <>
              <div className="grid sm:grid-cols-2 gap-4">
                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <p className="text-xs text-slate-500">Total de leituras registadas</p>
                  <p className="mt-1 font-display text-3xl font-bold text-slate-900 tabular-nums">
                    {reports.totalReads}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <p className="text-xs text-slate-500">Títulos no catálogo</p>
                  <p className="mt-1 font-display text-3xl font-bold text-blue-700 tabular-nums">
                    {reports.totalBooks}
                  </p>
                </div>
              </div>

              <div className="grid lg:grid-cols-2 gap-6">
                <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
                  <h2 className="text-base font-bold text-slate-900">Leituras por disciplina</h2>
                  <div className="space-y-3">
                    {reports.bySubject.map((row) => (
                      <div key={row.subject} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium text-slate-800">
                            {row.subject}{' '}
                            <span className="text-slate-400">({row.books} títulos)</span>
                          </span>
                          <span className="font-semibold text-slate-900 tabular-nums">
                            {row.reads} leituras
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-blue-700"
                            style={{ width: `${Math.max(4, Math.round((row.reads / maxSubjectReads) * 100))}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
                  <h2 className="text-base font-bold text-slate-900">Leituras por classe</h2>
                  <div className="space-y-3">
                    {reports.byGrade.map((row) => (
                      <div key={row.grade} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium text-slate-800">
                            {row.grade === 'Todas' ? 'Todas as classes' : `${row.grade} Classe`}{' '}
                            <span className="text-slate-400">({row.books} títulos)</span>
                          </span>
                          <span className="font-semibold text-slate-900 tabular-nums">
                            {row.reads} leituras
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-sky-600"
                            style={{ width: `${Math.max(4, Math.round((row.reads / maxGradeReads) * 100))}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white overflow-x-auto">
                <div className="px-5 py-4 border-b border-slate-100">
                  <h2 className="text-base font-bold text-slate-900">Livros mais procurados</h2>
                </div>
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600">
                    <tr>
                      <th className="px-5 py-3 font-semibold">Título</th>
                      <th className="px-4 py-3 font-semibold">Classe / Disciplina</th>
                      <th className="px-4 py-3 font-semibold">Categoria</th>
                      <th className="px-5 py-3 font-semibold text-right">Leituras</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {reports.topBooks.map((b) => (
                      <tr key={b.id}>
                        <td className="px-5 py-3">
                          <p className="font-semibold text-slate-900">{b.title}</p>
                          <p className="text-xs text-slate-500">{b.author}</p>
                        </td>
                        <td className="px-4 py-3 text-slate-700 whitespace-nowrap">
                          {b.grade} · {b.subject}
                        </td>
                        <td className="px-4 py-3 text-slate-600 whitespace-nowrap">{b.category}</td>
                        <td className="px-5 py-3 text-right font-bold text-blue-800 tabular-nums">
                          {b.readCount}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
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
                  {subjectNames.map((s) => (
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
          {resetResult && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="text-sm text-amber-950">
                <p className="font-semibold">
                  Palavra-passe temporária gerada para {resetResult.fullName} (
                  {resetResult.studentNumber}):
                </p>
                <p className="mt-1 font-mono text-base font-bold tracking-wider">
                  {resetResult.tempPassword}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleCopyText(resetResult.tempPassword)}
                  className="inline-flex items-center gap-1.5 min-h-[38px] rounded-lg bg-amber-900 px-3.5 text-xs font-semibold text-white hover:bg-amber-800 cursor-pointer"
                >
                  <Copy className="h-3.5 w-3.5" />
                  Copiar
                </button>
                <button
                  type="button"
                  onClick={() => setResetResult(null)}
                  className="p-2 text-amber-800 hover:text-amber-950 cursor-pointer"
                  aria-label="Fechar aviso"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {/* Create single user */}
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

          {/* Bulk CSV import */}
          <form
            onSubmit={handleImportCsv}
            className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  Importar alunos por ficheiro (CSV)
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  Colunas: <code>numero_estudante;nome_completo;classe;palavra_passe_opcional</code>.
                  Se omitir a palavra-passe, será gerada uma automaticamente.
                </p>
              </div>
              <button
                type="button"
                onClick={handleDownloadCsvTemplate}
                className="inline-flex items-center gap-1.5 min-h-[38px] rounded-lg border border-slate-300 px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                Descarregar modelo CSV
              </button>
            </div>

            <input
              type="file"
              accept=".csv,text/csv"
              onChange={handleCsvFileChange}
              className="w-full rounded-lg border border-slate-300 p-2 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-blue-50 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-blue-700"
            />
            <textarea
              rows={4}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              placeholder={'2026001;Amélia Mucavele;10.ª;\n2026002;Carlos Matsinhe;12.ª;Escola2026'}
              className="w-full rounded-lg border border-slate-300 p-3 text-xs font-mono"
            />
            <button
              type="submit"
              disabled={importingCsv || !csvText.trim()}
              className="inline-flex items-center gap-2 min-h-[44px] rounded-lg bg-blue-700 px-5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-40 cursor-pointer"
            >
              <Upload className="h-4 w-4" />
              {importingCsv ? 'A importar…' : 'Importar alunos'}
            </button>

            {csvResult && (
              <div className="space-y-3 pt-2">
                {csvResult.created.length > 0 && (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 space-y-2">
                    <p className="text-xs font-bold text-emerald-900">
                      Contas criadas ({csvResult.created.length}) — guarde as palavras-passe temporárias:
                    </p>
                    <ul className="space-y-1 text-xs font-mono text-emerald-950 max-h-48 overflow-y-auto">
                      {csvResult.created.map((c) => (
                        <li key={c.studentNumber}>
                          {c.studentNumber} · {c.fullName} ({c.grade})
                          {c.tempPassword ? ` · Senha: ${c.tempPassword}` : ' · Senha definida no CSV'}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {csvResult.skipped.length > 0 && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 space-y-1">
                    <p className="text-xs font-bold text-amber-900">
                      Linhas ignoradas ({csvResult.skipped.length}):
                    </p>
                    <ul className="space-y-0.5 text-xs text-amber-900 max-h-36 overflow-y-auto">
                      {csvResult.skipped.map((s) => (
                        <li key={`${s.line}-${s.studentNumber}`}>
                          Linha {s.line} ({s.studentNumber || 'sem nº'}): {s.reason}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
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
                      <button
                        type="button"
                        onClick={() => handleResetPassword(u)}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700 hover:text-blue-700 cursor-pointer"
                        title="Gerar palavra-passe temporária"
                      >
                        <KeyRound className="h-3.5 w-3.5" />
                        <span>Redefinir senha</span>
                      </button>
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

      {/* Tab: Avisos da biblioteca (Admin only) */}
      {isAdmin && tab === 'avisos' && (
        <div className="space-y-6">
          <form
            onSubmit={handleCreateAnnouncement}
            className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4"
          >
            <h2 className="text-lg font-bold text-slate-900">Publicar aviso na página inicial</h2>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Título</label>
              <input
                type="text"
                required
                value={annTitle}
                onChange={(e) => setAnnTitle(e.target.value)}
                placeholder="Ex.: Chegaram novos manuais de Física da 12.ª classe"
                className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Mensagem</label>
              <textarea
                rows={3}
                required
                value={annBody}
                onChange={(e) => setAnnBody(e.target.value)}
                placeholder="Escreva um comunicado curto para alunos e professores..."
                className="w-full rounded-lg border border-slate-300 p-3 text-sm"
              />
            </div>
            <label className="inline-flex items-center gap-2 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={annPinned}
                onChange={(e) => setAnnPinned(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-blue-700"
              />
              <span>Fixar no topo dos avisos</span>
            </label>
            <div>
              <button
                type="submit"
                disabled={savingAnn}
                className="inline-flex items-center gap-2 min-h-[44px] rounded-lg bg-blue-700 px-5 text-sm font-semibold text-white hover:bg-blue-800 cursor-pointer"
              >
                <Megaphone className="h-4 w-4" />
                {savingAnn ? 'A publicar…' : 'Publicar aviso'}
              </button>
            </div>
          </form>

          <div className="divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white overflow-hidden">
            {announcements.length > 0 ? (
              announcements.map((a) => (
                <div key={a.id} className="p-5 flex items-start justify-between gap-4">
                  <div>
                    <p className="text-sm font-bold text-slate-900">
                      {a.title}
                      {a.pinned && (
                        <span className="ml-2 text-xs font-medium text-blue-700">· Destaque</span>
                      )}
                    </p>
                    <p className="mt-1 text-sm text-slate-700 leading-relaxed">{a.body}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteAnnouncement(a.id)}
                    className="p-2 text-slate-400 hover:text-red-600 cursor-pointer shrink-0"
                    aria-label={`Remover aviso ${a.title}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))
            ) : (
              <p className="p-8 text-sm text-slate-500 text-center">
                Ainda não existem avisos publicados.
              </p>
            )}
          </div>
        </div>
      )}

      {/* Tab: Disciplinas e categorias editáveis (Admin only) */}
      {isAdmin && tab === 'disciplinas' && (
        <div className="grid md:grid-cols-2 gap-6">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
            <h2 className="text-base font-bold text-slate-900">Disciplinas</h2>
            <div className="flex gap-2">
              <input
                type="text"
                value={newSubjectName}
                onChange={(e) => setNewSubjectName(e.target.value)}
                placeholder="Ex.: Filosofia, Agro-Pecuária"
                className="flex-1 min-h-[42px] rounded-lg border border-slate-300 px-3 text-sm"
              />
              <button
                type="button"
                disabled={savingOption || newSubjectName.trim().length < 2}
                onClick={() => handleAddOption('subject', newSubjectName)}
                className="min-h-[42px] rounded-lg bg-blue-700 px-4 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-40 cursor-pointer"
              >
                Adicionar
              </button>
            </div>
            <ul className="divide-y divide-slate-100">
              {subjectOptions.map((opt) => (
                <li key={opt.id} className="py-2.5 flex items-center justify-between text-sm">
                  <span className="text-slate-800">{opt.name}</span>
                  <button
                    type="button"
                    onClick={() => handleDeleteOption(opt.id)}
                    className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                    aria-label={`Remover disciplina ${opt.name}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
            <h2 className="text-base font-bold text-slate-900">Categorias</h2>
            <div className="flex gap-2">
              <input
                type="text"
                value={newCategoryName}
                onChange={(e) => setNewCategoryName(e.target.value)}
                placeholder="Ex.: Atlas, Guias de Estudo"
                className="flex-1 min-h-[42px] rounded-lg border border-slate-300 px-3 text-sm"
              />
              <button
                type="button"
                disabled={savingOption || newCategoryName.trim().length < 2}
                onClick={() => handleAddOption('category', newCategoryName)}
                className="min-h-[42px] rounded-lg bg-blue-700 px-4 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-40 cursor-pointer"
              >
                Adicionar
              </button>
            </div>
            <ul className="divide-y divide-slate-100">
              {categoryOptions.map((opt) => (
                <li key={opt.id} className="py-2.5 flex items-center justify-between text-sm">
                  <span className="text-slate-800">{opt.name}</span>
                  <button
                    type="button"
                    onClick={() => handleDeleteOption(opt.id)}
                    className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                    aria-label={`Remover categoria ${opt.name}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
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
