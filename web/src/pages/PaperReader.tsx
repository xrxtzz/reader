import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api, authUrl } from '../api/client';
import type { Paper, PaperCitation } from '../api/client';
import PdfReader from '../components/readers/PdfReader';

export default function PaperReader() {
  const { paperId } = useParams<{ paperId: string }>();
  const [paper, setPaper] = useState<Paper | null>(null);
  const [citations, setCitations] = useState<PaperCitation[]>([]);
  const [showInfo, setShowInfo] = useState(false);

  useEffect(() => {
    if (!paperId) return;
    api.getPaper(paperId).then(setPaper);
    api.getPaperCitations(paperId).then(setCitations).catch(() => {});
  }, [paperId]);

  if (!paper || !paperId) {
    return <div className="flex items-center justify-center h-screen bg-gray-900 text-gray-400">加载中...</div>;
  }

  return (
    <div className="flex flex-col h-screen bg-gray-900">
      <div className="flex-1 relative">
        <PdfReader
          contentType="paper"
          contentId={paperId}
          streamUrl={authUrl(`/api/v1/papers/${paperId}/stream`)}
          title={paper.title}
          extraToolbar={
            <>
              <a
                href={authUrl(`/api/v1/papers/${paperId}/file`)}
                className="text-gray-400 hover:text-white text-sm px-2"
                title="下载 PDF"
              >
                &#x2B07;
              </a>
              <button
                onClick={() => setShowInfo(!showInfo)}
                className="text-gray-400 hover:text-white text-sm px-2"
                title="论文信息"
              >
                &#x2139;
              </button>
            </>
          }
        />
      </div>

      {showInfo && (
        <div className="fixed right-0 top-12 bottom-0 w-80 bg-gray-800 border-l border-gray-700 z-20 overflow-y-auto shadow-xl">
          <div className="flex items-center justify-between p-4 border-b border-gray-700">
            <span className="text-white font-medium text-sm">论文信息</span>
            <button onClick={() => setShowInfo(false)} className="text-gray-400 hover:text-white">&times;</button>
          </div>
          <div className="p-4 space-y-4">
            {paper.abstract && (
              <div>
                <h3 className="text-gray-400 text-xs mb-1">摘要</h3>
                <p className="text-gray-300 text-xs leading-relaxed">{paper.abstract}</p>
              </div>
            )}
            {paper.authors && paper.authors.length > 0 && (
              <div>
                <h3 className="text-gray-400 text-xs mb-1">作者</h3>
                <p className="text-gray-300 text-xs">{paper.authors.map((a) => a.name).join(', ')}</p>
              </div>
            )}
            {paper.doi && (
              <div>
                <h3 className="text-gray-400 text-xs mb-1">DOI</h3>
                <a href={`https://doi.org/${paper.doi}`} target="_blank" rel="noreferrer" className="text-blue-400 text-xs hover:underline">
                  {paper.doi}
                </a>
              </div>
            )}
            {paper.year && (
              <div>
                <h3 className="text-gray-400 text-xs mb-1">年份</h3>
                <p className="text-gray-300 text-xs">{paper.year}</p>
              </div>
            )}
            {paper.venue && (
              <div>
                <h3 className="text-gray-400 text-xs mb-1">期刊/会议</h3>
                <p className="text-gray-300 text-xs">{paper.venue}</p>
              </div>
            )}
            {citations.length > 0 && (
              <div>
                <h3 className="text-gray-400 text-xs mb-2">引用 ({citations.length})</h3>
                <div className="space-y-2">
                  {citations.map((c, i) => (
                    <div key={i} className="text-xs bg-gray-900/50 rounded p-2">
                      <p className="text-gray-300">{c.cited_paper_title || '未知标题'}</p>
                      {c.cited_paper_doi && (
                        <a href={`https://doi.org/${c.cited_paper_doi}`} target="_blank" rel="noreferrer" className="text-blue-400 hover:underline text-[10px]">
                          {c.cited_paper_doi}
                        </a>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
