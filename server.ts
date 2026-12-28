import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type Request, type Response } from 'express';
import multer from 'multer';
import { PDFDocument } from 'pdf-lib';
import { and, count, desc, eq, sql } from 'drizzle-orm';
import { createServer as createViteServer } from 'vite';
import { db } from './src/db/index.ts';
import {
  bookSuggestions,
  bookmarks,
  books,
  contactMessages,
  readingProgress,
  recommendations,
  users,
} from './src/db/schema.ts';
import {
  createSession,
  hashPassword,
  requireAuth,
  requireRole,
  revokeSession,
  safeCompareStrings,
  toSafeUser,
  verifyPassword,
  type AuthRequest,
  type UserRole,
} from './src/server/auth.ts';
import { PDF_STORAGE_DIR } from './src/server/pdfGenerator.ts';
import { ensurePwaIcons } from './src/server/pwaIcons.ts';
import { seedInitialCatalog } from './src/server/seed.ts';

const PORT = Number(process.env['PORT'] || 3000);
const isProduction = process.env['NODE_ENV'] === 'production';

const VALID_GRADES = new Set(['8.ª', '9.ª', '10.ª', '11.ª', '12.ª', 'Todas']);
const DAILY_READING_SET = new Set(['Romances', 'Contos', 'Poesia', 'Cultura Geral']);
const VALID_ROLES = new Set<UserRole>(['aluno', 'professor', 'admin']);
const VALID_SUGGESTION_STATUS = new Set(['pendente', 'aprovado', 'recusado']);
const SAFE_PDF_REGEX = /^[a-zA-Z0-9_-]+\.pdf$/;

function resolveSafePdfPath(filename: string): string | null {
  if (!SAFE_PDF_REGEX.test(filename)) return null;
  const resolved = path.resolve(PDF_STORAGE_DIR, filename);
  if (!resolved.startsWith(PDF_STORAGE_DIR + path.sep)) return null;
  return resolved;
}

function sanitizeImageUrl(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return trimmed;
  } catch {
    return '';
  }
  return '';
}

function parsePositiveInt(value: unknown): number | null {
  const num = Number(value);
  if (!Number.isInteger(num) || num <= 0) return null;
  return num;
}

function isPdfMagicBytes(buffer: Buffer): boolean {
  if (buffer.length < 5) return false;
  return buffer.subarray(0, 5).toString('ascii') === '%PDF-';
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 }, // 15 MB máx.
  fileFilter: (_req, file, cb) => {
    const isPdf =
      file.mimetype === 'application/pdf' || file.originalname.toLowerCase().endsWith('.pdf');
    if (!isPdf) {
      cb(new Error('Apenas ficheiros PDF são permitidos.'));
      return;
    }
    cb(null, true);
  },
});

function streamPdfWithRanges(
  req: Request,
  res: Response,
  filePath: string,
  disposition: 'inline' | 'attachment',
  downloadTitle: string,
): void {
  if (!fs.existsSync(filePath)) {
    res.status(404).json({ error: 'Ficheiro PDF não encontrado no servidor.' });
    return;
  }

  const stat = fs.statSync(filePath);
  const fileSize = stat.size;
  const safeAsciiName = downloadTitle
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .slice(0, 60);

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader(
    'Content-Disposition',
    `${disposition}; filename="${safeAsciiName || 'livro'}.pdf"`,
  );
  res.setHeader('Cache-Control', 'private, max-age=3600');

  const range = req.headers.range;
  if (range && range.startsWith('bytes=')) {
    const parts = range.replace('bytes=', '').split('-');
    const startStr = parts[0] ?? '';
    const endStr = parts[1] ?? '';
    const start = startStr ? parseInt(startStr, 10) : 0;
    const end = endStr ? parseInt(endStr, 10) : fileSize - 1;

    if (
      Number.isNaN(start) ||
      Number.isNaN(end) ||
      start < 0 ||
      end >= fileSize ||
      start > end
    ) {
      res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
      return;
    }

    const chunkSize = end - start + 1;
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${fileSize}`);
    res.setHeader('Content-Length', String(chunkSize));
    fs.createReadStream(filePath, { start, end }).pipe(res);
    return;
  }

  res.setHeader('Content-Length', String(fileSize));
  fs.createReadStream(filePath).pipe(res);
}

async function startServer() {
  ensurePwaIcons();
  await seedInitialCatalog();

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  // Basic security headers (no X-Frame-Options so AI Studio preview iframe works)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // ---------------------------------------------------------------------------
  // Auth Routes
  // ---------------------------------------------------------------------------

  app.get('/api/auth/status', async (_req, res) => {
    try {
      const [{ total }] = await db
        .select({ total: count() })
        .from(users)
        .where(eq(users.role, 'admin'));
      const envPasscode = (process.env['ADMIN_PASSCODE'] || '').trim();
      res.json({
        adminExists: Number(total) > 0,
        hasEnvAdminPasscode: envPasscode.length > 0,
      });
    } catch (error) {
      console.error('Auth status error:', error);
      res.status(500).json({ error: 'Não foi possível verificar o estado da biblioteca.' });
    }
  });

  app.post('/api/auth/bootstrap-admin', async (req, res) => {
    try {
      const envPasscode = (process.env['ADMIN_PASSCODE'] || '').trim();
      if (envPasscode.length > 0) {
        res.status(403).json({
          error:
            'O acesso do administrador é gerido pela variável de ambiente ADMIN_PASSCODE.',
        });
        return;
      }

      const fullName = String(req.body?.fullName ?? '').trim();
      const studentNumber = String(req.body?.studentNumber ?? 'ADMIN')
        .trim()
        .toUpperCase();
      const password = String(req.body?.password ?? '');

      if (fullName.length < 3 || studentNumber.length < 3 || password.length < 6) {
        res.status(400).json({
          error:
            'Preencha o nome (mín. 3 letras), identificador (mín. 3 caracteres) e palavra-passe (mín. 6 caracteres).',
        });
        return;
      }

      const created = await db.transaction(async (tx) => {
        const [{ total }] = await tx
          .select({ total: count() })
          .from(users)
          .where(eq(users.role, 'admin'));
        if (Number(total) > 0) {
          return null;
        }
        const passwordHash = hashPassword(password);
        const [adminUser] = await tx
          .insert(users)
          .values({
            studentNumber,
            fullName,
            role: 'admin',
            grade: null,
            passwordHash,
            active: true,
          })
          .returning();
        return adminUser ?? null;
      });

      if (!created) {
        res.status(409).json({
          error: 'Já existe uma conta de administrador configurada nesta biblioteca.',
        });
        return;
      }

      const token = await createSession(created.id);
      res.status(201).json({ token, user: toSafeUser(created) });
    } catch (error) {
      console.error('Bootstrap admin error:', error);
      res.status(500).json({ error: 'Não foi possível criar a conta do administrador.' });
    }
  });

  app.post('/api/auth/register', async (req, res) => {
    try {
      const studentNumber = String(req.body?.studentNumber ?? '')
        .trim()
        .toUpperCase();
      const fullName = String(req.body?.fullName ?? '').trim();
      const grade = String(req.body?.grade ?? '').trim();
      const password = String(req.body?.password ?? '');

      if (studentNumber.length < 3 || studentNumber.length > 32) {
        res.status(400).json({
          error: 'O número de estudante deve ter entre 3 e 32 caracteres.',
        });
        return;
      }
      if (!/^[A-Z0-9._-]+$/.test(studentNumber)) {
        res.status(400).json({
          error: 'Use apenas letras, números, ponto ou hífen no número de estudante.',
        });
        return;
      }
      if (fullName.length < 3 || fullName.length > 80) {
        res.status(400).json({ error: 'Indique o nome completo (mínimo 3 caracteres).' });
        return;
      }
      if (!VALID_GRADES.has(grade) || grade === 'Todas') {
        res.status(400).json({ error: 'Seleccione uma classe válida (8.ª a 12.ª).' });
        return;
      }
      if (password.length < 6) {
        res.status(400).json({ error: 'A palavra-passe deve ter pelo menos 6 caracteres.' });
        return;
      }

      const existing = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.studentNumber, studentNumber))
        .limit(1);
      if (existing.length > 0) {
        res.status(409).json({ error: 'Este número de estudante já está registado.' });
        return;
      }

      const [created] = await db
        .insert(users)
        .values({
          studentNumber,
          fullName,
          role: 'aluno',
          grade,
          passwordHash: hashPassword(password),
          active: true,
        })
        .returning();

      if (!created) {
        res.status(500).json({ error: 'Não foi possível criar a conta.' });
        return;
      }

      const token = await createSession(created.id);
      res.status(201).json({ token, user: toSafeUser(created) });
    } catch (error) {
      console.error('Register error:', error);
      res.status(500).json({ error: 'Não foi possível concluir o registo.' });
    }
  });

  app.post('/api/auth/login', async (req, res) => {
    try {
      const studentNumber = String(req.body?.studentNumber ?? '')
        .trim()
        .toUpperCase();
      const password = String(req.body?.password ?? '');

      if (!studentNumber || !password) {
        res.status(400).json({
          error: 'Informe o número de estudante (ou utilizador) e a palavra-passe.',
        });
        return;
      }

      // Optional environment-configured admin passcode overrides DB hash
      const envPasscode = (process.env['ADMIN_PASSCODE'] || '').trim();
      if (envPasscode.length > 0 && studentNumber === 'ADMIN') {
        if (!safeCompareStrings(password, envPasscode)) {
          res.status(401).json({ error: 'Credenciais inválidas.' });
          return;
        }
        const [adminRow] = await db
          .insert(users)
          .values({
            studentNumber: 'ADMIN',
            fullName: 'Bibliotecário (echpro, ei)',
            role: 'admin',
            grade: null,
            passwordHash: hashPassword(crypto.randomBytes(24).toString('hex')),
            active: true,
          })
          .onConflictDoUpdate({
            target: users.studentNumber,
            set: { role: 'admin', active: true },
          })
          .returning();

        if (!adminRow) {
          res.status(500).json({ error: 'Falha ao iniciar sessão do administrador.' });
          return;
        }
        const token = await createSession(adminRow.id);
        res.json({ token, user: toSafeUser(adminRow) });
        return;
      }

      const rows = await db
        .select()
        .from(users)
        .where(eq(users.studentNumber, studentNumber))
        .limit(1);

      const user = rows[0];
      if (!user || !verifyPassword(password, user.passwordHash)) {
        res.status(401).json({ error: 'Número de estudante ou palavra-passe incorrectos.' });
        return;
      }

      if (!user.active) {
        res.status(403).json({
          error: 'Esta conta foi desactivada. Fale com o bibliotecário da escola.',
        });
        return;
      }

      const token = await createSession(user.id);
      res.json({ token, user: toSafeUser(user) });
    } catch (error) {
      console.error('Login error:', error);
      res.status(500).json({ error: 'Não foi possível iniciar sessão neste momento.' });
    }
  });

  app.post('/api/auth/logout', requireAuth, async (req: AuthRequest, res) => {
    try {
      if (req.sessionTokenHash) {
        await revokeSession(req.sessionTokenHash);
      }
      res.json({ ok: true });
    } catch (error) {
      console.error('Logout error:', error);
      res.status(500).json({ error: 'Erro ao terminar sessão.' });
    }
  });

  app.get('/api/auth/me', requireAuth, (req: AuthRequest, res) => {
    res.json({ user: req.user });
  });

  // Public contact message submission (school support / copyright notice)
  app.post('/api/contact', async (req, res) => {
    try {
      const senderName = String(req.body?.senderName ?? '').trim().slice(0, 100);
      const senderContact = String(req.body?.senderContact ?? '').trim().slice(0, 120);
      const subject = String(req.body?.subject ?? '').trim().slice(0, 140);
      const message = String(req.body?.message ?? '').trim().slice(0, 2000);

      if (senderName.length < 2 || senderContact.length < 3 || message.length < 5) {
        res.status(400).json({
          error: 'Preencha o nome, contacto (telefone ou email) e mensagem.',
        });
        return;
      }

      await db.insert(contactMessages).values({
        senderName,
        senderContact,
        subject: subject || 'Pedido de apoio',
        message,
      });

      res.status(201).json({ ok: true });
    } catch (error) {
      console.error('Contact message error:', error);
      res.status(500).json({ error: 'Não foi possível enviar a mensagem.' });
    }
  });

  // ---------------------------------------------------------------------------
  // Books & Catalog Routes (Protected — session required)
  // ---------------------------------------------------------------------------

  app.get('/api/books', requireAuth, async (req: AuthRequest, res) => {
    try {
      const userId = req.user!.id;
      const q = String(req.query['q'] ?? '')
        .trim()
        .toLowerCase();
      const gradeFilter = String(req.query['grade'] ?? '').trim();
      const subjectFilter = String(req.query['subject'] ?? '').trim();
      const categoryFilter = String(req.query['category'] ?? '').trim();
      const section = String(req.query['section'] ?? '').trim();

      const allBooks = await db.select().from(books).orderBy(desc(books.createdAt));

      const progressRows = await db
        .select()
        .from(readingProgress)
        .where(eq(readingProgress.userId, userId));
      const progressMap = new Map(progressRows.map((p) => [p.bookId, p]));

      const recRows = await db
        .select({
          id: recommendations.id,
          bookId: recommendations.bookId,
          teacherId: recommendations.teacherId,
          teacherName: users.fullName,
          grade: recommendations.grade,
          subject: recommendations.subject,
          note: recommendations.note,
          createdAt: recommendations.createdAt,
        })
        .from(recommendations)
        .innerJoin(users, eq(recommendations.teacherId, users.id))
        .orderBy(desc(recommendations.createdAt));

      const recByBook = new Map<number, typeof recRows>();
      for (const r of recRows) {
        const list = recByBook.get(r.bookId) ?? [];
        list.push(r);
        recByBook.set(r.bookId, list);
      }

      let enriched = allBooks.map((b) => {
        const prog = progressMap.get(b.id);
        return {
          id: b.id,
          title: b.title,
          author: b.author,
          description: b.description,
          grade: b.grade,
          subject: b.subject,
          category: b.category,
          keywords: b.keywords,
          coverUrl: b.coverUrl,
          pageCount: b.pageCount,
          fileSizeBytes: b.fileSizeBytes,
          allowDownload: b.allowDownload,
          licenseType: b.licenseType,
          sourceInfo: b.sourceInfo,
          readCount: b.readCount,
          isNew: b.isNew,
          createdAt: b.createdAt,
          lastPage: prog?.lastPage ?? 0,
          saved: prog?.saved ?? false,
          recommendations: recByBook.get(b.id) ?? [],
        };
      });

      if (gradeFilter && gradeFilter !== 'Todas') {
        enriched = enriched.filter((b) => b.grade === gradeFilter || b.grade === 'Todas');
      }
      if (subjectFilter && subjectFilter !== 'Todas') {
        enriched = enriched.filter((b) => b.subject === subjectFilter);
      }
      if (categoryFilter && categoryFilter !== 'Todas') {
        enriched = enriched.filter((b) => b.category === categoryFilter);
      }
      if (q) {
        const normalizedQ = q.replace(/\./g, '').replace(/ª/g, 'a');
        enriched = enriched.filter((b) => {
          const gradeNorm = b.grade.toLowerCase().replace(/\./g, '').replace(/ª/g, 'a');
          return (
            b.title.toLowerCase().includes(q) ||
            b.author.toLowerCase().includes(q) ||
            b.subject.toLowerCase().includes(q) ||
            b.category.toLowerCase().includes(q) ||
            b.grade.toLowerCase().includes(q) ||
            gradeNorm.includes(normalizedQ) ||
            b.keywords.toLowerCase().includes(q) ||
            b.description.toLowerCase().includes(q)
          );
        });
      }

      if (section === 'novos') {
        enriched = enriched.filter((b) => b.isNew);
      } else if (section === 'populares') {
        enriched = [...enriched].sort((a, b) => b.readCount - a.readCount);
      } else if (section === 'recomendados') {
        enriched = enriched.filter((b) => b.recommendations.length > 0);
      } else if (section === 'leitura-diaria') {
        enriched = enriched.filter((b) => DAILY_READING_SET.has(b.category));
      } else if (req.user?.grade) {
        const userGrade = req.user.grade;
        enriched = [...enriched].sort((a, b) => {
          const aMatch = a.grade === userGrade ? 0 : 1;
          const bMatch = b.grade === userGrade ? 0 : 1;
          return aMatch - bMatch;
        });
      }

      res.json({ books: enriched });
    } catch (error) {
      console.error('List books error:', error);
      res.status(500).json({ error: 'Não foi possível carregar o catálogo.' });
    }
  });

  app.get('/api/books/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const bookId = parsePositiveInt(req.params['id']);
      if (!bookId) {
        res.status(400).json({ error: 'Identificador de livro inválido.' });
        return;
      }

      const [book] = await db.select().from(books).where(eq(books.id, bookId)).limit(1);
      if (!book) {
        res.status(404).json({ error: 'Livro não encontrado.' });
        return;
      }

      const userId = req.user!.id;
      const [prog] = await db
        .select()
        .from(readingProgress)
        .where(and(eq(readingProgress.userId, userId), eq(readingProgress.bookId, bookId)))
        .limit(1);

      const userBookmarks = await db
        .select()
        .from(bookmarks)
        .where(and(eq(bookmarks.userId, userId), eq(bookmarks.bookId, bookId)))
        .orderBy(bookmarks.page);

      const bookRecs = await db
        .select({
          id: recommendations.id,
          bookId: recommendations.bookId,
          teacherId: recommendations.teacherId,
          teacherName: users.fullName,
          grade: recommendations.grade,
          subject: recommendations.subject,
          note: recommendations.note,
          createdAt: recommendations.createdAt,
        })
        .from(recommendations)
        .innerJoin(users, eq(recommendations.teacherId, users.id))
        .where(eq(recommendations.bookId, bookId))
        .orderBy(desc(recommendations.createdAt));

      res.json({
        book: {
          id: book.id,
          title: book.title,
          author: book.author,
          description: book.description,
          grade: book.grade,
          subject: book.subject,
          category: book.category,
          keywords: book.keywords,
          coverUrl: book.coverUrl,
          pageCount: book.pageCount,
          fileSizeBytes: book.fileSizeBytes,
          allowDownload: book.allowDownload,
          licenseType: book.licenseType,
          sourceInfo: book.sourceInfo,
          readCount: book.readCount,
          isNew: book.isNew,
          createdAt: book.createdAt,
          lastPage: prog?.lastPage ?? 0,
          saved: prog?.saved ?? false,
          bookmarks: userBookmarks,
          recommendations: bookRecs,
        },
      });
    } catch (error) {
      console.error('Get book error:', error);
      res.status(500).json({ error: 'Não foi possível carregar os detalhes do livro.' });
    }
  });

  // Chunked PDF inline stream for the built-in reader (requires session)
  app.get('/api/books/:id/pdf', requireAuth, async (req, res) => {
    try {
      const bookId = parsePositiveInt(req.params['id']);
      if (!bookId) {
        res.status(400).json({ error: 'Identificador de livro inválido.' });
        return;
      }

      const [book] = await db.select().from(books).where(eq(books.id, bookId)).limit(1);
      if (!book) {
        res.status(404).json({ error: 'Livro não encontrado.' });
        return;
      }

      const filePath = resolveSafePdfPath(book.pdfFilename);
      if (!filePath) {
        res.status(400).json({ error: 'Caminho de ficheiro inválido.' });
        return;
      }

      streamPdfWithRanges(req, res, filePath, 'inline', book.title);
    } catch (error) {
      console.error('Stream PDF error:', error);
      res.status(500).json({ error: 'Erro ao transmitir o PDF.' });
    }
  });

  // Explicit download endpoint — strictly enforced by allowDownload!
  app.get('/api/books/:id/download', requireAuth, async (req, res) => {
    try {
      const bookId = parsePositiveInt(req.params['id']);
      if (!bookId) {
        res.status(400).json({ error: 'Identificador de livro inválido.' });
        return;
      }

      const [book] = await db.select().from(books).where(eq(books.id, bookId)).limit(1);
      if (!book) {
        res.status(404).json({ error: 'Livro não encontrado.' });
        return;
      }

      if (!book.allowDownload) {
        res.status(403).json({
          error:
            'O administrador não autorizou o descarregamento deste livro. Leia-o directamente no leitor integrado.',
        });
        return;
      }

      const filePath = resolveSafePdfPath(book.pdfFilename);
      if (!filePath) {
        res.status(400).json({ error: 'Caminho de ficheiro inválido.' });
        return;
      }

      streamPdfWithRanges(req, res, filePath, 'attachment', book.title);
    } catch (error) {
      console.error('Download PDF error:', error);
      res.status(500).json({ error: 'Erro ao descarregar o PDF.' });
    }
  });

  app.post('/api/books/:id/read-start', requireAuth, async (req: AuthRequest, res) => {
    try {
      const bookId = parsePositiveInt(req.params['id']);
      if (!bookId) {
        res.status(400).json({ error: 'Identificador inválido.' });
        return;
      }
      await db
        .update(books)
        .set({ readCount: sql`${books.readCount} + 1` })
        .where(eq(books.id, bookId));
      res.json({ ok: true });
    } catch (error) {
      console.error('Read start error:', error);
      res.status(500).json({ error: 'Erro ao registar leitura.' });
    }
  });

  app.put('/api/books/:id/progress', requireAuth, async (req: AuthRequest, res) => {
    try {
      const bookId = parsePositiveInt(req.params['id']);
      if (!bookId) {
        res.status(400).json({ error: 'Identificador de livro inválido.' });
        return;
      }

      const userId = req.user!.id;
      const [book] = await db
        .select({ id: books.id, pageCount: books.pageCount })
        .from(books)
        .where(eq(books.id, bookId))
        .limit(1);
      if (!book) {
        res.status(404).json({ error: 'Livro não encontrado.' });
        return;
      }

      const [existing] = await db
        .select()
        .from(readingProgress)
        .where(and(eq(readingProgress.userId, userId), eq(readingProgress.bookId, bookId)))
        .limit(1);

      const rawPage = req.body?.lastPage;
      const lastPage =
        rawPage !== undefined
          ? Math.max(1, Math.min(book.pageCount || 9999, Math.floor(Number(rawPage) || 1)))
          : (existing?.lastPage ?? 1);
      const saved =
        typeof req.body?.saved === 'boolean' ? req.body.saved : (existing?.saved ?? false);

      const [upserted] = await db
        .insert(readingProgress)
        .values({
          userId,
          bookId,
          lastPage,
          saved,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [readingProgress.userId, readingProgress.bookId],
          set: { lastPage, saved, updatedAt: new Date() },
        })
        .returning();

      res.json({ progress: upserted });
    } catch (error) {
      console.error('Update progress error:', error);
      res.status(500).json({ error: 'Não foi possível guardar o progresso de leitura.' });
    }
  });

  app.get('/api/my-library', requireAuth, async (req: AuthRequest, res) => {
    try {
      const userId = req.user!.id;
      const progRows = await db
        .select({
          progressId: readingProgress.id,
          lastPage: readingProgress.lastPage,
          saved: readingProgress.saved,
          updatedAt: readingProgress.updatedAt,
          book: {
            id: books.id,
            title: books.title,
            author: books.author,
            grade: books.grade,
            subject: books.subject,
            category: books.category,
            coverUrl: books.coverUrl,
            pageCount: books.pageCount,
            fileSizeBytes: books.fileSizeBytes,
            allowDownload: books.allowDownload,
          },
        })
        .from(readingProgress)
        .innerJoin(books, eq(readingProgress.bookId, books.id))
        .where(eq(readingProgress.userId, userId))
        .orderBy(desc(readingProgress.updatedAt));

      const myBookmarks = await db
        .select({
          id: bookmarks.id,
          bookId: bookmarks.bookId,
          bookTitle: books.title,
          page: bookmarks.page,
          label: bookmarks.label,
          createdAt: bookmarks.createdAt,
        })
        .from(bookmarks)
        .innerJoin(books, eq(bookmarks.bookId, books.id))
        .where(eq(bookmarks.userId, userId))
        .orderBy(desc(bookmarks.createdAt));

      res.json({
        savedBooks: progRows.filter((r) => r.saved),
        history: progRows.filter((r) => r.lastPage > 0),
        bookmarks: myBookmarks,
      });
    } catch (error) {
      console.error('My library error:', error);
      res.status(500).json({ error: 'Não foi possível carregar os seus livros.' });
    }
  });

  app.post('/api/books/:id/bookmarks', requireAuth, async (req: AuthRequest, res) => {
    try {
      const bookId = parsePositiveInt(req.params['id']);
      const page = parsePositiveInt(req.body?.page);
      const label = String(req.body?.label ?? '').trim().slice(0, 120);

      if (!bookId || !page) {
        res.status(400).json({ error: 'Indique um livro e número de página válidos.' });
        return;
      }

      const [book] = await db
        .select({ id: books.id, pageCount: books.pageCount })
        .from(books)
        .where(eq(books.id, bookId))
        .limit(1);
      if (!book) {
        res.status(404).json({ error: 'Livro não encontrado.' });
        return;
      }

      const safePage = Math.min(page, Math.max(1, book.pageCount));
      const [created] = await db
        .insert(bookmarks)
        .values({
          userId: req.user!.id,
          bookId,
          page: safePage,
          label: label || `Página ${safePage}`,
        })
        .returning();

      res.status(201).json({ bookmark: created });
    } catch (error) {
      console.error('Add bookmark error:', error);
      res.status(500).json({ error: 'Não foi possível guardar o marcador.' });
    }
  });

  app.delete('/api/bookmarks/:bookmarkId', requireAuth, async (req: AuthRequest, res) => {
    try {
      const bookmarkId = parsePositiveInt(req.params['bookmarkId']);
      if (!bookmarkId) {
        res.status(400).json({ error: 'Identificador de marcador inválido.' });
        return;
      }

      await db
        .delete(bookmarks)
        .where(and(eq(bookmarks.id, bookmarkId), eq(bookmarks.userId, req.user!.id)));
      res.json({ ok: true });
    } catch (error) {
      console.error('Delete bookmark error:', error);
      res.status(500).json({ error: 'Não foi possível remover o marcador.' });
    }
  });

  // ---------------------------------------------------------------------------
  // Teacher & Admin Routes
  // ---------------------------------------------------------------------------

  app.post(
    '/api/recommendations',
    requireAuth,
    requireRole('professor', 'admin'),
    async (req: AuthRequest, res) => {
      try {
        const bookId = parsePositiveInt(req.body?.bookId);
        const grade = String(req.body?.grade ?? '').trim();
        const subject = String(req.body?.subject ?? '').trim().slice(0, 60);
        const note = String(req.body?.note ?? '').trim().slice(0, 300);

        if (!bookId || !VALID_GRADES.has(grade) || !subject) {
          res.status(400).json({ error: 'Seleccione o livro, a classe e a disciplina.' });
          return;
        }

        const [created] = await db
          .insert(recommendations)
          .values({
            bookId,
            teacherId: req.user!.id,
            grade,
            subject,
            note,
          })
          .returning();

        res.status(201).json({ recommendation: created });
      } catch (error) {
        console.error('Create recommendation error:', error);
        res.status(500).json({ error: 'Não foi possível guardar a recomendação.' });
      }
    },
  );

  app.delete(
    '/api/recommendations/:id',
    requireAuth,
    requireRole('professor', 'admin'),
    async (req: AuthRequest, res) => {
      try {
        const id = parsePositiveInt(req.params['id']);
        if (!id) {
          res.status(400).json({ error: 'Identificador inválido.' });
          return;
        }
        if (req.user!.role === 'admin') {
          await db.delete(recommendations).where(eq(recommendations.id, id));
        } else {
          await db
            .delete(recommendations)
            .where(and(eq(recommendations.id, id), eq(recommendations.teacherId, req.user!.id)));
        }
        res.json({ ok: true });
      } catch (error) {
        console.error('Delete recommendation error:', error);
        res.status(500).json({ error: 'Não foi possível remover a recomendação.' });
      }
    },
  );

  app.post(
    '/api/suggestions',
    requireAuth,
    requireRole('professor', 'admin'),
    async (req: AuthRequest, res) => {
      try {
        const title = String(req.body?.title ?? '').trim().slice(0, 140);
        const author = String(req.body?.author ?? '').trim().slice(0, 100);
        const grade = String(req.body?.grade ?? '').trim();
        const subject = String(req.body?.subject ?? '').trim().slice(0, 60);
        const sourceNote = String(req.body?.sourceNote ?? '').trim().slice(0, 400);

        if (title.length < 2 || author.length < 2 || !VALID_GRADES.has(grade) || !subject) {
          res.status(400).json({ error: 'Preencha título, autor, classe e disciplina.' });
          return;
        }

        const [created] = await db
          .insert(bookSuggestions)
          .values({
            teacherId: req.user!.id,
            title,
            author,
            grade,
            subject,
            sourceNote: sourceNote || 'A confirmar licença com o bibliotecário.',
            status: 'pendente',
          })
          .returning();

        res.status(201).json({ suggestion: created });
      } catch (error) {
        console.error('Create suggestion error:', error);
        res.status(500).json({ error: 'Não foi possível enviar a sugestão.' });
      }
    },
  );

  app.get(
    '/api/suggestions',
    requireAuth,
    requireRole('professor', 'admin'),
    async (req: AuthRequest, res) => {
      try {
        const baseQuery = db
          .select({
            id: bookSuggestions.id,
            teacherId: bookSuggestions.teacherId,
            teacherName: users.fullName,
            title: bookSuggestions.title,
            author: bookSuggestions.author,
            grade: bookSuggestions.grade,
            subject: bookSuggestions.subject,
            sourceNote: bookSuggestions.sourceNote,
            status: bookSuggestions.status,
            createdAt: bookSuggestions.createdAt,
          })
          .from(bookSuggestions)
          .innerJoin(users, eq(bookSuggestions.teacherId, users.id));

        const rows =
          req.user!.role === 'admin'
            ? await baseQuery.orderBy(desc(bookSuggestions.createdAt))
            : await baseQuery
                .where(eq(bookSuggestions.teacherId, req.user!.id))
                .orderBy(desc(bookSuggestions.createdAt));

        res.json({ suggestions: rows });
      } catch (error) {
        console.error('List suggestions error:', error);
        res.status(500).json({ error: 'Não foi possível listar sugestões.' });
      }
    },
  );

  // ---------------------------------------------------------------------------
  // Admin Only Routes
  // ---------------------------------------------------------------------------

  app.get('/api/admin/stats', requireAuth, requireRole('admin'), async (_req, res) => {
    try {
      const [{ totalBooks }] = await db.select({ totalBooks: count() }).from(books);
      const [{ totalUsers }] = await db.select({ totalUsers: count() }).from(users);
      const [{ totalReads }] = await db
        .select({ totalReads: sql<number>`coalesce(sum(${books.readCount}), 0)` })
        .from(books);
      const [{ pendingSuggestions }] = await db
        .select({ pendingSuggestions: count() })
        .from(bookSuggestions)
        .where(eq(bookSuggestions.status, 'pendente'));

      res.json({
        totalBooks: Number(totalBooks),
        totalUsers: Number(totalUsers),
        totalReads: Number(totalReads),
        pendingSuggestions: Number(pendingSuggestions),
      });
    } catch (error) {
      console.error('Stats error:', error);
      res.status(500).json({ error: 'Não foi possível obter os indicadores.' });
    }
  });

  app.post(
    '/api/admin/books',
    requireAuth,
    requireRole('admin'),
    upload.single('pdf'),
    async (req: AuthRequest, res) => {
      try {
        const file = req.file;
        if (!file) {
          res.status(400).json({ error: 'Envie o ficheiro PDF do livro.' });
          return;
        }
        if (!isPdfMagicBytes(file.buffer)) {
          res.status(400).json({ error: 'O ficheiro enviado não é um PDF válido.' });
          return;
        }

        const title = String(req.body?.title ?? '').trim().slice(0, 140);
        const author = String(req.body?.author ?? '').trim().slice(0, 100);
        const description = String(req.body?.description ?? '').trim().slice(0, 1500);
        const grade = String(req.body?.grade ?? '').trim();
        const subject = String(req.body?.subject ?? '').trim().slice(0, 60);
        const category = String(req.body?.category ?? '').trim().slice(0, 60);
        const keywords = String(req.body?.keywords ?? '').trim().slice(0, 250);
        const licenseType = String(req.body?.licenseType ?? '').trim().slice(0, 100);
        const sourceInfo = String(req.body?.sourceInfo ?? '').trim().slice(0, 400);
        const coverUrl = sanitizeImageUrl(String(req.body?.coverUrl ?? ''));
        const allowDownload = req.body?.allowDownload === 'true' || req.body?.allowDownload === true;
        const isNew = req.body?.isNew !== 'false';

        if (!title || !author || !description || !VALID_GRADES.has(grade) || !subject || !category) {
          res.status(400).json({ error: 'Preencha todos os campos obrigatórios do livro.' });
          return;
        }
        if (!licenseType || !sourceInfo) {
          res.status(400).json({
            error: 'Registe obrigatoriamente a licença e a fonte/autorização de direitos de autor.',
          });
          return;
        }

        let pageCount = 1;
        try {
          const parsed = await PDFDocument.load(file.buffer, { ignoreEncryption: true });
          pageCount = Math.max(1, parsed.getPageCount());
        } catch {
          res.status(400).json({ error: 'Não foi possível ler a estrutura deste PDF.' });
          return;
        }

        if (!fs.existsSync(PDF_STORAGE_DIR)) {
          fs.mkdirSync(PDF_STORAGE_DIR, { recursive: true });
        }

        const safeFilename = `livro_${crypto.randomUUID().replace(/-/g, '')}.pdf`;
        const targetPath = resolveSafePdfPath(safeFilename);
        if (!targetPath) {
          res.status(500).json({ error: 'Erro interno ao guardar o ficheiro.' });
          return;
        }

        fs.writeFileSync(targetPath, file.buffer);

        const [created] = await db
          .insert(books)
          .values({
            title,
            author,
            description,
            grade,
            subject,
            category,
            keywords,
            coverUrl,
            pdfFilename: safeFilename,
            pageCount,
            fileSizeBytes: file.buffer.byteLength,
            allowDownload,
            licenseType,
            sourceInfo,
            isNew,
            createdBy: req.user!.id,
          })
          .returning();

        res.status(201).json({ book: created });
      } catch (error) {
        console.error('Create book error:', error);
        res.status(500).json({ error: 'Não foi possível adicionar o livro.' });
      }
    },
  );

  app.put(
    '/api/admin/books/:id',
    requireAuth,
    requireRole('admin'),
    upload.single('pdf'),
    async (req: AuthRequest, res) => {
      try {
        const bookId = parsePositiveInt(req.params['id']);
        if (!bookId) {
          res.status(400).json({ error: 'Identificador de livro inválido.' });
          return;
        }

        const [existing] = await db.select().from(books).where(eq(books.id, bookId)).limit(1);
        if (!existing) {
          res.status(404).json({ error: 'Livro não encontrado.' });
          return;
        }

        const title = String(req.body?.title ?? existing.title).trim().slice(0, 140);
        const author = String(req.body?.author ?? existing.author).trim().slice(0, 100);
        const description = String(req.body?.description ?? existing.description)
          .trim()
          .slice(0, 1500);
        const grade = String(req.body?.grade ?? existing.grade).trim();
        const subject = String(req.body?.subject ?? existing.subject).trim().slice(0, 60);
        const category = String(req.body?.category ?? existing.category).trim().slice(0, 60);
        const keywords = String(req.body?.keywords ?? existing.keywords).trim().slice(0, 250);
        const licenseType = String(req.body?.licenseType ?? existing.licenseType)
          .trim()
          .slice(0, 100);
        const sourceInfo = String(req.body?.sourceInfo ?? existing.sourceInfo)
          .trim()
          .slice(0, 400);
        const coverUrl =
          req.body?.coverUrl !== undefined
            ? sanitizeImageUrl(String(req.body.coverUrl))
            : existing.coverUrl;
        const allowDownload =
          req.body?.allowDownload !== undefined
            ? req.body.allowDownload === 'true' || req.body.allowDownload === true
            : existing.allowDownload;
        const isNew =
          req.body?.isNew !== undefined
            ? req.body.isNew === 'true' || req.body.isNew === true
            : existing.isNew;

        let pdfFilename = existing.pdfFilename;
        let pageCount = existing.pageCount;
        let fileSizeBytes = existing.fileSizeBytes;

        if (req.file) {
          if (!isPdfMagicBytes(req.file.buffer)) {
            res.status(400).json({ error: 'O novo ficheiro não é um PDF válido.' });
            return;
          }
          const parsed = await PDFDocument.load(req.file.buffer, { ignoreEncryption: true });
          pageCount = Math.max(1, parsed.getPageCount());
          fileSizeBytes = req.file.buffer.byteLength;
          pdfFilename = `livro_${crypto.randomUUID().replace(/-/g, '')}.pdf`;
          const targetPath = resolveSafePdfPath(pdfFilename);
          if (targetPath) {
            fs.writeFileSync(targetPath, req.file.buffer);
          }
          const oldPath = resolveSafePdfPath(existing.pdfFilename);
          if (oldPath && fs.existsSync(oldPath)) {
            fs.unlinkSync(oldPath);
          }
        }

        const [updated] = await db
          .update(books)
          .set({
            title,
            author,
            description,
            grade: VALID_GRADES.has(grade) ? grade : existing.grade,
            subject,
            category,
            keywords,
            coverUrl,
            pdfFilename,
            pageCount,
            fileSizeBytes,
            allowDownload,
            licenseType,
            sourceInfo,
            isNew,
          })
          .where(eq(books.id, bookId))
          .returning();

        res.json({ book: updated });
      } catch (error) {
        console.error('Update book error:', error);
        res.status(500).json({ error: 'Não foi possível actualizar o livro.' });
      }
    },
  );

  app.delete('/api/admin/books/:id', requireAuth, requireRole('admin'), async (req, res) => {
    try {
      const bookId = parsePositiveInt(req.params['id']);
      if (!bookId) {
        res.status(400).json({ error: 'Identificador inválido.' });
        return;
      }

      const [deleted] = await db.delete(books).where(eq(books.id, bookId)).returning();
      if (!deleted) {
        res.status(404).json({ error: 'Livro não encontrado.' });
        return;
      }

      const filePath = resolveSafePdfPath(deleted.pdfFilename);
      if (filePath && fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
      res.json({ ok: true });
    } catch (error) {
      console.error('Delete book error:', error);
      res.status(500).json({ error: 'Não foi possível remover o livro.' });
    }
  });

  app.patch(
    '/api/admin/suggestions/:id',
    requireAuth,
    requireRole('admin'),
    async (req, res) => {
      try {
        const id = parsePositiveInt(req.params['id']);
        const status = String(req.body?.status ?? '').trim();
        if (!id || !VALID_SUGGESTION_STATUS.has(status)) {
          res.status(400).json({ error: 'Estado de sugestão inválido.' });
          return;
        }
        const [updated] = await db
          .update(bookSuggestions)
          .set({ status })
          .where(eq(bookSuggestions.id, id))
          .returning();
        res.json({ suggestion: updated });
      } catch (error) {
        console.error('Update suggestion error:', error);
        res.status(500).json({ error: 'Não foi possível actualizar a sugestão.' });
      }
    },
  );

  app.get('/api/admin/users', requireAuth, requireRole('admin'), async (_req, res) => {
    try {
      const rows = await db
        .select({
          id: users.id,
          studentNumber: users.studentNumber,
          fullName: users.fullName,
          role: users.role,
          grade: users.grade,
          active: users.active,
          createdAt: users.createdAt,
        })
        .from(users)
        .orderBy(desc(users.createdAt));

      res.json({ users: rows });
    } catch (error) {
      console.error('List users error:', error);
      res.status(500).json({ error: 'Não foi possível carregar os utilizadores.' });
    }
  });

  app.post('/api/admin/users', requireAuth, requireRole('admin'), async (req, res) => {
    try {
      const studentNumber = String(req.body?.studentNumber ?? '')
        .trim()
        .toUpperCase();
      const fullName = String(req.body?.fullName ?? '').trim().slice(0, 80);
      const roleRaw = String(req.body?.role ?? 'aluno').trim() as UserRole;
      const gradeRaw = String(req.body?.grade ?? '').trim();
      const password = String(req.body?.password ?? '');

      if (!VALID_ROLES.has(roleRaw)) {
        res.status(400).json({ error: 'Perfil inválido.' });
        return;
      }
      if (!/^[A-Z0-9._-]{3,32}$/.test(studentNumber) || fullName.length < 3 || password.length < 6) {
        res.status(400).json({
          error: 'Verifique o identificador, nome completo e palavra-passe (mín. 6 caracteres).',
        });
        return;
      }

      const [created] = await db
        .insert(users)
        .values({
          studentNumber,
          fullName,
          role: roleRaw,
          grade: roleRaw === 'aluno' && VALID_GRADES.has(gradeRaw) ? gradeRaw : null,
          passwordHash: hashPassword(password),
          active: true,
        })
        .returning();

      if (!created) {
        res.status(500).json({ error: 'Erro ao criar conta.' });
        return;
      }
      res.status(201).json({ user: toSafeUser(created) });
    } catch (error: unknown) {
      const pgCode = (error as { cause?: { code?: string }; code?: string })?.cause?.code || (error as { code?: string })?.code;
      if (pgCode === '23505') {
        res.status(409).json({ error: 'Já existe uma conta com este número/identificador.' });
        return;
      }
      console.error('Admin create user error:', error);
      res.status(500).json({ error: 'Não foi possível criar a conta.' });
    }
  });

  app.patch('/api/admin/users/:id', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
    try {
      const targetId = parsePositiveInt(req.params['id']);
      if (!targetId) {
        res.status(400).json({ error: 'Identificador inválido.' });
        return;
      }

      const [existing] = await db.select().from(users).where(eq(users.id, targetId)).limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Utilizador não encontrado.' });
        return;
      }

      const nextRole =
        req.body?.role && VALID_ROLES.has(req.body.role) ? (req.body.role as UserRole) : existing.role;
      const nextActive =
        typeof req.body?.active === 'boolean' ? req.body.active : existing.active;
      const nextGrade =
        req.body?.grade !== undefined
          ? VALID_GRADES.has(String(req.body.grade))
            ? String(req.body.grade)
            : null
          : existing.grade;
      const nextPassword =
        typeof req.body?.password === 'string' && req.body.password.length >= 6
          ? hashPassword(req.body.password)
          : existing.passwordHash;

      if (targetId === req.user!.id && !nextActive) {
        res.status(400).json({ error: 'Não pode desactivar a sua própria conta.' });
        return;
      }

      const [updated] = await db
        .update(users)
        .set({
          role: nextRole,
          active: nextActive,
          grade: nextGrade,
          passwordHash: nextPassword,
        })
        .where(eq(users.id, targetId))
        .returning();

      if (!updated) {
        res.status(404).json({ error: 'Utilizador não encontrado.' });
        return;
      }

      res.json({ user: toSafeUser(updated) });
    } catch (error) {
      console.error('Admin update user error:', error);
      res.status(500).json({ error: 'Não foi possível actualizar o utilizador.' });
    }
  });

  app.delete(
    '/api/admin/users/:id',
    requireAuth,
    requireRole('admin'),
    async (req: AuthRequest, res) => {
      try {
        const targetId = parsePositiveInt(req.params['id']);
        if (!targetId) {
          res.status(400).json({ error: 'Identificador inválido.' });
          return;
        }
        if (targetId === req.user!.id) {
          res.status(400).json({ error: 'Não pode remover a sua própria conta.' });
          return;
        }
        await db.delete(users).where(eq(users.id, targetId));
        res.json({ ok: true });
      } catch (error) {
        console.error('Admin delete user error:', error);
        res.status(500).json({ error: 'Não foi possível remover o utilizador.' });
      }
    },
  );

  app.get('/api/admin/messages', requireAuth, requireRole('admin'), async (_req, res) => {
    try {
      const rows = await db
        .select()
        .from(contactMessages)
        .orderBy(desc(contactMessages.createdAt))
        .limit(50);
      res.json({ messages: rows });
    } catch (error) {
      console.error('List messages error:', error);
      res.status(500).json({ error: 'Não foi possível carregar as mensagens.' });
    }
  });

  // Catch multer errors cleanly in Portuguese
  app.use((err: Error, _req: Request, res: Response, next: express.NextFunction) => {
    if (err instanceof multer.MulterError) {
      res.status(400).json({
        error:
          err.code === 'LIMIT_FILE_SIZE'
            ? 'O ficheiro PDF excede o limite de 15 MB. Comprima o PDF antes de enviar.'
            : 'Erro ao carregar o ficheiro PDF.',
      });
      return;
    }
    if (err.message === 'Apenas ficheiros PDF são permitidos.') {
      res.status(400).json({ error: err.message });
      return;
    }
    next(err);
  });

  // ---------------------------------------------------------------------------
  // Frontend Serving (Vite dev middleware in dev, dist/ in production)
  // ---------------------------------------------------------------------------
  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Biblioteca Online echpro, ei pronta em http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Erro fatal ao iniciar o servidor:', err);
  process.exit(1);
});
