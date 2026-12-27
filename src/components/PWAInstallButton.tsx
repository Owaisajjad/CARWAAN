import React, { useState } from 'react';
import { Download, WifiOff, X } from 'lucide-react';
import { usePWAInstall } from '../lib/hooks/usePWAInstall';
import { useOnlineStatus } from '../lib/hooks/useOnlineStatus';
import type { Language } from '../lib/types';

export const PWAInstallButton: React.FC<{ language: Language; compact?: boolean }> = ({
  language,
  compact = false,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  const isUrdu = language === 'ur';
  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className={`inline-flex items-center justify-center gap-2 min-h-[40px] rounded-xl border border-[#DCE3DF] bg-white text-[#14201B] font-semibold hover:bg-[#E7F0EC] transition-colors whitespace-nowrap shrink-0 ${
          compact ? 'px-3 py-1.5 text-xs' : 'px-4 py-2 text-sm'
        }`}
      >
        <Download className="w-4 h-4 text-[#0E4D3A]" />
        <span>{isUrdu ? 'ایپ انسٹال کریں' : 'Install App'}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={`inline-flex items-center justify-center gap-2 min-h-[40px] rounded-xl border border-[#DCE3DF] bg-white text-[#14201B] font-semibold hover:bg-[#E7F0EC] transition-colors whitespace-nowrap shrink-0 ${
            compact ? 'px-3 py-1.5 text-xs' : 'px-4 py-2 text-sm'
          }`}
        >
          <Download className="w-4 h-4 text-[#0E4D3A]" />
          <span>{isUrdu ? 'آئی فون پر انسٹال' : 'Install on iOS'}</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div className="w-full max-w-sm rounded-2xl bg-white border border-[#DCE3DF] p-6 space-y-4">
              <div className="flex items-center justify-between gap-4">
                <h3 className="text-lg font-bold text-[#14201B]">
                  {isUrdu ? 'آئی فون / آئی پیڈ پر انسٹال کریں' : 'Install on iPhone / iPad'}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Close"
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl hover:bg-[#F6F8F6]"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <p className="text-sm text-[#52635B] leading-relaxed">
                {isUrdu
                  ? '1. سفاری کے شیئر بٹن پر ٹیپ کریں۔ 2. نیچے جا کر "Add to Home Screen" منتخب کریں۔'
                  : '1. Tap the Share button in Safari. 2. Scroll down and tap Add to Home Screen.'}
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full min-h-[44px] rounded-xl bg-[#0E4D3A] text-white text-sm font-semibold"
              >
                {isUrdu ? 'بند کریں' : 'Close'}
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const OfflineIndicator: React.FC<{ language: Language }> = ({ language }) => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-20 md:bottom-5 left-4 right-4 md:left-auto md:right-6 md:max-w-sm z-50 flex items-center gap-2.5 rounded-xl bg-[#9A3412] px-4 py-3 text-xs font-medium text-white shadow-lg"
    >
      <WifiOff className="w-4 h-4 shrink-0" />
      <span>
        {language === 'ur'
          ? 'آف لائن — انٹرنیٹ بحال ہونے پر بکنگ محفوظ ہوگی۔'
          : 'Offline — reconnect to submit or sync ride updates.'}
      </span>
    </div>
  );
};
