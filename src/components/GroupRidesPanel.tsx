import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  CalendarClock,
  Car,
  Plus,
  Search,
  Users,
} from 'lucide-react';
import {
  findGroupRideByCode,
  joinGroupRide,
  subscribeUserGroupRides,
} from '../lib/firestoreService';
import {
  decodeGroupMeta,
  estimatePerPersonShare,
  extractGroupCodeFromInput,
  formatGroupSchedule,
  getGroupSeatStats,
  getGroupStatusMeta,
  getGroupVehicleOption,
  maskPhoneNumber,
} from '../lib/groupRideMeta';
import { formatUserFriendlyError } from '../lib/firebase';
import { GroupRideCreateWizard } from './GroupRideCreateWizard';
import { GroupRideDetailsView } from './GroupRideDetailsView';
import type { CoverageLocality } from '../lib/localities';
import type {
  BookingRecord,
  GroupRideRecord,
  Language,
  PlatformSettings,
  RouteRecord,
} from '../lib/types';

interface Props {
  uid: string;
  userName: string;
  userPhone: string;
  language: Language;
  routes: RouteRecord[];
  platformSettings: PlatformSettings;
  bookings?: BookingRecord[];
  extraLocalities?: CoverageLocality[];
  isFrozen?: boolean;
  initialGroupCode?: string | null;
  onClearInitialGroupCode?: () => void;
  onBookingCreated: (msg: string) => void;
}

export const GroupRidesPanel: React.FC<Props> = ({
  uid,
  userName,
  userPhone,
  language,
  routes,
  platformSettings,
  bookings = [],
  extraLocalities = [],
  isFrozen = false,
  initialGroupCode,
  onClearInitialGroupCode,
  onBookingCreated,
}) => {
  const isUrdu = language === 'ur';

  const [groups, setGroups] = useState<GroupRideRecord[]>([]);
  const [viewMode, setViewMode] = useState<'list' | 'create' | 'details'>('list');
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [fallbackCreatedGroup, setFallbackCreatedGroup] = useState<GroupRideRecord | null>(null);

  // Join by invite link or code
  const [lookupInput, setLookupInput] = useState(initialGroupCode || '');
  const [invitePreview, setInvitePreview] = useState<GroupRideRecord | null>(null);
  const [lookupLoading, setLookupLoading] = useState(false);
  const [joinName, setJoinName] = useState(userName);
  const [joinPhone, setJoinPhone] = useState(userPhone);
  const [joinSeats, setJoinSeats] = useState(1);
  const [joining, setJoining] = useState(false);

  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  useEffect(() => {
    setJoinName((prev) => prev || userName);
    setJoinPhone((prev) => prev || userPhone);
  }, [userName, userPhone]);

  useEffect(() => {
    const unsub = subscribeUserGroupRides(uid, setGroups);
    return unsub;
  }, [uid]);

  useEffect(() => {
    if (!initialGroupCode) return;
    setLookupInput(initialGroupCode);
    setViewMode('list');
    void handleLookup(initialGroupCode);
    onClearInitialGroupCode?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialGroupCode]);

  const bookingsById = useMemo(() => {
    const map = new Map<string, BookingRecord>();
    for (const b of bookings) {
      map.set(b.id, b);
    }
    return map;
  }, [bookings]);

  const activeGroup = useMemo(() => {
    if (!selectedGroupId) return null;
    const fromLive = groups.find((g) => g.id === selectedGroupId);
    if (fromLive) return fromLive;
    if (fallbackCreatedGroup && fallbackCreatedGroup.id === selectedGroupId) {
      return fallbackCreatedGroup;
    }
    return null;
  }, [groups, selectedGroupId, fallbackCreatedGroup]);

  const handleFlash = (kind: 'error' | 'success', msg: string) => {
    if (kind === 'error') {
      setErrorMsg(msg);
      setSuccessMsg('');
    } else {
      setSuccessMsg(msg);
      setErrorMsg('');
    }
  };

  const handleLookup = async (rawOverride?: string) => {
    const raw = (rawOverride ?? lookupInput).trim();
    const code = extractGroupCodeFromInput(raw);
    if (!code) {
      setErrorMsg(
        isUrdu
          ? 'براہِ کرم درست دعوت نامہ لنک یا کوڈ درج کریں۔'
          : 'Enter a valid group invite link or code.',
      );
      return;
    }
    setErrorMsg('');
    setSuccessMsg('');
    setLookupLoading(true);
    try {
      const found = await findGroupRideByCode(code);
      if (!found) {
        setInvitePreview(null);
        setErrorMsg(
          isUrdu
            ? `کوڈ "${code}" کے ساتھ کوئی گروپ سواری نہیں ملی۔`
            : `No group ride found with code "${code}".`,
        );
      } else {
        setInvitePreview(found);
        const seats = getGroupSeatStats(found);
        setJoinSeats(seats.remainingSeats > 0 ? 1 : 0);
      }
    } catch (err) {
      setErrorMsg(formatUserFriendlyError(err, isUrdu));
    } finally {
      setLookupLoading(false);
    }
  };

  const handleJoin = async () => {
    if (!invitePreview) return;
    if (isFrozen) {
      setErrorMsg(
        isUrdu ? 'آپ کا اکاؤنٹ منجمد ہے۔' : 'Your account is temporarily frozen from joining rides.',
      );
      return;
    }
    if (!joinName.trim() || joinPhone.trim().length < 6) {
      setErrorMsg(
        isUrdu ? 'اپنا نام اور درست فون نمبر درج کریں۔' : 'Enter your name and a valid phone number.',
      );
      return;
    }
    const seats = getGroupSeatStats(invitePreview);
    if (invitePreview.status !== 'open' || seats.remainingSeats === 0) {
      setErrorMsg(
        isUrdu ? 'یہ گروپ بند ہے یا تمام نشستیں مکمل ہیں۔' : 'This group is closed or already full.',
      );
      return;
    }
    setJoining(true);
    setErrorMsg('');
    try {
      const updated = await joinGroupRide({
        groupId: invitePreview.id,
        uid,
        name: joinName,
        phone: joinPhone,
        seats: Math.max(1, Math.min(seats.remainingSeats, joinSeats || 1)),
      });
      setInvitePreview(null);
      setLookupInput('');
      setSelectedGroupId(updated.id);
      setFallbackCreatedGroup(updated);
      setViewMode('details');
      setSuccessMsg(
        isUrdu
          ? `آپ کامیابی سے گروپ ${updated.groupCode} میں شامل ہو گئے!`
          : `You joined group ride ${updated.groupCode}!`,
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error && !err.message.startsWith('{')
          ? err.message
          : formatUserFriendlyError(err, isUrdu),
      );
    } finally {
      setJoining(false);
    }
  };

  // Wizard Screen
  if (viewMode === 'create') {
    return (
      <div className="max-w-3xl mx-auto">
        <GroupRideCreateWizard
          uid={uid}
          userName={userName}
          userPhone={userPhone}
          language={language}
          routes={routes}
          platformSettings={platformSettings}
          extraLocalities={extraLocalities}
          isFrozen={isFrozen}
          onCancel={() => {
            setViewMode('list');
            setErrorMsg('');
          }}
          onCreated={({ group }) => {
            setFallbackCreatedGroup(group);
            setSelectedGroupId(group.id);
            setViewMode('details');
            setSuccessMsg(
              isUrdu
                ? `گروپ ${group.groupCode} بن گیا! لنک یا QR کوڈ دوستوں کے ساتھ شیئر کریں۔`
                : `Group ${group.groupCode} created! Share the invite link or QR code with friends.`,
            );
          }}
        />
      </div>
    );
  }

  // Details Screen
  if (viewMode === 'details' && activeGroup) {
    const linkedBooking = activeGroup.bookingId ? bookingsById.get(activeGroup.bookingId) ?? null : null;
    return (
      <div className="max-w-3xl mx-auto space-y-3">
        {errorMsg && (
          <div
            role="alert"
            className="rounded-xl bg-[#FEF2F2] dark:bg-[#2C1414] border border-[#FECACA] dark:border-[#7F2D2D] px-4 py-3 text-xs font-medium text-[#991B1B] dark:text-[#FCA5A5]"
          >
            {errorMsg}
          </div>
        )}
        {successMsg && (
          <div className="rounded-xl bg-[#E7F0EC] dark:bg-[#112A22] border border-[#BBD3C8] dark:border-[#245A47] px-4 py-3 text-xs font-medium text-[#0E4D3A] dark:text-[#6EE7B7]">
            {successMsg}
          </div>
        )}
        <GroupRideDetailsView
          group={activeGroup}
          uid={uid}
          userName={userName}
          language={language}
          platformSettings={platformSettings}
          linkedBooking={linkedBooking}
          extraLocalities={extraLocalities}
          isFrozen={isFrozen}
          onBack={() => {
            setViewMode('list');
            setSelectedGroupId(null);
            setErrorMsg('');
          }}
          onBookingCreated={onBookingCreated}
          onFlash={handleFlash}
        />
      </div>
    );
  }

  // Main Simplified Group Rides Page (3 clear sections only)
  return (
    <div className="max-w-4xl mx-auto space-y-5">
      {/* Page Title */}
      <div className="space-y-1">
        <h1 className="text-xl sm:text-2xl font-bold text-[#14201B] dark:text-[#F2F6F4] inline-flex items-center gap-2">
          <Users className="w-6 h-6 text-[#0E4D3A] dark:text-[#34D399]" />
          <span>{isUrdu ? 'گروپ سواری' : 'Group Rides'}</span>
        </h1>
        <p className="text-xs text-[#52635B] dark:text-[#A8B7B0]">
          {isUrdu
            ? 'دوستوں یا فیملی کے ساتھ مل کر سفر کریں اور سب کے لیے ایک ہی گاڑی بک کریں۔'
            : 'Coordinate a trip with friends or family and book one reserved vehicle together.'}
        </p>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="rounded-xl bg-[#FEF2F2] dark:bg-[#2C1414] border border-[#FECACA] dark:border-[#7F2D2D] px-4 py-3 text-xs font-medium text-[#991B1B] dark:text-[#FCA5A5]"
        >
          {errorMsg}
        </div>
      )}
      {successMsg && (
        <div className="rounded-xl bg-[#E7F0EC] dark:bg-[#112A22] border border-[#BBD3C8] dark:border-[#245A47] px-4 py-3 text-xs font-medium text-[#0E4D3A] dark:text-[#6EE7B7]">
          {successMsg}
        </div>
      )}

      {/* SECTION 1 — Create a Group Ride */}
      <section className="rounded-2xl bg-[#0E4D3A] dark:bg-[#112A22] border border-[#0E4D3A] dark:border-[#245A47] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-base sm:text-lg font-bold text-white">
            {isUrdu ? 'نئی گروپ سواری بنائیں' : 'Create a Group Ride'}
          </h2>
          <p className="text-xs text-[#D6EAE1] leading-relaxed">
            {isUrdu
              ? 'راستہ، وقت اور گاڑی منتخب کریں — فوری دعوت نامہ لنک اور QR کوڈ حاصل کریں۔'
              : 'Pick your route, time, and vehicle — get a shareable invite link and QR code in 4 quick steps.'}
          </p>
        </div>
        <button
          type="button"
          disabled={isFrozen}
          onClick={() => {
            setErrorMsg('');
            setSuccessMsg('');
            setViewMode('create');
          }}
          className="min-h-[46px] px-5 rounded-xl bg-white text-[#0E4D3A] dark:bg-[#34D399] dark:text-[#081A14] text-xs font-bold inline-flex items-center justify-center gap-1.5 shrink-0 hover:bg-[#E7F0EC] dark:hover:bg-[#6EE7B7] disabled:opacity-60 disabled:cursor-not-allowed"
        >
          <Plus className="w-4 h-4" />
          <span>{isUrdu ? 'گروپ بنائیں' : 'Start New Group'}</span>
        </button>
      </section>

      {/* SECTION 2 — Join a Group Ride */}
      <section className="rounded-2xl bg-white dark:bg-[#101311] border border-[#DCE3DF] dark:border-[#2B332F] p-4 sm:p-5 space-y-3">
        <div>
          <h2 className="text-sm sm:text-base font-bold text-[#14201B] dark:text-[#F2F6F4]">
            {isUrdu ? 'گروپ سواری میں شامل ہوں' : 'Join a Group Ride'}
          </h2>
          <p className="text-xs text-[#52635B] dark:text-[#A8B7B0] mt-0.5">
            {isUrdu
              ? 'دوست کا دعوت نامہ لنک یا کوڈ (مثلاً CW7K9M2P) پیسٹ کریں۔'
              : 'Paste an invitation link or group code from your organizer.'}
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={lookupInput}
            onChange={(e) => setLookupInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void handleLookup();
              }
            }}
            placeholder={isUrdu ? 'دعوت نامہ لنک یا کوڈ...' : 'Invite link or code (e.g. CW7K9M2P)'}
            aria-label={isUrdu ? 'گروپ دعوت نامہ لنک یا کوڈ' : 'Group invite link or code'}
            className="flex-1 min-h-[44px] rounded-xl border border-[#DCE3DF] dark:border-[#2B332F] bg-[#F6F8F6] dark:bg-[#161A18] px-3.5 text-sm text-[#14201B] dark:text-[#F2F6F4] placeholder:text-[#6B7B73] dark:placeholder:text-[#8E9E96] focus:outline-none focus:border-[#0E4D3A] dark:focus:border-[#34D399]"
          />
          <button
            type="button"
            disabled={lookupLoading}
            onClick={() => void handleLookup()}
            className="min-h-[44px] px-5 rounded-xl bg-[#0E4D3A] dark:bg-[#107355] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-[#0B3E2F] dark:hover:bg-[#0D5F46] disabled:bg-[#9CA8A2] disabled:dark:bg-[#2A332F] disabled:cursor-not-allowed"
          >
            <Search className="w-4 h-4" />
            <span>{lookupLoading ? (isUrdu ? 'تلاش...' : 'Finding...') : isUrdu ? 'تلاش کریں' : 'Find Group'}</span>
          </button>
        </div>

        {invitePreview && (() => {
          const seats = getGroupSeatStats(invitePreview);
          const alreadyMember = invitePreview.memberUids.includes(uid);
          const previewMeta = decodeGroupMeta(invitePreview);
          const previewVeh = getGroupVehicleOption(previewMeta.vehicleType);
          const estShare = estimatePerPersonShare(invitePreview.estimatedVehicleFare, seats.maxSeats);
          return (
            <div className="rounded-xl bg-[#E7F0EC]/75 dark:bg-[#112A22] border border-[#BBD3C8] dark:border-[#245A47] p-4 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 space-y-0.5">
                  <p className="text-sm font-bold text-[#14201B] dark:text-[#F2F6F4]">
                    {invitePreview.pickupLocation} → {invitePreview.destination}
                  </p>
                  <p className="text-xs text-[#3A5248] dark:text-[#BDDCD0] tabular-nums">
                    {formatGroupSchedule(invitePreview.scheduledTime, isUrdu)} ·{' '}
                    {isUrdu ? previewVeh.labelUr : previewVeh.labelEn} ·{' '}
                    {seats.remainingSeats}/{seats.maxSeats}{' '}
                    {isUrdu ? 'نشستیں باقی' : 'seats left'}
                  </p>
                  <p className="text-[11px] text-[#52635B] dark:text-[#A9C5B9]">
                    {isUrdu ? 'آرگنائزر: ' : 'Organizer: '}
                    <strong className="text-[#14201B] dark:text-[#F2F6F4]">{invitePreview.organizerName}</strong>
                    {!alreadyMember && invitePreview.organizerPhone
                      ? ` (${maskPhoneNumber(invitePreview.organizerPhone)})`
                      : ''}
                  </p>
                </div>
                <div className="text-end shrink-0">
                  <p className="font-mono text-sm font-extrabold text-[#9A5806] dark:text-[#FCD38D] tabular-nums">
                    ~PKR {invitePreview.estimatedVehicleFare}
                  </p>
                  <p className="text-[11px] text-[#52635B] dark:text-[#C4D6CE] tabular-nums">
                    ~PKR {estShare}/{isUrdu ? 'فرد (تخمینہ)' : 'pax est.'}
                  </p>
                </div>
              </div>

              {alreadyMember ? (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-[#0E4D3A] dark:text-[#6EE7B7]">
                    {isUrdu ? 'آپ پہلے سے اس گروپ میں شامل ہیں۔' : 'You are already a member of this group.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setFallbackCreatedGroup(invitePreview);
                      setSelectedGroupId(invitePreview.id);
                      setViewMode('details');
                    }}
                    className="min-h-[38px] px-3.5 rounded-lg bg-[#0E4D3A] dark:bg-[#107355] text-white text-xs font-semibold"
                  >
                    {isUrdu ? 'تفصیلات دیکھیں' : 'View Details'}
                  </button>
                </div>
              ) : invitePreview.status !== 'open' || seats.remainingSeats === 0 ? (
                <p className="text-xs font-semibold text-[#9A5806] dark:text-[#FCD38D]">
                  {isUrdu ? 'یہ گروپ بند ہے یا تمام نشستیں پُر ہو چکی ہیں۔' : 'This group is closed or full.'}
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                  <input
                    type="text"
                    value={joinName}
                    onChange={(e) => setJoinName(e.target.value)}
                    placeholder={isUrdu ? 'آپ کا نام' : 'Your name'}
                    className="min-h-[42px] rounded-xl border border-[#DCE3DF] dark:border-[#2B332F] bg-white dark:bg-[#0D1311] px-3 text-xs text-[#14201B] dark:text-[#F2F6F4] placeholder:text-[#6B7B73] dark:placeholder:text-[#8E9E96]"
                  />
                  <input
                    type="tel"
                    value={joinPhone}
                    onChange={(e) => setJoinPhone(e.target.value)}
                    placeholder="03XX-XXXXXXX"
                    className="min-h-[42px] rounded-xl border border-[#DCE3DF] dark:border-[#2B332F] bg-white dark:bg-[#0D1311] px-3 text-xs font-mono text-[#14201B] dark:text-[#F2F6F4] placeholder:text-[#6B7B73] dark:placeholder:text-[#8E9E96]"
                  />
                  <input
                    type="number"
                    min={1}
                    max={seats.remainingSeats}
                    value={joinSeats}
                    onChange={(e) =>
                      setJoinSeats(Math.max(1, Math.min(seats.remainingSeats, Number(e.target.value) || 1)))
                    }
                    aria-label={isUrdu ? 'نشستوں کی تعداد' : 'Seats to reserve'}
                    className="min-h-[42px] rounded-xl border border-[#DCE3DF] dark:border-[#2B332F] bg-white dark:bg-[#0D1311] px-3 text-xs font-mono text-[#14201B] dark:text-[#F2F6F4] tabular-nums"
                  />
                  <button
                    type="button"
                    disabled={joining || isFrozen}
                    onClick={() => void handleJoin()}
                    className="min-h-[42px] rounded-xl bg-[#0E4D3A] dark:bg-[#107355] text-white text-xs font-semibold hover:bg-[#0B3E2F] disabled:bg-[#9CA8A2] disabled:dark:bg-[#2A332F] disabled:cursor-not-allowed"
                  >
                    {joining ? (isUrdu ? 'شامل ہو رہے ہیں...' : 'Joining...') : isUrdu ? 'شامل ہوں' : 'Join Group'}
                  </button>
                </div>
              )}
            </div>
          );
        })()}
      </section>

      {/* SECTION 3 — My Group Rides (Compact Ride Cards) */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm sm:text-base font-bold text-[#14201B] dark:text-[#F2F6F4]">
            {isUrdu ? 'میری گروپ سواریاں' : 'My Group Rides'}{' '}
            <span className="text-[#52635B] dark:text-[#98A8A0] font-normal">({groups.length})</span>
          </h2>
        </div>

        {groups.length === 0 ? (
          <div className="rounded-2xl bg-white dark:bg-[#101311] border border-[#DCE3DF] dark:border-[#2B332F] p-8 text-center space-y-2">
            <Users className="w-8 h-8 text-[#52635B] dark:text-[#6B7B73] mx-auto" />
            <p className="text-sm font-semibold text-[#14201B] dark:text-[#F2F6F4]">
              {isUrdu ? 'ابھی کوئی گروپ سواری نہیں ہے' : 'No group rides yet'}
            </p>
            <p className="text-xs text-[#52635B] dark:text-[#A8B7B0]">
              {isUrdu
                ? 'اوپر سے نئی گروپ سواری بنائیں یا دوست کے لنک کے ذریعے شامل ہوں۔'
                : 'Create a new group above or join one with a friend’s invite link.'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {groups.map((g) => {
              const linkedBooking = g.bookingId ? bookingsById.get(g.bookingId) ?? null : null;
              const statusMeta = getGroupStatusMeta(g.status, linkedBooking?.bookingStatus, isUrdu);
              const meta = decodeGroupMeta(g);
              const vehicle = getGroupVehicleOption(meta.vehicleType);
              const seats = getGroupSeatStats(g);
              const estTotal =
                linkedBooking && linkedBooking.finalFare > 0
                  ? linkedBooking.finalFare
                  : g.estimatedVehicleFare;
              const estPerPax = estimatePerPersonShare(estTotal, Math.max(1, seats.joinedPassengers));

              return (
                <article
                  key={g.id}
                  className="rounded-2xl bg-white dark:bg-[#101311] border border-[#DCE3DF] dark:border-[#2B332F] p-4 flex flex-col justify-between gap-3 hover:border-[#0E4D3A]/60 dark:hover:border-[#34D399]/60 transition-colors"
                >
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-bold text-[#14201B] dark:text-[#F2F6F4] leading-snug">
                        {g.pickupLocation} → {g.destination}
                      </p>
                      <span
                        className={`px-2 py-0.5 rounded-md border text-[10px] font-bold shrink-0 ${statusMeta.badgeClass}`}
                      >
                        {statusMeta.label}
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-[#52635B] dark:text-[#B4C3BC]">
                      <span className="inline-flex items-center gap-1">
                        <CalendarClock className="w-3.5 h-3.5 text-[#0E4D3A] dark:text-[#34D399]" />
                        {formatGroupSchedule(g.scheduledTime, isUrdu)}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Car className="w-3.5 h-3.5 text-[#0E4D3A] dark:text-[#34D399]" />
                        {isUrdu ? vehicle.labelUr : vehicle.labelEn}
                      </span>
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Users className="w-3.5 h-3.5 text-[#0E4D3A] dark:text-[#34D399]" />
                        {seats.joinedPassengers}/{seats.maxSeats}{' '}
                        {seats.remainingSeats > 0
                          ? isUrdu
                            ? `(${seats.remainingSeats} باقی)`
                            : `(${seats.remainingSeats} left)`
                          : isUrdu
                            ? '(مکمل)'
                            : '(full)'}
                      </span>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-[#DCE3DF] dark:border-[#2B332F] flex items-end justify-between gap-3">
                    <div>
                      <p className="text-[11px] text-[#52635B] dark:text-[#A8B7B0]">
                        {linkedBooking?.driverId
                          ? isUrdu
                            ? 'قبول شدہ کرایہ'
                            : 'Final fare'
                          : isUrdu
                            ? 'متوقع کل کرایہ'
                            : 'Est. total fare'}
                      </p>
                      <p className="font-mono text-sm font-extrabold text-[#9A5806] dark:text-[#FCD38D] tabular-nums">
                        {linkedBooking?.driverId ? '' : '~'}PKR {estTotal}
                      </p>
                      <p className="text-[10.5px] text-[#52635B] dark:text-[#9CB0A6] tabular-nums">
                        ~PKR {estPerPax}/{isUrdu ? 'مسافر (تخمینہ)' : 'pax (est.)'}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setSelectedGroupId(g.id);
                        setViewMode('details');
                        setErrorMsg('');
                      }}
                      className="min-h-[40px] px-4 rounded-xl bg-[#0E4D3A] dark:bg-[#107355] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#0B3E2F] dark:hover:bg-[#0D5F46] shrink-0"
                    >
                      <span>{isUrdu ? 'تفصیلات' : 'View Details'}</span>
                      <ArrowRight className={`w-3.5 h-3.5 ${isUrdu ? 'rotate-180' : ''}`} />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
