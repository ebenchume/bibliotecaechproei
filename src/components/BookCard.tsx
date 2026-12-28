import { useState } from 'react';
import { BookOpen, HardDriveDownload } from 'lucide-react';
import { formatBytes, type BookItem } from '../types.ts';

interface BookCardProps {
  book: BookItem;
  isOfflineReady?: boolean;
  onOpen: (bookId: number) => void;
}

export function BookCard({ book, isOfflineReady = false, onOpen }: BookCardProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const progressPct =
    book.lastPage > 0 && book.pageCount > 0
      ? Math.min(100, Math.round((book.lastPage / book.pageCount) * 100))
      : 0;

  return (
    <article
      onClick={() => onOpen(book.id)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen(book.id);
        }
      }}
      role="button"
      tabIndex={0}
      className="group flex flex-col text-left bg-white rounded-xl border border-slate-200 overflow-hidden transition-colors hover:border-blue-300 focus-visible:outline-2 focus-visible:outline-blue-700 focus-visible:outline-offset-2 cursor-pointer"
    >
      <div className="relative aspect-[3/4] w-full bg-gradient-to-br from-blue-900 via-blue-800 to-blue-600 overflow-hidden">
        {book.coverUrl && !imgFailed ? (
          <img
            src={book.coverUrl}
            alt={`Capa do livro ${book.title}`}
            referrerPolicy="no-referrer"
            loading="lazy"
            onError={() => setImgFailed(true)}
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
          />
        ) : (
          <div className="flex h-full w-full flex-col justify-between p-5 text-white">
            <BookOpen className="h-8 w-8 text-blue-200" />
            <div>
              <p className="text-xs text-blue-200">{book.subject}</p>
              <p className="mt-1 font-display text-lg font-bold leading-snug line-clamp-3">
                {book.title}
              </p>
            </div>
          </div>
        )}
      </div>

      <div className="flex flex-1 flex-col p-4">
        <div className="flex items-center gap-1.5 text-xs text-slate-500 truncate">
          <span className="font-medium text-blue-700">{book.grade}</span>
          <span aria-hidden="true">·</span>
          <span className="truncate">{book.subject}</span>
          <span aria-hidden="true">·</span>
          <span className="truncate">{book.category}</span>
        </div>

        <h3 className="mt-1.5 text-base font-bold leading-snug text-slate-900 line-clamp-2 group-hover:text-blue-800 transition-colors">
          {book.title}
        </h3>
        <p className="mt-1 text-sm text-slate-600 truncate">{book.author}</p>

        <div className="mt-auto pt-3 flex items-center justify-between gap-2 text-xs text-slate-500 tabular-nums border-t border-slate-100">
          <span>
            {book.pageCount} págs · {formatBytes(book.fileSizeBytes)}
          </span>
          {isOfflineReady && (
            <span className="inline-flex items-center gap-1 text-blue-700 font-medium">
              <HardDriveDownload className="h-3.5 w-3.5" />
              Offline
            </span>
          )}
        </div>

        {progressPct > 0 && (
          <div className="mt-2.5">
            <div className="flex items-center justify-between text-[11px] text-slate-600 mb-1 tabular-nums">
              <span>Última pág. {book.lastPage}</span>
              <span>{progressPct}%</span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
              <div
                className="h-full rounded-full bg-blue-700 transition-all"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        )}
      </div>
    </article>
  );
}
