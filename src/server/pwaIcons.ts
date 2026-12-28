import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const PUBLIC_DIR = path.resolve(process.cwd(), 'public');

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i] ?? 0;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function renderIconPng(size: number, maskable: boolean): Buffer {
  const raw = Buffer.alloc(size * (size * 4 + 1));
  const pad = maskable ? Math.round(size * 0.2) : Math.round(size * 0.14);
  const cornerRadius = maskable ? 0 : Math.round(size * 0.2);

  for (let y = 0; y < size; y++) {
    const rowOffset = y * (size * 4 + 1);
    raw[rowOffset] = 0; // filter none
    for (let x = 0; x < size; x++) {
      const idx = rowOffset + 1 + x * 4;

      // Rounded rect alpha check for non-maskable icons
      let inside = true;
      if (cornerRadius > 0) {
        const cx =
          x < cornerRadius ? cornerRadius : x >= size - cornerRadius ? size - cornerRadius - 1 : x;
        const cy =
          y < cornerRadius ? cornerRadius : y >= size - cornerRadius ? size - cornerRadius - 1 : y;
        const dx = x - cx;
        const dy = y - cy;
        if (dx * dx + dy * dy > cornerRadius * cornerRadius) {
          inside = false;
        }
      }

      if (!inside) {
        raw[idx] = 0;
        raw[idx + 1] = 0;
        raw[idx + 2] = 0;
        raw[idx + 3] = 0;
        continue;
      }

      // Academic blue gradient (#1D4ED8 -> #1E3A8A)
      const t = y / size;
      let r = Math.round(29 + (30 - 29) * t);
      let g = Math.round(78 + (58 - 78) * t);
      let b = Math.round(216 + (138 - 216) * t);

      // Draw crisp white open-book glyph centered inside safe zone
      const innerSize = size - pad * 2;
      const nx = (x - pad) / innerSize;
      const ny = (y - pad) / innerSize;

      if (nx >= 0 && nx <= 1 && ny >= 0 && ny <= 1) {
        const distCenter = Math.abs(nx - 0.5);
        const topCurve = 0.24 + (0.5 - Math.min(0.5, distCenter)) * -0.06;
        const bottomCurve = 0.78 + (0.5 - Math.min(0.5, distCenter)) * -0.06;
        const inBook =
          distCenter >= 0.025 &&
          distCenter <= 0.44 &&
          ny >= topCurve &&
          ny <= bottomCurve;

        // Bookmark lines on left & right pages
        const inLineLeft =
          nx >= 0.14 &&
          nx <= 0.4 &&
          ((ny >= 0.37 && ny <= 0.41) || (ny >= 0.48 && ny <= 0.52) || (ny >= 0.59 && ny <= 0.63));
        const inLineRight =
          nx >= 0.6 &&
          nx <= 0.86 &&
          ((ny >= 0.37 && ny <= 0.41) || (ny >= 0.48 && ny <= 0.52) || (ny >= 0.59 && ny <= 0.63));

        if (inBook) {
          if (inLineLeft || inLineRight) {
            r = 29;
            g = 78;
            b = 216;
          } else {
            r = 255;
            g = 255;
            b = 255;
          }
        }
      }

      raw[idx] = r;
      raw[idx + 1] = g;
      raw[idx + 2] = b;
      raw[idx + 3] = 255;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const idat = zlib.deflateSync(raw);

  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

export function ensurePwaIcons(): void {
  if (!fs.existsSync(PUBLIC_DIR)) {
    fs.mkdirSync(PUBLIC_DIR, { recursive: true });
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" role="img" aria-label="BiblioEchpro">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#1D4ED8"/>
      <stop offset="100%" stop-color="#1E3A8A"/>
    </linearGradient>
  </defs>
  <rect width="512" height="512" rx="102" fill="url(#bg)"/>
  <path d="M116 142c44-8 88 2 130 22v220c-42-20-86-30-130-22V142z" fill="#FFFFFF"/>
  <path d="M396 142c-44-8-88 2-130 22v220c42-20 86-30 130-22V142z" fill="#FFFFFF"/>
  <rect x="144" y="210" width="76" height="16" rx="8" fill="#1D4ED8"/>
  <rect x="144" y="252" width="76" height="16" rx="8" fill="#1D4ED8"/>
  <rect x="144" y="294" width="60" height="16" rx="8" fill="#1D4ED8"/>
  <rect x="292" y="210" width="76" height="16" rx="8" fill="#1D4ED8"/>
  <rect x="292" y="252" width="76" height="16" rx="8" fill="#1D4ED8"/>
  <rect x="292" y="294" width="60" height="16" rx="8" fill="#1D4ED8"/>
</svg>`;

  const iconFiles: Array<{ name: string; content: Buffer | string }> = [
    { name: 'icon.svg', content: svg },
    { name: 'pwa-192x192.png', content: renderIconPng(192, false) },
    { name: 'pwa-512x512.png', content: renderIconPng(512, false) },
    { name: 'pwa-maskable-512x512.png', content: renderIconPng(512, true) },
    { name: 'apple-touch-icon.png', content: renderIconPng(180, true) },
  ];

  for (const file of iconFiles) {
    const filePath = path.join(PUBLIC_DIR, file.name);
    if (!fs.existsSync(filePath)) {
      fs.writeFileSync(filePath, file.content);
    }
  }
}
