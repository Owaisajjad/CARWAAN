import React from 'react';
import { STATUS_LABELS } from '../lib/constants';
import type { BookingStatus, Language } from '../lib/types';

export const BookingStatusText: React.FC<{ status: BookingStatus; language: Language }> = ({
  status,
  language,
}) => {
  const meta = STATUS_LABELS[status] ?? { en: status, ur: status, tone: 'neutral' as const };
  const colorClass =
    meta.tone === 'emerald'
      ? 'text-[#0E4D3A]'
      : meta.tone === 'amber'
        ? 'text-[#9A5806]'
        : meta.tone === 'rose'
          ? 'text-[#991B1B]'
          : 'text-[#52635B]';

  return (
    <span className={`text-sm font-semibold ${colorClass} whitespace-nowrap`}>
      {language === 'ur' ? meta.ur : meta.en}
    </span>
  );
};
