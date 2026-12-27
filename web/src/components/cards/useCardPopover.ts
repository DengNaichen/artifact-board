import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { popoverPosition } from './popoverPosition';

interface CardPopoverOptions {
  editingId: string | null;
  closePopover: () => void;
  submitError: string | null;
  evidenceRef?: string;
}

export function useCardPopover({ editingId, closePopover, submitError, evidenceRef }: CardPopoverOptions) {
  const triggerRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const popoverRef = useRef<HTMLDivElement | null>(null);
  // Timeline items can also open the editor when the row button is unavailable.
  const anchorElRef = useRef<HTMLElement | null>(null);
  const [position, setPosition] = useState<ReturnType<typeof popoverPosition> | null>(null);

  useLayoutEffect(() => {
    if (!editingId) {
      anchorElRef.current = null;
      setPosition(null);
      return;
    }
    const reposition = () => {
      const anchor = anchorElRef.current ?? triggerRefs.current[editingId];
      const popover = popoverRef.current;
      if (!anchor || !popover) return;
      setPosition(
        popoverPosition(anchor.getBoundingClientRect(), popover.getBoundingClientRect(), {
          width: window.innerWidth,
          height: window.innerHeight,
        }),
      );
    };
    reposition();
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
    return () => {
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
    };
  }, [editingId, submitError, evidenceRef]);

  useEffect(() => {
    if (!editingId) return;
    const onMouseDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (popoverRef.current?.contains(target)) return;
      if (anchorElRef.current?.contains(target)) return;
      if (triggerRefs.current[editingId]?.contains(target)) return;
      closePopover();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closePopover();
    };
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [editingId, closePopover]);

  const popoverStyle: CSSProperties = position ?? { visibility: 'hidden', left: 0, top: 0 };
  return { triggerRefs, anchorElRef, popoverRef, popoverStyle };
}
