import React, { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { MailCheck, RefreshCw, LogOut } from 'lucide-react';
import {
  auth,
  formatUserFriendlyError,
  hasPasswordProvider,
  logOut,
  resendVerificationEmail,
  signInWithGoogle,
  testConnection,
} from './lib/firebase';
import {
  checkIsAdmin,
  fetchFareRules,
  fetchRoutes,
  getDispatcherRecord,
  getDriverRecord,
  getUserPrivateContact,
  getUserProfile,
} from './lib/firestoreService';
import { ErrorBoundary } from './components/ErrorBoundary';
import { WelcomeScreen } from './components/WelcomeScreen';
import { PassengerPortal } from './components/PassengerPortal';
import { DriverPortal } from './components/DriverPortal';
import { AdminDashboard } from './components/AdminDashboard';
import { CredentialLoginModal, type CredentialMode } from './components/CredentialLoginModal';
import { QrShareModal } from './components/QrShareModal';
import { OnboardingTourModal } from './components/OnboardingTourModal';
import { OfflineIndicator } from './components/PWAInstallButton';
import type {
  DispatcherRecord,
  DriverRecord,
  FareRuleRecord,
  Language,
  RouteRecord,
  UserPrivateContact,
  UserProfile,
} from './lib/types';

type ActiveView = 'welcome' | 'passenger' | 'driver' | 'admin';

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState('');

  const [language, setLanguage] = useState<Language>(() => {
    try {
      return (localStorage.getItem('carwaan_lang') as Language) === 'ur' ? 'ur' : 'en';
    } catch {
      return 'en';
    }
  });

  const [view, setView] = useState<ActiveView>('welcome');
  const pendingRoleRef = React.useRef<'passenger' | 'driver' | 'admin' | null>(null);
  const [credModalMode, setCredModalMode] = useState<CredentialMode | null>(null);

  const [verifyBusy, setVerifyBusy] = useState(false);
  const [verifyNotice, setVerifyNotice] = useState('');
  const [verifyError, setVerifyError] = useState('');
  const [isEmailVerified, setIsEmailVerified] = useState(false);

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [contact, setContact] = useState<UserPrivateContact | null>(null);
  const [driverRecord, setDriverRecord] = useState<DriverRecord | null>(null);
  const [dispatcherRecord, setDispatcherRecord] = useState<DispatcherRecord | null>(null);
  const [isAdminUser, setIsAdminUser] = useState(false);

  const [routes, setRoutes] = useState<RouteRecord[]>([]);
  const [fareRules, setFareRules] = useState<FareRuleRecord[]>([]);
  const [qrOpen, setQrOpen] = useState(false);
  const [theme, setTheme] = useState<'light' | 'black'>(() => {
    try {
      return localStorage.getItem('carwaan_theme') === 'black' ? 'black' : 'light';
    } catch {
      return 'light';
    }
  });
  const [tourOpen, setTourOpen] = useState(false);
  const [initialGroupCode, setInitialGroupCode] = useState<string | null>(() => {
    try {
      const code = new URLSearchParams(window.location.search).get('group');
      return code ? code.trim().toUpperCase().slice(0, 16) : null;
    } catch {
      return null;
    }
  });
  const clearInitialGroupCode = useCallback(() => {
    setInitialGroupCode(null);
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has('group')) {
        url.searchParams.delete('group');
        window.history.replaceState({}, '', url.pathname + url.search + url.hash);
      }
    } catch {
      // Ignore history errors
    }
  }, []);

  const isUrdu = language === 'ur';
  const isCredentialAuth = hasPasswordProvider(user);

  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'black' ? 'light' : 'black'));
  }, []);

  const handleCloseTour = useCallback(() => {
    setTourOpen(false);
    try {
      localStorage.setItem('carwaan_tour_seen_v1', '1');
    } catch {
      // Ignore storage error
    }
  }, []);

  // Sync Black Theme class & mobile browser bar color
  useEffect(() => {
    const isBlack = theme === 'black';
    document.documentElement.classList.toggle('dark', isBlack);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', isBlack ? '#090B0A' : '#0E4D3A');
    }
    try {
      localStorage.setItem('carwaan_theme', theme);
    } catch {
      // Ignore storage error
    }
  }, [theme]);

  // Show the guided tour automatically once on a user's first visit
  useEffect(() => {
    if (!authReady) return;
    try {
      if (localStorage.getItem('carwaan_tour_seen_v1') !== '1') {
        setTourOpen(true);
      }
    } catch {
      // Ignore storage error
    }
  }, [authReady]);

  // Sync RTL / lang attributes cleanly on html root
  useEffect(() => {
    document.documentElement.dir = language === 'ur' ? 'rtl' : 'ltr';
    document.documentElement.lang = language;
    try {
      localStorage.setItem('carwaan_lang', language);
    } catch {
      // Ignore storage error
    }
  }, [language]);

  const loadCatalog = useCallback(async (signedIn: boolean) => {
    try {
      const r = await fetchRoutes();
      setRoutes(r);
    } catch {
      setRoutes([]);
    }
    if (signedIn) {
      try {
        const fr = await fetchFareRules();
        setFareRules(fr);
      } catch {
        setFareRules([]);
      }
    } else {
      setFareRules([]);
    }
  }, []);

  const loadUserRecords = useCallback(async (fbUser: User) => {
    const [prof, priv, drv, adminFlag, disp] = await Promise.all([
      getUserProfile(fbUser.uid).catch(() => null),
      getUserPrivateContact(fbUser.uid).catch(() => null),
      getDriverRecord(fbUser.uid).catch(() => null),
      checkIsAdmin(fbUser.uid, fbUser.email, fbUser.emailVerified),
      getDispatcherRecord(fbUser.uid).catch(() => null),
    ]);
    setProfile(prof);
    setContact(priv);
    setDriverRecord(drv);
    setIsAdminUser(adminFlag);
    setDispatcherRecord(disp);
    if (prof?.language) setLanguage(prof.language);
    return { prof, drv, adminFlag, disp };
  }, []);

  useEffect(() => {
    testConnection();
    loadCatalog(false);

    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      setUser(fbUser);
      setIsEmailVerified(Boolean(fbUser?.emailVerified));
      if (fbUser) {
        await loadCatalog(true);
        const { adminFlag, prof, drv, disp } = await loadUserRecords(fbUser);
        const credAuth = hasPasswordProvider(fbUser);
        setAuthReady(true);
        const requested = pendingRoleRef.current;
        pendingRoleRef.current = null;
        setView((prev) => {
          if (requested === 'admin') {
            if (!credAuth) return 'welcome';
            if (!fbUser.emailVerified) return 'admin';
            return adminFlag || disp?.isActive ? 'admin' : 'welcome';
          }
          if (requested === 'driver') {
            return credAuth ? 'driver' : 'welcome';
          }
          if (requested === 'passenger') {
            return 'passenger';
          }
          if (prev !== 'welcome') return prev;
          if (credAuth && (adminFlag || disp?.isActive)) return 'admin';
          if (credAuth && (drv || prof?.role === 'driver')) return 'driver';
          return 'passenger';
        });
      } else {
        setProfile(null);
        setContact(null);
        setDriverRecord(null);
        setDispatcherRecord(null);
        setIsAdminUser(false);
        setVerifyNotice('');
        setVerifyError('');
        await loadCatalog(false);
        setAuthReady(true);
        setView('welcome');
      }
    });
    return unsub;
  }, [loadCatalog, loadUserRecords]);

  const handleSelectRole = async (role: 'passenger' | 'driver') => {
    setAuthError('');
    if (role === 'driver') {
      if (user && hasPasswordProvider(user)) {
        setView('driver');
        return;
      }
      pendingRoleRef.current = 'driver';
      setCredModalMode('driver');
      return;
    }

    if (user) {
      setView('passenger');
      return;
    }
    pendingRoleRef.current = 'passenger';
    setAuthLoading(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      pendingRoleRef.current = null;
      setAuthError(formatUserFriendlyError(err, isUrdu));
    } finally {
      setAuthLoading(false);
    }
  };

  const handleOpenAdminLogin = () => {
    setAuthError('');
    if (user && hasPasswordProvider(user) && (isAdminUser || dispatcherRecord?.isActive || !user.emailVerified)) {
      setView('admin');
      return;
    }
    pendingRoleRef.current = 'admin';
    setCredModalMode('admin');
  };

  const handleCredentialSuccess = async (
    fbUser: User,
    mode: CredentialMode,
    isNewSignup: boolean,
  ) => {
    setAuthError('');
    setVerifyError('');
    setVerifyNotice(
      isNewSignup
        ? isUrdu
          ? 'تصدیقی ای میل بھیج دی گئی ہے۔ براہِ کرم اپنا ان باکس کھول کر لنک پر کلک کریں۔'
          : 'A verification link has been sent to your email. Please open it and verify before continuing.'
        : '',
    );

    const { adminFlag, disp } = await loadUserRecords(fbUser);
    setIsEmailVerified(Boolean(fbUser.emailVerified));
    setCredModalMode(null);

    if (mode === 'admin') {
      if (!fbUser.emailVerified) {
        setView('admin');
        return;
      }
      if (!adminFlag && !disp?.isActive) {
        setAuthError(
          isUrdu
            ? 'یہ اکاؤنٹ ایڈمن یا ڈسپیچر رسائی کے لیے مجاز نہیں ہے۔'
            : 'This account is not authorized for Admin or Dispatcher access.',
        );
        await logOut().catch(() => {});
        setView('welcome');
        return;
      }
      setView('admin');
      return;
    }

    setView('driver');
  };

  const handleCheckVerification = async () => {
    if (!auth.currentUser) return;
    setVerifyBusy(true);
    setVerifyError('');
    setVerifyNotice('');
    try {
      await auth.currentUser.reload();
      await auth.currentUser.getIdToken(true);
      const refreshed = auth.currentUser;
      setUser(refreshed);
      setIsEmailVerified(Boolean(refreshed.emailVerified));
      if (!refreshed.emailVerified) {
        setVerifyError(
          isUrdu
            ? 'آپ کی ای میل ابھی تصدیق شدہ نہیں ہے۔ براہِ کرم لنک پر کلک کریں اور دوبارہ کوشش کریں۔'
            : 'Your email is not verified yet. Click the link in your inbox (or spam folder) and try again.',
        );
        return;
      }
      const { adminFlag, disp } = await loadUserRecords(refreshed);
      if (view === 'admin' && !adminFlag && !disp?.isActive) {
        setAuthError(
          isUrdu
            ? 'یہ اکاؤنٹ ایڈمن یا ڈسپیچر رسائی کے لیے مجاز نہیں ہے۔'
            : 'This account is not authorized for Admin or Dispatcher access.',
        );
        await logOut().catch(() => {});
        setView('welcome');
      }
    } catch (err) {
      setVerifyError(formatUserFriendlyError(err, isUrdu));
    } finally {
      setVerifyBusy(false);
    }
  };

  const handleResendVerification = async () => {
    setVerifyBusy(true);
    setVerifyError('');
    setVerifyNotice('');
    try {
      await resendVerificationEmail();
      setVerifyNotice(
        isUrdu
          ? 'نئی تصدیقی ای میل بھیج دی گئی ہے۔ براہِ کرم ان باکس اور اسپیم چیک کریں۔'
          : 'Verification email sent! Please check your inbox and spam folder.',
      );
    } catch (err) {
      setVerifyError(formatUserFriendlyError(err, isUrdu));
    } finally {
      setVerifyBusy(false);
    }
  };

  const handleSignOut = async () => {
    try {
      await logOut();
      setView('welcome');
    } catch (err) {
      setAuthError(formatUserFriendlyError(err, isUrdu));
    }
  };

  const needsEmailVerification =
    Boolean(user) &&
    isCredentialAuth &&
    !isEmailVerified &&
    (view === 'driver' || view === 'admin');

  return (
    <ErrorBoundary>
      {authError && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 max-w-md w-[calc(100%-2rem)] rounded-xl bg-[#FEF2F2] border border-[#FECACA] px-4 py-3 text-sm text-[#991B1B] shadow-md flex items-center justify-between gap-3">
          <span>{authError}</span>
          <button
            type="button"
            onClick={() => setAuthError('')}
            className="text-xs font-bold underline shrink-0"
          >
            {isUrdu ? 'بند کریں' : 'Dismiss'}
          </button>
        </div>
      )}

      {!authReady ? (
        <div className="min-h-screen bg-[#F6F8F6] flex flex-col items-center justify-center p-6">
          <p className="text-2xl font-extrabold tracking-tight text-[#0E4D3A]">CARwaan</p>
          <p className="text-sm text-[#52635B] mt-2">Loading Nowshera ride dispatch...</p>
        </div>
      ) : needsEmailVerification && user ? (
        <div className="min-h-screen bg-[#F6F8F6] flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white border border-[#DCE3DF] rounded-2xl p-6 space-y-5 shadow-sm">
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-xl bg-[#E7F0EC] text-[#0E4D3A] flex items-center justify-center shrink-0">
                <MailCheck className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <h1 className="text-lg font-extrabold text-[#14201B]">
                  {isUrdu ? 'اپنی ای میل کی تصدیق کریں' : 'Verify Your Email'}
                </h1>
                <p className="text-xs text-[#52635B] leading-relaxed">
                  {isUrdu
                    ? `محفوظ رسائی کے لیے ہم نے ${user.email || ''} پر تصدیقی لنک بھیجا ہے۔`
                    : `For secure access, please click the verification link sent to ${user.email || ''}.`}
                </p>
              </div>
            </div>

            {verifyError && (
              <div className="rounded-xl bg-[#FEF2F2] border border-[#FECACA] px-3.5 py-2.5 text-xs text-[#991B1B]">
                {verifyError}
              </div>
            )}
            {verifyNotice && (
              <div className="rounded-xl bg-[#E7F0EC] border border-[#B8D2C6] px-3.5 py-2.5 text-xs text-[#0E4D3A]">
                {verifyNotice}
              </div>
            )}

            <div className="space-y-2.5">
              <button
                type="button"
                onClick={handleCheckVerification}
                disabled={verifyBusy}
                className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-[#0E4D3A] text-white text-sm font-semibold hover:bg-[#0B3E2F] disabled:opacity-60 inline-flex items-center justify-center gap-2"
              >
                <RefreshCw className={`w-4 h-4 ${verifyBusy ? 'animate-spin' : ''}`} />
                <span>
                  {isUrdu ? 'میں نے تصدیق کر لی — جاری رکھیں' : "I've Verified — Continue"}
                </span>
              </button>
              <button
                type="button"
                onClick={handleResendVerification}
                disabled={verifyBusy}
                className="w-full min-h-[42px] px-4 py-2 rounded-xl border border-[#DCE3DF] bg-white text-xs font-semibold text-[#14201B] hover:bg-[#E7F0EC] disabled:opacity-60"
              >
                {isUrdu ? 'تصدیقی ای میل دوبارہ بھیجیں' : 'Resend Verification Email'}
              </button>
              <button
                type="button"
                onClick={handleSignOut}
                className="w-full min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold text-[#52635B] hover:text-[#991B1B] inline-flex items-center justify-center gap-1.5"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>{isUrdu ? 'سائن آؤٹ کریں' : 'Sign Out'}</span>
              </button>
            </div>
          </div>
        </div>
      ) : view === 'admin' && user && isCredentialAuth && (isAdminUser || dispatcherRecord?.isActive) ? (
        <AdminDashboard
          uid={user.uid}
          adminName={profile?.fullName || dispatcherRecord?.fullName || user.displayName || 'CARwaan Admin'}
          accessRole={isAdminUser ? 'admin' : 'dispatcher'}
          dispatcherRecord={dispatcherRecord}
          routes={routes}
          fareRules={fareRules}
          onRefreshCatalog={() => loadCatalog(true)}
          language={language}
          onToggleLanguage={setLanguage}
          onSignOut={handleSignOut}
          onOpenQr={() => setQrOpen(true)}
          onSwitchToPassenger={() => setView('passenger')}
          theme={theme}
          onToggleTheme={handleToggleTheme}
        />
      ) : view === 'driver' && user && isCredentialAuth ? (
        <DriverPortal
          uid={user.uid}
          email={user.email || ''}
          profile={profile}
          contact={contact}
          driverRecord={driverRecord}
          language={language}
          onToggleLanguage={setLanguage}
          onReloadDriver={async () => {
            await loadUserRecords(user);
          }}
          onSignOut={handleSignOut}
          onSwitchToPassenger={() => setView('passenger')}
          theme={theme}
          onToggleTheme={handleToggleTheme}
          onOpenTour={() => setTourOpen(true)}
        />
      ) : view === 'passenger' && user ? (
        <PassengerPortal
          uid={user.uid}
          email={user.email || ''}
          profile={profile}
          contact={contact}
          routes={routes}
          fareRules={fareRules}
          language={language}
          onToggleLanguage={setLanguage}
          onProfileSaved={async () => {
            await loadUserRecords(user);
          }}
          onSignOut={handleSignOut}
          onOpenQr={() => setQrOpen(true)}
          isAdminUser={isAdminUser && isCredentialAuth}
          onOpenAdmin={handleOpenAdminLogin}
          isDispatcherUser={Boolean(dispatcherRecord?.isActive && isCredentialAuth)}
          onOpenDispatcher={handleOpenAdminLogin}
          theme={theme}
          onToggleTheme={handleToggleTheme}
          onOpenTour={() => setTourOpen(true)}
          initialGroupCode={initialGroupCode}
          onClearInitialGroupCode={clearInitialGroupCode}
        />
      ) : (
        <WelcomeScreen
          language={language}
          onToggleLanguage={setLanguage}
          onSelectRole={handleSelectRole}
          onOpenQr={() => setQrOpen(true)}
          routes={routes}
          isAdminUser={isAdminUser && isCredentialAuth}
          onOpenAdmin={handleOpenAdminLogin}
          onOpenAdminLogin={handleOpenAdminLogin}
          authLoading={authLoading}
          isSignedIn={Boolean(user)}
          theme={theme}
          onToggleTheme={handleToggleTheme}
          onOpenTour={() => setTourOpen(true)}
        />
      )}

      <CredentialLoginModal
        open={credModalMode !== null}
        mode={credModalMode ?? 'driver'}
        language={language}
        onClose={() => {
          pendingRoleRef.current = null;
          setCredModalMode(null);
        }}
        onSuccess={handleCredentialSuccess}
      />
      <OnboardingTourModal
        open={tourOpen}
        appLanguage={language}
        onChangeAppLanguage={setLanguage}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        onClose={handleCloseTour}
      />
      <QrShareModal open={qrOpen} onClose={() => setQrOpen(false)} language={language} />
      <OfflineIndicator language={language} />
    </ErrorBoundary>
  );
}
