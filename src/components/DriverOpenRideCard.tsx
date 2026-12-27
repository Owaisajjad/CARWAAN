import React, { useEffect, useState } from 'react';
import { Check, Navigation, Undo2 } from 'lucide-react';
import {
  calculateDistanceKm,
  RIDE_TYPE_LABELS,
  SEATING_LABELS,
} from '../lib/constants';
import {
  calculateBookingFareSummary,
  computeOfferBounds,
  isReservedVehicleBooking,
  resolveFareConfig,
} from '../lib/fareEngine';
import {
  driverSubmitOffer,
  driverWithdrawOffer,
  formatScheduledTime,
  subscribeDriverOfferForBooking,
} from '../lib/firestoreService';
import { formatUserFriendlyError } from '../lib/firebase';
import type { BookingRecord, DriverRecord, Language, PlatformSettings, RideOfferRecord } from '../lib/types';

interface Props {
  booking: BookingRecord;
  driver: DriverRecord;
  platformSettings?: PlatformSettings;
  selected: boolean;
  conflict: string | null;
  walletEligible?: boolean;
  walletWarning?: string | null;
  language: Language;
  onSelect: () => void;
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
}

export const DriverOpenRideCard: React.FC<Props> = ({
  booking,
  driver,
  platformSettings,
  selected,
  conflict,
  walletEligible = true,
  walletWarning = null,
  language,
  onSelect,
  onSuccess,
  onError,
}) => {
  const isUrdu = language === 'ur';
  const [myOffer, setMyOffer] = useState<RideOfferRecord | null>(null);
  const [busy, setBusy] = useState(false);
  const [showCounter, setShowCounter] = useState(false);
  const [counterFare, setCounterFare] = useState('');
  const [counterNote, setCounterNote] = useState('');

  const km =
    booking.distanceKm && booking.distanceKm > 0
      ? booking.distanceKm
      : calculateDistanceKm(booking.pickupLat, booking.pickupLng, booking.destLat, booking.destLng);
  const isGroup = booking.seatingGroup === 'family';
  const isPrivate = !isGroup && booking.rideType === 'private';
  const isReserved = isReservedVehicleBooking(booking);
  const fareConfig = resolveFareConfig(platformSettings);
  const summary = calculateBookingFareSummary(
    km,
    booking.seatingGroup,
    booking.passengerCount,
    fareConfig,
    null,
    booking.rideType,
  );
  const proposedFare =
    booking.finalFare > 0
      ? booking.finalFare
      : booking.suggestedFare > 0
        ? booking.suggestedFare
        : summary.suggestedFareToStore;
  const totalCollection = isReserved ? proposedFare : proposedFare * Math.max(1, booking.passengerCount);
  const offerBounds = computeOfferBounds(proposedFare, fareConfig);

  useEffect(() => {
    const unsub = subscribeDriverOfferForBooking(booking.id, driver.id, setMyOffer);
    return unsub;
  }, [booking.id, driver.id]);

  const fareUnitLabel = isReserved
    ? isUrdu
      ? 'کل گاڑی کرایہ'
      : 'TOTAL (vehicle)'
    : isUrdu
      ? 'فی مسافر سرکاری کرایہ'
      : 'Official / passenger';

  const handleAcceptProposed = async () => {
    if (!walletEligible && walletWarning) {
      onError(walletWarning);
      return;
    }
    if (conflict) {
      onError(conflict);
      return;
    }
    setBusy(true);
    try {
      await driverSubmitOffer({
        booking,
        driver,
        offeredFare: proposedFare,
        isProposedFare: true,
        note: '',
      });
      onSuccess(
        isReserved
          ? isUrdu
            ? `آپ نے ${isPrivate ? 'پرائیویٹ' : 'گروپ'} گاڑی کرایہ PKR ${proposedFare} کل قبول کر لیا! مسافر کی تصدیق کا انتظار کریں۔`
            : `Accepted ${isPrivate ? 'Private Ride' : 'Group / Family'} fare PKR ${proposedFare} total! Waiting for passenger confirmation.`
          : isUrdu
            ? `آپ نے سرکاری کرایہ PKR ${proposedFare} فی مسافر قبول کر لیا! مسافر کی تصدیق کا انتظار کریں۔`
            : `Accepted official fare PKR ${proposedFare}/pax! Waiting for passenger confirmation.`,
      );
    } catch (err) {
      onError(formatUserFriendlyError(err, isUrdu));
    } finally {
      setBusy(false);
    }
  };

  const handleSendCounter = async () => {
    if (!walletEligible && walletWarning) {
      onError(walletWarning);
      return;
    }
    if (conflict) {
      onError(conflict);
      return;
    }
    const val = Math.round(Number(counterFare));
    if (!Number.isFinite(val) || val < offerBounds.minFare || val > offerBounds.maxFare) {
      onError(
        isUrdu
          ? `پیشکش PKR ${offerBounds.minFare} اور PKR ${offerBounds.maxFare} کے درمیان ہونی چاہیے (±${offerBounds.deviationPercent}%)۔`
          : `Counter-offer must be between PKR ${offerBounds.minFare} and PKR ${offerBounds.maxFare} (±${offerBounds.deviationPercent}% limit).`,
      );
      return;
    }
    setBusy(true);
    try {
      await driverSubmitOffer({
        booking,
        driver,
        offeredFare: val,
        isProposedFare: val === proposedFare,
        note: counterNote.trim(),
      });
      setShowCounter(false);
      setCounterFare('');
      setCounterNote('');
      onSuccess(
        isReserved
          ? isUrdu
            ? `آپ کی گاڑی کرایہ پیشکش PKR ${val} کل بھیج دی گئی۔`
            : `Sent counter-offer: PKR ${val} total for the vehicle.`
          : isUrdu
            ? `آپ کی پیشکش PKR ${val} فی مسافر بھیج دی گئی۔`
            : `Sent counter-offer: PKR ${val}/pax.`,
      );
    } catch (err) {
      onError(formatUserFriendlyError(err, isUrdu));
    } finally {
      setBusy(false);
    }
  };

  const handleWithdraw = async () => {
    setBusy(true);
    try {
      await driverWithdrawOffer(booking.id, driver.id);
    } catch (err) {
      onError(formatUserFriendlyError(err, isUrdu));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      onClick={onSelect}
      className={`bg-white rounded-2xl p-4 space-y-3 border transition-colors cursor-pointer ${
        selected
          ? 'border-[#C26E08] ring-2 ring-[#C26E08]/20'
          : isReserved
            ? 'border-[#F3D39B] hover:border-[#C26E08]'
            : 'border-[#DCE3DF] hover:border-[#0E4D3A]/60'
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-bold text-[#14201B]">
            {booking.pickupLocation} → {booking.destination}
          </p>
          <p className="text-xs text-[#52635B] mt-0.5 tabular-nums flex flex-wrap gap-x-2">
            <span>
              <strong className="text-[#14201B]">{booking.passengerCount}</strong>{' '}
              {isUrdu ? 'مسافر' : 'pax'}
            </span>
            <span>·</span>
            <span className={isReserved ? 'font-semibold text-[#9A5806]' : ''}>
              {isGroup
                ? isUrdu
                  ? 'فیملی / گروپ (پوری گاڑی)'
                  : 'Group / Family (reserved)'
                : isPrivate
                  ? isUrdu
                    ? `${SEATING_LABELS[booking.seatingGroup].ur} · پرائیویٹ گاڑی`
                    : `${SEATING_LABELS[booking.seatingGroup].en} · Private Vehicle`
                  : isUrdu
                    ? SEATING_LABELS[booking.seatingGroup].ur
                    : SEATING_LABELS[booking.seatingGroup].en}
            </span>
            <span>·</span>
            <span>
              {isUrdu ? RIDE_TYPE_LABELS[booking.rideType].ur : RIDE_TYPE_LABELS[booking.rideType].en}
            </span>
            <span>·</span>
            <span className="font-mono font-semibold text-[#0E4D3A]">~{km} km</span>
          </p>
        </div>
        <div className="text-end shrink-0">
          <p className={`font-mono font-extrabold text-base tabular-nums ${isReserved ? 'text-[#9A5806]' : 'text-[#0E4D3A]'}`}>
            PKR {proposedFare}
          </p>
          <p className="text-[10px] text-[#52635B]">{fareUnitLabel}</p>
          {!isReserved && booking.passengerCount > 1 && (
            <p className="text-[10px] font-mono font-semibold text-[#0E4D3A] tabular-nums">
              {booking.passengerCount} pax = {totalCollection}
            </p>
          )}
        </div>
      </div>

      {booking.scheduledTime && (
        <p className="text-xs font-semibold text-[#0E4D3A]">
          {isUrdu ? 'وقت: ' : 'Scheduled: '}
          {formatScheduledTime(booking.scheduledTime)}
        </p>
      )}
      {booking.notes && (
        <p className="text-xs text-[#52635B]">
          {isUrdu ? 'نوٹ: ' : 'Note: '}
          {booking.notes}
        </p>
      )}

      {conflict && (
        <p className="text-xs text-[#991B1B] bg-[#FEF2F2] border border-[#FECACA] rounded-xl px-3 py-2">
          {conflict}
        </p>
      )}

      {myOffer && myOffer.status === 'pending' && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="rounded-xl bg-[#E7F0EC] border border-[#BBD3C8] px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
        >
          <span className="font-semibold text-[#0E4D3A] inline-flex items-center gap-1.5">
            <Check className="w-3.5 h-3.5" />
            <span>
              {isReserved
                ? isUrdu
                  ? `آپ کی پیشکش: کل PKR ${myOffer.offeredFare} (انتظار)`
                  : `Sent: PKR ${myOffer.offeredFare} total (awaiting passenger)`
                : isUrdu
                  ? `آپ کی پیشکش: PKR ${myOffer.offeredFare}/مسافر (انتظار)`
                  : `Sent: PKR ${myOffer.offeredFare}/pax (awaiting passenger)`}
            </span>
          </span>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleWithdraw()}
            className="font-semibold text-[#991B1B] hover:underline inline-flex items-center gap-0.5"
          >
            <Undo2 className="w-3 h-3" />
            <span>{isUrdu ? 'واپس' : 'Withdraw'}</span>
          </button>
        </div>
      )}

      {myOffer && myOffer.status === 'declined' && (
        <p className="text-xs text-[#9A5806] bg-[#FDF3E3] border border-[#F3D39B] rounded-xl px-3 py-2">
          {isUrdu
            ? `مسافر نے PKR ${myOffer.offeredFare} کی پیشکش رد کر دی۔`
            : `Passenger declined PKR ${myOffer.offeredFare}.`}
        </p>
      )}

      {(!myOffer || myOffer.status !== 'pending') && (
        <div onClick={(e) => e.stopPropagation()} className="space-y-2">
          <div className="flex flex-col sm:flex-row gap-2">
            <button
              type="button"
              disabled={busy || Boolean(conflict) || !walletEligible}
              onClick={() => void handleAcceptProposed()}
              className={`flex-1 min-h-[44px] px-3 rounded-xl text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 ${
                isReserved ? 'bg-[#9A5806] hover:bg-[#7C4A03]' : 'bg-[#0E4D3A] hover:bg-[#0B3E2F]'
              }`}
            >
              <Navigation className="w-3.5 h-3.5" />
              <span>
                {isPrivate
                  ? isUrdu
                    ? `پرائیویٹ گاڑی کرایہ قبول · کل PKR ${proposedFare}`
                    : `Accept Private Fare · PKR ${proposedFare} total`
                  : isGroup
                    ? isUrdu
                      ? `گروپ گاڑی کرایہ قبول · کل PKR ${proposedFare}`
                      : `Accept Group Fare · PKR ${proposedFare} total`
                    : isUrdu
                      ? `سرکاری کرایہ قبول · PKR ${proposedFare}/مسافر`
                      : `Accept Official Fare · PKR ${proposedFare}/pax`}
              </span>
            </button>
            <button
              type="button"
              disabled={busy || Boolean(conflict) || !walletEligible}
              onClick={() => {
                setShowCounter((v) => !v);
                if (!counterFare) setCounterFare(String(proposedFare));
              }}
              className="min-h-[44px] px-3.5 rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] text-[#14201B] text-xs font-semibold hover:bg-[#E7F0EC] disabled:opacity-50 shrink-0"
            >
              {isUrdu ? 'نیا کرایہ پیش کریں' : 'Counter Offer'}
            </button>
          </div>

          {showCounter && (
            <div className="rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] p-3 space-y-2">
              <p className="text-[11px] text-[#52635B]">
                {isUrdu
                  ? `حد: PKR ${offerBounds.minFare} – ${offerBounds.maxFare} (±${offerBounds.deviationPercent}%) ${isReserved ? 'کل گاڑی' : 'فی مسافر'}`
                  : `Allowed range: PKR ${offerBounds.minFare}–${offerBounds.maxFare} (±${offerBounds.deviationPercent}%) ${isReserved ? 'total vehicle' : 'per passenger'}`}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="number"
                  min={offerBounds.minFare}
                  max={offerBounds.maxFare}
                  value={counterFare}
                  onChange={(e) => setCounterFare(e.target.value)}
                  placeholder={`PKR ${proposedFare}`}
                  className="min-h-[40px] rounded-lg border border-[#DCE3DF] bg-white px-3 text-xs font-mono font-bold tabular-nums"
                />
                <input
                  type="text"
                  maxLength={120}
                  value={counterNote}
                  onChange={(e) => setCounterNote(e.target.value)}
                  placeholder={isUrdu ? 'مختصر نوٹ (اختیاری)' : 'Short note (optional)'}
                  className="min-h-[40px] rounded-lg border border-[#DCE3DF] bg-white px-3 text-xs"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSendCounter()}
                  className="min-h-[40px] rounded-lg bg-[#0E4D3A] text-white text-xs font-semibold hover:bg-[#0B3E2F] disabled:opacity-50"
                >
                  {isUrdu ? 'پیشکش بھیجیں' : 'Send Offer'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
