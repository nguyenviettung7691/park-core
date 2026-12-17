/** Enters full screen on the page, or leaves it if already there. Never rejects: the API can be missing or refused. */
export async function toggleFullscreen(doc: Document): Promise<void> {
  try {
    if (doc.fullscreenElement) await doc.exitFullscreen?.();
    else await doc.documentElement.requestFullscreen?.();
  } catch {
    // Refused (no user gesture, policy) or unsupported: the chip simply stays as it was.
  }
}
