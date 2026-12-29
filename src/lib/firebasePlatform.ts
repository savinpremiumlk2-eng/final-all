import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, firestore } from './firebase';
import {
  listPublicCentresCloud,
  registerOrSyncPublicCentreCloud,
  type PublicCentreRecord,
} from './firebaseStaff';
import type {
  AuditLog,
  CentreTenant,
  Language,
  OwnerBillingOverview,
  OwnerReminderPreferences,
  PaymentReminder,
  PlatformBillingConfig,
  PlatformSupportConfig,
  SaasPlan,
  SubscriptionPaymentSubmission,
  ThemePreference,
} from '../types';
import {
  BILLING_RESTRICT_AFTER_DAYS,
  BILLING_SUSPEND_AFTER_DAYS,
  DEFAULT_REMINDER_DAYS_BEFORE,
  computeNextRenewalDate,
  evaluateInstitutionBilling,
  getSriLankaTodayIso,
} from '../utils/billing';
import { formatLkr } from '../utils/logic';
import { toFirestoreDocId } from '../utils/primaryKeys';

export const DEFAULT_PLATFORM_SUPPORT: PlatformSupportConfig = {
  phone: '+94 71 888 2359',
  whatsapp: '+94 71 888 2359',
  email: 'savin@owner.com',
  note: 'Contact the MyClass Platform Owner with your Institute Name and Reference Code to complete payment and activate your account.',
};

export const DEFAULT_PLATFORM_BILLING: PlatformBillingConfig = {
  monthlySubscriptionsEnabled: true,
  annualSubscriptionsEnabled: true,
  bankName: '',
  bankBranch: '',
  accountName: 'MyClass Education Systems',
  accountNumber: '',
  paymentInstructions:
    'Transfer your monthly plan fee and upload a clear photo or PDF of the bank slip with your Institute Reference Code.',
  reminderDaysBefore: DEFAULT_REMINDER_DAYS_BEFORE,
  restrictAfterDays: BILLING_RESTRICT_AFTER_DAYS,
  suspendAfterDays: BILLING_SUSPEND_AFTER_DAYS,
};

export const DEFAULT_SAAS_PLANS: SaasPlan[] = [
  {
    id: 'plan-welcome',
    name: 'Welcome',
    audience: '1-month free trial (owner approval required)',
    monthlyPriceLabel: 'Free · 1 Month',
    yearlyPriceLabel: 'Free Trial',
    monthlyPriceValue: 0,
    yearlyPriceValue: 0,
    monthlyEnabled: true,
    annualEnabled: false,
    active: true,
    isTrial: true,
    trialDays: 30,
    studentLimit: 20,
    classLimit: 1,
    teacherLimit: 1,
    branchLimit: 1,
    storageGb: 1,
    smsAllowance: 50,
    highlighted: false,
    features: [
      'Up to 20 students',
      '1 class, 1 teacher & 1 branch',
      '30-day free trial access',
      'Owner approval required to activate',
    ],
  },
  {
    id: 'plan-basic',
    name: 'Basic',
    audience: 'Solo tutors & small tuition classes',
    monthlyPriceLabel: `${formatLkr(750)} / mo`,
    yearlyPriceLabel: `${formatLkr(7500)} / yr`,
    monthlyPriceValue: 750,
    yearlyPriceValue: 7500,
    monthlyEnabled: true,
    annualEnabled: true,
    active: true,
    trialDays: 30,
    studentLimit: 200,
    teacherLimit: 6,
    branchLimit: 1,
    storageGb: 10,
    smsAllowance: 1000,
    highlighted: false,
    features: [
      'Up to 200 students',
      'Up to 6 teachers & 1 branch',
      'QR attendance & Scan-and-Pay',
      'Thermal receipts & daily handover',
    ],
  },
  {
    id: 'plan-pro',
    name: 'Pro',
    audience: 'Growing tuition institutes',
    monthlyPriceLabel: `${formatLkr(1900)} / mo`,
    yearlyPriceLabel: `${formatLkr(19000)} / yr`,
    monthlyPriceValue: 1900,
    yearlyPriceValue: 19000,
    monthlyEnabled: true,
    annualEnabled: true,
    active: true,
    trialDays: 30,
    studentLimit: 750,
    teacherLimit: 25,
    branchLimit: 3,
    storageGb: 30,
    smsAllowance: 3000,
    highlighted: true,
    features: [
      'Up to 750 students',
      'Up to 25 teachers & 3 branches',
      'Dedicated Card Marker & Teacher logins',
      'Analytics line graphs & CSV exports',
    ],
  },
  {
    id: 'plan-enterprise',
    name: 'Enterprise',
    audience: 'Multi-branch academies & large halls',
    monthlyPriceLabel: `${formatLkr(3900)} / mo`,
    yearlyPriceLabel: `${formatLkr(39000)} / yr`,
    monthlyPriceValue: 3900,
    yearlyPriceValue: 39000,
    monthlyEnabled: true,
    annualEnabled: true,
    active: true,
    trialDays: 30,
    studentLimit: 3000,
    teacherLimit: 100,
    branchLimit: 10,
    storageGb: 100,
    smsAllowance: 12000,
    highlighted: false,
    features: [
      'Up to 3,000 students',
      'Up to 100 teachers & 10 branches',
      'Unlimited Card Marker stations',
      'Priority onboarding & support',
    ],
  },
];

const LEGACY_BASIC_PRICES = new Set([2500, 1200]);
const LEGACY_PRO_PRICES = new Set([5900, 2900]);
const LEGACY_ENT_PRICES = new Set([12500, 5900]);

export function migrateAndEnsurePlans(plans: SaasPlan[], pricingVersion?: number): SaasPlan[] {
  if (!Array.isArray(plans) || plans.length === 0) return DEFAULT_SAAS_PLANS;
  // Once the Platform Owner saves/customizes plans (pricingVersion >= 2), never overwrite prices or re-add deleted trial plans.
  if (typeof pricingVersion === 'number' && pricingVersion >= 2) {
    return plans;
  }
  const welcomeDef = DEFAULT_SAAS_PLANS[0];
  const basicDef = DEFAULT_SAAS_PLANS[1];
  const proDef = DEFAULT_SAAS_PLANS[2];
  const entDef = DEFAULT_SAAS_PLANS[3];

  const migrated = plans.map((p) => {
    const id = (p.id || '').toLowerCase();
    const name = (p.name || '').trim().toLowerCase();
    if (id === 'plan-welcome' || (name === 'welcome' && p.monthlyPriceValue === 0)) {
      return { ...welcomeDef, active: p.active !== false };
    }
    if ((id === 'plan-basic' || name === 'basic') && LEGACY_BASIC_PRICES.has(p.monthlyPriceValue)) {
      return { ...basicDef, active: p.active !== false };
    }
    if ((id === 'plan-pro' || name === 'pro') && LEGACY_PRO_PRICES.has(p.monthlyPriceValue)) {
      return { ...proDef, active: p.active !== false };
    }
    if ((id === 'plan-enterprise' || name === 'enterprise') && LEGACY_ENT_PRICES.has(p.monthlyPriceValue)) {
      return { ...entDef, active: p.active !== false };
    }
    return p;
  });

  const hasTrial = migrated.some(
    (p) => Boolean(p.isTrial) || p.id === 'plan-welcome' || p.monthlyPriceValue === 0,
  );
  if (hasTrial) return migrated;
  return [welcomeDef, ...migrated];
}

export interface PlatformAnnouncement {
  id: string;
  title: string;
  body: string;
  audience: string;
  date: string;
}

export interface PlatformCentreRecord extends CentreTenant {
  ownerUid?: string;
  reminderPrefs?: OwnerReminderPreferences;
}

export interface PublicPlatformConfigDoc {
  billingToggles: {
    monthlySubscriptionsEnabled: boolean;
    annualSubscriptionsEnabled: boolean;
  };
  supportConfig: PlatformSupportConfig;
  saasPlans: SaasPlan[];
  platformAnnouncements: PlatformAnnouncement[];
  pricingVersion?: number;
}

export interface AdminPlatformSnapshot {
  billingConfig: PlatformBillingConfig;
  supportConfig: PlatformSupportConfig;
  ownerPreferences?: { preferredTheme?: ThemePreference; preferredLanguage?: Language };
  centres: PlatformCentreRecord[];
  saasPlans: SaasPlan[];
  platformAnnouncements: PlatformAnnouncement[];
  pricingVersion?: number;
  auditLogs: AuditLog[];
  subscriptionSubmissions: SubscriptionPaymentSubmission[];
  paymentReminders: PaymentReminder[];
  source: 'firebase-client';
  rulesMissing?: boolean;
  authMissing?: boolean;
  currentEmail?: string;
  currentUid?: string;
  deniedCollections?: string[];
  errorMessage?: string;
}

function stripUndefined<T>(value: T): T {
  if (typeof value === 'number') {
    return (Number.isFinite(value) ? value : 0) as unknown as T;
  }
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined && typeof item !== 'function' && typeof item !== 'symbol')
      .map((item) => stripUndefined(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined && typeof v !== 'function' && typeof v !== 'symbol') {
        out[k] = stripUndefined(v);
      }
    }
    return out as T;
  }
  return value;
}

function isPermDenied(err: unknown): boolean {
  const code = (err as { code?: string })?.code ?? '';
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return (
    code === 'permission-denied' ||
    msg.toLowerCase().includes('missing or insufficient permissions') ||
    msg.toLowerCase().includes('permission-denied')
  );
}

export function centreDocKeyForEmail(email: string): string {
  return toFirestoreDocId(email.trim().toLowerCase());
}

function makeInstCode(name: string): string {
  const clean = name
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('')
    .slice(0, 4);
  const prefix = clean.length >= 2 ? clean : 'MC';
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `${prefix}-${rand}`;
}

function normalizeBillingConfig(raw?: Partial<PlatformBillingConfig> | null): PlatformBillingConfig {
  const restrictDays =
    typeof raw?.restrictAfterDays === 'number' && Number.isFinite(raw.restrictAfterDays)
      ? Math.max(1, Math.min(60, Math.round(raw.restrictAfterDays)))
      : BILLING_RESTRICT_AFTER_DAYS;
  const suspendDays =
    typeof raw?.suspendAfterDays === 'number' && Number.isFinite(raw.suspendAfterDays)
      ? Math.max(restrictDays + 1, Math.min(120, Math.round(raw.suspendAfterDays)))
      : Math.max(restrictDays + 1, BILLING_SUSPEND_AFTER_DAYS);
  const reminderDays =
    typeof raw?.reminderDaysBefore === 'number' && Number.isFinite(raw.reminderDaysBefore)
      ? Math.max(1, Math.min(30, Math.round(raw.reminderDaysBefore)))
      : DEFAULT_REMINDER_DAYS_BEFORE;
  return {
    monthlySubscriptionsEnabled: raw?.monthlySubscriptionsEnabled ?? true,
    annualSubscriptionsEnabled: raw?.annualSubscriptionsEnabled ?? true,
    bankName: typeof raw?.bankName === 'string' ? raw.bankName : '',
    bankBranch: typeof raw?.bankBranch === 'string' ? raw.bankBranch : '',
    accountName: typeof raw?.accountName === 'string' && raw.accountName ? raw.accountName : DEFAULT_PLATFORM_BILLING.accountName,
    accountNumber: typeof raw?.accountNumber === 'string' ? raw.accountNumber : '',
    paymentInstructions:
      typeof raw?.paymentInstructions === 'string' && raw.paymentInstructions
        ? raw.paymentInstructions
        : DEFAULT_PLATFORM_BILLING.paymentInstructions,
    reminderDaysBefore: reminderDays,
    restrictAfterDays: restrictDays,
    suspendAfterDays: suspendDays,
  };
}

function normalizeSupportConfig(raw?: Partial<PlatformSupportConfig> | null): PlatformSupportConfig {
  return {
    phone: raw?.phone || DEFAULT_PLATFORM_SUPPORT.phone,
    whatsapp: raw?.whatsapp || DEFAULT_PLATFORM_SUPPORT.whatsapp,
    email: raw?.email || DEFAULT_PLATFORM_SUPPORT.email,
    note: raw?.note || DEFAULT_PLATFORM_SUPPORT.note,
  };
}

function normalizePublicPlatformDoc(data?: Partial<PublicPlatformConfigDoc> | null): PublicPlatformConfigDoc {
  if (!data) {
    return {
      billingToggles: {
        monthlySubscriptionsEnabled: true,
        annualSubscriptionsEnabled: true,
      },
      supportConfig: DEFAULT_PLATFORM_SUPPORT,
      saasPlans: DEFAULT_SAAS_PLANS,
      platformAnnouncements: [],
    };
  }
  const rawPlans = Array.isArray(data.saasPlans) && data.saasPlans.length > 0
    ? data.saasPlans.map((p) => {
        const monthlyVal = Math.max(0, Number(p.monthlyPriceValue) || 0);
        const yearlyVal = Math.max(0, Number(p.yearlyPriceValue) || 0);
        const isTrial = Boolean(p.isTrial);
        return {
          ...p,
          monthlyPriceValue: monthlyVal,
          yearlyPriceValue: yearlyVal,
          monthlyPriceLabel: p.monthlyPriceLabel || (monthlyVal === 0 ? (isTrial ? 'Free · 1 Month' : 'Free') : `${formatLkr(monthlyVal)} / mo`),
          yearlyPriceLabel: p.yearlyPriceLabel || (yearlyVal === 0 ? (isTrial ? 'Free Trial' : 'Free') : `${formatLkr(yearlyVal)} / yr`),
        };
      })
    : DEFAULT_SAAS_PLANS;
  return {
    billingToggles: {
      monthlySubscriptionsEnabled: data.billingToggles?.monthlySubscriptionsEnabled ?? true,
      annualSubscriptionsEnabled: data.billingToggles?.annualSubscriptionsEnabled ?? true,
    },
    supportConfig: normalizeSupportConfig(data.supportConfig),
    saasPlans: rawPlans,
    platformAnnouncements: Array.isArray(data.platformAnnouncements) ? data.platformAnnouncements : [],
    pricingVersion: typeof data.pricingVersion === 'number' ? data.pricingVersion : undefined,
  };
}

export async function loadPublicPlatformCloud(): Promise<PublicPlatformConfigDoc | null> {
  try {
    const snap = await getDoc(doc(firestore, 'platformConfig', 'public'));
    if (!snap.exists()) {
      return normalizePublicPlatformDoc(null);
    }
    return normalizePublicPlatformDoc(snap.data() as Partial<PublicPlatformConfigDoc>);
  } catch {
    return normalizePublicPlatformDoc(null);
  }
}

export function subscribePublicPlatformCloud(
  onUpdate: (docData: PublicPlatformConfigDoc) => void,
): () => void {
  try {
    return onSnapshot(
      doc(firestore, 'platformConfig', 'public'),
      (snap) => {
        if (!snap.exists()) {
          onUpdate(normalizePublicPlatformDoc(null));
          return;
        }
        onUpdate(normalizePublicPlatformDoc(snap.data() as Partial<PublicPlatformConfigDoc>));
      },
      () => {
        // Keep current UI state on transient listener errors
      },
    );
  } catch {
    return () => {};
  }
}

async function savePublicConfigDoc(docData: PublicPlatformConfigDoc): Promise<void> {
  await setDoc(
    doc(firestore, 'platformConfig', 'public'),
    stripUndefined({ ...docData, updatedAt: serverTimestamp() }),
  );
}

async function appendAuditLogCloud(entry: Omit<AuditLog, 'id' | 'timestamp'>): Promise<AuditLog> {
  const id = `aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const full: AuditLog = {
    ...entry,
    id,
    timestamp: new Date().toISOString(),
  };
  await setDoc(doc(firestore, 'platformAuditLogs', id), stripUndefined(full)).catch(() => {});
  return full;
}

async function syncPublicCentreMirror(centre: PlatformCentreRecord): Promise<void> {
  const mirror: PublicCentreRecord = {
    ownerUid: centre.ownerUid || centre.id,
    email: centre.email.trim().toLowerCase(),
    name: centre.name,
    institutionCode: centre.institutionCode || '',
    ownerName: centre.ownerName,
    phone: centre.phone,
    whatsapp: centre.whatsapp,
    province: centre.province,
    district: centre.district,
    planId: centre.planId,
    billingCycle: centre.billingCycle || 'monthly',
    status: centre.status,
    joinedDate: centre.joinedDate,
    renewalDate: centre.renewalDate,
  };
  await registerOrSyncPublicCentreCloud(mirror);
}

export async function registerPlatformCentreCloud(params: {
  ownerUid: string;
  email: string;
  name: string;
  ownerName: string;
  phone?: string;
  whatsapp?: string;
  province?: string;
  district?: string;
  planId?: string;
  billingCycle?: 'monthly' | 'annual';
  institutionCode?: string;
  status?: CentreTenant['status'];
}): Promise<void> {
  const email = params.email.trim().toLowerCase();
  if (!email || !params.ownerUid) return;
  const key = centreDocKeyForEmail(email);
  const today = getSriLankaTodayIso();
  const existingSnap = await getDoc(doc(firestore, 'platformCentres', key)).catch(() => null);
  if (existingSnap?.exists()) return;

  const publicCfg = await loadPublicPlatformCloud();
  const plans = publicCfg?.saasPlans || DEFAULT_SAAS_PLANS;
  const cycle = params.billingCycle === 'annual' ? 'annual' : 'monthly';
  const plan = plans.find((p) => p.id === params.planId) || plans[0];
  const monthlyFee = plan
    ? cycle === 'annual'
      ? Math.round((plan.yearlyPriceValue || 0) / 12)
      : plan.monthlyPriceValue || 0
    : 0;
  const renewalDate = computeNextRenewalDate(today, cycle, today);

  const record: PlatformCentreRecord = {
    id: key,
    ownerUid: params.ownerUid,
    institutionCode: params.institutionCode || makeInstCode(params.name),
    name: params.name.trim(),
    ownerName: params.ownerName.trim() || email,
    email,
    phone: (params.phone || '').trim(),
    whatsapp: (params.whatsapp || '').trim(),
    province: params.province || 'Western',
    district: (params.district || '').trim(),
    planId: plan?.id || 'plan-welcome',
    billingCycle: cycle,
    status: params.status || 'pending',
    studentsCount: 0,
    teachersCount: 0,
    branchesCount: 1,
    monthlyFee,
    renewalDate,
    storageUsedGb: 0,
    smsUsed: 0,
    joinedDate: today,
  };

  await setDoc(
    doc(firestore, 'platformCentres', key),
    stripUndefined({ ...record, updatedAt: serverTimestamp() }),
  ).catch(() => {
    // Non-fatal if updated firestore.rules aren't published yet
  });
  await syncPublicCentreMirror(record).catch(() => {});
}

export async function loadAdminPlatformSnapshotCloud(retriedAfterRefresh = false): Promise<AdminPlatformSnapshot> {
  // Always wait for Firebase Auth IndexedDB persistence to finish restoring on page reload
  if (typeof auth.authStateReady === 'function') {
    await auth.authStateReady().catch(() => {});
  }

  const activeUser = auth.currentUser;
  if (!activeUser) {
    return {
      billingConfig: DEFAULT_PLATFORM_BILLING,
      supportConfig: DEFAULT_PLATFORM_SUPPORT,
      centres: [],
      saasPlans: DEFAULT_SAAS_PLANS,
      platformAnnouncements: [],
      auditLogs: [],
      subscriptionSubmissions: [],
      paymentReminders: [],
      source: 'firebase-client',
      rulesMissing: true,
      authMissing: true,
      errorMessage:
        'Sign out and sign back in with savin@owner.com and your password to connect directly to Firestore (no Google popup needed).',
    };
  }

  const currentEmail = activeUser.email || '';
  const currentUid = activeUser.uid;

  const queries = [
    { name: 'platformConfig/public', run: () => getDoc(doc(firestore, 'platformConfig', 'public')) },
    { name: 'platformConfig/billing', run: () => getDoc(doc(firestore, 'platformConfig', 'billing')) },
    { name: 'platformConfig/preferences', run: () => getDoc(doc(firestore, 'platformConfig', 'preferences')) },
    { name: 'platformCentres', run: () => getDocs(query(collection(firestore, 'platformCentres'), limit(500))) },
    { name: 'subscriptionSubmissions', run: () => getDocs(query(collection(firestore, 'subscriptionSubmissions'), limit(500))) },
    { name: 'paymentReminders', run: () => getDocs(query(collection(firestore, 'paymentReminders'), limit(500))) },
    { name: 'platformAuditLogs', run: () => getDocs(query(collection(firestore, 'platformAuditLogs'), limit(300))) },
    { name: 'users', run: () => getDocs(query(collection(firestore, 'users'), limit(500))) },
  ] as const;

  const [settled, publicMirrorList] = await Promise.all([
    Promise.allSettled(queries.map((q) => q.run())),
    listPublicCentresCloud(),
  ]);

  const deniedCollections: string[] = [];
  let firstErrorMsg = '';
  for (let i = 0; i < settled.length; i += 1) {
    const res = settled[i];
    if (res.status === 'rejected') {
      if (isPermDenied(res.reason)) {
        deniedCollections.push(queries[i].name);
      } else if (!firstErrorMsg) {
        firstErrorMsg = res.reason instanceof Error ? res.reason.message : String(res.reason ?? '');
      }
    }
  }

  // If denied right after sign-in or adding /admins/{uid}, refresh the ID token once and retry cleanly
  if (deniedCollections.length > 0 && !retriedAfterRefresh) {
    try {
      await activeUser.getIdToken(true);
      return loadAdminPlatformSnapshotCloud(true);
    } catch {
      // Fall through to report exact error
    }
  }

  const pubSnap = settled[0].status === 'fulfilled' ? (settled[0].value as Awaited<ReturnType<typeof getDoc>>) : null;
  const billingSnap = settled[1].status === 'fulfilled' ? (settled[1].value as Awaited<ReturnType<typeof getDoc>>) : null;
  const prefsSnap = settled[2].status === 'fulfilled' ? (settled[2].value as Awaited<ReturnType<typeof getDoc>>) : null;
  const centresSnap = settled[3].status === 'fulfilled' ? (settled[3].value as Awaited<ReturnType<typeof getDocs>>) : null;
  const subsSnap = settled[4].status === 'fulfilled' ? (settled[4].value as Awaited<ReturnType<typeof getDocs>>) : null;
  const remSnap = settled[5].status === 'fulfilled' ? (settled[5].value as Awaited<ReturnType<typeof getDocs>>) : null;
  const auditSnap = settled[6].status === 'fulfilled' ? (settled[6].value as Awaited<ReturnType<typeof getDocs>>) : null;
  const usersSnap = settled[7].status === 'fulfilled' ? (settled[7].value as Awaited<ReturnType<typeof getDocs>>) : null;

  const pubData = pubSnap?.exists() ? (pubSnap.data() as Partial<PublicPlatformConfigDoc>) : null;
  const rawBilling = billingSnap?.exists() ? (billingSnap.data() as Partial<PlatformBillingConfig>) : null;
  const billingConfig = normalizeBillingConfig({
    ...(rawBilling || {}),
    monthlySubscriptionsEnabled:
      rawBilling?.monthlySubscriptionsEnabled ?? pubData?.billingToggles?.monthlySubscriptionsEnabled ?? true,
    annualSubscriptionsEnabled:
      rawBilling?.annualSubscriptionsEnabled ?? pubData?.billingToggles?.annualSubscriptionsEnabled ?? true,
  });
  const normalizedPublic = normalizePublicPlatformDoc(pubData);
  const supportConfig = normalizedPublic.supportConfig;
  const pricingVersion = normalizedPublic.pricingVersion;
  const saasPlans = normalizedPublic.saasPlans;
  const platformAnnouncements = normalizedPublic.platformAnnouncements;
  const ownerPreferences = prefsSnap?.exists()
    ? (prefsSnap.data() as { preferredTheme?: ThemePreference; preferredLanguage?: Language })
    : undefined;

  const centres: PlatformCentreRecord[] = [];
  const seenEmails = new Set<string>();
  const seenCodes = new Set<string>();
  centresSnap?.forEach((docSnap) => {
    const data = docSnap.data() as PlatformCentreRecord;
    if (!data || !data.email) return;
    const emailLower = data.email.trim().toLowerCase();
    seenEmails.add(emailLower);
    if (data.institutionCode) seenCodes.add(data.institutionCode.trim().toUpperCase());
    centres.push({ ...data, id: docSnap.id });
  });

  // Also surface any institution present only in publicCentres mirror (e.g. registered before upgrade)
  for (const cc of publicMirrorList) {
    const em = (cc.email || '').trim().toLowerCase();
    const cd = (cc.institutionCode || '').trim().toUpperCase();
    if (em && seenEmails.has(em)) continue;
    if (cd && seenCodes.has(cd)) continue;
    const today = getSriLankaTodayIso();
    centres.push({
      id: em ? centreDocKeyForEmail(em) : `cloud-${(cc.institutionCode || cc.ownerUid).replace(/[^a-zA-Z0-9_-]/g, '')}`,
      ownerUid: cc.ownerUid,
      institutionCode: cc.institutionCode,
      name: cc.name,
      ownerName: cc.ownerName || cc.email,
      email: cc.email,
      phone: cc.phone || '',
      whatsapp: cc.whatsapp || '',
      province: cc.province || 'Western',
      district: cc.district || '',
      planId: cc.planId || 'plan-welcome',
      billingCycle: cc.billingCycle || 'monthly',
      status: cc.status || 'pending',
      studentsCount: 0,
      teachersCount: 0,
      branchesCount: 1,
      monthlyFee: 0,
      renewalDate: cc.renewalDate || cc.joinedDate || today,
      storageUsedGb: 0,
      smsUsed: 0,
      joinedDate: cc.joinedDate || today,
    });
    if (em) seenEmails.add(em);
    if (cd) seenCodes.add(cd);
  }

  // Fallback scan of /users so institutions registered before platformCentres sync are still visible
  usersSnap?.forEach((docSnap) => {
    const data = docSnap.data() as {
      ownerUid?: string;
      email?: string;
      displayName?: string;
      settings?: {
        name?: string;
        email?: string;
        phone?: string;
        province?: string;
        district?: string;
        institutionCode?: string;
      };
      createdAt?: { toDate?: () => Date };
    };
    const em = String(data?.settings?.email || data?.email || '').trim().toLowerCase();
    if (!em || em === 'savin@owner.com') return;
    if (seenEmails.has(em)) return;
    const code = String(data?.settings?.institutionCode || '').trim();
    if (code && seenCodes.has(code.toUpperCase())) return;
    const today = getSriLankaTodayIso();
    const joinedDate =
      typeof data?.createdAt?.toDate === 'function'
        ? data.createdAt.toDate().toISOString().slice(0, 10)
        : today;
    seenEmails.add(em);
    if (code) seenCodes.add(code.toUpperCase());
    centres.push({
      id: centreDocKeyForEmail(em),
      ownerUid: data?.ownerUid || docSnap.id,
      institutionCode: code || makeInstCode(data?.settings?.name || em),
      name: String(data?.settings?.name || data?.displayName || em).trim(),
      ownerName: String(data?.displayName || em).trim(),
      email: em,
      phone: String(data?.settings?.phone || '').trim(),
      province: String(data?.settings?.province || 'Western'),
      district: String(data?.settings?.district || '').trim(),
      planId: 'plan-basic',
      billingCycle: 'monthly',
      status: 'pending',
      studentsCount: 0,
      teachersCount: 0,
      branchesCount: 1,
      monthlyFee: 0,
      renewalDate: joinedDate,
      storageUsedGb: 0,
      smsUsed: 0,
      joinedDate,
    });
  });

  centres.sort((a, b) => String(b.joinedDate || '').localeCompare(String(a.joinedDate || '')));

  const subscriptionSubmissions: SubscriptionPaymentSubmission[] = [];
  subsSnap?.forEach((docSnap) => {
    const data = docSnap.data() as SubscriptionPaymentSubmission;
    if (data && data.id) subscriptionSubmissions.push(data);
  });
  subscriptionSubmissions.sort((a, b) => String(b.submittedAt || '').localeCompare(String(a.submittedAt || '')));

  const paymentReminders: PaymentReminder[] = [];
  remSnap?.forEach((docSnap) => {
    const data = docSnap.data() as PaymentReminder;
    if (data && data.id) paymentReminders.push(data);
  });
  paymentReminders.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));

  const auditLogs: AuditLog[] = [];
  auditSnap?.forEach((docSnap) => {
    const data = docSnap.data() as AuditLog;
    if (data && data.id) auditLogs.push(data);
  });
  auditLogs.sort((a, b) => String(b.timestamp || '').localeCompare(String(a.timestamp || '')));

  const rulesMissing = deniedCollections.length > 0;
  let errorMessage: string | undefined;
  if (rulesMissing) {
    const isExpectedAdmin = currentEmail.trim().toLowerCase() === DEFAULT_PLATFORM_SUPPORT.email.toLowerCase();
    if (!activeUser.emailVerified && isExpectedAdmin) {
      errorMessage = `Signed in as ${currentEmail} (UID: ${currentUid}). Add document /admins/${currentUid} in Firebase Console → Firestore and publish the updated firestore.rules on project "eng-lms" to unlock live data forever.`;
    } else if (!activeUser.emailVerified) {
      errorMessage = `Signed in as ${currentEmail || currentUid}, but this email is not verified. Add /admins/${currentUid} in Firestore or sign in as ${DEFAULT_PLATFORM_SUPPORT.email}.`;
    } else if (!isExpectedAdmin) {
      errorMessage = `Signed in as ${currentEmail} — Firestore rules denied [${deniedCollections.join(', ')}]. Sign in as ${DEFAULT_PLATFORM_SUPPORT.email} OR create doc /admins/${currentUid} in Firebase Console.`;
    } else {
      errorMessage = `Signed in as ${currentEmail}, but Firestore denied [${deniedCollections.join(', ')}]. Confirm the updated firestore.rules are published on project "eng-lms" (Database: default).`;
    }
  } else if (firstErrorMsg) {
    errorMessage = firstErrorMsg;
  }

  return {
    billingConfig,
    supportConfig,
    ownerPreferences,
    centres,
    saasPlans,
    platformAnnouncements,
    pricingVersion,
    auditLogs,
    subscriptionSubmissions,
    paymentReminders,
    source: 'firebase-client',
    rulesMissing,
    currentEmail,
    currentUid,
    deniedCollections: rulesMissing ? deniedCollections : undefined,
    errorMessage,
  };
}

export async function addCentreCloud(input: {
  name: string;
  ownerName: string;
  email: string;
  phone?: string;
  province?: string;
  district?: string;
  planId?: string;
  billingCycle?: 'monthly' | 'annual';
  status?: CentreTenant['status'];
}): Promise<AdminPlatformSnapshot> {
  const email = input.email.trim().toLowerCase();
  const key = centreDocKeyForEmail(email);
  const current = await loadAdminPlatformSnapshotCloud();
  const cycle = input.billingCycle === 'annual' ? 'annual' : 'monthly';
  const plan = current.saasPlans.find((p) => p.id === input.planId) || current.saasPlans[0];
  const monthlyFee = plan
    ? cycle === 'annual'
      ? Math.round((plan.yearlyPriceValue || 0) / 12)
      : plan.monthlyPriceValue || 0
    : 0;
  const today = getSriLankaTodayIso();

  const record: PlatformCentreRecord = {
    id: key,
    institutionCode: makeInstCode(input.name),
    name: input.name.trim(),
    ownerName: input.ownerName.trim(),
    email,
    phone: (input.phone || '').trim(),
    province: input.province || 'Western',
    district: (input.district || '').trim(),
    planId: plan?.id || 'plan-basic',
    billingCycle: cycle,
    status: input.status || 'active',
    studentsCount: 0,
    teachersCount: 0,
    branchesCount: 1,
    monthlyFee,
    renewalDate: computeNextRenewalDate(today, cycle, today),
    storageUsedGb: 0,
    smsUsed: 0,
    joinedDate: today,
  };

  await setDoc(doc(firestore, 'platformCentres', key), stripUndefined({ ...record, updatedAt: serverTimestamp() }));
  await syncPublicCentreMirror(record);
  await appendAuditLogCloud({
    actor: auth.currentUser?.email || 'Platform Owner',
    role: 'platform_owner',
    action: 'Added tuition centre',
    target: `${record.name} (${record.institutionCode})`,
  });
  return loadAdminPlatformSnapshotCloud();
}

export async function updateCentreCloud(
  centreId: string,
  patch: Partial<Pick<PlatformCentreRecord, 'status' | 'planId' | 'billingCycle' | 'renewalDate' | 'monthlyFee'>>,
): Promise<AdminPlatformSnapshot> {
  const current = await loadAdminPlatformSnapshotCloud();
  const existing = current.centres.find((c) => c.id === centreId);
  if (!existing) throw new Error('Institution record not found.');

  const nextCycle = patch.billingCycle || existing.billingCycle || 'monthly';
  const nextPlanId = patch.planId || existing.planId;
  const plan = current.saasPlans.find((p) => p.id === nextPlanId);
  const computedFee =
    typeof patch.monthlyFee === 'number'
      ? patch.monthlyFee
      : patch.planId || patch.billingCycle
      ? plan
        ? nextCycle === 'annual'
          ? Math.round((plan.yearlyPriceValue || 0) / 12)
          : plan.monthlyPriceValue || 0
        : existing.monthlyFee
      : existing.monthlyFee;

  const updated: PlatformCentreRecord = {
    ...existing,
    ...patch,
    planId: nextPlanId,
    billingCycle: nextCycle,
    monthlyFee: computedFee,
  };

  await setDoc(
    doc(firestore, 'platformCentres', existing.id),
    stripUndefined({ ...updated, updatedAt: serverTimestamp() }),
    { merge: true },
  );
  await syncPublicCentreMirror(updated);
  await appendAuditLogCloud({
    actor: auth.currentUser?.email || 'Platform Owner',
    role: 'platform_owner',
    action: patch.status ? `Updated centre status to ${patch.status}` : patch.renewalDate ? `Updated due date to ${patch.renewalDate}` : 'Updated centre subscription',
    target: updated.name,
  });
  return loadAdminPlatformSnapshotCloud();
}

export interface CentreDeletionPreview {
  centreId: string;
  name: string;
  institutionCode: string;
  email: string;
  ownerUids: string[];
  studentsCount: number;
  teachersCount: number;
  classesCount: number;
  attendanceCount: number;
  paymentsCount: number;
  staffLoginsCount: number;
  slicesCount: number;
  submissionsCount: number;
  remindersCount: number;
}

export interface CentreDeletionSummary {
  deletedStudents: number;
  deletedStaffLogins: number;
  deletedStaffIndexes: number;
  deletedStaffBindings: number;
  deletedSecurityLogs: number;
  deletedSlices: number;
  deletedUsers: number;
  deletedSubmissions: number;
  deletedReminders: number;
}

async function resolveCentreOwnerUids(
  existing: PlatformCentreRecord | undefined,
  centreId: string,
): Promise<string[]> {
  const uids = new Set<string>();
  const add = (val: unknown) => {
    const clean = typeof val === 'string' ? val.trim() : '';
    if (clean && !clean.startsWith('demo-') && !clean.startsWith('cloud-')) {
      uids.add(clean);
    }
  };
  if (existing?.ownerUid) add(existing.ownerUid);

  const emailLower = (existing?.email || '').trim().toLowerCase();
  const codeUpper = (existing?.institutionCode || '').trim().toUpperCase();

  if (existing?.email) {
    const pubByEmail = await getDoc(doc(firestore, 'publicCentres', toFirestoreDocId(existing.email))).catch(() => null);
    if (pubByEmail?.exists()) add((pubByEmail.data() as { ownerUid?: string }).ownerUid);
  }
  if (existing?.institutionCode) {
    const pubByCode = await getDoc(doc(firestore, 'publicCentres', toFirestoreDocId(existing.institutionCode))).catch(() => null);
    if (pubByCode?.exists()) add((pubByCode.data() as { ownerUid?: string }).ownerUid);
  }

  // Fallback scan of users docs in case platformCentres record had a missing ownerUid
  if (emailLower || codeUpper) {
    try {
      const usersSnap = await getDocs(query(collection(firestore, 'users'), limit(500)));
      usersSnap.forEach((docSnap) => {
        const data = docSnap.data() as {
          ownerUid?: string;
          email?: string;
          settings?: { email?: string; institutionCode?: string };
        };
        const uEmail = String(data?.settings?.email || data?.email || '').trim().toLowerCase();
        const uCode = String(data?.settings?.institutionCode || '').trim().toUpperCase();
        if ((emailLower && uEmail === emailLower) || (codeUpper && uCode === codeUpper)) {
          add(data.ownerUid || docSnap.id);
        }
      });
    } catch {
      // Non-fatal if list scan fails
    }
  }

  // Also inspect platformCentres doc directly if snapshot missed it
  if (uids.size === 0) {
    const directCentre = await getDoc(doc(firestore, 'platformCentres', centreId)).catch(() => null);
    if (directCentre?.exists()) {
      add((directCentre.data() as { ownerUid?: string }).ownerUid);
    }
  }

  return Array.from(uids);
}

async function deleteSubcollectionDocs(
  colRef: ReturnType<typeof collection>,
): Promise<number> {
  let totalDeleted = 0;
  for (let round = 0; round < 20; round++) {
    const snap = await getDocs(query(colRef, limit(200)));
    if (snap.empty) break;
    await Promise.all(snap.docs.map((d) => deleteDoc(d.ref)));
    totalDeleted += snap.size;
    if (snap.size < 200) break;
  }
  return totalDeleted;
}

export async function getCentreDeletionPreviewCloud(centreId: string): Promise<CentreDeletionPreview> {
  const current = await loadAdminPlatformSnapshotCloud();
  const existing = current.centres.find((c) => c.id === centreId);
  const ownerUids = await resolveCentreOwnerUids(existing, centreId);
  const emailLower = (existing?.email || '').trim().toLowerCase();

  let studentsCount = 0;
  let teachersCount = 0;
  let classesCount = 0;
  let attendanceCount = 0;
  let paymentsCount = 0;
  let staffLoginsCount = 0;
  let slicesCount = 0;

  for (const uid of ownerUids) {
    const [slicesSnap, staffSnap] = await Promise.all([
      getDocs(query(collection(firestore, 'users', uid, 'slices'), limit(50))).catch(() => null),
      getDocs(query(collection(firestore, 'users', uid, 'staffLogins'), limit(500))).catch(() => null),
    ]);
    if (slicesSnap) {
      slicesCount += slicesSnap.size;
      slicesSnap.forEach((d) => {
        const items = (d.data() as { items?: unknown[] }).items;
        const count = Array.isArray(items) ? items.length : 0;
        if (d.id === 'students') studentsCount += count;
        else if (d.id === 'teachers') teachersCount += count;
        else if (d.id === 'classes') classesCount += count;
        else if (d.id === 'attendance') attendanceCount += count;
        else if (d.id === 'payments') paymentsCount += count;
      });
    }
    if (staffSnap) staffLoginsCount += staffSnap.size;
  }

  const matchingSubs = current.subscriptionSubmissions.filter(
    (s) => s.centreId === centreId || (emailLower && s.ownerEmail.trim().toLowerCase() === emailLower),
  );
  const matchingRems = current.paymentReminders.filter(
    (r) =>
      r.centreId === centreId ||
      (emailLower && String((r as PaymentReminder & { ownerEmail?: string }).ownerEmail || '').trim().toLowerCase() === emailLower),
  );

  return {
    centreId,
    name: existing?.name || centreId,
    institutionCode: existing?.institutionCode || '',
    email: existing?.email || '',
    ownerUids,
    studentsCount,
    teachersCount,
    classesCount,
    attendanceCount,
    paymentsCount,
    staffLoginsCount,
    slicesCount,
    submissionsCount: matchingSubs.length,
    remindersCount: matchingRems.length,
  };
}

export async function deleteCentreCloud(
  centreId: string,
): Promise<{ snapshot: AdminPlatformSnapshot; summary: CentreDeletionSummary }> {
  const current = await loadAdminPlatformSnapshotCloud();
  const existing = current.centres.find((c) => c.id === centreId);
  const ownerUids = await resolveCentreOwnerUids(existing, centreId);
  const emailLower = (existing?.email || '').trim().toLowerCase();

  const summary: CentreDeletionSummary = {
    deletedStudents: 0,
    deletedStaffLogins: 0,
    deletedStaffIndexes: 0,
    deletedStaffBindings: 0,
    deletedSecurityLogs: 0,
    deletedSlices: 0,
    deletedUsers: 0,
    deletedSubmissions: 0,
    deletedReminders: 0,
  };

  let rulesBlocked = false;
  const recordErr = (err: unknown) => {
    const code = (err as { code?: string })?.code ?? '';
    if (code === 'permission-denied' || /insufficient permissions/i.test(String((err as Error)?.message || ''))) {
      rulesBlocked = true;
    }
  };

  // 1. Delete all tenant workspace data: staff logins, bindings, lookup indexes, security logs, all slices (students/classes/attendance/payments/etc.), and root user doc
  for (const uid of ownerUids) {
    // 1a. Staff logins + staffUsers + staffIndex
    try {
      for (let round = 0; round < 10; round++) {
        const staffSnap = await getDocs(query(collection(firestore, 'users', uid, 'staffLogins'), limit(200)));
        if (staffSnap.empty) break;
        for (const docSnap of staffSnap.docs) {
          const acc = docSnap.data() as {
            authUid?: string;
            username?: string;
            institutionCode?: string;
          };
          if (acc.authUid) {
            await deleteDoc(doc(firestore, 'staffUsers', acc.authUid))
              .then(() => { summary.deletedStaffBindings += 1; })
              .catch(recordErr);
          }
          const uname = (acc.username || '').trim().toLowerCase();
          if (uname) {
            const code = (acc.institutionCode || existing?.institutionCode || '').trim().toLowerCase();
            if (code) {
              const scopedKey = toFirestoreDocId(`${code}__${uname}`);
              await deleteDoc(doc(firestore, 'staffIndex', scopedKey))
                .then(() => { summary.deletedStaffIndexes += 1; })
                .catch(recordErr);
            }
            const bareKey = toFirestoreDocId(uname);
            // Only remove bare username index if it actually points to this deleted institution
            const bareSnap = await getDoc(doc(firestore, 'staffIndex', bareKey)).catch(() => null);
            if (bareSnap?.exists() && (bareSnap.data() as { ownerUid?: string }).ownerUid === uid) {
              await deleteDoc(doc(firestore, 'staffIndex', bareKey))
                .then(() => { summary.deletedStaffIndexes += 1; })
                .catch(recordErr);
            }
          }
          await deleteDoc(docSnap.ref)
            .then(() => { summary.deletedStaffLogins += 1; })
            .catch(recordErr);
        }
        if (staffSnap.size < 200) break;
      }
    } catch (err) {
      recordErr(err);
    }

    // 1b. Staff security logs
    try {
      summary.deletedSecurityLogs += await deleteSubcollectionDocs(
        collection(firestore, 'users', uid, 'staffSecurityLogs'),
      );
    } catch (err) {
      recordErr(err);
    }

    // 1c. All workspace slices (students, classes, teachers, attendance, payments, invoices, branches, cashHandovers, etc.)
    try {
      const slicesSnap = await getDocs(query(collection(firestore, 'users', uid, 'slices'), limit(50)));
      for (const sliceDoc of slicesSnap.docs) {
        if (sliceDoc.id === 'students') {
          const items = (sliceDoc.data() as { items?: unknown[] }).items;
          if (Array.isArray(items)) summary.deletedStudents += items.length;
        }
        await deleteDoc(sliceDoc.ref)
          .then(() => { summary.deletedSlices += 1; })
          .catch(recordErr);
      }
    } catch (err) {
      recordErr(err);
    }

    // 1d. Root workspace doc
    await deleteDoc(doc(firestore, 'users', uid))
      .then(() => { summary.deletedUsers += 1; })
      .catch(recordErr);
  }

  // 2. Subscription submissions + receipt blobs
  const matchingSubs = current.subscriptionSubmissions.filter(
    (s) => s.centreId === centreId || (emailLower && s.ownerEmail.trim().toLowerCase() === emailLower),
  );
  await Promise.all(
    matchingSubs.map(async (sub) => {
      await deleteDoc(doc(firestore, 'subscriptionReceiptBlobs', toFirestoreDocId(sub.id))).catch(recordErr);
      await deleteDoc(doc(firestore, 'subscriptionSubmissions', sub.id))
        .then(() => { summary.deletedSubmissions += 1; })
        .catch(recordErr);
    }),
  );

  // 3. Payment reminders
  const matchingRems = current.paymentReminders.filter(
    (r) =>
      r.centreId === centreId ||
      (emailLower && String((r as PaymentReminder & { ownerEmail?: string }).ownerEmail || '').trim().toLowerCase() === emailLower),
  );
  await Promise.all(
    matchingRems.map((rem) =>
      deleteDoc(doc(firestore, 'paymentReminders', rem.id))
        .then(() => { summary.deletedReminders += 1; })
        .catch(recordErr),
    ),
  );

  // 4. Platform & public centre records
  if (rulesBlocked) {
    throw new Error(
      'Some institution data could not be deleted due to Firestore permissions. Publish the updated firestore.rules in Firebase Console and try again.',
    );
  }

  await deleteDoc(doc(firestore, 'platformCentres', centreId)).catch(() => {});
  if (existing?.email) {
    await deleteDoc(doc(firestore, 'publicCentres', toFirestoreDocId(existing.email))).catch(() => {});
  }
  if (existing?.institutionCode) {
    await deleteDoc(doc(firestore, 'publicCentres', toFirestoreDocId(existing.institutionCode))).catch(() => {});
  }

  await appendAuditLogCloud({
    actor: auth.currentUser?.email || 'Platform Owner',
    role: 'platform_owner',
    action: 'Permanently deleted tuition centre & all data',
    target: `${existing?.name || centreId} (${summary.deletedStudents} students, ${summary.deletedStaffLogins} staff logins, ${summary.deletedSlices} data slices, ${summary.deletedSubmissions} receipts)`,
  });

  const snapshot = await loadAdminPlatformSnapshotCloud();
  return { snapshot, summary };
}

export async function updateBillingConfigCloud(patch: Partial<PlatformBillingConfig>): Promise<AdminPlatformSnapshot> {
  const current = await loadAdminPlatformSnapshotCloud();
  const merged = normalizeBillingConfig({ ...current.billingConfig, ...patch });
  await setDoc(
    doc(firestore, 'platformConfig', 'billing'),
    stripUndefined({ ...merged, updatedAt: serverTimestamp() }),
  );
  await savePublicConfigDoc({
    billingToggles: {
      monthlySubscriptionsEnabled: merged.monthlySubscriptionsEnabled,
      annualSubscriptionsEnabled: merged.annualSubscriptionsEnabled,
    },
    supportConfig: current.supportConfig,
    saasPlans: current.saasPlans,
    platformAnnouncements: current.platformAnnouncements,
    pricingVersion: current.pricingVersion,
  });
  await appendAuditLogCloud({
    actor: auth.currentUser?.email || 'Platform Owner',
    role: 'platform_owner',
    action: 'Updated billing & grace policy',
    target: `Restrict Day ${merged.restrictAfterDays} / Suspend Day ${merged.suspendAfterDays}`,
  });
  return loadAdminPlatformSnapshotCloud();
}

export async function updateSupportConfigCloud(supportConfig: PlatformSupportConfig): Promise<AdminPlatformSnapshot> {
  const current = await loadAdminPlatformSnapshotCloud();
  const normalized = normalizeSupportConfig(supportConfig);
  await savePublicConfigDoc({
    billingToggles: {
      monthlySubscriptionsEnabled: current.billingConfig.monthlySubscriptionsEnabled,
      annualSubscriptionsEnabled: current.billingConfig.annualSubscriptionsEnabled,
    },
    supportConfig: normalized,
    saasPlans: current.saasPlans,
    platformAnnouncements: current.platformAnnouncements,
    pricingVersion: current.pricingVersion,
  });
  await appendAuditLogCloud({
    actor: auth.currentUser?.email || 'Platform Owner',
    role: 'platform_owner',
    action: 'Updated hold screen contact details',
    target: normalized.phone,
  });
  return loadAdminPlatformSnapshotCloud();
}

export async function saveOwnerPreferencesCloud(prefs: {
  preferredTheme?: ThemePreference;
  preferredLanguage?: Language;
}): Promise<void> {
  await setDoc(
    doc(firestore, 'platformConfig', 'preferences'),
    stripUndefined({ ...prefs, updatedAt: serverTimestamp() }),
    { merge: true },
  ).catch(() => {});
}

export async function addSaasPlanCloud(input: {
  name: string;
  audience: string;
  monthlyPriceValue: number;
  yearlyPriceValue: number;
  studentLimit: number;
  classLimit?: number;
  branchLimit: number;
  teacherLimit: number;
  storageGb?: number;
  smsAllowance?: number;
  highlighted?: boolean;
  active?: boolean;
  features?: string[];
  isTrial?: boolean;
  trialDays?: number;
  monthlyEnabled?: boolean;
  annualEnabled?: boolean;
}): Promise<AdminPlatformSnapshot> {
  const current = await loadAdminPlatformSnapshotCloud();
  const monthlyVal = Math.max(0, input.monthlyPriceValue);
  const yearlyVal = Math.max(0, input.yearlyPriceValue);
  const isTrial = Boolean(input.isTrial);
  const classLimitVal =
    typeof input.classLimit === 'number' && Number.isFinite(input.classLimit) && input.classLimit > 0
      ? Math.max(1, Math.round(input.classLimit))
      : undefined;
  const customFeatures = Array.isArray(input.features)
    ? input.features.map((f) => f.trim()).filter(Boolean)
    : [];
  const defaultFeatures = [
    `Up to ${Math.max(1, input.studentLimit)} students`,
    classLimitVal
      ? `${classLimitVal} class${classLimitVal === 1 ? '' : 'es'}, ${Math.max(1, input.teacherLimit)} teacher(s) & ${Math.max(1, input.branchLimit)} branch(es)`
      : `Up to ${Math.max(1, input.teacherLimit)} teachers & ${Math.max(1, input.branchLimit)} branch(es)`,
  ];
  const plan: SaasPlan = {
    id: `plan-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    name: input.name.trim(),
    audience: input.audience.trim() || 'Tuition Institutes',
    monthlyPriceValue: monthlyVal,
    yearlyPriceValue: yearlyVal,
    monthlyPriceLabel: monthlyVal === 0 ? (isTrial ? 'Free · 1 Month' : 'Free') : `${formatLkr(monthlyVal)} / mo`,
    yearlyPriceLabel: yearlyVal === 0 ? (isTrial ? 'Free Trial' : 'Free') : `${formatLkr(yearlyVal)} / yr`,
    monthlyEnabled: input.monthlyEnabled !== false,
    annualEnabled: isTrial ? false : input.annualEnabled !== false,
    active: input.active !== false,
    highlighted: Boolean(input.highlighted),
    isTrial,
    trialDays: typeof input.trialDays === 'number' ? Math.max(1, Math.round(input.trialDays)) : isTrial ? 30 : 14,
    studentLimit: Math.max(1, input.studentLimit),
    ...(classLimitVal ? { classLimit: classLimitVal } : {}),
    teacherLimit: Math.max(1, input.teacherLimit),
    branchLimit: Math.max(1, input.branchLimit),
    storageGb: typeof input.storageGb === 'number' && Number.isFinite(input.storageGb) ? Math.max(1, input.storageGb) : isTrial ? 1 : 25,
    smsAllowance: typeof input.smsAllowance === 'number' && Number.isFinite(input.smsAllowance) ? Math.max(0, Math.round(input.smsAllowance)) : isTrial ? 50 : 1000,
    features: customFeatures.length > 0 ? customFeatures : defaultFeatures,
  };
  const nextPlans = [...current.saasPlans, plan];
  await savePublicConfigDoc({
    billingToggles: {
      monthlySubscriptionsEnabled: current.billingConfig.monthlySubscriptionsEnabled,
      annualSubscriptionsEnabled: current.billingConfig.annualSubscriptionsEnabled,
    },
    supportConfig: current.supportConfig,
    saasPlans: nextPlans,
    platformAnnouncements: current.platformAnnouncements,
    pricingVersion: 2,
  });
  await appendAuditLogCloud({
    actor: auth.currentUser?.email || 'Platform Owner',
    role: 'platform_owner',
    action: 'Created subscription plan',
    target: plan.name,
  });
  return loadAdminPlatformSnapshotCloud();
}

export async function updateSaasPlanCloud(planId: string, patch: Partial<SaasPlan>): Promise<AdminPlatformSnapshot> {
  const current = await loadAdminPlatformSnapshotCloud();
  const nextPlans = current.saasPlans.map((p) => {
    if (p.id !== planId) return p;
    const merged: SaasPlan = { ...p, ...patch };
    const monthlyVal = Math.max(0, merged.monthlyPriceValue || 0);
    const yearlyVal = Math.max(0, merged.yearlyPriceValue || 0);
    const isTrial = Boolean(merged.isTrial);
    const cleanFeatures = Array.isArray(merged.features)
      ? merged.features.map((f) => String(f).trim()).filter(Boolean)
      : p.features;
    return {
      ...merged,
      name: (merged.name || p.name).trim() || p.name,
      audience: typeof merged.audience === 'string' ? merged.audience.trim() : p.audience,
      monthlyPriceValue: monthlyVal,
      yearlyPriceValue: yearlyVal,
      monthlyPriceLabel: monthlyVal === 0 ? (isTrial ? 'Free · 1 Month' : 'Free') : `${formatLkr(monthlyVal)} / mo`,
      yearlyPriceLabel: yearlyVal === 0 ? (isTrial ? 'Free Trial' : 'Free') : `${formatLkr(yearlyVal)} / yr`,
      isTrial,
      features: cleanFeatures,
    };
  });
  await savePublicConfigDoc({
    billingToggles: {
      monthlySubscriptionsEnabled: current.billingConfig.monthlySubscriptionsEnabled,
      annualSubscriptionsEnabled: current.billingConfig.annualSubscriptionsEnabled,
    },
    supportConfig: current.supportConfig,
    saasPlans: nextPlans,
    platformAnnouncements: current.platformAnnouncements,
    pricingVersion: 2,
  });
  await appendAuditLogCloud({
    actor: auth.currentUser?.email || 'Platform Owner',
    role: 'platform_owner',
    action: 'Updated subscription plan',
    target: planId,
  });
  return loadAdminPlatformSnapshotCloud();
}

export async function resetSaasPlansToDefaultsCloud(): Promise<AdminPlatformSnapshot> {
  const current = await loadAdminPlatformSnapshotCloud();
  await savePublicConfigDoc({
    billingToggles: {
      monthlySubscriptionsEnabled: current.billingConfig.monthlySubscriptionsEnabled,
      annualSubscriptionsEnabled: current.billingConfig.annualSubscriptionsEnabled,
    },
    supportConfig: current.supportConfig,
    saasPlans: DEFAULT_SAAS_PLANS,
    platformAnnouncements: current.platformAnnouncements,
    pricingVersion: 2,
  });
  await appendAuditLogCloud({
    actor: auth.currentUser?.email || 'Platform Owner',
    role: 'platform_owner',
    action: 'Applied recommended pricing plans',
    target: `${DEFAULT_SAAS_PLANS.length} plans (Welcome + affordable tiers)`,
  });
  return loadAdminPlatformSnapshotCloud();
}

export async function deleteSaasPlanCloud(planId: string): Promise<AdminPlatformSnapshot> {
  const current = await loadAdminPlatformSnapshotCloud();
  const nextPlans = current.saasPlans.filter((p) => p.id !== planId);
  await savePublicConfigDoc({
    billingToggles: {
      monthlySubscriptionsEnabled: current.billingConfig.monthlySubscriptionsEnabled,
      annualSubscriptionsEnabled: current.billingConfig.annualSubscriptionsEnabled,
    },
    supportConfig: current.supportConfig,
    saasPlans: nextPlans.length > 0 ? nextPlans : DEFAULT_SAAS_PLANS,
    platformAnnouncements: current.platformAnnouncements,
    pricingVersion: 2,
  });
  await appendAuditLogCloud({
    actor: auth.currentUser?.email || 'Platform Owner',
    role: 'platform_owner',
    action: 'Removed subscription plan',
    target: planId,
  });
  return loadAdminPlatformSnapshotCloud();
}

export async function addAnnouncementCloud(title: string, body: string): Promise<AdminPlatformSnapshot> {
  const current = await loadAdminPlatformSnapshotCloud();
  const next: PlatformAnnouncement = {
    id: `ann-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    title: title.trim(),
    body: body.trim(),
    audience: 'All Institutes',
    date: getSriLankaTodayIso(),
  };
  await savePublicConfigDoc({
    billingToggles: {
      monthlySubscriptionsEnabled: current.billingConfig.monthlySubscriptionsEnabled,
      annualSubscriptionsEnabled: current.billingConfig.annualSubscriptionsEnabled,
    },
    supportConfig: current.supportConfig,
    saasPlans: current.saasPlans,
    platformAnnouncements: [next, ...current.platformAnnouncements],
    pricingVersion: current.pricingVersion,
  });
  return loadAdminPlatformSnapshotCloud();
}

export async function deleteAnnouncementCloud(id: string): Promise<AdminPlatformSnapshot> {
  const current = await loadAdminPlatformSnapshotCloud();
  await savePublicConfigDoc({
    billingToggles: {
      monthlySubscriptionsEnabled: current.billingConfig.monthlySubscriptionsEnabled,
      annualSubscriptionsEnabled: current.billingConfig.annualSubscriptionsEnabled,
    },
    supportConfig: current.supportConfig,
    saasPlans: current.saasPlans,
    platformAnnouncements: current.platformAnnouncements.filter((a) => a.id !== id),
    pricingVersion: current.pricingVersion,
  });
  return loadAdminPlatformSnapshotCloud();
}

export async function sendPlatformReminderCloud(params: {
  centreId: string;
  title: string;
  message: string;
  dueDate: string;
}): Promise<AdminPlatformSnapshot> {
  const current = await loadAdminPlatformSnapshotCloud();
  const centre = current.centres.find((c) => c.id === params.centreId);
  if (!centre) throw new Error('Institution not found.');
  const id = `rem-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  await setDoc(
    doc(firestore, 'paymentReminders', id),
    stripUndefined({
      id,
      centreId: centre.id,
      ownerEmail: centre.email.trim().toLowerCase(),
      ownerUid: centre.ownerUid || '',
      title: params.title.trim() || 'Monthly Payment Reminder',
      message: params.message.trim(),
      dueDate: params.dueDate || centre.renewalDate,
      createdBy: 'platform',
      createdAt: new Date().toISOString(),
    }),
  );
  await appendAuditLogCloud({
    actor: auth.currentUser?.email || 'Platform Owner',
    role: 'platform_owner',
    action: 'Sent payment reminder',
    target: centre.name,
  });
  return loadAdminPlatformSnapshotCloud();
}

export async function reviewSubmissionCloud(params: {
  submissionId: string;
  action: 'approve' | 'reject';
  rejectionReason?: string;
}): Promise<AdminPlatformSnapshot> {
  const current = await loadAdminPlatformSnapshotCloud();
  const sub = current.subscriptionSubmissions.find((s) => s.id === params.submissionId);
  if (!sub) throw new Error('Payment submission not found.');

  const nowIso = new Date().toISOString();
  const reviewer = auth.currentUser?.email || 'Platform Owner';

  if (params.action === 'approve') {
    const centre = current.centres.find(
      (c) => c.id === sub.centreId || c.email.trim().toLowerCase() === sub.ownerEmail.trim().toLowerCase(),
    );
    const nextRenewal = computeNextRenewalDate(centre?.renewalDate, sub.billingCycle || 'monthly');
    await updateDoc(doc(firestore, 'subscriptionSubmissions', sub.id), {
      status: 'approved',
      reviewedAt: nowIso,
      reviewedBy: reviewer,
      approvedRenewalDate: nextRenewal,
    });
    if (centre) {
      const updatedCentre: PlatformCentreRecord = {
        ...centre,
        status: 'active',
        renewalDate: nextRenewal,
      };
      await setDoc(
        doc(firestore, 'platformCentres', centre.id),
        stripUndefined({ ...updatedCentre, updatedAt: serverTimestamp() }),
        { merge: true },
      );
      await syncPublicCentreMirror(updatedCentre);
    }
    // Auto-clear stale unacknowledged payment/rejection reminders once payment is approved
    try {
      const ownerEmailLower = sub.ownerEmail.trim().toLowerCase();
      const remQuery = query(
        collection(firestore, 'paymentReminders'),
        where('ownerEmail', '==', ownerEmailLower),
        limit(100),
      );
      const remSnap = await getDocs(remQuery);
      const ackPromises: Promise<void>[] = [];
      remSnap.forEach((docSnap) => {
        const data = docSnap.data() as PaymentReminder;
        if (!data.acknowledgedAt && (data.createdBy === 'platform' || String(data.createdAt || '') <= nowIso)) {
          ackPromises.push(updateDoc(doc(firestore, 'paymentReminders', docSnap.id), { acknowledgedAt: nowIso }));
        }
      });
      await Promise.allSettled(ackPromises);
    } catch {
      // Non-fatal if reminder auto-clear fails
    }
    await appendAuditLogCloud({
      actor: reviewer,
      role: 'platform_owner',
      action: 'Approved payment receipt',
      target: `${sub.institutionName} (Extended to ${nextRenewal})`,
    });
  } else {
    const reason = (params.rejectionReason || 'Receipt could not be verified.').trim();
    await updateDoc(doc(firestore, 'subscriptionSubmissions', sub.id), {
      status: 'rejected',
      reviewedAt: nowIso,
      reviewedBy: reviewer,
      rejectionReason: reason,
    });
    const remId = `rem-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    await setDoc(
      doc(firestore, 'paymentReminders', remId),
      stripUndefined({
        id: remId,
        centreId: sub.centreId,
        ownerEmail: sub.ownerEmail.trim().toLowerCase(),
        title: `Receipt Rejected (${sub.referenceNo})`,
        message: `Your uploaded payment receipt was rejected: ${reason}. Please re-upload a clear receipt.`,
        dueDate: getSriLankaTodayIso(),
        createdBy: 'platform',
        createdAt: nowIso,
      }),
    );
    await appendAuditLogCloud({
      actor: reviewer,
      role: 'platform_owner',
      action: 'Rejected payment receipt',
      target: `${sub.institutionName} (${sub.referenceNo})`,
    });
  }

  return loadAdminPlatformSnapshotCloud();
}

export async function getReceiptBlobCloud(submissionId: string): Promise<{
  dataUrl: string;
  mimeType: string;
  fileName: string;
} | null> {
  const snap = await getDoc(doc(firestore, 'subscriptionReceiptBlobs', toFirestoreDocId(submissionId)));
  if (!snap.exists()) return null;
  const data = snap.data() as { dataUrl?: string; mimeType?: string; fileName?: string };
  if (!data.dataUrl || !data.mimeType) return null;
  return {
    dataUrl: data.dataUrl,
    mimeType: data.mimeType,
    fileName: data.fileName || 'receipt',
  };
}

// --- Institution Owner Billing Operations ---

export async function loadOwnerBillingCloud(params: {
  institutionName?: string;
  institutionCode?: string;
}): Promise<OwnerBillingOverview | null> {
  const user = auth.currentUser;
  if (!user || !user.email) return null;
  const emailLower = user.email.trim().toLowerCase();
  const key = centreDocKeyForEmail(emailLower);

  const [pubCfg, billingSnap, centreSnap, subsSnap, remSnap] = await Promise.all([
    loadPublicPlatformCloud(),
    getDoc(doc(firestore, 'platformConfig', 'billing')).catch(() => null),
    getDoc(doc(firestore, 'platformCentres', key)).catch(() => null),
    getDocs(query(collection(firestore, 'subscriptionSubmissions'), where('ownerEmail', '==', emailLower), limit(100))).catch(() => null),
    getDocs(query(collection(firestore, 'paymentReminders'), where('ownerEmail', '==', emailLower), limit(100))).catch(() => null),
  ]);

  const rawBilling = billingSnap?.exists() ? (billingSnap.data() as Partial<PlatformBillingConfig>) : null;
  const billingConfig = normalizeBillingConfig({
    ...(rawBilling || {}),
    monthlySubscriptionsEnabled:
      rawBilling?.monthlySubscriptionsEnabled ?? pubCfg?.billingToggles.monthlySubscriptionsEnabled ?? true,
    annualSubscriptionsEnabled:
      rawBilling?.annualSubscriptionsEnabled ?? pubCfg?.billingToggles.annualSubscriptionsEnabled ?? true,
  });
  const supportConfig = pubCfg?.supportConfig || DEFAULT_PLATFORM_SUPPORT;
  const plans = pubCfg?.saasPlans || DEFAULT_SAAS_PLANS;

  let centre: PlatformCentreRecord | undefined;
  if (centreSnap?.exists()) {
    centre = { ...(centreSnap.data() as PlatformCentreRecord), id: centreSnap.id };
  } else {
    // Check publicCentres fallback
    const pubCentreSnap = await getDoc(doc(firestore, 'publicCentres', key)).catch(() => null);
    if (pubCentreSnap?.exists()) {
      const pc = pubCentreSnap.data() as PublicCentreRecord;
      const today = getSriLankaTodayIso();
      centre = {
        id: key,
        ownerUid: pc.ownerUid || user.uid,
        institutionCode: pc.institutionCode || params.institutionCode || '',
        name: pc.name || params.institutionName || 'MyClass Institute',
        ownerName: pc.ownerName || user.displayName || emailLower,
        email: emailLower,
        phone: pc.phone || '',
        province: pc.province || 'Western',
        district: pc.district || '',
        planId: pc.planId || 'plan-basic',
        billingCycle: pc.billingCycle || 'monthly',
        status: pc.status || 'pending',
        studentsCount: 0,
        teachersCount: 0,
        branchesCount: 1,
        monthlyFee: plans.find((p) => p.id === pc.planId)?.monthlyPriceValue || plans[0]?.monthlyPriceValue || 0,
        renewalDate: pc.renewalDate || pc.joinedDate || today,
        storageUsedGb: 0,
        smsUsed: 0,
        joinedDate: pc.joinedDate || today,
      };
    }
  }

  const plan = centre ? plans.find((p) => p.id === centre?.planId) : plans[0];
  const expectedAmount = centre
    ? centre.billingCycle === 'annual'
      ? plan?.yearlyPriceValue || centre.monthlyFee * 12
      : centre.monthlyFee || plan?.monthlyPriceValue || 0
    : plan?.monthlyPriceValue || 0;

  const evaluation = evaluateInstitutionBilling({
    status: centre?.status || 'pending',
    renewalDate: centre?.renewalDate || getSriLankaTodayIso(),
    reminderDaysBefore: centre?.reminderPrefs?.daysBefore ?? billingConfig.reminderDaysBefore,
    restrictAfterDays: billingConfig.restrictAfterDays,
    suspendAfterDays: billingConfig.suspendAfterDays,
  });

  const submissions: SubscriptionPaymentSubmission[] = [];
  subsSnap?.forEach((d) => {
    const item = d.data() as SubscriptionPaymentSubmission;
    if (item && item.id) submissions.push(item);
  });
  submissions.sort((a, b) => String(b.submittedAt || '').localeCompare(String(a.submittedAt || '')));

  const reminders: PaymentReminder[] = [];
  remSnap?.forEach((d) => {
    const item = d.data() as PaymentReminder;
    if (item && item.id) reminders.push(item);
  });
  reminders.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));

  return {
    found: Boolean(centre),
    centre,
    planName: plan?.name || 'Standard Plan',
    expectedAmount,
    evaluation,
    billingConfig,
    supportConfig,
    submissions,
    reminders,
    pendingSubmissionCount: submissions.filter((s) => s.status === 'pending').length,
  };
}

export async function submitPaymentReceiptCloud(params: {
  institutionName?: string;
  institutionCode?: string;
  amount: number;
  billingMonth: string;
  paymentDate: string;
  method: SubscriptionPaymentSubmission['method'];
  referenceNo: string;
  note?: string;
  receiptDataUrl: string;
  receiptFileName: string;
  receiptMimeType: string;
  receiptSizeBytes: number;
}): Promise<OwnerBillingOverview | null> {
  const user = auth.currentUser;
  if (!user || !user.email) throw new Error('Please sign in to upload a payment receipt.');
  const emailLower = user.email.trim().toLowerCase();
  const key = centreDocKeyForEmail(emailLower);

  // Ensure a platformCentres record exists for this owner if not already registered
  const existingCentreSnap = await getDoc(doc(firestore, 'platformCentres', key)).catch(() => null);
  let centreName = params.institutionName || 'MyClass Institute';
  let centreCode = params.institutionCode || '';
  let planId = 'plan-basic';
  let billingCycle: 'monthly' | 'annual' = 'monthly';
  if (existingCentreSnap?.exists()) {
    const c = existingCentreSnap.data() as PlatformCentreRecord;
    centreName = c.name || centreName;
    centreCode = c.institutionCode || centreCode;
    planId = c.planId || planId;
    billingCycle = c.billingCycle || billingCycle;
  } else if (user.emailVerified) {
    await registerPlatformCentreCloud({
      ownerUid: user.uid,
      email: emailLower,
      name: centreName,
      ownerName: user.displayName || emailLower,
      institutionCode: centreCode || undefined,
      planId,
      billingCycle,
      status: 'pending',
    });
  }

  const pubCfg = await loadPublicPlatformCloud();
  const planName = (pubCfg?.saasPlans || DEFAULT_SAAS_PLANS).find((p) => p.id === planId)?.name || 'Standard Plan';
  const submissionId = `sub-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const nowIso = new Date().toISOString();

  // Save receipt blob first so the submission never references a missing file
  await setDoc(doc(firestore, 'subscriptionReceiptBlobs', submissionId), {
    submissionId,
    centreId: key,
    ownerUid: user.uid,
    ownerEmail: emailLower,
    fileName: params.receiptFileName,
    mimeType: params.receiptMimeType,
    sizeBytes: params.receiptSizeBytes,
    dataUrl: params.receiptDataUrl,
    uploadedAt: nowIso,
  });

  const submission: SubscriptionPaymentSubmission & { ownerUid: string } = {
    id: submissionId,
    centreId: key,
    ownerUid: user.uid,
    institutionCode: centreCode,
    institutionName: centreName,
    ownerEmail: emailLower,
    planId,
    planName,
    billingCycle,
    billingMonth: params.billingMonth,
    amount: params.amount,
    paymentDate: params.paymentDate,
    method: params.method,
    referenceNo: params.referenceNo.trim(),
    note: params.note?.trim() || undefined,
    receiptFileName: params.receiptFileName,
    receiptMimeType: params.receiptMimeType,
    receiptSizeBytes: params.receiptSizeBytes,
    hasReceipt: true,
    status: 'pending',
    submittedAt: nowIso,
  };

  await setDoc(doc(firestore, 'subscriptionSubmissions', submissionId), stripUndefined(submission));
  return loadOwnerBillingCloud({ institutionName: centreName, institutionCode: centreCode });
}

export async function saveOwnerReminderPrefsCloud(params: {
  enabled: boolean;
  daysBefore: number;
  institutionName?: string;
  institutionCode?: string;
}): Promise<OwnerBillingOverview | null> {
  const user = auth.currentUser;
  if (!user || !user.email) throw new Error('Sign in required.');
  const emailLower = user.email.trim().toLowerCase();
  const key = centreDocKeyForEmail(emailLower);
  const days = Math.max(1, Math.min(30, Math.round(params.daysBefore || 7)));

  await updateDoc(doc(firestore, 'platformCentres', key), {
    reminderPrefs: { enabled: params.enabled, daysBefore: days },
    updatedAt: serverTimestamp(),
  });
  return loadOwnerBillingCloud({ institutionName: params.institutionName, institutionCode: params.institutionCode });
}

export async function addOwnerReminderCloud(params: {
  title: string;
  dueDate: string;
  message?: string;
  institutionName?: string;
  institutionCode?: string;
}): Promise<OwnerBillingOverview | null> {
  const user = auth.currentUser;
  if (!user || !user.email) throw new Error('Sign in required.');
  const emailLower = user.email.trim().toLowerCase();
  const key = centreDocKeyForEmail(emailLower);
  const id = `rem-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  await setDoc(
    doc(firestore, 'paymentReminders', id),
    stripUndefined({
      id,
      centreId: key,
      ownerUid: user.uid,
      ownerEmail: emailLower,
      title: params.title.trim(),
      message: (params.message || '').trim(),
      dueDate: params.dueDate,
      createdBy: 'owner',
      createdAt: new Date().toISOString(),
    }),
  );
  return loadOwnerBillingCloud({ institutionName: params.institutionName, institutionCode: params.institutionCode });
}

export async function acknowledgeOwnerReminderCloud(params: {
  reminderId: string;
  institutionName?: string;
  institutionCode?: string;
}): Promise<OwnerBillingOverview | null> {
  await updateDoc(doc(firestore, 'paymentReminders', toFirestoreDocId(params.reminderId)), {
    acknowledgedAt: new Date().toISOString(),
  });
  return loadOwnerBillingCloud({ institutionName: params.institutionName, institutionCode: params.institutionCode });
}
