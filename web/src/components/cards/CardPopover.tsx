import type { CSSProperties, ReactNode, Ref } from 'react';

interface CardPopoverProps {
  ref: Ref<HTMLDivElement>;
  className: string;
  label: string;
  heading: ReactNode;
  style: CSSProperties;
  onClose: () => void;
  error: string | null;
  children: ReactNode;
}

export function CardPopover({
  ref,
  className,
  label,
  heading,
  style,
  onClose,
  error,
  children,
}: CardPopoverProps) {
  return (
    <div ref={ref} className={`card-popover ${className}`} role="dialog" aria-label={label} style={style}>
      <div className="card-pop-head">
        {heading}
        <button type="button" className="card-pop-close" onClick={onClose}>
          关闭
        </button>
      </div>
      {children}
      {error && (
        <div className="card-pop-error" role="alert">
          {error}
        </div>
      )}
    </div>
  );
}
