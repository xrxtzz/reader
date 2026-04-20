import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import type { SearchResultType } from '../api/client';
import { EmptyState, PageHeader, Panel, StatusBadge } from '../components/ui';

interface HydratedResult {
  id: string;
  type: SearchResultType;
  score: number;
  title: string;
  subtitle: string;
  href: string;
}

async function hydrateResult(id: string, type: SearchResultType, score: number): Promise<HydratedResult> {
  if (type === 'book') {
    const book = await api.getBook(id);
    return {
      id,
      type,
      score,
      title: book.title,
      subtitle: book.author || 'Unknown author',
      href: `/books/${book.id}`,
    };
  }
  if (type === 'manga') {
    const manga = await api.getManga(id);
    return {
      id,
      type,
      score,
      title: manga.series.title,
      subtitle: manga.series.author || manga.series.artist || 'Unknown creators',
      href: `/manga/${manga.series.id}`,
    };
  }
  const paper = await api.getPaper(id);
  return {
    id,
    type,
    score,
    title: paper.title,
    subtitle: paper.authors?.map((author) => author.name).join(', ') || 'Unknown authors',
    href: `/papers/${paper.id}`,
  };
}

export default function Search() {
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | SearchResultType>('all');
  const [results, setResults] = useState<HydratedResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [searched, setSearched] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) {
      return;
    }

    setLoading(true);
    setError('');
    setSearched(true);

    try {
      const response = await api.search({
        q: trimmed,
        type: typeFilter === 'all' ? undefined : typeFilter,
        limit: 20,
      });
      const hydrated = await Promise.all(response.results.map((result) => hydrateResult(result.id, result.type, result.score)));
      setResults(hydrated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Search failed');
      setResults([]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="page-stack">
      <PageHeader
        title="Search"
        description="The backend search payload is still thin, so this page hydrates results into usable detail links."
      />

      <Panel title="Query" subtitle="Search across registered content and open the rebuilt detail surfaces.">
        <form className="search-form" onSubmit={handleSubmit}>
          <input
            className="text-input search-input"
            placeholder="Search by title, author, or indexed terms"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <select
            className="select-input"
            value={typeFilter}
            onChange={(event) => setTypeFilter(event.target.value as 'all' | SearchResultType)}
          >
            <option value="all">All content</option>
            <option value="book">Books</option>
            <option value="manga">Manga</option>
            <option value="paper">Papers</option>
          </select>
          <button type="submit" className="button button-primary" disabled={loading}>
            {loading ? 'Searching…' : 'Search'}
          </button>
        </form>
      </Panel>

      <Panel title="Results" subtitle="Search quality is still limited by the current backend schema, but the web surface now normalizes the jump targets.">
        {loading ? (
          <p className="muted-copy">Hydrating search results…</p>
        ) : results.length > 0 ? (
          <div className="stack-list">
            {results.map((result) => (
              <Link key={`${result.type}-${result.id}`} className="list-row interactive-row" to={result.href}>
                <div>
                  <h3>{result.title}</h3>
                  <p>{result.subtitle}</p>
                </div>
                <div className="row-meta">
                  <StatusBadge tone="neutral">{result.type}</StatusBadge>
                  <span>{result.score.toFixed(2)}</span>
                </div>
              </Link>
            ))}
          </div>
        ) : searched ? (
          <EmptyState title="No results" description="Try a broader query or remove the content-type filter." />
        ) : (
          <EmptyState title="Search is ready" description="Enter a query to search across the current server index." />
        )}
      </Panel>

      {error ? <p className="form-error">{error}</p> : null}
    </div>
  );
}
