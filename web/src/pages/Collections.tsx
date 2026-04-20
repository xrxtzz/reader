import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import type { Library, LibraryType } from '../api/client';
import { EmptyState, PageHeader, Panel, StatusBadge } from '../components/ui';

const typeLabels: Record<LibraryType, string> = {
  book: 'Books',
  manga: 'Manga',
  paper: 'Papers',
};

export default function Collections() {
  const [libraries, setLibraries] = useState<Library[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    async function load() {
      setLoading(true);
      setError('');
      try {
        const response = await api.getLibraries();
        if (active) {
          setLibraries(response);
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Failed to load libraries');
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    void load();
    return () => {
      active = false;
    };
  }, []);

  const filtered = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) {
      return libraries;
    }
    return libraries.filter((library) => {
      return (
        library.name.toLowerCase().includes(normalized) ||
        library.path.toLowerCase().includes(normalized) ||
        library.type.toLowerCase().includes(normalized)
      );
    });
  }, [libraries, query]);

  return (
    <div className="page-stack">
      <PageHeader
        title="Collections"
        description="A single browse entry for all registered libraries. The old per-page frontend has been removed in favor of this cleaner baseline."
      />

      <Panel
        title="Library directory"
        subtitle="Choose a collection by content type. The page template stays stable even while richer interactions are rebuilt."
        action={
          <input
            className="text-input toolbar-input"
            placeholder="Filter libraries by name or path"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        }
      >
        {loading ? (
          <p className="muted-copy">Loading libraries…</p>
        ) : filtered.length === 0 ? (
          <EmptyState
            title="No matching libraries"
            description="Adjust the filter or register a new mounted directory from Workbench."
          />
        ) : (
          <div className="collection-sections">
            {(['book', 'manga', 'paper'] as LibraryType[]).map((type) => {
              const group = filtered.filter((library) => library.type === type);
              return (
                <div key={type} className="collection-group">
                  <div className="collection-heading">
                    <h2>{typeLabels[type]}</h2>
                    <StatusBadge tone="neutral">{group.length}</StatusBadge>
                  </div>
                  {group.length === 0 ? (
                    <div className="mini-empty">No {typeLabels[type].toLowerCase()} libraries.</div>
                  ) : (
                    <div className="stack-list">
                      {group.map((library) => (
                        <Link key={library.id} className="list-row interactive-row" to={`/libraries/${library.id}`}>
                          <div>
                            <h3>{library.name}</h3>
                            <p>{library.path}</p>
                          </div>
                          <div className="row-meta">
                            <StatusBadge tone={library.writable ? 'info' : 'neutral'}>
                              {library.writable ? 'writable' : 'read-only'}
                            </StatusBadge>
                            <span>{library.import_policy}</span>
                          </div>
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Panel>

      {error ? <p className="form-error">{error}</p> : null}
    </div>
  );
}
