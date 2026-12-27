import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Car,
  Check,
  MapPin,
  Moon,
  Navigation,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import type { Language } from '../lib/types';

export type TourLanguage = 'en' | 'ur' | 'ps';

interface TourStep {
  icon: React.ComponentType<{ className?: string }>;
  accentBg: string;
  accentText: string;
  title: Record<TourLanguage, string>;
  body: Record<TourLanguage, string>;
  highlight: Record<TourLanguage, string>;
}

const TOUR_STEPS: TourStep[] = [
  {
    icon: Car,
    accentBg: 'bg-[#E7F0EC]',
    accentText: 'text-[#0E4D3A]',
    title: {
      en: 'Welcome to CARwaan Nowshera',
      ur: 'کاروان نوشہرہ میں خوش آمدید',
      ps: 'کاروان نوښار ته ښه راغلاست',
    },
    body: {
      en: 'Book reliable local rides across Hakim Abad, Nowshera City, Cantt, ASC Colony, Armour Colony, and Aman Garh — by Bike, Car, or Rickshaw.',
      ur: 'حکیم آباد، نوشہرہ سٹی، کینٹ، اے ایس سی کالونی، آرمر کالونی اور امان گڑھ میں بائیک، کار یا رکشہ آسانی سے بک کریں۔',
      ps: 'په حکیم‌آباد، نوښار ښار، کینټ، اے اېس سي کالونۍ، آرمر کالونۍ او امان‌ګړ کې موټرسایکل، موټر یا رکشہ په اسانۍ بک کړئ.',
    },
    highlight: {
      en: '35 Nowshera localities included',
      ur: 'نوشہرہ کے 35 علاقے شامل ہیں',
      ps: 'د نوښار ۳۵ سیمې پکې شاملې دي',
    },
  },
  {
    icon: MapPin,
    accentBg: 'bg-[#FDF3E3]',
    accentText: 'text-[#C26E08]',
    title: {
      en: 'Choose Locations & Instant Fare',
      ur: 'لوکیشن چنیں اور فوری کرایہ دیکھیں',
      ps: 'پته وټاکئ او کرایه سمدلاسه وګورئ',
    },
    body: {
      en: 'Start typing your pickup and dropoff to get instant area suggestions, or tap Drop Pin right on the live map. The app suggests a fare at Rs. 20 per km — and you can propose a custom fare too.',
      ur: 'پک اپ اور منزل لکھنا شروع کریں یا نقشے پر پن لگائیں۔ کرایہ 20 روپے فی کلومیٹر خودکار تجویز ہوتا ہے، اور آپ اپنی مرضی کا کرایہ بھی پیش کر سکتے ہیں۔',
      ps: 'د پک‌اپ او منزل نوم ولیکئ یا پر نقشه پن (Pin) کېږدئ. کرایه ۲۰ روپۍ فی کلومیټر محاسبه کېږي، او تاسو خپله کرایه هم وړاندیز کولی شئ.',
    },
    highlight: {
      en: 'Standard rate: Rs. 20 / km + custom offer',
      ur: 'معمول کرایہ: 20 روپے فی کلومیٹر + کسٹم آفر',
      ps: 'معمولي نرخ: ۲۰ روپۍ / کلومیټر + خپل وړاندیز',
    },
  },
  {
    icon: Users,
    accentBg: 'bg-[#E7F0EC]',
    accentText: 'text-[#0E4D3A]',
    title: {
      en: 'Respectful Seating & Group Trips',
      ur: 'علیحدہ سیٹنگ اور گروپ سفر',
      ps: 'جلا ناسته او ګروپي سفرونه',
    },
    body: {
      en: 'Women, Men, and Family/Group bookings are strictly kept separate and never mixed with unrelated riders. Always enter the exact passenger count for group trips.',
      ur: 'خواتین، مرد اور فیملی/گروپ بکنگز کو سختی سے الگ رکھا جاتا ہے اور غیر متعلقہ مسافروں کے ساتھ نہیں ملایا جاتا۔ گروپ سفر میں مسافروں کی صحیح تعداد ضرور لکھیں۔',
      ps: 'د ښځو، نارینه وو او فیملي/ګروپ سفرونه په کلکه جلا ساتل کېږي او له بې‌اړیکې سپرلیو سره نه ګډېږي. د ګروپي سفر لپاره د مسافرو کره شمېر ضرور ولیکئ.',
    },
    highlight: {
      en: 'Women · Men · Family / Group',
      ur: 'خواتین · مردانہ · فیملی / گروپ',
      ps: 'ښځې · نارینه · فیملي / ګروپ',
    },
  },
  {
    icon: Navigation,
    accentBg: 'bg-[#E7F0EC]',
    accentText: 'text-[#0E4D3A]',
    title: {
      en: 'Driver Offers, Live GPS & Chat',
      ur: 'ڈرائیور آفرز، لائیو لوکیشن اور چیٹ',
      ps: 'د ډرایورانو وړاندیزونه، ژوندۍ نقشه او چټ',
    },
    body: {
      en: 'Approved drivers see ride requests on their map and can accept your fare or send a counter-offer. Once confirmed, share live GPS and chat privately in-app.',
      ur: 'منظور شدہ ڈرائیور نقشے پر آپ کی درخواست دیکھ کر کرایہ قبول کر سکتے ہیں یا اپنا کرایہ پیش کر سکتے ہیں۔ تصدیق کے بعد لائیو GPS اور محفوظ چیٹ دستیاب ہوتی ہے۔',
      ps: 'منل شوي ډرایوران پر نقشه ستاسو غوښتنه ويني، ستاسو کرایه مني یا خپل وړاندیز لېږي. له تایید وروسته ژوندۍ نقشه (GPS) او خوندي چټ خلاصېږي.',
    },
    highlight: {
      en: 'Pick the driver offer that suits you best',
      ur: 'اپنی پسند کی ڈرائیور آفر منتخب کریں',
      ps: 'د خپلې خوښې ډرایور وړاندیز غوره کړئ',
    },
  },
  {
    icon: ShieldCheck,
    accentBg: 'bg-[#FDF3E3]',
    accentText: 'text-[#C26E08]',
    title: {
      en: 'Easy Sign-In & Black Theme',
      ur: 'آسان لاگ اِن اور بلیک تھیم',
      ps: 'اسانه ننوتل او تور تھیم',
    },
    body: {
      en: 'Passengers sign in quickly with Google. Drivers, Admins, and Dispatchers sign in securely with Email & Password. Switch to the Black Theme anytime from the moon icon at the top.',
      ur: 'مسافر گوگل سے فوراً لاگ اِن کر سکتے ہیں۔ ڈرائیور اور ایڈمن/ڈسپیچر ای میل اور پاس ورڈ سے محفوظ لاگ اِن کریں۔ اوپر چاند والے بٹن سے بلیک تھیم آن کریں۔',
      ps: 'مسافر د ګوګل (Google) له لارې ژر ننوځي. ډرایوران او اېډمن/ډسپیچر په ایمیل او پاسورډ خوندي ننوځي. د پورته سپوږمۍ تڼۍ څخه تور تھیم (Black Theme) فعال کړئ.',
    },
    highlight: {
      en: 'Replay this tour anytime from the header',
      ur: 'یہ ٹور کسی بھی وقت ہیڈر سے دوبارہ دیکھیں',
      ps: 'دا لارښود هر وخت له سرلیک څخه بیا کتلی شئ',
    },
  },
];

const UI_TEXT: Record<
  TourLanguage,
  {
    skip: string;
    back: string;
    next: string;
    done: string;
    darkTip: string;
    stepLabel: string;
  }
> = {
  en: {
    skip: 'Skip',
    back: 'Back',
    next: 'Next',
    done: 'Get Started',
    darkTip: 'Black Theme',
    stepLabel: 'Quick Tour',
  },
  ur: {
    skip: 'چھوڑیں',
    back: 'پیچھے',
    next: 'اگلا',
    done: 'شروع کریں',
    darkTip: 'بلیک تھیم',
    stepLabel: 'مختصر رہنمائی',
  },
  ps: {
    skip: 'پرېږدئ',
    back: 'شاته',
    next: 'بل ګام',
    done: 'پیل وکړئ',
    darkTip: 'تور تھیم',
    stepLabel: 'لنډ لارښود',
  },
};

interface Props {
  open: boolean;
  appLanguage: Language;
  onChangeAppLanguage: (lang: Language) => void;
  theme: 'light' | 'black';
  onToggleTheme: () => void;
  onClose: () => void;
}

export const OnboardingTourModal: React.FC<Props> = ({
  open,
  appLanguage,
  onChangeAppLanguage,
  theme,
  onToggleTheme,
  onClose,
}) => {
  const [stepIndex, setStepIndex] = useState(0);
  const [tourLang, setTourLang] = useState<TourLanguage>(() => {
    try {
      const saved = localStorage.getItem('carwaan_tour_lang');
      if (saved === 'en' || saved === 'ur' || saved === 'ps') return saved;
    } catch {
      // Ignore storage error
    }
    return appLanguage === 'ur' ? 'ur' : 'en';
  });

  useEffect(() => {
    if (open) {
      setStepIndex(0);
    }
  }, [open]);

  const isRtl = tourLang === 'ur' || tourLang === 'ps';
  const fontClass =
    tourLang === 'ur' ? 'font-urdu-text' : tourLang === 'ps' ? 'font-pashto' : '';

  const isLast = stepIndex === TOUR_STEPS.length - 1;
  const step = TOUR_STEPS[stepIndex];
  const Icon = step.icon;
  const labels = UI_TEXT[tourLang];

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowRight') {
        if (isRtl) {
          setStepIndex((i) => Math.max(0, i - 1));
        } else {
          setStepIndex((i) => Math.min(TOUR_STEPS.length - 1, i + 1));
        }
      } else if (e.key === 'ArrowLeft') {
        if (isRtl) {
          setStepIndex((i) => Math.min(TOUR_STEPS.length - 1, i + 1));
        } else {
          setStepIndex((i) => Math.max(0, i - 1));
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, isRtl, onClose]);

  if (!open) return null;

  const handleSelectTourLang = (lang: TourLanguage) => {
    setTourLang(lang);
    try {
      localStorage.setItem('carwaan_tour_lang', lang);
    } catch {
      // Ignore storage error
    }
    if (lang === 'en' || lang === 'ur') {
      onChangeAppLanguage(lang);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="CARwaan guided tour"
    >
      <div
        dir={isRtl ? 'rtl' : 'ltr'}
        className={`w-full max-w-lg rounded-2xl bg-white border border-[#DCE3DF] shadow-2xl overflow-hidden ${fontClass}`}
      >
        {/* Top bar: Language switcher + theme toggle + close */}
        <div className="px-4 py-3 border-b border-[#DCE3DF] bg-[#F6F8F6] flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center rounded-xl border border-[#DCE3DF] bg-white p-0.5">
            {(
              [
                ['en', 'English'],
                ['ur', 'اردو'],
                ['ps', 'پښتو'],
              ] as [TourLanguage, string][]
            ).map(([code, label]) => (
              <button
                key={code}
                type="button"
                onClick={() => handleSelectTourLang(code)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  tourLang === code
                    ? 'bg-[#0E4D3A] text-white'
                    : 'text-[#52635B] hover:text-[#14201B]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onToggleTheme}
              title={labels.darkTip}
              aria-label="Toggle black theme"
              className={`min-h-[34px] px-2.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                theme === 'black'
                  ? 'border-[#0E4D3A] bg-[#E7F0EC] text-[#0E4D3A]'
                  : 'border-[#DCE3DF] bg-white text-[#14201B] hover:bg-[#E7F0EC]'
              }`}
            >
              <Moon className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{labels.darkTip}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label={labels.skip}
              className="min-h-[34px] min-w-[34px] rounded-lg hover:bg-[#E7F0EC] flex items-center justify-center text-[#52635B]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Step body */}
        <div className="p-6 md:p-7 space-y-5">
          <div className="flex items-center justify-between gap-3">
            <div
              className={`w-12 h-12 rounded-2xl ${step.accentBg} ${step.accentText} flex items-center justify-center shrink-0`}
            >
              <Icon className="w-6 h-6" />
            </div>
            <span className="text-xs font-mono font-semibold text-[#52635B] tabular-nums">
              {labels.stepLabel} · {stepIndex + 1} / {TOUR_STEPS.length}
            </span>
          </div>

          <div className="space-y-2.5">
            <h2 className="text-xl md:text-2xl font-extrabold text-[#14201B] leading-snug">
              {step.title[tourLang]}
            </h2>
            <p className="text-sm text-[#52635B] leading-relaxed">
              {step.body[tourLang]}
            </p>
          </div>

          <div className="rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-4 py-2.5 text-xs font-semibold text-[#0E4D3A]">
            {step.highlight[tourLang]}
          </div>

          {/* Step dots */}
          <div className="flex items-center justify-center gap-2 pt-1">
            {TOUR_STEPS.map((_, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => setStepIndex(idx)}
                aria-label={`Step ${idx + 1}`}
                className={`h-2 rounded-full transition-all ${
                  idx === stepIndex
                    ? 'w-7 bg-[#0E4D3A]'
                    : 'w-2 bg-[#DCE3DF] hover:bg-[#52635B]'
                }`}
              />
            ))}
          </div>
        </div>

        {/* Footer controls */}
        <div className="px-6 py-4 border-t border-[#DCE3DF] bg-[#F6F8F6] flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={stepIndex === 0 ? onClose : () => setStepIndex((i) => i - 1)}
            className="min-h-[42px] px-4 rounded-xl border border-[#DCE3DF] bg-white text-xs font-semibold text-[#14201B] hover:bg-[#E7F0EC] inline-flex items-center gap-1.5"
          >
            {stepIndex === 0 ? (
              <span>{labels.skip}</span>
            ) : (
              <>
                {isRtl ? <ArrowRight className="w-3.5 h-3.5" /> : <ArrowLeft className="w-3.5 h-3.5" />}
                <span>{labels.back}</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={isLast ? onClose : () => setStepIndex((i) => i + 1)}
            className="min-h-[42px] px-5 rounded-xl bg-[#0E4D3A] text-white text-xs font-semibold hover:bg-[#0B3E2F] inline-flex items-center gap-1.5"
          >
            <span>{isLast ? labels.done : labels.next}</span>
            {isLast ? (
              <Check className="w-3.5 h-3.5" />
            ) : isRtl ? (
              <ArrowLeft className="w-3.5 h-3.5" />
            ) : (
              <ArrowRight className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
