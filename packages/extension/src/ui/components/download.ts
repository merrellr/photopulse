/** Saves a file locally through the browser's download flow. Nothing is uploaded. */
export function downloadBlob(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadText(filename: string, mimeType: string, text: string) {
  downloadBlob(filename, new Blob([text], { type: mimeType }));
}
