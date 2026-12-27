import React from 'react';
import { ArrowRight, QrCode, ShieldCheck, MapPin, Users, MessageSquare, Moon, Sun, HelpCircle } from 'lucide-react';
import {
  HERO_RICKSHAW_IMAGE,
  NOWSHERA_CORRIDOR_IMAGE,
  PILOT_LANDMARKS,
} from '../lib/constants';
import { getCopy } from '../lib/i18n';
import { PWAInstallButton } from './PWAInstallButton';
import type { Language, RouteRecord } from '../lib/types';

interface Props {
  language: Language;
  onToggleLanguage: (lang: Language) => void;
  onSelectRole: (role: 'passenger' | 'driver') => void;
  onOpenQr: () => void;
  routes: RouteRecord[];
  isAdminUser: boolean;
  onOpenAdmin: () => void;
  onOpenAdminLogin: () => void;
  authLoading: boolean;
  isSignedIn: boolean;
  theme: 'light' | 'black';
  onToggleTheme: () => void;
  onOpenTour: () => void;
}

export const WelcomeScreen: React.FC<Props> = ({
  language,
  onToggleLanguage,
  onSelectRole,
  onOpenQr,
  routes,
  isAdminUser,
  onOpenAdmin,
  onOpenAdminLogin,
  authLoading,
  isSignedIn,
  theme,
  onToggleTheme,
  onOpenTour,
}) => {
  const copy = getCopy(language);
  const isUrdu = language === 'ur';
  const activeRoutes = routes.filter((r) => r.isActive);

  return (
    <div className="min-h-screen bg-[#F6F8F6] text-[#14201B]">
      {/* Clean 3-zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-[#DCE3DF]">
        <div className="max-w-7xl mx-auto px-4 md:px-8 h-16 flex items-center justify-between gap-8">
          <a href="#top" className="text-xl font-extrabold tracking-tight text-[#0E4D3A] whitespace-nowrap shrink-0">
            {copy.brand}
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#52635B]">
            <a href="#routes" className="hover:text-[#14201B] transition-colors whitespace-nowrap shrink-0">
              {isUrdu ? 'روٹس' : 'Routes'}
            </a>
            <a href="#seating" className="hover:text-[#14201B] transition-colors whitespace-nowrap shrink-0">
              {isUrdu ? 'سیٹنگ اصول' : 'Seating Rule'}
            </a>
            <a href="#how" className="hover:text-[#14201B] transition-colors whitespace-nowrap shrink-0">
              {isUrdu ? 'طریقہ کار' : 'How It Works'}
            </a>
            <button
              type="button"
              onClick={onOpenQr}
              className="hover:text-[#14201B] transition-colors whitespace-nowrap shrink-0"
            >
              {copy.qrShare}
            </button>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenTour}
              title={isUrdu ? 'رہنمائی ٹور (اردو / انگریزی / پشتو)' : 'Guided Tour (EN / اردو / پښتو)'}
              aria-label="Open guided tour"
              className="min-h-[40px] px-2.5 py-1.5 rounded-xl border border-[#DCE3DF] text-xs font-semibold text-[#14201B] hover:bg-[#E7F0EC] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <HelpCircle className="w-4 h-4 text-[#0E4D3A]" />
              <span className="hidden sm:inline">{isUrdu ? 'ٹور' : 'Tour'}</span>
            </button>
            <button
              type="button"
              onClick={onToggleTheme}
              title={theme === 'black' ? 'Switch to light theme' : 'Switch to black theme'}
              aria-label={theme === 'black' ? 'Switch to light theme' : 'Switch to black theme'}
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl border border-[#DCE3DF] text-[#14201B] hover:bg-[#E7F0EC] shrink-0"
            >
              {theme === 'black' ? <Sun className="w-4 h-4 text-[#F5A63B]" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => onToggleLanguage(isUrdu ? 'en' : 'ur')}
              className="min-h-[40px] px-3 py-1.5 rounded-xl border border-[#DCE3DF] text-xs font-semibold text-[#14201B] hover:bg-[#E7F0EC] whitespace-nowrap shrink-0"
            >
              {isUrdu ? 'English' : 'اردو'}
            </button>
            <button
              type="button"
              onClick={() => onSelectRole('passenger')}
              disabled={authLoading}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-[#0E4D3A] text-white text-xs font-semibold hover:bg-[#0B3E2F] transition-colors whitespace-nowrap shrink-0"
            >
              {isUrdu ? 'سفر بک کریں' : 'Book Ride'}
            </button>
          </div>
        </div>
      </header>

      <main id="top" className="max-w-7xl mx-auto px-4 md:px-8 py-8 md:py-14 space-y-16">
        {/* Hero Split */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-center space-y-6">
            <p className="text-sm font-medium text-[#0E4D3A]">
              {copy.tagline} · {copy.pilotRoute}
            </p>
            <h1 className="text-4xl md:text-5xl font-extrabold tracking-tight text-[#14201B] leading-[1.12] [text-wrap:balance]">
              {copy.heroTitle}
            </h1>
            <p className="text-base md:text-lg text-[#52635B] leading-relaxed max-w-xl">
              {copy.heroSubtitle}
            </p>

            <div className="flex flex-col sm:flex-row gap-3 pt-2">
              <button
                type="button"
                onClick={() => onSelectRole('passenger')}
                disabled={authLoading}
                className="min-h-[52px] px-6 py-3 rounded-xl bg-[#0E4D3A] text-white text-sm font-semibold hover:bg-[#0B3E2F] transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
              >
                <span>{copy.continuePassenger}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onSelectRole('driver')}
                disabled={authLoading}
                className="min-h-[52px] px-6 py-3 rounded-xl border border-[#DCE3DF] bg-white text-[#14201B] text-sm font-semibold hover:bg-[#E7F0EC] transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
              >
                <span>{copy.continueDriver}</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <PWAInstallButton language={language} />
              <button
                type="button"
                onClick={onOpenQr}
                className="min-h-[40px] px-4 py-2 rounded-xl border border-[#DCE3DF] bg-white text-xs font-semibold text-[#14201B] hover:bg-[#E7F0EC] inline-flex items-center gap-2 whitespace-nowrap shrink-0"
              >
                <QrCode className="w-4 h-4 text-[#0E4D3A]" />
                <span>{copy.qrShare}</span>
              </button>
              {isSignedIn && isAdminUser ? (
                <button
                  type="button"
                  onClick={onOpenAdmin}
                  className="min-h-[40px] px-4 py-2 rounded-xl bg-[#FDF3E3] text-[#9A5806] border border-[#F3D39B] text-xs font-semibold hover:bg-[#FAE7C7] whitespace-nowrap shrink-0"
                >
                  {copy.openAdmin}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onOpenAdminLogin}
                  disabled={authLoading}
                  className="min-h-[40px] px-4 py-2 rounded-xl border border-[#DCE3DF] bg-white text-xs font-semibold text-[#52635B] hover:text-[#14201B] hover:bg-[#E7F0EC] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <ShieldCheck className="w-4 h-4 text-[#0E4D3A]" />
                  <span>{isUrdu ? 'ایڈمن / ڈسپیچر لاگ ان' : 'Admin / Dispatcher Login'}</span>
                </button>
              )}
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="relative h-72 sm:h-96 lg:h-full min-h-[320px] rounded-3xl overflow-hidden border border-[#DCE3DF] bg-[#E7F0EC]">
              <img
                src={HERO_RICKSHAW_IMAGE}
                alt="Clean green auto-rickshaw on a tree-lined street in northern Pakistan"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#0B1E17]/75 via-[#0B1E17]/15 to-transparent" />
              <div className="absolute bottom-5 left-5 right-5 text-white space-y-1">
                <p className="text-xs font-medium text-white/80">
                  {isUrdu
                    ? 'بائیک · کار · رکشہ'
                    : 'Bike · Car · Rickshaw'}
                </p>
                <p className="text-lg font-bold">
                  {copy.pilotRoute}
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Key Facts Row */}
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 border-y border-[#DCE3DF] py-8">
          <div className="space-y-1">
            <p className="text-xs text-[#52635B]">{isUrdu ? 'سروس ایریا' : 'Service Area'}</p>
            <p className="text-base font-bold text-[#14201B]">Hakim Abad – Nowshera – Aman Garh</p>
          </div>
          <div className="space-y-1">
            <p className="text-xs text-[#52635B]">{isUrdu ? 'سیٹنگ کی پابندی' : 'Seating Policy'}</p>
            <p className="text-base font-bold text-[#14201B]">
              {isUrdu ? 'مرد و خواتین علیحدہ نشستیں' : 'Strict Separate Sections'}
            </p>
          </div>
          <div className="space-y-1">
            <p className="text-xs text-[#52635B]">{isUrdu ? 'کرایہ کا طریقہ' : 'Fare Control'}</p>
            <p className="text-base font-bold text-[#14201B]">
              {isUrdu ? 'فاصلے پر مبنی اسمارٹ کرایہ' : 'Transparent Smart Fares'}
            </p>
          </div>
          <div className="space-y-1">
            <p className="text-xs text-[#52635B]">{isUrdu ? 'زبان کی سہولت' : 'Languages'}</p>
            <p className="text-base font-bold text-[#14201B]">English · Urdu · Roman Urdu</p>
          </div>
        </section>

        {/* Critical Seating & Corridor Section */}
        <section id="seating" className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          <div className="lg:col-span-5">
            <div className="h-64 lg:h-full min-h-[260px] rounded-2xl overflow-hidden border border-[#DCE3DF] bg-[#E7F0EC]">
              <img
                src={NOWSHERA_CORRIDOR_IMAGE}
                alt="Daytime street corridor in Nowshera, Khyber Pakhtunkhwa"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
          </div>
          <div className="lg:col-span-7 bg-white border border-[#DCE3DF] rounded-2xl p-6 md:p-8 flex flex-col justify-center space-y-5">
            <h2 className="text-2xl font-bold text-[#14201B] inline-flex items-center gap-2.5">
              <ShieldCheck className="w-6 h-6 text-[#0E4D3A] shrink-0" />
              <span>{copy.seatingRuleTitle}</span>
            </h2>
            <p className="text-sm md:text-base text-[#52635B] leading-relaxed">
              {copy.seatingRuleBody}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-[#DCE3DF]">
              <div className="space-y-1 pt-2">
                <p className="text-sm font-bold text-[#14201B]">{isUrdu ? 'خواتین نشستیں' : 'Women Section'}</p>
                <p className="text-xs text-[#52635B]">
                  {isUrdu ? 'صرف خواتین مسافروں کے ساتھ میچنگ' : 'Matched only with compatible women riders'}
                </p>
              </div>
              <div className="space-y-1 pt-2">
                <p className="text-sm font-bold text-[#14201B]">{isUrdu ? 'مردانہ نشستیں' : 'Men Section'}</p>
                <p className="text-xs text-[#52635B]">
                  {isUrdu ? 'صرف مرد مسافروں کے ساتھ میچنگ' : 'Matched only with compatible men riders'}
                </p>
              </div>
              <div className="space-y-1 pt-2">
                <p className="text-sm font-bold text-[#14201B]">{isUrdu ? 'فیملی گروپ' : 'Family Group'}</p>
                <p className="text-xs text-[#52635B]">
                  {isUrdu ? 'غیر متعلقہ سواری کے بغیر علیحدہ' : 'Kept separate from unrelated passengers'}
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Routes & How It Works */}
        <section id="routes" className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-6 bg-white border border-[#DCE3DF] rounded-2xl p-6 md:p-8 space-y-5">
            <h2 className="text-xl font-bold text-[#14201B] inline-flex items-center gap-2">
              <MapPin className="w-5 h-5 text-[#0E4D3A]" />
              <span>{isUrdu ? 'فعال روٹس اور مشہور مقامات' : 'Service Routes & Landmarks'}</span>
            </h2>
            {activeRoutes.length > 0 ? (
              <ul className="divide-y divide-[#DCE3DF]">
                {activeRoutes.map((r) => (
                  <li key={r.id} className="py-3 flex items-center justify-between gap-4">
                    <div>
                      <p className="text-sm font-semibold text-[#14201B]">{r.routeName}</p>
                      <p className="text-xs text-[#52635B]">
                        {r.pickupArea} → {r.destinationArea}
                      </p>
                    </div>
                    <span className="text-xs font-mono tabular-nums text-[#52635B] shrink-0">
                      {r.distanceKm} km
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-[#52635B]">
                {isUrdu
                  ? 'ابتدائی روٹ: اے ایس سی ہاؤسنگ سوسائٹی ← شوبرا چوک، نوشہرہ۔'
                  : 'Initial pilot corridor: ASC Housing Society → Shobra Chowk, Nowshera.'}
              </p>
            )}
            <div className="pt-2 border-t border-[#DCE3DF]">
              <p className="text-xs font-semibold text-[#52635B] mb-2">
                {isUrdu ? 'نوشہرہ کے نمایاں اسٹاپس' : 'Key Nowshera Stops'}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs text-[#14201B]">
                {PILOT_LANDMARKS.map((lm) => (
                  <span key={lm.id}>· {isUrdu ? lm.nameUr : lm.name}</span>
                ))}
              </div>
            </div>
          </div>

          <div id="how" className="lg:col-span-6 bg-white border border-[#DCE3DF] rounded-2xl p-6 md:p-8 space-y-5">
            <h2 className="text-xl font-bold text-[#14201B] inline-flex items-center gap-2">
              <Users className="w-5 h-5 text-[#0E4D3A]" />
              <span>{isUrdu ? 'بکنگ کیسے مکمل ہوتی ہے' : 'How Every Booking Works'}</span>
            </h2>
            <ol className="space-y-4 text-sm text-[#52635B]">
              <li className="flex gap-3">
                <span className="font-mono font-semibold text-[#0E4D3A] tabular-nums">01</span>
                <span>
                  {isUrdu
                    ? 'مسافر پک اپ، منزل، تعداد اور سیٹنگ گروپ درج کر کے درخواست بھیجتا ہے (فارم یا اردو/انگلش اسسٹنٹ کے ذریعے)۔'
                    : 'Passenger submits pickup, destination, count, and seating group via form or the Urdu/English assistant.'}
                </span>
              </li>
              <li className="flex gap-3">
                <span className="font-mono font-semibold text-[#0E4D3A] tabular-nums">02</span>
                <span>
                  {isUrdu
                    ? 'ایڈمن درخواست کا جائزہ لے کر منظور کرتا ہے، حتمی کرایہ طے کرتا ہے اور دستیاب ڈرائیور تفویض کرتا ہے۔'
                    : 'Dispatch admin reviews compatibility, sets the final approved fare, and assigns an active driver.'}
                </span>
              </li>
              <li className="flex gap-3">
                <span className="font-mono font-semibold text-[#0E4D3A] tabular-nums">03</span>
                <span>
                  {isUrdu
                    ? 'ڈرائیور سواری قبول کرتا ہے، پھر مسافر حتمی کرایہ قبول کرتا ہے۔ تب ہی سواری تصدیق شدہ (CONFIRMED) ہوتی ہے۔'
                    : 'Driver accepts the assignment, then the passenger accepts the final fare — only then does status become Confirmed.'}
                </span>
              </li>
              <li className="flex gap-3">
                <span className="font-mono font-semibold text-[#0E4D3A] tabular-nums">04</span>
                <span>
                  {isUrdu
                    ? 'سفر کے دوران نجی چیٹ اور لائیو جی پی ایس نقشہ دستیاب رہتا ہے، جو سفر ختم ہوتے ہی بند ہو جاتا ہے۔'
                    : 'During the trip, private booking chat and live GPS tracking open safely and stop automatically when completed.'}
                </span>
              </li>
            </ol>
            <div className="pt-2 border-t border-[#DCE3DF] text-xs text-[#52635B] flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-[#0E4D3A] shrink-0" />
              <span>{copy.farePolicyNote}</span>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-[#DCE3DF] bg-white mt-12">
        <div className="max-w-7xl mx-auto px-4 md:px-8 py-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#52635B]">
          <span>CARwaan · Nowshera, Khyber Pakhtunkhwa, Pakistan</span>
          <div className="flex items-center gap-4">
            <span>ASC Housing Society → Shobra Chowk Pilot</span>
            <button
              type="button"
              onClick={isSignedIn && isAdminUser ? onOpenAdmin : onOpenAdminLogin}
              className="font-semibold text-[#0E4D3A] hover:underline"
            >
              {isUrdu ? 'ایڈمن پورٹل' : 'Admin Login'}
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};
