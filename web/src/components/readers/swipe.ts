export interface SwipePoint {
  clientX: number;
  clientY: number;
}

interface SwipeSession {
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
}

type SwipeDirection = 'previous' | 'next';

const SWIPE_MIN_DISTANCE = 72;
const SWIPE_DIRECTION_RATIO = 1.2;

function createSwipeSession(point: SwipePoint): SwipeSession {
  return {
    startX: point.clientX,
    startY: point.clientY,
    lastX: point.clientX,
    lastY: point.clientY,
  };
}

function updateSwipeSession(session: SwipeSession, point: SwipePoint): SwipeSession {
  return {
    ...session,
    lastX: point.clientX,
    lastY: point.clientY,
  };
}

function resolveHorizontalSwipe(session: SwipeSession, point?: SwipePoint): SwipeDirection | null {
  const endX = point?.clientX ?? session.lastX;
  const endY = point?.clientY ?? session.lastY;
  const deltaX = endX - session.startX;
  const deltaY = endY - session.startY;

  if (Math.abs(deltaX) < SWIPE_MIN_DISTANCE) {
    return null;
  }

  if (Math.abs(deltaX) < Math.abs(deltaY) * SWIPE_DIRECTION_RATIO) {
    return null;
  }

  return deltaX < 0 ? 'next' : 'previous';
}

function isSwipeBlockedTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) {
    return false;
  }

  if (target.isContentEditable) {
    return true;
  }

  return !!target.closest(
    'a, button, input, textarea, select, label, summary, [role="button"], [contenteditable="true"], [data-reader-interactive="true"]',
  );
}

function readTouch(touches: TouchList | null | undefined) {
  const touch = touches?.[0];
  if (!touch) {
    return null;
  }

  return {
    clientX: touch.clientX,
    clientY: touch.clientY,
  } satisfies SwipePoint;
}

function readPointer(event: PointerEvent) {
  return {
    clientX: event.clientX,
    clientY: event.clientY,
  } satisfies SwipePoint;
}

export function installTouchSwipe(
  target: Document | HTMLElement,
  options: {
    isEnabled?: () => boolean;
    onPrevious?: () => void;
    onNext?: () => void;
  },
) {
  let swipeSession: SwipeSession | null = null;
  let activeInput: 'touch' | 'pointer' | 'mouse' | null = null;

  const isEnabled = options.isEnabled ?? (() => true);

  function reset() {
    swipeSession = null;
    activeInput = null;
  }

  function handleTouchStart(event: Event) {
    const touchEvent = event as TouchEvent;

    if (!isEnabled() || isSwipeBlockedTarget(touchEvent.target)) {
      reset();
      return;
    }

    const touch = readTouch(touchEvent.touches);
    if (!touch) {
      reset();
      return;
    }

    activeInput = 'touch';
    swipeSession = createSwipeSession(touch);
  }

  function handleTouchMove(event: Event) {
    const touchEvent = event as TouchEvent;

    if (!swipeSession) {
      return;
    }

    const touch = readTouch(touchEvent.touches);
    if (!touch) {
      return;
    }

    swipeSession = updateSwipeSession(swipeSession, touch);
  }

  function handleTouchEnd(event: Event) {
    const touchEvent = event as TouchEvent;

    if (!swipeSession) {
      return;
    }

    const direction = resolveHorizontalSwipe(swipeSession, readTouch(touchEvent.changedTouches) ?? undefined);
    reset();

    if (!isEnabled()) {
      return;
    }

    if (direction === 'previous') {
      options.onPrevious?.();
      return;
    }

    if (direction === 'next') {
      options.onNext?.();
    }
  }

  function handlePointerDown(event: Event) {
    const pointerEvent = event as PointerEvent;

    if (!isEnabled() || isSwipeBlockedTarget(pointerEvent.target)) {
      reset();
      return;
    }

    if (pointerEvent.pointerType === 'mouse' && pointerEvent.button !== 0) {
      reset();
      return;
    }

    activeInput = 'pointer';
    swipeSession = createSwipeSession(readPointer(pointerEvent));
  }

  function handlePointerMove(event: Event) {
    const pointerEvent = event as PointerEvent;

    if (!swipeSession) {
      return;
    }

    swipeSession = updateSwipeSession(swipeSession, readPointer(pointerEvent));
  }

  function handlePointerUp(event: Event) {
    const pointerEvent = event as PointerEvent;

    if (!swipeSession) {
      return;
    }

    const direction = resolveHorizontalSwipe(swipeSession, readPointer(pointerEvent));
    reset();

    if (!isEnabled()) {
      return;
    }

    if (direction === 'previous') {
      options.onPrevious?.();
      return;
    }

    if (direction === 'next') {
      options.onNext?.();
    }
  }

  function handleMouseDown(event: Event) {
    const mouseEvent = event as MouseEvent;

    if (activeInput === 'pointer') {
      return;
    }

    if (!isEnabled() || isSwipeBlockedTarget(mouseEvent.target) || mouseEvent.button !== 0) {
      reset();
      return;
    }

    activeInput = 'mouse';
    swipeSession = createSwipeSession({
      clientX: mouseEvent.clientX,
      clientY: mouseEvent.clientY,
    });
  }

  function handleMouseMove(event: Event) {
    const mouseEvent = event as MouseEvent;

    if (!swipeSession || activeInput !== 'mouse') {
      return;
    }

    swipeSession = updateSwipeSession(swipeSession, {
      clientX: mouseEvent.clientX,
      clientY: mouseEvent.clientY,
    });
  }

  function handleMouseUp(event: Event) {
    const mouseEvent = event as MouseEvent;

    if (!swipeSession || activeInput !== 'mouse') {
      return;
    }

    const direction = resolveHorizontalSwipe(swipeSession, {
      clientX: mouseEvent.clientX,
      clientY: mouseEvent.clientY,
    });
    reset();

    if (!isEnabled()) {
      return;
    }

    if (direction === 'previous') {
      options.onPrevious?.();
      return;
    }

    if (direction === 'next') {
      options.onNext?.();
    }
  }

  target.addEventListener('touchstart', handleTouchStart, { passive: true });
  target.addEventListener('touchmove', handleTouchMove, { passive: true });
  target.addEventListener('touchend', handleTouchEnd, { passive: true });
  target.addEventListener('touchcancel', reset);
  target.addEventListener('pointerdown', handlePointerDown);
  target.addEventListener('pointermove', handlePointerMove);
  target.addEventListener('pointerup', handlePointerUp);
  target.addEventListener('pointercancel', reset);
  target.addEventListener('mousedown', handleMouseDown);
  target.addEventListener('mousemove', handleMouseMove);
  target.addEventListener('mouseup', handleMouseUp);

  return () => {
    target.removeEventListener('touchstart', handleTouchStart);
    target.removeEventListener('touchmove', handleTouchMove);
    target.removeEventListener('touchend', handleTouchEnd);
    target.removeEventListener('touchcancel', reset);
    target.removeEventListener('pointerdown', handlePointerDown);
    target.removeEventListener('pointermove', handlePointerMove);
    target.removeEventListener('pointerup', handlePointerUp);
    target.removeEventListener('pointercancel', reset);
    target.removeEventListener('mousedown', handleMouseDown);
    target.removeEventListener('mousemove', handleMouseMove);
    target.removeEventListener('mouseup', handleMouseUp);
  };
}
