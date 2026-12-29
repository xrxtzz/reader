import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api/client';
import PaperRead from './PaperRead';

interface MockPdfOutlineItem {
  id: string;
  title: string;
  page: number;
  depth: number;
}

let pdfPageCountChangeListener: ((pageCount: number) => void) | null = null;
let pdfOutlineChangeListener: ((outline: MockPdfOutlineItem[]) => void) | null = null;

vi.mock('../components/readers/PdfReaderSurface', () => ({
  PdfReaderSurface: ({
    page,
    onPageCountChange,
    onOutlineChange,
  }: {
    title: string;
    src: string;
    page: number;
    zoom: number;
    pageCountHint?: number;
    onPageCountChange?: (pageCount: number) => void;
    onOutlineChange?: (outline: MockPdfOutlineItem[]) => void;
  }) => {
    pdfPageCountChangeListener = onPageCountChange ?? null;
    pdfOutlineChangeListener = onOutlineChange ?? null;
    return (
      <div data-testid="paper-pdf-surface">
        <p>{`Page ${page}`}</p>
      </div>
    );
  },
}));

function renderPaperRead() {
  render(
    <MemoryRouter initialEntries={['/papers/paper-1/read']}>
      <Routes>
        <Route path="/papers/:paperId/read" element={<PaperRead />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('PaperRead', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    pdfPageCountChangeListener = null;
    pdfOutlineChangeListener = null;
    localStorage.setItem('access_token', 'token-123');
    vi.spyOn(api, 'getBookmarks').mockResolvedValue([]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('uses the PDF outline as paper navigation and persists page-based progress', async () => {
    vi.spyOn(api, 'getPaper').mockResolvedValue({
      id: 'paper-1',
      library_id: 'library-1',
      title: 'Attention Is All You Need',
      authors: [{ name: 'Researcher' }],
      year: 2017,
      venue: 'NeurIPS',
      metadata_source: 'crossref',
    });
    vi.spyOn(api, 'getProgress').mockResolvedValue({
      content_type: 'paper',
      content_id: 'paper-1',
      progress: 0.16,
      position: JSON.stringify({
        kind: 'pdf_page',
        page: 2,
      }),
      is_finished: false,
    });
    const updateProgress = vi.spyOn(api, 'updateProgress').mockResolvedValue({ status: 'ok' });

    renderPaperRead();

    expect(await screen.findByRole('heading', { name: 'Attention Is All You Need' })).toBeInTheDocument();
    await waitFor(() => {
      expect(pdfPageCountChangeListener).not.toBeNull();
      expect(pdfOutlineChangeListener).not.toBeNull();
    });

    act(() => {
      pdfPageCountChangeListener?.(12);
      pdfOutlineChangeListener?.([
        { id: 'outline-0', title: 'Abstract', page: 1, depth: 0 },
        { id: 'outline-1', title: 'Methods', page: 5, depth: 0 },
      ]);
    });

    fireEvent.click(screen.getByRole('button', { name: '目录' }));
    fireEvent.click(await screen.findByRole('button', { name: /Methods/ }));

    await waitFor(() => {
      expect(updateProgress).toHaveBeenCalledWith('paper', 'paper-1', {
        progress: 5 / 12,
        position: JSON.stringify({
          kind: 'pdf_page',
          page: 5,
        }),
        is_finished: false,
      });
    });
    expect(screen.getByRole('progressbar', { name: '阅读进度' })).toHaveAttribute('aria-valuenow', '42');
    expect(screen.getByText('Page 5')).toBeInTheDocument();
  });
});
