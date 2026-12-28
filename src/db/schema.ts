import {
  boolean,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  studentNumber: text('student_number').notNull().unique(),
  fullName: text('full_name').notNull(),
  role: text('role').notNull().default('aluno'), // 'aluno' | 'professor' | 'admin'
  grade: text('grade'), // '8.ª' .. '12.ª' or null for staff
  passwordHash: text('password_hash').notNull(),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const sessions = pgTable('sessions', {
  id: serial('id').primaryKey(),
  tokenHash: text('token_hash').notNull().unique(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  expiresAt: timestamp('expires_at').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const catalogOptions = pgTable(
  'catalog_options',
  {
    id: serial('id').primaryKey(),
    kind: text('kind').notNull(), // 'subject' | 'category'
    name: text('name').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('catalog_options_kind_name_idx').on(table.kind, table.name)],
);

export const books = pgTable('books', {
  id: serial('id').primaryKey(),
  title: text('title').notNull(),
  author: text('author').notNull(),
  description: text('description').notNull(),
  grade: text('grade').notNull(),
  subject: text('subject').notNull(),
  category: text('category').notNull(),
  keywords: text('keywords').notNull().default(''),
  coverUrl: text('cover_url').notNull().default(''),
  pdfFilename: text('pdf_filename').notNull(),
  pageCount: integer('page_count').notNull().default(1),
  fileSizeBytes: integer('file_size_bytes').notNull().default(0),
  allowDownload: boolean('allow_download').notNull().default(false),
  licenseType: text('license_type').notNull(),
  sourceInfo: text('source_info').notNull(),
  readCount: integer('read_count').notNull().default(0),
  isNew: boolean('is_new').notNull().default(true),
  createdBy: integer('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const recommendations = pgTable('recommendations', {
  id: serial('id').primaryKey(),
  bookId: integer('book_id')
    .references(() => books.id, { onDelete: 'cascade' })
    .notNull(),
  teacherId: integer('teacher_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  grade: text('grade').notNull(),
  subject: text('subject').notNull(),
  note: text('note').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const readingLists = pgTable('reading_lists', {
  id: serial('id').primaryKey(),
  teacherId: integer('teacher_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  grade: text('grade').notNull(),
  classGroup: text('class_group').notNull().default(''), // ex.: "10.ª B"
  trimester: text('trimester').notNull().default('1.º Trimestre'),
  subject: text('subject').notNull().default(''),
  description: text('description').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const readingListItems = pgTable(
  'reading_list_items',
  {
    id: serial('id').primaryKey(),
    listId: integer('list_id')
      .references(() => readingLists.id, { onDelete: 'cascade' })
      .notNull(),
    bookId: integer('book_id')
      .references(() => books.id, { onDelete: 'cascade' })
      .notNull(),
    note: text('note').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('reading_list_items_list_book_idx').on(table.listId, table.bookId)],
);

export const readingProgress = pgTable(
  'reading_progress',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    bookId: integer('book_id')
      .references(() => books.id, { onDelete: 'cascade' })
      .notNull(),
    lastPage: integer('last_page').notNull().default(1),
    saved: boolean('saved').notNull().default(false),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('reading_progress_user_book_idx').on(table.userId, table.bookId)],
);

export const bookmarks = pgTable('bookmarks', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  bookId: integer('book_id')
    .references(() => books.id, { onDelete: 'cascade' })
    .notNull(),
  page: integer('page').notNull(),
  label: text('label').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const readingNotes = pgTable('reading_notes', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  bookId: integer('book_id')
    .references(() => books.id, { onDelete: 'cascade' })
    .notNull(),
  page: integer('page').notNull(),
  content: text('content').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const announcements = pgTable('announcements', {
  id: serial('id').primaryKey(),
  title: text('title').notNull(),
  body: text('body').notNull(),
  pinned: boolean('pinned').notNull().default(false),
  authorId: integer('author_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const bookSuggestions = pgTable('book_suggestions', {
  id: serial('id').primaryKey(),
  teacherId: integer('teacher_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  author: text('author').notNull(),
  grade: text('grade').notNull(),
  subject: text('subject').notNull(),
  sourceNote: text('source_note').notNull(),
  status: text('status').notNull().default('pendente'), // 'pendente' | 'aprovado' | 'recusado'
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const contactMessages = pgTable('contact_messages', {
  id: serial('id').primaryKey(),
  senderName: text('sender_name').notNull(),
  senderContact: text('sender_contact').notNull(),
  subject: text('subject').notNull(),
  message: text('message').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});
