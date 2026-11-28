import { useRef, type TouchEvent } from 'react';

const TAP_MS = 400;

/** Double-click with a mouse; with touch a second tap within 400 ms (no dblclick on every device). */
export function useDoubleTap(onDoubleTap: () => void) {
  const last = useRef(0);
  return {
    onDoubleClick: onDoubleTap,
    onTouchEnd: (event: TouchEvent) => {
      const now = event.timeStamp;
      if (now - last.current <= TAP_MS) {
        last.current = 0;
        onDoubleTap();
      } else {
        last.current = now;
      }
    },
  };
}
