export function photoUploadError(status?: number, message?: string, timedOut = false) {
  if (timedOut) return 'The photo upload timed out. Retry; your donation has not been published.';
  if (status === 413) return 'The selected image is too large. Choose a JPEG, PNG or WebP up to 5 MiB.';
  if (status === 415) return 'The image format is not supported. Choose a JPEG, PNG or WebP.';
  if (status === 429) return 'Too many image uploads. Wait a moment and retry.';
  if (status && status < 500 && message) return message;
  if (status && status >= 500) return 'FoodGuard could not save the photo. Retry; your donation has not been published.';
  return 'The photo could not be uploaded. Check your connection and retry; your donation has not been published.';
}
