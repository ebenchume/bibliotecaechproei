import { useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  Bookmark,
  BookOpen,
  Check,
  Download,
  HardDriveDownload,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { apiFetch, fetchAuthorizedBlob } from '../lib/api.ts';
import { removeOfflineBook, saveBookOffline } from '../lib/offlineStore.ts';
import { formatBytes, GRADES, SUBJECTS, type BookItem, type User } from '../types.ts';

interface BookDetailPageProps {
  book: BookItem;
  user: User;
  isOfflineReady: boolean;
  onBack: () => void;
  onRead: (bookId: number) => void;
  onRefresh: () => Promise<void>;
  onOfflineChange: () => Promise<void>;
}

export function BookDetailPage({
  book,
  user,
  isOfflineReady,
  onBack,
  onRead,
  onRefresh,
  onOfflineChange,
}: BookDetailPageProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const [savingFavorite, setSavingFavorite] = useState(false);
  const [savingOffline, setSavingOffline] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  // Teacher/Admin recommendation form
  const [showRecForm, setShowRecForm] = useState(false);
  const [recGrade, setRecGrade] = useState(book.grade === 'Todas' ? '10.ª' : book.grade);
  const [recSubject, setRecSubject] = useState(book.subject);
  const [recNote, setRecNote] = useState('');
  const [submittingRec, setSubmittingRec] = useState(false);

  const canRecommend = user.role === 'professor' || user.role === 'admin';

  const handleToggleSaved = async () => {
    setError('');
    setFeedback('');
    setSavingFavorite(true);
    try {
      await apiFetch(`/api/books/${book.id}/progress`, {
        method: 'PUT',
        body: JSON.stringify({ saved: !book.saved }),
      });
      await onRefresh();
      setFeedback(!book.saved ? 'Livro guardado em Meus Livros.' : 'Livro removido de Meus Livros.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao actualizar favoritos.');
    } finally {
      setSavingFavorite(false);
    }
  };

  const handleToggleOffline = async () => {
    setError('');
    setFeedback('');
    setSavingOffline(true);
    try {
      if (isOfflineReady) {
        await removeOfflineBook(book.id);
        await onOfflineChange();
        setFeedback('Cópia offline removida do dispositivo.');
      } else {
        const blob = await fetchAuthorizedBlob(`/api/books/${book.id}/pdf`);
        const buffer = await blob.arrayBuffer();
        await saveBookOffline(book, buffer);
        await onOfflineChange();
        setFeedback('Livro guardado no dispositivo para leitura sem internet.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível guardar para leitura offline.');
    } finally {
      setSavingOffline(false);
    }
  };

  const handleDownloadPdf = async () => {
    if (!book.allowDownload) return;
    setError('');
    setFeedback('');
    setDownloading(true);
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
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível descarregar o ficheiro.');
    } finally {
      setDownloading(false);
    }
  };

  const handleAddRecommendation = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setFeedback('');
    setSubmittingRec(true);
    try {
      await apiFetch('/api/recommendations', {
        method: 'POST',
        body: JSON.stringify({
          bookId: book.id,
          grade: recGrade,
          subject: recSubject,
          note: recNote,
        }),
      });
      setRecNote('');
      setShowRecForm(false);
      await onRefresh();
      setFeedback('Recomendação publicada para os alunos.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao recomendar livro.');
    } finally {
      setSubmittingRec(false);
    }
  };

  const handleDeleteRec = async (recId: number) => {
    setError('');
    try {
      await apiFetch(`/api/recommendations/${recId}`, { method: 'DELETE' });
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao remover recomendação.');
    }
  };

  return (
    <div className="space-y-8">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-2 min-h-[40px] text-sm font-medium text-slate-600 hover:text-blue-700 cursor-pointer"
      >
        <ArrowLeft className="h-4 w-4" />
        Voltar ao catálogo
      </button>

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

      <div className="grid gap-8 lg:grid-cols-12 items-start">
        {/* Book cover */}
        <div className="lg:col-span-4 max-w-xs mx-auto lg:max-w-none w-full">
          <div className="aspect-[3/4] w-full overflow-hidden rounded-2xl border border-slate-200 bg-gradient-to-br from-blue-900 to-blue-600">
            {book.coverUrl && !imgFailed ? (
              <img
                src={book.coverUrl}
                alt={`Capa de ${book.title}`}
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full flex-col justify-between p-6 text-white">
                <BookOpen className="h-10 w-10 text-blue-200" />
                <p className="font-display text-2xl font-bold leading-snug">{book.title}</p>
              </div>
            )}
          </div>
        </div>

        {/* Details & Actions */}
        <div className="lg:col-span-8 space-y-6">
          <div>
            <p className="text-sm text-slate-500">
              <span className="font-semibold text-blue-700">{book.grade} Classe</span>
              <span className="mx-2" aria-hidden="true">·</span>
              <span>{book.subject}</span>
              <span className="mx-2" aria-hidden="true">·</span>
              <span>{book.category}</span>
            </p>
            <h1 className="mt-2 text-2xl sm:text-3xl lg:text-4xl font-extrabold tracking-tight text-slate-900">
              {book.title}
            </h1>
            <p className="mt-1.5 text-lg text-slate-700 font-medium">{book.author}</p>
          </div>

          <p className="text-base leading-relaxed text-slate-700 max-w-2xl">{book.description}</p>

          {/* Key metadata grid */}
          <dl className="grid grid-cols-2 sm:grid-cols-4 gap-4 border-y border-slate-200 py-4 text-sm">
            <div>
              <dt className="text-slate-500">Classe</dt>
              <dd className="mt-0.5 font-semibold text-slate-900">
                {book.grade === 'Todas' ? 'Todas as classes' : `${book.grade} Classe`}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Disciplina</dt>
              <dd className="mt-0.5 font-semibold text-slate-900">{book.subject}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Número de páginas</dt>
              <dd className="mt-0.5 font-semibold text-slate-900 tabular-nums">
                {book.pageCount} páginas
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Tamanho do ficheiro</dt>
              <dd className="mt-0.5 font-semibold text-slate-900 tabular-nums">
                {formatBytes(book.fileSizeBytes)}
              </dd>
            </div>
          </dl>

          {/* Action buttons */}
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => onRead(book.id)}
              className="inline-flex items-center justify-center gap-2 min-h-[48px] rounded-lg bg-blue-700 px-6 text-base font-semibold text-white transition-colors hover:bg-blue-800 cursor-pointer"
            >
              <BookOpen className="h-5 w-5" />
              {book.lastPage > 1 ? `Continuar na pág. ${book.lastPage}` : 'Ler livro'}
            </button>

            <button
              type="button"
              onClick={handleToggleSaved}
              disabled={savingFavorite}
              className={`inline-flex items-center justify-center gap-2 min-h-[48px] rounded-lg border px-5 text-sm font-semibold transition-colors cursor-pointer ${
                book.saved
                  ? 'border-blue-700 bg-blue-50 text-blue-800'
                  : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
              }`}
            >
              <Bookmark className="h-4 w-4" fill={book.saved ? 'currentColor' : 'none'} />
              {book.saved ? 'Guardado' : 'Guardar nos Meus Livros'}
            </button>

            <button
              type="button"
              onClick={handleToggleOffline}
              disabled={savingOffline}
              className={`inline-flex items-center justify-center gap-2 min-h-[48px] rounded-lg border px-5 text-sm font-semibold transition-colors cursor-pointer ${
                isOfflineReady
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                  : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
              }`}
            >
              {isOfflineReady ? (
                <>
                  <Check className="h-4 w-4" />
                  Disponível sem internet
                </>
              ) : (
                <>
                  <HardDriveDownload className="h-4 w-4" />
                  {savingOffline ? 'A guardar...' : 'Guardar sem internet'}
                </>
              )}
            </button>

            {book.allowDownload && (
              <button
                type="button"
                onClick={handleDownloadPdf}
                disabled={downloading}
                className="inline-flex items-center justify-center gap-2 min-h-[48px] rounded-lg border border-slate-300 bg-white px-5 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 cursor-pointer"
              >
                <Download className="h-4 w-4" />
                {downloading ? 'A descarregar...' : 'Descarregar PDF'}
              </button>
            )}
          </div>

          {/* Copyright & Source Attribution */}
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex items-start gap-3">
              <ShieldCheck className="h-5 w-5 text-blue-700 shrink-0 mt-0.5" />
              <div className="text-sm space-y-1">
                <p className="font-semibold text-slate-900">
                  Direitos de autor e fonte · {book.licenseType}
                </p>
                <p className="text-slate-600 leading-relaxed">{book.sourceInfo}</p>
              </div>
            </div>
          </div>

          {/* Teacher Recommendations */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex items-center justify-between gap-4">
              <h2 className="text-base font-bold text-slate-900">Recomendações dos professores</h2>
              {canRecommend && (
                <button
                  type="button"
                  onClick={() => setShowRecForm((prev) => !prev)}
                  className="text-sm font-semibold text-blue-700 hover:underline cursor-pointer"
                >
                  {showRecForm ? 'Cancelar' : 'Recomendar este livro'}
                </button>
              )}
            </div>

            {showRecForm && (
              <form
                onSubmit={handleAddRecommendation}
                className="rounded-lg bg-slate-50 border border-slate-200 p-4 space-y-3"
              >
                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Classe</label>
                    <select
                      value={recGrade}
                      onChange={(e) => setRecGrade(e.target.value)}
                      className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-sm"
                    >
                      {GRADES.map((g) => (
                        <option key={g} value={g}>
                          {g} Classe
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Disciplina
                    </label>
                    <select
                      value={recSubject}
                      onChange={(e) => setRecSubject(e.target.value)}
                      className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-sm"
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
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Nota pedagógica (opcional)
                  </label>
                  <input
                    type="text"
                    value={recNote}
                    onChange={(e) => setRecNote(e.target.value)}
                    placeholder="Ex.: Útil para preparar o trabalho da Unidade 2."
                    className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  />
                </div>
                <button
                  type="submit"
                  disabled={submittingRec}
                  className="min-h-[40px] rounded-lg bg-blue-700 px-4 text-sm font-semibold text-white hover:bg-blue-800 cursor-pointer"
                >
                  {submittingRec ? 'A publicar...' : 'Publicar recomendação'}
                </button>
              </form>
            )}

            {book.recommendations.length > 0 ? (
              <ul className="divide-y divide-slate-100">
                {book.recommendations.map((rec) => (
                  <li key={rec.id} className="py-3 first:pt-0 last:pb-0 flex items-start justify-between gap-3">
                    <div className="text-sm">
                      <p className="font-semibold text-slate-900">
                        {rec.teacherName}{' '}
                        <span className="font-normal text-slate-500">
                          · {rec.grade} · {rec.subject}
                        </span>
                      </p>
                      {rec.note && <p className="mt-0.5 text-slate-600">{rec.note}</p>}
                    </div>
                    {(user.role === 'admin' || user.id === rec.teacherId) && (
                      <button
                        type="button"
                        onClick={() => handleDeleteRec(rec.id)}
                        className="p-2 text-slate-400 hover:text-red-600 cursor-pointer"
                        aria-label="Remover recomendação"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-slate-500">Ainda sem recomendações para este título.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
