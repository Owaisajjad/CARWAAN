import React, { useEffect, useState } from 'react';
import { Car, Check, Users, X } from 'lucide-react';
import { isReservedVehicleBooking } from '../lib/fareEngine';
import {
  passengerAcceptOffer,
  passengerDeclineOffer,
  subscribeBookingOffers,
} from '../lib/firestoreService';
import { formatUserFriendlyError } from '../lib/firebase';
import type { BookingRecord, Language, RideOfferRecord } from '../lib/types';

interface Props {
  booking: BookingRecord;
  language: Language;
  onAccepted: (msg: string) => void;
  onError: (msg: string) => void;
}

const VEHICLE_LABELS: Record<string, string> = {
  bike: 'Bike',
  car: 'Car',
  auto_rickshaw: 'Rickshaw',
};

export const PassengerOffersList: React.FC<Props> = ({
  booking,
  language,
  onAccepted,
  onError,
}) => {
  const isUrdu = language === 'ur';
  const [offers, setOffers] = useState<RideOfferRecord[]>([]);
  const [busyDriverId, setBusyDriverId] = useState<string | null>(null);
  const onErrorRef = React.useRef(onError);
  onErrorRef.current = onError;
  const isReserved = isReservedVehicleBooking(booking);
  const proposedFare = booking.finalFare > 0 ? booking.finalFare : booking.suggestedFare;

  useEffect(() => {
    if (booking.driverId) {
      setOffers([]);
      return;
    }
    if (booking.bookingStatus !== 'LOOKING_FOR_DRIVERS' && booking.bookingStatus !== 'APPROVED') {
      setOffers([]);
      return;
    }
    const unsub = subscribeBookingOffers(
      booking.id,
      setOffers,
      (err) => onErrorRef.current(formatUserFriendlyError(err, isUrdu)),
    );
    return unsub;
  }, [booking.id, booking.driverId, booking.bookingStatus, isUrdu]);

  const activeOffers = offers.filter(
    (o) => o.status === 'pending' || (o.status === 'accepted' && !booking.driverId),
  );

  if (booking.driverId || activeOffers.length === 0) {
    if (!booking.driverId && (booking.bookingStatus === 'LOOKING_FOR_DRIVERS' || booking.bookingStatus === 'APPROVED')) {
      return (
        <p className="text-xs text-[#0E4D3A] bg-[#E7F0EC]/60 border border-[#BBD3C8] rounded-xl px-3.5 py-2.5">
          {isUrdu
            ? 'آپ کی سواری اہل ڈرائیورز کے نقشے پر شائع ہو چکی ہے۔ جیسے ہی کوئی ڈرائیور آپ کا کرایہ قبول یا نیا کرایہ پیش کرے گا، یہاں نظر آئے گا۔'
            : 'Published live to eligible drivers’ maps and ride lists. As soon as a driver accepts your fare or sends a custom offer, it will appear right here.'}
        </p>
      );
    }
    return null;
  }

  const handleAccept = async (offer: RideOfferRecord) => {
    setBusyDriverId(offer.driverId);
    try {
      await passengerAcceptOffer(booking, offer);
      onAccepted(
        isUrdu
          ? `${offer.driverName} کی پیشکش PKR ${offer.offeredFare}${isReserved ? ' کل گاڑی' : ' فی مسافر'} قبول کر لی گئی! آپ کی سواری تصدیق شدہ ہے۔`
          : `Accepted ${offer.driverName}'s offer of PKR ${offer.offeredFare}${isReserved ? ' total vehicle' : '/pax'}! Your ride is now confirmed.`,
      );
    } catch (err) {
      onError(formatUserFriendlyError(err, isUrdu));
    } finally {
      setBusyDriverId(null);
    }
  };

  const handleDecline = async (offer: RideOfferRecord) => {
    setBusyDriverId(offer.driverId);
    try {
      await passengerDeclineOffer(booking, offer);
    } catch (err) {
      onError(formatUserFriendlyError(err, isUrdu));
    } finally {
      setBusyDriverId(null);
    }
  };

  return (
    <div className="rounded-xl bg-[#E7F0EC]/70 border border-[#BBD3C8] p-3.5 space-y-2.5">
      <p className="text-xs font-bold text-[#0E4D3A]">
        {isUrdu
          ? `ڈرائیورز کی پیشکشیں (${activeOffers.length})`
          : `Driver Offers (${activeOffers.length})`}
      </p>
      <div className="space-y-2">
        {activeOffers.map((offer) => {
          const diff = proposedFare > 0 ? offer.offeredFare - proposedFare : 0;
          return (
            <div
              key={offer.driverId}
              className="bg-white border border-[#DCE3DF] rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <Car className="w-4 h-4 text-[#0E4D3A] shrink-0" />
                  <span className="text-sm font-bold text-[#14201B]">{offer.driverName}</span>
                  <span className="text-[11px] text-[#52635B] font-mono">
                    {VEHICLE_LABELS[offer.vehicleType] || offer.vehicleType} · {offer.vehicleReg}
                  </span>
                  <span className="text-[11px] text-[#52635B] inline-flex items-center gap-0.5 tabular-nums">
                    <Users className="w-3 h-3" />
                    {offer.vehicleCapacity} {isUrdu ? 'سیٹیں' : 'seats'}
                  </span>
                </div>
                <div className="flex items-center gap-2 flex-wrap text-xs">
                  <span className={`font-mono font-extrabold tabular-nums ${isReserved ? 'text-[#9A5806]' : 'text-[#0E4D3A]'}`}>
                    PKR {offer.offeredFare}{' '}
                    {isReserved ? (isUrdu ? 'کل (گاڑی)' : 'total (vehicle)') : isUrdu ? '/مسافر' : '/pax'}
                  </span>
                  {diff !== 0 && (
                    <span className={`text-[11px] font-mono font-semibold tabular-nums ${diff > 0 ? 'text-[#9A5806]' : 'text-[#0E4D3A]'}`}>
                      ({diff > 0 ? `+PKR ${diff}` : `-PKR ${Math.abs(diff)}`} {isUrdu ? 'تجویز سے' : 'vs official'})
                    </span>
                  )}
                  <span className="text-[#52635B]">
                    {offer.status === 'accepted'
                      ? isUrdu
                        ? 'تصدیق مکمل کرنے کے لیے دبائیں'
                        : 'Tap Confirm Ride to finalize'
                      : offer.isProposedFare
                        ? isUrdu
                          ? 'سرکاری کرایہ قبول کیا'
                          : 'Accepted official fare'
                        : isUrdu
                          ? 'ڈرائیور کی کسٹم پیشکش'
                          : 'Driver counter-offer'}
                  </span>
                  {offer.note && <span className="text-[#52635B]">· {offer.note}</span>}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={busyDriverId === offer.driverId}
                  onClick={() => void handleAccept(offer)}
                  className="min-h-[38px] px-3.5 rounded-lg bg-[#0E4D3A] text-white text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-50"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>
                    {offer.status === 'accepted'
                      ? isUrdu
                        ? 'سواری کی تصدیق کریں'
                        : 'Confirm Ride'
                      : isUrdu
                        ? 'قبول کریں'
                        : 'Accept'}
                  </span>
                </button>
                {offer.status === 'pending' && (
                  <button
                    type="button"
                    disabled={busyDriverId === offer.driverId}
                    onClick={() => void handleDecline(offer)}
                    className="min-h-[38px] px-3 rounded-lg border border-[#FECACA] text-[#991B1B] text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-50"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>{isUrdu ? 'رد کریں' : 'Decline'}</span>
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
