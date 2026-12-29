import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  Filter,
  Layers,
  Loader2,
  Printer,
  RotateCcw,
  Scissors,
  Search,
  Sparkles,
  SlidersHorizontal,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { Student } from '../../types';
import { useApp } from '../../data/dataService';
import { getSriLankaDate } from '../../utils/logic';
import { Avatar, preloadQrDataUrls } from './SharedUI';
import {
  CARD_THEMES,
  OfficialCr80IdCard,
  type CardThemeId,
} from './StudentIdCard';

// Exact pixel equivalents of A4 paper (210mm x 297mm) at standard 96dpi
const A4_PX_W = 794;
const A4_PX_H = 1123;

interface BulkIdCardPrintModalProps {
  open: boolean;
  onClose: () => void;
  initialSelectedStudentIds?: string[];
  initialClassId?: string;
  initialGrade?: string;
  initialPrintFilter?: 'all' | 'unprinted' | 'printed';
}

export const BulkIdCardPrintModal: React.FC<BulkIdCardPrintModalProps> = ({
  open,
  onClose,
  initialSelectedStudentIds,
  initialClassId,
  initialGrade,
  initialPrintFilter,
}) => {
  const { db, updateDb, flushCloudSyncNow, pushToast, tr } = useApp();

  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [filterClassId, setFilterClassId] = useState<string>(initialClassId || 'all');
  const [filterGrade, setFilterGrade] = useState<string>(initialGrade || 'all');
  const [filterStatus, setFilterStatus] = useState<'all' | 'active'>('active');
  const [printFilter, setPrintFilter] = useState<'all' | 'unprinted' | 'printed'>(
    initialPrintFilter || 'all',
  );
  const [searchQuery, setSearchQuery] = useState('');

  const [layout, setLayout] = useState<'horizontal' | 'vertical'>('horizontal');
  const [density, setDensity] = useState<'10' | '8' | '9'>('10');
  const [sideMode, setSideMode] = useState<'front' | 'back' | 'dual'>('front');
  const [cuttingGuide, setCuttingGuide] = useState<'dashed' | 'crop-marks' | 'none'>('dashed');
  const [themeId, setThemeId] = useState<CardThemeId>(
    (db.settings.studentCardTheme as CardThemeId) || 'navy',
  );

  // Mobile/tablet tab toggle (desktop shows split view automatically)
  const [mobileTab, setMobileTab] = useState<'configure' | 'preview'>('configure');

  // Responsive preview zoom measured dynamically from container width
  const previewContainerRef = useRef<HTMLDivElement | null>(null);
  const [previewContainerWidth, setPreviewContainerWidth] = useState(720);
  const [zoomMode, setZoomMode] = useState<'fit' | 'manual'>('fit');
  const [manualScale, setManualScale] = useState(0.85);
  const [currentSheetIndex, setCurrentSheetIndex] = useState(0);

  // Performance: checklist windowing & lazy print-DOM mounting
  const [checklistLimit, setChecklistLimit] = useState(60);
  const [batchCardLimit, setBatchCardLimit] = useState<number>(100); // 0 = All in one job
  const [batchIndex, setBatchIndex] = useState(0);
  const [preparingPrint, setPreparingPrint] = useState(false);
  const [prepareProgress, setPrepareProgress] = useState<{ done: number; total: number } | null>(null);
  const [isPrinting, setIsPrinting] = useState(false);

  // Post-print confirmation tracking so printed IDs are marked accurately
  const [pendingConfirmIds, setPendingConfirmIds] = useState<string[] | null>(null);

  // Sync theme when institute default changes
  useEffect(() => {
    setThemeId((db.settings.studentCardTheme as CardThemeId) || 'navy');
  }, [db.settings.studentCardTheme]);

  // Initialize state cleanly whenever modal opens
  useEffect(() => {
    if (!open) return;

    const hasExplicitSelection = Boolean(
      initialSelectedStudentIds && initialSelectedStudentIds.length > 0,
    );
    const hasUnprinted = db.students.some((s) => s.status === 'active' && !s.idCardPrinted);

    if (initialPrintFilter) {
      setPrintFilter(initialPrintFilter);
    } else if (!hasExplicitSelection && hasUnprinted) {
      setPrintFilter('unprinted');
    } else {
      setPrintFilter('all');
    }

    if (hasExplicitSelection && initialSelectedStudentIds) {
      setSelectedIds(new Set(initialSelectedStudentIds));
    } else if (hasUnprinted && initialPrintFilter !== 'all' && initialPrintFilter !== 'printed') {
      setSelectedIds(
        new Set(db.students.filter((s) => s.status === 'active' && !s.idCardPrinted).map((s) => s.id)),
      );
    } else if (initialPrintFilter === 'printed') {
      setSelectedIds(
        new Set(db.students.filter((s) => s.status === 'active' && s.idCardPrinted).map((s) => s.id)),
      );
    } else {
      setSelectedIds(
        new Set(db.students.filter((s) => s.status === 'active').map((s) => s.id)),
      );
    }

    setFilterClassId(initialClassId || 'all');
    setFilterGrade(initialGrade || 'all');
    setCurrentSheetIndex(0);
    setBatchIndex(0);
    setChecklistLimit(60);
    setPreparingPrint(false);
    setPrepareProgress(null);
    setIsPrinting(false);
    setPendingConfirmIds(null);
    setMobileTab('configure');
    setZoomMode('fit');
  }, [open, initialSelectedStudentIds, initialClassId, initialGrade, initialPrintFilter]); // eslint-disable-line react-hooks/exhaustive-deps

  // Measure preview viewport width so A4 sheet ALWAYS fits cleanly with zero ghost scroll space
  useEffect(() => {
    if (!open) return;
    const node = previewContainerRef.current;
    if (!node) return;
    const updateWidth = () => {
      const next = node.clientWidth;
      if (next > 0) setPreviewContainerWidth(next);
    };
    updateWidth();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => updateWidth());
      ro.observe(node);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', updateWidth);
    return () => window.removeEventListener('resize', updateWidth);
  }, [open, mobileTab]);

  // Adjust density cleanly when layout changes
  useEffect(() => {
    if (layout === 'vertical') {
      setDensity('9');
    } else if (density === '9') {
      setDensity('10');
    }
  }, [layout, density]);

  // Prevent background page scrolling while modal is open
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  // Global print counts across the whole institute
  const printStats = useMemo(() => {
    let printed = 0;
    let unprinted = 0;
    for (const s of db.students) {
      if (filterStatus === 'active' && s.status !== 'active') continue;
      if (s.idCardPrinted) printed += 1;
      else unprinted += 1;
    }
    return { printed, unprinted, total: printed + unprinted };
  }, [db.students, filterStatus]);

  // O(1) lookup map so cards never scan db.classes repeatedly
  const classTitleMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of db.classes) map.set(c.id, c.title);
    return map;
  }, [db.classes]);

  const availableGrades = useMemo(() => {
    const set = new Set<string>();
    for (const s of db.students) {
      if (s.grade) set.add(s.grade);
    }
    return Array.from(set).sort();
  }, [db.students]);

  // Reset checklist window whenever filters change
  useEffect(() => {
    setChecklistLimit(60);
  }, [filterClassId, filterGrade, filterStatus, printFilter, searchQuery]);

  const filteredCandidates = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return db.students.filter((s) => {
      if (filterStatus === 'active' && s.status !== 'active') return false;
      if (printFilter === 'unprinted' && s.idCardPrinted) return false;
      if (printFilter === 'printed' && !s.idCardPrinted) return false;
      if (filterClassId !== 'all' && !s.enrolledClassIds.includes(filterClassId)) return false;
      if (filterGrade !== 'all' && s.grade !== filterGrade) return false;
      if (q) {
        const matchesName = s.name.toLowerCase().includes(q);
        const matchesId = s.id.toLowerCase().includes(q);
        const matchesSchool = (s.school || '').toLowerCase().includes(q);
        if (!matchesName && !matchesId && !matchesSchool) return false;
      }
      return true;
    });
  }, [db.students, filterClassId, filterGrade, filterStatus, printFilter, searchQuery]);

  const selectedStudents = useMemo(
    () => filteredCandidates.filter((s) => selectedIds.has(s.id)),
    [filteredCandidates, selectedIds],
  );

  const alreadyPrintedInSelection = useMemo(
    () => selectedStudents.filter((s) => s.idCardPrinted),
    [selectedStudents],
  );

  const cardsPerSheet = useMemo(() => {
    if (layout === 'vertical') return 9;
    return density === '8' ? 8 : 10;
  }, [layout, density]);

  const studentChunks = useMemo(() => {
    const chunks: Student[][] = [];
    for (let i = 0; i < selectedStudents.length; i += cardsPerSheet) {
      chunks.push(selectedStudents.slice(i, i + cardsPerSheet));
    }
    return chunks;
  }, [selectedStudents, cardsPerSheet]);

  const printPages = useMemo(() => {
    interface SheetSpec {
      chunkIndex: number;
      pageNumber: number;
      side: 'front' | 'back';
      students: Student[];
    }
    const pages: SheetSpec[] = [];
    let pageNum = 1;
    studentChunks.forEach((chunk, chunkIdx) => {
      if (sideMode === 'front' || sideMode === 'dual') {
        pages.push({ chunkIndex: chunkIdx, pageNumber: pageNum++, side: 'front', students: chunk });
      }
      if (sideMode === 'back' || sideMode === 'dual') {
        pages.push({ chunkIndex: chunkIdx, pageNumber: pageNum++, side: 'back', students: chunk });
      }
    });
    return pages;
  }, [studentChunks, sideMode]);

  const totalPages = printPages.length;

  // Smart batching for large rosters (500–1000+ cards) so browser print dialog stays fast & crisp
  const pagesPerBatch = useMemo(() => {
    if (batchCardLimit === 0) return Math.max(1, totalPages);
    const sheetsPerLimit = Math.max(1, Math.ceil(batchCardLimit / cardsPerSheet));
    return sideMode === 'dual' ? sheetsPerLimit * 2 : sheetsPerLimit;
  }, [batchCardLimit, cardsPerSheet, sideMode, totalPages]);

  const totalBatches = Math.max(1, Math.ceil(totalPages / pagesPerBatch));
  const safeBatchIndex = Math.min(batchIndex, totalBatches - 1);

  const activeBatchPages = useMemo(() => {
    const start = safeBatchIndex * pagesPerBatch;
    return printPages.slice(start, start + pagesPerBatch);
  }, [printPages, safeBatchIndex, pagesPerBatch]);

  const activeBatchStudents = useMemo(() => {
    const seen = new Set<string>();
    const list: Student[] = [];
    for (const p of activeBatchPages) {
      for (const s of p.students) {
        if (!seen.has(s.id)) {
          seen.add(s.id);
          list.push(s);
        }
      }
    }
    return list;
  }, [activeBatchPages]);

  const activeBatchRangeLabel = useMemo(() => {
    if (activeBatchStudents.length === 0) return '';
    const startCard = safeBatchIndex * (batchCardLimit === 0 ? selectedStudents.length : Math.ceil(batchCardLimit / cardsPerSheet) * cardsPerSheet) + 1;
    const endCard = Math.min(selectedStudents.length, startCard + activeBatchStudents.length - 1);
    return `${startCard}–${endCard}`;
  }, [activeBatchStudents.length, batchCardLimit, cardsPerSheet, safeBatchIndex, selectedStudents.length]);

  useEffect(() => {
    if (batchIndex >= totalBatches) {
      setBatchIndex(Math.max(0, totalBatches - 1));
    }
  }, [batchIndex, totalBatches]);

  useEffect(() => {
    if (currentSheetIndex >= totalPages && totalPages > 0) {
      setCurrentSheetIndex(totalPages - 1);
    } else if (totalPages === 0 && currentSheetIndex !== 0) {
      setCurrentSheetIndex(0);
    }
  }, [currentSheetIndex, totalPages]);

  // Exact auto-fit scale based on measured container width
  const effectiveScale = useMemo(() => {
    if (zoomMode === 'manual') return manualScale;
    const horizontalPadding = previewContainerWidth < 640 ? 24 : 48;
    const availW = Math.max(260, previewContainerWidth - horizontalPadding);
    return Math.min(0.95, Math.max(0.32, availW / A4_PX_W));
  }, [zoomMode, manualScale, previewContainerWidth]);

  const toggleStudent = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSelectAll = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const s of filteredCandidates) next.add(s.id);
      return next;
    });
  };

  const handleSelectUnprintedOnly = () => {
    setPrintFilter('unprinted');
    const unprinted = db.students.filter(
      (s) => (filterStatus === 'all' || s.status === 'active') && !s.idCardPrinted,
    );
    setSelectedIds(new Set(unprinted.map((s) => s.id)));
  };

  const handleExcludePrintedFromSelection = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const s of alreadyPrintedInSelection) next.delete(s.id);
      return next;
    });
    pushToast(`Excluded ${alreadyPrintedInSelection.length} already-printed student(s).`, 'info');
  };

  const handleDeselectAll = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const s of filteredCandidates) next.delete(s.id);
      return next;
    });
  };

  const applyPrintStatus = async (ids: string[], printed: boolean) => {
    if (ids.length === 0) return;
    const idSet = new Set(ids);
    const today = getSriLankaDate();
    updateDb((prev) => ({
      ...prev,
      students: prev.students.map((s) => {
        if (!idSet.has(s.id)) return s;
        if (printed) {
          return {
            ...s,
            idCardPrinted: true,
            idCardPrintedAt: today,
            idCardPrintCount: (s.idCardPrintCount || 0) + 1,
          };
        }
        return {
          ...s,
          idCardPrinted: false,
          idCardPrintedAt: undefined,
        };
      }),
      auditLogs: [
        {
          id: `aud-${Date.now()}`,
          actor: 'Centre Owner',
          role: 'Owner',
          action: printed ? 'Marked student ID cards as printed' : 'Reset student ID cards to unprinted',
          target: `${ids.length} student card(s)`,
          timestamp: new Date().toISOString().slice(0, 16).replace('T', ' '),
        },
        ...prev.auditLogs,
      ],
    }));
    await flushCloudSyncNow();
    pushToast(
      printed
        ? `Marked ${ids.length} student ID card(s) as printed — they won't repeat by mistake.`
        : `Reset ${ids.length} student ID card(s) to unprinted for reprinting.`,
      'success',
    );
    setPendingConfirmIds(null);
  };

  const triggerPrint = async () => {
    if (activeBatchPages.length === 0 || preparingPrint || isPrinting) return;
    const batchIds = activeBatchStudents.map((s) => s.id);
    const activeTheme = CARD_THEMES.find((t) => t.id === themeId) ?? CARD_THEMES[0];

    setPreparingPrint(true);
    setPrepareProgress({ done: 0, total: activeBatchStudents.length });

    try {
      // Pre-warm all QR codes for THIS batch only in tiny chunks (prevents blank QR boxes & UI freeze)
      await preloadQrDataUrls(
        activeBatchStudents.map((s) => s.cardToken),
        {
          size: layout === 'vertical' ? 54 : 68,
          dark: activeTheme.qrDark,
          light: '#FFFFFF',
          chunkSize: 16,
          onProgress: (done, total) => setPrepareProgress({ done, total }),
        },
      );
    } catch {
      // Continue gracefully even if a single QR fails
    }

    const styleEl = document.createElement('style');
    styleEl.id = 'a4-bulk-print-styles';
    styleEl.textContent = `
      @page {
        size: 210mm 297mm;
        margin: 0mm !important;
      }
      @media print {
        html, body {
          width: 210mm !important;
          height: auto !important;
          margin: 0 !important;
          padding: 0 !important;
          background: #FFFFFF !important;
          overflow: visible !important;
          -webkit-print-color-adjust: exact !important;
          print-color-adjust: exact !important;
        }
        body.printing-a4-cards > *:not(.print-a4-container) {
          display: none !important;
        }
        body.printing-a4-cards > .print-a4-container {
          display: block !important;
          position: static !important;
          width: 210mm !important;
          margin: 0 !important;
          padding: 0 !important;
          overflow: visible !important;
          background: #FFFFFF !important;
        }
        .a4-print-sheet {
          position: relative !important;
          display: flex !important;
          flex-direction: column !important;
          justify-content: space-between !important;
          width: 210mm !important;
          height: 296mm !important;
          min-height: 296mm !important;
          max-height: 296mm !important;
          margin: 0 !important;
          overflow: hidden !important;
          page-break-after: always !important;
          break-after: page !important;
          page-break-inside: avoid !important;
          break-inside: avoid !important;
          box-shadow: none !important;
          border: none !important;
          background: #FFFFFF !important;
        }
        .a4-print-sheet:last-child {
          page-break-after: auto !important;
          break-after: auto !important;
        }
        .a4-card-slot {
          break-inside: avoid !important;
          page-break-inside: avoid !important;
        }
      }
    `;
    document.head.appendChild(styleEl);
    document.body.classList.add('printing-a4-cards');

    // Mount ONLY this batch's print DOM directly under document.body right before opening the print dialog
    setIsPrinting(true);
    setPreparingPrint(false);
    setPrepareProgress(null);

    let cleaned = false;
    const cleanUp = () => {
      if (cleaned) return;
      cleaned = true;
      document.body.classList.remove('printing-a4-cards');
      const el = document.getElementById('a4-bulk-print-styles');
      if (el) el.remove();
      window.removeEventListener('afterprint', cleanUp);
      setIsPrinting(false);
      setPendingConfirmIds(batchIds);
    };

    window.addEventListener('afterprint', cleanUp);
    // Allow React to paint the print DOM & cached QR images before invoking print
    const waitMs = Math.min(900, Math.max(180, activeBatchPages.length * 18));
    window.setTimeout(() => {
      window.print();
      // Fallback for browsers that do not fire afterprint consistently
      window.setTimeout(cleanUp, 2500);
    }, waitMs);
  };

  if (!open) return null;

  const currentSheet = printPages[currentSheetIndex];

  const getDisplayCards = (students: Student[], side: 'front' | 'back') => {
    if (side === 'front') return students;
    if (layout === 'horizontal') {
      const cols = 2;
      const rows = density === '8' ? 4 : 5;
      const mirrored: Array<Student | null> = new Array(rows * cols).fill(null);
      for (let r = 0; r < rows; r++) {
        const leftIdx = r * cols;
        const rightIdx = r * cols + 1;
        mirrored[leftIdx] = students[rightIdx] || null;
        mirrored[rightIdx] = students[leftIdx] || null;
      }
      return mirrored;
    }
    if (layout === 'vertical') {
      const cols = 3;
      const rows = 3;
      const mirrored: Array<Student | null> = new Array(rows * cols).fill(null);
      for (let r = 0; r < rows; r++) {
        const c0 = r * cols;
        const c1 = r * cols + 1;
        const c2 = r * cols + 2;
        mirrored[c0] = students[c2] || null;
        mirrored[c1] = students[c1] || null;
        mirrored[c2] = students[c0] || null;
      }
      return mirrored;
    }
    return students;
  };

  // Safe A4 dimensions guaranteed to stay inside 296mm printable height with zero slicing
  const sheetPadX = layout === 'vertical' ? '16.0mm' : '13.4mm';
  const sheetPadY = density === '8' ? '12.0mm' : layout === 'vertical' ? '8.5mm' : '4.5mm';
  const gridColGap = layout === 'vertical' ? '8.0mm' : '9.0mm';
  const gridRowGap = layout === 'vertical' ? '5.5mm' : density === '8' ? '14.0mm' : '2.0mm';

  const renderSheetContent = (sheet: (typeof printPages)[number], isPrintDom = false) => (
    <div
      className={`a4-print-sheet bg-white text-slate-900 overflow-hidden flex flex-col justify-between select-none box-border ${
        isPrintDom ? '' : 'shadow-2xl border border-slate-300'
      }`}
      style={{
        width: '210mm',
        height: isPrintDom ? '296mm' : '297mm',
        paddingTop: sheetPadY,
        paddingBottom: sheetPadY,
        paddingLeft: sheetPadX,
        paddingRight: sheetPadX,
        boxSizing: 'border-box',
      }}
    >
      {/* Sheet Header */}
      <div className="flex items-center justify-between text-[6.5px] leading-none font-mono-num text-slate-400 px-[1mm] shrink-0">
        <span>
          {db.settings.name || 'INSTITUTION'} • OFFICIAL CR-80 STUDENT CARDS •{' '}
          {layout === 'horizontal' ? '85.6 × 54.0 mm' : '54.0 × 85.6 mm'}
        </span>
        <span>
          SHEET {sheet.pageNumber} OF {totalPages} • {sheet.side.toUpperCase()} SIDE
        </span>
      </div>

      {/* Cards Grid */}
      <div
        className="flex-1 flex items-center justify-center min-h-0"
      >
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: layout === 'vertical' ? 'repeat(3, 54.0mm)' : 'repeat(2, 85.6mm)',
            gridTemplateRows:
              layout === 'vertical'
                ? 'repeat(3, 85.6mm)'
                : density === '8'
                ? 'repeat(4, 54.0mm)'
                : 'repeat(5, 54.0mm)',
            columnGap: gridColGap,
            rowGap: gridRowGap,
            justifyContent: 'center',
            alignContent: 'center',
          }}
        >
          {getDisplayCards(sheet.students, sheet.side).map((st, idx) => {
            if (!st) {
              return (
                <div
                  key={`empty-${isPrintDom ? 'p' : 'v'}-${sheet.pageNumber}-${idx}`}
                  className={
                    isPrintDom
                      ? 'a4-card-slot'
                      : 'a4-card-slot border border-dashed border-slate-200 rounded-[3.18mm] flex items-center justify-center text-[7px] text-slate-300 font-mono-num'
                  }
                  style={{
                    width: layout === 'vertical' ? '54.0mm' : '85.6mm',
                    height: layout === 'vertical' ? '85.6mm' : '54.0mm',
                  }}
                >
                  {!isPrintDom ? 'BLANK' : null}
                </div>
              );
            }
            const classTitle = classTitleMap.get(st.enrolledClassIds[0]) ?? tr(st.grade);
            return (
              <div
                key={`${isPrintDom ? 'p' : 'v'}-${sheet.pageNumber}-${st.id}-${sheet.side}-${idx}`}
                className="a4-card-slot"
                style={{
                  width: layout === 'vertical' ? '54.0mm' : '85.6mm',
                  height: layout === 'vertical' ? '85.6mm' : '54.0mm',
                }}
              >
                <OfficialCr80IdCard
                  student={st}
                  side={sheet.side}
                  instituteName={db.settings.name}
                  institutionCode={db.settings.institutionCode}
                  classTitle={classTitle}
                  themeId={themeId}
                  layout={layout}
                  cuttingGuide={cuttingGuide}
                  tr={tr}
                />
              </div>
            );
          })}
        </div>
      </div>

      {/* Sheet Footer */}
      <div className="flex items-center justify-between text-[6px] leading-none font-mono-num text-slate-400 px-[1mm] shrink-0">
        <span>MyClass • ISO/IEC 7810 ID-1 Standard • Print Scale 100%</span>
        <span>{tr('CUT ALONG GUIDELINES FOR PVC CARD POUCHES OR LAMINATION')}</span>
      </div>
    </div>
  );

  return (
    <div
      data-modal-backdrop
      className="fixed inset-0 z-50 flex items-center justify-center p-0 sm:p-3 lg:p-5 bg-slate-900/75 backdrop-blur-xs"
    >
      <div
        data-modal-dialog
        className="bg-white w-full h-[100dvh] sm:h-[92vh] sm:max-h-[920px] sm:max-w-[1380px] sm:rounded-2xl flex flex-col shadow-2xl overflow-hidden border border-slate-200"
      >
        {/* Top Modal Header */}
        <div className="px-4 sm:px-5 py-3 sm:py-3.5 border-b border-slate-200 flex items-center justify-between gap-3 bg-slate-50/80 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className="w-8 h-8 rounded-lg flex items-center justify-center text-white shrink-0"
              style={{ backgroundColor: 'var(--theme-primary, #0F172A)' }}
            >
              <Printer className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                {tr('Bulk Print Student ID Cards (A4)')}
              </h2>
              <p className="text-[11px] text-slate-500 truncate">
                <span className="font-semibold text-emerald-700">{printStats.printed} {tr('printed')}</span>
                {' · '}
                <span className="font-semibold text-amber-700">{printStats.unprinted} {tr('not printed')}</span>
                <span className="hidden sm:inline"> · CR-80 (85.6 × 54.0 mm)</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden xl:inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold bg-blue-50 text-blue-700 border border-blue-200 rounded-md">
              <Sparkles className="w-3 h-3" />
              ISO/IEC 7810 ID-1
            </span>
            <button
              type="button"
              onClick={onClose}
              className="p-2 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-200/70 transition"
              aria-label={tr('Close')}
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Post-Print Confirmation Bar */}
        {pendingConfirmIds && pendingConfirmIds.length > 0 && (
          <div className="px-4 sm:px-5 py-3 bg-emerald-50 border-b border-emerald-200 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
            <div className="flex items-center gap-2 text-xs text-emerald-950">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>
                {tr(`Did these ${pendingConfirmIds.length} student ID card(s) print successfully?`)}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void applyPrintStatus(pendingConfirmIds, true)}
                className="px-3.5 py-1.5 text-xs font-bold bg-[#059669] hover:bg-emerald-700 text-white rounded-lg inline-flex items-center gap-1.5"
              >
                <Check className="w-3.5 h-3.5" />
                {tr('Yes, Mark as Printed')}
              </button>
              <button
                type="button"
                onClick={() => setPendingConfirmIds(null)}
                className="px-3 py-1.5 text-xs font-semibold bg-white border border-emerald-300 text-emerald-900 rounded-lg hover:bg-emerald-100"
              >
                {tr('Not Yet')}
              </button>
            </div>
          </div>
        )}

        {/* Duplicate-Print Warning Banner */}
        {alreadyPrintedInSelection.length > 0 && !pendingConfirmIds && (
          <div className="px-4 sm:px-5 py-2 bg-amber-50 border-b border-amber-200 flex flex-wrap items-center justify-between gap-2 shrink-0 text-xs text-amber-950">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              {tr(`${alreadyPrintedInSelection.length} selected student(s) are already marked as Printed.`)}
            </span>
            <button
              type="button"
              onClick={handleExcludePrintedFromSelection}
              className="px-2.5 py-1 text-[11px] font-bold bg-white border border-amber-300 text-amber-900 rounded-md hover:bg-amber-100 whitespace-nowrap"
            >
              {tr('Exclude Already Printed')}
            </button>
          </div>
        )}

        {/* Mobile/Tablet View Switcher */}
        <div className="lg:hidden px-4 py-2 bg-white border-b border-slate-200 shrink-0">
          <div className="grid grid-cols-2 gap-1 bg-slate-100 p-1 rounded-xl text-xs">
            <button
              type="button"
              onClick={() => setMobileTab('configure')}
              className={`py-1.5 px-3 rounded-lg font-semibold inline-flex items-center justify-center gap-1.5 ${
                mobileTab === 'configure' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              {tr('Settings & Students')} ({selectedStudents.length})
            </button>
            <button
              type="button"
              onClick={() => setMobileTab('preview')}
              className={`py-1.5 px-3 rounded-lg font-semibold inline-flex items-center justify-center gap-1.5 ${
                mobileTab === 'preview' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              {tr('A4 Preview')} ({totalPages})
            </button>
          </div>
        </div>

        {/* Main Body: Responsive Split on Desktop / Tabbed Scroll on Mobile */}
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
          {/* Left Controls & Student Checklist */}
          <div
            className={`${
              mobileTab === 'configure' ? 'flex' : 'hidden lg:flex'
            } flex-col flex-1 lg:flex-none lg:w-[400px] xl:w-[430px] min-h-0 shrink-0 lg:border-r border-slate-200 bg-[#F8FAFC] overflow-y-auto thin-scroll p-3.5 sm:p-4 space-y-3.5`}
          >
            {/* Print Tracking Filter Tabs */}
            <div className="bg-white p-3 rounded-xl border border-slate-200 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                  <Filter className="w-3.5 h-3.5 text-slate-500" />
                  {tr('Card Print Status')}
                </span>
                <button
                  type="button"
                  onClick={handleSelectUnprintedOnly}
                  className="text-[11px] font-semibold text-blue-600 hover:underline"
                >
                  {tr('Pick Unprinted')}
                </button>
              </div>
              <div className="grid grid-cols-3 gap-1 bg-slate-100 p-1 rounded-lg text-[11px]">
                {(
                  [
                    { id: 'unprinted', label: `${tr('Not Printed')} (${printStats.unprinted})` },
                    { id: 'printed', label: `${tr('Printed')} (${printStats.printed})` },
                    { id: 'all', label: `${tr('All')} (${printStats.total})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setPrintFilter(tab.id)}
                    className={`py-1.5 px-1.5 rounded-md font-semibold truncate transition ${
                      printFilter === tab.id
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Student Selection & Filters */}
            <div className="bg-white p-3.5 rounded-xl border border-slate-200 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-900">
                  {tr('Students')}
                </span>
                <span
                  className="text-xs font-mono-num font-bold"
                  style={{ color: 'var(--theme-accent-ink, #4338CA)' }}
                >
                  {selectedStudents.length} / {filteredCandidates.length} {tr('selected')}
                </span>
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder={tr('Search student name or ID…')}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:bg-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <select
                  aria-label={tr('Filter by class')}
                  value={filterClassId}
                  onChange={(e) => setFilterClassId(e.target.value)}
                  className="w-full px-2 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  <option value="all">{tr('All Classes')}</option>
                  {db.classes.map((c) => (
                    <option key={c.id} value={c.id}>{c.title}</option>
                  ))}
                </select>
                <select
                  aria-label={tr('Filter by grade')}
                  value={filterGrade}
                  onChange={(e) => setFilterGrade(e.target.value)}
                  className="w-full px-2 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  <option value="all">{tr('All Grades')}</option>
                  {availableGrades.map((g) => (
                    <option key={g} value={g}>{tr(g)}</option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] pt-1 border-t border-slate-100">
                <label className="inline-flex items-center gap-1.5 font-medium text-slate-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={filterStatus === 'active'}
                    onChange={(e) => setFilterStatus(e.target.checked ? 'active' : 'all')}
                    className="rounded border-slate-300 text-slate-900"
                  />
                  <span>{tr('Active only')}</span>
                </label>

                <div className="flex items-center gap-2">
                  <button type="button" onClick={handleSelectAll} className="text-blue-600 hover:underline font-semibold">
                    {tr('Select All')}
                  </button>
                  <span className="text-slate-300">·</span>
                  <button type="button" onClick={handleDeselectAll} className="text-slate-500 hover:underline">
                    {tr('Clear')}
                  </button>
                </div>
              </div>

              {/* Scrollable Individual Student Checklist (windowed for instant rendering on 500–1000+ rosters) */}
              <div className="border border-slate-200 rounded-lg max-h-[210px] overflow-y-auto thin-scroll divide-y divide-slate-100">
                {filteredCandidates.length === 0 ? (
                  <p className="text-xs text-slate-500 text-center py-5 px-3">
                    {printFilter === 'unprinted'
                      ? tr('All student ID cards are already marked as printed!')
                      : tr('No students match your filters.')}
                  </p>
                ) : (
                  <>
                    {filteredCandidates.slice(0, checklistLimit).map((s) => {
                      const checked = selectedIds.has(s.id);
                      return (
                        <label
                          key={s.id}
                          className={`flex items-center gap-2.5 px-2.5 py-2 cursor-pointer text-xs transition ${
                            checked ? 'bg-blue-50/60' : 'bg-white hover:bg-slate-50'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleStudent(s.id)}
                            className="rounded border-slate-300 text-blue-600 shrink-0"
                          />
                          <Avatar src={s.photoUrl} name={s.name} size="sm" />
                          <div className="min-w-0 flex-1">
                            <p className="font-semibold text-slate-900 truncate leading-tight">{s.name}</p>
                            <p className="text-[10.5px] font-mono-num text-slate-500 truncate">
                              {s.id} · {tr(s.grade)}
                            </p>
                          </div>
                          {s.idCardPrinted ? (
                            <span
                              className="px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-700 text-[9.5px] font-bold shrink-0 whitespace-nowrap"
                              title={s.idCardPrintedAt ? `Printed ${s.idCardPrintedAt}` : 'Printed'}
                            >
                              {tr('Printed')}
                            </span>
                          ) : (
                            <span className="px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 text-[9.5px] font-bold shrink-0 whitespace-nowrap">
                              {tr('Pending')}
                            </span>
                          )}
                        </label>
                      );
                    })}
                    {filteredCandidates.length > checklistLimit && (
                      <div className="p-2 bg-slate-50 text-center">
                        <button
                          type="button"
                          onClick={() => setChecklistLimit((n) => n + 100)}
                          className="text-[11px] font-semibold text-blue-700 hover:underline"
                        >
                          {tr(`Showing ${checklistLimit} of ${filteredCandidates.length} — Load 100 more`)}
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>

              {/* Manual Mark / Reset actions */}
              {selectedStudents.length > 0 && (
                <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => void applyPrintStatus(selectedStudents.map((s) => s.id), true)}
                    className="py-1.5 px-2 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-800 font-semibold hover:bg-emerald-100 inline-flex items-center justify-center gap-1"
                  >
                    <CheckCircle2 className="w-3 h-3" />
                    {tr('Mark Printed')}
                  </button>
                  <button
                    type="button"
                    onClick={() => void applyPrintStatus(selectedStudents.map((s) => s.id), false)}
                    className="py-1.5 px-2 rounded-lg border border-slate-200 bg-white text-slate-700 font-semibold hover:bg-slate-50 inline-flex items-center justify-center gap-1"
                  >
                    <RotateCcw className="w-3 h-3" />
                    {tr('Reset to Unprinted')}
                  </button>
                </div>
              )}
            </div>

            {/* A4 Layout Settings */}
            <div className="bg-white p-3.5 rounded-xl border border-slate-200 space-y-3">
              <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-slate-500" />
                {tr('A4 Sheet Layout')}
              </span>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setLayout('horizontal')}
                  className={`px-2.5 py-2 text-xs font-semibold rounded-lg border text-left flex items-center gap-2 ${
                    layout === 'horizontal'
                      ? 'border-blue-600 bg-blue-50/50 text-blue-900 ring-1 ring-blue-600'
                      : 'border-slate-200 text-slate-700 bg-white hover:bg-slate-50'
                  }`}
                >
                  <span className="w-5 h-3 rounded-xs border border-current shrink-0" />
                  <div className="min-w-0">
                    <p className="leading-none truncate">{tr('Landscape')}</p>
                    <p className="text-[10px] text-slate-400 mt-0.5 font-mono-num font-normal">85.6 × 54 mm</p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setLayout('vertical')}
                  className={`px-2.5 py-2 text-xs font-semibold rounded-lg border text-left flex items-center gap-2 ${
                    layout === 'vertical'
                      ? 'border-blue-600 bg-blue-50/50 text-blue-900 ring-1 ring-blue-600'
                      : 'border-slate-200 text-slate-700 bg-white hover:bg-slate-50'
                  }`}
                >
                  <span className="w-3 h-5 rounded-xs border border-current shrink-0" />
                  <div className="min-w-0">
                    <p className="leading-none truncate">{tr('Portrait')}</p>
                    <p className="text-[10px] text-slate-400 mt-0.5 font-mono-num font-normal">54 × 85.6 mm</p>
                  </div>
                </button>
              </div>

              {layout === 'horizontal' ? (
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setDensity('10')}
                    className={`p-2 rounded-lg border text-left ${
                      density === '10'
                        ? 'border-blue-600 bg-blue-50/50 text-blue-900 ring-1 ring-blue-600'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <strong className="text-xs font-bold block">{tr('10 / Sheet (2×5)')}</strong>
                    <span className="text-[10px] text-slate-500">{tr('Maximum fit')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDensity('8')}
                    className={`p-2 rounded-lg border text-left ${
                      density === '8'
                        ? 'border-blue-600 bg-blue-50/50 text-blue-900 ring-1 ring-blue-600'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <strong className="text-xs font-bold block">{tr('8 / Sheet (2×4)')}</strong>
                    <span className="text-[10px] text-slate-500">{tr('Extra cut space')}</span>
                  </button>
                </div>
              ) : (
                <div className="px-3 py-2 rounded-lg border border-blue-600 bg-blue-50/50 text-blue-900 text-xs">
                  <strong className="font-bold">{tr('9 Cards / Sheet (3×3)')}</strong>
                </div>
              )}

              <div className="grid grid-cols-3 gap-1.5 text-[11px]">
                {(
                  [
                    { id: 'front', label: tr('Front') },
                    { id: 'back', label: tr('Back') },
                    { id: 'dual', label: tr('Front & Back') },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setSideMode(m.id)}
                    className={`py-1.5 px-2 text-center rounded-lg border font-semibold ${
                      sideMode === m.id
                        ? 'border-blue-600 bg-blue-50 text-blue-900 ring-1 ring-blue-600'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              <div>
                <label className="text-[11px] font-semibold text-slate-600 mb-1 flex items-center gap-1">
                  <Scissors className="w-3 h-3 text-slate-400" />
                  {tr('Cutting Guides')}
                </label>
                <div className="grid grid-cols-3 gap-1.5 text-[11px]">
                  {(
                    [
                      { id: 'dashed', label: tr('Dashed') },
                      { id: 'crop-marks', label: tr('Crop Marks') },
                      { id: 'none', label: tr('None') },
                    ] as const
                  ).map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => setCuttingGuide(g.id)}
                      className={`py-1.5 px-1.5 text-center rounded-lg border font-medium ${
                        cuttingGuide === g.id
                          ? 'border-blue-600 bg-blue-50 text-blue-900 ring-1 ring-blue-600 font-semibold'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {g.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                {CARD_THEMES.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setThemeId(t.id)}
                    className={`flex items-center gap-2 px-2.5 py-1.5 text-xs rounded-lg border ${
                      themeId === t.id
                        ? 'border-blue-600 bg-blue-50/60 font-semibold text-blue-900 ring-1 ring-blue-600'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span
                      className="w-3.5 h-3.5 rounded-full border border-slate-300 shrink-0"
                      style={{ backgroundColor: t.swatch }}
                    />
                    <span className="truncate">{tr(t.label)}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Right Live A4 Sheet Preview */}
          <div
            className={`${
              mobileTab === 'preview' ? 'flex' : 'hidden lg:flex'
            } flex-1 min-w-0 min-h-0 flex-col bg-slate-200/70 overflow-hidden`}
          >
            {/* Preview Toolbar */}
            <div className="px-3 sm:px-4 py-2 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 text-xs">
                {totalPages > 0 ? (
                  <div className="flex items-center gap-1 bg-slate-100 rounded-lg p-0.5">
                    <button
                      type="button"
                      disabled={currentSheetIndex === 0}
                      onClick={() => setCurrentSheetIndex((i) => Math.max(0, i - 1))}
                      className="p-1 rounded text-slate-700 hover:bg-white disabled:opacity-30"
                      title={tr('Previous Page')}
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <span className="px-2 font-mono-num font-semibold text-slate-800 whitespace-nowrap">
                      {tr('Page')} {currentSheetIndex + 1} / {totalPages}
                    </span>
                    <button
                      type="button"
                      disabled={currentSheetIndex >= totalPages - 1}
                      onClick={() => setCurrentSheetIndex((i) => Math.min(totalPages - 1, i + 1))}
                      className="p-1 rounded text-slate-700 hover:bg-white disabled:opacity-30"
                      title={tr('Next Page')}
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <span className="text-slate-400">{tr('No sheets')}</span>
                )}
                {currentSheet && (
                  <span className="hidden sm:inline text-slate-500 font-medium whitespace-nowrap">
                    {currentSheet.side === 'front' ? tr('Front') : tr('Back')} · {currentSheet.students.length} {tr('cards')}
                  </span>
                )}
              </div>

              {/* Zoom Controls */}
              <div className="flex items-center gap-1 text-[11px]">
                <button
                  type="button"
                  onClick={() => {
                    setZoomMode('manual');
                    setManualScale((s) => Math.max(0.35, Number(((zoomMode === 'fit' ? effectiveScale : s) - 0.12).toFixed(2))));
                  }}
                  className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700"
                  aria-label={tr('Zoom out')}
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <span className="w-11 text-center font-mono-num font-semibold text-slate-700">
                  {Math.round(effectiveScale * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setZoomMode('manual');
                    setManualScale((s) => Math.min(1.25, Number(((zoomMode === 'fit' ? effectiveScale : s) + 0.12).toFixed(2))));
                  }}
                  className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700"
                  aria-label={tr('Zoom in')}
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setZoomMode('fit')}
                  className={`px-2 py-1 rounded-lg border font-semibold ${
                    zoomMode === 'fit'
                      ? 'border-blue-600 bg-blue-50 text-blue-900'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {tr('Fit')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setZoomMode('manual');
                    setManualScale(1);
                  }}
                  className={`px-2 py-1 rounded-lg border font-semibold ${
                    zoomMode === 'manual' && manualScale === 1
                      ? 'border-blue-600 bg-blue-50 text-blue-900'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  100%
                </button>
              </div>
            </div>

            {/* Scrollable Sheet Viewport with TRUE Scaled Layout Box */}
            <div
              ref={previewContainerRef}
              className="flex-1 min-h-0 overflow-auto p-3 sm:p-6 thin-scroll"
            >
              {totalPages === 0 ? (
                <div className="mx-auto my-8 text-center p-8 bg-white rounded-xl border border-dashed border-slate-300 max-w-sm">
                  <p className="text-sm font-semibold text-slate-700">
                    {printFilter === 'unprinted'
                      ? tr('No unprinted student cards remaining.')
                      : tr('No students selected for printing.')}
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    {tr('Switch to “All” or select students to generate A4 sheets.')}
                  </p>
                  <div className="mt-3 flex flex-wrap justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setPrintFilter('all');
                        setSelectedIds(new Set(db.students.filter((s) => s.status === 'active').map((s) => s.id)));
                      }}
                      className="px-3 py-1.5 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:opacity-90"
                    >
                      {tr('Show All Students')}
                    </button>
                  </div>
                </div>
              ) : currentSheet ? (
                <div className="mx-auto" style={{ width: Math.round(A4_PX_W * effectiveScale) }}>
                  <div
                    style={{
                      width: Math.round(A4_PX_W * effectiveScale),
                      height: Math.round(A4_PX_H * effectiveScale),
                      position: 'relative',
                    }}
                  >
                    <div
                      style={{
                        width: A4_PX_W,
                        height: A4_PX_H,
                        transform: `scale(${effectiveScale})`,
                        transformOrigin: 'top left',
                      }}
                    >
                      {renderSheetContent(currentSheet, false)}
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </div>

        {/* Sticky Modal Footer — ALWAYS visible on every screen, with smart batching for 500–1000+ cards */}
        <div className="px-4 sm:px-5 py-3 bg-white border-t border-slate-200 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 min-w-0">
            <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
            <span className="truncate">
              <strong className="font-mono-num text-slate-900">{selectedStudents.length}</strong> {tr('students')} ·{' '}
              <strong className="font-mono-num text-slate-900">{totalPages}</strong> {totalPages === 1 ? tr('A4 page') : tr('A4 pages')}
            </span>

            {selectedStudents.length > 50 && (
              <div className="flex flex-wrap items-center gap-1.5 pl-1">
                <span className="text-[11px] text-slate-400">|</span>
                <select
                  aria-label={tr('Cards per print batch')}
                  value={batchCardLimit}
                  onChange={(e) => {
                    setBatchCardLimit(Number(e.target.value));
                    setBatchIndex(0);
                  }}
                  className="px-2 py-1 text-[11px] font-semibold border border-slate-200 rounded-md bg-slate-50 text-slate-700"
                >
                  <option value={50}>{tr('Batch: 50 cards')}</option>
                  <option value={100}>{tr('Batch: 100 cards (Recommended)')}</option>
                  <option value={200}>{tr('Batch: 200 cards')}</option>
                  <option value={0}>{tr('All in 1 job (slower)')}</option>
                </select>
                {totalBatches > 1 && (
                  <div className="inline-flex items-center gap-1 bg-slate-100 rounded-md p-0.5 text-[11px]">
                    <button
                      type="button"
                      disabled={safeBatchIndex === 0}
                      onClick={() => {
                        const next = Math.max(0, safeBatchIndex - 1);
                        setBatchIndex(next);
                        setCurrentSheetIndex(next * pagesPerBatch);
                      }}
                      className="p-0.5 rounded hover:bg-white disabled:opacity-30"
                      aria-label={tr('Previous batch')}
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <span className="px-1.5 font-mono-num font-semibold text-slate-700 whitespace-nowrap">
                      {tr('Batch')} {safeBatchIndex + 1}/{totalBatches} ({activeBatchRangeLabel})
                    </span>
                    <button
                      type="button"
                      disabled={safeBatchIndex >= totalBatches - 1}
                      onClick={() => {
                        const next = Math.min(totalBatches - 1, safeBatchIndex + 1);
                        setBatchIndex(next);
                        setCurrentSheetIndex(next * pagesPerBatch);
                      }}
                      className="p-0.5 rounded hover:bg-white disabled:opacity-30"
                      aria-label={tr('Next batch')}
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 ml-auto">
            {preparingPrint && prepareProgress && (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                {tr(`Preparing ${prepareProgress.done}/${prepareProgress.total}…`)}
              </span>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
            >
              {tr('Close')}
            </button>
            <button
              type="button"
              onClick={() => void triggerPrint()}
              disabled={selectedStudents.length === 0 || preparingPrint || isPrinting}
              className="inline-flex items-center gap-1.5 px-4 sm:px-5 py-2 text-xs font-bold text-white rounded-lg shadow-sm hover:opacity-95 disabled:opacity-40 whitespace-nowrap"
              style={{ backgroundColor: 'var(--theme-primary, #0F172A)' }}
            >
              {preparingPrint ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Printer className="w-3.5 h-3.5" />
              )}
              {totalBatches > 1
                ? tr(`Print Batch ${safeBatchIndex + 1} (${activeBatchPages.length}p)`)
                : tr('Print A4 Sheets')}
            </button>
          </div>
        </div>
      </div>

      {/* Dedicated Print Portal: Mounted directly under document.body ONLY while printing so fixed/flex modal wrappers never clip or double-print sheets */}
      {isPrinting && typeof document !== 'undefined' &&
        createPortal(
          <div className="hidden print:block print-a4-container">
            {activeBatchPages.map((page) => (
              <React.Fragment key={`print-sheet-${page.pageNumber}`}>
                {renderSheetContent(page, true)}
              </React.Fragment>
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
};
