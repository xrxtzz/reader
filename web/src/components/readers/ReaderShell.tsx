import type { CSSProperties, KeyboardEvent, MouseEvent, PropsWithChildren, ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { StatusBadge } from '../ui';

export type ReaderTheme = 'paper' | 'sepia' | 'night';

export interface ReaderPanel {
  id: string;
  label: string;
  content: ReactNode;
}

export interface ReaderNavigation {
  mode: 'paged' | 'scroll';
  positionLabel: string;
  helperLabel?: string;
  previousLabel?: string;
  nextLabel?: string;
  canPrevious?: boolean;
  canNext?: boolean;
  onPrevious?: () => void | Promise<void>;
  onNext?: () => void | Promise<void>;
}

function isEditableTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) {
    return false;
  }

  return (
    target.isContentEditable
    || target instanceof HTMLInputElement
    || target instanceof HTMLTextAreaElement
    || target instanceof HTMLSelectElement
  );
}

export function ReaderShell({
  title,
  description,
  backTo,
  badges,
  panels,
  readerTheme,
  navigation,
  headerActions,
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
  badges: string[];
  panels: ReaderPanel[];
  readerTheme: ReaderTheme;
  navigation?: ReaderNavigation;
  headerActions?: ReactNode;
  readerContent: ReactNode;
  readerStatus?: ReactNode;
  readerLoadingCopy?: string;
  surfaceStyle?: CSSProperties;
  surfaceClassName?: string;
  onReaderKeyDown?: (event: KeyboardEvent<HTMLDivElement>) => boolean | void;
}>) {
  const shellRef = useRef<HTMLDivElement | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const activePanelIdRef = useRef<string | null>(null);

  const [controlsVisible, setControlsVisible] = useState(true);
  const [activePanelId, setActivePanelId] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const activePanel = panels.find((panel) => panel.id === activePanelId) ?? null;

  function clearHideTimer() {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }

  function scheduleHide() {
    clearHideTimer();
    if (activePanelIdRef.current) {
      return;
    }

    hideTimerRef.current = window.setTimeout(() => {
      setControlsVisible(false);
      hideTimerRef.current = null;
    }, 2200);
  }

  function revealControls() {
    setControlsVisible(true);
    scheduleHide();
  }

  function togglePanel(panelId: string) {
    setControlsVisible(true);
    clearHideTimer();
    const nextPanelId = activePanelId === panelId ? null : panelId;
    activePanelIdRef.current = nextPanelId;
    setActivePanelId(nextPanelId);

    if (!nextPanelId) {
      scheduleHide();
    }
  }

  async function toggleFullscreen() {
    const shell = shellRef.current;
    if (!shell) {
      return;
    }

    if (document.fullscreenElement === shell) {
      await document.exitFullscreen();
      return;
    }

    await shell.requestFullscreen();
  }

  useEffect(() => {
    const shell = shellRef.current;
    if (!shell) {
      return;
    }

    const focusTimer = window.setTimeout(() => shell.focus(), 0);
    hideTimerRef.current = window.setTimeout(() => {
      setControlsVisible(false);
      hideTimerRef.current = null;
    }, 2200);

    function syncFullscreenState() {
      setIsFullscreen(document.fullscreenElement === shell);
    }

    document.addEventListener('fullscreenchange', syncFullscreenState);
    return () => {
      clearHideTimer();
      window.clearTimeout(focusTimer);
      document.removeEventListener('fullscreenchange', syncFullscreenState);
    };
  }, []);

  useEffect(() => {
    activePanelIdRef.current = activePanelId;
  }, [activePanelId]);

  function handleShellClick(event: MouseEvent<HTMLDivElement>) {
    const target = event.target instanceof HTMLElement ? event.target : null;
    if (target?.closest('[data-reader-interactive="true"]')) {
      return;
    }

    const selection = window.getSelection()?.toString().trim();
    if (selection) {
      return;
    }

    if (controlsVisible && !activePanelId) {
      clearHideTimer();
      setControlsVisible(false);
      return;
    }

    revealControls();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (isEditableTarget(event.target)) {
      return;
    }

    const customHandled = onReaderKeyDown?.(event);
    if (customHandled) {
      revealControls();
      return;
    }

    const key = event.key.toLowerCase();
    const hasPrevious = !!navigation?.onPrevious;
    const hasNext = !!navigation?.onNext;

    if (key === 'escape') {
      event.preventDefault();
      if (activePanelId) {
        activePanelIdRef.current = null;
        setActivePanelId(null);
        revealControls();
        return;
      }

      if (!controlsVisible) {
        revealControls();
        return;
      }

      clearHideTimer();
      setControlsVisible(false);
      return;
    }

    if (key === 'l' && panels.some((panel) => panel.id === 'location')) {
      event.preventDefault();
      togglePanel('location');
      return;
    }

    if (key === 's' && panels.some((panel) => panel.id === 'settings')) {
      event.preventDefault();
      togglePanel('settings');
      return;
    }

    if (key === 'i' && panels.some((panel) => panel.id === 'info')) {
      event.preventDefault();
      togglePanel('info');
      return;
    }

    if (key === 'f') {
      event.preventDefault();
      void toggleFullscreen();
      revealControls();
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

    if (event.key === ' ' && hasNext && !event.shiftKey) {
      event.preventDefault();
      void navigation.onNext?.();
      revealControls();
      return;
    }

    if (event.key === ' ' && hasPrevious && event.shiftKey) {
      event.preventDefault();
      void navigation.onPrevious?.();
      revealControls();
      return;
    }

    if (hasPrevious && previousKeys.includes(key)) {
      event.preventDefault();
      void navigation.onPrevious?.();
      revealControls();
      return;
    }

    if (hasNext && nextKeys.includes(key)) {
      event.preventDefault();
      void navigation.onNext?.();
      revealControls();
    }
  }

  const canNavigatePaged = navigation?.mode === 'paged' && (navigation.onPrevious || navigation.onNext);
  const surfaceClasses = ['reader-surface-frame', surfaceClassName].filter(Boolean).join(' ');

  return (
    <div
      ref={shellRef}
      className={[
        'reader-app',
        `reader-theme-${readerTheme}`,
        controlsVisible ? 'reader-chrome-visible' : 'reader-chrome-hidden',
        activePanel ? 'reader-panel-open' : '',
        isFullscreen ? 'reader-fullscreen' : '',
      ].filter(Boolean).join(' ')}
      onClick={handleShellClick}
      onKeyDown={handleKeyDown}
      onMouseMove={revealControls}
      onFocusCapture={revealControls}
      tabIndex={0}
    >
      <header className="reader-topbar" data-reader-interactive="true">
        <div className="reader-topbar-inner">
          <div className="reader-topbar-group">
            <Link className="button button-secondary button-compact" to={backTo}>
              Back
            </Link>
            <div className="reader-title-block">
              <p className="reader-kicker">Reader</p>
              <h1 className="reader-title">{title}</h1>
              <p className="reader-description">{description}</p>
            </div>
          </div>

          <div className="reader-topbar-group reader-topbar-actions">
            {badges.length > 0 ? (
              <div className="reader-badge-row">
                {badges.map((badge) => (
                  <StatusBadge key={badge} tone="info">
                    {badge}
                  </StatusBadge>
                ))}
              </div>
            ) : null}

            <div className="reader-action-row">
              {panels.map((panel) => (
                <button
                  key={panel.id}
                  type="button"
                  className={[
                    'button',
                    'button-secondary',
                    'button-compact',
                    'reader-toggle-button',
                    activePanelId === panel.id ? 'is-active' : '',
                  ].filter(Boolean).join(' ')}
                  onClick={() => togglePanel(panel.id)}
                >
                  {panel.label}
                </button>
              ))}
              <button
                type="button"
                className="button button-secondary button-compact reader-toggle-button"
                onClick={() => void toggleFullscreen()}
              >
                {isFullscreen ? 'Exit full screen' : 'Full screen'}
              </button>
              {headerActions}
            </div>
          </div>
        </div>
      </header>

      <main className="reader-stage">
        <div className={surfaceClasses} style={surfaceStyle}>
          {canNavigatePaged ? (
            <>
              <button
                type="button"
                className="reader-edge reader-edge-previous"
                data-reader-interactive="true"
                aria-label={`Turn to ${String((navigation.previousLabel ?? 'previous page')).toLowerCase()}`}
                onClick={() => void navigation.onPrevious?.()}
                disabled={!navigation.canPrevious}
              >
                <span aria-hidden="true">‹</span>
              </button>
              <button
                type="button"
                className="reader-edge reader-edge-next"
                data-reader-interactive="true"
                aria-label={`Turn to ${String((navigation.nextLabel ?? 'next page')).toLowerCase()}`}
                onClick={() => void navigation.onNext?.()}
                disabled={!navigation.canNext}
              >
                <span aria-hidden="true">›</span>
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

      {activePanel ? (
        <aside className="reader-panel-drawer" data-reader-interactive="true">
          <div className="reader-panel-header">
            <div>
              <p className="reader-kicker">Reader controls</p>
              <h2 className="reader-panel-title">{activePanel.label}</h2>
            </div>
            <button
              type="button"
              className="button button-secondary button-compact"
              onClick={() => {
                activePanelIdRef.current = null;
                setActivePanelId(null);
                scheduleHide();
              }}
            >
              Close
            </button>
          </div>
          <div className="reader-panel-body">
            {activePanel.content}
          </div>
        </aside>
      ) : null}

      <footer className="reader-bottombar" data-reader-interactive="true">
        <div className="reader-bottombar-inner">
          {navigation ? (
            <div className="reader-navigation-cluster">
              <button
                type="button"
                className="button button-secondary button-compact"
                onClick={() => void navigation.onPrevious?.()}
                disabled={!navigation.canPrevious}
              >
                {navigation.previousLabel ?? 'Previous'}
              </button>
              <p className="reader-position-pill">{navigation.positionLabel}</p>
              <button
                type="button"
                className="button button-primary button-compact"
                onClick={() => void navigation.onNext?.()}
                disabled={!navigation.canNext}
              >
                {navigation.nextLabel ?? 'Next'}
              </button>
            </div>
          ) : <div />}

          <p className="reader-helper-copy">
            {navigation?.helperLabel || 'Move the pointer or tap the page to reveal controls.'}
          </p>
        </div>
      </footer>
    </div>
  );
}
