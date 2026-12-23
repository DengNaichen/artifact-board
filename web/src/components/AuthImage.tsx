import { useEffect, useState } from 'react';
import { apiClient } from '../api/client';

interface AuthImageProps {
  src: string;
  alt: string;
  className?: string;
  title?: string;
  onClick?: () => void;
}

export function AuthImage({ src, alt, className, title, onClick }: AuthImageProps) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setError(false);
    setBlobUrl(null);

    apiClient
      .fetchAttachmentBlobUrl(src)
      .then((resolved) => {
        if (!cancelled) setBlobUrl(resolved);
      })
      .catch(() => {
        if (!cancelled) setError(true);
      });

    return () => {
      cancelled = true;
    };
  }, [src]);

  if (error) {
    return (
      <div className={`auth-img-fallback ${className ?? ''}`.trim()} role="img" aria-label={alt}>
        <span>无法加载图片</span>
      </div>
    );
  }

  if (!blobUrl) {
    return (
      <div
        className={`auth-img-skeleton ${className ?? ''}`.trim()}
        aria-label={`正在加载 ${alt}`}
      />
    );
  }

  return (
    <img
      src={blobUrl}
      alt={alt}
      title={title}
      className={className}
      onClick={onClick}
      loading="lazy"
      decoding="async"
    />
  );
}
