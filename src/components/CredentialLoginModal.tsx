import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, KeyRound, Lock, Mail, ShieldCheck, User as UserIcon, X } from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  formatUserFriendlyError,
  registerDriverWithCredentials,
  requestPasswordReset,
  signInWithCredentials,
} from '../lib/firebase';
import type { Language } from '../lib/types';

export type CredentialMode = 'driver' | 'admin';
type FormTab = 'signin' | 'signup' | 'reset';

interface Props {
  open: boolean;
  mode: CredentialMode;
  language: Language;
  onClose: () => void;
  onSuccess: (user: User, mode: CredentialMode, isNewSignup: boolean) => Promise<void> | void;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const CredentialLoginModal: React.FC<Props> = ({
  open,
  mode,
  language,
  onClose,
  onSuccess,
}) => {
  const isUrdu = language === 'ur';
  const [tab, setTab] = useState<FormTab>('signin');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (open) {
      setTab('signin');
      setPassword('');
      setConfirmPassword('');
      setShowPassword(false);
      setError('');
      setNotice('');
    }
  }, [open, mode]);

  if (!open) return null;

  const isDriver = mode === 'driver';
  const title = isDriver
    ? isUrdu
      ? 'ڈرائیور لاگ ان'
      : 'Driver Login'
    : isUrdu
      ? 'ایڈمن اور ڈسپیچر لاگ ان'
      : 'Admin & Dispatcher Login';

  const subtitle = isDriver
    ? isUrdu
      ? 'اپنی ڈرائیور ای میل اور پاس ورڈ سے سائن ان کریں یا نیا اکاؤنٹ بنائیں۔'
      : 'Sign in with your driver email and password, or create a new driver account.'
    : isUrdu
      ? 'صرف مجاز ایڈمن یا ڈسپیچر اکاؤنٹ کے لیے۔ پاس ورڈ سیٹ کرنے کے لیے "پاس ورڈ بھول گئے؟" استعمال کریں۔'
      : 'Authorized Admin or Dispatcher accounts only. If your account previously used Google, click Forgot password to set one.';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');

    const cleanEmail = email.trim().toLowerCase();
    if (!EMAIL_REGEX.test(cleanEmail)) {
      setError(isUrdu ? 'براہِ کرم درست ای میل ایڈریس درج کریں۔' : 'Please enter a valid email address.');
      return;
    }

    if (tab === 'reset') {
      setSubmitting(true);
      try {
        await requestPasswordReset(cleanEmail);
        setNotice(
          isUrdu
            ? 'اگر یہ ای میل موجود ہے تو پاس ورڈ ری سیٹ لنک بھیج دیا گیا ہے۔ اپنا ان باکس اور اسپیم فولڈر چیک کریں۔'
            : 'If an account exists for this email, a password reset link has been sent. Please check your inbox and spam folder.',
        );
      } catch (err) {
        setError(formatUserFriendlyError(err, isUrdu));
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (tab === 'signup' && isDriver) {
      if (fullName.trim().length < 2) {
        setError(isUrdu ? 'براہِ کرم اپنا پورا نام درج کریں۔' : 'Please enter your full name.');
        return;
      }
      if (password.length < 6) {
        setError(
          isUrdu ? 'پاس ورڈ کم از کم 6 حروف کا ہونا چاہیے۔' : 'Password must be at least 6 characters.',
        );
        return;
      }
      if (password !== confirmPassword) {
        setError(isUrdu ? 'دونوں پاس ورڈ مماثل نہیں ہیں۔' : 'Passwords do not match.');
        return;
      }

      setSubmitting(true);
      try {
        const createdUser = await registerDriverWithCredentials(cleanEmail, password, fullName.trim());
        await onSuccess(createdUser, 'driver', true);
      } catch (err) {
        setError(formatUserFriendlyError(err, isUrdu));
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (!password) {
      setError(isUrdu ? 'براہِ کرم اپنا پاس ورڈ درج کریں۔' : 'Please enter your password.');
      return;
    }

    setSubmitting(true);
    try {
      const signedInUser = await signInWithCredentials(cleanEmail, password);
      await onSuccess(signedInUser, mode, false);
    } catch (err) {
      setError(formatUserFriendlyError(err, isUrdu));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0B1E17]/60 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cred-login-title"
    >
      <div className="w-full max-w-md bg-white rounded-2xl border border-[#DCE3DF] shadow-xl overflow-hidden">
        <div className="px-6 pt-5 pb-4 border-b border-[#DCE3DF] flex items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 text-[#0E4D3A]">
              {isDriver ? (
                <KeyRound className="w-5 h-5 shrink-0" />
              ) : (
                <ShieldCheck className="w-5 h-5 shrink-0" />
              )}
              <h2 id="cred-login-title" className="text-lg font-extrabold text-[#14201B]">
                {title}
              </h2>
            </div>
            <p className="text-xs text-[#52635B] leading-relaxed">{subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isUrdu ? 'بند کریں' : 'Close'}
            className="p-1.5 rounded-lg text-[#52635B] hover:bg-[#E7F0EC] hover:text-[#14201B] transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-6 py-5 space-y-4">
          {/* Tabs: Drivers get Sign In + Create Account; Admins get Sign In only */}
          {isDriver && tab !== 'reset' && (
            <div className="grid grid-cols-2 p-1 rounded-xl bg-[#F6F8F6] border border-[#DCE3DF]">
              <button
                type="button"
                onClick={() => {
                  setTab('signin');
                  setError('');
                  setNotice('');
                }}
                className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors ${
                  tab === 'signin'
                    ? 'bg-white text-[#0E4D3A] shadow-sm border border-[#DCE3DF]'
                    : 'text-[#52635B] hover:text-[#14201B]'
                }`}
              >
                {isUrdu ? 'سائن ان' : 'Sign In'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('signup');
                  setError('');
                  setNotice('');
                }}
                className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors ${
                  tab === 'signup'
                    ? 'bg-white text-[#0E4D3A] shadow-sm border border-[#DCE3DF]'
                    : 'text-[#52635B] hover:text-[#14201B]'
                }`}
              >
                {isUrdu ? 'نیا ڈرائیور اکاؤنٹ' : 'Create Driver Account'}
              </button>
            </div>
          )}

          {error && (
            <div className="rounded-xl bg-[#FEF2F2] border border-[#FECACA] px-3.5 py-2.5 text-xs text-[#991B1B] leading-relaxed">
              {error}
            </div>
          )}

          {notice && (
            <div className="rounded-xl bg-[#E7F0EC] border border-[#B8D2C6] px-3.5 py-2.5 text-xs text-[#0E4D3A] leading-relaxed">
              {notice}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3.5" noValidate>
            {tab === 'signup' && isDriver && (
              <div className="space-y-1">
                <label htmlFor="cred-name" className="block text-xs font-semibold text-[#14201B]">
                  {isUrdu ? 'پورا نام' : 'Full Name'}
                </label>
                <div className="relative">
                  <UserIcon className="w-4 h-4 text-[#52635B] absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
                  <input
                    id="cred-name"
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    autoComplete="name"
                    placeholder={isUrdu ? 'مثال: احمد خان' : 'e.g. Ahmad Khan'}
                    className="w-full min-h-[44px] ps-9 pe-3 rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] text-sm text-[#14201B] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0E4D3A]/30 focus:border-[#0E4D3A]"
                  />
                </div>
              </div>
            )}

            <div className="space-y-1">
              <label htmlFor="cred-email" className="block text-xs font-semibold text-[#14201B]">
                {isUrdu ? 'ای میل ایڈریس' : 'Email Address'}
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-[#52635B] absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
                <input
                  id="cred-email"
                  type="email"
                  dir="ltr"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                  placeholder="name@example.com"
                  className="w-full min-h-[44px] ps-9 pe-3 rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] text-sm text-[#14201B] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0E4D3A]/30 focus:border-[#0E4D3A]"
                />
              </div>
            </div>

            {tab !== 'reset' && (
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="cred-password" className="block text-xs font-semibold text-[#14201B]">
                    {isUrdu ? 'پاس ورڈ' : 'Password'}
                  </label>
                  {tab === 'signin' && (
                    <button
                      type="button"
                      onClick={() => {
                        setTab('reset');
                        setError('');
                        setNotice('');
                      }}
                      className="text-[11px] font-semibold text-[#0E4D3A] hover:underline"
                    >
                      {isUrdu ? 'پاس ورڈ بھول گئے؟' : 'Forgot password?'}
                    </button>
                  )}
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#52635B] absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
                  <input
                    id="cred-password"
                    type={showPassword ? 'text' : 'password'}
                    dir="ltr"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete={tab === 'signup' ? 'new-password' : 'current-password'}
                    placeholder={tab === 'signup' ? (isUrdu ? 'کم از کم 6 حروف' : 'At least 6 characters') : '••••••••'}
                    className="w-full min-h-[44px] ps-9 pe-10 rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] text-sm text-[#14201B] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0E4D3A]/30 focus:border-[#0E4D3A]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute top-1/2 -translate-y-1/2 end-2.5 p-1 text-[#52635B] hover:text-[#14201B]"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            )}

            {tab === 'signup' && isDriver && (
              <div className="space-y-1">
                <label htmlFor="cred-confirm-password" className="block text-xs font-semibold text-[#14201B]">
                  {isUrdu ? 'پاس ورڈ کی تصدیق کریں' : 'Confirm Password'}
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#52635B] absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
                  <input
                    id="cred-confirm-password"
                    type={showPassword ? 'text' : 'password'}
                    dir="ltr"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    autoComplete="new-password"
                    placeholder="••••••••"
                    className="w-full min-h-[44px] ps-9 pe-3 rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] text-sm text-[#14201B] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0E4D3A]/30 focus:border-[#0E4D3A]"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-[#0E4D3A] text-white text-sm font-semibold hover:bg-[#0B3E2F] disabled:opacity-60 transition-colors"
            >
              {submitting
                ? isUrdu
                  ? 'انتظار کریں...'
                  : 'Please wait...'
                : tab === 'reset'
                  ? isUrdu
                    ? 'ری سیٹ لنک بھیجیں'
                    : 'Send Reset Link'
                  : tab === 'signup'
                    ? isUrdu
                      ? 'ڈرائیور اکاؤنٹ بنائیں'
                      : 'Create Driver Account'
                    : isDriver
                      ? isUrdu
                        ? 'ڈرائیور سائن ان کریں'
                        : 'Sign In as Driver'
                      : isUrdu
                        ? 'ایڈمن سائن ان کریں'
                        : 'Sign In to Dispatch'}
            </button>
          </form>

          {tab === 'reset' && (
            <button
              type="button"
              onClick={() => {
                setTab('signin');
                setError('');
                setNotice('');
              }}
              className="w-full text-center text-xs font-semibold text-[#0E4D3A] hover:underline"
            >
              {isUrdu ? 'سائن ان پر واپس جائیں' : 'Back to Sign In'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
