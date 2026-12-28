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
  notes?: ReadingNoteItem[];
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
  notes?: ReadingNoteItem[];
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

export interface ReadingNoteItem {
  id: number;
  bookId: number;
  bookTitle?: string;
  page: number;
  content: string;
  createdAt: string;
}

export interface ReadingListBookItem {
  itemId: number;
  bookId: number;
  title: string;
  author: string;
  grade: string;
  subject: string;
  coverUrl: string;
  note: string;
}

export interface ReadingListItem {
  id: number;
  teacherId: number;
  teacherName: string;
  title: string;
  grade: string;
  classGroup: string;
  trimester: string;
  subject: string;
  description: string;
  createdAt: string;
  items: ReadingListBookItem[];
}

export interface AnnouncementItem {
  id: number;
  title: string;
  body: string;
  pinned: boolean;
  createdAt: string;
}

export interface CatalogOptionItem {
  id: number;
  kind: 'subject' | 'category';
  name: string;
}

export interface CatalogOptionsResponse {
  subjects: CatalogOptionItem[];
  categories: CatalogOptionItem[];
}

export interface ReadingReportsResponse {
  totalReads: number;
  totalBooks: number;
  bySubject: Array<{ subject: string; reads: number; books: number }>;
  byGrade: Array<{ grade: string; reads: number; books: number }>;
  topBooks: Array<{
    id: number;
    title: string;
    author: string;
    grade: string;
    subject: string;
    category: string;
    readCount: number;
  }>;
}

export interface CsvImportResult {
  created: Array<{
    studentNumber: string;
    fullName: string;
    grade: string;
    tempPassword?: string;
  }>;
  skipped: Array<{
    line: number;
    studentNumber: string;
    reason: string;
  }>;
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

export const TRIMESTERS = ['1.º Trimestre', '2.º Trimestre', '3.º Trimestre'] as const;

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
  'Exames',
  'Fichas de apoio',
  'Romances',
  'Contos',
  'Poesia',
  'Cultura Geral',
] as const;

export const EXAM_CATEGORIES = ['Exames', 'Fichas de apoio'] as const;

export function isExamCategory(category: string): boolean {
  const norm = category.toLowerCase();
  return norm.includes('exame') || norm.includes('ficha');
}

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
