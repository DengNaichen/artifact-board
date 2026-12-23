import { useEffect } from 'react';
import { formatFileSize } from '../utils/format';
import { AuthImage } from './AuthImage';

export interface LightboxImageItem {
  url: string;
  filename: string;
  sizeBytes?: number;
}

interface ImageLightboxProps {
  item: LightboxImageItem | null;
  onClose: () => void;
  onDownload?: (item: LightboxImageItem) => void;
}

export function ImageLightbox({ item, onClose, onDownload }: ImageLightboxProps) {
  useEffect(() => {
    if (!item) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    }
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [item, onClose]);

  if (!item) return null;

  return (
    <div
      className="lightbox-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`预览图片 ${item.filename}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="lightbox-shell" onClick={(e) => e.stopPropagation()}>
        <div className="lightbox-bar">
          <div className="lightbox-meta">
            <span className="lightbox-name mono" title={item.filename}>
              {item.filename}
            </span>
            {item.sizeBytes !== undefined && item.sizeBytes > 0 && (
              <span className="lightbox-size mono num">{formatFileSize(item.sizeBytes)}</span>
            )}
          </div>
          <div className="lightbox-actions">
            {onDownload && (
              <button
                type="button"
                className="btn-ghost"
                onClick={() => onDownload(item)}
              >
                下载
              </button>
            )}
            <button
              type="button"
              className="btn-ghost"
              aria-label="关闭图片预览"
              onClick={onClose}
            >
              关闭
            </button>
          </div>
        </div>
        <div className="lightbox-stage">
          <AuthImage src={item.url} alt={item.filename} className="lightbox-img" />
        </div>
      </div>
    </div>
  );
}
