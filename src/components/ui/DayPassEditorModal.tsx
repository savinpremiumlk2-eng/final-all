import React, { useEffect, useMemo, useState } from 'react';
import { Calendar, CheckCircle2, Ticket, X } from 'lucide-react';
import type { ClassItem, Student, StudentGatePass } from '../../types';
import {
  getGatePassDates,
  getGatePassDaysCount,
  getGatePassLabel,
  getSriLankaDate,
} from '../../utils/logic';

export interface DayPassSavePayload {
  existingPassId?: string;
  classId: string;
  passType: StudentGatePass['passType'];
  validFrom: string;
  validUntil: string;
  reason: string;
  status: 'active' | 'revoked';
  markPresent?: boolean;
}

interface DayPassEditorModalProps {
  open: boolean;
  onClose: () => void;
  student: Pick<Student, 'id' | 'name' | 'enrolledClassIds'>;
  classes: ClassItem[];
  initialClassId?: string;
  existingPass?: StudentGatePass | null;
  showMarkPresentOption?: boolean;
  defaultMarkPresent?: boolean;
  onSave: (payload: DayPassSavePayload) => Promise<void> | void;
  onRevoke?: (passId: string) => Promise<void> | void;
  tr?: (text: string) => string;
}

const PASS_OPTIONS: Array<{ id: StudentGatePass['passType']; label: string }> = [
  { id: 'one_day', label: '1-Day Pass' },
  { id: 'one_week', label: '1-Week Pass' },
  { id: 'one_month', label: '1-Month Pass' },
  { id: 'custom', label: 'Custom Period' },
];

export const DayPassEditorModal: React.FC<DayPassEditorModalProps> = ({
  open,
  onClose,
  student,
  classes,
  initialClassId,
  existingPass,
  showMarkPresentOption = false,
  defaultMarkPresent = true,
  onSave,
  onRevoke,
  tr = (t) => t,
}) => {
  const today = getSriLankaDate();
  const isEditing = Boolean(existingPass);

  const [classId, setClassId] = useState('');
  const [passType, setPassType] = useState<StudentGatePass['passType']>('one_day');
  const [validFrom, setValidFrom] = useState(today);
  const [validUntil, setValidUntil] = useState(today);
  const [reason, setReason] = useState('');
  const [status, setStatus] = useState<'active' | 'revoked'>('active');
  const [markPresent, setMarkPresent] = useState(defaultMarkPresent);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const availableClasses = useMemo(() => {
    const enrolled = classes.filter((c) => student.enrolledClassIds?.includes(c.id));
    if (enrolled.length === 0) return classes;
    if (initialClassId && !enrolled.some((c) => c.id === initialClassId)) {
      const extra = classes.find((c) => c.id === initialClassId);
      if (extra) return [extra, ...enrolled];
    }
    if (existingPass?.classId && !enrolled.some((c) => c.id === existingPass.classId)) {
      const extra = classes.find((c) => c.id === existingPass.classId);
      if (extra) return [extra, ...enrolled];
    }
    return enrolled;
  }, [classes, existingPass?.classId, initialClassId, student.enrolledClassIds]);

  useEffect(() => {
    if (!open) return;
    setError('');
    setSaving(false);
    if (existingPass) {
      setClassId(existingPass.classId || initialClassId || availableClasses[0]?.id || '');
      setPassType(existingPass.passType);
      setValidFrom(existingPass.validFrom || today);
      setValidUntil(existingPass.validUntil || existingPass.validFrom || today);
      setReason(existingPass.reason || '');
      setStatus(existingPass.status || 'active');
      setMarkPresent(false);
    } else {
      const fallbackClass =
        (initialClassId && initialClassId !== 'all' ? initialClassId : '') ||
        availableClasses[0]?.id ||
        '';
      setClassId(fallbackClass);
      setPassType('one_day');
      const d = getGatePassDates('one_day', today);
      setValidFrom(d.validFrom);
      setValidUntil(d.validUntil);
      setReason('');
      setStatus('active');
      setMarkPresent(defaultMarkPresent);
    }
  }, [open, existingPass, initialClassId, availableClasses, today, defaultMarkPresent]);

  if (!open) return null;

  const selectedClass = classes.find((c) => c.id === classId);
  const daysCount = getGatePassDaysCount(validFrom, validUntil);
  const previewLabel = getGatePassLabel(passType, validFrom, validUntil);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!classId || classId === 'all') {
      setError(tr('Select a specific class — day passes apply to one class only.'));
      return;
    }
    if (!validFrom || !validUntil) {
      setError(tr('Choose both start and end dates.'));
      return;
    }
    if (validUntil < validFrom) {
      setError(tr('End date cannot be before start date.'));
      return;
    }
    setError('');
    setSaving(true);
    try {
      const defaultNote = `${previewLabel} — ${selectedClass?.title || classId}`;
      await onSave({
        existingPassId: existingPass?.id,
        classId,
        passType,
        validFrom,
        validUntil,
        reason: reason.trim() || defaultNote,
        status,
        markPresent: !isEditing && showMarkPresentOption && status === 'active' ? markPresent : false,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : tr('Could not save day pass.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={isEditing ? tr('Edit Day Pass') : tr('Activate Day Pass')}
    >
      <div
        className="w-full max-w-lg bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3 bg-slate-50/80">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-100 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
              <Ticket className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-extrabold text-[#0F172A] truncate">
                {isEditing ? tr('Edit Day Pass') : tr('Activate Day Pass')}
              </h2>
              <p className="text-xs text-[#64748B] truncate mt-0.5">
                {student.name} · <span className="font-mono-num">{student.id}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={tr('Close')}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="p-5 space-y-4">
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-emerald-900">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            <p className="leading-snug">
              {tr('When activated, this student is considered PAID for the selected class and period across Attendance, Auto-Pay QR Scan, POS, and Teacher lists.')}
            </p>
          </div>

          <label className="block">
            <span className="text-xs font-bold text-[#0F172A]">{tr('Selected Class (One Class Only) *')}</span>
            <select
              value={classId}
              required
              onChange={(e) => setClassId(e.target.value)}
              className="mt-1 w-full px-3 py-2.5 text-sm font-semibold border border-slate-300 rounded-xl bg-white text-[#0F172A]"
            >
              <option value="">{tr('Select one class...')}</option>
              {availableClasses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
          </label>

          <div>
            <span className="text-xs font-bold text-[#0F172A] block mb-1.5">{tr('Pass Duration')}</span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {PASS_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setPassType(opt.id);
                    if (opt.id !== 'custom') {
                      const d = getGatePassDates(opt.id, validFrom || today);
                      setValidFrom(d.validFrom);
                      setValidUntil(d.validUntil);
                    }
                  }}
                  className={`px-2.5 py-2 rounded-xl border text-xs font-bold transition-colors ${
                    passType === opt.id
                      ? 'border-emerald-500 bg-emerald-50 text-emerald-800 ring-1 ring-emerald-400'
                      : 'border-slate-200 bg-white text-[#475569] hover:bg-slate-50'
                  }`}
                >
                  {tr(opt.label)}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-xs font-bold text-[#0F172A]">{tr('Valid From')}</span>
              <input
                type="date"
                value={validFrom}
                required
                onChange={(e) => {
                  const nextFrom = e.target.value;
                  setValidFrom(nextFrom);
                  if (passType !== 'custom') {
                    const d = getGatePassDates(passType, nextFrom);
                    setValidUntil(d.validUntil);
                  } else if (validUntil < nextFrom) {
                    setValidUntil(nextFrom);
                  }
                }}
                className="mt-1 w-full px-3 py-2 text-xs font-mono-num border border-slate-300 rounded-xl bg-white"
              />
            </label>
            <label className="block">
              <span className="text-xs font-bold text-[#0F172A]">{tr('Valid Until')}</span>
              <input
                type="date"
                value={validUntil}
                min={validFrom}
                required
                onChange={(e) => {
                  const nextUntil = e.target.value;
                  setValidUntil(nextUntil);
                  // Editing end date directly switches to custom period smoothly
                  if (nextUntil !== getGatePassDates(passType, validFrom).validUntil) {
                    setPassType('custom');
                  }
                }}
                className="mt-1 w-full px-3 py-2 text-xs font-mono-num border border-slate-300 rounded-xl bg-white"
              />
            </label>
          </div>

          <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2 text-xs">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#334155]">
              <Calendar className="w-3.5 h-3.5 text-emerald-600" />
              {previewLabel}
            </span>
            <span className="font-mono-num font-bold text-emerald-700">
              {daysCount > 0 ? `${daysCount} ${tr(daysCount === 1 ? 'day' : 'days')} · ${validFrom === validUntil ? validFrom : `${validFrom} → ${validUntil}`}` : tr('Invalid range')}
            </span>
          </div>

          <label className="block">
            <span className="text-xs font-bold text-[#0F172A]">{tr('Reason / Note')}</span>
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={tr('Optional — e.g., Parent promised payment Friday')}
              className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
            />
          </label>

          {isEditing && (
            <div className="flex items-center justify-between gap-3 pt-1">
              <span className="text-xs font-bold text-[#0F172A]">{tr('Pass Status')}</span>
              <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5">
                <button
                  type="button"
                  onClick={() => setStatus('active')}
                  className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-colors ${
                    status === 'active'
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'text-[#475569] hover:text-[#0F172A]'
                  }`}
                >
                  {tr('Active (Paid)')}
                </button>
                <button
                  type="button"
                  onClick={() => setStatus('revoked')}
                  className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-colors ${
                    status === 'revoked'
                      ? 'bg-rose-600 text-white shadow-xs'
                      : 'text-[#475569] hover:text-[#0F172A]'
                  }`}
                >
                  {tr('Revoked')}
                </button>
              </div>
            </div>
          )}

          {!isEditing && showMarkPresentOption && (
            <label className="flex items-center gap-2.5 text-xs font-semibold text-[#0F172A] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={markPresent}
                onChange={(e) => setMarkPresent(e.target.checked)}
                className="w-4 h-4 rounded accent-emerald-600"
              />
              {tr('Also mark student present today with green beep')}
            </label>
          )}

          {error && (
            <p className="text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
              {error}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
            {isEditing && existingPass && existingPass.status === 'active' && onRevoke ? (
              <button
                type="button"
                disabled={saving}
                onClick={async () => {
                  setSaving(true);
                  try {
                    await onRevoke(existingPass.id);
                    onClose();
                  } finally {
                    setSaving(false);
                  }
                }}
                className="px-3.5 py-2 text-xs font-bold rounded-xl border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100"
              >
                {tr('Revoke Pass')}
              </button>
            ) : (
              <span />
            )}
            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={onClose}
                disabled={saving}
                className="px-4 py-2.5 text-xs font-bold rounded-xl border border-slate-200 bg-white text-[#475569] hover:bg-slate-50"
              >
                {tr('Cancel')}
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2.5 text-xs font-extrabold rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm disabled:opacity-60"
              >
                {saving
                  ? tr('Saving...')
                  : isEditing
                  ? tr('Save Pass Changes')
                  : markPresent && showMarkPresentOption
                  ? tr('Activate Pass & Mark Present')
                  : tr('Activate Pass (Paid)')}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
