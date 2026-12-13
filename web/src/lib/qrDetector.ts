/**
 * QR detection for the camera scanner. Loaded on demand (dynamic import) so
 * the decoder and its WebAssembly binary are only fetched when someone opens
 * the camera. The `.wasm` is served from this app's own bundle instead of the
 * library's default public CDN.
 */

import { BarcodeDetector, prepareZXingModule } from 'barcode-detector/ponyfill';
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url';

prepareZXingModule({
  overrides: {
    locateFile: (path: string, prefix: string) =>
      path.endsWith('.wasm') ? wasmUrl : prefix + path,
  },
});

export function createQrDetector(): BarcodeDetector {
  return new BarcodeDetector({ formats: ['qr_code'] });
}
