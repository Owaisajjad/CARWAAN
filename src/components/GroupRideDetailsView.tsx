import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertTriangle,
  ArrowLeft,
  CalendarClock,
  Car,
  Check,
  Copy,
  Link2,
  Lock,
  LogOut,
  QrCode,
  Send,
  ShieldAlert,
  Trash2,
  Unlock,
  Users,
  X,
} from 'lucide-react';
import { RideMap } from './RideMap';
import { PassengerOffersList } from './PassengerOffersList';
import {
  buildFareBreakdownSnapshot,
  calculateBookingFareSummary,
  resolveFareConfig,
} from '../lib/fareEngine';
import {
  cancelGroupRide,
  confirmGroupRideBooking,
  leaveGroupRide,
  removeGroupRideMember,
  setGroupRideStatus,
} from '../lib/firestoreService';
import {
  GROUP_CANCELLATION_REASONS,
  decodeGroupMeta,
  estimatePerPersonShare,
  formatGroupSchedule,
  getGroupSeatStats,
  getGroupStatusMeta,
  getGroupVehicleOption,
  maskPhoneNumber,
} from '../lib/groupRideMeta';
import { fetchRoadDistance, type RoadDistanceResult } from '../lib/roadDistance';
import { buildGroupInviteUrl, buildWhatsAppShareUrl } from '../lib/validation';
import { formatUserFriendlyError } from '../lib/firebase';
import type { CoverageLocality } from '../lib/localities';
import type {
  BookingRecord,
  GroupRideRecord,
  Language,
  PlatformSettings,
} from '../lib/types';

interface Props {
  group: GroupRideRecord;
  uid: string;
  userName: string;
  language: Language;
  platformSettings: PlatformSettings;
  linkedBooking?: BookingRecord | null;
  extraLocalities?: CoverageLocality[];
  isFrozen?: boolean;
  onBack: () => void;
  onBookingCreated: (msg: string) => void;
  onFlash: (kind: 'error' | 'success', msg: string) => void;
}

export const GroupRideDetailsView: React.FC<Props> = ({
  group,
  uid,
  userName,
  language,
  platformSettings,
  linkedBooking = null,
  extraLocalities = [],
  isFrozen = false,
  onBack,
  onBookingCreated,
  onFlash,
}) => {
  const isUrdu = language === 'ur';
  const fareConfig = useMemo(() => resolveFareConfig(platformSettings), [platformSettings]);
  const maxCap = Math.min(8, Math.max(2, fareConfig.maxPassengerCapacity));

  const isOrganizer = group.organizerId === uid;
  const isMember = group.memberUids.includes(uid);
  const meta = useMemo(() => decodeGroupMeta(group), [group]);
  const vehicle = getGroupVehicleOption(meta.vehicleType);
  const seats = getGroupSeatStats(group);
  const statusMeta = getGroupStatusMeta(group.status, linkedBooking?.bookingStatus, isUrdu);

  const [roadRoute, setRoadRoute] = useState<RoadDistanceResult | null>(null);
  const [qrOpen, setQrOpen] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [localError, setLocalError] = useState('');

  // Accessible confirmation dialogs
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReasonId, setCancelReasonId] = useState(GROUP_CANCELLATION_REASONS[0].id);
  const [customCancelReason, setCustomCancelReason] = useState('');
  const [removeTarget, setRemoveTarget] = useState<{ uid: string; name: string } | null>(null);
  const [leaveOpen, setLeaveOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void fetchRoadDistance(group.pickupLat, group.pickupLng, group.destLat, group.destLng)
      .then((res) => {
        if (!cancelled) setRoadRoute(res);
      })
      .catch(() => {
        if (!cancelled) setRoadRoute(null);
      });
    return () => {
      cancelled = true;
    };
  }, [group.pickupLat, group.pickupLng, group.destLat, group.destLng]);

  useEffect(() => {
    if (!qrOpen) {
      setQrDataUrl('');
      return;
    }
    QRCode.toDataURL(buildGroupInviteUrl(group.groupCode), {
      width: 260,
      margin: 2,
      color: { dark: '#0E4D3A', light: '#FFFFFF' },
    })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(''));
  }, [qrOpen, group.groupCode]);

  const fareSummary = useMemo(() => {
    const km = roadRoute?.distanceKm || group.distanceKm || 2;
    return calculateBookingFareSummary(
      km,
      'family',
      Math.max(1, seats.joinedPassengers),
      fareConfig,
      roadRoute?.durationMin ?? meta.durationMin ?? null,
      'private',
    );
  }, [roadRoute, group.distanceKm, seats.joinedPassengers, fareConfig, meta.durationMin]);

  const activeTotalFare =
    linkedBooking && linkedBooking.finalFare > 0
      ? linkedBooking.finalFare
      : group.estimatedVehicleFare || fareSummary.suggestedFareToStore;
  const estPerPersonCurrent = estimatePerPersonShare(activeTotalFare, Math.max(1, seats.joinedPassengers));
  const estPerPersonFull = estimatePerPersonShare(activeTotalFare, seats.maxSeats);

  const inviteUrl = buildGroupInviteUrl(group.groupCode);
  const waText = `Join my CARwaan Group Ride (${group.pickupLocation} → ${group.destination}).\nCode: ${group.groupCode}\n${inviteUrl}`;

  const canModifyMembership = group.status === 'open' || group.status === 'closed';
  const canConfirmBooking =
    isOrganizer &&
    canModifyMembership &&
    !group.bookingId &&
    !isFrozen &&
    seats.joinedPassengers <= maxCap;
  const canCancelGroup =
    isOrganizer &&
    group.status !== 'cancelled' &&
    linkedBooking?.bookingStatus !== 'IN_PROGRESS' &&
    linkedBooking?.bookingStatus !== 'COMPLETED' &&
    linkedBooking?.bookingStatus !== 'CANCELLED';

  const handleCopyInvite = async () => {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setLocalError(isUrdu ? 'لنک کاپی نہیں ہو سکا۔' : 'Could not copy invite link.');
    }
  };

  const handleToggleJoinOpen = async () => {
    setBusy('status');
    setLocalError('');
    try {
      const next = group.status === 'open' ? 'closed' : 'open';
      await setGroupRideStatus(group.id, next);
      onFlash(
        'success',
        next === 'closed'
          ? isUrdu
            ? 'اب نئے افراد شامل نہیں ہو سکیں گے۔'
            : 'Joining closed. Review your members and book one vehicle.'
          : isUrdu
            ? 'گروپ دوبارہ شمولیت کے لیے کھول دیا گیا۔'
            : 'Group reopened for new members.',
      );
    } catch (err) {
      setLocalError(formatUserFriendlyError(err, isUrdu));
    } finally {
      setBusy(null);
    }
  };

  const handleConfirmBooking = async () => {
    setBusy('book');
    setLocalError('');
    try {
      const res = await confirmGroupRideBooking({
        group,
        vehicleFare: fareSummary.suggestedFareToStore,
        pricingConfigVersion: fareSummary.pricingConfigVersion,
        fareBreakdownSnapshot: buildFareBreakdownSnapshot(fareSummary),
        autoPublish: platformSettings.autoApprovalEnabled !== false,
        maxCapacity: maxCap,
        vehicleType: meta.vehicleType,
      });
      onFlash(
        'success',
        res.status === 'LOOKING_FOR_DRIVERS'
          ? isUrdu
            ? `گروپ ${group.groupCode} کی ایک گاڑی بکنگ ڈرائیورز کے لیے شائع کر دی گئی!`
            : `One reserved-vehicle booking published for group ${group.groupCode}!`
          : isUrdu
            ? `گروپ ${group.groupCode} کی بکنگ جائزے کے لیے محفوظ ہو گئی۔`
            : `Group ${group.groupCode} booking saved for review.`,
      );
      onBookingCreated(
        res.status === 'LOOKING_FOR_DRIVERS'
          ? isUrdu
            ? `گروپ ${group.groupCode} کی بکنگ ڈرائیورز کو بھیج دی گئی۔`
            : `Group ${group.groupCode} booking sent to drivers.`
          : isUrdu
            ? `گروپ ${group.groupCode} کی بکنگ محفوظ کر لی گئی۔`
            : `Group ${group.groupCode} booking saved for review.`,
      );
    } catch (err) {
      setLocalError(err instanceof Error && !err.message.startsWith('{') ? err.message : formatUserFriendlyError(err, isUrdu));
    } finally {
      setBusy(null);
    }
  };

  const handleConfirmRemove = async () => {
    if (!removeTarget) return;
    setBusy('remove');
    setLocalError('');
    try {
      await removeGroupRideMember({
        groupId: group.id,
        targetUid: removeTarget.uid,
        targetName: removeTarget.name,
      });
      setRemoveTarget(null);
      onFlash(
        'success',
        isUrdu
          ? `${removeTarget.name} کو گروپ سے ہٹا دیا گیا اور نشستیں خالی ہو گئیں۔`
          : `${removeTarget.name} was removed and their seat(s) were released.`,
      );
    } catch (err) {
      setLocalError(err instanceof Error && !err.message.startsWith('{') ? err.message : formatUserFriendlyError(err, isUrdu));
    } finally {
      setBusy(null);
    }
  };

  const handleConfirmLeave = async () => {
    setBusy('leave');
    setLocalError('');
    try {
      await leaveGroupRide({
        groupId: group.id,
        uid,
        userName,
      });
      setLeaveOpen(false);
      onFlash(
        'success',
        isUrdu
          ? 'آپ گروپ سواری سے نکل گئے ہیں۔'
          : 'You left the group ride and your seat(s) were freed.',
      );
      onBack();
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.startsWith('SELF_LEAVE_RULES_PENDING')) {
        setLocalError(
          isUrdu
            ? 'خود گروپ چھوڑنے کے لیے نئے سیکیورٹی رولز کی منظوری درکار ہے۔ فی الحال براہِ کرم آرگنائزر سے خود کو ہٹانے کی درخواست کریں۔'
            : 'Direct member self-leave requires approving the pending Firestore security rules update. For now, please ask the organizer to remove you.',
        );
      } else {
        setLocalError(msg && !msg.startsWith('{') ? msg : formatUserFriendlyError(err, isUrdu));
      }
      setLeaveOpen(false);
    } finally {
      setBusy(null);
    }
  };

  const handleConfirmCancelGroup = async () => {
    const selectedPreset = GROUP_CANCELLATION_REASONS.find((r) => r.id === cancelReasonId);
    const reasonText =
      cancelReasonId === 'other'
        ? customCancelReason.trim()
        : isUrdu
          ? selectedPreset?.ur || ''
          : selectedPreset?.en || '';
    if (!reasonText) {
      setLocalError(
        isUrdu
          ? 'منسوخی کی وجہ لکھنا ضروری ہے۔'
          : 'Please enter a cancellation reason.',
      );
      return;
    }
    setBusy('cancel');
    setLocalError('');
    try {
      const res = await cancelGroupRide({
        group,
        reason: reasonText,
        linkedBooking,
      });
      setCancelOpen(false);
      onFlash(
        'success',
        res.bookingCancelled
          ? isUrdu
            ? 'گروپ سواری اور متعلقہ گاڑی بکنگ منسوخ کر دی گئی۔'
            : 'Group ride and linked vehicle booking cancelled.'
          : isUrdu
            ? 'گروپ سواری منسوخ کر دی گئی۔'
            : 'Group ride cancelled.',
      );
    } catch (err) {
      setLocalError(err instanceof Error && !err.message.startsWith('{') ? err.message : formatUserFriendlyError(err, isUrdu));
    } finally {
      setBusy(null);
    }
  };

  const seatPct = Math.min(100, Math.round((seats.joinedPassengers / seats.maxSeats) * 100));

  return (
    <div className="space-y-4">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="min-h-[40px] px-3.5 rounded-xl border border-[#DCE3DF] dark:border-[#2B332F] bg-white dark:bg-[#101311] text-xs font-semibold text-[#14201B] dark:text-[#F2F6F4] inline-flex items-center gap-1.5"
        >
          <ArrowLeft className={`w-4 h-4 ${isUrdu ? 'rotate-180' : ''}`} />
          <span>{isUrdu ? 'میری گروپ سواریاں' : 'Back to Group Rides'}</span>
        </button>
        <span className={`px-3 py-1 rounded-lg border text-xs font-bold ${statusMeta.badgeClass}`}>
          {statusMeta.label}
        </span>
      </div>

      {localError && (
        <div
          role="alert"
          className="rounded-xl bg-[#FEF2F2] dark:bg-[#2C1414] border border-[#FECACA] dark:border-[#7F2D2D] px-4 py-3 text-xs font-medium text-[#991B1B] dark:text-[#FCA5A5]"
        >
          {localError}
        </div>
      )}

      {/* Journey Header + Map */}
      <div className="bg-white dark:bg-[#101311] border border-[#DCE3DF] dark:border-[#2B332F] rounded-2xl overflow-hidden">
        <div className="p-4 sm:p-5 space-y-2 border-b border-[#DCE3DF] dark:border-[#2B332F]">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0 space-y-1">
              <p className="text-[11px] font-mono font-bold text-[#0E4D3A] dark:text-[#6EE7B7]">
                {group.groupCode}
              </p>
              <h2 className="text-base sm:text-lg font-bold text-[#14201B] dark:text-[#F2F6F4]">
                {group.pickupLocation} → {group.destination}
              </h2>
            </div>
          </div>

          <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-[#52635B] dark:text-[#B4C3BC] pt-1">
            <span className="inline-flex items-center gap-1">
              <CalendarClock className="w-3.5 h-3.5 text-[#0E4D3A] dark:text-[#34D399]" />
              {formatGroupSchedule(group.scheduledTime, isUrdu)}
            </span>
            <span className="inline-flex items-center gap-1">
              <Car className="w-3.5 h-3.5 text-[#0E4D3A] dark:text-[#34D399]" />
              {isUrdu ? vehicle.labelUr : vehicle.labelEn}
            </span>
            <span className="inline-flex items-center gap-1 font-mono tabular-nums">
              {(roadRoute?.distanceKm || group.distanceKm || 0).toFixed(1)} km
              {(roadRoute?.durationMin || meta.durationMin)
                ? ` · ~${Math.round(roadRoute?.durationMin || meta.durationMin || 0)} min`
                : ''}
            </span>
          </div>

          <p className="text-[11px] text-[#52635B] dark:text-[#9CB0A6]">
            {meta.rideMode === 'private_vehicle'
              ? isUrdu
                ? 'پوری مخصوص گاڑی — صرف آپ کے گروپ کے لیے۔'
                : 'Private reserved vehicle — exclusively for your group.'
              : isUrdu
                ? 'مشترکہ نشستیں ترجیح — ڈرائیور کو ایک ہی گروپ بکنگ ملتی ہے۔'
                : 'Shared seating preference — sent as one single vehicle request.'}
          </p>

          {meta.cleanNotes && (
            <p className="text-xs text-[#14201B] dark:text-[#E2EAE6] bg-[#F6F8F6] dark:bg-[#161A18] rounded-xl px-3 py-2 border border-[#DCE3DF] dark:border-[#2B332F]">
              {meta.cleanNotes}
            </p>
          )}
        </div>

        <RideMap
          pickupLat={group.pickupLat}
          pickupLng={group.pickupLng}
          pickupLabel={group.pickupLocation}
          destLat={group.destLat}
          destLng={group.destLng}
          destLabel={group.destination}
          roadRoute={roadRoute}
          heightClass="h-[220px] sm:h-[260px]"
          language={language}
          compactMode
          extraLocalities={extraLocalities}
        />
      </div>

      {/* Fare Breakdown Card */}
      <div className="cw-fare-card--private rounded-2xl p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-[#7C4A03] dark:text-[#FCD38D]">
              {linkedBooking?.driverId
                ? isUrdu
                  ? 'قبول شدہ حتمی گاڑی کا کرایہ'
                  : 'Accepted final vehicle fare'
                : isUrdu
                  ? 'متوقع کل گاڑی کا کرایہ'
                  : 'Estimated total vehicle fare'}
            </p>
            <p className="cw-fare-amount font-mono text-2xl font-extrabold tabular-nums">
              {linkedBooking?.driverId ? '' : '~'}PKR {activeTotalFare}
            </p>
          </div>
          <div className="text-end">
            <p className="text-xs font-semibold text-[#5F4319] dark:text-[#EAD8B6]">
              {isUrdu ? 'اندازاً فی مسافر (موجودہ)' : `Est. per passenger (${seats.joinedPassengers} joined)`}
            </p>
            <p className="font-mono text-lg font-bold text-[#14201B] dark:text-[#F2F6F4] tabular-nums">
              ~PKR {estPerPersonCurrent}
            </p>
            {seats.remainingSeats > 0 && (
              <p className="text-[11px] text-[#5F4319] dark:text-[#D5C3A2] tabular-nums">
                {isUrdu
                  ? `مکمل (${seats.maxSeats}) ہونے پر: ~PKR ${estPerPersonFull}`
                  : `If full (${seats.maxSeats}): ~PKR ${estPerPersonFull}/person`}
              </p>
            )}
          </div>
        </div>

        <div className="text-[11px] text-[#5F4319] dark:text-[#DECBA9] border-t border-[#EBCB96]/70 dark:border-[#6B4D1C] pt-2.5 space-y-1">
          <p>
            {isUrdu ? 'حساب کا طریقہ: ' : 'Calculation method: '}
            <strong className="text-[#14201B] dark:text-[#F2F6F4]">
              {fareSummary.group?.mode === 'fixed'
                ? (fareSummary.group?.fixedPerKmPkr ?? 0) > 0
                  ? isUrdu
                    ? 'بنیادی کرایہ + فی کلومیٹر'
                    : 'Base fare + per km'
                  : isUrdu
                    ? 'مقررہ گروپ کرایہ'
                    : 'Fixed group rate'
                : isUrdu
                  ? `انفرادی کرایہ × ${fareSummary.group?.multiplier ?? 2} ملٹی پلائر`
                  : `Individual fare × ${fareSummary.group?.multiplier ?? 2} group multiplier`}
            </strong>
          </p>
          <p>
            {isUrdu
              ? 'فی مسافر رقم صرف اندازہ ہے۔ ادائیگی خودکار طریقے سے تقسیم نہیں ہوتی (مستقبل کی سہولت)۔'
              : 'Per-passenger share is an estimate only. Payment splitting is not automatic (future feature).'}
          </p>
        </div>
      </div>

      {/* Linked Vehicle Booking & Live Driver Offers (Single Booking for Entire Group) */}
      {group.bookingId && (
        <div className="bg-white dark:bg-[#101311] border border-[#DCE3DF] dark:border-[#2B332F] rounded-2xl p-4 sm:p-5 space-y-3">
          <h3 className="text-sm font-bold text-[#14201B] dark:text-[#F2F6F4] flex items-center gap-2">
            <Link2 className="w-4 h-4 text-[#0E4D3A] dark:text-[#34D399]" />
            {isUrdu ? 'گروپ کی ایک گاڑی بکنگ' : 'Group Vehicle Booking'}
          </h3>

          {linkedBooking ? (
            <div className="space-y-3">
              <div className="rounded-xl bg-[#F6F8F6] dark:bg-[#161A18] border border-[#DCE3DF] dark:border-[#2B332F] p-3.5 text-xs space-y-1.5">
                <p className="text-[#14201B] dark:text-[#F2F6F4] font-semibold">
                  {isUrdu ? 'بکنگ اسٹیٹس: ' : 'Booking status: '}
                  <span className="font-mono text-[#0E4D3A] dark:text-[#6EE7B7]">
                    {linkedBooking.bookingStatus}
                  </span>
                </p>
                {linkedBooking.driverId ? (
                  <div className="text-[#14201B] dark:text-[#E6EFEA] space-y-0.5">
                    <p>
                      <strong>{linkedBooking.assignedDriverName}</strong> ·{' '}
                      <span className="font-mono">{linkedBooking.assignedVehicleReg}</span> ({linkedBooking.assignedVehicleType})
                    </p>
                    <p className="font-mono font-bold text-[#0E4D3A] dark:text-[#6EE7B7]">
                      {isUrdu ? 'قبول شدہ کرایہ: ' : 'Accepted fare: '}PKR {linkedBooking.finalFare}{' '}
                      {isUrdu ? '(کل گاڑی)' : '(total vehicle)'}
                    </p>
                  </div>
                ) : (
                  <p className="text-[#52635B] dark:text-[#A8B7B0]">
                    {isUrdu
                      ? 'ابھی کوئی ڈرائیور منتخب نہیں ہوا۔ نیچے ڈرائیورز کی پیشکشیں دیکھیں۔'
                      : 'Waiting for driver selection. Compare incoming offers below.'}
                  </p>
                )}
              </div>

              {isOrganizer && !linkedBooking.driverId && (
                <PassengerOffersList
                  booking={linkedBooking}
                  language={language}
                  onAccepted={(msg) => onFlash('success', msg)}
                  onError={(msg) => setLocalError(msg)}
                />
              )}
            </div>
          ) : (
            <p className="text-xs text-[#52635B] dark:text-[#A8B7B0] bg-[#F6F8F6] dark:bg-[#161A18] rounded-xl p-3 border border-[#DCE3DF] dark:border-[#2B332F]">
              {isOrganizer
                ? isUrdu
                  ? `بکنگ ID (${group.bookingId}) لنک ہو چکی ہے۔ تازہ اسٹیٹس "میری سواریاں" ٹیب میں دیکھیں۔`
                  : `Booking ${group.bookingId} is linked. View live updates in My Rides or wait a moment for sync.`
                : isUrdu
                  ? 'آرگنائزر نے ایک گاڑی بکنگ بھیج دی ہے۔ براہِ راست ڈرائیور اسٹیٹس دکھانے کے لیے سیکیورٹی رولز کی منظوری درکار ہے۔'
                  : 'The organizer has submitted one vehicle booking for this group. Live booking status sync for non-organizer members awaits the pending Firestore security rules update.'}
            </p>
          )}
        </div>
      )}

      {/* Joined Members & Capacity */}
      <div className="bg-white dark:bg-[#101311] border border-[#DCE3DF] dark:border-[#2B332F] rounded-2xl p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-[#14201B] dark:text-[#F2F6F4] inline-flex items-center gap-2">
            <Users className="w-4 h-4 text-[#0E4D3A] dark:text-[#34D399]" />
            <span>
              {isUrdu ? 'شامل افراد' : 'Joined Members'} ({seats.joinedPassengers}/{seats.maxSeats})
            </span>
          </h3>
          <span className="text-xs font-semibold text-[#0E4D3A] dark:text-[#6EE7B7] tabular-nums">
            {seats.remainingSeats > 0
              ? isUrdu
                ? `${seats.remainingSeats} نشست باقی`
                : `${seats.remainingSeats} seat${seats.remainingSeats > 1 ? 's' : ''} left`
              : isUrdu
                ? 'مکمل'
                : 'Full'}
          </span>
        </div>

        <div className="h-2 rounded-full bg-[#E7ECE9] dark:bg-[#232A27] overflow-hidden">
          <div
            className="h-full bg-[#0E4D3A] dark:bg-[#34D399] transition-all"
            style={{ width: `${seatPct}%` }}
          />
        </div>

        <p className="text-[11px] text-[#52635B] dark:text-[#A8B7B0]">
          {isUrdu ? 'آرگنائزر: ' : 'Organizer: '}
          <strong className="text-[#14201B] dark:text-[#F2F6F4]">{group.organizerName}</strong>{' '}
          {group.organizerPhone && (
            <span className="font-mono">
              ({isMember ? group.organizerPhone : maskPhoneNumber(group.organizerPhone)})
            </span>
          )}
        </p>

        <ul className="divide-y divide-[#DCE3DF] dark:divide-[#2B332F] rounded-xl border border-[#DCE3DF] dark:border-[#2B332F] bg-[#F6F8F6] dark:bg-[#161A18] px-3.5">
          {group.members.map((m) => (
            <li key={m.uid} className="py-2.5 flex items-center justify-between gap-2 text-xs">
              <div className="min-w-0">
                <p className="text-[#14201B] dark:text-[#F2F6F4] font-semibold truncate">
                  {m.name}{' '}
                  {m.isOrganizer && (
                    <span className="text-[10px] font-bold text-[#0E4D3A] dark:text-[#6EE7B7]">
                      ({isUrdu ? 'آرگنائزر' : 'Organizer'})
                    </span>
                  )}
                </p>
                <p className="text-[11px] text-[#52635B] dark:text-[#A8B7B0] tabular-nums">
                  {m.seats} {isUrdu ? 'نشست' : `seat${m.seats > 1 ? 's' : ''}`}
                  {isMember && m.uid === uid && m.phone ? ` · ${m.phone}` : isOrganizer && m.phone ? ` · ${m.phone}` : ''}
                </p>
              </div>
              {isOrganizer && !m.isOrganizer && canModifyMembership && (
                <button
                  type="button"
                  onClick={() => setRemoveTarget({ uid: m.uid, name: m.name })}
                  className="min-h-[34px] px-2.5 rounded-lg border border-[#FECACA] dark:border-[#7F2D2D] bg-white dark:bg-[#2C1414] text-[#991B1B] dark:text-[#FCA5A5] text-[11px] font-semibold inline-flex items-center gap-1"
                  aria-label={`Remove ${m.name}`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{isUrdu ? 'ہٹائیں' : 'Remove'}</span>
                </button>
              )}
            </li>
          ))}
        </ul>
      </div>

      {/* Share Invite Actions */}
      {canModifyMembership && (
        <div className="bg-white dark:bg-[#101311] border border-[#DCE3DF] dark:border-[#2B332F] rounded-2xl p-4 space-y-3">
          <p className="text-xs font-bold text-[#14201B] dark:text-[#F2F6F4]">
            {isUrdu ? 'دوستوں کو مدعو کریں' : 'Invite Friends'}
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void handleCopyInvite()}
              className="min-h-[40px] px-3.5 rounded-xl border border-[#DCE3DF] dark:border-[#2B332F] bg-[#F6F8F6] dark:bg-[#161A18] text-xs font-semibold text-[#14201B] dark:text-[#F2F6F4] inline-flex items-center gap-1.5"
            >
              {copied ? <Check className="w-4 h-4 text-[#0E4D3A] dark:text-[#34D399]" /> : <Copy className="w-4 h-4" />}
              <span>{copied ? (isUrdu ? 'کاپی ہو گیا' : 'Copied') : isUrdu ? 'لنک کاپی کریں' : 'Copy Link'}</span>
            </button>
            <button
              type="button"
              onClick={() => setQrOpen(true)}
              className="min-h-[40px] px-3.5 rounded-xl border border-[#DCE3DF] dark:border-[#2B332F] bg-[#F6F8F6] dark:bg-[#161A18] text-xs font-semibold text-[#14201B] dark:text-[#F2F6F4] inline-flex items-center gap-1.5"
            >
              <QrCode className="w-4 h-4" />
              <span>{isUrdu ? 'QR کوڈ' : 'QR Code'}</span>
            </button>
            <a
              href={buildWhatsAppShareUrl(waText)}
              target="_blank"
              rel="noreferrer"
              className="min-h-[40px] px-3.5 rounded-xl border border-[#BBD3C8] dark:border-[#245A47] bg-[#E7F0EC] dark:bg-[#112A22] text-xs font-semibold text-[#0E4D3A] dark:text-[#6EE7B7] inline-flex items-center gap-1.5"
            >
              <Send className="w-4 h-4" />
              <span>WhatsApp</span>
            </a>
          </div>
        </div>
      )}

      {/* Action Controls */}
      <div className="bg-white dark:bg-[#101311] border border-[#DCE3DF] dark:border-[#2B332F] rounded-2xl p-4 space-y-3">
        {isOrganizer && canModifyMembership && (
          <div className="flex flex-col sm:flex-row gap-2.5">
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void handleToggleJoinOpen()}
              className="min-h-[44px] px-4 rounded-xl border border-[#DCE3DF] dark:border-[#2B332F] bg-[#F6F8F6] dark:bg-[#161A18] text-xs font-semibold text-[#14201B] dark:text-[#F2F6F4] inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
            >
              {group.status === 'open' ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
              <span>
                {group.status === 'open'
                  ? isUrdu
                    ? 'شامل ہونا بند کریں'
                    : 'Close Joining'
                  : isUrdu
                    ? 'دوبارہ کھولیں'
                    : 'Reopen Joining'}
              </span>
            </button>
            <button
              type="button"
              disabled={!canConfirmBooking || busy !== null}
              onClick={() => void handleConfirmBooking()}
              className="flex-1 min-h-[44px] px-4 rounded-xl bg-[#0E4D3A] dark:bg-[#107355] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-[#0B3E2F] dark:hover:bg-[#0D5F46] disabled:bg-[#9CA8A2] disabled:dark:bg-[#2A332F] disabled:text-white/90 disabled:dark:text-[#98A8A0] disabled:cursor-not-allowed"
            >
              <Link2 className="w-4 h-4" />
              <span>
                {busy === 'book'
                  ? isUrdu
                    ? 'بکنگ بھیجی جا رہی ہے...'
                    : 'Submitting booking...'
                  : isUrdu
                    ? `ایک گاڑی بک کریں (${seats.joinedPassengers} مسافر)`
                    : `Request One Vehicle (${seats.joinedPassengers} pax)`}
              </span>
            </button>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 pt-1">
          {!isOrganizer && isMember && canModifyMembership && (
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => setLeaveOpen(true)}
              className="min-h-[40px] px-4 rounded-xl border border-[#FECACA] dark:border-[#7F2D2D] bg-[#FEF2F2] dark:bg-[#2C1414] text-xs font-semibold text-[#991B1B] dark:text-[#FCA5A5] inline-flex items-center gap-1.5"
            >
              <LogOut className="w-4 h-4" />
              <span>{isUrdu ? 'گروپ چھوڑیں' : 'Leave Group'}</span>
            </button>
          )}

          {canCancelGroup && (
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => setCancelOpen(true)}
              className="min-h-[40px] px-4 rounded-xl border border-[#FECACA] dark:border-[#7F2D2D] bg-[#FEF2F2] dark:bg-[#2C1414] text-xs font-semibold text-[#991B1B] dark:text-[#FCA5A5] inline-flex items-center gap-1.5"
            >
              <ShieldAlert className="w-4 h-4" />
              <span>{isUrdu ? 'پوری گروپ سواری منسوخ کریں' : 'Cancel Group Ride'}</span>
            </button>
          )}
        </div>
      </div>

      {/* QR Code Modal */}
      {qrOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="grp-qr-title"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#101311] border border-[#DCE3DF] dark:border-[#2B332F] p-5 space-y-4 text-center">
            <div className="flex items-center justify-between">
              <h3 id="grp-qr-title" className="text-base font-bold text-[#14201B] dark:text-[#F2F6F4]">
                {group.groupCode}
              </h3>
              <button
                type="button"
                onClick={() => setQrOpen(false)}
                aria-label="Close"
                className="p-1 rounded-lg text-[#52635B] dark:text-[#A8B7B0]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex justify-center bg-[#F6F8F6] dark:bg-[#161A18] border border-[#DCE3DF] dark:border-[#2B332F] rounded-xl p-4">
              {qrDataUrl ? (
                <img src={qrDataUrl} alt={`Group ${group.groupCode} QR`} className="w-48 h-48 rounded-lg bg-white p-2" />
              ) : (
                <span className="text-xs text-[#52635B] dark:text-[#A8B7B0]">Generating QR...</span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setQrOpen(false)}
              className="w-full min-h-[42px] rounded-xl bg-[#0E4D3A] dark:bg-[#107355] text-white text-xs font-semibold"
            >
              {isUrdu ? 'بند کریں' : 'Close'}
            </button>
          </div>
        </div>
      )}

      {/* Remove Member Confirmation Dialog */}
      {removeTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="grp-remove-title"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#101311] border border-[#DCE3DF] dark:border-[#2B332F] p-5 space-y-4">
            <h3 id="grp-remove-title" className="text-base font-bold text-[#14201B] dark:text-[#F2F6F4]">
              {isUrdu ? 'رکن کو ہٹائیں؟' : 'Remove member?'}
            </h3>
            <p className="text-xs text-[#52635B] dark:text-[#B4C3BC]">
              {isUrdu
                ? `کیا آپ ${removeTarget.name} کو اس گروپ سے ہٹانا چاہتے ہیں؟ ان کی نشستیں دوبارہ دستیاب ہو جائیں گی اور انہیں اطلاع دی جائے گی۔`
                : `Remove ${removeTarget.name} from this group ride? Their seat(s) will be freed and they will be notified.`}
            </p>
            <div className="flex gap-2 justify-end">
              <button
                type="button"
                onClick={() => setRemoveTarget(null)}
                className="min-h-[40px] px-4 rounded-xl border border-[#DCE3DF] dark:border-[#2B332F] text-xs font-semibold text-[#14201B] dark:text-[#F2F6F4]"
              >
                {isUrdu ? 'منسوخ' : 'Keep'}
              </button>
              <button
                type="button"
                disabled={busy === 'remove'}
                onClick={() => void handleConfirmRemove()}
                className="min-h-[40px] px-4 rounded-xl bg-[#991B1B] text-white text-xs font-semibold disabled:opacity-60"
              >
                {busy === 'remove' ? '...' : isUrdu ? 'ہٹائیں' : 'Remove'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Leave Group Confirmation Dialog */}
      {leaveOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="grp-leave-title"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#101311] border border-[#DCE3DF] dark:border-[#2B332F] p-5 space-y-4">
            <h3 id="grp-leave-title" className="text-base font-bold text-[#14201B] dark:text-[#F2F6F4]">
              {isUrdu ? 'گروپ سواری چھوڑیں؟' : 'Leave this group ride?'}
            </h3>
            <p className="text-xs text-[#52635B] dark:text-[#B4C3BC]">
              {isUrdu
                ? 'آپ کی نشستیں خالی ہو جائیں گی اور آرگنائزر کو اطلاع دی جائے گی۔'
                : 'Your reserved seat(s) will be freed and the organizer will be notified.'}
            </p>
            <div className="flex gap-2 justify-end">
              <button
                type="button"
                onClick={() => setLeaveOpen(false)}
                className="min-h-[40px] px-4 rounded-xl border border-[#DCE3DF] dark:border-[#2B332F] text-xs font-semibold text-[#14201B] dark:text-[#F2F6F4]"
              >
                {isUrdu ? 'واپس جائیں' : 'Stay'}
              </button>
              <button
                type="button"
                disabled={busy === 'leave'}
                onClick={() => void handleConfirmLeave()}
                className="min-h-[40px] px-4 rounded-xl bg-[#991B1B] text-white text-xs font-semibold disabled:opacity-60"
              >
                {busy === 'leave' ? '...' : isUrdu ? 'چھوڑ دیں' : 'Leave Group'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Accessible Cancel Group Ride Modal (Requires Reason) */}
      {cancelOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="grp-cancel-title"
        >
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#101311] border border-[#DCE3DF] dark:border-[#2B332F] p-5 space-y-4">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-5 h-5 text-[#991B1B] dark:text-[#FCA5A5] shrink-0 mt-0.5" />
              <div>
                <h3 id="grp-cancel-title" className="text-base font-bold text-[#14201B] dark:text-[#F2F6F4]">
                  {isUrdu ? 'گروپ سواری منسوخ کریں' : 'Cancel Group Ride'}
                </h3>
                <p className="text-xs text-[#52635B] dark:text-[#B4C3BC] mt-0.5">
                  {linkedBooking
                    ? isUrdu
                      ? 'متعلقہ گاڑی بکنگ بھی منسوخ ہوگی اور ڈرائیور/اراکین کو اطلاع دی جائے گی۔ ریکارڈ محفوظ رہے گا۔'
                      : 'The linked vehicle booking will also be cancelled and history will be preserved.'
                    : isUrdu
                      ? 'اراکین کو منسوخی کی اطلاع دی جائے گی۔ گروپ کا ریکارڈ حذف نہیں ہوگا۔'
                      : 'Members will be notified. The group record and history will be preserved.'}
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-semibold text-[#14201B] dark:text-[#F2F6F4]">
                {isUrdu ? 'منسوخی کی وجہ (ضروری)' : 'Cancellation reason (required)'}
              </label>
              <select
                value={cancelReasonId}
                onChange={(e) => setCancelReasonId(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-[#DCE3DF] dark:border-[#2B332F] bg-[#F6F8F6] dark:bg-[#161A18] px-3 text-xs text-[#14201B] dark:text-[#F2F6F4]"
              >
                {GROUP_CANCELLATION_REASONS.map((r) => (
                  <option key={r.id} value={r.id}>
                    {isUrdu ? r.ur : r.en}
                  </option>
                ))}
              </select>

              {cancelReasonId === 'other' && (
                <textarea
                  rows={2}
                  maxLength={200}
                  value={customCancelReason}
                  onChange={(e) => setCustomCancelReason(e.target.value)}
                  placeholder={isUrdu ? 'وجہ لکھیں...' : 'Enter cancellation reason...'}
                  className="w-full rounded-xl border border-[#DCE3DF] dark:border-[#2B332F] bg-[#F6F8F6] dark:bg-[#161A18] p-3 text-xs text-[#14201B] dark:text-[#F2F6F4] placeholder:text-[#6B7B73] dark:placeholder:text-[#8E9E96]"
                />
              )}
            </div>

            <div className="flex gap-2 justify-end pt-1">
              <button
                type="button"
                onClick={() => setCancelOpen(false)}
                className="min-h-[42px] px-4 rounded-xl border border-[#DCE3DF] dark:border-[#2B332F] text-xs font-semibold text-[#14201B] dark:text-[#F2F6F4]"
              >
                {isUrdu ? 'نہیں، جاری رکھیں' : 'Keep Ride'}
              </button>
              <button
                type="button"
                disabled={busy === 'cancel'}
                onClick={() => void handleConfirmCancelGroup()}
                className="min-h-[42px] px-4 rounded-xl bg-[#991B1B] text-white text-xs font-semibold disabled:opacity-60"
              >
                {busy === 'cancel' ? '...' : isUrdu ? 'منسوخی کی تصدیق' : 'Confirm Cancel'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
