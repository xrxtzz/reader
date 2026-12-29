import { Buffer } from 'node:buffer';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Smoke-tests the main API flows against a running server whose READER_MEDIA_ROOTS
// includes E2E_MEDIA_ROOT. Run with E2E_ADMIN_USER and E2E_ADMIN_PASS set.
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fixtureRoot = path.join(repoRoot, 'testdata/fixtures');
const baseURL = process.env.E2E_BASE_URL || 'http://127.0.0.1:8092';
const adminUser = process.env.E2E_ADMIN_USER || 'admin';
const adminPass = process.env.E2E_ADMIN_PASS || '';
const mediaRoot = path.resolve(process.env.E2E_MEDIA_ROOT || path.join(repoRoot, '.runtime-e2e-media'));
const bookPDF = process.env.E2E_BOOK_PDF || path.join(fixtureRoot, 'books/minimal-book.pdf');
const bookEPUB = process.env.E2E_BOOK_EPUB || path.join(fixtureRoot, 'books/minimal.epub');
const bookText = process.env.E2E_BOOK_TXT || path.join(fixtureRoot, 'books/minimal.txt');
const paperPDF = process.env.E2E_PAPER_PDF || path.join(fixtureRoot, 'papers/minimal-paper.pdf');
const mangaSeries = process.env.E2E_MANGA_DIR || path.join(fixtureRoot, 'manga/series-a');

const state = {
  token: '',
  userToken: '',
  checks: [],
};

function check(name, detail = '') {
  state.checks.push({ name, ok: true, detail });
}

async function request(method, apiPath, body, options = {}) {
  const headers = { ...(options.headers || {}) };
  const token = options.token === 'user' ? state.userToken : options.token === false ? '' : state.token;
  if (token) headers.Authorization = `Bearer ${token}`;
  const init = { method, headers };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }

  const response = await fetch(`${baseURL}${apiPath}`, init);
  const text = await response.text();
  let data;
  try {
    data = text ? JSON.parse(text) : undefined;
  } catch {
    data = text;
  }

  if (options.expectStatus != null) {
    if (response.status !== options.expectStatus) {
      throw new Error(`${method} ${apiPath} expected ${options.expectStatus}, got ${response.status}: ${text}`);
    }
    return data;
  }

  if (!response.ok) {
    throw new Error(`${method} ${apiPath} -> ${response.status}: ${text}`);
  }
  return data;
}

async function prepareFixtures() {
  const dirs = {
    books: path.join(mediaRoot, 'books'),
    papers: path.join(mediaRoot, 'papers'),
    manga: path.join(mediaRoot, 'manga'),
  };

  for (const dir of Object.values(dirs)) {
    await fs.rm(dir, { recursive: true, force: true });
    await fs.mkdir(dir, { recursive: true });
  }

  await fs.copyFile(bookEPUB, path.join(dirs.books, 'e2e-book.epub'));
  await fs.copyFile(bookPDF, path.join(dirs.books, 'e2e-book.pdf'));
  await fs.copyFile(bookText, path.join(dirs.books, 'e2e-text.txt'));
  await fs.copyFile(paperPDF, path.join(dirs.papers, 'e2e-paper.pdf'));
  await fs.cp(mangaSeries, path.join(dirs.manga, 'E2E Series'), { recursive: true });

  return dirs;
}

async function login() {
  const tokens = await request('POST', '/api/v1/auth/login', { username: adminUser, password: adminPass }, { token: false });
  if (!tokens.access_token || !tokens.refresh_token) {
    throw new Error('login did not return token pair');
  }
  state.token = tokens.access_token;
  check('AUTH-01 login API', `expires_in=${tokens.expires_in}`);

  const me = await request('GET', '/api/v1/auth/me');
  if (me.username !== adminUser || me.role !== 'admin') {
    throw new Error(`unexpected current user: ${JSON.stringify(me)}`);
  }
  check('AUTH-01 current user API', `${me.username}/${me.role}`);
}

async function ensureLibrary(name, type, libraryPath) {
  const libraries = await request('GET', '/api/v1/libraries');
  const existing = libraries.find((library) => library.name === name);
  if (existing) {
    await request('DELETE', `/api/v1/libraries/${existing.id}`);
  }

  const library = await request('POST', '/api/v1/libraries', {
    name,
    type,
    path: libraryPath,
    visibility: 'public',
    scan_mode: 'manual',
    writable: false,
    import_policy: 'reference',
    metadata_auto_fetch: false,
    metadata_provider_order: [],
    image_provider_order: [],
    metadata_apply_policy: 'fill_missing',
  });
  if (library.type !== type || library.path !== libraryPath) {
    throw new Error(`unexpected library payload: ${JSON.stringify(library)}`);
  }
  return library;
}

async function scanLibrary(library) {
  const ack = await request('POST', `/api/v1/libraries/${library.id}/scan`);
  if (!ack.job_id) {
    throw new Error(`scan did not return job id: ${JSON.stringify(ack)}`);
  }

  for (let attempt = 0; attempt < 40; attempt += 1) {
    const jobs = await request('GET', `/api/v1/jobs?resource_id=${encodeURIComponent(library.id)}`);
    const job = jobs.find((item) => item.id === ack.job_id);
    if (job && job.status !== 'queued' && job.status !== 'running') {
      if (job.status !== 'succeeded') {
        throw new Error(`scan failed for ${library.name}: ${JSON.stringify(job)}`);
      }
      return job;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`scan job did not finish for ${library.name}`);
}

async function createTagAndShelf(library, contentType, contentId) {
  const suffix = `${contentType}-${Date.now()}`;
  const base = `/api/v2/collections/${library.id}`;
  const item = { type: contentType, id: contentId };
  const itemPath = `${base}/items/${contentType}/${contentId}`;

  const tag = await request('POST', `${base}/tags`, { name: `e2e-${suffix}`, scope: 'personal' });
  await request('POST', `${itemPath}/tags`, { tag_id: tag.id });
  const shelf = await request('POST', `${base}/shelves`, { name: `e2e-${suffix}` });
  await request('POST', `${base}/shelves/${shelf.id}/items`, { item });

  const organization = await request('GET', `${itemPath}/organization`);
  if (!organization.tags.some((entry) => entry.id === tag.id) || !organization.shelves.some((entry) => entry.id === shelf.id)) {
    throw new Error(`${contentType} tag/shelf missing from organization summary: ${JSON.stringify(organization)}`);
  }
  const detail = await request('GET', `${base}/shelves/${shelf.id}`);
  if (detail.items[0]?.item.id !== contentId || !detail.items[0].item.title || detail.items[0].item.collection_id !== library.id) {
    throw new Error(`${contentType} shelf summary missing: ${JSON.stringify(detail)}`);
  }
  const tagged = await request('GET', `${base}/tags/${tag.id}/items`);
  if (tagged.data[0]?.id !== contentId) {
    throw new Error(`${contentType} tag items missing: ${JSON.stringify(tagged)}`);
  }

  await request('DELETE', `${base}/shelves/${shelf.id}/items/${contentType}/${contentId}`);
  await request('DELETE', `${itemPath}/tags/${tag.id}`);
  await request('DELETE', `${base}/shelves/${shelf.id}`);
  await request('DELETE', `${base}/tags/${tag.id}`);
  check(`ORG ${contentType}`, `collection tag/shelf create, attach, detach`);
}

function contentTitle(payload) {
  return payload.series ? payload.series.title : payload.title;
}

async function assertUnauthorizedUpdateBlocked(library, apiPath, body) {
  const before = contentTitle(await request('GET', apiPath));
  const username = `e2e-noaccess-${Date.now()}`;
  const user = await request('POST', '/api/v1/users', { username, password: 'password', role: 'user' });
  const loginResponse = await request('POST', '/api/v1/auth/login', { username, password: 'password' }, { token: false });
  state.userToken = loginResponse.access_token;

  try {
    const visible = await request('GET', `/api/v1/libraries/${library.id}`, undefined, { token: 'user' });
    if ('path' in visible || 'sources' in visible) {
      throw new Error(`${library.name} exposed storage paths to a non-admin user`);
    }
    await request('PUT', `/api/v1/libraries/${library.id}/access`, { visibility: 'private', access_user_ids: [] });
    await request('GET', apiPath, undefined, { token: 'user', expectStatus: 403 });
    await request('PUT', apiPath, body, { token: 'user', expectStatus: 403 });
    const after = contentTitle(await request('GET', apiPath));
    if (after !== before) {
      throw new Error(`unauthorized update changed ${apiPath}: before=${before} after=${after}`);
    }
    check('USER-02 unauthorized update blocked', `${apiPath} returned 403`);
  } finally {
    await request('PUT', `/api/v1/libraries/${library.id}/access`, { visibility: 'public', access_user_ids: [] }).catch(() => undefined);
    await request('DELETE', `/api/v1/users/${user.id}`).catch(() => undefined);
    state.userToken = '';
  }
}

async function assertUpdatedSearch(type, id, token) {
  const result = await request('GET', `/api/v1/search?q=${encodeURIComponent(token)}&type=${type}`);
  if (!result.results.some((item) => item.type === type && item.id === id)) {
    throw new Error(`${type} search did not include updated token ${token}: ${JSON.stringify(result)}`);
  }
}

async function testBooks(library) {
  const books = await request('GET', `/api/v1/books?library=${library.id}`);
  if (!books.data || books.data.length < 3) {
    throw new Error(`expected at least 3 scanned books, got ${JSON.stringify(books)}`);
  }
  if (!books.data.some((item) => item.format === 'txt')) {
    throw new Error(`expected TXT book to be scanned, got ${JSON.stringify(books.data)}`);
  }
  check('CAT-02 book browse API', `${books.data.length} books`);

  const book = books.data.find((item) => item.format === 'epub') || books.data[0];
  const detail = await request('GET', `/api/v1/books/${book.id}`);
  if (!detail.title || detail.id !== book.id) {
    throw new Error(`bad book detail: ${JSON.stringify(detail)}`);
  }
  check('DETAIL-B-01 book detail API', detail.title);

  const title = `E2EBookUpdated${Date.now()}`;
  const updated = await request('PUT', `/api/v1/books/${book.id}`, {
    title,
    author: 'E2E Author',
    metadata_locked: true,
  });
  if (updated.title !== title || updated.author !== 'E2E Author' || !updated.metadata_locked) {
    throw new Error(`book update did not persist: ${JSON.stringify(updated)}`);
  }
  check('CONTENT-API-01 book update API', updated.title);
  await assertUpdatedSearch('book', book.id, title);

  await request('PUT', `/api/v1/progress/book/${book.id}`, { progress: 0.45, position: 'e2e-book-position', is_finished: false });
  const progress = await request('GET', `/api/v1/progress/book/${book.id}`);
  if (Math.abs(progress.progress - 0.45) > 0.001 || progress.position !== 'e2e-book-position') {
    throw new Error(`book progress mismatch: ${JSON.stringify(progress)}`);
  }
  check('CONT-01 book progress API', `${progress.progress}`);

  const bookmark = await request('POST', `/api/v1/bookmarks/book/${book.id}`, { position: 'e2e-bookmark', note: 'E2E bookmark' });
  const bookmarks = await request('GET', `/api/v1/bookmarks/book/${book.id}`);
  if (!bookmarks.some((item) => item.id === bookmark.id)) {
    throw new Error(`bookmark not listed: ${JSON.stringify(bookmarks)}`);
  }
  await request('DELETE', `/api/v1/bookmarks/${bookmark.id}`);
  check('CONT-02 bookmark API', 'create/list/delete');

  await createTagAndShelf(library, 'book', book.id);
  await assertUnauthorizedUpdateBlocked(library, `/api/v1/books/${book.id}`, { title: 'Unauthorized update' });
  return { ...book, title };
}

async function testPapers(library) {
  const papers = await request('GET', `/api/v1/papers?library=${library.id}`);
  if (!papers.length) {
    throw new Error(`expected scanned paper, got ${JSON.stringify(papers)}`);
  }
  check('CAT-04 paper browse API', `${papers.length} papers`);

  const paper = papers[0];
  const detail = await request('GET', `/api/v1/papers/${paper.id}`);
  if (!detail.title || detail.id !== paper.id) {
    throw new Error(`bad paper detail: ${JSON.stringify(detail)}`);
  }
  check('DETAIL-P-01 paper detail API', detail.title);

  const title = `E2EPaperUpdated${Date.now()}`;
  const updated = await request('PUT', `/api/v1/papers/${paper.id}`, {
    title,
    year: 2026,
    venue: 'E2E Venue',
    metadata_locked: true,
  });
  if (updated.title !== title || updated.year !== 2026 || updated.venue !== 'E2E Venue' || !updated.metadata_locked) {
    throw new Error(`paper update did not persist: ${JSON.stringify(updated)}`);
  }
  check('CONTENT-API-01 paper update API', updated.title);
  await assertUpdatedSearch('paper', paper.id, title);

  await request('PUT', `/api/v1/progress/paper/${paper.id}`, { progress: 0.25, position: 'page:1', is_finished: false });
  const progress = await request('GET', `/api/v1/progress/paper/${paper.id}`);
  if (Math.abs(progress.progress - 0.25) > 0.001) {
    throw new Error(`paper progress mismatch: ${JSON.stringify(progress)}`);
  }
  check('CONT-01 paper progress API', `${progress.progress}`);

  await createTagAndShelf(library, 'paper', paper.id);
  await request('GET', `/api/v1/papers/${paper.id}/citations`);
  check('DETAIL-P-01 paper citations API', 'list citations');
  await assertUnauthorizedUpdateBlocked(library, `/api/v1/papers/${paper.id}`, { title: 'Unauthorized update' });
  return { ...paper, title };
}

async function testManga(library) {
  const seriesList = await request('GET', `/api/v1/manga?library=${library.id}`);
  if (!seriesList.length) {
    throw new Error(`expected scanned manga series, got ${JSON.stringify(seriesList)}`);
  }
  check('CAT-03 manga browse API', `${seriesList.length} series`);

  const series = seriesList[0];
  const detail = await request('GET', `/api/v1/manga/${series.id}`);
  if (!detail.series || !detail.chapters?.length) {
    throw new Error(`bad manga detail: ${JSON.stringify(detail)}`);
  }
  check('DETAIL-M-01 manga detail API', `${detail.series.title} chapters=${detail.chapters.length}`);

  const title = `E2EMangaUpdated${Date.now()}`;
  const updated = await request('PUT', `/api/v1/manga/${series.id}`, {
    title,
    status: 'completed',
    metadata_locked: true,
  });
  if (updated.series.title !== title || updated.series.status !== 'completed' || !updated.series.metadata_locked) {
    throw new Error(`manga update did not persist: ${JSON.stringify(updated)}`);
  }
  check('CONTENT-API-01 manga update API', updated.series.title);
  await assertUpdatedSearch('manga', series.id, title);

  const chapter = detail.chapters[0];
  const pages = await request('GET', `/api/v1/manga/${series.id}/chapters/${chapter.id}/pages`);
  if (pages.page_count !== 2 || pages.pages.length !== 2) {
    throw new Error(`bad manga pages response: ${JSON.stringify(pages)}`);
  }
  const image = await fetch(`${baseURL}${pages.pages[0]}?token=${encodeURIComponent(state.token)}`);
  if (!image.ok) {
    throw new Error(`manga page image failed: ${image.status}`);
  }
  check('READ-M-01 manga pages API', `${pages.page_count} pages`);

  await createTagAndShelf(library, 'manga', series.id);
  await assertUnauthorizedUpdateBlocked(library, `/api/v1/manga/${series.id}`, { title: 'Unauthorized update' });
  return { ...series, title };
}

async function testSearch(book, paper, manga) {
  const terms = [
    ['book', book.id, book.title],
    ['paper', paper.id, paper.title],
    ['manga', manga.id, manga.title],
  ];
  for (const [type, id, query] of terms) {
    const result = await request('GET', `/api/v1/search?q=${encodeURIComponent(query)}&type=${type}`);
    if (!result.results.some((item) => item.type === type && item.id === id)) {
      throw new Error(`${type} search did not include updated item: ${JSON.stringify(result)}`);
    }
  }
  check('SEARCH-01 cross-type search API', 'book/paper/manga');
}

async function testDeleteLibrary(dirs) {
  const deleteDir = path.join(mediaRoot, 'delete-me');
  await fs.mkdir(deleteDir, { recursive: true });
  const library = await ensureLibrary('E2E Delete Me', 'book', deleteDir);
  await request('DELETE', `/api/v1/libraries/${library.id}`);
  await request('GET', `/api/v1/libraries/${library.id}`, undefined, { expectStatus: 404 });
  check('ADMIN-04 delete library API', library.id);
}

async function testOPDS() {
  const response = await fetch(`${baseURL}/opds/v1.2/catalog.xml`, {
    headers: { Authorization: `Basic ${Buffer.from(`${adminUser}:${adminPass}`).toString('base64')}` },
  });
  const text = await response.text();
  if (!response.ok || !text.includes('<feed')) {
    throw new Error(`bad OPDS response ${response.status}: ${text.slice(0, 120)}`);
  }
  check('OPDS-01 catalog', `status=${response.status}`);
}

async function main() {
  if (!adminPass) {
    throw new Error('E2E_ADMIN_PASS is required');
  }
  const dirs = await prepareFixtures();
  await login();

  const sources = await request('GET', '/api/v1/libraries/sources');
  if (!sources.some((source) => source.path === mediaRoot && source.status === 'available')) {
    throw new Error(`media root was not available to server: ${JSON.stringify(sources)}`);
  }
  check('ADMIN source health', mediaRoot);

  const bookLibrary = await ensureLibrary('E2E Books', 'book', dirs.books);
  const paperLibrary = await ensureLibrary('E2E Papers', 'paper', dirs.papers);
  const mangaLibrary = await ensureLibrary('E2E Manga', 'manga', dirs.manga);
  check('ADMIN-02 create libraries', 'book/paper/manga');

  await scanLibrary(bookLibrary);
  await scanLibrary(paperLibrary);
  await scanLibrary(mangaLibrary);
  check('INGEST-01 scan libraries', 'book/paper/manga');

  const book = await testBooks(bookLibrary);
  const paper = await testPapers(paperLibrary);
  const manga = await testManga(mangaLibrary);
  await testSearch(book, paper, manga);
  await testDeleteLibrary(dirs);
  await testOPDS();

  const quarantine = await request('GET', '/api/v1/quarantine');
  if (!Array.isArray(quarantine)) {
    throw new Error(`quarantine response was not an array: ${JSON.stringify(quarantine)}`);
  }
  check('OPS-03 quarantine API', `${quarantine.length} entries`);

  console.log(JSON.stringify({ ok: true, mediaRoot, checks: state.checks }, null, 2));
}

main().catch((error) => {
  console.error(JSON.stringify({ ok: false, mediaRoot, checks: state.checks, error: error.message }, null, 2));
  process.exit(1);
});
