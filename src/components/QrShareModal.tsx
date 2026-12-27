import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Copy, Check, Download, X } from 'lucide-react';
import type { Language } from '../lib/types';

interface Props {
  open: boolean;
  onClose: () => void;
  language: Language;
}

export const QrShareModal: React.FC<Props> = ({ open, onClose, language }) => {
  const [dataUrl, setDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const appUrl = typeof window !== 'undefined' ? window.location.origin : '';
  const isUrdu = language === 'ur';

  useEffect(() => {
    if (!open || !appUrl) return;
    QRCode.toDataURL(appUrl, {
      width: 320,
      margin: 2,
      color: { dark: '#0E4D3A', light: '#FFFFFF' },
    })
      .then(setDataUrl)
      .catch(() => setDataUrl(''));
  }, [open, appUrl]);

  if (!open) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(appUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
      <div className="w-full max-w-md rounded-2xl bg-white border border-[#DCE3DF] p-6 space-y-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 className="text-xl font-bold text-[#14201B]">
              {isUrdu ? 'کارواں کیو آر کوڈ' : 'CARwaan QR Code'}
            </h3>
            <p className="text-sm text-[#52635B] mt-1">
              {isUrdu
                ? 'گاڑیوں، اسٹینڈز یا سوسائٹی گیٹ پر پرنٹ کر کے لگائیں۔'
                : 'Print or share so passengers and drivers open the web app directly.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl hover:bg-[#F6F8F6] text-[#14201B]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex flex-col items-center justify-center bg-[#F6F8F6] border border-[#DCE3DF] rounded-2xl p-6">
          {dataUrl ? (
            <img src={dataUrl} alt="CARwaan App QR Code" className="w-52 h-52 rounded-xl bg-white p-2" />
          ) : (
            <div className="w-52 h-52 flex items-center justify-center text-sm text-[#52635B]">
              {isUrdu ? 'تیار ہو رہا ہے...' : 'Generating QR...'}
            </div>
          )}
          <p className="mt-3 text-xs font-mono text-[#52635B] break-all text-center">{appUrl}</p>
        </div>

        <p className="text-xs text-[#52635B] leading-relaxed">
          {isUrdu
            ? 'اسکین کرنے والے صارف صرف مسافر یا ڈرائیور منتخب کر سکتے ہیں۔ ایڈمن رسائی عوامی طور پر دستیاب نہیں ہے۔'
            : 'Scanning opens Passenger or Driver entry only. Admin access is never exposed through public role selection. No APK download needed to start.'}
        </p>

        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={handleCopy}
            className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-[#DCE3DF] bg-white text-[#14201B] text-sm font-semibold hover:bg-[#F6F8F6]"
          >
            {copied ? <Check className="w-4 h-4 text-[#0E4D3A]" /> : <Copy className="w-4 h-4" />}
            <span>{copied ? (isUrdu ? 'کاپی ہو گیا' : 'Copied') : isUrdu ? 'لنک کاپی کریں' : 'Copy Link'}</span>
          </button>
          <a
            href={dataUrl || '#'}
            download="carwaan-nowshera-qr.png"
            className={`min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#0E4D3A] text-white text-sm font-semibold hover:bg-[#0B3E2F] ${
              !dataUrl ? 'pointer-events-none opacity-50' : ''
            }`}
          >
            <Download className="w-4 h-4" />
            <span>{isUrdu ? 'ڈاؤن لوڈ PNG' : 'Download PNG'}</span>
          </a>
        </div>
      </div>
    </div>
  );
};
