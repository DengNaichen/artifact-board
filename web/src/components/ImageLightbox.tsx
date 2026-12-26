import { useEffect, type ReactNode } from 'react';
import { formatFileSize } from '../utils/format';
import { AuthImage } from './AuthImage';

export interface LightboxImageItem { url: string; filename: string; sizeBytes?: number }

interface LightboxDialogProps {
  ariaLabel: string;
  closeLabel: string;
  title: string;
  meta?: string;
  shellClass?: string;
  actions?: ReactNode;
  onClose: () => void;
  children: ReactNode;
}

export function LightboxDialog({ ariaLabel, closeLabel, title, meta, shellClass, actions, onClose, children }: LightboxDialogProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  return (
    <div className="lightbox-backdrop" role="dialog" aria-modal="true" aria-label={ariaLabel}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`lightbox-shell${shellClass ? ` ${shellClass}` : ''}`} onClick={(e) => e.stopPropagation()}>
        <div className="lightbox-bar">
          <div className="lightbox-meta">
            <span className="lightbox-name mono" title={title}>{title}</span>
            {meta && <span className="lightbox-size mono num">{meta}</span>}
          </div>
          <div className="lightbox-actions">
            {actions}
            <button type="button" className="btn-ghost" aria-label={closeLabel} onClick={onClose}>关闭</button>
          </div>
        </div>
        {children}
      </div>
    </div>
  );
}

export function ImageLightbox({ item, onClose, onDownload }: {
  item: LightboxImageItem | null;
  onClose: () => void;
  onDownload?: (item: LightboxImageItem) => void;
}) {
  if (!item) return null;
  return (
    <LightboxDialog
      ariaLabel={`预览图片 ${item.filename}`}
      closeLabel="关闭图片预览"
      title={item.filename}
      meta={item.sizeBytes && item.sizeBytes > 0 ? formatFileSize(item.sizeBytes) : undefined}
      actions={onDownload && <button type="button" className="btn-ghost" onClick={() => onDownload(item)}>下载</button>}
      onClose={onClose}
    >
      <div className="lightbox-stage">
        <AuthImage src={item.url} alt={item.filename} className="lightbox-img" />
      </div>
    </LightboxDialog>
  );
}
