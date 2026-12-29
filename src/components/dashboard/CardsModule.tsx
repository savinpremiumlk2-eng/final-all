import React, { useEffect, useState } from 'react';
import { Check, CheckCircle2, Image as ImageIcon, Layers, Printer, RefreshCw, ShieldAlert, X } from 'lucide-react';
import { useApp } from '../../data/dataService';
import { generateSecureCardToken, getSriLankaDate, sanitizeStudentPhotoUrl } from '../../utils/logic';
import { EmptyState, StatusLabel } from '../ui/SharedUI';
import { CARD_THEMES, StudentIdCard, type CardThemeId, OfficialCr80IdCard } from '../ui/StudentIdCard';
import { BulkIdCardPrintModal } from '../ui/BulkIdCardPrintModal';

export const CardsModule: React.FC = () => {
  const { db, updateDb, flushCloudSyncNow, pushToast, setDashboardSection, tr } = useApp();
  const [selectedId, setSelectedId] = useState(db.students[0]?.id ?? '');
  const instituteDefaultTheme = (db.settings.studentCardTheme as CardThemeId) || 'navy';
  const [themeId, setThemeId] = useState<CardThemeId>(instituteDefaultTheme);
  const [layout, setLayout] = useState<'horizontal' | 'vertical'>('horizontal');
  const [bulkMode, setBulkMode] = useState(false);
  const [bulkPrintModalOpen, setBulkPrintModalOpen] = useState(false);
  const [bulkPrintFilter, setBulkPrintFilter] = useState<'all' | 'unprinted' | 'printed'>('all');
  const [photoDraft, setPhotoDraft] = useState('');
  const [photoError, setPhotoError] = useState('');
  const [savingPhoto, setSavingPhoto] = useState(false);

  useEffect(() => {
    setThemeId((db.settings.studentCardTheme as CardThemeId) || 'navy');
  }, [db.settings.studentCardTheme]);

  const student = db.students.find((s) => s.id === selectedId) ?? db.students[0];
  const unprintedCount = db.students.filter((s) => !s.idCardPrinted).length;

  useEffect(() => {
    setPhotoDraft(student?.photoUrl || '');
    setPhotoError('');
  }, [student?.id, student?.photoUrl]);

  const saveDefaultCardTheme = async () => {
    updateDb((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        studentCardTheme: themeId,
      },
    }));
    const saved = await flushCloudSyncNow();
    pushToast(
      saved
        ? `Default card style saved for your institute.`
        : `Card style saved locally. Cloud sync pending.`,
      saved ? 'success' : 'info',
    );
  };

  if (db.students.length === 0) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight" style={{ color: 'var(--theme-primary)' }}>{tr('Smart Student Card Designer')}</h1>
          <p className="text-sm text-[#64748B] mt-0.5">
            {tr('QR codes encode opaque random tokens only — never student names, phone numbers, or private details.')}
          </p>
        </div>
        <EmptyState
          title="No students registered yet"
          description="Register students to generate scannable QR, barcode, and printable PVC ID cards."
          actionLabel="Go to Students"
          onAction={() => setDashboardSection('students')}
        />
      </div>
    );
  }

  const replaceLostCard = () => {
    if (!student) return;
    const nextToken = generateSecureCardToken('QRK');
    updateDb((prev) => ({
      ...prev,
      students: prev.students.map((s) =>
        s.id === student.id
          ? {
              ...s,
              cardToken: nextToken,
              cardStatus: 'active',
              idCardPrinted: false,
              idCardPrintedAt: undefined,
            }
          : s
      ),
      auditLogs: [
        {
          id: `aud-${Date.now()}`,
          actor: 'Centre Owner',
          role: 'Owner',
          action: 'Reissued student QR card',
          target: `${student.name} → ${nextToken}`,
          timestamp: new Date().toISOString().slice(0, 16).replace('T', ' '),
        },
        ...prev.auditLogs,
      ],
    }));
    void flushCloudSyncNow();
    pushToast(`Old card deactivated. New QR token ${nextToken} assigned and queued for reprint.`, 'success');
  };

  const toggleCardPrinted = async () => {
    if (!student) return;
    const nextPrinted = !student.idCardPrinted;
    const today = getSriLankaDate();
    updateDb((prev) => ({
      ...prev,
      students: prev.students.map((s) =>
        s.id === student.id
          ? {
              ...s,
              idCardPrinted: nextPrinted,
              idCardPrintedAt: nextPrinted ? today : undefined,
              idCardPrintCount: nextPrinted ? (s.idCardPrintCount || 0) + 1 : s.idCardPrintCount,
              idCardPrintedBy: nextPrinted ? 'Centre Owner' : s.idCardPrintedBy,
            }
          : s
      ),
    }));
    const saved = await flushCloudSyncNow();
    pushToast(
      nextPrinted
        ? saved
          ? `${student.name}'s ID card marked as printed.`
          : `${student.name}'s ID card marked as printed (sync pending).`
        : `${student.name}'s ID card reset to unprinted.`,
      nextPrinted ? 'success' : 'info',
    );
  };

  const saveStudentPhoto = async (rawOverride?: string) => {
    if (!student) return;
    const candidate = rawOverride !== undefined ? rawOverride : photoDraft;
    const check = sanitizeStudentPhotoUrl(candidate);
    if (check.error) {
      setPhotoError(check.error);
      pushToast(check.error, 'error');
      return;
    }
    setSavingPhoto(true);
    setPhotoError('');
    try {
      updateDb((prev) => ({
        ...prev,
        students: prev.students.map((s) =>
          s.id === student.id ? { ...s, photoUrl: check.url } : s
        ),
        auditLogs: [
          {
            id: `aud-${Date.now()}`,
            actor: 'Centre Owner',
            role: 'Owner',
            action: check.url ? 'Updated student photo URL' : 'Cleared student photo URL',
            target: `${student.name} (${student.id})`,
            timestamp: new Date().toISOString().slice(0, 16).replace('T', ' '),
          },
          ...prev.auditLogs,
        ],
      }));
      setPhotoDraft(check.url);
      const saved = await flushCloudSyncNow();
      pushToast(
        check.url
          ? saved
            ? 'Student photo updated and synced.'
            : 'Student photo saved locally. Cloud sync pending.'
          : 'Student photo removed. Card reverted to initial letter.',
        'success',
      );
    } finally {
      setSavingPhoto(false);
    }
  };

  const markStatus = (cardStatus: 'active' | 'lost' | 'deactivated') => {
    if (!student) return;
    updateDb((prev) => ({
      ...prev,
      students: prev.students.map((s) => (s.id === student.id ? { ...s, cardStatus } : s)),
    }));
    pushToast(`${student.name}'s card marked as ${cardStatus}.`, 'info');
  };

  const previewPhotoCheck = sanitizeStudentPhotoUrl(photoDraft);
  const previewStudent =
    student && !previewPhotoCheck.error && photoDraft.trim() !== (student.photoUrl || '').trim()
      ? { ...student, photoUrl: previewPhotoCheck.url }
      : student;
  const hasUnsavedPhoto = Boolean(student && photoDraft.trim() !== (student.photoUrl || '').trim());

  const renderCard = (s: typeof student) => {
    if (!s) return null;
    const classTitle = db.classes.find((c) => c.id === s.enrolledClassIds[0])?.title ?? tr(s.grade);
    return (
      <StudentIdCard
        key={s.id}
        student={s}
        instituteName={db.settings.name}
        institutionCode={db.settings.institutionCode}
        classTitle={classTitle}
        themeId={themeId}
        layout={layout}
        tr={tr}
      />
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 no-print">
        <div>
          <h1 className="text-2xl font-bold tracking-tight" style={{ color: 'var(--theme-primary)' }}>{tr('Smart Student Card Designer')}</h1>
          <p className="text-sm text-[#64748B] mt-0.5">
            {tr('QR codes encode opaque random tokens only — never student names, phone numbers, or private details.')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setBulkMode((v) => !v)}
            className="px-3.5 py-2 text-xs font-semibold bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition"
            style={{ color: 'var(--theme-primary)' }}
          >
            {bulkMode ? tr('Single Designer') : tr('A4 Sheet Preview')}
          </button>
          {unprintedCount > 0 && (
            <button
              type="button"
              onClick={() => {
                setBulkPrintFilter('unprinted');
                setBulkPrintModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-amber-50 border border-amber-300 text-amber-900 rounded-lg hover:bg-amber-100 transition"
            >
              <Printer className="w-3.5 h-3.5" />
              {tr('Print Unprinted')} ({unprintedCount})
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setBulkPrintFilter('all');
              setBulkPrintModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white rounded-lg shadow-sm hover:opacity-90 transition"
            style={{ backgroundColor: 'var(--theme-primary)' }}
          >
            <Printer className="w-4 h-4" />
            {tr('Bulk Print Cards (A4)')}
          </button>
        </div>
      </div>

      {bulkMode ? (
        <div className="space-y-4">
          <div className="p-4 bg-white border border-slate-200 rounded-xl flex flex-wrap items-center justify-between gap-3 shadow-2xs">
            <div>
              <div className="flex items-center gap-2">
                <span className="font-bold text-sm text-slate-900">{tr('Official CR-80 A4 Sheet Layout')}</span>
                <span className="px-2 py-0.5 text-[10px] font-extrabold bg-blue-100 text-blue-800 rounded">
                  {tr('10 Cards / A4 Maximum')}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                {tr('Standard ISO/IEC 7810 ID-1 PVC dimensions (85.60 mm × 53.98 mm) with dashed cutting guides.')}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setBulkPrintModalOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-bold text-white rounded-lg shadow-xs hover:opacity-90 transition"
              style={{ backgroundColor: 'var(--theme-primary)' }}
            >
              <Printer className="w-3.5 h-3.5" />
              {tr('Configure Batches & Print All')} ({db.students.length} {tr('Students')})
            </button>
          </div>

          <div className="p-4 sm:p-6 bg-slate-100/80 border border-slate-200 rounded-2xl flex flex-col items-center">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 place-items-center">
              {db.students.slice(0, 10).map((s) => {
                const classTitle = db.classes.find((c) => c.id === s.enrolledClassIds[0])?.title ?? tr(s.grade);
                return (
                  <OfficialCr80IdCard
                    key={s.id}
                    student={s}
                    side="front"
                    instituteName={db.settings.name}
                    institutionCode={db.settings.institutionCode}
                    classTitle={classTitle}
                    themeId={themeId}
                    layout={layout}
                    cuttingGuide="dashed"
                    tr={tr}
                  />
                );
              })}
            </div>
            {db.students.length > 10 && (
              <p className="text-xs font-medium text-slate-500 mt-4 text-center">
                {tr('Showing first 10 students (1 A4 sheet).')} ·{' '}
                <button
                  type="button"
                  onClick={() => setBulkPrintModalOpen(true)}
                  className="font-bold underline text-blue-600 hover:text-blue-800"
                >
                  {tr('Click to open multi-page print console for all')} {db.students.length} {tr('students')}.
                </button>
              </p>
            )}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-5 no-print">
            <label className="block">
              <span className="text-xs font-semibold" style={{ color: 'var(--theme-primary)' }}>{tr('Select Student')}</span>
              <select
                value={student?.id ?? ''}
                onChange={(e) => setSelectedId(e.target.value)}
                className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {db.students.map((s) => (
                  <option key={s.id} value={s.id}>{s.id} — {s.name}</option>
                ))}
              </select>
            </label>

            <div>
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="text-xs font-semibold" style={{ color: 'var(--theme-primary)' }}>{tr('Card Colour Template')}</span>
                <button
                  type="button"
                  onClick={saveDefaultCardTheme}
                  disabled={themeId === instituteDefaultTheme}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded-md border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-50"
                  style={{ color: 'var(--theme-accent-ink)' }}
                >
                  <Check className="w-3 h-3" />
                  {themeId === instituteDefaultTheme ? tr('Institute Default') : tr('Set as Default')}
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {CARD_THEMES.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setThemeId(t.id)}
                    className={`flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-lg border ${
                      themeId === t.id ? 'theme-card-tint font-semibold' : 'border-slate-200 text-[#475569]'
                    }`}
                  >
                    <span className="w-4 h-4 rounded border border-slate-300 shrink-0" style={{ backgroundColor: t.swatch }} />
                    {tr(t.label)}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className="text-xs font-semibold block mb-2" style={{ color: 'var(--theme-primary)' }}>{tr('Orientation')}</span>
              <div className="inline-flex p-1 bg-slate-100 rounded-lg">
                <button type="button" onClick={() => setLayout('horizontal')} className={`px-3 py-1.5 text-xs font-semibold rounded-md ${layout === 'horizontal' ? 'bg-white text-slate-900 shadow-xs' : 'text-[#64748B]'}`}>{tr('Landscape PVC')}</button>
                <button type="button" onClick={() => setLayout('vertical')} className={`px-3 py-1.5 text-xs font-semibold rounded-md ${layout === 'vertical' ? 'bg-white text-slate-900 shadow-xs' : 'text-[#64748B]'}`}>{tr('Portrait Lanyard')}</button>
              </div>
            </div>

            {student && (
              <div className="pt-4 border-t border-slate-200 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--theme-primary)' }}>
                    <ImageIcon className="w-3.5 h-3.5" />
                    {tr('Student Photo URL')}
                  </span>
                  {student.photoUrl && (
                    <button
                      type="button"
                      disabled={savingPhoto}
                      onClick={() => void saveStudentPhoto('')}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-600 hover:underline disabled:opacity-50"
                    >
                      <X className="w-3 h-3" /> {tr('Clear')}
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="url"
                    value={photoDraft}
                    onChange={(e) => {
                      setPhotoDraft(e.target.value);
                      if (photoError) setPhotoError('');
                    }}
                    placeholder="https://example.com/student-photo.jpg"
                    className="flex-1 min-w-0 px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  />
                  <button
                    type="button"
                    disabled={savingPhoto || !hasUnsavedPhoto}
                    onClick={() => void saveStudentPhoto()}
                    className="px-3 py-2 text-xs font-semibold text-white rounded-lg hover:opacity-90 disabled:opacity-40 shrink-0"
                    style={{ backgroundColor: 'var(--theme-primary)' }}
                  >
                    {savingPhoto ? tr('Saving...') : tr('Save')}
                  </button>
                </div>
                {photoError ? (
                  <p className="text-[11px] text-red-600">{tr(photoError)}</p>
                ) : (
                  <p className="text-[11px] text-[#64748B]">
                    {tr('Paste a direct HTTPS image link to preview and print on the ID card. Leave blank for the initial letter.')}
                  </p>
                )}
              </div>
            )}

            {student && (
              <div className="pt-4 border-t border-slate-200 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#64748B]">{tr('Current Card Status')}</span>
                  <StatusLabel status={student.cardStatus} />
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#64748B]">{tr('Card Validity')}</span>
                  <span className="font-semibold text-emerald-700">{tr('No Expiry (Permanent)')}</span>
                </div>
                <div className="flex items-center justify-between gap-2 text-xs bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
                  <div className="min-w-0">
                    <span className="block text-[10px] font-semibold uppercase tracking-wide text-[#64748B]">
                      {tr('ID Print Status')}
                    </span>
                    {student.idCardPrinted ? (
                      <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        {tr('Printed')}
                        {student.idCardPrintedAt ? ` · ${student.idCardPrintedAt}` : ''}
                        {(student.idCardPrintCount || 0) > 1 ? ` (×${student.idCardPrintCount})` : ''}
                      </span>
                    ) : (
                      <span className="font-semibold text-amber-700">{tr('Not printed yet')}</span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => void toggleCardPrinted()}
                    className="px-2.5 py-1 text-[11px] font-semibold rounded-md border border-slate-300 bg-white hover:bg-slate-100 shrink-0"
                    style={{ color: 'var(--theme-primary)' }}
                  >
                    {student.idCardPrinted ? tr('Reset') : tr('Mark Printed')}
                  </button>
                </div>
                <p className="text-xs font-mono-num text-[#64748B]">{tr('RFID Tag')}: {student.rfidTag ?? tr('Not paired')}</p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={replaceLostCard}
                    className="theme-accent-btn inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    {tr('Reissue New Token')}
                  </button>
                  <button
                    type="button"
                    onClick={() => markStatus(student.cardStatus === 'active' ? 'lost' : 'active')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border border-slate-300 rounded-lg hover:bg-slate-50"
                    style={{ color: 'var(--theme-primary)' }}
                  >
                    <ShieldAlert className="w-3.5 h-3.5" />
                    {student.cardStatus === 'active' ? tr('Report Lost') : tr('Reactivate')}
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="lg:col-span-7 bg-[#F1F5F9] border border-slate-200 rounded-xl p-4 sm:p-8 flex flex-col items-center justify-center min-h-[380px] overflow-x-auto">
            {renderCard(previewStudent)}
            {hasUnsavedPhoto && !photoError && (
              <p className="text-[11px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 rounded-md px-2.5 py-1 mt-3 no-print">
                {tr('Unsaved photo preview — click Save in the left panel to keep it.')}
              </p>
            )}
            <p className="text-xs text-[#64748B] mt-4 no-print text-center">
              {tr('Live scannable QR preview · Use Bulk Print Cards (A4) for official CR-80 print sheets.')}
            </p>
          </div>
        </div>
      )}

      <BulkIdCardPrintModal
        open={bulkPrintModalOpen}
        onClose={() => setBulkPrintModalOpen(false)}
        initialPrintFilter={bulkPrintFilter}
      />
    </div>
  );
};
