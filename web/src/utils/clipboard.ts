export function extractClipboardImages(clipboardData: DataTransfer | null): File[] {
  if (!clipboardData) return [];
  const files: File[] = [];
  const items = clipboardData.items;
  if (items && items.length > 0) {
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const raw = item.getAsFile();
        if (raw) {
          files.push(ensureReadableImageFilename(raw, i));
        }
      }
    }
  } else if (clipboardData.files && clipboardData.files.length > 0) {
    for (let i = 0; i < clipboardData.files.length; i += 1) {
      const raw = clipboardData.files[i];
      if (raw.type.startsWith('image/')) {
        files.push(ensureReadableImageFilename(raw, i));
      }
    }
  }
  return files;
}

function ensureReadableImageFilename(file: File, index: number): File {
  const hasMeaningfulName =
    Boolean(file.name) && !/^image\.(png|jpe?g|webp|gif)$/i.test(file.name.trim());
  if (hasMeaningfulName) return file;
  const ext = file.type === 'image/jpeg' ? 'jpg' : file.type === 'image/webp' ? 'webp' : file.type === 'image/gif' ? 'gif' : 'png';
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const suffix = index > 0 ? `-${index + 1}` : '';
  const name = `screenshot-${stamp}${suffix}.${ext}`;
  return new File([file], name, { type: file.type || 'image/png', lastModified: Date.now() });
}
