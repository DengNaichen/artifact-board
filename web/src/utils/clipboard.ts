const MIME_EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };
const pad2 = (n: number) => String(n).padStart(2, '0');

function normalizeImageFile(file: File, index: number): File {
  if (file.name && !/^image\.(png|jpe?g|webp|gif)$/i.test(file.name.trim())) return file;
  const now = new Date();
  const stamp = `${pad2(now.getMonth() + 1)}${pad2(now.getDate())}-${pad2(now.getHours())}${pad2(now.getMinutes())}${pad2(now.getSeconds())}`;
  const name = `screenshot-${stamp}${index > 0 ? `-${index + 1}` : ''}.${MIME_EXT[file.type] ?? 'png'}`;
  return new File([file], name, { type: file.type || 'image/png', lastModified: Date.now() });
}

export function extractClipboardImages(clipboardData: DataTransfer | null): File[] {
  if (!clipboardData) return [];
  const rawFiles: File[] = clipboardData.items?.length
    ? Array.from(clipboardData.items)
        .filter((it) => it.kind === 'file' && it.type.startsWith('image/'))
        .map((it) => it.getAsFile())
        .filter((f): f is File => Boolean(f))
    : Array.from(clipboardData.files ?? []).filter((f) => f.type.startsWith('image/'));
  return rawFiles.map(normalizeImageFile);
}
