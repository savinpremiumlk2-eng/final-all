import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Building2,
  Calendar,
  CheckCircle2,
  CreditCard,
  Eye,
  EyeOff,
  Lock,
  LogOut,
  Mail,
  MailCheck,
  MapPin,
  Phone,
  ShieldCheck,
  Smartphone,
  Sparkles,
  User,
} from 'lucide-react';
import { RecaptchaVerifier } from 'firebase/auth';
import { formatFirebaseAuthError, savePendingSignupProfile, useApp } from '../../data/dataService';
import { registerOrSyncPublicCentreCloud } from '../../lib/firebaseStaff';
import { DEFAULT_SAAS_PLANS, registerPlatformCentreCloud } from '../../lib/firebasePlatform';
import {
  detectUserRoleFromCredentials,
  deriveInstitutionIdPrefix,
  formatLkr,
  generateInstitutionCode,
  normalizeSriLankanPhone,
  validateEmail,
  validateSriLankanPhone,
} from '../../utils/logic';
import { auth } from '../../lib/firebase';
import { BrandLogo, WhatsAppIcon } from '../ui/SharedUI';
import { SriLankaClock } from '../ui/SriLankaClock';
import { LanguageToggle } from '../ui/ThemeLangControls';

const PROVINCES = [
  'Western',
  'Central',
  'Southern',
  'North Western',
  'Sabaragamuwa',
  'Eastern',
  'Northern',
  'North Central',
  'Uva',
];

const ONBOARDING_STEPS = [
  'Centre Profile',
  'Branding',
  'Student ID Prefix',
  'Class Setup',
  'Teacher Registration',
  'Student Import',
  'Payment Config',
  'Smart Card Setup',
];

export const AuthView: React.FC = () => {
  const {
    setArea,
    loginAsRole,
    updateDb,
    pushToast,
    firebaseUser,
    keepSignedIn,
    setKeepSignedIn,
    ownerSessionToken,
    staffSessionToken,
    staffAccount,
    cloudSyncStatus,
    publicPlatform,
    refreshPublicPlatform,
    signInWithGoogle,
    signInWithEmail,
    signUpWithEmail,
    sendResetEmail,
    resendVerificationEmail,
    refreshVerificationStatus,
    signOutAccount,
    tr,
    setOwnerSessionToken,
    loginStaff,
    checkInstitutionHold,
  } = useApp();

  const [tab, setTab] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [showRegPw, setShowRegPw] = useState(false);
  const remember = keepSignedIn;
  const setRemember = setKeepSignedIn;
  const [error, setError] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [showSwitchAccount, setShowSwitchAccount] = useState(false);

  // Secret Owner Login & OTP Verification state
  const [isOwnerOtp, setIsOwnerOtp] = useState(false);
  const [ownerStep1Token, setOwnerStep1Token] = useState('');
  const [ownerOtpToken, setOwnerOtpToken] = useState('');
  const [ownerOtpCode, setOwnerOtpCode] = useState('');
  const [recaptchaMode, setRecaptchaMode] = useState<'invisible' | 'normal'>('invisible');
  const recaptchaRef = useRef<RecaptchaVerifier | null>(null);
  const recaptchaContainerId = 'auth-owner-recaptcha-box';

  const clearRecaptcha = () => {
    if (recaptchaRef.current) {
      try {
        recaptchaRef.current.clear();
      } catch {
        // ignore
      }
      recaptchaRef.current = null;
    }
    const el = document.getElementById(recaptchaContainerId);
    if (el) el.innerHTML = '';
    // Clean up reCAPTCHA overlay popups injected into document.body
    document.querySelectorAll('iframe[src*="recaptcha"], div[style*="2000000000"]').forEach((node) => {
      try {
        node.parentElement?.removeChild(node);
      } catch {
        // ignore
      }
    });
  };

  useEffect(() => {
    return () => {
      clearRecaptcha();
    };
  }, []);

  const sendOwnerOtp = async (step1Token: string, mode: 'invisible' | 'normal') => {
    clearRecaptcha();
    setSubmitting(true);
    setInfoMsg(tr('Checking security verification...'));
    try {
      let recaptchaToken = '';
      try {
        const el = document.getElementById(recaptchaContainerId);
        if (el) {
          const verifier = new RecaptchaVerifier(auth, el, {
            size: mode,
            callback: () => {},
            'expired-callback': () => {},
          });
          recaptchaRef.current = verifier;
          await verifier.render();
          const tokenPromise = verifier.verify();
          const timeoutPromise = new Promise<string>((resolve) =>
            setTimeout(() => resolve(''), 4000)
          );
          recaptchaToken = await Promise.race([tokenPromise, timeoutPromise]);
        }
      } catch (rcErr) {
        console.warn('reCAPTCHA skipped or restricted:', rcErr);
      }

      setInfoMsg(tr('Sending verification code via Firebase SMS...'));
      const otpRes = await fetch('/api/owner/send-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ step1Token, recaptchaToken }),
      });
      const otpData = (await otpRes.json()) as { otpToken?: string; message?: string; error?: string; fallbackCode?: string };
      if (!otpRes.ok || !otpData.otpToken) {
        throw new Error(otpData.error || 'Failed to dispatch Firebase SMS OTP.');
      }
      setOwnerOtpToken(otpData.otpToken);
      if (otpData.fallbackCode) {
        setOwnerOtpCode(otpData.fallbackCode);
      }
      setInfoMsg(tr(otpData.message || '6-digit verification code sent via Firebase SMS.'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send SMS OTP.');
      if (mode === 'invisible') {
        setRecaptchaMode('normal');
      }
    } finally {
      setSubmitting(false);
      clearRecaptcha();
    }
  };

  const handleVerifyOwnerOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!/^\d{6}$/.test(ownerOtpCode.trim())) {
      setError(tr('Enter the 6-digit SMS OTP code.'));
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/owner/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          otpToken: ownerOtpToken,
          code: ownerOtpCode.trim(),
          remember,
        }),
      });
      const data = (await res.json()) as { sessionToken?: string; error?: string };
      if (!res.ok || !data.sessionToken) {
        setError(tr(data.error || 'Invalid or expired OTP code.'));
        return;
      }
      setOwnerSessionToken(data.sessionToken, remember);
      loginAsRole('platform_admin');
      setArea('platform-owner');
      pushToast('Platform Owner authenticated via Firebase OTP.', 'success');
    } catch {
      setError(tr('Failed to verify OTP code.'));
    } finally {
      setSubmitting(false);
    }
  };

  const availablePlans = (
    publicPlatform.saasPlans.length > 0 ? publicPlatform.saasPlans : DEFAULT_SAAS_PLANS
  ).filter((p) => p.active !== false);
  const trialPlan = availablePlans.find((p) => p.isTrial || p.id === 'plan-welcome' || p.monthlyPriceValue === 0);
  const paidPlans = availablePlans.filter((p) => p.id !== trialPlan?.id);
  const lowestPaidMonthly = paidPlans.length > 0
    ? Math.min(...paidPlans.map((p) => p.monthlyPriceValue).filter((v) => v > 0))
    : Infinity;
  const startingPriceText = Number.isFinite(lowestPaidMonthly) ? `${formatLkr(lowestPaidMonthly)}/mo` : null;
  const monthlyAllowed = publicPlatform.billingConfig.monthlySubscriptionsEnabled;
  const annualAllowed = publicPlatform.billingConfig.annualSubscriptionsEnabled;

  const defaultPlanId = paidPlans[0]?.id ?? availablePlans[0]?.id ?? '';

  const [reg, setReg] = useState({
    centreName: '',
    ownerName: '',
    email: '',
    password: '',
    phone: '',
    whatsapp: '',
    sameAsPhone: false,
    province: 'Western',
    district: '',
    address: '',
    planId: defaultPlanId,
    billingCycle: (monthlyAllowed ? 'monthly' : 'annual') as 'monthly' | 'annual',
    terms: false,
  });
  const [regSubmitted, setRegSubmitted] = useState(false);
  const [assignedInstCode, setAssignedInstCode] = useState('');

  const selectedRegPlan = availablePlans.find((p) => p.id === reg.planId) ?? availablePlans[0];
  const isSelectedPlanTrial = Boolean(
    selectedRegPlan?.isTrial || (selectedRegPlan && selectedRegPlan.monthlyPriceValue === 0),
  );

  const setFreeTrialToggle = (enabled: boolean) => {
    if (enabled && trialPlan) {
      setReg((prev) => ({ ...prev, planId: trialPlan.id, billingCycle: 'monthly' }));
    } else if (!enabled && paidPlans.length > 0) {
      setReg((prev) => ({
        ...prev,
        planId: paidPlans[0].id,
        billingCycle: monthlyAllowed ? 'monthly' : 'annual',
      }));
    }
  };

  useEffect(() => {
    void refreshPublicPlatform();
  }, [refreshPublicPlatform]);

  useEffect(() => {
    try {
      const intent = sessionStorage.getItem('myclass_auth_intent');
      if (!intent) return;
      sessionStorage.removeItem('myclass_auth_intent');
      if (intent === 'login') {
        setTab('login');
      } else if (intent === 'trial') {
        setTab('register');
        if (trialPlan) {
          setReg((prev) => ({ ...prev, planId: trialPlan.id, billingCycle: 'monthly' }));
        }
      } else if (intent.startsWith('register:')) {
        const planId = intent.slice('register:'.length);
        setTab('register');
        if (planId) {
          setReg((prev) => ({ ...prev, planId }));
        }
      } else if (intent === 'register') {
        setTab('register');
      }
    } catch {
      // ignore storage errors
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!reg.planId && defaultPlanId) {
      setReg((prev) => ({ ...prev, planId: defaultPlanId }));
    }
  }, [defaultPlanId, reg.planId]);

  const handleGoogleSignIn = async () => {
    setError('');
    setInfoMsg('');
    setSubmitting(true);
    try {
      await signInWithGoogle(remember);
    } catch (err) {
      setError(formatFirebaseAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfoMsg('');
    const idInput = email.trim();
    if (!idInput || password.length < 4) {
      setError(tr('Enter your email or username and password (minimum 4 characters).'));
      return;
    }

    setSubmitting(true);
    try {
      const detected = detectUserRoleFromCredentials(idInput);

      const isEmail = validateEmail(idInput);

      // 1. Platform Owner login via Firebase Email/Password (single login, live Firestore access)
      if (detected === 'platform_owner') {
        await signInWithEmail(idInput, password, remember);
        return;
      }

      // 2. Secretly check Teacher / Manager / Card Marker staff credentials (usernames never contain @)
      if (!isEmail) {
        const staffRes = await loginStaff({
          username: idInput,
          password,
          remember,
        });
        if (staffRes.ok || staffRes.hold) {
          return;
        }
        if (staffRes.pendingDevice) {
          setInfoMsg(
            tr(
              staffRes.error ||
                `New device blocked for security. Ask your Institution Owner to approve request code ${staffRes.requestCode || ''} in Staff & Logins.`,
            ),
          );
          return;
        }
        if (staffRes.locked) {
          setError(tr(staffRes.error || 'Account temporarily locked after repeated wrong attempts.'));
          return;
        }
        if (staffRes.disabled) {
          setError(tr(staffRes.error || 'This staff account has been disabled by the institution owner.'));
          return;
        }
        setError(tr(staffRes.error || 'Invalid username or PIN / password.'));
        return;
      }

      // 3. Tuition Centre Owner login requires real email authentication
      if (!validateEmail(idInput)) {
        setError(tr('Invalid email, username, or password.'));
        return;
      }

      await signInWithEmail(idInput, password, remember);
    } catch (err) {
      setError(tr(formatFirebaseAuthError(err)));
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotPassword = async () => {
    setError('');
    setInfoMsg('');
    if (!validateEmail(email)) {
      setError('Enter your account email address above first, then click Forgot password.');
      return;
    }
    setSubmitting(true);
    try {
      await sendResetEmail(email);
      setInfoMsg(`Password reset email sent to ${email.trim()}. Check your inbox.`);
    } catch (err) {
      setError(formatFirebaseAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setInfoMsg('');
    const effectiveWhatsapp = reg.sameAsPhone ? reg.phone : reg.whatsapp;
    if (!reg.centreName.trim()) {
      setError('Please enter your institution / centre name.');
      return;
    }
    if (!reg.ownerName.trim()) {
      setError('Please enter the owner full name.');
      return;
    }
    if (!validateEmail(reg.email)) {
      setError('Please enter a valid email address.');
      return;
    }
    if (reg.password.trim().length < 6) {
      setError('Please set a password of at least 6 characters.');
      return;
    }
    if (!validateSriLankanPhone(reg.phone)) {
      setError('Please enter a valid mandatory Phone Number (e.g. 077 123 4567).');
      return;
    }
    if (!validateSriLankanPhone(effectiveWhatsapp)) {
      setError('Please enter a valid mandatory WhatsApp Number (e.g. 077 123 4567).');
      return;
    }
    if (!reg.terms) {
      setError('Please accept the registration terms to submit your request.');
      return;
    }
    if (detectUserRoleFromCredentials(reg.email) === 'platform_owner') {
      setError('This email address is reserved for the Platform Owner.');
      return;
    }
    setError('');
    setSubmitting(true);
    try {
      const userCred = await signUpWithEmail(reg.email, reg.password, reg.ownerName.trim());

      const selectedPlan = availablePlans.find((p) => p.id === reg.planId);
      const isTrial = Boolean(selectedPlan?.isTrial || (selectedPlan && selectedPlan.monthlyPriceValue === 0));
      const effectiveCycle: 'monthly' | 'annual' = isTrial ? 'monthly' : reg.billingCycle;
      const today = new Date().toISOString().slice(0, 10);

      const institutionCode = generateInstitutionCode(reg.centreName.trim());
      const idPrefix = deriveInstitutionIdPrefix({ institutionCode, name: reg.centreName.trim() });
      setAssignedInstCode(institutionCode);

      const normalizedPhone = normalizeSriLankanPhone(reg.phone);
      const normalizedWhatsapp = normalizeSriLankanPhone(effectiveWhatsapp);
      const emailLower = reg.email.trim().toLowerCase();

      if (userCred?.uid) {
        await Promise.allSettled([
          registerOrSyncPublicCentreCloud({
            ownerUid: userCred.uid,
            email: emailLower,
            name: reg.centreName.trim(),
            institutionCode,
            ownerName: reg.ownerName.trim(),
            phone: normalizedPhone,
            whatsapp: normalizedWhatsapp,
            province: reg.province,
            district: reg.district.trim(),
            planId: selectedPlan?.id ?? 'plan-welcome',
            billingCycle: effectiveCycle,
            status: 'pending',
            joinedDate: today,
          }),
          registerPlatformCentreCloud({
            ownerUid: userCred.uid,
            email: emailLower,
            name: reg.centreName.trim(),
            institutionCode,
            ownerName: reg.ownerName.trim(),
            phone: normalizedPhone,
            whatsapp: normalizedWhatsapp,
            province: reg.province,
            district: reg.district.trim(),
            planId: selectedPlan?.id ?? 'plan-welcome',
            billingCycle: effectiveCycle,
            status: 'pending',
          }),
        ]);
      }

      const nextSettings = {
        name: reg.centreName.trim(),
        email: reg.email.trim(),
        phone: normalizedPhone,
        whatsapp: normalizedWhatsapp,
        province: reg.province,
        district: reg.district.trim(),
        address: reg.address.trim(),
        institutionCode,
        studentIdPrefix: idPrefix,
      };
      const nextPublicSite = {
        instituteName: reg.centreName.trim(),
        email: reg.email.trim(),
        phone: normalizedPhone,
        whatsapp: normalizedWhatsapp,
        address: reg.address.trim(),
      };
      const nextCentre = {
        id: `ten-${Date.now()}`,
        institutionCode,
        name: reg.centreName.trim(),
        ownerName: reg.ownerName.trim(),
        email: reg.email.trim(),
        phone: normalizedPhone,
        whatsapp: normalizedWhatsapp,
        province: reg.province,
        district: reg.district.trim(),
        planId: selectedPlan?.id ?? 'unassigned',
        billingCycle: effectiveCycle,
        status: 'pending' as const,
        studentsCount: 0,
        teachersCount: 0,
        branchesCount: 0,
        monthlyFee:
          selectedPlan
            ? effectiveCycle === 'annual'
              ? Math.round(selectedPlan.yearlyPriceValue / 12)
              : selectedPlan.monthlyPriceValue
            : 0,
        renewalDate: today,
        storageUsedGb: 0,
        smsUsed: 0,
        joinedDate: today,
      };

      if (userCred?.uid) {
        savePendingSignupProfile(userCred.uid, {
          settings: nextSettings,
          publicSite: nextPublicSite,
          centres: [nextCentre],
        });
      }

      updateDb((prev) => ({
        ...prev,
        settings: {
          ...prev.settings,
          ...nextSettings,
        },
        publicSite: {
          ...prev.publicSite,
          ...nextPublicSite,
        },
        centres: [nextCentre, ...prev.centres],
      }));

      await checkInstitutionHold(emailLower);
      setRegSubmitted(true);
      pushToast(`Centre registered! Waiting for Platform Owner activation (${institutionCode}).`, 'success');
    } catch (err) {
      setError(formatFirebaseAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen theme-canvas flex flex-col">
      <div className="max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => setArea('public')}
          className="inline-flex items-center gap-2 text-sm font-medium text-[#64748B] hover:text-[var(--theme-primary)]"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>{tr('Back to Website')}</span>
        </button>
        <div className="flex items-center gap-2 sm:gap-3">
          <LanguageToggle compact />
          <div className="hidden sm:block">
            <BrandLogo size="sm" />
          </div>
        </div>
      </div>

      <main className="flex-1 flex items-center justify-center p-3 sm:p-4 py-5 sm:py-8">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-4 sm:p-8 shadow-sm">
          {!isOwnerOtp &&
          !regSubmitted &&
          !showSwitchAccount &&
          (firebaseUser || staffSessionToken || ownerSessionToken) ? (
            <div className="text-center space-y-4 sm:space-y-5">
              <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-[var(--theme-accent-soft)] text-[var(--theme-accent)] flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-5 h-5 sm:w-6 sm:h-6" />
              </div>
              <div>
                <h1 className="text-lg sm:text-xl font-bold tracking-tight text-slate-900">
                  {tr('Welcome back')}
                </h1>
                <p className="text-xs text-slate-500 mt-1 break-all">
                  {staffAccount?.displayName || firebaseUser?.email || tr('Active session')}
                </p>
              </div>
              {firebaseUser &&
                !firebaseUser.emailVerified &&
                !staffSessionToken &&
                detectUserRoleFromCredentials(firebaseUser.email || '') !== 'platform_owner' && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-left space-y-2">
                  <div className="flex items-start gap-2 text-xs text-amber-900">
                    <MailCheck className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <p>{tr('Verify your email address to activate Cloud Firestore sync.')}</p>
                  </div>
                  <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void resendVerificationEmail()}
                      className="px-2.5 py-1.5 text-[11px] font-semibold bg-white border border-amber-300 text-amber-900 rounded-lg hover:bg-amber-100 whitespace-nowrap"
                    >
                      {tr('Resend Email')}
                    </button>
                    <button
                      type="button"
                      onClick={() => void refreshVerificationStatus()}
                      className="px-2.5 py-1.5 text-[11px] font-semibold bg-amber-700 text-white rounded-lg hover:bg-amber-800 whitespace-nowrap truncate"
                    >
                      {tr('I Verified — Sync Now')}
                    </button>
                  </div>
                </div>
              )}
              <div className="space-y-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    if (staffSessionToken && staffAccount) {
                      setArea(
                        staffAccount.role === 'card_marker'
                          ? 'card-marker'
                          : staffAccount.role === 'manager'
                            ? 'manager'
                            : 'teacher',
                      );
                    } else if (
                      ownerSessionToken ||
                      detectUserRoleFromCredentials(firebaseUser?.email || '') === 'platform_owner'
                    ) {
                      setArea('platform-owner');
                    } else {
                      setArea('dashboard');
                    }
                  }}
                  className="w-full py-2.5 text-sm font-bold theme-accent-btn rounded-xl shadow-sm"
                >
                  {tr('Open Dashboard')}
                </button>
                <div className="flex items-center justify-center gap-4 pt-1">
                  <button
                    type="button"
                    onClick={() => setShowSwitchAccount(true)}
                    className="text-xs font-semibold text-slate-600 hover:text-[var(--theme-primary)]"
                  >
                    {tr('Use another account')}
                  </button>
                  <span className="h-3.5 w-px bg-slate-200" />
                  <button
                    type="button"
                    onClick={() => {
                      setShowSwitchAccount(false);
                      void signOutAccount();
                    }}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#DC2626] hover:underline"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    {tr('Sign Out')}
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <>
              {/* Header Title & Tab Switcher */}
              <div className="text-center mb-6">
                <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
                  {isOwnerOtp
                    ? tr('Security Verification')
                    : tab === 'login'
                    ? tr('Sign In to MyClass')
                    : tr('Register Tuition Centre')}
                </h1>
                <p className="text-xs text-slate-500 mt-1">
                  {isOwnerOtp
                    ? tr('Enter the 6-digit security code sent to your registered mobile number.')
                    : tab === 'login'
                    ? tr('Access attendance, payments, and student records.')
                    : tr('Set up your tuition institute on MyClass.')}
                </p>
              </div>

              {!isOwnerOtp && (
                <div className="grid grid-cols-2 p-1 bg-slate-100 rounded-xl mb-5">
                  <button
                    type="button"
                    onClick={() => {
                      setTab('login');
                      setError('');
                      setInfoMsg('');
                      setRegSubmitted(false);
                    }}
                    className={`py-2 text-xs font-bold rounded-lg transition-all ${
                      tab === 'login'
                        ? 'bg-white text-[var(--theme-primary)] shadow-sm'
                        : 'text-slate-500 hover:text-slate-900'
                    }`}
                  >
                    {tr('Log In')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTab('register');
                      setError('');
                      setInfoMsg('');
                    }}
                    className={`py-2 text-xs font-bold rounded-lg transition-all ${
                      tab === 'register'
                        ? 'bg-white text-[var(--theme-primary)] shadow-sm'
                        : 'text-slate-500 hover:text-slate-900'
                    }`}
                  >
                    {tr('Sign Up')}
                  </button>
                </div>
              )}

          <div id={recaptchaContainerId} className="flex justify-center my-1" />

          {error && (
            <div className="mb-4 px-3.5 py-2.5 text-xs text-[#DC2626] bg-red-50 border border-red-200 rounded-lg">
              {tr(error)}
            </div>
          )}

          {infoMsg && (
            <div className="mb-4 px-3.5 py-2.5 text-xs text-[var(--theme-accent-ink)] bg-[var(--theme-accent-soft)] border border-[var(--theme-border)] rounded-lg">
              {tr(infoMsg)}
            </div>
          )}

          {isOwnerOtp ? (
            /* Secret Owner OTP Verification View */
            <form onSubmit={(e) => void handleVerifyOwnerOtp(e)} className="space-y-4">

              <label className="block">
                <span className="text-xs font-semibold text-slate-700">{tr('6-Digit Verification Code')}</span>
                <input
                  type="text"
                  maxLength={6}
                  value={ownerOtpCode}
                  onChange={(e) => setOwnerOtpCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="• • • • • •"
                  className="mt-1.5 w-full px-4 py-3 text-center font-mono text-2xl tracking-[0.35em] border border-slate-300 rounded-xl focus:border-[var(--theme-accent)] focus:ring-2 focus:ring-[var(--theme-accent-soft)]"
                  autoFocus
                />
              </label>

              <button
                type="submit"
                disabled={submitting || ownerOtpCode.length !== 6}
                className="w-full py-2.5 text-sm font-bold theme-accent-btn rounded-xl transition-all shadow-sm disabled:opacity-50"
              >
                {tr(submitting ? 'Verifying...' : 'Verify OTP & Enter')}
              </button>

              <div className="flex items-center justify-between text-xs pt-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void sendOwnerOtp(ownerStep1Token, 'normal')}
                  className="font-medium text-[var(--theme-accent-ink)] hover:underline"
                >
                  {tr('Resend OTP')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsOwnerOtp(false);
                    setOwnerOtpCode('');
                    setError('');
                    setInfoMsg('');
                  }}
                  className="text-slate-500 hover:text-slate-800"
                >
                  {tr('Back to Log In')}
                </button>
              </div>
            </form>
          ) : tab === 'login' ? (
            /* Normal Login View with Secret Owner Detection */
            <form onSubmit={(e) => void handleLogin(e)} className="space-y-4">
              <label className="block">
                <span className="text-xs font-semibold text-slate-700">{tr('Email or Username')}</span>
                <input
                  type="text"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@institute.lk"
                  className="mt-1 w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl focus:border-[var(--theme-accent)]"
                />
              </label>

              <label className="block">
                <span className="text-xs font-semibold text-slate-700">{tr('Password')}</span>
                <div className="relative mt-1">
                  <input
                    type={showPw ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={tr('Enter your password')}
                    className="w-full px-3.5 py-2.5 pr-10 text-sm border border-slate-300 rounded-xl focus:border-[var(--theme-accent)]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPw((v) => !v)}
                    aria-label={tr(showPw ? 'Hide password' : 'Show password')}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                  >
                    {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </label>

              <div className="flex items-center justify-between text-xs pt-1">
                <label className="inline-flex items-center gap-2 text-slate-600">
                  <input
                    type="checkbox"
                    checked={remember}
                    onChange={(e) => setRemember(e.target.checked)}
                    className="rounded text-[var(--theme-accent)]"
                  />
                  {tr('Keep me signed in')}
                </label>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleForgotPassword()}
                  className="font-semibold text-[var(--theme-accent-ink)] hover:underline"
                >
                  {tr('Forgot password?')}
                </button>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 text-sm font-bold theme-accent-btn rounded-xl transition-all shadow-sm disabled:opacity-60"
              >
                {tr(submitting ? 'Signing In...' : 'Log In to Workspace')}
              </button>

              <div className="relative my-3 flex items-center">
                <div className="flex-1 border-t border-slate-200" />
                <span className="px-3 text-[10px] font-medium text-slate-400 uppercase">{tr('or')}</span>
                <div className="flex-1 border-t border-slate-200" />
              </div>

              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleGoogleSignIn()}
                className="w-full py-2 px-3 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl transition-colors flex items-center justify-center gap-2"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                  <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z" />
                  <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z" />
                  <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z" />
                  <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z" />
                </svg>
                {tr('Continue with Google')}
              </button>

              <button
                type="button"
                onClick={() => {
                  setError('');
                  setInfoMsg('');
                  setFreeTrialToggle(false);
                  setTab('register');
                }}
                className="w-full mt-1 text-center text-xs text-slate-500 hover:text-[var(--theme-primary)] transition-colors"
              >
                {tr('New centre?')}{' '}
                <span className="font-semibold underline underline-offset-2">
                  {startingPriceText ? `${tr('Register from')} ${startingPriceText}` : tr('Register your institute')}
                </span>
                {trialPlan && (
                  <>
                    {' '}
                    <span className="text-[11px] opacity-80">({tr('1-month trial optional')})</span>
                  </>
                )}
              </button>
            </form>
          ) : regSubmitted ? (
              <div className="py-6 text-center space-y-4">
                <CheckCircle2 className="w-12 h-12 text-[#16A34A] mx-auto" />
                <h2 className="text-xl font-bold text-[var(--theme-primary)]">{tr('Centre Application Submitted')}</h2>
                <p className="text-sm text-[#475569] max-w-md mx-auto">
                  {tr(
                    `Your registration for ${reg.centreName} has been submitted for Platform Owner approval. Verify the confirmation email sent to ${reg.email} to activate Cloud Firestore sync.`,
                  )}
                </p>
                {assignedInstCode && (
                  <div className="max-w-sm mx-auto bg-slate-50 border border-slate-200 rounded-xl p-3.5 text-center">
                    <p className="text-[11px] font-semibold text-[#64748B]">{tr('Auto-Assigned Institute ID')}</p>
                    <p className="text-lg font-black font-mono-num text-[var(--theme-accent)] mt-0.5">{assignedInstCode}</p>
                    <p className="text-[11px] text-[#64748B] mt-1 font-mono-num">
                      {tr('Student ID Format')}: MC-{deriveInstitutionIdPrefix({ institutionCode: assignedInstCode })}-0001
                    </p>
                  </div>
                )}
                <div className="flex flex-wrap justify-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      void checkInstitutionHold(reg.email.trim().toLowerCase());
                      loginAsRole('owner');
                    }}
                    className="px-5 py-2.5 text-sm font-semibold theme-accent-btn rounded-lg"
                  >
                    {tr('View Activation Status')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setArea('public')}
                    className="px-5 py-2.5 text-sm font-semibold border border-slate-300 text-[#172033] rounded-lg"
                  >
                    {tr('Back to Website')}
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={(e) => void handleRegister(e)} className="space-y-4">
                {trialPlan && (
                  <label className="flex items-start gap-2.5 px-3 py-2.5 rounded-lg border border-slate-200 bg-slate-50/80 cursor-pointer hover:border-slate-300 transition-colors">
                    <input
                      type="checkbox"
                      checked={isSelectedPlanTrial}
                      onChange={(e) => setFreeTrialToggle(e.target.checked)}
                      className="mt-0.5 w-4 h-4 accent-[var(--theme-accent)] rounded shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <span className="text-xs font-semibold text-slate-800">
                        {tr('Try the 1-month Welcome plan first (optional)')}
                      </span>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {tr(
                          `Limited quota: ${trialPlan.studentLimit} students, ${
                            trialPlan.classLimit || 1
                          } class, ${trialPlan.teacherLimit} teacher · owner approval required.`,
                        )}
                      </p>
                    </div>
                  </label>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <label className="block">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#172033]">
                      <Building2 className="w-3.5 h-3.5 text-blue-600" />
                      {tr('Centre Name *')}
                    </span>
                    <div className="relative mt-1">
                      <Building2 className="w-4 h-4 text-slate-400 pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        value={reg.centreName}
                        onChange={(e) => setReg({ ...reg, centreName: e.target.value })}
                        className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                        placeholder={tr('e.g. Apex Science Academy')}
                      />
                    </div>
                  </label>
                  <label className="block">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#172033]">
                      <User className="w-3.5 h-3.5 text-indigo-600" />
                      {tr('Owner Full Name *')}
                    </span>
                    <div className="relative mt-1">
                      <User className="w-4 h-4 text-slate-400 pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        value={reg.ownerName}
                        onChange={(e) => setReg({ ...reg, ownerName: e.target.value })}
                        className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                        placeholder={tr('e.g. Kasun Perera')}
                      />
                    </div>
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <label className="block">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#172033]">
                      <Mail className="w-3.5 h-3.5 text-rose-500" />
                      {tr('Email Address *')}
                    </span>
                    <div className="relative mt-1">
                      <Mail className="w-4 h-4 text-slate-400 pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="email"
                        value={reg.email}
                        onChange={(e) => setReg({ ...reg, email: e.target.value })}
                        className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                        placeholder="you@academy.lk"
                      />
                    </div>
                  </label>
                  <label className="block">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#172033]">
                      <Lock className="w-3.5 h-3.5 text-slate-600" />
                      {tr('Password *')}
                    </span>
                    <div className="relative mt-1">
                      <Lock className="w-4 h-4 text-slate-400 pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type={showRegPw ? 'text' : 'password'}
                        value={reg.password}
                        onChange={(e) => setReg({ ...reg, password: e.target.value })}
                        placeholder={tr('Minimum 6 characters')}
                        className="w-full pl-9 pr-10 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowRegPw((v) => !v)}
                        aria-label={tr(showRegPw ? 'Hide password' : 'Show password')}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                      >
                        {showRegPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </label>
                </div>

                {/* Mandatory Phone & WhatsApp Number Row */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                  <label className="block">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#172033]">
                      <Phone className="w-3.5 h-3.5 text-sky-600" />
                      {tr('Phone Number *')}
                    </span>
                    <div className="relative mt-1">
                      <Phone className="w-4 h-4 text-sky-600 pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="tel"
                        required
                        value={reg.phone}
                        onChange={(e) => {
                          const nextPhone = e.target.value;
                          setReg((prev) => ({
                            ...prev,
                            phone: nextPhone,
                            whatsapp: prev.sameAsPhone ? nextPhone : prev.whatsapp,
                          }));
                        }}
                        placeholder="077 123 4567"
                        className="w-full pl-9 pr-3 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-500"
                      />
                    </div>
                  </label>
                  <div className="block">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#172033]">
                        <WhatsAppIcon className="w-3.5 h-3.5 text-[#25D366]" />
                        {tr('WhatsApp Number *')}
                      </span>
                      <label className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={reg.sameAsPhone}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setReg((prev) => ({
                              ...prev,
                              sameAsPhone: checked,
                              whatsapp: checked ? prev.phone : prev.whatsapp,
                            }));
                          }}
                          className="accent-emerald-600 rounded"
                        />
                        {tr('Same as phone')}
                      </label>
                    </div>
                    <div className="relative mt-1">
                      <WhatsAppIcon className="w-4 h-4 text-[#25D366] pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="tel"
                        required
                        disabled={reg.sameAsPhone}
                        value={reg.sameAsPhone ? reg.phone : reg.whatsapp}
                        onChange={(e) => setReg({ ...reg, whatsapp: e.target.value })}
                        placeholder="077 123 4567"
                        className="w-full pl-9 pr-3 py-2.5 text-sm bg-white border border-emerald-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500 disabled:bg-emerald-50/70 disabled:text-emerald-900"
                      />
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                  <label className="block">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#172033]">
                      <MapPin className="w-3.5 h-3.5 text-amber-600" />
                      {tr('Province')}
                    </span>
                    <select
                      value={reg.province}
                      onChange={(e) => setReg({ ...reg, province: e.target.value })}
                      className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    >
                      {PROVINCES.map((p) => <option key={p} value={p}>{tr(p)}</option>)}
                    </select>
                  </label>
                  <label className="block">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#172033]">
                      <MapPin className="w-3.5 h-3.5 text-slate-400" />
                      {tr('District')}
                    </span>
                    <input
                      value={reg.district}
                      onChange={(e) => setReg({ ...reg, district: e.target.value })}
                      placeholder={tr('e.g. Colombo')}
                      className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </label>
                  <label className="block">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#172033]">
                      <MapPin className="w-3.5 h-3.5 text-slate-400" />
                      {tr('Address')}
                    </span>
                    <input
                      value={reg.address}
                      onChange={(e) => setReg({ ...reg, address: e.target.value })}
                      placeholder={tr('Street / Town')}
                      className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <label className="block">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#172033]">
                      <CreditCard className="w-3.5 h-3.5 text-blue-600" />
                      {tr('Subscription Plan')}
                    </span>
                    <select
                      value={reg.planId}
                      onChange={(e) => setReg({ ...reg, planId: e.target.value })}
                      className="mt-1 w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg bg-white font-medium"
                    >
                      {availablePlans.length === 0 ? (
                        <option value="">{tr('No plans published')}</option>
                      ) : (
                        availablePlans.map((p) => {
                          const trial = p.isTrial || p.monthlyPriceValue === 0;
                          return (
                            <option key={p.id} value={p.id}>
                              {p.name} — {trial ? 'Free (1 Month Trial)' : `${formatLkr(p.monthlyPriceValue)}/mo`}
                            </option>
                          );
                        })
                      )}
                    </select>
                  </label>
                  <label className="block">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#172033]">
                      <Calendar className="w-3.5 h-3.5 text-violet-600" />
                      {tr('Billing Cycle')}
                    </span>
                    {isSelectedPlanTrial ? (
                      <div className="mt-1 w-full px-3 py-2.5 text-sm border border-emerald-200 bg-emerald-50 text-emerald-800 rounded-lg font-medium flex items-center gap-1.5">
                        <Sparkles className="w-4 h-4 shrink-0 text-emerald-600" />
                        <span>{tr('30-Day Free Trial (1 Month)')}</span>
                      </div>
                    ) : (
                      <select
                        value={reg.billingCycle}
                        onChange={(e) => setReg({ ...reg, billingCycle: e.target.value as 'monthly' | 'annual' })}
                        className="mt-1 w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg bg-white"
                      >
                        {monthlyAllowed && <option value="monthly">{tr('Monthly')}</option>}
                        {annualAllowed && <option value="annual">{tr('Annual (Save 2 Months)')}</option>}
                        {!monthlyAllowed && !annualAllowed && <option value="monthly">{tr('Subscriptions Paused')}</option>}
                      </select>
                    )}
                  </label>
                </div>

                {selectedRegPlan && (
                  <div className={`rounded-xl border px-3.5 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2 ${
                    isSelectedPlanTrial
                      ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900'
                      : 'border-slate-200 bg-slate-50 text-slate-700'
                  }`}>
                    <div className="space-y-0.5">
                      <p className="font-semibold flex items-center gap-1.5">
                        {isSelectedPlanTrial && <Sparkles className="w-3.5 h-3.5 text-emerald-600" />}
                        {selectedRegPlan.name}:{' '}
                        {isSelectedPlanTrial
                          ? tr('Free for 1 month (30 days)')
                          : reg.billingCycle === 'annual'
                          ? `${formatLkr(selectedRegPlan.yearlyPriceValue)} / yr`
                          : `${formatLkr(selectedRegPlan.monthlyPriceValue)} / mo`}
                      </p>
                      <p className="text-[11px] opacity-85">
                        {tr('Includes up to')} {selectedRegPlan.studentLimit} {tr('students')}
                        {selectedRegPlan.classLimit ? ` · ${selectedRegPlan.classLimit} ${selectedRegPlan.classLimit === 1 ? tr('class') : tr('classes')}` : ''}
                        {' · '}{selectedRegPlan.teacherLimit} {selectedRegPlan.teacherLimit === 1 ? tr('teacher') : tr('teachers')}
                        {' · '}{selectedRegPlan.branchLimit} {selectedRegPlan.branchLimit === 1 ? tr('branch') : tr('branches')}
                      </p>
                    </div>
                    <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white/90 border border-current/15 text-[10px] font-semibold">
                      <ShieldCheck className="w-3 h-3" />
                      {tr('Owner approval required')}
                    </span>
                  </div>
                )}

                <label className="flex items-start gap-2 text-xs text-[#475569]">
                  <input type="checkbox" checked={reg.terms} onChange={(e) => setReg({ ...reg, terms: e.target.checked })} className="mt-0.5" />
                  <span>{tr('Create my Firebase account and submit my tuition centre registration for Platform Owner approval.')}</span>
                </label>
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-2.5 text-sm font-semibold theme-accent-btn rounded-lg disabled:opacity-60"
                >
                  {tr(
                    submitting
                      ? 'Creating Account...'
                      : isSelectedPlanTrial
                      ? 'Start Welcome Trial Request'
                      : 'Create Centre Account',
                  )}
                </button>
              </form>
            )}
            </>
          )}
        </div>
      </main>
    </div>
  );
};

export const OnboardingWizard: React.FC = () => {
  const { db, updateDb, loginAsRole, pushToast, setArea, tr } = useApp();
  const [step, setStep] = useState(0);
  const [centreName, setCentreName] = useState(db.settings.name);
  const [tagline, setTagline] = useState(db.settings.tagline);
  const [idPrefix, setIdPrefix] = useState(db.settings.studentIdPrefix || '');
  const [defaultFee, setDefaultFee] = useState('');
  const [cardTheme, setCardTheme] = useState('#10233F');

  const finishWizard = () => {
    const cleanPrefix = idPrefix.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    updateDb((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        name: centreName.trim() || prev.settings.name,
        tagline,
        ...(cleanPrefix ? { studentIdPrefix: cleanPrefix } : {}),
      },
      publicSite: {
        ...prev.publicSite,
        instituteName: centreName.trim() || prev.publicSite.instituteName,
        tagline,
        primaryColor: cardTheme,
      },
      feePlans:
        Number(defaultFee) > 0
          ? [
              ...prev.feePlans,
              {
                id: `fp-${Date.now()}`,
                name: 'Standard Monthly Fee',
                category: 'Monthly',
                amount: Number(defaultFee),
                description: 'Created during centre setup.',
                active: true,
              },
            ]
          : prev.feePlans,
    }));
    pushToast('Centre setup preferences saved.', 'success');
    loginAsRole('owner');
  };

  return (
    <div className="min-h-screen theme-canvas flex flex-col">
      <header className="bg-white/95 backdrop-blur border-b border-slate-200 px-4 sm:px-8 h-16 flex items-center justify-between gap-3">
        <BrandLogo size="sm" />
        <div className="flex items-center gap-2 sm:gap-2.5">
          <SriLankaClock />
          <LanguageToggle compact />
          <button type="button" onClick={() => setArea('public')} className="text-xs font-semibold text-[#64748B] hover:text-[var(--theme-primary)]">
            {tr('Exit Wizard')}
          </button>
        </div>
      </header>

      <main className="max-w-4xl w-full mx-auto px-4 py-10">
        <h1 className="text-2xl font-bold text-[var(--theme-primary)]">{tr('Tuition Centre Setup Wizard')}</h1>
        <p className="text-sm text-[#64748B] mt-1">{tr(`Step ${step + 1} of ${ONBOARDING_STEPS.length} — ${ONBOARDING_STEPS[step]}`)}</p>

        {/* Stepper */}
        <div className="mt-6 grid grid-cols-4 sm:grid-cols-8 gap-2">
          {ONBOARDING_STEPS.map((label, idx) => (
            <button
              key={label}
              type="button"
              onClick={() => setStep(idx)}
              className="text-left group"
              title={tr(label)}
            >
              <div className={`h-1.5 rounded-full transition-colors ${idx <= step ? 'bg-[var(--theme-accent)]' : 'bg-slate-200'}`} />
              <span className={`block mt-1.5 text-[10px] truncate ${idx === step ? 'font-bold text-[var(--theme-primary)]' : 'text-[#64748B]'}`}>
                {idx + 1}. {tr(label)}
              </span>
            </button>
          ))}
        </div>

        <div className="mt-8 bg-white border border-slate-200 rounded-xl p-6 sm:p-8 min-h-[260px] flex flex-col justify-between shadow-sm">
          <div>
            <h2 className="text-lg font-bold text-[var(--theme-primary)]">{tr(ONBOARDING_STEPS[step])}</h2>
            <p className="text-sm text-[#64748B] mt-1">
              {tr('Configure your tuition centre details. Your workspace starts empty so only real records you add are stored.')}
            </p>

            <div className="mt-6 space-y-4 max-w-lg">
              {step === 0 && (
                <>
                  <label className="block"><span className="text-xs font-semibold text-[#172033]">{tr('Centre Name')}</span><input value={centreName} onChange={(e) => setCentreName(e.target.value)} className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" /></label>
                  <label className="block"><span className="text-xs font-semibold text-[#172033]">{tr('Tagline')}</span><input value={tagline} onChange={(e) => setTagline(e.target.value)} className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" /></label>
                </>
              )}
              {step === 1 && (
                <div>
                  <span className="text-xs font-semibold text-[#172033] block mb-2">{tr('Card & Portal Primary Colour')}</span>
                  <div className="flex gap-3">
                    {['#10233F', '#2563EB', '#0F766E', '#7C3AED'].map((c) => (
                      <button key={c} type="button" onClick={() => setCardTheme(c)} className={`w-10 h-10 rounded-lg border-2 ${cardTheme === c ? 'border-slate-900 scale-105' : 'border-transparent'}`} style={{ backgroundColor: c }} aria-label={c} />
                    ))}
                  </div>
                </div>
              )}
              {step === 2 && (
                <>
                  <label className="block">
                    <span className="text-xs font-semibold text-[#172033]">{tr('Student ID Prefix (optional)')}</span>
                    <input
                      maxLength={6}
                      value={idPrefix}
                      onChange={(e) => setIdPrefix(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                      placeholder={tr('e.g. COL, KAN, NEG')}
                      className="mt-1 w-full px-3 py-2 text-sm font-mono-num uppercase border border-slate-300 rounded-lg"
                    />
                  </label>
                  <p className="text-xs text-[#64748B]">
                    {tr('Student IDs will look like')}{' '}
                    <span className="font-mono-num font-bold text-[#10233F]">
                      MC-{idPrefix.trim().toUpperCase() || 'COL'}-0001
                    </span>
                    . {tr('Each centre or branch registers as its own simple institution account.')}
                  </p>
                </>
              )}
              {step === 3 && (
                <p className="text-sm text-[#475569]">{tr('Create your physical, online, or hybrid classes after setup from Classes in the dashboard.')}</p>
              )}
              {step === 4 && (
                <p className="text-sm text-[#475569]">{tr('Register teachers and configure their commission rules from Teachers in the dashboard.')}</p>
              )}
              {step === 5 && (
                <p className="text-sm text-[#475569]">{tr('Register students individually from Students. Sequential student IDs and QR tokens are generated automatically.')}</p>
              )}
              {step === 6 && (
                <label className="block"><span className="text-xs font-semibold text-[#172033]">{tr('Default Monthly Fee (LKR, optional)')}</span><input type="number" min={0} value={defaultFee} onChange={(e) => setDefaultFee(e.target.value)} placeholder={tr('Enter amount')} className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num" /></label>
              )}
              {step === 7 && (
                <p className="text-sm text-[#475569]">{tr('Unique non-PII QR tokens are automatically generated when you register each student and can be printed from Student Cards.')}</p>
              )}
            </div>
          </div>

          <div className="mt-8 pt-5 border-t border-slate-200 flex items-center justify-between">
            <button
              type="button"
              disabled={step === 0}
              onClick={() => setStep((s) => Math.max(0, s - 1))}
              className="px-4 py-2 text-sm font-medium border border-slate-300 rounded-lg disabled:opacity-40"
            >
              {tr('Previous')}
            </button>
            {step < ONBOARDING_STEPS.length - 1 ? (
              <button
                type="button"
                onClick={() => setStep((s) => Math.min(ONBOARDING_STEPS.length - 1, s + 1))}
                className="px-5 py-2 text-sm font-semibold theme-accent-btn rounded-lg"
              >
                {tr('Save & Continue')}
              </button>
            ) : (
              <button
                type="button"
                onClick={finishWizard}
                className="px-5 py-2 text-sm font-semibold text-white bg-[#16A34A] hover:bg-green-700 rounded-lg"
              >
                {tr('Finish & Open Dashboard')}
              </button>
            )}
          </div>
        </div>
      </main>
    </div>
  );
};

