/** "2.4 MB", "820 KB"; empty for a missing or invalid size. */
export function formatFileSize(bytes: number | null | undefined): string {
  if (!bytes || bytes < 0 || !Number.isFinite(bytes)) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  const mb = bytes / (1024 * 1024);
  return `${mb < 9.95 ? mb.toFixed(1) : Math.round(mb)} MB`;
}
