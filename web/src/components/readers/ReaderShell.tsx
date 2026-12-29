import type { CSSProperties, PropsWithChildren, ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ReaderIcon } from '../icons';
import { installTouchSwipe } from './swipe';

export type ReaderTheme = 'paper' | 'sepia' | 'night';

export interface ReaderPanel {
  id: string;
  label: string;
  content: ReactNode;
}

export interface ReaderNavigation {
  mode: 'paged' | 'scroll';
  positionLabel: string;
  progressValue?: number;
  progressLabel?: string;
  helperLabel?: string;
  previousLabel?: string;
  nextLabel?: string;
  canPrevious?: boolean;
  canNext?: boolean;
  onPrevious?: () => void | Promise<void>;
  onNext?: () => void | Promise<void>;
}

export interface ReaderKeyboardEvent {
  key: string;
  shiftKey: boolean;
  target: EventTarget | null;
  preventDefault: () => void;
}

function normalizeReaderKey(key: string) {
  const normalized = key.toLowerCase();
  const aliasMap: Record<string, string> = {
    left: 'arrowleft',
    right: 'arrowright',
    up: 'arrowup',
    down: 'arrowdown',
    spacebar: 'space',
    space: 'space',
  };

  if (normalized === ' ') {
    return 'space';
  }

  return aliasMap[normalized] ?? normalized;
}

function isIgnoredKeyboardTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) {
    return false;
  }

  if (target.closest('a, button, summary, [role="button"], [data-reader-interactive="true"]')) {
    return true;
  }

  return (
    target.isContentEditable
    || target instanceof HTMLInputElement
    || target instanceof HTMLTextAreaElement
    || target instanceof HTMLSelectElement
  );
}

function focusReaderShellNode(node: HTMLElement | null) {
  if (!node) {
    return;
  }

  node.focus({ preventScroll: true });
}

export function ReaderShell({
  title,
  description,
  backTo,
  leftPanel,
  rightSummary,
  rightPanels = [],
  readerTheme,
  navigation,
  readerContent,
  readerStatus,
  readerLoadingCopy,
  surfaceStyle,
  surfaceClassName,
  onReaderKeyDown,
  children,
}: PropsWithChildren<{
  title: string;
  description: string;
  backTo: string;
  leftPanel?: ReaderPanel | null;
  rightSummary?: ReactNode;
  rightPanels?: ReaderPanel[];
  readerTheme: ReaderTheme;
  navigation?: ReaderNavigation;
  readerContent: ReactNode;
  readerStatus?: ReactNode;
  readerLoadingCopy?: string;
  surfaceStyle?: CSSProperties;
  surfaceClassName?: string;
  onReaderKeyDown?: (event: ReaderKeyboardEvent) => boolean | void;
}>) {
  const shellRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLElement | null>(null);
  const [leftPanelOpen, setLeftPanelOpen] = useState(false);
  const [activeRightPanelId, setActiveRightPanelId] = useState<string | null>(null);

  const activeRightPanel = rightPanels.find((panel) => panel.id === activeRightPanelId) ?? null;
  const anyPanelOpen = leftPanelOpen || !!activeRightPanel;

  function toggleLeftPanel() {
    if (!leftPanel) {
      return;
    }

    setLeftPanelOpen((current) => !current);
  }

  function toggleRightPanel(panelId: string) {
    setActiveRightPanelId((current) => (current === panelId ? null : panelId));
  }

  useEffect(() => {
    const shell = shellRef.current;
    if (!shell) {
      return;
    }

    const focusTimer = window.setTimeout(() => focusReaderShellNode(shell), 0);
    return () => {
      window.clearTimeout(focusTimer);
    };
  }, []);

  useEffect(() => {
    const stage = stageRef.current;
    const shell = shellRef.current;
    if (!stage || !shell) {
      return undefined;
    }

    function reclaimKeyboardFocus(event: Event) {
      if (isIgnoredKeyboardTarget(event.target)) {
        return;
      }

      const activeElement = document.activeElement;
      if (activeElement === shell) {
        return;
      }

      window.setTimeout(() => focusReaderShellNode(shell), 0);
    }

    stage.addEventListener('mousedown', reclaimKeyboardFocus, true);
    stage.addEventListener('touchstart', reclaimKeyboardFocus, true);

    return () => {
      stage.removeEventListener('mousedown', reclaimKeyboardFocus, true);
      stage.removeEventListener('touchstart', reclaimKeyboardFocus, true);
    };
  }, []);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || navigation?.mode !== 'paged') {
      return undefined;
    }

    return installTouchSwipe(stage, {
      isEnabled: () => navigation.mode === 'paged' && !anyPanelOpen,
      onPrevious: () => {
        if (navigation.canPrevious === false) {
          return;
        }

        void navigation.onPrevious?.();
      },
      onNext: () => {
        if (navigation.canNext === false) {
          return;
        }

        void navigation.onNext?.();
      },
    });
  }, [anyPanelOpen, navigation]);

  useEffect(() => {
    function handleDocumentKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented) {
        return;
      }

      if (isIgnoredKeyboardTarget(event.target)) {
        return;
      }

      const customHandled = onReaderKeyDown?.(event);
      if (customHandled) {
        return;
      }

      const key = normalizeReaderKey(event.key);
      const hasPrevious = !!navigation?.onPrevious;
      const hasNext = !!navigation?.onNext;

      if (key === 'escape') {
        if (anyPanelOpen) {
          event.preventDefault();
          setLeftPanelOpen(false);
          setActiveRightPanelId(null);
        }
        return;
      }

      if (key === 'l' && leftPanel) {
        event.preventDefault();
        setLeftPanelOpen((current) => !current);
        return;
      }

      const shortcutMap = new Map<string, string>([
        ['i', 'info'],
        ['s', 'settings'],
        ['b', 'bookmarks'],
        ['n', 'bookmark-notes'],
      ]);

      const shortcutTarget = shortcutMap.get(key);
      if (shortcutTarget && rightPanels.some((panel) => panel.id === shortcutTarget)) {
        event.preventDefault();
        toggleRightPanel(shortcutTarget);
        return;
      }

      if (!navigation) {
        return;
      }

      const previousKeys = navigation.mode === 'paged'
        ? ['arrowleft', 'arrowup', 'pageup']
        : ['arrowup', 'pageup'];
      const nextKeys = navigation.mode === 'paged'
        ? ['arrowright', 'arrowdown', 'pagedown']
        : ['arrowdown', 'pagedown'];

      if (key === 'space' && hasNext && !event.shiftKey) {
        event.preventDefault();
        void navigation.onNext?.();
        return;
      }

      if (key === 'space' && hasPrevious && event.shiftKey) {
        event.preventDefault();
        void navigation.onPrevious?.();
        return;
      }

      if (hasPrevious && previousKeys.includes(key)) {
        event.preventDefault();
        void navigation.onPrevious?.();
        return;
      }

      if (hasNext && nextKeys.includes(key)) {
        event.preventDefault();
        void navigation.onNext?.();
      }
    }

    document.addEventListener('keydown', handleDocumentKeyDown);
    window.addEventListener('keydown', handleDocumentKeyDown);
    return () => {
      document.removeEventListener('keydown', handleDocumentKeyDown);
      window.removeEventListener('keydown', handleDocumentKeyDown);
    };
  }, [anyPanelOpen, leftPanel, navigation, onReaderKeyDown, rightPanels]);

  const canNavigatePaged = navigation?.mode === 'paged' && (navigation.onPrevious || navigation.onNext);
  const surfaceClasses = ['reader-surface-frame', surfaceClassName].filter(Boolean).join(' ');
  const progressValue = navigation?.progressValue ?? null;
  const showProgressBar = typeof progressValue === 'number' && Number.isFinite(progressValue);
  const progressPercent = showProgressBar
    ? Math.min(Math.max(progressValue, 0), 1)
    : 0;

  return (
    <div
      ref={shellRef}
      className={[
        'reader-app',
        `reader-theme-${readerTheme}`,
        anyPanelOpen ? 'reader-panel-open' : '',
      ].filter(Boolean).join(' ')}
      tabIndex={0}
      data-reader-shell="true"
    >
      <header className="reader-topbar" data-reader-interactive="true">
        <div className="reader-topbar-inner">
          <div className="reader-topbar-side reader-topbar-side-start">
            <Link className="button button-secondary button-compact" to={backTo}>
              返回
            </Link>
          </div>

          <div className="reader-topbar-center">
            <div className="reader-title-block">
              <h1 className="reader-title">{title}</h1>
              <p className="reader-description">{description}</p>
            </div>
          </div>

          <div className="reader-topbar-side reader-topbar-side-end">
            <div className="reader-action-row">
              {leftPanel ? (
                <button
                  type="button"
                  className={[
                    'button',
                    'button-secondary',
                    'button-compact',
                    'reader-toggle-button',
                    leftPanelOpen ? 'is-active' : '',
                  ].filter(Boolean).join(' ')}
                  onClick={toggleLeftPanel}
                >
                  {leftPanel.label}
                </button>
              ) : null}
              {rightPanels.map((panel) => (
                <button
                  key={panel.id}
                  type="button"
                  className={[
                    'button',
                    'button-secondary',
                    'button-compact',
                    'reader-toggle-button',
                    activeRightPanelId === panel.id ? 'is-active' : '',
                  ].filter(Boolean).join(' ')}
                  onClick={() => toggleRightPanel(panel.id)}
                >
                  {panel.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </header>

      <div className="reader-body">
        <main ref={stageRef} className="reader-stage">
          <div className={surfaceClasses} style={surfaceStyle}>
            {canNavigatePaged ? (
              <>
                <button
                  type="button"
                  className="reader-edge reader-edge-previous"
                  data-reader-interactive="true"
                  aria-label={navigation.previousLabel ?? '上一页'}
                  onClick={() => void navigation.onPrevious?.()}
                  disabled={!navigation.canPrevious}
                >
                  <span aria-hidden="true">
                    <ReaderIcon name="chevron-left" size={22} />
                  </span>
                </button>
                <button
                  type="button"
                  className="reader-edge reader-edge-next"
                  data-reader-interactive="true"
                  aria-label={navigation.nextLabel ?? '下一页'}
                  onClick={() => void navigation.onNext?.()}
                  disabled={!navigation.canNext}
                >
                  <span aria-hidden="true">
                    <ReaderIcon name="chevron-right" size={22} />
                  </span>
                </button>
              </>
            ) : null}

            {readerLoadingCopy ? <p className="reader-surface-copy">{readerLoadingCopy}</p> : null}
            {readerStatus ? <div className="reader-inline-status">{readerStatus}</div> : null}
            <div className="reader-surface-content">
              {readerContent}
            </div>
            {children ? <div className="reader-inline-feedback">{children}</div> : null}
          </div>
        </main>

        {leftPanel && leftPanelOpen ? (
          <aside className="reader-panel-drawer reader-panel-drawer-left" data-reader-interactive="true">
            <div className="reader-panel-header">
              <h2 className="reader-panel-title">{leftPanel.label}</h2>
              <button
                type="button"
                className="button button-secondary button-compact"
                onClick={() => setLeftPanelOpen(false)}
              >
                关闭
              </button>
            </div>
            <div className="reader-panel-body">
              {leftPanel.content}
            </div>
          </aside>
        ) : null}

        {activeRightPanel ? (
          <aside className="reader-panel-drawer reader-panel-drawer-right" data-reader-interactive="true">
            <div className="reader-panel-header">
              <h2 className="reader-panel-title">{activeRightPanel.label}</h2>
              <button
                type="button"
                className="button button-secondary button-compact"
                onClick={() => setActiveRightPanelId(null)}
              >
                关闭
              </button>
            </div>
            <div className="reader-panel-body">
              <div className="reader-drawer-stack">
                {rightSummary ? <div className="reader-panel-summary">{rightSummary}</div> : null}
                <div>{activeRightPanel.content}</div>
                {navigation?.helperLabel ? (
                  <div className="reader-panel-tip">
                    <strong>快捷操作</strong>
                    <p>{navigation.helperLabel}</p>
                  </div>
                ) : null}
              </div>
            </div>
          </aside>
        ) : null}
      </div>

      <footer className="reader-bottombar" data-reader-interactive="true">
        <div className="reader-bottombar-inner">
          {navigation ? (
            <div className="reader-navigation-cluster">
              <button
                type="button"
                className="button button-secondary button-compact reader-navigation-button"
                onClick={() => void navigation.onPrevious?.()}
                disabled={!navigation.canPrevious}
              >
                {navigation.previousLabel ?? '上一页'}
              </button>
              <div className="reader-progress-cluster">
                {showProgressBar ? (
                  <div
                    className="reader-progress-bar"
                    role="progressbar"
                    aria-label="阅读进度"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(progressPercent * 100)}
                  >
                    <span
                      className="reader-progress-fill"
                      style={{ width: `${progressPercent * 100}%` }}
                    />
                  </div>
                ) : null}
                <p className="reader-progress-label">
                  {navigation.progressLabel ?? navigation.positionLabel}
                </p>
              </div>
              <button
                type="button"
                className="button button-primary button-compact reader-navigation-button"
                onClick={() => void navigation.onNext?.()}
                disabled={!navigation.canNext}
              >
                {navigation.nextLabel ?? '下一页'}
              </button>
            </div>
          ) : null}
        </div>
      </footer>
    </div>
  );
}
