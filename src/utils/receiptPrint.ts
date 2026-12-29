import type { Payment } from '../types';
import { formatLkr, getSriLankaDate, getSriLankaTime } from './logic';

export type ReceiptPaperFormat = '58mm' | '80mm' | 'A4';

export interface PrintableReceiptPayload {
  receiptNo: string;
  date: string;
  time: string;
  studentName: string;
  studentId: string;
  classTitle?: string;
  category?: string;
  month?: string;
  method?: string;
  discount?: number;
  amount: number;
  status?: Payment['status'];
  officerName?: string;
  instituteName: string;
  institutionCode?: string;
  address?: string;
  phone?: string;
  footer?: string;
  format?: ReceiptPaperFormat;
  isTest?: boolean;
  tr?: (text: string) => string;
}

const escapeHtml = (value: unknown): string =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const printHtmlViaHiddenIframe = (html: string): boolean => {
  if (typeof document === 'undefined' || typeof window === 'undefined') return false;

  const existing = document.getElementById('myclass-receipt-print-frame');
  if (existing) existing.remove();

  const iframe = document.createElement('iframe');
  iframe.id = 'myclass-receipt-print-frame';
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.opacity = '0';
  iframe.style.pointerEvents = 'none';
  document.body.appendChild(iframe);

  const win = iframe.contentWindow;
  const doc = win?.document;
  if (!win || !doc) {
    iframe.remove();
    return false;
  }

  doc.open();
  doc.write(html);
  doc.close();

  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    win.removeEventListener('afterprint', cleanup);
    window.setTimeout(() => {
      iframe.remove();
    }, 800);
  };

  win.addEventListener('afterprint', cleanup);
  window.setTimeout(() => {
    try {
      win.focus();
      win.print();
    } catch {
      // Fall back to removing iframe if browser blocks printing in sandbox
      cleanup();
    }
    // Safety cleanup for browsers that do not fire afterprint consistently
    window.setTimeout(cleanup, 12000);
  }, 120);

  return true;
};

/**
 * Prints an exact-sized payment receipt (58mm thermal, 80mm thermal, or A4 office page)
 * through an isolated hidden iframe so dashboard UI, sidebars, dark mode, or modals never appear.
 * Works with USB, Wi-Fi, LAN, and Bluetooth printers installed on the device, or saves an exact-sized PDF.
 */
export function printFormattedReceipt(payload: PrintableReceiptPayload): boolean {
  const tr = payload.tr ?? ((t: string) => t);
  const format: ReceiptPaperFormat = payload.format === '58mm' || payload.format === 'A4' ? payload.format : '80mm';
  const isThermal = format !== 'A4';
  const pageSize = format === '58mm' ? '58mm auto' : format === '80mm' ? '80mm auto' : 'A4 portrait';
  const pageMargin = format === '58mm' ? '2mm' : format === '80mm' ? '2.5mm' : '16mm';
  const sheetWidth = format === '58mm' ? '52mm' : format === '80mm' ? '72mm' : '100%';
  const maxWidth = format === 'A4' ? '170mm' : sheetWidth;
  const fontSize = format === '58mm' ? '10.5px' : format === '80mm' ? '11.5px' : '13px';
  const titleSize = format === '58mm' ? '13.5px' : format === '80mm' ? '15.5px' : '22px';
  const totalSize = format === '58mm' ? '13.5px' : format === '80mm' ? '15px' : '18px';
  const bottomFeed = format === '58mm' ? '10mm' : format === '80mm' ? '12mm' : '0mm';

  const row = (label: string, value: string, bold = false) =>
    `<div class="row">
      <span class="lbl">${escapeHtml(label)}</span>
      <span class="val${bold ? ' bold' : ''}">${escapeHtml(value)}</span>
    </div>`;

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(payload.receiptNo)}</title>
  <style>
    @page {
      size: ${pageSize};
      margin: ${pageMargin};
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    html, body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #000000;
      font-family: ${isThermal ? "'Courier New', 'JetBrains Mono', ui-monospace, monospace" : "-apple-system, BlinkMacSystemFont, 'Segoe UI', Inter, sans-serif"};
      font-size: ${fontSize};
      line-height: 1.38;
    }
    .receipt {
      width: ${sheetWidth};
      max-width: ${maxWidth};
      margin: ${isThermal ? '0 auto' : '0 auto'};
      padding: ${isThermal ? '1mm 0 ' + bottomFeed : '8mm 9mm'};
      ${isThermal ? '' : 'border: 1.5px solid #0f172a; border-radius: 6px;'}
    }
    .header {
      text-align: center;
      padding-bottom: ${isThermal ? '2.5mm' : '5mm'};
      border-bottom: ${isThermal ? '1px dashed #000' : '2px solid #0f172a'};
    }
    .inst {
      font-size: ${titleSize};
      font-weight: 800;
      letter-spacing: -0.01em;
      margin: 0;
    }
    .meta {
      font-size: ${isThermal ? '9.5px' : '11.5px'};
      color: ${isThermal ? '#000' : '#475569'};
      margin: 0.6mm 0 0;
    }
    .badge {
      display: inline-block;
      margin-top: ${isThermal ? '2mm' : '3mm'};
      padding: ${isThermal ? '0.6mm 2mm' : '1mm 3.5mm'};
      font-size: ${isThermal ? '9.5px' : '11px'};
      font-weight: 800;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      ${isThermal ? 'border: 1px solid #000;' : 'background: #0f172a; color: #fff; border-radius: 4px;'}
    }
    .section {
      padding: ${isThermal ? '2.5mm 0' : '4.5mm 0'};
      border-bottom: ${isThermal ? '1px dashed #000' : '1px solid #cbd5e1'};
    }
    .row {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 3mm;
      margin: ${isThermal ? '0.9mm 0' : '1.6mm 0'};
    }
    .lbl {
      color: ${isThermal ? '#000' : '#475569'};
      flex-shrink: 0;
    }
    .val {
      text-align: right;
      word-break: break-word;
    }
    .bold {
      font-weight: 800;
    }
    .total {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 3mm;
      font-size: ${totalSize};
      font-weight: 900;
      padding: ${isThermal ? '2.5mm 0' : '4mm 0'};
      border-bottom: ${isThermal ? '1px dashed #000' : '2px solid #0f172a'};
    }
    .footer {
      text-align: center;
      margin-top: ${isThermal ? '2.5mm' : '5mm'};
      font-size: ${isThermal ? '9.5px' : '11px'};
      color: ${isThermal ? '#000' : '#475569'};
    }
    .powered {
      margin-top: ${isThermal ? '2mm' : '3.5mm'};
      font-size: ${isThermal ? '9px' : '10.5px'};
      font-weight: 700;
      letter-spacing: 0.04em;
    }
    .cut-note {
      margin-top: 2mm;
      font-size: 8.5px;
      letter-spacing: 0.08em;
      text-transform: uppercase;
    }
  </style>
</head>
<body>
  <div class="receipt">
    <div class="header">
      <p class="inst">${escapeHtml(payload.instituteName || 'MyClass Institute')}</p>
      ${payload.institutionCode ? `<p class="meta">${escapeHtml(tr('Institute ID'))}: ${escapeHtml(payload.institutionCode)}</p>` : ''}
      ${payload.address ? `<p class="meta">${escapeHtml(payload.address)}</p>` : ''}
      ${payload.phone ? `<p class="meta">${escapeHtml(payload.phone)}</p>` : ''}
      <span class="badge">${escapeHtml(
        payload.isTest
          ? `${tr('TEST RECEIPT')} • ${format}`
          : payload.status === 'refunded'
          ? `${tr('REFUNDED RECEIPT')}`
          : tr('PAYMENT RECEIPT'),
      )}</span>
    </div>

    <div class="section">
      ${row(`${tr('Receipt No')}:`, payload.receiptNo, true)}
      ${row(`${tr('Date / Time')}:`, `${payload.date} ${payload.time}`)}
      ${row(`${tr('Student')}:`, payload.studentName, true)}
      ${row(`${tr('Student ID')}:`, payload.studentId)}
      ${payload.classTitle ? row(`${tr('Class')}:`, payload.classTitle) : ''}
      ${payload.category ? row(`${tr('Category')}:`, payload.month ? `${tr(payload.category)} (${payload.month})` : tr(payload.category)) : payload.month ? row(`${tr('Month')}:`, payload.month) : ''}
      ${payload.method ? row(`${tr('Method')}:`, tr(payload.method)) : ''}
      ${payload.officerName ? row(`${tr('Officer')}:`, payload.officerName) : ''}
    </div>

    ${
      payload.discount && payload.discount > 0
        ? `<div class="section">${row(`${tr('Discount')}:`, `-${formatLkr(payload.discount)}`)}</div>`
        : ''
    }

    <div class="total">
      <span>${escapeHtml(tr('TOTAL PAID'))}:</span>
      <span>${escapeHtml(formatLkr(payload.amount))}</span>
    </div>

    <div class="footer">
      ${payload.footer ? `<p style="margin:0 0 1.5mm;">${escapeHtml(payload.footer)}</p>` : ''}
      <p style="margin:0;">${escapeHtml(tr('Thank you! Keep this receipt for your records.'))}</p>
      <p class="powered">Powered by MyClass • ${escapeHtml(format)}</p>
      ${isThermal ? `<p class="cut-note">--------------------------------</p>` : ''}
    </div>
  </div>
</body>
</html>`;

  return printHtmlViaHiddenIframe(html);
}

/** Prints a quick sample receipt to verify a 58mm, 80mm, or A4 printer is aligned cleanly. */
export function printTestReceipt(options: {
  instituteName: string;
  institutionCode?: string;
  address?: string;
  phone?: string;
  footer?: string;
  format: ReceiptPaperFormat;
  tr?: (text: string) => string;
}): boolean {
  const today = getSriLankaDate();
  const tr = options.tr ?? ((t: string) => t);
  return printFormattedReceipt({
    receiptNo: 'TEST-0001',
    date: today,
    time: getSriLankaTime(),
    studentName: tr('Sample Student'),
    studentId: 'MC-TEST-0001',
    classTitle: tr('Grade 11 Mathematics'),
    category: 'Monthly Tuition',
    month: today.slice(0, 7),
    method: 'Cash',
    amount: 2500,
    instituteName: options.instituteName,
    institutionCode: options.institutionCode,
    address: options.address,
    phone: options.phone,
    footer: options.footer,
    format: options.format,
    isTest: true,
    tr: options.tr,
  });
}
