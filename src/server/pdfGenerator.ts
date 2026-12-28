import fs from 'node:fs';
import path from 'node:path';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

export const PDF_STORAGE_DIR = path.resolve(process.cwd(), 'data', 'pdfs');

interface PdfPageSpec {
  heading: string;
  chapter?: string;
  paragraphs: string[];
  callout?: { title: string; body: string };
}

interface PdfBookSpec {
  filename: string;
  title: string;
  subtitle: string;
  author: string;
  grade: string;
  subject: string;
  license: string;
  source: string;
  pages: PdfPageSpec[];
}

function wrapText(text: string, maxChars: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxChars) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

// Keep characters supported by WinAnsi (StandardFonts.Helvetica)
function sanitizeWinAnsi(str: string): string {
  return str
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u00AA/g, 'a.')
    .replace(/\u00BA/g, 'o.')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '');
}

async function buildBookPdf(spec: PdfBookSpec): Promise<{ byteLength: number; pageCount: number }> {
  const doc = await PDFDocument.create();
  doc.setTitle(sanitizeWinAnsi(spec.title));
  doc.setAuthor(sanitizeWinAnsi(spec.author));
  doc.setSubject(sanitizeWinAnsi(`${spec.subject} - ${spec.grade}`));
  doc.setCreator('Biblioteca Online - Escola Secundaria echpro, ei');

  const fontRegular = await doc.embedFont(StandardFonts.Helvetica);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const fontItalic = await doc.embedFont(StandardFonts.HelveticaOblique);

  const pageWidth = 595.28; // A4
  const pageHeight = 841.89;
  const marginX = 56;
  const contentWidth = pageWidth - marginX * 2;

  const navy = rgb(0.06, 0.09, 0.16);
  const blue = rgb(0.11, 0.31, 0.85);
  const softBlue = rgb(0.93, 0.96, 1.0);
  const slate = rgb(0.32, 0.39, 0.48);
  const border = rgb(0.85, 0.89, 0.94);

  // Page 1: Cover page
  const cover = doc.addPage([pageWidth, pageHeight]);
  cover.drawRectangle({ x: 0, y: 0, width: pageWidth, height: pageHeight, color: rgb(0.98, 0.99, 1) });
  cover.drawRectangle({ x: 0, y: pageHeight - 190, width: pageWidth, height: 190, color: blue });

  cover.drawText(sanitizeWinAnsi('ESCOLA SECUNDARIA ECHPRO, EI'), {
    x: marginX,
    y: pageHeight - 70,
    size: 11,
    font: fontBold,
    color: rgb(0.85, 0.92, 1),
  });
  cover.drawText(sanitizeWinAnsi('Vila de Massinga - Inhambane, Mocambique'), {
    x: marginX,
    y: pageHeight - 90,
    size: 10,
    font: fontRegular,
    color: rgb(0.85, 0.92, 1),
  });
  cover.drawText(sanitizeWinAnsi(`${spec.subject} | ${spec.grade} Classe`), {
    x: marginX,
    y: pageHeight - 140,
    size: 14,
    font: fontBold,
    color: rgb(1, 1, 1),
  });

  const titleLines = wrapText(sanitizeWinAnsi(spec.title), 28);
  let ty = pageHeight - 285;
  for (const line of titleLines) {
    cover.drawText(line, { x: marginX, y: ty, size: 28, font: fontBold, color: navy });
    ty -= 36;
  }

  ty -= 12;
  const subLines = wrapText(sanitizeWinAnsi(spec.subtitle), 56);
  for (const line of subLines) {
    cover.drawText(line, { x: marginX, y: ty, size: 14, font: fontItalic, color: slate });
    ty -= 20;
  }

  cover.drawLine({
    start: { x: marginX, y: 240 },
    end: { x: pageWidth - marginX, y: 240 },
    thickness: 1,
    color: border,
  });

  cover.drawText(sanitizeWinAnsi('Autoria'), {
    x: marginX,
    y: 210,
    size: 10,
    font: fontBold,
    color: blue,
  });
  cover.drawText(sanitizeWinAnsi(spec.author), {
    x: marginX,
    y: 190,
    size: 15,
    font: fontBold,
    color: navy,
  });

  cover.drawText(sanitizeWinAnsi('Licenca e Fonte'), {
    x: marginX,
    y: 145,
    size: 10,
    font: fontBold,
    color: blue,
  });
  const licLines = wrapText(sanitizeWinAnsi(`${spec.license} - ${spec.source}`), 72);
  let ly = 127;
  for (const line of licLines) {
    cover.drawText(line, { x: marginX, y: ly, size: 10, font: fontRegular, color: slate });
    ly -= 14;
  }

  cover.drawText(sanitizeWinAnsi('Biblioteca Online - Desenvolvido por echpro, ei (Exemplo Ficticio)'), {
    x: marginX,
    y: 48,
    size: 9,
    font: fontRegular,
    color: slate,
  });

  // Content pages
  const totalPages = spec.pages.length + 1;
  spec.pages.forEach((p, idx) => {
    const page = doc.addPage([pageWidth, pageHeight]);
    const pageNum = idx + 2;

    // Running header
    page.drawText(sanitizeWinAnsi(spec.title), {
      x: marginX,
      y: pageHeight - 40,
      size: 9,
      font: fontRegular,
      color: slate,
    });
    page.drawText(sanitizeWinAnsi(`${spec.subject} - ${spec.grade}`), {
      x: pageWidth - marginX - 110,
      y: pageHeight - 40,
      size: 9,
      font: fontRegular,
      color: slate,
    });
    page.drawLine({
      start: { x: marginX, y: pageHeight - 48 },
      end: { x: pageWidth - marginX, y: pageHeight - 48 },
      thickness: 0.75,
      color: border,
    });

    let y = pageHeight - 86;

    if (p.chapter) {
      page.drawText(sanitizeWinAnsi(p.chapter), {
        x: marginX,
        y,
        size: 10,
        font: fontBold,
        color: blue,
      });
      y -= 20;
    }

    const headLines = wrapText(sanitizeWinAnsi(p.heading), 40);
    for (const line of headLines) {
      page.drawText(line, { x: marginX, y, size: 20, font: fontBold, color: navy });
      y -= 26;
    }

    y -= 10;

    for (const paragraph of p.paragraphs) {
      const lines = wrapText(sanitizeWinAnsi(paragraph), 78);
      for (const line of lines) {
        if (y < 90) break;
        page.drawText(line, {
          x: marginX,
          y,
          size: 11.5,
          font: fontRegular,
          color: navy,
        });
        y -= 18;
      }
      y -= 10;
    }

    if (p.callout && y > 130) {
      const callLines = wrapText(sanitizeWinAnsi(p.callout.body), 70);
      const boxHeight = 36 + callLines.length * 16;
      const boxY = Math.max(92, y - boxHeight);

      page.drawRectangle({
        x: marginX,
        y: boxY,
        width: contentWidth,
        height: boxHeight,
        color: softBlue,
        borderColor: border,
        borderWidth: 1,
      });
      page.drawText(sanitizeWinAnsi(p.callout.title), {
        x: marginX + 16,
        y: boxY + boxHeight - 20,
        size: 11,
        font: fontBold,
        color: blue,
      });
      let cy = boxY + boxHeight - 38;
      for (const line of callLines) {
        page.drawText(line, {
          x: marginX + 16,
          y: cy,
          size: 10.5,
          font: fontRegular,
          color: navy,
        });
        cy -= 15.5;
      }
    }

    // Running footer
    page.drawLine({
      start: { x: marginX, y: 58 },
      end: { x: pageWidth - marginX, y: 58 },
      thickness: 0.75,
      color: border,
    });
    page.drawText(sanitizeWinAnsi('Biblioteca Online - Escola Secundaria echpro, ei'), {
      x: marginX,
      y: 40,
      size: 9,
      font: fontRegular,
      color: slate,
    });
    page.drawText(sanitizeWinAnsi(`Pagina ${pageNum} de ${totalPages}`), {
      x: pageWidth - marginX - 75,
      y: 40,
      size: 9,
      font: fontBold,
      color: blue,
    });
  });

  const pdfBytes = await doc.save({ useObjectStreams: true });
  const filePath = path.join(PDF_STORAGE_DIR, spec.filename);
  fs.writeFileSync(filePath, pdfBytes);

  return {
    byteLength: pdfBytes.byteLength,
    pageCount: totalPages,
  };
}

export const SAMPLE_BOOKS: PdfBookSpec[] = [
  {
    filename: 'fisica-10-classe.pdf',
    title: 'Manual de Fisica: Movimento e Energia',
    subtitle: 'Caderno de estudo ilustrado para o 1o Ciclo e preparacao escolar',
    author: 'Prof. Antonio Nhantumbo',
    grade: '10a',
    subject: 'Fisica',
    license: 'Licenca aberta (CC BY-NC-SA 4.0)',
    source: 'Material didatico ficticio produzido para a Escola Secundaria echpro, ei (Massinga).',
    pages: [
      {
        chapter: 'Unidade 1',
        heading: 'Cinematica e Velocidade Media',
        paragraphs: [
          'A cinematica estuda o movimento dos corpos sem se preocupar inicialmente com as causas que o provocam. Para descrever a deslocacao de uma bicicleta pela Estrada Nacional em Massinga, precisamos de definir um referencial, uma trajectoria e o intervalo de tempo decorrido.',
          'A velocidade media (vm) resulta do quociente entre a distancia percorrida (delta s) e o intervalo de tempo gasto (delta t). No Sistema Internacional (SI), a unidade de velocidade e o metro por segundo (m/s), embora no quotidiano usemos com frequencia o quilometro por hora (km/h).',
          'Para converter de km/h para m/s dividimos o valor por 3,6. De forma inversa, para converter de m/s para km/h multiplicamos por 3,6. Por exemplo, uma viatura que circula a 72 km/h desloca-se exatamente a 20 m/s.',
        ],
        callout: {
          title: 'Formula essencial',
          body: 'vm = delta s / delta t   |   1 m/s = 3,6 km/h. Lembre-se de uniformizar sempre as unidades antes de efetuar os calculos.',
        },
      },
      {
        chapter: 'Unidade 1',
        heading: 'Movimento Rectilineo Uniforme (MRU)',
        paragraphs: [
          'Dizemos que um movel realiza um Movimento Rectilineo Uniforme quando percorre uma trajectoria em linha recta com velocidade constante e nao nula. Isto significa que percorre distancias iguais em intervalos de tempo iguais.',
          'A equacao horaria do espaco no MRU e s = s0 + v . t, onde s0 representa a posicao inicial do corpo no instante t = 0 s. Quando representamos esta relacao num grafico espaco versus tempo, obtemos uma linha recta cuja inclinacao traduz o valor da velocidade.',
          'No dia a dia de Inhambane, podemos aproximar o movimento de um barco a motor em aguas calmas, mantendo a rotacao constante, como um exemplo pratico de MRU durante curtos periodos.',
        ],
        callout: {
          title: 'Exercicio rapido',
          body: 'Um aluno sai de casa a pe (s0 = 0) a velocidade constante de 1,5 m/s. Que distancia percorre em 10 minutos (600 s)? Resposta: s = 1,5 x 600 = 900 metros.',
        },
      },
      {
        chapter: 'Unidade 2',
        heading: 'Leis de Newton e Forca Resultante',
        paragraphs: [
          'A Primeira Lei de Newton (Principio da Inercia) ensina que um corpo em repouso tende a permanecer em repouso, e um corpo em movimento tende a manter velocidade constante, enquanto nenhuma forca resultante atuar sobre ele.',
          'A Segunda Lei de Newton estabelece que a forca resultante aplicada a um corpo e proporcional a aceleracao que este adquire: Fr = m . a. A unidade de forca no SI e o Newton (N).',
          'A Terceira Lei (Accao e Reaccao) lembra que toda a accao corresponde uma reaccao de igual intensidade, mesma direccao e sentido contrario, aplicadas em corpos diferentes.',
        ],
        callout: {
          title: 'Aplicacao pratica',
          body: 'Quando empurra um livro sobre a carteira da biblioteca, o livro exerce igualmente uma forca sobre a sua mao em sentido oposto.',
        },
      },
      {
        chapter: 'Unidade 3',
        heading: 'Trabalho, Energia Cinetica e Conservacao',
        paragraphs: [
          'Em Fisica, diz-se que uma forca realiza trabalho mecanico quando provoca o deslocamento de um corpo na direccao dessa forca. A unidade de trabalho e energia no Sistema Internacional e o Joule (J).',
          'A energia cinetica esta associada ao movimento (Ec = 1/2 m v^2) e a energia potencial gravitica depende da altura do corpo em relacao a um nivel de referencia (Ep = m g h).',
          'Na ausencia de atrito, a energia mecanica total (Em = Ec + Ep) conserva-se. Nos paineis solares utilizados na escola, a energia luminosa do Sol transforma-se diretamente em energia eletrica util para a sala de informatica.',
        ],
        callout: {
          title: 'Nota de revisao',
          body: 'Duplicar a velocidade de um objeto quadruplica a sua energia cinetica, pois a velocidade aparece elevada ao quadrado.',
        },
      },
      {
        chapter: 'Autoavaliacao',
        heading: 'Questoes de Consolidacao',
        paragraphs: [
          '1. Explique com palavras proprias a diferenca entre trajectoria e deslocamento, dando um exemplo do percurso ate a escola em Massinga.',
          '2. Um ciclista percorre 18 km em 1 hora. Determine a sua velocidade media em km/h e em m/s.',
          '3. Um saco de livros tem massa de 4 kg. Qual e o seu peso considerando g = 10 m/s^2? Resposta: P = 4 x 10 = 40 N.',
          '4. Indique duas transformacoes de energia presentes numa lanterna alimentada por pilhas e explique a importancia da poupanca de energia na comunidade.',
        ],
      },
    ],
  },
  {
    filename: 'contos-baia-inhambane.pdf',
    title: 'Contos da Baia de Inhambane',
    subtitle: 'Cinco narrativas curtas sobre juventude, mar e memoria costeira',
    author: 'Helena Mandlate',
    grade: '9a',
    subject: 'Portugues',
    license: 'Licenca aberta (CC BY-NC-SA 4.0)',
    source: 'Coletanea ficticia de leitura escolar disponibilizada para a Biblioteca echpro, ei.',
    pages: [
      {
        chapter: 'Conto 1',
        heading: 'O Barco de Vela Branca',
        paragraphs: [
          'Todas as manhas, antes de o sino da escola tocar, Tomas observava os barcos que saiam pela baia levando pescadores e sonhos amarrados a cordas de sisal. A luz do nascer do sol pintava a agua de azul claro e dourado.',
          'Num sabado de mare mansa, o avo pediu-lhe ajuda para reparar a vela antiga. Enquanto cosiam o tecido resistente, o velho contou historias do tempo em que aprendeu a ler as estrelas e a reconhecer o vento que anuncia chuva.',
          'Tomas percebeu que cada linha do mapa desenhado pelo avo se parecia com um capitulo dos livros de Geografia que lia na biblioteca. A sabedoria antiga e a escola caminhavam juntas na mesma mare.',
        ],
        callout: {
          title: 'Para refletir',
          body: 'Que semelhanças encontra entre a forma como o avo le o mar e a forma como um estudante interpreta um texto?',
        },
      },
      {
        chapter: 'Conto 2',
        heading: 'A Sombra do Cajueiro',
        paragraphs: [
          'No quintal de Dona Esperanca crescia um cajueiro largo cuja sombra servia de sala de estudo a quatro vizinhos. Ali, com cadernos abertos sobre uma esteira, preparavam os trabalhos de Portugues e Matematica.',
          'Quando o vento sacudia as folhas, caia um silencio doce interrompido apenas pelo riso das criancas mais novas. Ninguem se lembrava de ter comecado aquela tradicao, mas todos sabiam que faltar ao grupo significava perder uma boa explicacao.',
          'Certo dia, levaram um pequeno livro de poesia para ler em voz alta. As palavras ganharam um ritmo novo misturado ao cheiro a caju maduro e a brisa vinda de leste.',
        ],
      },
      {
        chapter: 'Conto 3',
        heading: 'O Caderno de Palavras Encontradas',
        paragraphs: [
          'Amira guardava no fundo da mochila um caderno de capa azul onde copiava todas as palavras bonitas ou desconhecidas que ouvia nas aulas. Ao lado de cada termo escrevia o significado e uma frase inventada por ela.',
          'Meses depois, durante uma redacao escolar sobre a vila de Massinga, recorreu ao caderno e descobriu como tinha alargado o seu vocabulario. O texto falava de estradas vermelhas, mercados vibrantes e bibliotecas acolhedoras.',
          'A professora leu a composicao para a turma inteira e desafiou cada colega a construir o seu proprio dicionario de bolso.',
        ],
        callout: {
          title: 'Sugestao de leitura ativa',
          body: 'Anote tres palavras novas deste conto e utilize-as numa frase sobre a sua comunidade ou os seus estudos.',
        },
      },
      {
        chapter: 'Conto 4',
        heading: 'A Chuvada de Fevereiro',
        paragraphs: [
          'A chuva chegou sem avisar, batendo com forca nos telhados de zinco e enchendo o ar com o aroma da terra molhada. Os alunos correram para a varanda da biblioteca, rindo enquanto sacudiam as gotas dos uniformes.',
          'Enquanto esperavam a passagem da trovoada, o bibliotecario abriu uma caixa de mapas antigos e contos mocambicanos. O que poderia ter sido uma espera demorada transformou-se numa tarde inesquecivel de descobertas.',
          'Quando o ceu voltou a abrir, o arco-iris atravessou o horizonte inteiro como se ligasse o fim de um capitulo ao inicio de outro.',
        ],
      },
      {
        chapter: 'Glossario e Atividades',
        heading: 'Compreensao e Expressao Escrita',
        paragraphs: [
          'Vocabulario do livro: Sisal (fibra vegetal resistente usada em cordas); Brisa (vento suave junto a costa); Mare (movimento periodico de subida e descida das aguas do mar).',
          'Atividade 1: Escolha o seu conto favorito e resuma-o em cinco frases, identificando o espaco, o tempo e a personagem principal.',
          'Atividade 2: Escreva um pequeno texto narrativo (12 a 15 linhas) inspirado num lugar importante de Massinga ou da sua aldeia.',
          'Atividade 3: Use a funcao de marcadores do leitor digital para assinalar a passagem que mais o inspirou.',
        ],
      },
    ],
  },
  {
    filename: 'algebra-funcoes-11.pdf',
    title: 'Algebra e Funcoes para o 2o Ciclo',
    subtitle: 'Guia pratico de equacoes, polinomios e funcoes quadraticas',
    author: 'Eng. Mateus Cossa',
    grade: '11a',
    subject: 'Matematica',
    license: 'Autorizado pelo autor/editora',
    source: 'Obra ficticia cedida exclusivamente para leitura interna na Biblioteca Online echpro, ei.',
    pages: [
      {
        chapter: 'Capitulo 1',
        heading: 'Nocao de Funcao e Dominio',
        paragraphs: [
          'Uma funcao f de um conjunto A em um conjunto B e uma correspondencia que associa a cada elemento x de A um unico elemento y = f(x) de B. O conjunto A chama-se dominio e o conjunto dos valores efetivamente assumidos chama-se contradominio.',
          'Na resolucao de problemas reais, o dominio deve respeitar restricoes algebricas e praticas: nao podemos dividir por zero nem extrair raiz quadrada de numeros negativos no conjunto dos numeros reais.',
          'Por exemplo, na funcao f(x) = 1 / (x - 3), o denominador anula-se quando x = 3. Logo, o dominio e D = R \\ {3}.',
        ],
        callout: {
          title: 'Regra de ouro',
          body: 'Antes de esbocar qualquer grafico, verifique o dominio, os zeros da funcao e a interseccao com o eixo das ordenadas (x = 0).',
        },
      },
      {
        chapter: 'Capitulo 2',
        heading: 'Funcao Quadratica e Vertice da Parabola',
        paragraphs: [
          'A funcao quadratica tem a forma geral f(x) = ax^2 + bx + c, com a diferente de zero. O seu grafico e uma parabola com concavidade voltada para cima se a > 0, ou voltada para baixo se a < 0.',
          'O discriminante delta = b^2 - 4ac indica quantos zeros reais a funcao possui: dois zeros distintos se delta > 0, um zero duplo se delta = 0 e nenhum zero real se delta < 0.',
          'As coordenadas do vertice sao dadas por xv = -b / (2a) e yv = -delta / (4a). O vertice corresponde ao valor minimo (se a > 0) ou maximo (se a < 0) da funcao.',
        ],
        callout: {
          title: 'Exemplo resolvido',
          body: 'Para f(x) = x^2 - 4x + 3: delta = 16 - 12 = 4. Zeros: x = 1 e x = 3. Vertice: V(2, -1), que e o minimo da parabola.',
        },
      },
      {
        chapter: 'Capitulo 3',
        heading: 'Polinomios e Teorema do Resto',
        paragraphs: [
          'Um polinomio P(x) e uma expressao algebrica formada pela soma de monomios com expoentes inteiros nao negativos. O grau do polinomio corresponde ao maior expoente cujo coeficiente seja diferente de zero.',
          'Pelo Teorema do Resto, o resto da divisao de um polinomio P(x) pelo binomio (x - a) e igual ao valor numerico P(a). Quando P(a) = 0, dizemos que a e raiz do polinomio e que P(x) e divisivel por (x - a).',
          'Esta propriedade acelera a factorizacao de expressoes cubicas e simplifica a resolucao de equacoes polinomiais em exames nacionais.',
        ],
      },
      {
        chapter: 'Capitulo 4',
        heading: 'Sistemas de Equacoes e Inequacoes',
        paragraphs: [
          'Resolver um sistema de duas equacoes lineares significa encontrar o par ordenado (x, y) que satisfaz simultaneamente ambas as igualdades. Os metodos mais comuns sao o de substituicao, o de adicao ordenada e o metodo grafico.',
          'Nas inequacoes do segundo grau, comecamos por determinar os zeros da expressao e estudar o sinal da parabola ao longo da recta real. A solucao e expressa habitualmente na forma de intervalos.',
          'Exemplo: para x^2 - 4 > 0, os zeros sao -2 e 2. Como a = 1 > 0, a funcao e positiva para x < -2 ou x > 2.',
        ],
      },
      {
        chapter: 'Exercicios Propostos',
        heading: 'Ficha de Treino - Preparacao',
        paragraphs: [
          '1. Determine o dominio real da funcao g(x) = raiz(x - 5) e explique o raciocinio seguido.',
          '2. Estude o sinal e determine o vertice da parabola definida por f(x) = -x^2 + 6x - 5.',
          '3. Calcule o resto da divisao de P(x) = x^3 - 2x^2 + x - 4 por (x - 2). Resposta: P(2) = -2.',
          '4. Nota de direitos: este livro permite apenas leitura online na plataforma escolar, por orientacao do administrador da biblioteca.',
        ],
      },
    ],
  },
  {
    filename: 'exame-modelo-matematica-12.pdf',
    title: 'Exame Modelo de Matematica - 12a Classe',
    subtitle: 'Proposta de preparacao com guia de correccao passo a passo',
    author: 'Comissao de Matematica - echpro, ei',
    grade: '12a',
    subject: 'Matematica',
    license: 'Licenca aberta (CC BY-NC-SA 4.0)',
    source: 'Ficha ficticia de preparacao de exames elaborada para a Escola Secundaria echpro, ei.',
    pages: [
      {
        chapter: 'Grupo I',
        heading: 'Equacoes Exponenciais e Logaritmicas',
        paragraphs: [
          '1. Resolva em R a equacao exponencial: 2^(x+1) = 32.',
          '2. Calcule o valor numerico de log2(16) + log3(9) - log10(100).',
          '3. Determine o dominio da funcao h(x) = log2(x - 4) e represente o intervalo solucao.',
        ],
        callout: {
          title: 'Dica de revisao',
          body: 'Escreva sempre ambos os membros na mesma base nas equacoes exponenciais e verifique as condicoes de existencia dos logaritmos.',
        },
      },
      {
        chapter: 'Grupo II',
        heading: 'Sucessoes e Limites',
        paragraphs: [
          '4. Dada a progressao aritmetica (3, 7, 11, ...), calcule o 20o termo e a soma dos primeiros 15 termos.',
          '5. Calcule o limite quando n tende para infinito de (3n^2 + 5) / (n^2 - 2n).',
          '6. Explique com um exemplo simples a diferenca entre uma progressao aritmetica e uma progressao geometrica.',
        ],
      },
      {
        chapter: 'Guia de Correccao',
        heading: 'Resolucoes Resumidas',
        paragraphs: [
          'Questao 1: 2^(x+1) = 2^5 => x + 1 = 5 => x = 4.',
          'Questao 2: log2(16) = 4; log3(9) = 2; log10(100) = 2. Resultado: 4 + 2 - 2 = 4.',
          'Questao 3: x - 4 > 0 => x > 4, logo D = ]4, +infinito[.',
          'Questao 4: a20 = 3 + 19 x 4 = 79. Soma dos 15 primeiros: a15 = 3 + 14 x 4 = 59; S15 = (3 + 59) x 15 / 2 = 465.',
          'Questao 5: Dividindo numerador e denominador por n^2, o limite e igual a 3.',
        ],
      },
    ],
  },
];

export async function ensureSamplePdfs(): Promise<
  Array<{ filename: string; byteLength: number; pageCount: number }>
> {
  if (!fs.existsSync(PDF_STORAGE_DIR)) {
    fs.mkdirSync(PDF_STORAGE_DIR, { recursive: true });
  }

  const results: Array<{ filename: string; byteLength: number; pageCount: number }> = [];

  for (const spec of SAMPLE_BOOKS) {
    const filePath = path.join(PDF_STORAGE_DIR, spec.filename);
    if (fs.existsSync(filePath)) {
      const stat = fs.statSync(filePath);
      const existingBytes = fs.readFileSync(filePath);
      let pageCount = spec.pages.length + 1;
      try {
        const parsed = await PDFDocument.load(existingBytes);
        pageCount = parsed.getPageCount();
      } catch {
        // Re-generate if corrupted
        const built = await buildBookPdf(spec);
        results.push({ filename: spec.filename, ...built });
        continue;
      }
      results.push({ filename: spec.filename, byteLength: stat.size, pageCount });
    } else {
      const built = await buildBookPdf(spec);
      results.push({ filename: spec.filename, ...built });
    }
  }

  return results;
}
