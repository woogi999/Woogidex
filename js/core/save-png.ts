// Saves a canvas (from html2canvas) as a .png download.
//
// Two things made PNG export fail on some browsers:
// - Brave's fingerprinting protection can block reading pixels back out of a
//   canvas, so toDataURL()/toBlob() throw or hand back nothing. No page can
//   get around that, so the person gets told how to allow it instead of a
//   bare "Export failed!".
// - A multi-megabyte data: URL as a link target is unreliable on mobile
//   browsers. A blob: URL is not.

/** Thrown when the browser refused to give the picture back. */
export class CanvasReadBlocked extends Error {}

export async function savePng(canvas: HTMLCanvasElement, filename: string): Promise<void> {
    if (!canvas?.width || !canvas?.height) throw new CanvasReadBlocked('empty canvas');
    let blob: Blob | null;
    try {
        blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
    } catch (e) {
        throw new CanvasReadBlocked(String(e));
    }
    if (!blob || !blob.size) throw new CanvasReadBlocked('no image data');

    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    // a download that starts asynchronously (mobile) still needs the URL alive
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** The toast for a failed export: specific when the browser blocked it. */
export function pngErrorMessage(err: unknown): string {
    if (!(err instanceof CanvasReadBlocked)) return 'Export failed! Please try again.';
    const brave = typeof (navigator as any).brave !== 'undefined';
    return brave
        ? 'Brave Shields blocked the image. Set fingerprinting to "Allow" for this site, then export again.'
        : 'Your browser blocked the image. Allow canvas or fingerprinting access for this site, then export again.';
}
