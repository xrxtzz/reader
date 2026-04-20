import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '../api/client';
import type { MangaSeries, MangaChapter } from '../api/client';
import MangaReader from '../components/readers/MangaReader';

export default function MangaReaderPage() {
  const { seriesId, chapterId } = useParams<{ seriesId: string; chapterId: string }>();
  const [series, setSeries] = useState<MangaSeries | null>(null);
  const [chapters, setChapters] = useState<MangaChapter[]>([]);

  useEffect(() => {
    if (!seriesId) return;
    api.getManga(seriesId).then((data) => {
      setSeries(data.series);
      setChapters(data.chapters || []);
    });
  }, [seriesId]);

  if (!series || !seriesId || !chapterId) {
    return <div className="flex items-center justify-center h-screen bg-black text-gray-400">加载中...</div>;
  }

  const chapter = chapters.find((c) => c.id === chapterId);
  const chapterTitle = chapter?.title || `第 ${chapter?.chapter_number} 话`;

  return (
    <MangaReader
      seriesId={seriesId}
      chapterId={chapterId}
      title={`${series.title} - ${chapterTitle}`}
      chapters={chapters}
    />
  );
}
