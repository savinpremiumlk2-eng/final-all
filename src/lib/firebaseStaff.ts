import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  signOut as firebaseSignOut,
  type Auth,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { auth, firestore } from './firebase';
import { firebaseConfig } from './firebaseConfig';
import type {
  AppDatabase,
  CashHandover,
  Language,
  StaffAccount,
  StaffDevice,
  StaffRole,
  StaffSecurityLog,
  ThemePreference,
} from '../types';
import { enforceSlicePrimaryKeys, toFirestoreDocId } from '../utils/primaryKeys';

export interface CloudStaffAccount extends StaffAccount {
  ownerUid: string;
  institutionCode?: string;
  authUid: string;
  authEmail: string;
  authVersion: number;
}

export interface StaffIndexEntry {
  ownerUid: string;
  accountId: string;
  authUid: string;
  authEmail: string;
  institutionCode: string;
  username: string;
  role: StaffRole;
  status: 'active' | 'disabled';
}

export interface StaffUserBinding {
  ownerUid: string;
  accountId: string;
  username: string;
  displayName: string;
  role: StaffRole;
  status: 'active' | 'disabled';
  assignedClassIds: string[];
  branchId?: string;
  deviceLockEnabled: boolean;
}

export interface PublicCentreRecord {
  ownerUid: string;
  email: string;
  name: string;
  institutionCode: string;
  ownerName?: string;
  phone?: string;
  whatsapp?: string;
  province?: string;
  district?: string;
  planId?: string;
  billingCycle?: 'monthly' | 'annual';
  status: 'active' | 'trial' | 'pending' | 'hold' | 'suspended';
  joinedDate?: string;
  renewalDate?: string;
}

function getSecondaryAuth(): Auth {
  const appName = 'myclass-staff-provisioner';
  const existing = getApps().find((a) => a.name === appName);
  const secondaryApp = existing || initializeApp(firebaseConfig, appName);
  return getAuth(secondaryApp);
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

export function isRulesPermissionError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  const code = (err as { code?: string })?.code ?? '';
  return (
    code === 'permission-denied' ||
    msg.toLowerCase().includes('missing or insufficient permissions') ||
    msg.toLowerCase().includes('permission-denied')
  );
}

export function buildStaffAuthEmail(ownerUid: string, username: string, version: number): string {
  const cleanUser = username.trim().toLowerCase().replace(/[^a-z0-9]/g, '') || 'staff';
  const ownerTag = ownerUid.replace(/[^a-zA-Z0-9]/g, '').toLowerCase().slice(0, 8) || 'inst';
  return `mc_${cleanUser}_${ownerTag}_v${version}@staff.myclass.lk`;
}

function staffIndexDocKeys(username: string, institutionCode?: string): string[] {
  const u = username.trim().toLowerCase();
  const keys = [toFirestoreDocId(u)];
  const code = (institutionCode || '').trim().toLowerCase();
  if (code) {
    keys.push(toFirestoreDocId(`${code}__${u}`));
  }
  return Array.from(new Set(keys));
}

async function provisionStaffFirebaseUser(
  ownerUid: string,
  username: string,
  password: string,
  startVersion: number,
): Promise<{ authUid: string; authEmail: string; authVersion: number }> {
  const secondaryAuth = getSecondaryAuth();
  let version = Math.max(1, startVersion);
  for (let attempt = 0; attempt < 8; attempt++) {
    const email = buildStaffAuthEmail(ownerUid, username, version);
    try {
      const cred = await createUserWithEmailAndPassword(secondaryAuth, email, password);
      const authUid = cred.user.uid;
      await firebaseSignOut(secondaryAuth).catch(() => {});
      return { authUid, authEmail: email, authVersion: version };
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/email-already-in-use') {
        version += 1;
        continue;
      }
      if (code === 'auth/weak-password') {
        throw new Error('PIN / password must be at least 6 characters.');
      }
      if (code === 'auth/operation-not-allowed') {
        throw new Error('Enable Email/Password sign-in in Firebase Console (eng-lms → Authentication → Sign-in method).');
      }
      throw err;
    }
  }
  throw new Error('Could not allocate a unique staff login credential. Try a different username.');
}

export async function listStaffLoginsCloud(ownerUid: string): Promise<CloudStaffAccount[]> {
  const colRef = collection(firestore, 'users', ownerUid, 'staffLogins');
  const snap = await getDocs(query(colRef, limit(200)));
  const items: CloudStaffAccount[] = [];
  snap.forEach((d) => {
    const data = d.data() as CloudStaffAccount;
    if (data && data.id) items.push(data);
  });
  return items.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
}

export async function listStaffSecurityLogsCloud(ownerUid: string): Promise<StaffSecurityLog[]> {
  const colRef = collection(firestore, 'users', ownerUid, 'staffSecurityLogs');
  try {
    const snap = await getDocs(query(colRef, orderBy('timestamp', 'desc'), limit(120)));
    const items: StaffSecurityLog[] = [];
    snap.forEach((d) => {
      const data = d.data() as StaffSecurityLog;
      if (data && data.id) items.push(data);
    });
    return items;
  } catch {
    const snap = await getDocs(query(colRef, limit(120)));
    const items: StaffSecurityLog[] = [];
    snap.forEach((d) => {
      const data = d.data() as StaffSecurityLog;
      if (data && data.id) items.push(data);
    });
    return items.sort((a, b) => String(b.timestamp || '').localeCompare(String(a.timestamp || '')));
  }
}

export async function appendStaffSecurityLogCloud(
  ownerUid: string,
  entry: Omit<StaffSecurityLog, 'id' | 'timestamp'>,
): Promise<void> {
  const id = `slog-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const full: StaffSecurityLog = {
    ...entry,
    id,
    timestamp: new Date().toISOString(),
  };
  await setDoc(doc(firestore, 'users', ownerUid, 'staffSecurityLogs', id), stripUndefined(full)).catch(() => {
    // Non-fatal if audit write fails
  });
}

const inFlightStaffCreates = new Map<string, Promise<CloudStaffAccount>>();

async function writeStaffIndexDocs(record: CloudStaffAccount): Promise<void> {
  const indexEntry: StaffIndexEntry = {
    ownerUid: record.ownerUid,
    accountId: record.id,
    authUid: record.authUid,
    authEmail: record.authEmail,
    institutionCode: record.institutionCode || '',
    username: record.username,
    role: record.role,
    status: record.status,
  };
  const scopedKey = record.institutionCode
    ? toFirestoreDocId(`${record.institutionCode}__${record.username}`)
    : null;
  const bareKey = toFirestoreDocId(record.username);
  if (scopedKey) {
    await Promise.all([
      setDoc(doc(firestore, 'staffIndex', scopedKey), stripUndefined(indexEntry)),
      // Bare username fallback is best-effort so another institute using the same username won't collide
      setDoc(doc(firestore, 'staffIndex', bareKey), stripUndefined(indexEntry)).catch(() => {}),
    ]);
  } else {
    await setDoc(doc(firestore, 'staffIndex', bareKey), stripUndefined(indexEntry));
  }
}

export async function createStaffLoginCloud(params: {
  ownerUid: string;
  institutionKey: string;
  institutionCode?: string;
  role: StaffRole;
  displayName: string;
  username: string;
  pinOrPassword: string;
  phone?: string;
  branchId?: string;
  teacherId?: string;
  assignedClassIds?: string[];
  deviceLockEnabled?: boolean;
  allowedStartTime?: string;
  allowedEndTime?: string;
}): Promise<CloudStaffAccount> {
  const username = params.username.trim().toLowerCase();
  if (username.length < 3 || username.length > 40 || !/^[a-z0-9._-]+$/.test(username)) {
    throw new Error('Username must be 3–40 characters (letters, numbers, dot, dash, underscore).');
  }
  const cleanPassword = params.pinOrPassword.trim();
  if (cleanPassword.length < 6) {
    throw new Error('PIN / password must be at least 6 characters.');
  }

  const lockKey = `${params.ownerUid}::${username}`;
  const activePromise = inFlightStaffCreates.get(lockKey);
  if (activePromise) {
    return activePromise;
  }

  const runCreate = async (): Promise<CloudStaffAccount> => {
    // Check duplicate username inside same institute
    const existing = await listStaffLoginsCloud(params.ownerUid);
    const matchingExisting = existing.filter((a) => a.username.trim().toLowerCase() === username);
    const existingByName = matchingExisting[0];

    // If restoring or updating an existing username, rotate authVersion cleanly instead of creating duplicates
    const maxVersion = matchingExisting.reduce((acc, a) => Math.max(acc, a.authVersion || 1), 0);
    const startVersion = maxVersion > 0 ? maxVersion + 1 : 1;
    const { authUid, authEmail, authVersion } = await provisionStaffFirebaseUser(
      params.ownerUid,
      username,
      cleanPassword,
      startVersion,
    );

    // Use deterministic ID per username for new accounts so concurrent requests cannot create duplicate docs
    const accountId = existingByName ? existingByName.id : `stfa-${toFirestoreDocId(username)}`;
    const nowIso = new Date().toISOString();

  const record: CloudStaffAccount = {
    id: accountId,
    ownerUid: params.ownerUid,
    institutionKey: params.institutionKey.trim().toLowerCase(),
    institutionCode: (params.institutionCode || '').trim().toUpperCase(),
    username,
    displayName: params.displayName.trim().slice(0, 120),
    role: params.role,
    authUid,
    authEmail,
    authVersion,
    teacherId: params.role === 'teacher' ? params.teacherId : undefined,
    assignedClassIds: params.role === 'teacher' ? params.assignedClassIds || [] : [],
    branchId: params.branchId || undefined,
    phone: (params.phone || '').trim().slice(0, 40),
    status: 'active',
    preferredTheme: params.role === 'teacher' ? 'emerald' : params.role === 'manager' ? 'sapphire' : 'ocean',
    preferredLanguage: 'en',
    deviceLockEnabled: params.deviceLockEnabled !== false,
    approvedDevices: existingByName?.approvedDevices || [],
    allowedStartTime: params.allowedStartTime || '',
    allowedEndTime: params.allowedEndTime || '',
    failedAttempts: 0,
    lockedUntil: null,
    lastLoginAt: existingByName?.lastLoginAt || null,
    lastLoginDevice: existingByName?.lastLoginDevice || null,
    createdAt: existingByName?.createdAt || nowIso,
  };

    // Build RBAC binding doc (staffUsers/{authUid})
    const binding: StaffUserBinding = {
      ownerUid: params.ownerUid,
      accountId,
      username,
      displayName: record.displayName,
      role: record.role,
      status: record.status,
      assignedClassIds: record.assignedClassIds,
      branchId: record.branchId,
      deviceLockEnabled: record.deviceLockEnabled !== false,
    };

    const cleanupTasks: Promise<unknown>[] = [];
    // Disable old staffUsers bindings and delete any legacy duplicate docs for the same username
    for (const old of matchingExisting) {
      if (old.authUid && old.authUid !== authUid) {
        cleanupTasks.push(
          updateDoc(doc(firestore, 'staffUsers', old.authUid), {
            status: 'disabled',
            updatedAt: serverTimestamp(),
          }).catch(() => {}),
        );
      }
      if (old.id !== accountId) {
        cleanupTasks.push(deleteDoc(doc(firestore, 'users', params.ownerUid, 'staffLogins', old.id)).catch(() => {}));
      }
    }

    // Write main login doc, RBAC binding, and lookup index in parallel for fast creation
    await Promise.all([
      setDoc(doc(firestore, 'users', params.ownerUid, 'staffLogins', accountId), stripUndefined(record)),
      setDoc(doc(firestore, 'staffUsers', authUid), stripUndefined({ ...binding, updatedAt: serverTimestamp() })),
      writeStaffIndexDocs(record),
      ...cleanupTasks,
    ]);

    // Non-blocking audit log write so UI responds immediately
    void appendStaffSecurityLogCloud(params.ownerUid, {
      institutionKey: record.institutionKey,
      accountId,
      username,
      role: record.role,
      event: existingByName ? 'PIN_CHANGED' : 'ACCOUNT_CREATED',
      detail: existingByName
        ? `Restored / rotated ${record.role.replace('_', ' ')} login`
        : `Created ${record.role.replace('_', ' ')} account (Device Lock ${record.deviceLockEnabled ? 'ON' : 'OFF'})`,
    });

    return record;
  };

  const promise = runCreate().finally(() => {
    inFlightStaffCreates.delete(lockKey);
  });
  inFlightStaffCreates.set(lockKey, promise);
  return promise;
}

export async function updateStaffLoginCloud(
  ownerUid: string,
  account: CloudStaffAccount,
  patch: {
    status?: 'active' | 'disabled';
    deviceLockEnabled?: boolean;
    unlock?: boolean;
    pinOrPassword?: string;
    deviceAction?: { deviceId: string; action: 'approve' | 'block' | 'remove' };
    allowedStartTime?: string;
    allowedEndTime?: string;
    preferredTheme?: ThemePreference;
    preferredLanguage?: Language;
    displayName?: string;
    teacherId?: string | null;
    assignedClassIds?: string[];
  },
): Promise<CloudStaffAccount> {
  const next: CloudStaffAccount = { ...account };

  let bindingDirty = false;
  if (typeof patch.displayName === 'string' && patch.displayName.trim()) {
    next.displayName = patch.displayName.trim().slice(0, 120);
    bindingDirty = true;
  }
  if (patch.teacherId !== undefined) {
    next.teacherId = patch.teacherId ? patch.teacherId.trim() : undefined;
    bindingDirty = true;
  }
  if (Array.isArray(patch.assignedClassIds)) {
    next.assignedClassIds = Array.from(new Set(patch.assignedClassIds.filter(Boolean)));
    bindingDirty = true;
  }

  if (patch.pinOrPassword && patch.pinOrPassword.trim().length >= 6) {
    const oldAuthUid = account.authUid;
    const { authUid, authEmail, authVersion } = await provisionStaffFirebaseUser(
      ownerUid,
      account.username,
      patch.pinOrPassword.trim(),
      (account.authVersion || 1) + 1,
    );
    next.authUid = authUid;
    next.authEmail = authEmail;
    next.authVersion = authVersion;
    next.failedAttempts = 0;
    next.lockedUntil = null;
    next.status = 'active';

    if (oldAuthUid && oldAuthUid !== authUid) {
      await updateDoc(doc(firestore, 'staffUsers', oldAuthUid), {
        status: 'disabled',
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }
    const newBinding: StaffUserBinding = {
      ownerUid,
      accountId: next.id,
      username: next.username,
      displayName: next.displayName,
      role: next.role,
      status: 'active',
      assignedClassIds: next.assignedClassIds || [],
      branchId: next.branchId,
      deviceLockEnabled: next.deviceLockEnabled !== false,
    };
    await setDoc(doc(firestore, 'staffUsers', authUid), stripUndefined({ ...newBinding, updatedAt: serverTimestamp() }));
    const indexEntry: StaffIndexEntry = {
      ownerUid,
      accountId: next.id,
      authUid,
      authEmail,
      institutionCode: next.institutionCode || '',
      username: next.username,
      role: next.role,
      status: 'active',
    };
    const scopedKey = next.institutionCode
      ? toFirestoreDocId(`${next.institutionCode}__${next.username}`)
      : null;
    const bareKey = toFirestoreDocId(next.username);
    if (scopedKey) {
      await setDoc(doc(firestore, 'staffIndex', scopedKey), stripUndefined(indexEntry));
      await setDoc(doc(firestore, 'staffIndex', bareKey), stripUndefined(indexEntry)).catch(() => {});
    } else {
      await setDoc(doc(firestore, 'staffIndex', bareKey), stripUndefined(indexEntry));
    }
    await appendStaffSecurityLogCloud(ownerUid, {
      institutionKey: next.institutionKey,
      accountId: next.id,
      username: next.username,
      role: next.role,
      event: 'PIN_CHANGED',
      detail: 'PIN / password updated by owner (old password disabled immediately).',
    });
  }

  if (patch.status) {
    next.status = patch.status;
    await updateDoc(doc(firestore, 'staffUsers', next.authUid), {
      status: patch.status,
      updatedAt: serverTimestamp(),
    }).catch(() => {});
    for (const key of staffIndexDocKeys(next.username, next.institutionCode)) {
      await updateDoc(doc(firestore, 'staffIndex', key), { status: patch.status }).catch(() => {});
    }
    if (patch.status === 'disabled') {
      await appendStaffSecurityLogCloud(ownerUid, {
        institutionKey: next.institutionKey,
        accountId: next.id,
        username: next.username,
        role: next.role,
        event: 'ACCOUNT_DISABLED',
        detail: 'Account disabled by institution owner.',
      });
    }
  }

  if (typeof patch.deviceLockEnabled === 'boolean') {
    next.deviceLockEnabled = patch.deviceLockEnabled;
    await updateDoc(doc(firestore, 'staffUsers', next.authUid), {
      deviceLockEnabled: patch.deviceLockEnabled,
      updatedAt: serverTimestamp(),
    }).catch(() => {});
  }

  if (patch.unlock) {
    next.failedAttempts = 0;
    next.lockedUntil = null;
    await appendStaffSecurityLogCloud(ownerUid, {
      institutionKey: next.institutionKey,
      accountId: next.id,
      username: next.username,
      role: next.role,
      event: 'ACCOUNT_UNLOCKED',
      detail: 'Account unlocked manually by institution owner.',
    });
  }

  if (typeof patch.allowedStartTime === 'string') next.allowedStartTime = patch.allowedStartTime;
  if (typeof patch.allowedEndTime === 'string') next.allowedEndTime = patch.allowedEndTime;
  if (patch.preferredTheme) next.preferredTheme = patch.preferredTheme;
  if (patch.preferredLanguage) next.preferredLanguage = patch.preferredLanguage;

  if (patch.deviceAction) {
    const devs: StaffDevice[] = Array.isArray(next.approvedDevices) ? [...next.approvedDevices] : [];
    const { deviceId, action } = patch.deviceAction;
    if (action === 'remove') {
      next.approvedDevices = devs.filter((d) => d.deviceId !== deviceId);
    } else {
      const target = devs.find((d) => d.deviceId === deviceId);
      if (target) {
        target.status = action === 'approve' ? 'approved' : 'blocked';
        if (action === 'approve') target.requestCode = undefined;
        target.lastSeenAt = new Date().toISOString();
        await appendStaffSecurityLogCloud(ownerUid, {
          institutionKey: next.institutionKey,
          accountId: next.id,
          username: next.username,
          role: next.role,
          event: action === 'approve' ? 'DEVICE_APPROVED' : 'DEVICE_BLOCKED',
          detail: `${action === 'approve' ? 'Approved' : 'Blocked'} device ${target.label}`,
          deviceLabel: target.label,
        });
      }
      next.approvedDevices = devs;
    }
  }

  if (bindingDirty && next.authUid) {
    await updateDoc(doc(firestore, 'staffUsers', next.authUid), {
      displayName: next.displayName,
      assignedClassIds: next.assignedClassIds || [],
      updatedAt: serverTimestamp(),
    }).catch(() => {
      // Fallback: ensure RBAC binding stays synced if doc exists
    });
  }

  await setDoc(doc(firestore, 'users', ownerUid, 'staffLogins', next.id), stripUndefined(next));
  return next;
}

export async function deleteStaffLoginCloud(
  ownerUid: string,
  account: CloudStaffAccount,
  remainingAccounts?: CloudStaffAccount[],
): Promise<void> {
  const uname = account.username.trim().toLowerCase();
  const survivor = (remainingAccounts || [])
    .filter((a) => a.id !== account.id && a.username.trim().toLowerCase() === uname)
    .sort((a, b) => (b.authVersion || 1) - (a.authVersion || 1))[0];

  await deleteDoc(doc(firestore, 'users', ownerUid, 'staffLogins', account.id));
  if (account.authUid && (!survivor || survivor.authUid !== account.authUid)) {
    await deleteDoc(doc(firestore, 'staffUsers', account.authUid)).catch(() => {});
  }

  if (survivor) {
    // Re-point staffIndex to the surviving duplicate instead of breaking login
    await writeStaffIndexDocs(survivor);
  } else {
    for (const key of staffIndexDocKeys(account.username, account.institutionCode)) {
      await deleteDoc(doc(firestore, 'staffIndex', key)).catch(() => {});
    }
  }
}

/**
 * Removes duplicate staff login records sharing the same username within one institute,
 * keeps the newest account (highest authVersion / createdAt), and repairs its staffIndex & RBAC binding.
 */
export async function deduplicateAndRepairStaffLoginsCloud(
  ownerUid: string,
  accounts: CloudStaffAccount[],
): Promise<{ removedCount: number; repairedCount: number }> {
  const groups = new Map<string, CloudStaffAccount[]>();
  for (const acc of accounts) {
    const key = acc.username.trim().toLowerCase();
    if (!key) continue;
    const list = groups.get(key) || [];
    list.push(acc);
    groups.set(key, list);
  }

  let removedCount = 0;
  let repairedCount = 0;

  for (const [, list] of groups) {
    if (list.length <= 1) continue;
    const sorted = [...list].sort((a, b) => {
      const vDiff = (b.authVersion || 1) - (a.authVersion || 1);
      if (vDiff !== 0) return vDiff;
      return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
    });
    const keep = sorted[0];
    const extras = sorted.slice(1);

    await Promise.all([
      ...extras.map(async (dup) => {
        await deleteDoc(doc(firestore, 'users', ownerUid, 'staffLogins', dup.id));
        if (dup.authUid && dup.authUid !== keep.authUid) {
          await deleteDoc(doc(firestore, 'staffUsers', dup.authUid)).catch(() => {});
        }
        removedCount += 1;
      }),
      writeStaffIndexDocs(keep),
      keep.authUid
        ? setDoc(
            doc(firestore, 'staffUsers', keep.authUid),
            stripUndefined({
              ownerUid,
              accountId: keep.id,
              username: keep.username,
              displayName: keep.displayName,
              role: keep.role,
              status: keep.status,
              assignedClassIds: keep.assignedClassIds || [],
              branchId: keep.branchId,
              deviceLockEnabled: keep.deviceLockEnabled !== false,
              updatedAt: serverTimestamp(),
            }),
          ).catch(() => {})
        : Promise.resolve(),
    ]);
    repairedCount += 1;
  }

  return { removedCount, repairedCount };
}

export async function lookupStaffIndexCloud(
  username: string,
  institutionCode?: string,
): Promise<StaffIndexEntry | null> {
  const raw = username.trim();
  if (!raw) return null;

  let cleanUser = raw.toLowerCase();
  let cleanCode = (institutionCode || '').trim().toLowerCase();

  // Support optional "INSTCODE/username", "INSTCODE:username", or "INSTCODE__username" formats
  const sepMatch = raw.match(/^([a-zA-Z0-9._-]+)\s*[/:]\s*([a-zA-Z0-9._-]+)$/);
  if (sepMatch && !cleanCode) {
    cleanCode = sepMatch[1].trim().toLowerCase();
    cleanUser = sepMatch[2].trim().toLowerCase();
  } else if (raw.includes('__') && !cleanCode) {
    const parts = raw.split('__');
    if (parts.length === 2 && parts[0] && parts[1]) {
      cleanCode = parts[0].trim().toLowerCase();
      cleanUser = parts[1].trim().toLowerCase();
    }
  }

  if (cleanCode) {
    const keyed = await getDoc(doc(firestore, 'staffIndex', toFirestoreDocId(`${cleanCode}__${cleanUser}`)));
    if (keyed.exists()) return keyed.data() as StaffIndexEntry;
  }
  const simple = await getDoc(doc(firestore, 'staffIndex', toFirestoreDocId(cleanUser)));
  if (simple.exists()) return simple.data() as StaffIndexEntry;
  return null;
}

export async function getStaffUserBinding(authUid: string): Promise<StaffUserBinding | null> {
  const snap = await getDoc(doc(firestore, 'staffUsers', authUid));
  if (!snap.exists()) return null;
  return snap.data() as StaffUserBinding;
}

export async function loadOwnerWorkspaceForStaffCloud(ownerUid: string): Promise<{
  settings: Partial<AppDatabase['settings']>;
  branches: AppDatabase['branches'];
  teachers: AppDatabase['teachers'];
  classes: AppDatabase['classes'];
  students: AppDatabase['students'];
  attendance: AppDatabase['attendance'];
  payments: AppDatabase['payments'];
  invoices: AppDatabase['invoices'];
  cashHandovers: CashHandover[];
}> {
  const sliceNames = ['branches', 'teachers', 'classes', 'students', 'attendance', 'payments', 'invoices', 'cashHandovers'] as const;
  const [rootSnap, ...sliceSnaps] = await Promise.all([
    getDoc(doc(firestore, 'users', ownerUid)),
    ...sliceNames.map((name) => getDoc(doc(firestore, 'users', ownerUid, 'slices', name))),
  ]);

  const settings = rootSnap.exists()
    ? ((rootSnap.data() as { settings?: Partial<AppDatabase['settings']> }).settings || {})
    : {};

  const out: Record<string, unknown[]> = {};
  sliceNames.forEach((name, idx) => {
    const s = sliceSnaps[idx];
    const items = s.exists() ? (s.data() as { items?: unknown[] }).items : [];
    out[name] = enforceSlicePrimaryKeys(name, Array.isArray(items) ? items : []);
  });

  return {
    settings,
    branches: out.branches as AppDatabase['branches'],
    teachers: out.teachers as AppDatabase['teachers'],
    classes: out.classes as AppDatabase['classes'],
    students: out.students as AppDatabase['students'],
    attendance: out.attendance as AppDatabase['attendance'],
    payments: out.payments as AppDatabase['payments'],
    invoices: out.invoices as AppDatabase['invoices'],
    cashHandovers: out.cashHandovers as CashHandover[],
  };
}

export interface SaveSliceOptions {
  removeIds?: string[];
  replace?: boolean;
}

function normalizeItemId(sliceKey: string, id: unknown): string {
  const raw = typeof id === 'string' ? id.trim() : '';
  return sliceKey === 'students' ? raw.toUpperCase() : raw;
}

function getNaturalConflictKey(sliceKey: string, item: unknown): string | null {
  if (!item || typeof item !== 'object') return null;
  const r = item as Record<string, unknown>;
  if (sliceKey === 'attendance') {
    const studentId = String(r.studentId || '').trim().toUpperCase();
    const classId = String(r.classId || '').trim();
    const date = String(r.date || '').trim();
    if (studentId && classId && date) return `att:${studentId}|${classId}|${date}`;
  }
  if (sliceKey === 'payments') {
    const status = String(r.status || '').trim().toLowerCase();
    const category = String(r.category || 'Monthly').trim();
    const studentId = String(r.studentId || '').trim().toUpperCase();
    const classId = String(r.classId || '').trim();
    const month = String(r.month || '').trim();
    if (status === 'completed' && category === 'Monthly' && studentId && classId && month) {
      return `pay-month:${studentId}|${classId}|${month}`;
    }
  }
  return null;
}

function mergeSliceRecords(
  sliceKey: string,
  serverItems: unknown[],
  incomingItems: unknown[],
  options?: SaveSliceOptions,
): unknown[] {
  const cleanIncoming = stripUndefined(enforceSlicePrimaryKeys(sliceKey, incomingItems));
  if (options?.replace) return cleanIncoming;

  const removeSet = new Set(
    (options?.removeIds || [])
      .map((id) => normalizeItemId(sliceKey, id))
      .filter(Boolean),
  );

  const cleanServer = stripUndefined(enforceSlicePrimaryKeys(sliceKey, serverItems)).filter((item) => {
    const id = normalizeItemId(sliceKey, (item as Record<string, unknown>)?.id);
    return !id || !removeSet.has(id);
  });

  const incomingMap = new Map<string, unknown>();
  for (const item of cleanIncoming) {
    const id = normalizeItemId(sliceKey, (item as Record<string, unknown>)?.id);
    if (!id || removeSet.has(id)) continue;
    incomingMap.set(id, item);
  }

  const serverIds = new Set<string>();
  const serverNaturalKeys = new Set<string>();
  const updatedServer: unknown[] = [];
  for (const sItem of cleanServer) {
    const id = normalizeItemId(sliceKey, (sItem as Record<string, unknown>)?.id);
    const chosen = id && incomingMap.has(id) ? incomingMap.get(id)! : sItem;
    updatedServer.push(chosen);
    if (id) serverIds.add(id);
    const nk = getNaturalConflictKey(sliceKey, chosen);
    if (nk) serverNaturalKeys.add(nk);
  }

  const brandNew: unknown[] = [];
  for (const item of cleanIncoming) {
    const id = normalizeItemId(sliceKey, (item as Record<string, unknown>)?.id);
    if (!id || removeSet.has(id) || serverIds.has(id)) continue;
    const nk = getNaturalConflictKey(sliceKey, item);
    if (nk && serverNaturalKeys.has(nk)) continue;
    if (nk) serverNaturalKeys.add(nk);
    brandNew.push(item);
  }

  return stripUndefined(enforceSlicePrimaryKeys(sliceKey, [...brandNew, ...updatedServer]));
}

export async function saveStaffWorkspaceSliceCloud(
  ownerUid: string,
  sliceKey: 'students' | 'classes' | 'teachers' | 'attendance' | 'payments' | 'invoices' | 'cashHandovers',
  items: unknown[],
  options?: SaveSliceOptions,
): Promise<unknown[]> {
  const sliceRef = doc(firestore, 'users', ownerUid, 'slices', sliceKey);

  const execute = async (): Promise<unknown[]> =>
    runTransaction(firestore, async (tx) => {
      const snap = await tx.get(sliceRef);
      const serverItems = snap.exists() && Array.isArray((snap.data() as { items?: unknown[] }).items)
        ? ((snap.data() as { items: unknown[] }).items)
        : [];
      const merged = mergeSliceRecords(sliceKey, serverItems, items, options);
      tx.set(sliceRef, {
        ownerUid,
        sliceKey,
        items: merged,
        updatedAt: serverTimestamp(),
      });
      return merged;
    });

  try {
    return await execute();
  } catch (err) {
    if (isRulesPermissionError(err) && auth.currentUser) {
      await auth.currentUser.getIdToken(true);
      return execute();
    }
    throw err;
  }
}

export async function registerOrSyncPublicCentreCloud(record: PublicCentreRecord): Promise<void> {
  const keys = [toFirestoreDocId(record.email)];
  if (record.institutionCode) keys.push(toFirestoreDocId(record.institutionCode));
  const payload = stripUndefined({ ...record, updatedAt: serverTimestamp() });
  for (const key of Array.from(new Set(keys))) {
    await setDoc(doc(firestore, 'publicCentres', key), payload, { merge: true }).catch(() => {
      // Non-fatal if rules aren't updated yet
    });
  }
}

export async function getPublicCentreStatusCloud(params: {
  email?: string;
  code?: string;
}): Promise<PublicCentreRecord | null> {
  const email = (params.email || '').trim().toLowerCase();
  const code = (params.code || '').trim().toLowerCase();
  if (email) {
    const snap = await getDoc(doc(firestore, 'publicCentres', toFirestoreDocId(email))).catch(() => null);
    if (snap?.exists()) return snap.data() as PublicCentreRecord;
  }
  if (code) {
    const snap = await getDoc(doc(firestore, 'publicCentres', toFirestoreDocId(code))).catch(() => null);
    if (snap?.exists()) return snap.data() as PublicCentreRecord;
  }
  return null;
}

export async function listPublicCentresCloud(): Promise<PublicCentreRecord[]> {
  try {
    const snap = await getDocs(query(collection(firestore, 'publicCentres'), limit(500)));
    const byKey = new Map<string, PublicCentreRecord>();
    snap.forEach((docSnap) => {
      const data = docSnap.data() as PublicCentreRecord;
      if (!data || !data.name) return;
      const dedupeKey = (data.email || data.institutionCode || docSnap.id).trim().toLowerCase();
      if (!byKey.has(dedupeKey) || (data.institutionCode && !byKey.get(dedupeKey)?.institutionCode)) {
        byKey.set(dedupeKey, data);
      }
    });
    return Array.from(byKey.values());
  } catch {
    return [];
  }
}

export async function updateStaffDeviceRecordCloud(
  ownerUid: string,
  accountId: string,
  patch: {
    approvedDevices?: StaffDevice[];
    lastLoginAt?: string | null;
    lastLoginDevice?: string | null;
  },
): Promise<void> {
  await updateDoc(
    doc(firestore, 'users', ownerUid, 'staffLogins', accountId),
    stripUndefined({ ...patch, updatedAt: serverTimestamp() }),
  ).catch(() => {
    // Non-fatal
  });
}
