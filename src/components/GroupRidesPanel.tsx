import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  Link2,
  Lock,
  Plus,
  QrCode,
  Search,
  Send,
  Trash2,
  Unlock,
  Users,
} from 'lucide-react';
import { CARWAAN_LOCALITIES, LOCALITY_ZONES } from '../lib/localities';
import {
  buildFareBreakdownSnapshot,
  calculateBookingFareSummary,
  resolveFareConfig,
} from '../lib/fareEngine';
import {
  confirmGroupRideBooking,
  createGroupRide,
  findGroupRideByCode,
  joinGroupRide,
  removeGroupRideMember,
  setGroupRideStatus,
  subscribeUserGroupRides,
} from '../lib/firestoreService';
import { fetchRoadDistance } from '../lib/roadDistance';
import { buildGroupInviteUrl, buildWhatsAppShareUrl } from '../lib/validation';
import { formatUserFriendlyError } from '../lib/firebase';
import type {
  GroupRideRecord,
  Language,
  PlatformSettings,
  RouteRecord,
  SeatingGroup,
} from '../lib/types';

interface Props {
  uid: string;
  userName: string;
  userPhone: string;
  language: Language;
  routes: RouteRecord[];
  platformSettings: PlatformSettings;
  isFrozen?: boolean;
  initialGroupCode?: string | null;
  onClearInitialGroupCode?: () => void;
  onBookingCreated: (msg: string) => void;
}

const ZONES = ['A', 'B', 'C', 'D', 'E'] as const;

export const GroupRidesPanel: React.FC<Props> = ({
  uid,
  userName,
  userPhone,
  language,
  routes,
  platformSettings,
  isFrozen = false,
  initialGroupCode,
  onClearInitialGroupCode,
  onBookingCreated,
}) => {
  const isUrdu = language === 'ur';
  const fareConfig = useMemo(() => resolveFareConfig(platformSettings), [platformSettings]);
  const maxCap = Math.min(8, Math.max(2, fareConfig.maxPassengerCapacity));

  const [groups, setGroups] = useState<GroupRideRecord[]>([]);
  const [showCreate, setShowCreate] = useState(false);
  const [pickupId, setPickupId] = useState('loc-hakim-abad');
  const [destId, setDestId] = useState('loc-nowshera-cantt');
  const [scheduledTime, setScheduledTime] = useState('');
  const [seatingGroup, setSeatingGroup] = useState<SeatingGroup>('family');
  const [maxSeats, setMaxSeats] = useState<number>(4);
  const [organizerSeats, setOrganizerSeats] = useState<number>(1);
  const [notes, setNotes] = useState('');
  const [creating, setCreating] = useState(false);

  const [lookupCode, setLookupCode] = useState(initialGroupCode || '');
  const [invitePreview, setInvitePreview] = useState<GroupRideRecord | null>(null);
  const [lookupLoading, setLookupLoading] = useState(false);
  const [joinName, setJoinName] = useState(userName);
  const [joinPhone, setJoinPhone] = useState(userPhone);
  const [joinSeats, setJoinSeats] = useState(1);
  const [joining, setJoining] = useState(false);

  const [qrGroup, setQrGroup] = useState<GroupRideRecord | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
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
    setLookupCode(initialGroupCode);
    void handleLookup(initialGroupCode);
    onClearInitialGroupCode?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialGroupCode]);

  useEffect(() => {
    if (!qrGroup) {
      setQrDataUrl('');
      return;
    }
    const url = buildGroupInviteUrl(qrGroup.groupCode);
    QRCode.toDataURL(url, {
      width: 280,
      margin: 2,
      color: { dark: '#0E4D3A', light: '#FFFFFF' },
    })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(''));
  }, [qrGroup]);

  const localityOptions = ZONES.map((zone) => ({
    zone,
    label: isUrdu ? LOCALITY_ZONES[zone].ur : LOCALITY_ZONES[zone].en,
    items: CARWAAN_LOCALITIES.filter((l) => l.zone === zone),
  }));

  const handleLookup = async (codeOverride?: string) => {
    const code = (codeOverride ?? lookupCode).trim().toUpperCase();
    if (!code) return;
    setErrorMsg('');
    setSuccessMsg('');
    setLookupLoading(true);
    try {
      const found = await findGroupRideByCode(code);
      if (!found) {
        setInvitePreview(null);
        setErrorMsg(
          isUrdu
            ? `گروپ کوڈ "${code}" نہیں ملا۔`
            : `No group ride found with code "${code}".`,
        );
      } else {
        setInvitePreview(found);
      }
    } catch (err) {
      setErrorMsg(formatUserFriendlyError(err, isUrdu));
    } finally {
      setLookupLoading(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isFrozen) {
      setErrorMsg(isUrdu ? 'آپ کا اکاؤنٹ عارضی طور پر منجمد ہے۔' : 'Your account is frozen from creating new group rides.');
      return;
    }
    const pickup = CARWAAN_LOCALITIES.find((l) => l.id === pickupId);
    const dest = CARWAAN_LOCALITIES.find((l) => l.id === destId);
    const activeRoute = routes.find((r) => r.isActive) ?? routes[0];
    if (!pickup || !dest || pickup.id === dest.id) {
      setErrorMsg(isUrdu ? 'مختلف پک اپ اور منزل منتخب کریں۔' : 'Choose two different localities.');
      return;
    }
    if (!activeRoute) {
      setErrorMsg(isUrdu ? 'ابھی کوئی روٹ فعال نہیں ہے۔' : 'No active route is configured yet.');
      return;
    }
    setCreating(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const road = await fetchRoadDistance(pickup.lat, pickup.lng, dest.lat, dest.lng);
      const summary = calculateBookingFareSummary(
        road.distanceKm,
        'family',
        maxSeats,
        fareConfig,
        road.durationMin,
        'private',
      );
      const created = await createGroupRide({
        organizerId: uid,
        organizerName: userName,
        organizerPhone: userPhone,
        routeId: activeRoute.id,
        pickupLocation: isUrdu ? pickup.nameUr : pickup.name,
        destination: isUrdu ? dest.nameUr : dest.name,
        pickupLat: pickup.lat,
        pickupLng: pickup.lng,
        destLat: dest.lat,
        destLng: dest.lng,
        distanceKm: road.distanceKm,
        scheduledTime,
        seatingGroup,
        maxSeats: Math.min(maxCap, Math.max(2, maxSeats)),
        organizerSeats: Math.min(maxSeats, Math.max(1, organizerSeats)),
        notes,
        estimatedVehicleFare: summary.suggestedFareToStore,
      });
      setShowCreate(false);
      setNotes('');
      setScheduledTime('');
      setSuccessMsg(
        isUrdu
          ? `گروپ سواری بن گئی! کوڈ: ${created.groupCode}۔ لنک یا QR کوڈ دوستوں کو بھیجیں۔`
          : `Group ride created! Code: ${created.groupCode}. Share the invite link or QR code below.`,
      );
    } catch (err) {
      setErrorMsg(formatUserFriendlyError(err, isUrdu));
    } finally {
      setCreating(false);
    }
  };

  const handleJoin = async () => {
    if (!invitePreview) return;
    if (isFrozen) {
      setErrorMsg(isUrdu ? 'آپ کا اکاؤنٹ منجمد ہے۔' : 'Your account is frozen from joining new rides.');
      return;
    }
    if (!joinName.trim() || joinPhone.trim().length < 6) {
      setErrorMsg(isUrdu ? 'براہِ کرم اپنا نام اور درست فون نمبر درج کریں۔' : 'Enter your name and valid phone number.');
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
        seats: joinSeats,
      });
      setInvitePreview(updated);
      setSuccessMsg(
        isUrdu
          ? `آپ کامیابی سے گروپ ${updated.groupCode} میں شامل ہو گئے!`
          : `You joined group ride ${updated.groupCode}!`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error && !err.message.startsWith('{') ? err.message : formatUserFriendlyError(err, isUrdu));
    } finally {
      setJoining(false);
    }
  };

  const handleCopyInvite = async (group: GroupRideRecord) => {
    const url = buildGroupInviteUrl(group.groupCode);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(group.id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      setErrorMsg(isUrdu ? 'لنک کاپی نہیں ہو سکا۔' : 'Could not copy link.');
    }
  };

  const handleConfirmBooking = async (group: GroupRideRecord) => {
    setBusyId(group.id);
    setErrorMsg('');
    try {
      const totalSeats = group.members.reduce((sum, m) => sum + Math.max(1, m.seats || 1), 0);
      const summary = calculateBookingFareSummary(
        group.distanceKm || 2,
        'family',
        totalSeats,
        fareConfig,
        null,
        'private',
      );
      const res = await confirmGroupRideBooking({
        group,
        vehicleFare: summary.suggestedFareToStore,
        pricingConfigVersion: summary.pricingConfigVersion,
        fareBreakdownSnapshot: buildFareBreakdownSnapshot(summary),
        autoPublish: platformSettings.autoApprovalEnabled !== false,
        maxCapacity: maxCap,
      });
      onBookingCreated(
        res.status === 'LOOKING_FOR_DRIVERS'
          ? isUrdu
            ? `گروپ ${group.groupCode} کی ایک پوری گاڑی بکنگ ڈرائیورز کے لیے شائع کر دی گئی (کل PKR ${summary.suggestedFareToStore})!`
            : `Group ${group.groupCode} published as one reserved-vehicle booking (PKR ${summary.suggestedFareToStore} total)!`
          : isUrdu
            ? `گروپ ${group.groupCode} کی بکنگ جائزے کے لیے محفوظ کر لی گئی۔`
            : `Group ${group.groupCode} booking saved for review.`,
      );
    } catch (err) {
      setErrorMsg(formatUserFriendlyError(err, isUrdu));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#14201B] inline-flex items-center gap-2">
            <Users className="w-6 h-6 text-[#0E4D3A]" />
            <span>{isUrdu ? 'گروپ سواری اور دعوت نامے' : 'Group Rides & Invitations'}</span>
          </h1>
          <p className="text-xs text-[#52635B] mt-0.5">
            {isUrdu
              ? 'ایک گروپ بنائیں، دوستوں کو لنک یا QR بھیجیں، پھر سب کے لیے ایک ہی گاڑی بک کریں۔'
              : 'Organize friends or family with a shareable link or QR code, then confirm one reserved vehicle.'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate((v) => !v)}
          disabled={isFrozen}
          className="min-h-[42px] px-4 rounded-xl bg-[#0E4D3A] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#0B3E2F] disabled:opacity-50"
        >
          <Plus className="w-4 h-4" />
          <span>{showCreate ? (isUrdu ? 'بند کریں' : 'Close Form') : isUrdu ? 'نیا گروپ بنائیں' : 'Create Group Ride'}</span>
        </button>
      </div>

      {errorMsg && (
        <div className="rounded-xl bg-[#FEF2F2] border border-[#FECACA] px-4 py-3 text-xs text-[#991B1B]">
          {errorMsg}
        </div>
      )}
      {successMsg && (
        <div className="rounded-xl bg-[#E7F0EC] border border-[#BBD3C8] px-4 py-3 text-xs text-[#0E4D3A] font-medium">
          {successMsg}
        </div>
      )}

      {/* Create Group Ride Form */}
      {showCreate && (
        <form onSubmit={handleCreate} className="bg-white border border-[#DCE3DF] rounded-2xl p-5 space-y-4">
          <h2 className="text-base font-bold text-[#14201B]">
            {isUrdu ? 'نئی گروپ سواری ترتیب دیں' : 'Create a New Group Ride'}
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#14201B] mb-1">{isUrdu ? 'پک اپ' : 'Pickup'}</label>
              <select
                value={pickupId}
                onChange={(e) => setPickupId(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 text-sm"
              >
                {localityOptions.map((g) => (
                  <optgroup key={g.zone} label={g.label}>
                    {g.items.map((loc) => (
                      <option key={loc.id} value={loc.id}>{isUrdu ? loc.nameUr : loc.name}</option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#14201B] mb-1">{isUrdu ? 'منزل' : 'Destination'}</label>
              <select
                value={destId}
                onChange={(e) => setDestId(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 text-sm"
              >
                {localityOptions.map((g) => (
                  <optgroup key={g.zone} label={g.label}>
                    {g.items.map((loc) => (
                      <option key={loc.id} value={loc.id}>{isUrdu ? loc.nameUr : loc.name}</option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#14201B] mb-1">{isUrdu ? 'زمرہ' : 'Category'}</label>
              <select
                value={seatingGroup}
                onChange={(e) => setSeatingGroup(e.target.value as SeatingGroup)}
                className="w-full min-h-[44px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 text-sm"
              >
                <option value="family">{isUrdu ? 'فیملی / گروپ' : 'Family / Group'}</option>
                <option value="women">{isUrdu ? 'خواتین' : 'Women Only'}</option>
                <option value="men">{isUrdu ? 'مرد حضرات' : 'Men Only'}</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#14201B] mb-1">{isUrdu ? 'کل نشستیں' : 'Max Seats (2–8)'}</label>
              <input
                type="number"
                min={2}
                max={maxCap}
                value={maxSeats}
                onChange={(e) => setMaxSeats(Math.max(2, Math.min(maxCap, Number(e.target.value) || 2)))}
                className="w-full min-h-[44px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 text-sm font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#14201B] mb-1">{isUrdu ? 'آپ کی نشستیں' : 'Your Seats'}</label>
              <input
                type="number"
                min={1}
                max={Math.max(1, maxSeats - 1)}
                value={organizerSeats}
                onChange={(e) => setOrganizerSeats(Math.max(1, Math.min(maxSeats - 1, Number(e.target.value) || 1)))}
                className="w-full min-h-[44px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 text-sm font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#14201B] mb-1">{isUrdu ? 'وقت (اختیاری)' : 'Travel Time'}</label>
              <input
                type="datetime-local"
                value={scheduledTime}
                onChange={(e) => setScheduledTime(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-2.5 text-xs font-mono"
              />
            </div>
          </div>

          <input
            type="text"
            maxLength={300}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={isUrdu ? 'گروپ کے لیے نوٹ (مثلاً میٹنگ پوائنٹ)...' : 'Group notes (e.g. meetup gate or landmark)...'}
            className="w-full min-h-[44px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3.5 text-sm"
          />

          <button
            type="submit"
            disabled={creating}
            className="min-h-[46px] px-6 rounded-xl bg-[#0E4D3A] text-white text-sm font-semibold hover:bg-[#0B3E2F] disabled:opacity-50"
          >
            {creating ? '...' : isUrdu ? 'گروپ سواری بنائیں اور لنک حاصل کریں' : 'Create Group & Generate Invite'}
          </button>
        </form>
      )}

      {/* Join by Code / Invite Link */}
      <div className="bg-white border border-[#DCE3DF] rounded-2xl p-4 space-y-3">
        <p className="text-sm font-bold text-[#14201B]">
          {isUrdu ? 'دعوت نامے کے کوڈ سے شامل ہوں' : 'Join a Group Ride by Code'}
        </p>
        <div className="flex gap-2">
          <input
            type="text"
            value={lookupCode}
            onChange={(e) => setLookupCode(e.target.value.toUpperCase())}
            placeholder="e.g. CW7K9M2P"
            maxLength={16}
            className="flex-1 min-h-[44px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3.5 text-sm font-mono uppercase"
          />
          <button
            type="button"
            disabled={lookupLoading}
            onClick={() => void handleLookup()}
            className="min-h-[44px] px-4 rounded-xl bg-[#0E4D3A] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            <Search className="w-4 h-4" />
            <span>{lookupLoading ? '...' : isUrdu ? 'تلاش' : 'Find'}</span>
          </button>
        </div>

        {invitePreview && (() => {
          const used = invitePreview.members.reduce((s, m) => s + Math.max(1, m.seats || 1), 0);
          const remaining = Math.max(0, invitePreview.maxSeats - used);
          const alreadyMember = invitePreview.memberUids.includes(uid);
          return (
            <div className="rounded-xl bg-[#E7F0EC]/70 border border-[#BBD3C8] p-4 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-sm font-bold text-[#14201B]">
                    {invitePreview.pickupLocation} → {invitePreview.destination}
                  </p>
                  <p className="text-xs text-[#52635B] mt-0.5 tabular-nums">
                    {isUrdu ? 'آرگنائزر: ' : 'Organizer: '}{invitePreview.organizerName} ·{' '}
                    <span className="font-mono font-bold text-[#0E4D3A]">{invitePreview.groupCode}</span> ·{' '}
                    {remaining}/{invitePreview.maxSeats} {isUrdu ? 'نشستیں باقی' : 'seats left'}
                  </p>
                </div>
                <span className="font-mono text-sm font-extrabold text-[#9A5806]">
                  ~PKR {invitePreview.estimatedVehicleFare} {isUrdu ? 'کل گاڑی' : 'total'}
                </span>
              </div>

              {alreadyMember ? (
                <p className="text-xs font-semibold text-[#0E4D3A]">
                  {isUrdu ? 'آپ پہلے سے اس گروپ کے رکن ہیں۔' : 'You are already a member of this group.'}
                </p>
              ) : invitePreview.status !== 'open' || remaining === 0 ? (
                <p className="text-xs font-semibold text-[#9A5806]">
                  {isUrdu ? 'یہ گروپ بند ہے یا مکمل ہو چکا ہے۔' : 'This group is closed or full.'}
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                  <input
                    type="text"
                    value={joinName}
                    onChange={(e) => setJoinName(e.target.value)}
                    placeholder={isUrdu ? 'آپ کا نام' : 'Your name'}
                    className="min-h-[40px] rounded-lg border border-[#DCE3DF] bg-white px-3 text-xs"
                  />
                  <input
                    type="tel"
                    value={joinPhone}
                    onChange={(e) => setJoinPhone(e.target.value)}
                    placeholder="03XX-XXXXXXX"
                    className="min-h-[40px] rounded-lg border border-[#DCE3DF] bg-white px-3 text-xs font-mono"
                  />
                  <input
                    type="number"
                    min={1}
                    max={remaining}
                    value={joinSeats}
                    onChange={(e) => setJoinSeats(Math.max(1, Math.min(remaining, Number(e.target.value) || 1)))}
                    className="min-h-[40px] rounded-lg border border-[#DCE3DF] bg-white px-3 text-xs font-mono"
                  />
                  <button
                    type="button"
                    disabled={joining || isFrozen}
                    onClick={() => void handleJoin()}
                    className="min-h-[40px] rounded-lg bg-[#0E4D3A] text-white text-xs font-semibold disabled:opacity-50"
                  >
                    {joining ? '...' : isUrdu ? 'شامل ہوں' : 'Join Group'}
                  </button>
                </div>
              )}
            </div>
          );
        })()}
      </div>

      {/* My Group Rides */}
      <div className="space-y-3">
        <h2 className="text-sm font-semibold text-[#52635B]">
          {isUrdu ? 'میری گروپ سواریاں' : 'Your Group Rides'} ({groups.length})
        </h2>
        {groups.length === 0 ? (
          <div className="bg-white border border-[#DCE3DF] rounded-2xl p-6 text-center text-sm text-[#52635B]">
            {isUrdu
              ? 'ابھی کوئی گروپ سواری نہیں۔ اوپر سے نیا گروپ بنائیں یا کوڈ کے ذریعے شامل ہوں۔'
              : 'No group rides yet. Create one above or join with a friend’s invite code.'}
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {groups.map((g) => {
              const isOrg = g.organizerId === uid;
              const used = g.members.reduce((s, m) => s + Math.max(1, m.seats || 1), 0);
              const remaining = Math.max(0, g.maxSeats - used);
              const inviteUrl = buildGroupInviteUrl(g.groupCode);
              const waText = `Join my CARwaan Group Ride (${g.pickupLocation} → ${g.destination}). Code: ${g.groupCode}\n${inviteUrl}`;
              return (
                <div key={g.id} className="bg-white border border-[#DCE3DF] rounded-2xl p-4 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#14201B]">
                        {g.pickupLocation} → {g.destination}
                      </p>
                      <p className="text-xs text-[#52635B] mt-0.5 tabular-nums">
                        <span className="font-mono font-bold text-[#0E4D3A]">{g.groupCode}</span> ·{' '}
                        {used}/{g.maxSeats} {isUrdu ? 'نشستیں پر' : 'seats filled'} ·{' '}
                        <span className="uppercase font-semibold">{g.status}</span>
                      </p>
                    </div>
                    <span className="font-mono text-sm font-extrabold text-[#9A5806] shrink-0">
                      ~PKR {g.estimatedVehicleFare}
                    </span>
                  </div>

                  {/* Members List */}
                  <ul className="divide-y divide-[#DCE3DF] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3">
                    {g.members.map((m) => (
                      <li key={m.uid} className="py-2 flex items-center justify-between gap-2 text-xs">
                        <span className="text-[#14201B] truncate">
                          <strong>{m.name}</strong> {m.isOrganizer ? (isUrdu ? '(آرگنائزر)' : '(Organizer)') : ''} · {m.seats} {isUrdu ? 'سیٹ' : 'seat(s)'}
                        </span>
                        {isOrg && !m.isOrganizer && g.status !== 'confirmed' && (
                          <button
                            type="button"
                            onClick={() => void removeGroupRideMember({ groupId: g.id, targetUid: m.uid })}
                            className="text-[#991B1B] hover:underline inline-flex items-center gap-1"
                            aria-label="Remove member"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>

                  {/* Share Actions */}
                  {g.status !== 'confirmed' && g.status !== 'cancelled' && (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => void handleCopyInvite(g)}
                        className="min-h-[38px] px-3 rounded-lg border border-[#DCE3DF] bg-white text-xs font-semibold text-[#14201B] inline-flex items-center gap-1.5 hover:bg-[#F6F8F6]"
                      >
                        {copiedId === g.id ? <Check className="w-3.5 h-3.5 text-[#0E4D3A]" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copiedId === g.id ? (isUrdu ? 'کاپی ہو گیا' : 'Copied') : isUrdu ? 'لنک کاپی' : 'Copy Link'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setQrGroup(g)}
                        className="min-h-[38px] px-3 rounded-lg border border-[#DCE3DF] bg-white text-xs font-semibold text-[#14201B] inline-flex items-center gap-1.5 hover:bg-[#F6F8F6]"
                      >
                        <QrCode className="w-3.5 h-3.5" />
                        <span>QR</span>
                      </button>
                      <a
                        href={buildWhatsAppShareUrl(waText)}
                        target="_blank"
                        rel="noreferrer"
                        className="min-h-[38px] px-3 rounded-lg border border-[#BBD3C8] bg-[#E7F0EC] text-xs font-semibold text-[#0E4D3A] inline-flex items-center gap-1.5"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>WhatsApp</span>
                      </a>
                    </div>
                  )}

                  {/* Organizer Controls */}
                  {isOrg && g.status !== 'confirmed' && g.status !== 'cancelled' && (
                    <div className="flex flex-wrap gap-2 pt-2 border-t border-[#DCE3DF]">
                      <button
                        type="button"
                        disabled={busyId === g.id}
                        onClick={() => void setGroupRideStatus(g.id, g.status === 'open' ? 'closed' : 'open')}
                        className="min-h-[40px] px-3 rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] text-xs font-semibold text-[#14201B] inline-flex items-center gap-1.5"
                      >
                        {g.status === 'open' ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                        <span>{g.status === 'open' ? (isUrdu ? 'شامل ہونا بند کریں' : 'Close Joining') : isUrdu ? 'دوبارہ کھولیں' : 'Reopen'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={busyId === g.id || isFrozen}
                        onClick={() => void handleConfirmBooking(g)}
                        className="flex-1 min-h-[40px] px-4 rounded-xl bg-[#0E4D3A] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                      >
                        <Link2 className="w-3.5 h-3.5" />
                        <span>
                          {busyId === g.id
                            ? '...'
                            : isUrdu
                              ? `ایک گاڑی بکنگ شائع کریں (${used} مسافر)`
                              : `Confirm One Vehicle Booking (${used} pax)`}
                        </span>
                      </button>
                    </div>
                  )}
                  {remaining === 0 && g.status === 'open' && (
                    <p className="text-[11px] font-semibold text-[#0E4D3A]">
                      {isUrdu ? 'تمام نشستیں پر ہو گئی ہیں۔' : 'All seats are filled! Ready to confirm.'}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* QR Invite Modal */}
      {qrGroup && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-sm rounded-2xl bg-white border border-[#DCE3DF] p-5 space-y-4 text-center">
            <h3 className="text-base font-bold text-[#14201B]">
              {isUrdu ? `گروپ QR: ${qrGroup.groupCode}` : `Group Invite QR: ${qrGroup.groupCode}`}
            </h3>
            <p className="text-xs text-[#52635B]">
              {qrGroup.pickupLocation} → {qrGroup.destination}
            </p>
            <div className="flex justify-center bg-[#F6F8F6] border border-[#DCE3DF] rounded-xl p-4">
              {qrDataUrl ? (
                <img src={qrDataUrl} alt={`Group ${qrGroup.groupCode} QR`} className="w-48 h-48 rounded-lg bg-white p-2" />
              ) : (
                <span className="text-xs text-[#52635B]">Generating QR...</span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setQrGroup(null)}
              className="w-full min-h-[42px] rounded-xl bg-[#0E4D3A] text-white text-xs font-semibold"
            >
              {isUrdu ? 'بند کریں' : 'Close'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
