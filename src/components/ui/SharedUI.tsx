import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { X, AlertCircle, CheckCircle2, Info, AlertTriangle } from 'lucide-react';
import { useApp, type ToastItem } from '../../data/dataService';

export const BrandLogo: React.FC<{ inverted?: boolean; size?: 'sm' | 'md' }> = ({
  inverted = false,
  size = 'md',
}) => (
  <span className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0">
    <svg
      width={size === 'sm' ? 26 : 30}
      height={size === 'sm' ? 26 : 30}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect
        width="32"
        height="32"
        rx="8"
        fill={inverted ? '#FFFFFF' : 'var(--theme-ink, #10233F)'}
      />
      <path
        d="M8.5 22V10.5L16 16.5L23.5 10.5V22"
        stroke={inverted ? 'var(--theme-ink, #10233F)' : '#FFFFFF'}
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="16" cy="9.5" r="2" fill="var(--theme-accent, #2563EB)" />
    </svg>
    <span
      className={`font-bold tracking-tight ${
        size === 'sm' ? 'text-[17px]' : 'text-[19px]'
      } ${inverted ? 'text-white' : 'text-[var(--theme-ink)]'}`}
    >
      MyClass
    </span>
  </span>
);

export const WhatsAppIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="currentColor"
    aria-hidden="true"
    className={className}
  >
    <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38c1.45.79 3.08 1.21 4.74 1.21 5.46 0 9.91-4.45 9.91-9.91 0-2.65-1.03-5.14-2.9-7.01A9.816 9.816 0 0 0 12.04 2m0 18.15c-1.48 0-2.93-.4-4.2-1.15l-.3-.18-3.12.82.83-3.04-.2-.31a8.264 8.264 0 0 1-1.26-4.38c0-4.54 3.7-8.24 8.25-8.24 2.2 0 4.27.86 5.82 2.42a8.183 8.183 0 0 1 2.41 5.83c0 4.54-3.7 8.23-8.23 8.23m4.52-6.16c-.25-.12-1.47-.72-1.69-.81-.23-.08-.39-.12-.56.12-.17.25-.64.81-.78.97-.14.17-.29.19-.54.06-.25-.12-1.05-.39-1.99-1.23-.74-.66-1.23-1.47-1.38-1.72-.14-.25-.02-.38.11-.51.11-.11.25-.29.37-.43s.17-.25.25-.41c.08-.17.04-.31-.02-.43-.06-.12-.56-1.34-.76-1.84-.2-.48-.41-.42-.56-.43h-.48c-.17 0-.43.06-.66.31-.22.25-.86.85-.86 2.07 0 1.22.89 2.4 1.01 2.56.12.17 1.75 2.67 4.23 3.74.59.26 1.05.41 1.41.52.59.19 1.13.16 1.56.1.48-.07 1.47-.6 1.67-1.18.21-.58.21-1.07.14-1.18-.06-.1-.22-.16-.47-.28" />
  </svg>
);

export const Avatar: React.FC<{
  src?: string;
  name: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}> = ({ src, name, size = 'md', className = '' }) => {
  const [errored, setErrored] = useState(false);
  useEffect(() => {
    setErrored(false);
  }, [src]);
  const dims =
    size === 'sm'
      ? 'w-8 h-8 text-xs'
      : size === 'md'
      ? 'w-10 h-10 text-sm'
      : size === 'lg'
      ? 'w-14 h-14 text-base'
      : 'w-20 h-20 text-xl';
  const initials = name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('');

  if (!src || errored) {
    return (
      <div
        className={`${dims} ${className} rounded-lg bg-[var(--theme-accent-soft)] text-[var(--theme-ink)] font-semibold flex items-center justify-center shrink-0 border border-[var(--theme-border)]`}
        aria-label={name}
      >
        {initials || 'MC'}
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={name}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setErrored(true)}
      className={`${dims} ${className} rounded-lg object-cover shrink-0 border border-slate-200 bg-slate-100`}
    />
  );
};

const MAX_QR_CACHE_ENTRIES = 2500;
const qrDataUrlCache = new Map<string, string>();
const qrPendingCache = new Map<string, Promise<string>>();

const getQrCacheKey = (value: string, size: number, dark: string, light: string) =>
  `${value}|${size}|${dark}|${light}`;

const generateCachedQrDataUrl = (
  value: string,
  size: number,
  dark: string,
  light: string,
): Promise<string> => {
  const safeValue = value || 'MC-TOKEN';
  const key = getQrCacheKey(safeValue, size, dark, light);
  const hit = qrDataUrlCache.get(key);
  if (hit) return Promise.resolve(hit);
  const pending = qrPendingCache.get(key);
  if (pending) return pending;

  const width = Math.min(256, Math.max(96, Math.round(size * 2)));
  const promise = QRCode.toDataURL(safeValue, {
    width,
    margin: 1,
    color: { dark, light },
    errorCorrectionLevel: 'M',
  })
    .then((url) => {
      if (qrDataUrlCache.size >= MAX_QR_CACHE_ENTRIES) {
        const firstKey = qrDataUrlCache.keys().next().value;
        if (firstKey) qrDataUrlCache.delete(firstKey);
      }
      qrDataUrlCache.set(key, url);
      qrPendingCache.delete(key);
      return url;
    })
    .catch(() => {
      qrPendingCache.delete(key);
      return '';
    });

  qrPendingCache.set(key, promise);
  return promise;
};

/** Pre-warms cached QR data URLs in small chunks so large print jobs never freeze the UI or print blank boxes. */
export async function preloadQrDataUrls(
  values: string[],
  options: { size?: number; dark?: string; light?: string; chunkSize?: number; onProgress?: (done: number, total: number) => void },
): Promise<void> {
  const size = options.size ?? 68;
  const dark = options.dark ?? '#10233F';
  const light = options.light ?? '#FFFFFF';
  const chunkSize = options.chunkSize ?? 16;
  const unique = Array.from(new Set(values.map((v) => v || 'MC-TOKEN')));
  const total = unique.length;
  if (total === 0) return;

  let done = 0;
  for (let i = 0; i < total; i += chunkSize) {
    const slice = unique.slice(i, i + chunkSize);
    await Promise.all(slice.map((val) => generateCachedQrDataUrl(val, size, dark, light)));
    done += slice.length;
    options.onProgress?.(done, total);
    if (i + chunkSize < total) {
      await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
    }
  }
}

export const QrCodeSvg: React.FC<{ value: string; size?: number; dark?: string; light?: string }> = React.memo(({
  value,
  size = 112,
  dark = '#10233F',
  light = '#FFFFFF',
}) => {
  const safeValue = value || 'MC-TOKEN';
  const cacheKey = getQrCacheKey(safeValue, size, dark, light);
  const [svgData, setSvgData] = useState<string>(() => qrDataUrlCache.get(cacheKey) || '');

  useEffect(() => {
    const cached = qrDataUrlCache.get(cacheKey);
    if (cached) {
      setSvgData(cached);
      return;
    }
    let active = true;
    void generateCachedQrDataUrl(safeValue, size, dark, light).then((url) => {
      if (active) setSvgData(url);
    });
    return () => {
      active = false;
    };
  }, [cacheKey, safeValue, size, dark, light]);

  if (!svgData) {
    return (
      <div
        style={{ width: size, height: size }}
        className="bg-slate-100 border border-slate-200 rounded flex items-center justify-center text-[10px] text-slate-500 font-mono-num"
      >
        QR
      </div>
    );
  }

  return (
    <img
      src={svgData}
      alt={`QR token ${value}`}
      width={size}
      height={size}
      style={{ width: size, height: size }}
      decoding="async"
      className="rounded bg-white block"
    />
  );
});

export const BarcodeSvg: React.FC<{ value: string; width?: number; height?: number }> = ({
  value,
  width = 160,
  height = 36,
}) => {
  const bars: Array<{ x: number; w: number }> = [];
  let cursor = 2;
  const seed = value || 'MC2026';
  for (let i = 0; i < seed.length * 4 && cursor < width - 4; i++) {
    const code = seed.charCodeAt(i % seed.length);
    const barW = ((code + i * 7) % 3) + 1;
    const gap = ((code + i * 3) % 2) + 1;
    bars.push({ x: cursor, w: barW });
    cursor += barW + gap;
  }
  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={`Barcode for ${value}`}
      className="block max-w-full"
    >
      <rect x="0" y="0" width={width} height={height} fill="#FFFFFF" />
      {bars.map((b, idx) => (
        <rect key={idx} x={b.x} y={2} width={b.w} height={height - 14} fill="#10233F" />
      ))}
      <text
        x={width / 2}
        y={height - 2}
        textAnchor="middle"
        fontSize="8"
        fill="#475569"
        fontFamily="JetBrains Mono, monospace"
      >
        {value}
      </text>
    </svg>
  );
};

export const StatusLabel: React.FC<{
  status: string;
  tone?: 'success' | 'warning' | 'error' | 'info' | 'muted';
}> = ({ status, tone }) => {
  const { tr } = useApp();
  const s = status.toLowerCase();
  const resolved =
    tone ??
    (s.includes('paid') ||
    s.includes('active') ||
    s.includes('present') ||
    s.includes('published') ||
    s.includes('completed') ||
    s.includes('delivered') ||
    s.includes('admitted') ||
    s.includes('approved')
      ? 'success'
      : s.includes('partial') ||
        s.includes('late') ||
        s.includes('pending') ||
        s.includes('trial') ||
        s.includes('grading') ||
        s.includes('contacted')
      ? 'warning'
      : s.includes('overdue') ||
        s.includes('absent') ||
        s.includes('suspended') ||
        s.includes('lost') ||
        s.includes('fail') ||
        s.includes('unpaid') ||
        s.includes('rejected') ||
        s.includes('revoked') ||
        s.includes('refunded')
      ? 'error'
      : s.includes('open') || s.includes('live') || s.includes('upcoming') || s.includes('new')
      ? 'info'
      : 'muted');

  const colorClass =
    resolved === 'success'
      ? 'text-[#15803D]'
      : resolved === 'warning'
      ? 'text-[#B45309]'
      : resolved === 'error'
      ? 'text-[#DC2626]'
      : resolved === 'info'
      ? 'text-[var(--theme-accent-ink)]'
      : 'text-[#64748B]';

  const label = status.replace(/_/g, ' ');
  return (
    <span className={`text-xs font-semibold capitalize whitespace-nowrap ${colorClass}`}>
      {tr(label)}
    </span>
  );
};

export const Modal: React.FC<{
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxWidth?: 'md' | 'lg' | 'xl' | '2xl';
  children: React.ReactNode;
}> = ({ open, onClose, title, subtitle, maxWidth = 'lg', children }) => {
  const { tr } = useApp();
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  const tTitle = tr(title);
  const tSubtitle = subtitle ? tr(subtitle) : undefined;
  const maxW =
    maxWidth === 'md'
      ? 'max-w-md'
      : maxWidth === 'lg'
      ? 'max-w-lg'
      : maxWidth === 'xl'
      ? 'max-w-2xl'
      : 'max-w-4xl';

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[2px] flex items-center justify-center p-2.5 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={tTitle}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`w-full ${maxW} bg-white rounded-2xl sm:rounded-xl border border-slate-200 shadow-xl animate-modal-in my-auto max-h-[90vh] flex flex-col`}
      >
        <div className="flex items-start justify-between gap-3 px-4 sm:px-6 py-3 sm:py-4 border-b border-slate-200 shrink-0">
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-bold text-[var(--theme-ink)] leading-snug">{tTitle}</h2>
            {tSubtitle && <p className="text-xs sm:text-sm text-[#64748B] mt-0.5">{tSubtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={tr(`Close ${title}`)}
            className="p-1.5 rounded-lg text-slate-500 hover:text-[var(--theme-ink)] hover:bg-slate-100 transition-colors shrink-0"
          >
            <X className="w-4 h-4 sm:w-5 sm:h-5" />
          </button>
        </div>
        <div className="px-4 sm:px-6 py-3.5 sm:py-5 overflow-y-auto thin-scroll">{children}</div>
      </div>
    </div>
  );
};

export const ConfirmDialog: React.FC<{
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description: string;
  confirmLabel?: string;
  destructive?: boolean;
}> = ({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = 'Confirm',
  destructive = true,
}) => {
  const { tr } = useApp();
  return (
    <Modal open={open} onClose={onClose} title={tr(title)} maxWidth="md">
      <p className="text-sm text-[#475569] leading-relaxed">{tr(description)}</p>
      <div className="mt-4 sm:mt-6 grid grid-cols-2 sm:flex sm:items-center sm:justify-end gap-2 sm:gap-3">
        <button
          type="button"
          onClick={onClose}
          className="px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-medium text-[#172033] bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors justify-center"
        >
          {tr('Cancel')}
        </button>
        <button
          type="button"
          onClick={() => {
            onConfirm();
            onClose();
          }}
          className={`px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-semibold text-white rounded-lg transition-colors justify-center ${
            destructive
              ? 'bg-[#DC2626] hover:bg-red-700'
              : 'theme-accent-btn'
          }`}
        >
          {tr(confirmLabel)}
        </button>
      </div>
    </Modal>
  );
};

export const EmptyState: React.FC<{
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}> = ({ title, description, actionLabel, onAction }) => {
  const { tr } = useApp();
  return (
    <div className="py-8 sm:py-12 px-4 sm:px-6 text-center bg-white border border-[var(--theme-border)] rounded-xl">
      <p className="text-sm sm:text-base font-semibold text-[var(--theme-ink)]">{tr(title)}</p>
      <p className="text-xs sm:text-sm text-[#64748B] mt-1 sm:mt-1.5 max-w-md mx-auto">{tr(description)}</p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-3.5 sm:mt-4 px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-colors theme-accent-btn"
        >
          {tr(actionLabel)}
        </button>
      )}
    </div>
  );
};

export const Pagination: React.FC<{
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (next: number) => void;
  pageSizeOptions?: number[];
  onPageSizeChange?: (nextSize: number) => void;
}> = ({ page, pageSize, total, onPageChange, pageSizeOptions, onPageSizeChange }) => {
  const { tr } = useApp();
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = total === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const end = Math.min(total, safePage * pageSize);

  return (
    <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3 pt-3 sm:pt-4 border-t border-slate-200 text-xs sm:text-sm text-[#64748B]">
      <div className="flex flex-wrap items-center gap-2 sm:gap-3">
        <span className="tabular-nums">
          {tr(`Showing ${start}–${end} of ${total}`)}
        </span>
        {pageSizeOptions && onPageSizeChange && pageSizeOptions.length > 0 && (
          <label className="inline-flex items-center gap-1.5 text-xs text-[#64748B]">
            <span>{tr('Rows')}</span>
            <select
              value={pageSize}
              onChange={(e) => {
                onPageSizeChange(Number(e.target.value));
                onPageChange(1);
              }}
              aria-label={tr('Rows per page')}
              className="px-2 py-1 text-xs font-mono-num border border-slate-200 rounded-md bg-white text-[#172033]"
            >
              {pageSizeOptions.map((opt) => (
                <option key={opt} value={opt}>{opt}</option>
              ))}
            </select>
          </label>
        )}
      </div>
      <div className="flex items-center gap-1.5 sm:gap-2">
        <button
          type="button"
          disabled={safePage <= 1}
          onClick={() => onPageChange(safePage - 1)}
          className="px-2.5 sm:px-3 py-1.5 text-xs font-medium text-[#172033] bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
        >
          {tr('Previous')}
        </button>
        <span className="px-1.5 sm:px-2 text-xs font-mono-num text-[var(--theme-ink)] whitespace-nowrap">
          {safePage} / {totalPages}
        </span>
        <button
          type="button"
          disabled={safePage >= totalPages}
          onClick={() => onPageChange(safePage + 1)}
          className="px-2.5 sm:px-3 py-1.5 text-xs font-medium text-[#172033] bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
        >
          {tr('Next')}
        </button>
      </div>
    </div>
  );
};

export const SvgBarChart: React.FC<{
  data: Array<{ label: string; value: number; secondary?: number }>;
  height?: number;
  formatValue?: (v: number) => string;
  barColor?: string;
  secondaryColor?: string;
}> = ({
  data,
  height = 200,
  formatValue = (v) => String(v),
  barColor = 'var(--theme-accent, #2563EB)',
  secondaryColor = '#CBD5E1',
}) => {
  const { tr } = useApp();
  const max = Math.max(
    1,
    ...data.flatMap((d) => [d.value, d.secondary ?? 0])
  );
  return (
    <div className="w-full" role="img" aria-label={tr('Bar chart')}>
      <div
        className="flex items-end gap-2 sm:gap-3 pt-4 pb-2 border-b border-slate-200"
        style={{ height }}
      >
        {data.map((d) => {
          const pct = Math.max(4, Math.round((d.value / max) * 100));
          const pct2 =
            d.secondary !== undefined
              ? Math.max(4, Math.round((d.secondary / max) * 100))
              : null;
          return (
            <div
              key={d.label}
              className="flex-1 flex flex-col items-center justify-end h-full min-w-0 group"
            >
              <span className="text-[10px] font-mono-num text-[#64748B] mb-1 opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap">
                {formatValue(d.value)}
              </span>
              <div className="w-full flex items-end justify-center gap-1 h-full max-w-[44px]">
                <div
                  className="flex-1 rounded-t transition-all duration-300"
                  style={{ height: `${pct}%`, backgroundColor: barColor }}
                  title={`${d.label}: ${formatValue(d.value)}`}
                />
                {pct2 !== null && (
                  <div
                    className="flex-1 rounded-t transition-all duration-300"
                    style={{ height: `${pct2}%`, backgroundColor: secondaryColor }}
                    title={`${d.label} target: ${formatValue(d.secondary ?? 0)}`}
                  />
                )}
              </div>
            </div>
          );
        })}
      </div>
      <div className="flex items-center gap-2 sm:gap-3 pt-2">
        {data.map((d) => (
          <span
            key={d.label}
            className="flex-1 text-center text-[11px] text-[#64748B] truncate"
          >
            {d.label}
          </span>
        ))}
      </div>
    </div>
  );
};

export const SvgLineChart: React.FC<{
  data: Array<{ label: string; value: number }>;
  height?: number;
  stroke?: string;
  domainMin?: number;
  suffix?: string;
  formatValue?: (v: number) => string;
}> = ({
  data,
  height = 180,
  stroke = 'var(--theme-accent, #2563EB)',
  domainMin,
  suffix = '',
  formatValue,
}) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const width = 560;
  const padLeft = 52;
  const padRight = 18;
  const padY = 20;
  const innerW = width - padLeft - padRight;
  const innerH = height - padY * 2;
  const dataMax = Math.max(1, ...data.map((d) => d.value));
  const dataMin = Math.min(0, ...data.map((d) => d.value));
  const min = domainMin !== undefined ? Math.min(domainMin, dataMin) : Math.min(0, dataMin);
  const max = domainMin !== undefined ? Math.max(dataMax, min + 10) : dataMax;
  const range = Math.max(1, max - min);

  const fmt = (v: number) => (formatValue ? formatValue(v) : `${Math.round(v)}${suffix}`);

  const pts = data.map((d, i) => {
    const x = padLeft + (data.length <= 1 ? innerW / 2 : (i / (data.length - 1)) * innerW);
    const y = padY + innerH - ((d.value - min) / range) * innerH;
    return { x, y, ...d };
  });

  const linePath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
  const areaPath =
    pts.length > 0
      ? `${linePath} L ${pts[pts.length - 1].x} ${height - padY} L ${pts[0].x} ${height - padY} Z`
      : '';

  const { tr } = useApp();
  const hovered = hoverIdx !== null ? pts[hoverIdx] : null;

  return (
    <div className="w-full relative" role="img" aria-label={tr('Trend line chart')}>
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto overflow-visible">
        {[0, 0.5, 1].map((t) => {
          const y = padY + innerH * t;
          const labelVal = Math.round(max - range * t);
          return (
            <g key={t}>
              <line
                x1={padLeft}
                x2={width - padRight}
                y1={y}
                y2={y}
                stroke="#E2E8F0"
                strokeWidth="1"
              />
              <text
                x={padLeft - 8}
                y={y + 4}
                textAnchor="end"
                fontSize="10"
                fill="#64748B"
              >
                {fmt(labelVal)}
              </text>
            </g>
          );
        })}
        {areaPath && <path d={areaPath} fill={stroke} fillOpacity="0.09" />}
        {linePath && (
          <path
            d={linePath}
            fill="none"
            stroke={stroke}
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
        {hovered && (
          <line
            x1={hovered.x}
            x2={hovered.x}
            y1={padY}
            y2={height - padY}
            stroke={stroke}
            strokeOpacity="0.35"
            strokeDasharray="3 3"
          />
        )}
        {pts.map((p, i) => (
          <g
            key={`${p.label}-${i}`}
            onMouseEnter={() => setHoverIdx(i)}
            onMouseLeave={() => setHoverIdx(null)}
            className="cursor-pointer"
          >
            <circle cx={p.x} cy={p.y} r="12" fill="transparent" />
            <circle
              cx={p.x}
              cy={p.y}
              r={hoverIdx === i ? 5.5 : 3.5}
              fill={hoverIdx === i ? stroke : '#FFFFFF'}
              stroke={stroke}
              strokeWidth="2"
            />
            <text
              x={p.x}
              y={height - 2}
              textAnchor="middle"
              fontSize="10"
              fill={hoverIdx === i ? '#0F172A' : '#64748B'}
              fontWeight={hoverIdx === i ? '700' : '400'}
            >
              {p.label}
            </text>
          </g>
        ))}
        {hovered && (
          <g
            transform={`translate(${Math.min(Math.max(hovered.x, padLeft + 56), width - padRight - 56)}, ${Math.max(hovered.y - 12, 16)})`}
          >
            <rect x="-54" y="-22" width="108" height="22" rx="6" fill="#0F172A" />
            <text x="0" y="-8" textAnchor="middle" fontSize="10" fontWeight="700" fill="#FFFFFF">
              {hovered.label}: {fmt(hovered.value)}
            </text>
          </g>
        )}
      </svg>
    </div>
  );
};

export const ToastHost: React.FC<{
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}> = ({ toasts, onDismiss }) => {
  const { tr } = useApp();
  if (toasts.length === 0) return null;
  return (
    <div
      className="fixed bottom-20 lg:bottom-4 right-4 z-[70] flex flex-col gap-2 w-[calc(100vw-2rem)] max-w-sm no-print"
      aria-live="polite"
    >
      {toasts.map((t) => {
        const Icon =
          t.tone === 'success'
            ? CheckCircle2
            : t.tone === 'error'
            ? AlertCircle
            : t.tone === 'warning'
            ? AlertTriangle
            : Info;
        const accent =
          t.tone === 'success'
            ? 'text-[#16A34A]'
            : t.tone === 'error'
            ? 'text-[#DC2626]'
            : t.tone === 'warning'
            ? 'text-[#D97706]'
            : 'text-[#2563EB]';
        return (
          <div
            key={t.id}
            className="bg-white border border-slate-200 shadow-lg rounded-lg px-4 py-3 flex items-start gap-3 animate-modal-in"
          >
            <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${accent}`} />
            <span className="text-sm text-[#172033] flex-1 leading-snug">{tr(t.message)}</span>
            <button
              type="button"
              onClick={() => onDismiss(t.id)}
              aria-label={tr('Dismiss notification')}
              className="text-slate-400 hover:text-slate-700"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
