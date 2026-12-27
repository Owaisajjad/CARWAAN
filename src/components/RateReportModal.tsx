import React, { useState } from 'react';
import { Flag, Star, X } from 'lucide-react';
import { REPORT_CATEGORY_LABELS } from '../lib/constants';
import { submitDriverRating, submitDriverReport } from '../lib/firestoreService';
import { formatUserFriendlyError } from '../lib/firebase';
import type {
  BookingRecord,
  DriverRatingRecord,
  DriverReportCategory,
  Language,
} from '../lib/types';

interface Props {
  booking: BookingRecord;
  initialMode: 'rate' | 'report';
  existingRating?: DriverRatingRecord;
  passengerId: string;
  passengerName: string;
  language: Language;
  onClose: () => void;
  onSubmitted: (message: string) => void;
}

const REPORT_CATEGORIES: DriverReportCategory[] = [
  'seating_violation',
  'fare_issue',
  'unsafe_driving',
  'late_arrival',
  'misconduct',
  'other',
];

export const RateReportModal: React.FC<Props> = ({
  booking,
  initialMode,
  existingRating,
  passengerId,
  passengerName,
  language,
  onClose,
  onSubmitted,
}) => {
  const isUrdu = language === 'ur';
  const canRate = booking.bookingStatus === 'COMPLETED' && !existingRating;
  const [mode, setMode] = useState<'rate' | 'report'>(
    initialMode === 'rate' && canRate ? 'rate' : 'report',
  );

  // Rating state
  const [stars, setStars] = useState(5);
  const [comment, setComment] = useState('');

  // Report state
  const [category, setCategory] = useState<DriverReportCategory>('seating_violation');
  const [details, setDetails] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmitRating = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await submitDriverRating({
        booking,
        passengerId,
        passengerName,
        rating: stars,
        comment,
      });
      onSubmitted(isUrdu ? 'آپ کی ریٹنگ محفوظ ہو گئی۔ شکریہ!' : 'Thanks for rating your driver.');
      onClose();
    } catch (err) {
      setError(formatUserFriendlyError(err, isUrdu));
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (details.trim().length < 5) {
      setError(
        isUrdu ? 'براہِ کرم مسئلے کی مختصر وضاحت لکھیں۔' : 'Please describe the issue in at least a few words.',
      );
      return;
    }
    setSubmitting(true);
    try {
      await submitDriverReport({
        booking,
        passengerId,
        passengerName,
        category,
        details,
      });
      onSubmitted(
        isUrdu
          ? 'آپ کی شکایت خفیہ طور پر ایڈمن کو بھیج دی گئی ہے۔'
          : 'Your confidential report was sent to dispatch admin.',
      );
      onClose();
    } catch (err) {
      setError(formatUserFriendlyError(err, isUrdu));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-md bg-white border border-[#DCE3DF] rounded-2xl p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-lg font-bold text-[#14201B]">
              {mode === 'rate'
                ? isUrdu
                  ? 'ڈرائیور کو ریٹ کریں'
                  : 'Rate Driver'
                : isUrdu
                  ? 'ڈرائیور کی شکایت کریں'
                  : 'Report Driver'}
            </h3>
            <p className="text-xs text-[#52635B] mt-0.5">
              {booking.assignedDriverName || 'Driver'} · {booking.assignedVehicleReg || '—'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl hover:bg-[#F6F8F6]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode Switcher (only when rating is still available) */}
        {canRate && (
          <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#F6F8F6] rounded-xl border border-[#DCE3DF]">
            <button
              type="button"
              onClick={() => {
                setError('');
                setMode('rate');
              }}
              className={`min-h-[38px] rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                mode === 'rate' ? 'bg-white text-[#0E4D3A] shadow-sm' : 'text-[#52635B]'
              }`}
            >
              <Star className="w-3.5 h-3.5" />
              <span>{isUrdu ? 'ریٹنگ' : 'Rate'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setError('');
                setMode('report');
              }}
              className={`min-h-[38px] rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                mode === 'report' ? 'bg-white text-[#991B1B] shadow-sm' : 'text-[#52635B]'
              }`}
            >
              <Flag className="w-3.5 h-3.5" />
              <span>{isUrdu ? 'شکایت' : 'Report'}</span>
            </button>
          </div>
        )}

        {error && (
          <p className="text-xs text-[#991B1B] bg-[#FEF2F2] border border-[#FECACA] rounded-xl px-3 py-2">
            {error}
          </p>
        )}

        {mode === 'rate' ? (
          <form onSubmit={handleSubmitRating} className="space-y-4">
            <div className="flex items-center justify-center gap-2 py-2">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setStars(n)}
                  aria-label={`${n} stars`}
                  className="min-h-[48px] min-w-[48px] flex items-center justify-center rounded-xl hover:bg-[#FDF3E3] transition-colors"
                >
                  <Star
                    className={`w-8 h-8 ${
                      n <= stars ? 'fill-[#C26E08] text-[#C26E08]' : 'text-[#DCE3DF]'
                    }`}
                  />
                </button>
              ))}
            </div>
            <p className="text-center text-xs font-semibold text-[#52635B] tabular-nums">
              {stars} / 5
            </p>
            <textarea
              rows={3}
              maxLength={500}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder={isUrdu ? 'مختصر رائے (اختیاری)' : 'Quick comment (optional)'}
              className="w-full rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] p-3 text-sm"
            />
            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[48px] rounded-xl bg-[#0E4D3A] text-white text-sm font-semibold hover:bg-[#0B3E2F] disabled:opacity-50"
            >
              {submitting ? '...' : isUrdu ? 'ریٹنگ جمع کریں' : 'Submit Rating'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleSubmitReport} className="space-y-4">
            <div className="grid grid-cols-2 gap-2">
              {REPORT_CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={`min-h-[42px] px-2.5 py-2 rounded-xl border text-xs font-semibold text-start transition-colors ${
                    category === cat
                      ? 'border-[#991B1B] bg-[#FEF2F2] text-[#991B1B]'
                      : 'border-[#DCE3DF] bg-white text-[#52635B] hover:bg-[#F6F8F6]'
                  }`}
                >
                  {isUrdu ? REPORT_CATEGORY_LABELS[cat].ur : REPORT_CATEGORY_LABELS[cat].en}
                </button>
              ))}
            </div>
            <textarea
              rows={3}
              required
              minLength={5}
              maxLength={800}
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              placeholder={
                isUrdu
                  ? 'کیا ہوا؟ براہِ کرم مختصر تفصیل لکھیں...'
                  : 'What happened? Share brief details...'
              }
              className="w-full rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] p-3 text-sm"
            />
            <p className="text-[11px] text-[#52635B]">
              {isUrdu
                ? 'یہ شکایت خفیہ رہتی ہے — صرف ایڈمن دیکھ سکتا ہے، ڈرائیور نہیں۔'
                : 'Confidential: only dispatch admin sees this report, never the driver.'}
            </p>
            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[48px] rounded-xl bg-[#991B1B] text-white text-sm font-semibold hover:bg-[#7F1D1D] disabled:opacity-50"
            >
              {submitting ? '...' : isUrdu ? 'شکایت بھیجیں' : 'Send Confidential Report'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
