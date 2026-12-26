import QRCode from 'qrcode';

import { directionForLocale } from '@/i18n/direction';
import type { TranslateParams } from '@/i18n/translate';

/**
 * A voucher as a picture (#507), for chats that show no link preview.
 *
 * Drawn on a canvas in the visitor's browser; nothing is uploaded. An image
 * gets forwarded and cannot be taken back, so it says only what the patient
 * needs at the desk: voucher number, service, clinic and expiry, with a QR
 * code to the public voucher page. The patient reference, the funder, the
 * amount and the presence code (#285) are left out — like the link preview
 * (`social-card.ts`), the builder takes a narrow shape and copies named
 * fields, so a new field on the voucher cannot reach the picture by accident.
 */
export type VoucherImageInput = {
  voucherId: string;
  /** Voucher contract, in the QR link so a scanner can tell deployments apart. */
  contract: string;
  /** Coarse service category; never a diagnosis. */
  service: string;
  clinic: string;
  /** Already formatted for the reader's locale. */
  expires: string;
};

export type VoucherImageContent = {
  brand: string;
  title: string;
  rows: { label: string; value: string }[];
  scanHint: string;
  /** What the QR code holds: the public voucher page. */
  qrText: string;
};

type Translate = (key: string, params?: TranslateParams) => string;

export function voucherImageContent(
  input: VoucherImageInput,
  origin: string,
  t: Translate,
): VoucherImageContent {
  if (!/^[1-9]\d*$/.test(input.voucherId)) {
    throw new Error(`Not a voucher id: ${input.voucherId}`);
  }
  const url = new URL(`/vouchers/${input.voucherId}`, origin);
  url.searchParams.set('contract', input.contract);
  return {
    brand: 'SCI Healthcare',
    title: t('voucher.voucherNumber', { id: input.voucherId }),
    rows: [
      { label: t('voucher.service'), value: input.service },
      { label: t('voucher.clinic'), value: input.clinic },
      { label: t('voucher.expires'), value: input.expires },
    ],
    scanHint: t('voucherImage.scanHint'),
    qrText: url.toString(),
  };
}

/** Portrait, the shape chat apps show largest; the height follows the text. */
const WIDTH = 1080;
const MARGIN = 80;
const QR_SIZE = 560;
const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

/**
 * Splits `text` over at most `maxLines` lines no wider than `maxWidth`,
 * ending the last one with an ellipsis when it does not fit. A single word
 * wider than the line is cut too: clinic names are free text on chain.
 */
export function wrapText(
  text: string,
  maxWidth: number,
  maxLines: number,
  measure: (text: string) => number,
): string[] {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const [index, word] of words.entries()) {
    const candidate = line ? `${line} ${word}` : word;
    if (!line || measure(candidate) <= maxWidth) {
      line = candidate;
      continue;
    }
    if (lines.length === maxLines - 1) {
      line = [line, ...words.slice(index)].join(' ');
      break;
    }
    lines.push(line);
    line = word;
  }
  lines.push(line);
  return lines.map((value) => {
    if (measure(value) <= maxWidth) return value;
    const characters = [...value];
    while (
      characters.length > 1 &&
      measure(`${characters.join('').trimEnd()}…`) > maxWidth
    ) {
      characters.pop();
    }
    return `${characters.join('').trimEnd()}…`;
  });
}

/**
 * Draws the card and returns it as a PNG. Light colours whatever the theme:
 * it is read on somebody else's screen, and a QR code needs the contrast.
 */
export async function renderVoucherImage(
  content: VoucherImageContent,
  locale: string,
): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This browser cannot draw images.');

  const qr = document.createElement('canvas');
  await QRCode.toCanvas(qr, content.qrText, {
    width: QR_SIZE,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: { dark: '#0d1b2a', light: '#ffffff' },
  });

  const centre = WIDTH / 2;
  const write = (
    text: string,
    y: number,
    size: number,
    weight: number,
    colour: string,
    maxLines = 1,
  ): number => {
    context.font = `${weight} ${size}px ${FONT}`;
    context.fillStyle = colour;
    const lines = wrapText(
      text,
      WIDTH - MARGIN * 2,
      maxLines,
      (value) => context.measureText(value).width,
    );
    const lineHeight = Math.round(size * 1.25);
    lines.forEach((line, index) =>
      context.fillText(line, centre, y + index * lineHeight),
    );
    return y + lines.length * lineHeight;
  };

  /** Draws everything and returns the height it needed. */
  const draw = (): number => {
    // Everything is centred, so one layout serves both reading directions.
    context.direction = directionForLocale(locale);
    context.textAlign = 'center';
    context.textBaseline = 'top';

    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, WIDTH, canvas.height);
    context.fillStyle = '#0f766e';
    context.fillRect(0, 0, WIDTH, 220);
    write(content.brand, 44, 36, 600, '#ccfbf1');
    write(content.title, 98, 68, 700, '#ffffff');

    context.drawImage(qr, centre - QR_SIZE / 2, 250, QR_SIZE, QR_SIZE);
    let y = write(content.scanHint, 826, 30, 400, '#475569', 2) + 36;
    for (const row of content.rows) {
      y = write(row.label, y, 28, 400, '#475569');
      y = write(row.value, y, 42, 600, '#0d1b2a', 2) + 22;
    }
    return y + 42;
  };

  // Once to measure, once for real: resizing a canvas clears it.
  canvas.height = draw();
  draw();

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) =>
        blob
          ? resolve(blob)
          : reject(new Error('This browser cannot save images.')),
      'image/png',
    );
  });
}
