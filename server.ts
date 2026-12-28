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
  announcements,
  bookSuggestions,
  bookmarks,
  books,
  catalogOptions,
  contactMessages,
  readingListItems,
  readingLists,
  readingNotes,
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

const COVER_STORAGE_DIR = path.resolve(process.cwd(), 'data', 'covers');
const SAFE_COVER_REGEX = /^[a-zA-Z0-9_-]+\.(jpg|png|webp)$/;

function resolveSafeCoverPath(filename: string): string | null {
  if (!SAFE_COVER_REGEX.test(filename)) return null;
  const resolved = path.resolve(COVER_STORAGE_DIR, filename);
  if (!resolved.startsWith(COVER_STORAGE_DIR + path.sep)) return null;
  return resolved;
}

function detectImageExtension(buffer: Buffer): 'jpg' | 'png' | 'webp' | null {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'jpg';
  }
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return 'png';
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

async function optimizePdfBuffer(rawBuffer: Buffer): Promise<{
  buffer: Buffer;
  pageCount: number;
  savedBytes: number;
}> {
  const parsed = await PDFDocument.load(rawBuffer, { ignoreEncryption: true });
  const pageCount = Math.max(1, parsed.getPageCount());
  let finalBuffer = rawBuffer;
  let savedBytes = 0;
  try {
    const resaved = Buffer.from(await parsed.save({ useObjectStreams: true }));
    if (resaved.byteLength > 0 && resaved.byteLength < rawBuffer.byteLength) {
      savedBytes = rawBuffer.byteLength - resaved.byteLength;
      finalBuffer = resaved;
    }
  } catch {
    // Keep original if optimization fails on unusual PDFs
  }
  return { buffer: finalBuffer, pageCount, savedBytes };
}

function generateReadableTempPassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  const bytes = crypto.randomBytes(10);
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += chars[(bytes[i] ?? 0) % chars.length];
  }
  return out;
}

function parseCsvLine(line: string, delimiter: string): string[] {
  const cols: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cols.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  cols.push(cur.trim());
  return cols;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 }, // 15 MB máx.
  fileFilter: (_req, file, cb) => {
    if (file.fieldname === 'pdf') {
      const isPdf =
        file.mimetype === 'application/pdf' || file.originalname.toLowerCase().endsWith('.pdf');
      if (!isPdf) {
        cb(new Error('Apenas ficheiros PDF são permitidos.'));
        return;
      }
      cb(null, true);
      return;
    }
    if (file.fieldname === 'cover') {
      const isImg =
        file.mimetype.startsWith('image/') ||
        /\.(jpg|jpeg|png|webp)$/i.test(file.originalname);
      if (!isImg) {
        cb(new Error('A capa deve ser uma imagem JPG, PNG ou WebP.'));
        return;
      }
      cb(null, true);
      return;
    }
    cb(new Error('Campo de ficheiro não permitido.'));
  },
});

const uploadBookFiles = upload.fields([
  { name: 'pdf', maxCount: 1 },
  { name: 'cover', maxCount: 1 },
]);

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
  app.use(express.json({ limit: '2mb' }));

  // Basic security headers (no X-Frame-Options so AI Studio preview iframe works)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Safely serve uploaded book cover images
  app.get('/api/covers/:filename', (req, res) => {
    const filename = String(req.params['filename'] ?? '');
    const filePath = resolveSafeCoverPath(filename);
    if (!filePath || !fs.existsSync(filePath)) {
      res.status(404).end();
      return;
    }
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.sendFile(filePath);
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

      const userNotes = await db
        .select()
        .from(readingNotes)
        .where(and(eq(readingNotes.userId, userId), eq(readingNotes.bookId, bookId)))
        .orderBy(readingNotes.page, desc(readingNotes.createdAt));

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
          notes: userNotes,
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

      const myNotes = await db
        .select({
          id: readingNotes.id,
          bookId: readingNotes.bookId,
          bookTitle: books.title,
          page: readingNotes.page,
          content: readingNotes.content,
          createdAt: readingNotes.createdAt,
        })
        .from(readingNotes)
        .innerJoin(books, eq(readingNotes.bookId, books.id))
        .where(eq(readingNotes.userId, userId))
        .orderBy(desc(readingNotes.createdAt));

      res.json({
        savedBooks: progRows.filter((r) => r.saved),
        history: progRows.filter((r) => r.lastPage > 0),
        bookmarks: myBookmarks,
        notes: myNotes,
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

  // Personal study notes inside the PDF reader
  app.post('/api/books/:id/notes', requireAuth, async (req: AuthRequest, res) => {
    try {
      const bookId = parsePositiveInt(req.params['id']);
      const page = parsePositiveInt(req.body?.page);
      const content = String(req.body?.content ?? '').trim().slice(0, 600);

      if (!bookId || !page || content.length < 2) {
        res.status(400).json({ error: 'Escreva um apontamento válido (mín. 2 caracteres).' });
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
        .insert(readingNotes)
        .values({
          userId: req.user!.id,
          bookId,
          page: safePage,
          content,
        })
        .returning();

      res.status(201).json({ note: created });
    } catch (error) {
      console.error('Add note error:', error);
      res.status(500).json({ error: 'Não foi possível guardar a nota.' });
    }
  });

  app.delete('/api/notes/:noteId', requireAuth, async (req: AuthRequest, res) => {
    try {
      const noteId = parsePositiveInt(req.params['noteId']);
      if (!noteId) {
        res.status(400).json({ error: 'Identificador de nota inválido.' });
        return;
      }
      await db
        .delete(readingNotes)
        .where(and(eq(readingNotes.id, noteId), eq(readingNotes.userId, req.user!.id)));
      res.json({ ok: true });
    } catch (error) {
      console.error('Delete note error:', error);
      res.status(500).json({ error: 'Não foi possível remover a nota.' });
    }
  });

  // Editable catalog options (subjects & categories)
  app.get('/api/catalog-options', requireAuth, async (_req, res) => {
    try {
      const rows = await db
        .select({
          id: catalogOptions.id,
          kind: catalogOptions.kind,
          name: catalogOptions.name,
        })
        .from(catalogOptions)
        .orderBy(catalogOptions.id);
      res.json({
        subjects: rows.filter((r) => r.kind === 'subject'),
        categories: rows.filter((r) => r.kind === 'category'),
      });
    } catch (error) {
      console.error('Catalog options error:', error);
      res.status(500).json({ error: 'Não foi possível carregar disciplinas e categorias.' });
    }
  });

  // Library announcements (visible to all signed-in users)
  app.get('/api/announcements', requireAuth, async (_req, res) => {
    try {
      const rows = await db
        .select({
          id: announcements.id,
          title: announcements.title,
          body: announcements.body,
          pinned: announcements.pinned,
          createdAt: announcements.createdAt,
        })
        .from(announcements)
        .orderBy(desc(announcements.pinned), desc(announcements.createdAt))
        .limit(10);
      res.json({ announcements: rows });
    } catch (error) {
      console.error('Announcements error:', error);
      res.status(500).json({ error: 'Não foi possível carregar os avisos.' });
    }
  });

  // Teacher reading lists (visible to all signed-in users, student's grade first)
  app.get('/api/reading-lists', requireAuth, async (req: AuthRequest, res) => {
    try {
      const lists = await db
        .select({
          id: readingLists.id,
          teacherId: readingLists.teacherId,
          teacherName: users.fullName,
          title: readingLists.title,
          grade: readingLists.grade,
          classGroup: readingLists.classGroup,
          trimester: readingLists.trimester,
          subject: readingLists.subject,
          description: readingLists.description,
          createdAt: readingLists.createdAt,
        })
        .from(readingLists)
        .innerJoin(users, eq(readingLists.teacherId, users.id))
        .orderBy(desc(readingLists.createdAt));

      const items = await db
        .select({
          itemId: readingListItems.id,
          listId: readingListItems.listId,
          bookId: books.id,
          title: books.title,
          author: books.author,
          grade: books.grade,
          subject: books.subject,
          coverUrl: books.coverUrl,
          note: readingListItems.note,
        })
        .from(readingListItems)
        .innerJoin(books, eq(readingListItems.bookId, books.id));

      const itemsByList = new Map<number, typeof items>();
      for (const item of items) {
        const arr = itemsByList.get(item.listId) ?? [];
        arr.push(item);
        itemsByList.set(item.listId, arr);
      }

      let enriched = lists.map((l) => ({
        ...l,
        items: (itemsByList.get(l.id) ?? []).map(({ listId: _ignored, ...rest }) => rest),
      }));

      if (req.user?.grade) {
        const g = req.user.grade;
        enriched = [...enriched].sort(
          (a, b) => (a.grade === g ? 0 : 1) - (b.grade === g ? 0 : 1),
        );
      }

      res.json({ lists: enriched });
    } catch (error) {
      console.error('Reading lists error:', error);
      res.status(500).json({ error: 'Não foi possível carregar as listas de leitura.' });
    }
  });

  app.post(
    '/api/reading-lists',
    requireAuth,
    requireRole('professor', 'admin'),
    async (req: AuthRequest, res) => {
      try {
        const title = String(req.body?.title ?? '').trim().slice(0, 140);
        const grade = String(req.body?.grade ?? '').trim();
        const classGroup = String(req.body?.classGroup ?? '').trim().slice(0, 40);
        const trimester = String(req.body?.trimester ?? '1.º Trimestre').trim().slice(0, 40);
        const subject = String(req.body?.subject ?? '').trim().slice(0, 60);
        const description = String(req.body?.description ?? '').trim().slice(0, 400);

        if (title.length < 3 || !VALID_GRADES.has(grade)) {
          res.status(400).json({ error: 'Indique um título válido e a classe da lista.' });
          return;
        }

        const [created] = await db
          .insert(readingLists)
          .values({
            teacherId: req.user!.id,
            title,
            grade,
            classGroup,
            trimester,
            subject,
            description,
          })
          .returning();

        res.status(201).json({ list: created });
      } catch (error) {
        console.error('Create reading list error:', error);
        res.status(500).json({ error: 'Não foi possível criar a lista de leitura.' });
      }
    },
  );

  app.delete(
    '/api/reading-lists/:id',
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
          await db.delete(readingLists).where(eq(readingLists.id, id));
        } else {
          await db
            .delete(readingLists)
            .where(and(eq(readingLists.id, id), eq(readingLists.teacherId, req.user!.id)));
        }
        res.json({ ok: true });
      } catch (error) {
        console.error('Delete reading list error:', error);
        res.status(500).json({ error: 'Não foi possível remover a lista.' });
      }
    },
  );

  app.post(
    '/api/reading-lists/:id/items',
    requireAuth,
    requireRole('professor', 'admin'),
    async (req: AuthRequest, res) => {
      try {
        const listId = parsePositiveInt(req.params['id']);
        const bookId = parsePositiveInt(req.body?.bookId);
        const note = String(req.body?.note ?? '').trim().slice(0, 200);
        if (!listId || !bookId) {
          res.status(400).json({ error: 'Seleccione uma lista e um livro válidos.' });
          return;
        }

        const [list] = await db
          .select()
          .from(readingLists)
          .where(eq(readingLists.id, listId))
          .limit(1);
        if (!list) {
          res.status(404).json({ error: 'Lista não encontrada.' });
          return;
        }
        if (req.user!.role !== 'admin' && list.teacherId !== req.user!.id) {
          res.status(403).json({ error: 'Não tem permissão para editar esta lista.' });
          return;
        }

        const [item] = await db
          .insert(readingListItems)
          .values({ listId, bookId, note })
          .onConflictDoUpdate({
            target: [readingListItems.listId, readingListItems.bookId],
            set: { note },
          })
          .returning();

        res.status(201).json({ item });
      } catch (error) {
        console.error('Add reading list item error:', error);
        res.status(500).json({ error: 'Não foi possível adicionar o livro à lista.' });
      }
    },
  );

  app.delete(
    '/api/reading-lists/:listId/items/:bookId',
    requireAuth,
    requireRole('professor', 'admin'),
    async (req: AuthRequest, res) => {
      try {
        const listId = parsePositiveInt(req.params['listId']);
        const bookId = parsePositiveInt(req.params['bookId']);
        if (!listId || !bookId) {
          res.status(400).json({ error: 'Identificadores inválidos.' });
          return;
        }
        const [list] = await db
          .select()
          .from(readingLists)
          .where(eq(readingLists.id, listId))
          .limit(1);
        if (!list) {
          res.status(404).json({ error: 'Lista não encontrada.' });
          return;
        }
        if (req.user!.role !== 'admin' && list.teacherId !== req.user!.id) {
          res.status(403).json({ error: 'Não tem permissão para editar esta lista.' });
          return;
        }
        await db
          .delete(readingListItems)
          .where(and(eq(readingListItems.listId, listId), eq(readingListItems.bookId, bookId)));
        res.json({ ok: true });
      } catch (error) {
        console.error('Delete reading list item error:', error);
        res.status(500).json({ error: 'Não foi possível remover o livro da lista.' });
      }
    },
  );

  // Reading Reports (accessible to Professors and Admin)
  app.get(
    '/api/admin/reports',
    requireAuth,
    requireRole('professor', 'admin'),
    async (_req, res) => {
      try {
        const allBooks = await db.select().from(books);
        const bySubjectMap = new Map<string, { reads: number; books: number }>();
        const byGradeMap = new Map<string, { reads: number; books: number }>();
        let totalReads = 0;

        for (const b of allBooks) {
          totalReads += b.readCount;
          const s = bySubjectMap.get(b.subject) ?? { reads: 0, books: 0 };
          s.reads += b.readCount;
          s.books += 1;
          bySubjectMap.set(b.subject, s);

          const g = byGradeMap.get(b.grade) ?? { reads: 0, books: 0 };
          g.reads += b.readCount;
          g.books += 1;
          byGradeMap.set(b.grade, g);
        }

        const bySubject = Array.from(bySubjectMap.entries())
          .map(([subject, val]) => ({ subject, ...val }))
          .sort((a, b) => b.reads - a.reads);

        const byGrade = Array.from(byGradeMap.entries())
          .map(([grade, val]) => ({ grade, ...val }))
          .sort((a, b) => b.reads - a.reads);

        const topBooks = [...allBooks]
          .sort((a, b) => b.readCount - a.readCount)
          .slice(0, 8)
          .map((b) => ({
            id: b.id,
            title: b.title,
            author: b.author,
            grade: b.grade,
            subject: b.subject,
            category: b.category,
            readCount: b.readCount,
          }));

        res.json({
          totalReads,
          totalBooks: allBooks.length,
          bySubject,
          byGrade,
          topBooks,
        });
      } catch (error) {
        console.error('Reports error:', error);
        res.status(500).json({ error: 'Não foi possível gerar o relatório de leitura.' });
      }
    },
  );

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
    uploadBookFiles,
    async (req: AuthRequest, res) => {
      try {
        const files = req.files as { pdf?: Express.Multer.File[]; cover?: Express.Multer.File[] } | undefined;
        const pdfFile = files?.pdf?.[0];
        const coverFile = files?.cover?.[0];

        if (!pdfFile) {
          res.status(400).json({ error: 'Envie o ficheiro PDF do livro.' });
          return;
        }
        if (!isPdfMagicBytes(pdfFile.buffer)) {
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
        let coverUrl = sanitizeImageUrl(String(req.body?.coverUrl ?? ''));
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

        let optimized: { buffer: Buffer; pageCount: number; savedBytes: number };
        try {
          optimized = await optimizePdfBuffer(pdfFile.buffer);
        } catch {
          res.status(400).json({ error: 'Não foi possível ler a estrutura deste PDF.' });
          return;
        }

        if (coverFile) {
          if (coverFile.buffer.byteLength > 2 * 1024 * 1024) {
            res.status(400).json({ error: 'A imagem de capa deve ter no máximo 2 MB.' });
            return;
          }
          const ext = detectImageExtension(coverFile.buffer);
          if (!ext) {
            res.status(400).json({ error: 'Formato de capa inválido. Use JPG, PNG ou WebP.' });
            return;
          }
          if (!fs.existsSync(COVER_STORAGE_DIR)) {
            fs.mkdirSync(COVER_STORAGE_DIR, { recursive: true });
          }
          const coverFilename = `capa_${crypto.randomUUID().replace(/-/g, '')}.${ext}`;
          const coverTarget = resolveSafeCoverPath(coverFilename);
          if (coverTarget) {
            fs.writeFileSync(coverTarget, coverFile.buffer);
            coverUrl = `/api/covers/${coverFilename}`;
          }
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

        fs.writeFileSync(targetPath, optimized.buffer);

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
            pageCount: optimized.pageCount,
            fileSizeBytes: optimized.buffer.byteLength,
            allowDownload,
            licenseType,
            sourceInfo,
            isNew,
            createdBy: req.user!.id,
          })
          .returning();

        res.status(201).json({
          book: created,
          savedBytes: optimized.savedBytes,
        });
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
    uploadBookFiles,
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

        const files = req.files as { pdf?: Express.Multer.File[]; cover?: Express.Multer.File[] } | undefined;
        const pdfFile = files?.pdf?.[0];
        const coverFile = files?.cover?.[0];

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
        let coverUrl =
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

        if (coverFile) {
          if (coverFile.buffer.byteLength > 2 * 1024 * 1024) {
            res.status(400).json({ error: 'A imagem de capa deve ter no máximo 2 MB.' });
            return;
          }
          const ext = detectImageExtension(coverFile.buffer);
          if (!ext) {
            res.status(400).json({ error: 'Formato de capa inválido. Use JPG, PNG ou WebP.' });
            return;
          }
          if (!fs.existsSync(COVER_STORAGE_DIR)) {
            fs.mkdirSync(COVER_STORAGE_DIR, { recursive: true });
          }
          const coverFilename = `capa_${crypto.randomUUID().replace(/-/g, '')}.${ext}`;
          const coverTarget = resolveSafeCoverPath(coverFilename);
          if (coverTarget) {
            fs.writeFileSync(coverTarget, coverFile.buffer);
            coverUrl = `/api/covers/${coverFilename}`;
          }
        }

        let pdfFilename = existing.pdfFilename;
        let pageCount = existing.pageCount;
        let fileSizeBytes = existing.fileSizeBytes;
        let savedBytes = 0;

        if (pdfFile) {
          if (!isPdfMagicBytes(pdfFile.buffer)) {
            res.status(400).json({ error: 'O novo ficheiro não é um PDF válido.' });
            return;
          }
          const optimized = await optimizePdfBuffer(pdfFile.buffer);
          pageCount = optimized.pageCount;
          fileSizeBytes = optimized.buffer.byteLength;
          savedBytes = optimized.savedBytes;
          pdfFilename = `livro_${crypto.randomUUID().replace(/-/g, '')}.pdf`;
          const targetPath = resolveSafePdfPath(pdfFilename);
          if (targetPath) {
            fs.writeFileSync(targetPath, optimized.buffer);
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

        res.json({ book: updated, savedBytes });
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

  // Admin: Quick temporary password reset
  app.post(
    '/api/admin/users/:id/reset-password',
    requireAuth,
    requireRole('admin'),
    async (req: AuthRequest, res) => {
      try {
        const targetId = parsePositiveInt(req.params['id']);
        if (!targetId) {
          res.status(400).json({ error: 'Identificador inválido.' });
          return;
        }
        const [existing] = await db
          .select({ id: users.id, studentNumber: users.studentNumber, fullName: users.fullName })
          .from(users)
          .where(eq(users.id, targetId))
          .limit(1);
        if (!existing) {
          res.status(404).json({ error: 'Utilizador não encontrado.' });
          return;
        }

        const tempPassword = generateReadableTempPassword();
        await db
          .update(users)
          .set({ passwordHash: hashPassword(tempPassword) })
          .where(eq(users.id, targetId));

        res.json({
          userId: existing.id,
          studentNumber: existing.studentNumber,
          fullName: existing.fullName,
          tempPassword,
        });
      } catch (error) {
        console.error('Reset password error:', error);
        res.status(500).json({ error: 'Não foi possível redefinir a palavra-passe.' });
      }
    },
  );

  // Admin: Bulk import students from CSV
  app.post(
    '/api/admin/users/import-csv',
    requireAuth,
    requireRole('admin'),
    async (req, res) => {
      try {
        const csvText = String(req.body?.csv ?? '').trim();
        if (!csvText) {
          res.status(400).json({ error: 'Envie um ficheiro ou texto CSV com os alunos.' });
          return;
        }

        const lines = csvText
          .replace(/\r\n/g, '\n')
          .replace(/\r/g, '\n')
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean);

        if (lines.length === 0) {
          res.status(400).json({ error: 'O ficheiro CSV está vazio.' });
          return;
        }
        if (lines.length > 501) {
          res.status(400).json({ error: 'Limite de 500 alunos por importação CSV.' });
          return;
        }

        const firstLine = lines[0] ?? '';
        const delimiter = firstLine.includes(';') ? ';' : ',';
        const firstCols = parseCsvLine(firstLine, delimiter).map((c) => c.toLowerCase());
        const looksLikeHeader =
          firstCols.some((c) => c.includes('numero') || c.includes('student') || c === 'nome');
        const startIdx = looksLikeHeader ? 1 : 0;

        const created: Array<{
          studentNumber: string;
          fullName: string;
          grade: string;
          tempPassword?: string;
        }> = [];
        const skipped: Array<{ line: number; studentNumber: string; reason: string }> = [];

        for (let i = startIdx; i < lines.length; i++) {
          const lineNum = i + 1;
          const cols = parseCsvLine(lines[i] ?? '', delimiter);
          const studentNumber = String(cols[0] ?? '')
            .trim()
            .toUpperCase();
          const fullName = String(cols[1] ?? '')
            .trim()
            .slice(0, 80);
          let grade = String(cols[2] ?? '10.ª').trim();
          const providedPassword = String(cols[3] ?? '').trim();

          // Normalize common grade inputs like "10", "10a", "10ª" -> "10.ª"
          const gradeDigits = grade.replace(/[^0-9]/g, '');
          if (['8', '9', '10', '11', '12'].includes(gradeDigits)) {
            grade = `${gradeDigits}.ª`;
          }

          if (!/^[A-Z0-9._-]{3,32}$/.test(studentNumber)) {
            skipped.push({ line: lineNum, studentNumber, reason: 'Número de estudante inválido' });
            continue;
          }
          if (fullName.length < 3) {
            skipped.push({ line: lineNum, studentNumber, reason: 'Nome demasiado curto' });
            continue;
          }
          if (!VALID_GRADES.has(grade) || grade === 'Todas') {
            skipped.push({ line: lineNum, studentNumber, reason: 'Classe inválida (use 8.ª a 12.ª)' });
            continue;
          }

          const existing = await db
            .select({ id: users.id })
            .from(users)
            .where(eq(users.studentNumber, studentNumber))
            .limit(1);
          if (existing.length > 0) {
            skipped.push({ line: lineNum, studentNumber, reason: 'Já existe uma conta com este número' });
            continue;
          }

          const tempPassword =
            providedPassword.length >= 6 ? providedPassword : generateReadableTempPassword();

          await db.insert(users).values({
            studentNumber,
            fullName,
            role: 'aluno',
            grade,
            passwordHash: hashPassword(tempPassword),
            active: true,
          });

          created.push({
            studentNumber,
            fullName,
            grade,
            tempPassword: providedPassword.length >= 6 ? undefined : tempPassword,
          });
        }

        res.json({ created, skipped });
      } catch (error) {
        console.error('CSV import error:', error);
        res.status(500).json({ error: 'Não foi possível importar o ficheiro CSV.' });
      }
    },
  );

  // Admin: Editable subjects & categories
  app.post(
    '/api/admin/catalog-options',
    requireAuth,
    requireRole('admin'),
    async (req, res) => {
      try {
        const kind = String(req.body?.kind ?? '').trim();
        const name = String(req.body?.name ?? '').trim().slice(0, 60);
        if ((kind !== 'subject' && kind !== 'category') || name.length < 2) {
          res.status(400).json({ error: 'Indique um tipo válido e um nome (mín. 2 letras).' });
          return;
        }
        const [created] = await db
          .insert(catalogOptions)
          .values({ kind, name })
          .onConflictDoNothing()
          .returning();
        if (!created) {
          res.status(409).json({ error: 'Essa opção já existe.' });
          return;
        }
        res.status(201).json({ option: created });
      } catch (error) {
        console.error('Create catalog option error:', error);
        res.status(500).json({ error: 'Não foi possível adicionar a opção.' });
      }
    },
  );

  app.delete(
    '/api/admin/catalog-options/:id',
    requireAuth,
    requireRole('admin'),
    async (req, res) => {
      try {
        const id = parsePositiveInt(req.params['id']);
        if (!id) {
          res.status(400).json({ error: 'Identificador inválido.' });
          return;
        }
        await db.delete(catalogOptions).where(eq(catalogOptions.id, id));
        res.json({ ok: true });
      } catch (error) {
        console.error('Delete catalog option error:', error);
        res.status(500).json({ error: 'Não foi possível remover a opção.' });
      }
    },
  );

  // Admin: Library announcements
  app.post(
    '/api/admin/announcements',
    requireAuth,
    requireRole('admin'),
    async (req: AuthRequest, res) => {
      try {
        const title = String(req.body?.title ?? '').trim().slice(0, 140);
        const body = String(req.body?.body ?? '').trim().slice(0, 600);
        const pinned = req.body?.pinned === true || req.body?.pinned === 'true';
        if (title.length < 3 || body.length < 5) {
          res.status(400).json({ error: 'Preencha o título e o texto do aviso.' });
          return;
        }
        const [created] = await db
          .insert(announcements)
          .values({
            title,
            body,
            pinned,
            authorId: req.user!.id,
          })
          .returning();
        res.status(201).json({ announcement: created });
      } catch (error) {
        console.error('Create announcement error:', error);
        res.status(500).json({ error: 'Não foi possível publicar o aviso.' });
      }
    },
  );

  app.delete(
    '/api/admin/announcements/:id',
    requireAuth,
    requireRole('admin'),
    async (req, res) => {
      try {
        const id = parsePositiveInt(req.params['id']);
        if (!id) {
          res.status(400).json({ error: 'Identificador inválido.' });
          return;
        }
        await db.delete(announcements).where(eq(announcements.id, id));
        res.json({ ok: true });
      } catch (error) {
        console.error('Delete announcement error:', error);
        res.status(500).json({ error: 'Não foi possível remover o aviso.' });
      }
    },
  );

  // Ensure unmatched /api/* routes return JSON 404 instead of SPA index.html
  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'Rota da API não encontrada.' });
  });

  // Catch multer, body-parser, and unexpected errors cleanly in JSON
  app.use((err: Error & { status?: number; type?: string }, req: Request, res: Response, next: express.NextFunction) => {
    if (err instanceof multer.MulterError) {
      res.status(400).json({
        error:
          err.code === 'LIMIT_FILE_SIZE'
            ? 'O ficheiro excede o limite permitido (PDF até 15 MB, capa até 2 MB).'
            : 'Erro ao carregar o ficheiro.',
      });
      return;
    }
    if (err.type === 'entity.parse.failed') {
      res.status(400).json({ error: 'Formato JSON inválido no pedido enviado.' });
      return;
    }
    if (err.type === 'entity.too.large') {
      res.status(413).json({ error: 'Os dados enviados excedem o limite máximo permitido (2 MB).' });
      return;
    }
    if (
      err.message === 'Apenas ficheiros PDF são permitidos.' ||
      err.message === 'A capa deve ser uma imagem JPG, PNG ou WebP.' ||
      err.message === 'Campo de ficheiro não permitido.'
    ) {
      res.status(400).json({ error: err.message });
      return;
    }
    if (req.path.startsWith('/api/')) {
      console.error('Unhandled API error:', err);
      res.status(err.status && err.status >= 400 ? err.status : 500).json({
        error: 'Ocorreu um erro interno no servidor.',
      });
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
