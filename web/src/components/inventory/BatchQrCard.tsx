import { type InventoryBatch } from '@api/inventory';
import { Button } from '@components/ui/Button';
import { NumberField } from '@components/ui/FormFields';
import { batchQrValue, batchShortCode } from '@lib/batchQr';
import { formatCurrency, formatDate } from '@lib/format';
import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

const MAX_COPIES = 500;

function useQrDataUrl(value: string): string | null {
  const [url, setUrl] = useState<{ value: string; url: string } | null>(null);
  useEffect(() => {
    let cancelled = false;
    void QRCode.toDataURL(value, { errorCorrectionLevel: 'M', margin: 1, width: 512 }).then(
      (result) => {
        if (!cancelled) setUrl({ value, url: result });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [value]);
  return url?.value === value ? url.url : null;
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

/** Prints `copies` sticker labels through a hidden iframe (no pop-up to block). */
function printLabels(batch: InventoryBatch, qrUrl: string, copies: number) {
  const price = batch.sale_price ? formatCurrency(batch.sale_price) : '';
  const label = `
    <div class="label">
      <img src="${qrUrl}" alt="" />
      <div class="name">${escapeHtml(batch.product.name)}</div>
      ${price ? `<div class="price">${escapeHtml(price)}</div>` : ''}
      <div class="code">${batchShortCode(batch.uid)} · ${escapeHtml(formatDate(batch.purchased_at))}</div>
    </div>`;
  const html = `<!doctype html><html><head><meta charset="utf-8" /><title>Labels</title>
    <style>
      @page { margin: 6mm; }
      body { margin: 0; font-family: system-ui, sans-serif; color: #000; }
      .sheet { display: flex; flex-wrap: wrap; gap: 3mm; }
      .label { width: 38mm; padding: 2mm; border: 1px dashed #bbb; text-align: center;
               break-inside: avoid; page-break-inside: avoid; }
      .label img { width: 32mm; height: 32mm; display: block; margin: 0 auto; }
      .name { font-size: 9pt; font-weight: 600; margin-top: 1mm; overflow-wrap: anywhere; }
      .price { font-size: 10pt; font-weight: 700; }
      .code { font-size: 7pt; color: #444; }
    </style></head>
    <body><div class="sheet">${label.repeat(copies)}</div></body></html>`;

  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;width:0;height:0;border:0;right:0;bottom:0';
  document.body.appendChild(frame);
  const doc = frame.contentDocument;
  const win = frame.contentWindow;
  if (!doc || !win) {
    frame.remove();
    return;
  }
  doc.open();
  doc.write(html);
  doc.close();
  const images = Array.from(doc.images);
  void Promise.all(
    images.map((img) =>
      img.complete ? Promise.resolve() : new Promise((done) => (img.onload = img.onerror = done)),
    ),
  ).then(() => {
    win.focus();
    win.print();
    // Some browsers return from print() before the dialog closes.
    setTimeout(() => frame.remove(), 60_000);
  });
}

/**
 * A batch's QR code with print and download. The code holds only the batch's
 * UID, which never changes, so a printed label never goes stale.
 */
export function BatchQrCard({ batch }: { batch: InventoryBatch }) {
  const { t } = useTranslation('inventory');
  const qrUrl = useQrDataUrl(batchQrValue(batch.uid));
  const [copies, setCopies] = useState('1');
  const copyCount = Math.min(MAX_COPIES, Math.max(1, Math.floor(Number(copies)) || 1));

  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
      <div className="flex shrink-0 flex-col items-center gap-1.5">
        <div className="rounded-xl bg-white p-2 shadow-xs ring-1 ring-edge-strong">
          {qrUrl ? (
            <img
              src={qrUrl}
              alt={t('qr.alt', { name: batch.product.name })}
              className="h-36 w-36"
            />
          ) : (
            <div className="h-36 w-36 animate-pulse rounded bg-neutral-100" />
          )}
        </div>
        <span className="font-mono text-xs tracking-wider text-text-muted">
          {batchShortCode(batch.uid)}
        </span>
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <p className="text-sm text-text-muted">
          {batch.sale_price
            ? t('qr.helpWithPrice', { price: formatCurrency(batch.sale_price) })
            : t('qr.help')}
        </p>
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-28">
            <NumberField label={t('qr.labels')} value={copies} onChange={setCopies} integer />
          </div>
          <Button
            type="button"
            size="lg"
            disabled={!qrUrl}
            onClick={() => qrUrl && printLabels(batch, qrUrl, copyCount)}
          >
            {t('qr.print')}
          </Button>
          {qrUrl && (
            <a
              href={qrUrl}
              download={`${batch.product.name}-${batchShortCode(batch.uid)}.png`}
              className="inline-flex h-10 items-center rounded-lg px-3 text-sm font-semibold text-text-secondary hover:bg-panel hover:text-text-primary"
            >
              {t('qr.download')}
            </a>
          )}
        </div>
      </div>
    </div>
  );
}
