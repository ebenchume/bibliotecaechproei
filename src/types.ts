export type UserRole = 'aluno' | 'professor' | 'admin';

export interface User {
  id: number;
  studentNumber: string;
  fullName: string;
  role: UserRole;
  grade: string | null;
  active: boolean;
  createdAt?: string;
}

export interface Recommendation {
  id: number;
  bookId: number;
  teacherId: number;
  teacherName: string;
  grade: string;
  subject: string;
  note: string;
  createdAt: string;
}

export interface BookmarkItem {
  id: number;
  bookId: number;
  bookTitle?: string;
  page: number;
  label: string;
  createdAt: string;
}

export interface BookItem {
  id: number;
  title: string;
  author: string;
  description: string;
  grade: string;
  subject: string;
  category: string;
  keywords: string;
  coverUrl: string;
  pageCount: number;
  fileSizeBytes: number;
  allowDownload: boolean;
  licenseType: string;
  sourceInfo: string;
  readCount: number;
  isNew: boolean;
  createdAt: string;
  lastPage: number;
  saved: boolean;
  bookmarks?: BookmarkItem[];
  recommendations: Recommendation[];
}

export interface MyLibraryResponse {
  savedBooks: Array<{
    progressId: number;
    lastPage: number;
    saved: boolean;
    updatedAt: string;
    book: {
      id: number;
      title: string;
      author: string;
      grade: string;
      subject: string;
      category: string;
      coverUrl: string;
      pageCount: number;
      fileSizeBytes: number;
      allowDownload: boolean;
    };
  }>;
  history: Array<{
    progressId: number;
    lastPage: number;
    saved: boolean;
    updatedAt: string;
    book: {
      id: number;
      title: string;
      author: string;
      grade: string;
      subject: string;
      category: string;
      coverUrl: string;
      pageCount: number;
      fileSizeBytes: number;
      allowDownload: boolean;
    };
  }>;
  bookmarks: BookmarkItem[];
}

export interface SuggestionItem {
  id: number;
  teacherId: number;
  teacherName: string;
  title: string;
  author: string;
  grade: string;
  subject: string;
  sourceNote: string;
  status: 'pendente' | 'aprovado' | 'recusado';
  createdAt: string;
}

export interface ContactMessageItem {
  id: number;
  senderName: string;
  senderContact: string;
  subject: string;
  message: string;
  createdAt: string;
}

export interface AdminStats {
  totalBooks: number;
  totalUsers: number;
  totalReads: number;
  pendingSuggestions: number;
}

export type PageRoute =
  | 'inicio'
  | 'catalogo'
  | 'livro'
  | 'leitor'
  | 'meus-livros'
  | 'painel'
  | 'contactos';

export const GRADES = ['8.ª', '9.ª', '10.ª', '11.ª', '12.ª'] as const;

export const SUBJECTS = [
  'Português',
  'Matemática',
  'Física',
  'Química',
  'Biologia',
  'História',
  'Geografia',
  'Inglês',
  'TIC',
  'Educação Visual',
] as const;

export const CATEGORIES = [
  'Manuais',
  'Romances',
  'Contos',
  'Poesia',
  'Cultura Geral',
] as const;

export const DAILY_READING_CATEGORIES = [
  'Romances',
  'Contos',
  'Poesia',
  'Cultura Geral',
] as const;

export function isDailyReadingCategory(category: string): boolean {
  return (DAILY_READING_CATEGORIES as readonly string[]).includes(category);
}

export const LICENSE_TYPES = [
  'Domínio público',
  'Licença aberta (CC)',
  'Autorizado pelo autor/editora',
] as const;

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatRoleLabel(role: UserRole): string {
  if (role === 'admin') return 'Administrador';
  if (role === 'professor') return 'Professor';
  return 'Aluno';
}
