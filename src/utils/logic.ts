import type {
  AttendanceRecord,
  ClassItem,
  Invoice,
  McqQuestion,
  Payment,
  Student,
  StudentGatePass,
  StudentIdStyleConfig,
  Teacher,
} from '../types';

/** Formats a numeric amount in Sri Lankan Rupees (Rs.) with standard grouping. */
export function formatLkr(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  const formatted = Math.abs(safe).toLocaleString('en-LK');
  return safe < 0 ? `-Rs. ${formatted}` : `Rs. ${formatted}`;
}

/** Computes attendance percentage counting present + late as attended. */
export function calculateAttendancePercentage(
  records: Pick<AttendanceRecord, 'status'>[]
): number {
  if (!records.length) return 0;
  const attended = records.filter(
    (r) => r.status === 'present' || r.status === 'late'
  ).length;
  return Math.round((attended / records.length) * 100);
}

/** Checks whether a student is enrolled in a specific class. */
export function isStudentEnrolledInClass(
  student: { enrolledClassIds?: string[] } | null | undefined,
  classId: string
): boolean {
  if (!student || !classId) return false;
  return Array.isArray(student.enrolledClassIds) && student.enrolledClassIds.includes(classId);
}

/** Prevents duplicate scan records for the same student/class/date. */
export function checkDuplicateAttendance(
  existing: Pick<AttendanceRecord, 'studentId' | 'classId' | 'date'>[],
  studentId: string,
  classId: string,
  date: string
): boolean {
  const normId = studentId.trim().toUpperCase();
  const normClass = classId.trim();
  const normDate = date.trim();
  return existing.some(
    (r) =>
      r.studentId.trim().toUpperCase() === normId &&
      r.classId.trim() === normClass &&
      r.date.trim() === normDate
  );
}

/** Prevents duplicate completed Monthly fee payments for the same student/class/month. */
export function checkDuplicateMonthlyPayment(
  existing: Array<{
    studentId: string;
    classId?: string;
    category?: string;
    month: string;
    status: string;
  }>,
  studentId: string,
  classId: string,
  month: string
): boolean {
  const normId = studentId.trim().toUpperCase();
  const normClass = classId.trim();
  const normMonth = month.trim();
  if (!normId || !normClass || !normMonth) return false;
  return existing.some(
    (p) =>
      p.status === 'completed' &&
      (!p.category || p.category === 'Monthly') &&
      p.studentId.trim().toUpperCase() === normId &&
      (p.classId ?? '').trim() === normClass &&
      p.month.trim() === normMonth
  );
}

const SL_TIMEZONE = 'Asia/Colombo';

/** Returns current YYYY-MM-DD date in Sri Lanka time (Asia/Colombo, UTC+05:30). */
export function getSriLankaDate(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: SL_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const y = parts.find((p) => p.type === 'year')?.value ?? '';
  const m = parts.find((p) => p.type === 'month')?.value ?? '';
  const d = parts.find((p) => p.type === 'day')?.value ?? '';
  return `${y}-${m}-${d}`;
}

/** Returns current 24-hour HH:mm (or HH:mm:ss) time in Sri Lanka time (Asia/Colombo). */
export function getSriLankaTime(now: Date = new Date(), withSeconds = false): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: SL_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    second: withSeconds ? '2-digit' : undefined,
    hour12: false,
  }).formatToParts(now);
  const hRaw = parts.find((p) => p.type === 'hour')?.value ?? '00';
  const h = hRaw === '24' ? '00' : hRaw;
  const m = parts.find((p) => p.type === 'minute')?.value ?? '00';
  if (!withSeconds) return `${h}:${m}`;
  const s = parts.find((p) => p.type === 'second')?.value ?? '00';
  return `${h}:${m}:${s}`;
}

/** Returns compact 12-hour live Sri Lanka clock text (e.g., "5:42:08 PM"). */
export function getSriLankaClock(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: SL_TIMEZONE,
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  }).format(now);
}

/** Returns current YYYY-MM month in Sri Lanka time (Asia/Colombo). */
export function getSriLankaMonth(now: Date = new Date()): string {
  return getSriLankaDate(now).slice(0, 7);
}

/** Calculates MCQ exam score with optional negative marking per wrong answer. */
export function calculateMcqScore(
  questions: Pick<McqQuestion, 'id' | 'correctIndex' | 'marks'>[],
  answers: Record<string, number>,
  negativeMarking = 0
): {
  rawScore: number;
  finalScore: number;
  maxScore: number;
  correctCount: number;
  wrongCount: number;
  unansweredCount: number;
  percentage: number;
} {
  let maxScore = 0;
  let rawScore = 0;
  let correctCount = 0;
  let wrongCount = 0;
  let unansweredCount = 0;

  for (const q of questions) {
    maxScore += q.marks;
    const chosen = answers[q.id];
    if (chosen === undefined || chosen === null || chosen < 0) {
      unansweredCount += 1;
    } else if (chosen === q.correctIndex) {
      correctCount += 1;
      rawScore += q.marks;
    } else {
      wrongCount += 1;
    }
  }

  const penalty = Math.max(0, negativeMarking) * wrongCount;
  const finalScore = Math.max(0, Number((rawScore - penalty).toFixed(2)));
  const percentage = maxScore > 0 ? Math.round((finalScore / maxScore) * 100) : 0;

  return {
    rawScore,
    finalScore,
    maxScore,
    correctCount,
    wrongCount,
    unansweredCount,
    percentage,
  };
}

/** Maps a percentage mark to a Sri Lankan O/L & A/L style grade band. */
export function calculateGrade(percentage: number): {
  grade: string;
  label: string;
} {
  if (percentage >= 75) return { grade: 'A', label: 'Distinction' };
  if (percentage >= 65) return { grade: 'B', label: 'Very Good' };
  if (percentage >= 55) return { grade: 'C', label: 'Credit' };
  if (percentage >= 35) return { grade: 'S', label: 'Simple Pass' };
  return { grade: 'W', label: 'Needs Support' };
}

/** Calculates lecturer payout across percentage, fixed, per-student, or per-session models. */
export function calculateLecturerPayout(
  teacher: Pick<Teacher, 'commissionType' | 'commissionValue'>,
  params: {
    collectedRevenue: number;
    studentCount: number;
    sessionsConducted: number;
  }
): number {
  const { collectedRevenue, studentCount, sessionsConducted } = params;
  switch (teacher.commissionType) {
    case 'percentage':
      return Math.round((collectedRevenue * teacher.commissionValue) / 100);
    case 'fixed':
      return Math.round(teacher.commissionValue);
    case 'per_student':
      return Math.round(studentCount * teacher.commissionValue);
    case 'per_session':
      return Math.round(sessionsConducted * teacher.commissionValue);
    default:
      return 0;
  }
}

/** Converts HH:mm time string to minutes from midnight. */
export function timeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map((n) => parseInt(n, 10));
  if (Number.isNaN(h) || Number.isNaN(m)) return -1;
  return h * 60 + m;
}

/** Detects overlapping hall or teacher timetable conflicts on the same day. */
export function detectTimetableConflict(
  existing: Pick<ClassItem, 'id' | 'title' | 'dayOfWeek' | 'startTime' | 'endTime' | 'hallId' | 'teacherId' | 'status'>[],
  candidate: Pick<ClassItem, 'id' | 'dayOfWeek' | 'startTime' | 'endTime' | 'hallId' | 'teacherId'>
): Array<{ classId: string; classTitle: string; reason: 'Hall' | 'Teacher' }> {
  const candStart = timeToMinutes(candidate.startTime);
  const candEnd = timeToMinutes(candidate.endTime);
  if (candStart < 0 || candEnd <= candStart) return [];

  const conflicts: Array<{ classId: string; classTitle: string; reason: 'Hall' | 'Teacher' }> = [];

  for (const item of existing) {
    if (item.id === candidate.id || item.status !== 'active') continue;
    if (item.dayOfWeek !== candidate.dayOfWeek) continue;

    const itemStart = timeToMinutes(item.startTime);
    const itemEnd = timeToMinutes(item.endTime);
    const overlaps = candStart < itemEnd && itemStart < candEnd;
    if (!overlaps) continue;

    if (item.hallId === candidate.hallId) {
      conflicts.push({ classId: item.id, classTitle: item.title, reason: 'Hall' });
    } else if (item.teacherId === candidate.teacherId) {
      conflicts.push({ classId: item.id, classTitle: item.title, reason: 'Teacher' });
    }
  }

  return conflicts;
}

/** Calculates outstanding balance for an invoice taking discount, paid amount, and revoked/waived status into account. */
export function calculateInvoiceBalance(
  invoice: Pick<Invoice, 'amount' | 'discount' | 'paidAmount'> & { status?: Invoice['status'] }
): number {
  if (invoice.status === 'revoked' || invoice.status === 'waived') return 0;
  const net = Math.max(0, invoice.amount - invoice.discount);
  return Math.max(0, net - invoice.paidAmount);
}

/** Derives invoice status based on net payable and paid amount. */
export function deriveInvoiceStatus(
  amount: number,
  discount: number,
  paidAmount: number,
  isPastDue = false
): Invoice['status'] {
  const net = Math.max(0, amount - discount);
  if (net === 0) return 'waived';
  if (paidAmount >= net) return 'paid';
  if (paidAmount > 0) return 'partial';
  return isPastDue ? 'overdue' : 'unpaid';
}

/** Generates a sequential student ID (e.g., MC-2026-014). */
export function generateStudentId(existingCount: number, year = 2026): string {
  const next = String(existingCount + 1).padStart(3, '0');
  return `MC-${year}-${next}`;
}

/** Derives a short uppercase branch code (e.g., COL, KAN, NEG) for MC-(branchcode)-(number) IDs. */
export function deriveBranchCode(branch?: { code?: string; name?: string; city?: string } | null): string {
  const explicit = (branch?.code || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 6);
  if (explicit) return explicit;
  const source = (branch?.city || branch?.name || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  if (source.length >= 3) return source.slice(0, 3);
  if (source.length > 0) return source;
  return 'MAIN';
}

/** Generates an auto-assigned Institute ID code (e.g., WISD-4821). */
export function generateInstitutionCode(name: string): string {
  const prefix = name.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 4) || 'INST';
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `${prefix}-${rand}`;
}

/** Extracts an alphanumeric student-ID prefix from settings (prefers explicit studentIdPrefix, then auto-assigned institutionCode). */
export function deriveInstitutionIdPrefix(
  settings?: { studentIdPrefix?: string; institutionCode?: string; district?: string; name?: string } | null,
): string {
  const explicit = (settings?.studentIdPrefix || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 10);
  if (explicit) return explicit;
  const fromInstCode = (settings?.institutionCode || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 10);
  if (fromInstCode) return fromInstCode;
  const cleanName = (settings?.name || '').trim();
  const safeName = cleanName.toLowerCase() === 'myclass institute' ? '' : cleanName;
  const source = (settings?.district || safeName || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  if (source.length >= 3) return source.slice(0, 3);
  if (source.length > 0) return source;
  return 'MC';
}

/** Generates an institute/branch-prefixed 4-digit student ID (e.g., MC-WISD4821-0001 or MC-COL-0001). */
export function generateBranchStudentId(existingCount: number, branchCode?: string): string {
  const code = (branchCode || 'MC').replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 10) || 'MC';
  const next = String(existingCount + 1).padStart(4, '0');
  return `MC-${code}-${next}`;
}

/** Extracts the trailing numeric sequence from a student ID (e.g., MC-MYC-0001 -> 1). */
export function extractStudentIdNumber(id: string): number {
  const m = String(id || '').trim().match(/(\d+)$/);
  if (!m) return 0;
  const n = parseInt(m[1], 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/**
 * Returns the next available numeric sequence across ALL students in the workspace,
 * regardless of prefix changes (e.g. MC-MYC-0001 -> next is 2, never 0001 again).
 */
export function getNextStudentSequence(students: Array<{ id: string }>): number {
  let maxSeq = 0;
  for (const s of students) {
    const n = extractStudentIdNumber(s.id);
    if (n > maxSeq) maxSeq = n;
  }
  return maxSeq + 1;
}

/** Formats a student ID using the institute's configurable Student ID style. */
export function formatStudentIdByStyle(
  seq: number,
  branchCode?: string,
  style?: Partial<StudentIdStyleConfig> | null,
  year = Number(getSriLankaDate().slice(0, 4)) || 2026,
): string {
  const code = (branchCode || 'MC').replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 10) || 'MC';
  const format = style?.format || 'mc_prefix_seq';
  const digits = Math.min(8, Math.max(2, Number(style?.digits) || 4));
  const sep = style?.separator !== undefined ? style.separator : '-';
  const padded = String(Math.max(1, seq)).padStart(digits, '0');
  switch (format) {
    case 'prefix_seq':
      return `${code}${sep}${padded}`;
    case 'prefix_year_seq':
      return `${code}${sep}${year}${sep}${padded}`;
    case 'mc_year_seq':
      return `MC${sep}${year}${sep}${padded}`;
    case 'year_seq':
      return `${year}${sep}${padded}`;
    case 'plain_seq':
      return padded;
    case 'mc_prefix_seq':
    default:
      return `MC${sep}${code}${sep}${padded}`;
  }
}

/** Generates a guaranteed-unique student ID honoring the institute's custom ID format and starting number. */
export function generateUniqueStudentId(
  students: Array<{ id: string }>,
  branchCode?: string,
  settings?: { studentIdStyle?: StudentIdStyleConfig | null } | null,
): string {
  const style = settings?.studentIdStyle;
  const minStart = Math.max(1, Number(style?.startNumber) || 1);
  const usedIds = new Set(students.map((s) => String(s.id || '').trim().toLowerCase()));
  const usedNumbers = new Set(students.map((s) => extractStudentIdNumber(s.id)).filter((n) => n > 0));
  let seq = Math.max(minStart, getNextStudentSequence(students));
  let candidate = formatStudentIdByStyle(seq, branchCode, style);
  while (usedNumbers.has(seq) || usedIds.has(candidate.toLowerCase())) {
    seq += 1;
    candidate = formatStudentIdByStyle(seq, branchCode, style);
  }
  return candidate;
}

/**
 * Creates a fast stateful ID generator for bulk imports (O(1) amortized per student)
 * so importing 500–5,000 students does not rebuild lookup sets on every row.
 */
export function createStudentIdGenerator(
  students: Array<{ id: string }>,
  branchCode?: string,
  settings?: { studentIdStyle?: StudentIdStyleConfig | null } | null,
): () => string {
  const style = settings?.studentIdStyle;
  const minStart = Math.max(1, Number(style?.startNumber) || 1);
  const usedIds = new Set<string>();
  const usedNumbers = new Set<number>();
  let maxSeq = 0;
  for (const s of students) {
    const raw = String(s.id || '').trim().toLowerCase();
    if (raw) usedIds.add(raw);
    const n = extractStudentIdNumber(s.id);
    if (n > 0) {
      usedNumbers.add(n);
      if (n > maxSeq) maxSeq = n;
    }
  }
  let seq = Math.max(minStart, maxSeq + 1);
  return () => {
    let candidate = formatStudentIdByStyle(seq, branchCode, style);
    while (usedNumbers.has(seq) || usedIds.has(candidate.toLowerCase())) {
      seq += 1;
      candidate = formatStudentIdByStyle(seq, branchCode, style);
    }
    usedNumbers.add(seq);
    usedIds.add(candidate.toLowerCase());
    seq += 1;
    return candidate;
  };
}

/** Default validity label for student ID cards (permanent, no annual expiration). */
export const PERMANENT_CARD_EXPIRY = 'No Expiry';

/** Adds calendar days to a YYYY-MM-DD date string safely in UTC (no timezone drift). */
export function addDaysToDateString(dateStr: string, days: number): string {
  const match = String(dateStr || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const base = match
    ? new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
    : new Date();
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

/** Returns inclusive number of calendar days between two YYYY-MM-DD date strings. */
export function getGatePassDaysCount(validFrom: string, validUntil: string): number {
  const m1 = String(validFrom || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const m2 = String(validUntil || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m1 || !m2) return 1;
  const d1 = Date.UTC(Number(m1[1]), Number(m1[2]) - 1, Number(m1[3]));
  const d2 = Date.UTC(Number(m2[1]), Number(m2[2]) - 1, Number(m2[3]));
  if (d2 < d1) return 0;
  return Math.floor((d2 - d1) / (24 * 60 * 60 * 1000)) + 1;
}

/** Computes a clear human label for a gate/day pass. */
export function getGatePassLabel(
  passType: StudentGatePass['passType'],
  validFrom?: string,
  validUntil?: string,
): string {
  switch (passType) {
    case 'one_day':
      return '1-Day Pass';
    case 'one_week':
      return '1-Week Pass';
    case 'one_month':
      return '1-Month Pass';
    case 'custom':
    default: {
      if (validFrom && validUntil && validUntil >= validFrom) {
        const days = getGatePassDaysCount(validFrom, validUntil);
        if (days === 1) return '1-Day Pass';
        if (days > 1) return `${days}-Day Pass`;
      }
      return 'Custom Pass';
    }
  }
}

/** Computes default validFrom / validUntil (inclusive) for a gate pass duration. */
export function getGatePassDates(
  passType: StudentGatePass['passType'],
  startDate = getSriLankaDate(),
): { validFrom: string; validUntil: string; label: string } {
  switch (passType) {
    case 'one_day':
      return { validFrom: startDate, validUntil: startDate, label: '1-Day Pass' };
    case 'one_week':
      return { validFrom: startDate, validUntil: addDaysToDateString(startDate, 6), label: '1-Week Pass' };
    case 'one_month':
      return { validFrom: startDate, validUntil: addDaysToDateString(startDate, 30), label: '1-Month Pass' };
    case 'custom':
    default: {
      const validUntil = addDaysToDateString(startDate, 7);
      return { validFrom: startDate, validUntil, label: getGatePassLabel('custom', startDate, validUntil) };
    }
  }
}

/** Returns the active gate/day pass allowing a student to be treated as paid for a specific class on a date, if any. */
export function findActiveGatePass(
  student?: Pick<Student, 'gatePasses'> | null,
  classId?: string,
  dateStr = getSriLankaDate(),
): StudentGatePass | undefined {
  const passes = student?.gatePasses;
  if (!Array.isArray(passes) || passes.length === 0) return undefined;
  if (!classId || classId === 'all') return undefined;
  return passes.find((p) => {
    if (p.status !== 'active') return false;
    if (!p.classId || p.classId !== classId) return false;
    if (p.passType === 'one_day') {
      if (p.validFrom && p.validUntil && p.validUntil >= p.validFrom) {
        return dateStr >= p.validFrom && dateStr <= p.validUntil;
      }
      const start = p.validFrom || p.validUntil;
      return Boolean(start && dateStr === start);
    }
    if (p.validFrom && dateStr < p.validFrom) return false;
    if (p.validUntil && dateStr > p.validUntil) return false;
    return true;
  });
}

/** Detects duplicate full student IDs OR repeated trailing short numbers (e.g., two students ending in 0001). */
export function findDuplicateStudentGroups<T extends { id: string }>(students: T[]): Array<{ num: string; students: T[] }> {
  const byNum = new Map<string, T[]>();
  for (const s of students) {
    const n = extractStudentIdNumber(s.id);
    if (n <= 0) continue;
    const key = String(n).padStart(4, '0');
    const arr = byNum.get(key) || [];
    arr.push(s);
    byNum.set(key, arr);
  }
  return Array.from(byNum.entries())
    .filter(([, list]) => list.length > 1)
    .map(([num, list]) => ({ num, students: list }));
}

/**
 * Resolves a student from a full QR token, RFID tag, full ID (MC-COL-0042),
 * OR just the trailing 1–6 digit student number (e.g. "42" or "0042") using the staff branch code.
 */
export function resolveStudentByCodeOrShortNumber<
  T extends { id: string; cardToken: string; rfidTag?: string; branchId?: string }
>(
  students: T[],
  rawInput: string,
  options?: { branchId?: string; branchCode?: string },
): T | undefined {
  const clean = rawInput.trim();
  if (!clean) return undefined;
  const q = clean.toLowerCase();

  // 1. Exact match on full ID, QR token, or RFID tag
  const exact = students.find(
    (s) =>
      s.id.toLowerCase() === q ||
      s.cardToken.toLowerCase() === q ||
      (s.rfidTag && s.rfidTag.toLowerCase() === q),
  );
  if (exact) return exact;

  // 2. Short numeric student number (e.g., "42", "0042", "1025")
  const digitsOnly = clean.replace(/\s+/g, '');
  if (/^\d{1,6}$/.test(digitsOnly)) {
    const padded4 = digitsOnly.padStart(4, '0');
    const numericVal = parseInt(digitsOnly, 10);
    const branchCode = (options?.branchCode || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
    const branchId = options?.branchId || '';

    // 2a. Exact MC-<branchCode>-<4digits> match
    if (branchCode) {
      const prefixTarget4 = `mc-${branchCode.toLowerCase()}-${padded4}`;
      const prefixTargetRaw = `mc-${branchCode.toLowerCase()}-${digitsOnly}`;
      const byPrefix = students.find(
        (s) => s.id.toLowerCase() === prefixTarget4 || s.id.toLowerCase() === prefixTargetRaw,
      );
      if (byPrefix) return byPrefix;
    }

    const matchesTrailingNumber = (id: string) => {
      const m = id.match(/(\d+)$/);
      if (!m) return false;
      return m[1] === padded4 || m[1] === digitsOnly || parseInt(m[1], 10) === numericVal;
    };

    // 2b. Trailing number match scoped to staff branch
    if (branchId) {
      const inBranch = students.find((s) => s.branchId === branchId && matchesTrailingNumber(s.id));
      if (inBranch) return inBranch;
    }

    // 2c. Fallback trailing number match across accessible students
    return students.find((s) => matchesTrailingNumber(s.id));
  }

  return undefined;
}

/** Generates an opaque, non-PII smart card token (never embeds phone/email/name). */
export function generateSecureCardToken(prefix = 'QRK'): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let body = '';
  for (let i = 0; i < 12; i++) {
    body += chars[Math.floor(Math.random() * chars.length)];
    if (i === 3 || i === 7) body += '-';
  }
  return `${prefix}-${body}`;
}

/** Escapes a single CSV field safely. */
export function csvEscape(value: string | number | boolean | null | undefined): string {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/** Triggers a browser CSV download from headers and row arrays. */
export function downloadCsv(
  filename: string,
  headers: string[],
  rows: Array<Array<string | number | boolean | null | undefined>>
): void {
  const content = [headers.map(csvEscape).join(','), ...rows.map((r) => r.map(csvEscape).join(','))].join('\n');
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

/** Normalizes a Sri Lankan phone number into local 10-digit format (prepends 0 when missing). */
export function normalizeSriLankanPhone(phone: string): string {
  const trimmed = phone.trim();
  if (!trimmed) return '';
  const digits = trimmed.replace(/[\s\-()+]/g, '');
  if (/^[1-9]\d{8}$/.test(digits)) return `0${digits}`;
  if (digits.startsWith('94') && digits.length === 11) return `0${digits.slice(2)}`;
  if (digits.startsWith('0') && digits.length === 10) return digits;
  return trimmed;
}

/** Validates Sri Lankan mobile/landline phone numbers (accepts 9-digit numbers missing leading 0, 10-digit 0-prefix, or 11-digit 94-prefix). */
export function validateSriLankanPhone(phone: string): boolean {
  const digits = phone.replace(/[\s\-()+]/g, '');
  if (digits.startsWith('94') && digits.length === 11) return true;
  if (digits.startsWith('0') && digits.length === 10) return true;
  if (/^[1-9]\d{8}$/.test(digits)) return true;
  return false;
}

/** Builds a valid https://wa.me link from a Sri Lankan or international phone number. */
export function toWhatsAppUrl(phone: string, text?: string): string {
  const digits = phone.replace(/\D/g, '');
  if (!digits) return '';
  let intl = digits;
  if (digits.startsWith('0') && digits.length === 10) {
    intl = `94${digits.slice(1)}`;
  } else if (/^[1-9]\d{8}$/.test(digits)) {
    intl = `94${digits}`;
  }
  const base = `https://wa.me/${intl}`;
  return text ? `${base}?text=${encodeURIComponent(text)}` : base;
}

/** Basic email format check. */
export function validateEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export type DetectedRole = 'platform_owner' | 'teacher' | 'card_marker' | 'institution';

/**
 * Auto-detects user role from username or email credentials.
 * Distinguishes secretly between Platform Owner, Teacher, Card Marker (Attendance Operator), and Tuition Institution.
 */
export function detectUserRoleFromCredentials(identifier: string): DetectedRole {
  const clean = identifier.trim().toLowerCase();
  if (clean === 'savin@owner.com') {
    return 'platform_owner';
  }
  if (clean.includes('teacher') || clean.includes('lecturer')) {
    return 'teacher';
  }
  if (
    clean.includes('card') ||
    clean.includes('marker') ||
    clean.includes('operator') ||
    clean.includes('gate') ||
    clean.includes('scanner')
  ) {
    return 'card_marker';
  }
  return 'institution';
}

/** Generates a collision-free sequential receipt number (e.g., REC-1001) using max existing suffix. */
export function generateNextReceiptNo(
  existing: Array<{ receiptNo?: string }>,
  prefix = 'REC'
): string {
  const used = new Set<string>();
  const upperPrefix = prefix.toUpperCase();
  let maxNum = 1000;
  for (const item of existing) {
    const raw = String(item.receiptNo || '').trim().toUpperCase();
    if (!raw) continue;
    used.add(raw);
    if (raw.startsWith(`${upperPrefix}-`)) {
      const m = raw.match(/(\d+)$/);
      if (m) {
        const n = parseInt(m[1], 10);
        if (Number.isFinite(n) && n > maxNum) maxNum = n;
      }
    }
  }
  let next = maxNum + 1;
  let candidate = `${upperPrefix}-${next}`;
  while (used.has(candidate)) {
    next += 1;
    candidate = `${upperPrefix}-${next}`;
  }
  return candidate;
}

/** Generates a collision-free sequential invoice ID (e.g., INV-1001). */
export function generateNextInvoiceId(
  existing: Array<{ id?: string }>,
  prefix = 'INV'
): string {
  const used = new Set<string>();
  const upperPrefix = prefix.toUpperCase();
  let maxNum = 1000;
  for (const item of existing) {
    const raw = String(item.id || '').trim().toUpperCase();
    if (!raw) continue;
    used.add(raw);
    if (raw.startsWith(`${upperPrefix}-`)) {
      const m = raw.match(/(\d+)$/);
      if (m) {
        const n = parseInt(m[1], 10);
        if (Number.isFinite(n) && n > maxNum) maxNum = n;
      }
    }
  }
  let next = maxNum + 1;
  let candidate = `${upperPrefix}-${next}`;
  while (used.has(candidate)) {
    next += 1;
    candidate = `${upperPrefix}-${next}`;
  }
  return candidate;
}

/** Builds an O(1) lookup map of studentId:classId:date -> AttendanceRecord. */
export function buildAttendanceLookupMap<T extends { studentId: string; classId: string; date: string }>(
  records: T[],
  dateFilter?: string
): Map<string, T> {
  const map = new Map<string, T>();
  for (const r of records) {
    if (dateFilter && r.date !== dateFilter) continue;
    const key = `${r.studentId}::${r.classId}::${r.date}`;
    if (!map.has(key)) map.set(key, r);
  }
  return map;
}

/** Builds an O(1) lookup map of studentId:classId -> completed Payment for a given YYYY-MM month. */
export function buildMonthPaymentLookupMap<
  T extends { studentId: string; classId?: string; category?: string; month: string; status: string }
>(payments: T[], month: string): Map<string, T> {
  const map = new Map<string, T>();
  for (const p of payments) {
    if (
      p.month !== month ||
      p.status !== 'completed' ||
      !p.classId ||
      (p.category && p.category !== 'Monthly')
    ) {
      continue;
    }
    const key = `${p.studentId}::${p.classId}`;
    if (!map.has(key)) map.set(key, p);
  }
  return map;
}

/** Fast unified search check across student name, ID, short number, phones, school, parent, and card token. */
export function matchesStudentSearch(
  student: {
    id: string;
    name: string;
    school?: string;
    parentName?: string;
    phone?: string;
    parentPhone?: string;
    cardToken?: string;
    rfidTag?: string;
  },
  rawQuery: string
): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;
  const compactQ = q.replace(/[\s\-]+/g, '');
  if (/^\d{1,6}$/.test(compactQ)) {
    const padded = compactQ.padStart(4, '0');
    const idLower = student.id.toLowerCase();
    if (idLower.endsWith(padded) || idLower.includes(compactQ)) return true;
  }
  const phoneDigits = (student.phone || '').replace(/[\s\-()+]/g, '');
  const parentPhoneDigits = (student.parentPhone || '').replace(/[\s\-()+]/g, '');
  return (
    student.name.toLowerCase().includes(q) ||
    student.id.toLowerCase().includes(q) ||
    (student.school || '').toLowerCase().includes(q) ||
    (student.parentName || '').toLowerCase().includes(q) ||
    (student.cardToken || '').toLowerCase().includes(q) ||
    (student.rfidTag || '').toLowerCase().includes(q) ||
    (compactQ.length >= 3 && (phoneDigits.includes(compactQ) || parentPhoneDigits.includes(compactQ)))
  );
}

/** Parses RFC-4180-style CSV text (supports quoted fields, escaped quotes, BOM, CRLF/LF). */
export function parseCsvRows(input: string): string[][] {
  const clean = input.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && clean[i + 1] === '\n') i += 1;
      row.push(field.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  row.push(field.trim());
  if (row.some((c) => c.length > 0)) rows.push(row);
  return rows;
}

/** Validates and normalizes an external student photo URL (HTTPS/HTTP or root-relative path). */
export function sanitizeStudentPhotoUrl(raw?: string | null): { url: string; error?: string } {
  const trimmed = (raw || '').trim();
  if (!trimmed) return { url: '' };
  if (trimmed.length > 2048) {
    return { url: '', error: 'Image URL is too long. Please use a direct HTTPS image link.' };
  }
  if (trimmed.startsWith('/')) {
    return { url: trimmed };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return { url: parsed.toString() };
    }
    return { url: '', error: 'Only http:// or https:// image links are allowed.' };
  } catch {
    return { url: '', error: 'Please enter a valid direct image URL (starting with https://).' };
  }
}

export interface TeacherClassBreakdown {
  cls: ClassItem;
  enrolledCount: number;
  totalCollected: number;
  monthCollected: number;
  paymentCount: number;
  attendanceTotal: number;
  presentCount: number;
  lateCount: number;
  absentCount: number;
  attendanceRate: number;
}

export interface TeacherAnalyticsSummary {
  classes: ClassItem[];
  classIds: Set<string>;
  enrolledStudents: Student[];
  payments: Array<Payment & { resolvedClassId: string }>;
  totalCollected: number;
  monthCollected: number;
  attendance: AttendanceRecord[];
  presentCount: number;
  lateCount: number;
  absentCount: number;
  attendanceRate: number;
  byClass: TeacherClassBreakdown[];
  estimatedPayout: number;
  sessionsConducted: number;
}

/** Resolves the owning class ID for a payment (direct classId or via linked invoice). */
export function resolvePaymentClassId(
  payment: Pick<Payment, 'classId' | 'invoiceId'>,
  invoiceClassMap: Map<string, string>,
): string {
  if (payment.classId && payment.classId.trim()) return payment.classId.trim();
  if (payment.invoiceId && invoiceClassMap.has(payment.invoiceId)) {
    return invoiceClassMap.get(payment.invoiceId) || '';
  }
  return '';
}

/** Computes classes, students, collected fees (by class teacher), attendance stats, and payout. */
export function computeTeacherAnalytics(params: {
  teacherClasses: ClassItem[];
  teacher?: Pick<Teacher, 'commissionType' | 'commissionValue'> | null;
  students: Student[];
  payments: Payment[];
  invoices: Pick<Invoice, 'id' | 'classId'>[];
  attendance: AttendanceRecord[];
  month?: string;
}): TeacherAnalyticsSummary {
  const activeMonth = params.month || getSriLankaMonth();
  const classIds = new Set(params.teacherClasses.map((c) => c.id));
  const invoiceClassMap = new Map<string, string>();
  for (const inv of params.invoices) {
    if (inv.id && inv.classId) invoiceClassMap.set(inv.id, inv.classId);
  }

  const enrolledByClass = new Map<string, number>();
  const enrolledStudents: Student[] = [];
  for (const st of params.students) {
    const matchedClasses = (st.enrolledClassIds || []).filter((cid) => classIds.has(cid));
    if (matchedClasses.length > 0) {
      enrolledStudents.push(st);
      for (const cid of matchedClasses) {
        enrolledByClass.set(cid, (enrolledByClass.get(cid) || 0) + 1);
      }
    }
  }

  const totalByClass = new Map<string, number>();
  const monthByClass = new Map<string, number>();
  const payCountByClass = new Map<string, number>();
  const scopedPayments: Array<Payment & { resolvedClassId: string }> = [];
  let totalCollected = 0;
  let monthCollected = 0;

  for (const p of params.payments) {
    if (p.status !== 'completed') continue;
    const resolvedClassId = resolvePaymentClassId(p, invoiceClassMap);
    if (!resolvedClassId || !classIds.has(resolvedClassId)) continue;
    const amt = Number(p.amount) || 0;
    totalCollected += amt;
    totalByClass.set(resolvedClassId, (totalByClass.get(resolvedClassId) || 0) + amt);
    payCountByClass.set(resolvedClassId, (payCountByClass.get(resolvedClassId) || 0) + 1);
    if (p.month === activeMonth) {
      monthCollected += amt;
      monthByClass.set(resolvedClassId, (monthByClass.get(resolvedClassId) || 0) + amt);
    }
    scopedPayments.push({ ...p, resolvedClassId });
  }
  scopedPayments.sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`));

  const attStatsByClass = new Map<string, { total: number; present: number; late: number; absent: number; dates: Set<string> }>();
  const scopedAttendance: AttendanceRecord[] = [];
  const allMonthDates = new Set<string>();
  let presentCount = 0;
  let lateCount = 0;
  let absentCount = 0;

  for (const a of params.attendance) {
    if (!classIds.has(a.classId)) continue;
    scopedAttendance.push(a);
    let bucket = attStatsByClass.get(a.classId);
    if (!bucket) {
      bucket = { total: 0, present: 0, late: 0, absent: 0, dates: new Set<string>() };
      attStatsByClass.set(a.classId, bucket);
    }
    bucket.total += 1;
    if (a.status === 'present') {
      presentCount += 1;
      bucket.present += 1;
    } else if (a.status === 'late') {
      lateCount += 1;
      bucket.late += 1;
    } else if (a.status === 'absent') {
      absentCount += 1;
      bucket.absent += 1;
    }
    if (a.date && a.date.startsWith(activeMonth)) {
      allMonthDates.add(`${a.classId}::${a.date}`);
      bucket.dates.add(a.date);
    }
  }
  scopedAttendance.sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`));

  const attendanceTotal = scopedAttendance.length;
  const attendanceRate = attendanceTotal > 0 ? Math.round(((presentCount + lateCount) / attendanceTotal) * 100) : 0;

  const byClass: TeacherClassBreakdown[] = params.teacherClasses.map((cls) => {
    const att = attStatsByClass.get(cls.id) || { total: 0, present: 0, late: 0, absent: 0 };
    return {
      cls,
      enrolledCount: enrolledByClass.get(cls.id) || 0,
      totalCollected: totalByClass.get(cls.id) || 0,
      monthCollected: monthByClass.get(cls.id) || 0,
      paymentCount: payCountByClass.get(cls.id) || 0,
      attendanceTotal: att.total,
      presentCount: att.present,
      lateCount: att.late,
      absentCount: att.absent,
      attendanceRate: att.total > 0 ? Math.round(((att.present + att.late) / att.total) * 100) : 0,
    };
  });

  const sessionsConducted = allMonthDates.size;
  const estimatedPayout = params.teacher
    ? calculateLecturerPayout(params.teacher, {
        collectedRevenue: monthCollected,
        studentCount: enrolledStudents.length,
        sessionsConducted,
      })
    : 0;

  return {
    classes: params.teacherClasses,
    classIds,
    enrolledStudents,
    payments: scopedPayments,
    totalCollected,
    monthCollected,
    attendance: scopedAttendance,
    presentCount,
    lateCount,
    absentCount,
    attendanceRate,
    byClass,
    estimatedPayout,
    sessionsConducted,
  };
}


