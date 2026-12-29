#!/usr/bin/env node
/**
 * Generate small, original test fixtures under testdata/fixtures/.
 * Titles and authors are fixture names, not real publications.
 */
import { crc32, deflateRawSync, deflateSync } from 'node:zlib';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outRoot = path.join(repoRoot, 'testdata', 'fixtures');

const BOOK_TITLE = 'Fixture Book';
const BOOK_AUTHOR = 'Fixture Author';
const PAPER_TITLE = 'Fixture Paper';
const PAPER_AUTHOR = 'Fixture Author';
const CHAPTER_TEXT = 'This is a generated fixture chapter for xrxtzz_reader tests.';

function u16(value) {
  const buf = Buffer.alloc(2);
  buf.writeUInt16LE(value);
  return buf;
}

function u32(value) {
  const buf = Buffer.alloc(4);
  buf.writeUInt32LE(value >>> 0);
  return buf;
}

function dosDateTime(date = new Date('2026-01-01T00:00:00Z')) {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + 1;
  const day = date.getUTCDate();
  const hours = date.getUTCHours();
  const minutes = date.getUTCMinutes();
  const seconds = Math.floor(date.getUTCSeconds() / 2);
  return {
    time: (hours << 11) | (minutes << 5) | seconds,
    date: ((year - 1980) << 9) | (month << 5) | day,
  };
}

function zipArchive(entries) {
  const { time, date } = dosDateTime();
  const locals = [];
  const centrals = [];
  let offset = 0;

  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    const data = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data);
    const store = entry.store === true;
    const compressed = store ? data : deflateRawSync(data);
    const method = store ? 0 : 8;
    const crc = crc32(data) >>> 0;
    const local = Buffer.concat([
      Buffer.from('PK\x03\x04'),
      u16(20),
      u16(0),
      u16(method),
      u16(time),
      u16(date),
      u32(crc),
      u32(compressed.length),
      u32(data.length),
      u16(name.length),
      u16(0),
      name,
      compressed,
    ]);
    const central = Buffer.concat([
      Buffer.from('PK\x01\x02'),
      u16(20),
      u16(20),
      u16(0),
      u16(method),
      u16(time),
      u16(date),
      u32(crc),
      u32(compressed.length),
      u32(data.length),
      u16(name.length),
      u16(0),
      u16(0),
      u16(0),
      u16(0),
      u32(0),
      u32(offset),
      name,
    ]);
    locals.push(local);
    centrals.push(central);
    offset += local.length;
  }

  const centralDir = Buffer.concat(centrals);
  const eocd = Buffer.concat([
    Buffer.from('PK\x05\x06'),
    u16(0),
    u16(0),
    u16(entries.length),
    u16(entries.length),
    u32(centralDir.length),
    u32(offset),
    u16(0),
  ]);
  return Buffer.concat([...locals, centralDir, eocd]);
}

function buildEpub() {
  const container = `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>
`;
  const opf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" unique-identifier="bookid" version="2.0">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf">
    <dc:title>${BOOK_TITLE}</dc:title>
    <dc:creator opf:role="aut">${BOOK_AUTHOR}</dc:creator>
    <dc:language>en</dc:language>
    <dc:identifier id="bookid">fixture-book-0001</dc:identifier>
  </metadata>
  <manifest>
    <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
    <item id="chapter" href="chapter.xhtml" media-type="application/xhtml+xml"/>
  </manifest>
  <spine toc="ncx">
    <itemref idref="chapter"/>
  </spine>
</package>
`;
  const ncx = `<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
  <head>
    <meta name="dtb:uid" content="fixture-book-0001"/>
  </head>
  <docTitle><text>${BOOK_TITLE}</text></docTitle>
  <navMap>
    <navPoint id="navpoint-1" playOrder="1">
      <navLabel><text>Chapter 1</text></navLabel>
      <content src="chapter.xhtml"/>
    </navPoint>
  </navMap>
</ncx>
`;
  const chapter = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.1//EN" "http://www.w3.org/TR/xhtml11/DTD/xhtml11.dtd">
<html xmlns="http://www.w3.org/1999/xhtml">
  <head><title>${BOOK_TITLE}</title></head>
  <body>
    <h1>Chapter 1</h1>
    <p>${CHAPTER_TEXT}</p>
  </body>
</html>
`;

  return zipArchive([
    { name: 'mimetype', data: 'application/epub+zip', store: true },
    { name: 'META-INF/container.xml', data: container },
    { name: 'OEBPS/content.opf', data: opf },
    { name: 'OEBPS/toc.ncx', data: ncx },
    { name: 'OEBPS/chapter.xhtml', data: chapter },
  ]);
}

function pdfEscape(text) {
  return text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function buildPdf({ title, author, heading, body }) {
  const stream = [
    'BT',
    '/F1 18 Tf',
    '72 720 Td',
    `(${pdfEscape(heading)}) Tj`,
    '0 -28 Td',
    '/F1 12 Tf',
    `(${pdfEscape(body)}) Tj`,
    'ET',
  ].join('\n');

  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Title (${pdfEscape(title)}) /Author (${pdfEscape(author)}) /Creator (xrxtzz_reader gen-fixtures) >>`,
  ];

  const chunks = [Buffer.from('%PDF-1.4\n')];
  const offsets = [0];
  let position = chunks[0].length;
  objects.forEach((bodyText, index) => {
    const obj = Buffer.from(`${index + 1} 0 obj\n${bodyText}\nendobj\n`);
    offsets.push(position);
    chunks.push(obj);
    position += obj.length;
  });

  const xrefStart = position;
  const xref = [
    'xref',
    `0 ${objects.length + 1}`,
    '0000000000 65535 f ',
    ...offsets.slice(1).map((off) => `${String(off).padStart(10, '0')} 00000 n `),
    'trailer',
    `<< /Size ${objects.length + 1} /Root 1 0 R /Info 6 0 R >>`,
    'startxref',
    String(xrefStart),
    '%%EOF',
    '',
  ].join('\n');
  chunks.push(Buffer.from(xref));
  return Buffer.concat(chunks);
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])) >>> 0);
  return Buffer.concat([length, typeBuf, data, crcBuf]);
}

function buildPng(r, g, b) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(1, 0);
  ihdr.writeUInt32BE(1, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const raw = Buffer.from([0, r, g, b]);
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function writeFile(relPath, data) {
  const abs = path.join(outRoot, relPath);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, data);
}

function main() {
  fs.rmSync(outRoot, { recursive: true, force: true });
  fs.mkdirSync(outRoot, { recursive: true });

  writeFile(
    'README.md',
    `# Test fixtures

These files are generated by this repository. They are original sample files for
automated tests and local E2E, not third-party books.

Regenerate from the repository root:

\`\`\`bash
node scripts/gen-fixtures.mjs
\`\`\`

Contents:

- \`books/minimal.epub\` — legal EPUB with OPF metadata titled \`${BOOK_TITLE}\`
- \`books/minimal-book.pdf\` — one-page PDF titled \`${BOOK_TITLE}\`
- \`books/minimal.txt\` — short plain-text sample
- \`papers/minimal-paper.pdf\` — one-page PDF titled \`${PAPER_TITLE}\`
- \`manga/series-a/chapter-001/001.png\` and \`002.png\` — 1×1 PNG pages
- \`manga/chapter-001.cbz\` — the same two pages packed as CBZ

Private local books, if any, stay in \`test-libraries/\` and are not part of this set.
`,
  );

  writeFile('books/minimal.epub', buildEpub());
  writeFile(
    'books/minimal-book.pdf',
    buildPdf({
      title: BOOK_TITLE,
      author: BOOK_AUTHOR,
      heading: BOOK_TITLE,
      body: 'Generated fixture PDF for book intake tests.',
    }),
  );
  writeFile(
    'books/minimal.txt',
    `${BOOK_TITLE}\n\nThis file verifies TXT intake.\n`,
  );
  writeFile(
    'papers/minimal-paper.pdf',
    buildPdf({
      title: PAPER_TITLE,
      author: PAPER_AUTHOR,
      heading: PAPER_TITLE,
      body: 'Generated fixture PDF for paper intake tests.',
    }),
  );

  const page1 = buildPng(220, 40, 40);
  const page2 = buildPng(40, 80, 220);
  writeFile('manga/series-a/chapter-001/001.png', page1);
  writeFile('manga/series-a/chapter-001/002.png', page2);
  writeFile(
    'manga/chapter-001.cbz',
    zipArchive([
      { name: '001.png', data: page1, store: true },
      { name: '002.png', data: page2, store: true },
    ]),
  );

  process.stdout.write(`wrote fixtures to ${path.relative(repoRoot, outRoot)}\n`);
}

main();
