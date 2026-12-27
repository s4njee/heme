/** Hand the browser a file to save. Nothing leaves the computer. */
export function downloadFile(filename: string, content: Blob): void {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(content);
  link.download = filename;
  link.click();
  // The browser needs it until the download has begun.
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}
