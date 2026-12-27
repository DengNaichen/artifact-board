const MARGIN = 16;
const GAP = 8;

export function popoverPosition(
  anchor: Pick<DOMRect, 'left' | 'top' | 'bottom'>,
  popover: Pick<DOMRect, 'width' | 'height'>,
  viewport: { width: number; height: number },
) {
  const rightLimit = viewport.width - popover.width - MARGIN;
  const below = anchor.bottom + GAP;
  const fitsBelow = below + popover.height <= viewport.height - MARGIN;
  return {
    left: Math.max(MARGIN, Math.min(anchor.left, rightLimit)),
    top: Math.max(MARGIN, fitsBelow ? below : anchor.top - popover.height - GAP),
  };
}
