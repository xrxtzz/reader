import type { Library } from './api/client';

export interface LibraryPathConflictMatch {
  id: string;
  name: string;
  type: Library['type'];
  path?: string;
  sources?: Library['sources'];
}

export function normalizeLibraryPath(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) {
    return '';
  }

  const collapsed = trimmed.replace(/\\/g, '/').replace(/\/+/g, '/');
  if (collapsed === '/') {
    return '/';
  }

  return collapsed.replace(/\/+$/, '') || '/';
}

export function pathsOverlap(left: string, right: string): boolean {
  const normalizedLeft = normalizeLibraryPath(left);
  const normalizedRight = normalizeLibraryPath(right);

  if (!normalizedLeft || !normalizedRight) {
    return false;
  }

  if (normalizedLeft === normalizedRight) {
    return true;
  }

  const leftPrefix = normalizedLeft === '/' ? '/' : `${normalizedLeft}/`;
  const rightPrefix = normalizedRight === '/' ? '/' : `${normalizedRight}/`;

  return normalizedLeft.startsWith(rightPrefix) || normalizedRight.startsWith(leftPrefix);
}

export function findLibraryPathConflict(
  path: string,
  libraries: LibraryPathConflictMatch[],
  excludeLibraryId?: string | null,
): LibraryPathConflictMatch | null {
  const normalizedPath = normalizeLibraryPath(path);
  if (!normalizedPath) {
    return null;
  }

  for (const library of libraries) {
    if (excludeLibraryId && library.id === excludeLibraryId) {
      continue;
    }

    const paths = [
      library.path ?? '',
      ...(library.sources?.map((source) => source.path) || []),
    ];
    for (const candidatePath of paths) {
      if (pathsOverlap(normalizedPath, candidatePath)) {
        return { ...library, path: candidatePath };
      }
    }
  }

  return null;
}

export function describeLibraryPathConflict(path: string, conflict: LibraryPathConflictMatch): string {
  return `所选路径 ${normalizeLibraryPath(path)} 与已有馆藏「${conflict.name}」（${normalizeLibraryPath(conflict.path ?? '')}）冲突。`;
}

export function findSourceRootForPath(path: string, roots: Array<{ path: string }>): string {
  const normalizedPath = normalizeLibraryPath(path);
  let bestMatch = '';

  for (const root of roots) {
    const normalizedRoot = normalizeLibraryPath(root.path);
    if (!normalizedRoot) {
      continue;
    }
    if (normalizedPath !== normalizedRoot && !normalizedPath.startsWith(`${normalizedRoot}/`)) {
      continue;
    }
    if (normalizedRoot.length > bestMatch.length) {
      bestMatch = root.path;
    }
  }

  return bestMatch;
}
