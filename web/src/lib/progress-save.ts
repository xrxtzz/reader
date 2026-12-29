import { useCallback, useRef, useState } from 'react';
import { api } from '../api/client';
import type { ReadingContentType } from '../api/client';

export function useProgressSave(contentType: ReadingContentType, contentId?: string) {
  const [saveError, setSaveError] = useState('');
  const lastPayload = useRef<{ progress: number; position?: string; is_finished?: boolean } | null>(null);

  const saveProgress = useCallback(async (payload: { progress: number; position?: string; is_finished?: boolean }) => {
    if (!contentId) {
      return;
    }
    lastPayload.current = payload;
    try {
      await api.updateProgress(contentType, contentId, payload);
      setSaveError('');
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : '进度保存失败');
    }
  }, [contentId, contentType]);

  const retrySave = useCallback(() => {
    if (lastPayload.current) {
      void saveProgress(lastPayload.current);
    }
  }, [saveProgress]);

  return { saveError, saveProgress, retrySave };
}
