import { useEffect, useState } from 'react';
import { apiClient } from '../api/client';
import type { BoardAttachment } from '../types/board.ts';
import { isImageAttachment } from '../domain/attachments.ts';
import { formatFileSize } from '../utils/format';
import type { LightboxImageItem } from './ImageLightbox';

interface AuthImageProps {
  src: string; alt: string; className?: string; title?: string; onClick?: () => void;
}

export function AuthImage({ src, alt, className, title, onClick }: AuthImageProps) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setError(false);
    setBlobUrl(null);
    apiClient.fetchAttachmentBlobUrl(src)
      .then((url) => { if (!cancelled) setBlobUrl(url); })
      .catch(() => { if (!cancelled) setError(true); });
    return () => { cancelled = true; };
  }, [src]);

  if (error) return <div className={`auth-img-fallback ${className ?? ''}`.trim()} role="img" aria-label={alt}><span>无法加载图片</span></div>;
  if (!blobUrl) return <div className={`auth-img-skeleton ${className ?? ''}`.trim()} aria-label={`正在加载 ${alt}`} />;
  return <img src={blobUrl} alt={alt} title={title} className={className} onClick={onClick} loading="lazy" decoding="async" />;
}

interface AttachmentListProps {
  items: BoardAttachment[];
  variant?: 'card' | 'drawer';
  onPreview: (item: LightboxImageItem) => void;
  onDownload: (item: Pick<BoardAttachment, 'url' | 'filename'>) => void;
}

export function AttachmentList({ items, variant = 'card', onPreview, onDownload }: AttachmentListProps) {
  if (!items.length) return null;
  const drawer = variant === 'drawer';
  return (
    <div className={drawer ? 'drawer-att-list' : 'att-list'}>
      {items.map((att) => {
        const fileRow = (
          <div className="att-file-row">
            <span className="att-file-name mono" title={att.filename}>{att.filename}</span>
            <span className="att-file-actions">
              <span className="att-file-size mono num">{formatFileSize(att.sizeBytes)}</span>
              <button type="button" className={drawer ? 'drawer-action-btn' : 'inline-action-link'} onClick={() => onDownload(att)}>下载</button>
            </span>
          </div>
        );
        return isImageAttachment(att) ? (
          <div key={att.id} className={drawer ? 'drawer-att-image' : 'att-image-item'}>
            <button type="button" className="att-thumb-btn" aria-label={drawer ? `预览截图 ${att.filename}` : `放大查看 ${att.filename}`}
              onClick={() => onPreview({ url: att.url, filename: att.filename, sizeBytes: att.sizeBytes })}>
              <AuthImage src={att.url} alt={att.filename} className={`att-thumb-img${drawer ? ' drawer-thumb-img' : ''}`} />
            </button>
            {fileRow}
          </div>
        ) : <div key={att.id}>{fileRow}</div>;
      })}
    </div>
  );
}
