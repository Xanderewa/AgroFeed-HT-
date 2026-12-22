import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import type { jsPDF } from 'jspdf';

export interface ExportOutcome {
  ok: boolean;
  mode: 'shared' | 'downloaded' | 'preview' | 'error';
  filename: string;
  mimeType: string;
  textContent?: string;
  message?: string;
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function triggerAnchorDownload(filename: string, blob: Blob): boolean {
  try {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.style.display = 'none';
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    // Keep blob URL alive long enough for mobile browsers / slow download managers
    window.setTimeout(() => {
      a.remove();
      URL.revokeObjectURL(url);
    }, 15000);
    return true;
  } catch {
    return false;
  }
}

/**
 * Reliable cross-platform text export (CSV / JSON) supporting:
 * 1. Native Android APK via @capacitor/filesystem + @capacitor/share
 * 2. Desktop & mobile browsers via blob download (15s TTL)
 * 3. WebView/sandbox fallback returning textContent for in-app preview/copy
 */
export async function saveTextExport(
  filename: string,
  content: string,
  mimeType: string,
  shareTitle?: string
): Promise<ExportOutcome> {
  if (Capacitor.isNativePlatform()) {
    try {
      const writeRes = await Filesystem.writeFile({
        path: filename,
        data: content,
        directory: Directory.Cache,
        encoding: Encoding.UTF8,
      });
      await Share.share({
        title: shareTitle ?? filename,
        files: [writeRes.uri],
      });
      return {
        ok: true,
        mode: 'shared',
        filename,
        mimeType,
        textContent: content,
      };
    } catch (err) {
      return {
        ok: false,
        mode: 'preview',
        filename,
        mimeType,
        textContent: content,
        message: err instanceof Error ? err.message : 'Native share cancelled',
      };
    }
  }

  const blob = new Blob([content], { type: mimeType });
  const triggered = triggerAnchorDownload(filename, blob);
  return {
    ok: triggered,
    mode: triggered ? 'downloaded' : 'preview',
    filename,
    mimeType,
    textContent: content,
  };
}

/**
 * Reliable cross-platform PDF export supporting:
 * 1. Native Android APK via @capacitor/filesystem (base64) + @capacitor/share
 * 2. Desktop & mobile browsers via blob download (avoiding silent jsPDF save failures in iframes/WebViews)
 */
export async function savePdfExport(
  doc: jsPDF,
  filename: string,
  shareTitle?: string
): Promise<ExportOutcome> {
  try {
    const arrayBuffer = doc.output('arraybuffer');
    const bytes = new Uint8Array(arrayBuffer);

    if (Capacitor.isNativePlatform()) {
      const base64 = uint8ToBase64(bytes);
      const writeRes = await Filesystem.writeFile({
        path: filename,
        data: base64,
        directory: Directory.Cache,
      });
      await Share.share({
        title: shareTitle ?? filename,
        files: [writeRes.uri],
      });
      return {
        ok: true,
        mode: 'shared',
        filename,
        mimeType: 'application/pdf',
      };
    }

    const blob = new Blob([bytes], { type: 'application/pdf' });
    const triggered = triggerAnchorDownload(filename, blob);
    return {
      ok: triggered,
      mode: triggered ? 'downloaded' : 'error',
      filename,
      mimeType: 'application/pdf',
    };
  } catch (err) {
    return {
      ok: false,
      mode: 'error',
      filename,
      mimeType: 'application/pdf',
      message: err instanceof Error ? err.message : 'PDF export error',
    };
  }
}

export async function shareTextOrFile(params: {
  title: string;
  text: string;
  filename?: string;
  pdfDoc?: jsPDF;
}): Promise<'shared' | 'copied'> {
  if (Capacitor.isNativePlatform()) {
    try {
      if (params.pdfDoc && params.filename) {
        const bytes = new Uint8Array(params.pdfDoc.output('arraybuffer'));
        const writeRes = await Filesystem.writeFile({
          path: params.filename,
          data: uint8ToBase64(bytes),
          directory: Directory.Cache,
        });
        await Share.share({ title: params.title, text: params.text, files: [writeRes.uri] });
        return 'shared';
      }
      await Share.share({ title: params.title, text: params.text });
      return 'shared';
    } catch {
      // fall through to clipboard
    }
  }

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      if (params.pdfDoc && params.filename) {
        const blob = params.pdfDoc.output('blob');
        const file = new File([blob], params.filename, { type: 'application/pdf' });
        const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
        if (nav.canShare?.({ files: [file] })) {
          await navigator.share({ title: params.title, text: params.text, files: [file] });
          return 'shared';
        }
      }
      await navigator.share({ title: params.title, text: params.text });
      return 'shared';
    } catch {
      // fall through
    }
  }

  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(params.text);
  }
  return 'copied';
}
