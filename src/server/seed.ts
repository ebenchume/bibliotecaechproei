import { count, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { announcements, books, catalogOptions } from '../db/schema.ts';
import { ensureSamplePdfs } from './pdfGenerator.ts';

const DEFAULT_SUBJECTS = [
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
];

const DEFAULT_CATEGORIES = [
  'Manuais',
  'Exames',
  'Fichas de apoio',
  'Romances',
  'Contos',
  'Poesia',
  'Cultura Geral',
];

export async function seedInitialCatalog(): Promise<void> {
  try {
    const generated = await ensureSamplePdfs();
    const byFile = new Map(generated.map((item) => [item.filename, item]));

    // Seed editable subjects & categories idempotently
    for (const name of DEFAULT_SUBJECTS) {
      await db
        .insert(catalogOptions)
        .values({ kind: 'subject', name })
        .onConflictDoNothing();
    }
    for (const name of DEFAULT_CATEGORIES) {
      await db
        .insert(catalogOptions)
        .values({ kind: 'category', name })
        .onConflictDoNothing();
    }

    // Seed initial books only if catalog is empty
    const [{ total }] = await db.select({ total: count() }).from(books);
    if (Number(total) === 0) {
      const physicsPdf = byFile.get('fisica-10-classe.pdf') ?? { byteLength: 0, pageCount: 6 };
      const contosPdf = byFile.get('contos-baia-inhambane.pdf') ?? { byteLength: 0, pageCount: 6 };
      const algebraPdf = byFile.get('algebra-funcoes-11.pdf') ?? { byteLength: 0, pageCount: 6 };

      await db.insert(books).values([
        {
          title: 'Manual de Física: Movimento e Energia',
          author: 'Prof. António Nhantumbo',
          description:
            'Guia escolar completo para a 10.ª classe sobre cinemática, movimento rectilíneo uniforme, leis de Newton, trabalho e conservação de energia, com exemplos do quotidiano em Massinga e exercícios resolvidos.',
          grade: '10.ª',
          subject: 'Física',
          category: 'Manuais',
          keywords: 'cinemática, velocidade, newton, energia, mecânica, exercícios',
          coverUrl: '/src/assets/images/cover_physics_10_1798465543874.jpg',
          pdfFilename: 'fisica-10-classe.pdf',
          pageCount: physicsPdf.pageCount,
          fileSizeBytes: physicsPdf.byteLength,
          allowDownload: true,
          licenseType: 'Licença aberta (CC)',
          sourceInfo:
            'Obra fictícia de exemplo sob licença CC BY-NC-SA 4.0, preparada para demonstração da Biblioteca Online – Escola Secundária echpro, ei.',
          readCount: 48,
          isNew: true,
        },
        {
          title: 'Contos da Baía de Inhambane',
          author: 'Helena Mandlate',
          description:
            'Coletânea de contos leves e poéticos sobre juventude, o mar de Inhambane, tardes de chuva na biblioteca e a força das palavras. Ideal para leitura diária e trabalhos de interpretação de texto.',
          grade: '9.ª',
          subject: 'Português',
          category: 'Contos',
          keywords: 'leitura diária, inhambane, massinga, narrativas, glossário, escrita',
          coverUrl: '/src/assets/images/cover_contos_inhambane_1798465544596.jpg',
          pdfFilename: 'contos-baia-inhambane.pdf',
          pageCount: contosPdf.pageCount,
          fileSizeBytes: contosPdf.byteLength,
          allowDownload: true,
          licenseType: 'Licença aberta (CC)',
          sourceInfo:
            'Coletânea fictícia sob licença aberta CC BY-NC-SA 4.0, cedida para incentivo à leitura escolar na Escola Secundária echpro, ei.',
          readCount: 73,
          isNew: true,
        },
        {
          title: 'Álgebra e Funções para o 2.º Ciclo',
          author: 'Eng.º Mateus Cossa',
          description:
            'Manual objetivo para estudantes da 11.ª classe focado em domínio de funções, parábolas, vértice, polinómios, teorema do resto e inequações do segundo grau. Apenas leitura integrada na plataforma.',
          grade: '11.ª',
          subject: 'Matemática',
          category: 'Manuais',
          keywords: 'funções, parábola, polinómios, inequações, exame, álgebra',
          coverUrl: '/src/assets/images/cover_algebra_11_1798465544602.jpg',
          pdfFilename: 'algebra-funcoes-11.pdf',
          pageCount: algebraPdf.pageCount,
          fileSizeBytes: algebraPdf.byteLength,
          allowDownload: false,
          licenseType: 'Autorizado pelo autor/editora',
          sourceInfo:
            'Obra fictícia autorizada pelo autor exclusivamente para leitura online protegida na Biblioteca Online – Escola Secundária echpro, ei (sem descarregamento externo).',
          readCount: 62,
          isNew: false,
        },
      ]);
    }

    // Ensure the sample 12.ª classe Exam & Guide PDF exists even on already-seeded DBs
    const existingExam = await db
      .select({ id: books.id })
      .from(books)
      .where(eq(books.pdfFilename, 'exame-modelo-matematica-12.pdf'))
      .limit(1);
    if (existingExam.length === 0) {
      const examPdf = byFile.get('exame-modelo-matematica-12.pdf') ?? {
        byteLength: 0,
        pageCount: 4,
      };
      await db.insert(books).values({
        title: 'Exame Modelo de Matemática – 12.ª Classe',
        author: 'Comissão de Matemática – echpro, ei',
        description:
          'Proposta de preparação para o exame da 12.ª classe com questões de equações exponenciais, logaritmos, progressões e limites, acompanhada de guia de correcção resumido.',
        grade: '12.ª',
        subject: 'Matemática',
        category: 'Exames',
        keywords: 'exame, correcção, guia, logaritmos, limites, progressões, 12.ª',
        coverUrl: '/src/assets/images/cover_algebra_11_1798465544602.jpg',
        pdfFilename: 'exame-modelo-matematica-12.pdf',
        pageCount: examPdf.pageCount,
        fileSizeBytes: examPdf.byteLength,
        allowDownload: true,
        licenseType: 'Licença aberta (CC)',
        sourceInfo:
          'Ficha fictícia de exames e correcção sob licença CC BY-NC-SA 4.0, preparada para demonstração da Biblioteca Online – Escola Secundária echpro, ei.',
        readCount: 54,
        isNew: true,
      });
    }

    // Seed 1 welcoming library notice if table is empty
    const [{ annTotal }] = await db.select({ annTotal: count() }).from(announcements);
    if (Number(annTotal) === 0) {
      await db.insert(announcements).values({
        title: 'Bem-vindos à Biblioteca Online – Nova secção de Exames e Fichas',
        body: 'Já podem consultar provas modelo com guia de correcção para preparação da 10.ª e 12.ª classe e guardar apontamentos pessoais dentro do leitor de PDF.',
        pinned: true,
      });
    }
  } catch (error) {
    console.error('Erro ao inicializar catálogo de exemplo:', error);
  }
}
