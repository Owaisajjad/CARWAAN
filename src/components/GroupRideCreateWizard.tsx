import React, { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  ArrowLeft,
  ArrowRight,
  CalendarClock,
  Car,
  Check,
  Copy,
  MapPin,
  Navigation,
  QrCode,
  Send,
  ShieldCheck,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { RideMap } from './RideMap';
import { NOWSHERA_CENTER } from '../lib/constants';
import { calculateBookingFareSummary, resolveFareConfig } from '../lib/fareEngine';
import { createGroupRide } from '../lib/firestoreService';
import {
  ELIGIBLE_GROUP_VEHICLES,
  GROUP_VEHICLE_OPTIONS,
  estimatePerPersonShare,
  getMaxSeatsForVehicle,
  type GroupRideMode,
} from '../lib/groupRideMeta';
import {
  searchPlacesDetailed,
  reverseGeocodePoint,
  type PlaceSuggestion,
} from '../lib/geocoding';
import { fetchRoadDistance, type RoadDistanceResult } from '../lib/roadDistance';
import { buildGroupInviteUrl, buildWhatsAppShareUrl } from '../lib/validation';
import { formatUserFriendlyError } from '../lib/firebase';
import type { CoverageLocality } from '../lib/localities';
import type {
  GroupRideRecord,
  Language,
  PlatformSettings,
  RouteRecord,
  SeatingGroup,
  VehicleType,
} from '../lib/types';

interface SelectedPoint {
  label: string;
  lat: number;
  lng: number;
  verifiedLabel?: string;
}

interface Props {
  uid: string;
  userName: string;
  userPhone: string;
  language: Language;
  routes: RouteRecord[];
  platformSettings: PlatformSettings;
  extraLocalities?: CoverageLocality[];
  isFrozen?: boolean;
  onCancel: () => void;
  onCreated: (created: { id: string; groupCode: string; group: GroupRideRecord }) => void;
}

const STEPS = [
  { id: 1, en: 'Journey', ur: 'سفر' },
  { id: 2, en: 'Schedule', ur: 'وقت' },
  { id: 3, en: 'Vehicle', ur: 'گاڑی و سیٹیں' },
  { id: 4, en: 'Invite', ur: 'دعوت نامہ' },
] as const;

export const GroupRideCreateWizard: React.FC<Props> = ({
  uid,
  userName,
  userPhone,
  language,
  routes,
  platformSettings,
  extraLocalities = [],
  isFrozen = false,
  onCancel,
  onCreated,
}) => {
  const isUrdu = language === 'ur';
  const fareConfig = useMemo(() => resolveFareConfig(platformSettings), [platformSettings]);
  const platformMaxCap = Math.min(8, Math.max(2, fareConfig.maxPassengerCapacity));

  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [errorMsg, setErrorMsg] = useState('');

  // Step 1: Journey (real localPlaces / verified geocoding + map pick + OSRM)
  const [pickupQuery, setPickupQuery] = useState('');
  const [destQuery, setDestQuery] = useState('');
  const [pickupPoint, setPickupPoint] = useState<SelectedPoint | null>(null);
  const [destPoint, setDestPoint] = useState<SelectedPoint | null>(null);
  const [pickupSuggestions, setPickupSuggestions] = useState<PlaceSuggestion[]>([]);
  const [destSuggestions, setDestSuggestions] = useState<PlaceSuggestion[]>([]);
  const [searchingPickup, setSearchingPickup] = useState(false);
  const [searchingDest, setSearchingDest] = useState(false);
  const [showPickupDrop, setShowPickupDrop] = useState(false);
  const [showDestDrop, setShowDestDrop] = useState(false);
  const [pinMode, setPinMode] = useState<'pickup' | 'dest' | null>(null);
  const [focusPoint, setFocusPoint] = useState<{ lat: number; lng: number; zoom?: number; token: number } | null>(null);
  const [roadRoute, setRoadRoute] = useState<RoadDistanceResult | null>(null);
  const [loadingRoute, setLoadingRoute] = useState(false);
  const [showMap, setShowMap] = useState(true);
  const searchTokenRef = useRef({ pickup: 0, dest: 0 });

  // Step 2: Schedule
  const [scheduleMode, setScheduleMode] = useState<'now' | 'later'>('now');
  const [scheduledTime, setScheduledTime] = useState('');
  const [notes, setNotes] = useState('');

  // Step 3: Vehicle & passengers
  const [vehicleType, setVehicleType] = useState<VehicleType>('car');
  const [rideMode, setRideMode] = useState<GroupRideMode>('private_vehicle');
  const [seatingGroup, setSeatingGroup] = useState<SeatingGroup>('family');
  const [maxSeats, setMaxSeats] = useState<number>(Math.min(4, platformMaxCap));
  const [organizerSeats, setOrganizerSeats] = useState<number>(1);

  // Step 4: Create & Invite result
  const [creating, setCreating] = useState(false);
  const [createdRecord, setCreatedRecord] = useState<GroupRideRecord | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [copied, setCopied] = useState(false);

  const vehicleMaxSeats = getMaxSeatsForVehicle(vehicleType, platformMaxCap);

  useEffect(() => {
    setMaxSeats((prev) => Math.max(2, Math.min(vehicleMaxSeats, prev)));
  }, [vehicleMaxSeats]);

  useEffect(() => {
    setOrganizerSeats((prev) => Math.max(1, Math.min(Math.max(1, maxSeats - 1), prev)));
  }, [maxSeats]);

  // Real localPlaces + geocoding search for Pickup
  useEffect(() => {
    if (!showPickupDrop || pickupQuery.trim().length < 2) {
      setPickupSuggestions([]);
      setSearchingPickup(false);
      return;
    }
    const token = ++searchTokenRef.current.pickup;
    setSearchingPickup(true);
    const timer = window.setTimeout(() => {
      void searchPlacesDetailed(pickupQuery, isUrdu, { extraLocalities })
        .then((res) => {
          if (searchTokenRef.current.pickup !== token) return;
          setPickupSuggestions(res.results.slice(0, 6));
        })
        .catch(() => {
          if (searchTokenRef.current.pickup === token) setPickupSuggestions([]);
        })
        .finally(() => {
          if (searchTokenRef.current.pickup === token) setSearchingPickup(false);
        });
    }, 280);
    return () => window.clearTimeout(timer);
  }, [pickupQuery, showPickupDrop, isUrdu, extraLocalities]);

  // Real localPlaces + geocoding search for Destination
  useEffect(() => {
    if (!showDestDrop || destQuery.trim().length < 2) {
      setDestSuggestions([]);
      setSearchingDest(false);
      return;
    }
    const token = ++searchTokenRef.current.dest;
    setSearchingDest(true);
    const timer = window.setTimeout(() => {
      void searchPlacesDetailed(destQuery, isUrdu, { extraLocalities })
        .then((res) => {
          if (searchTokenRef.current.dest !== token) return;
          setDestSuggestions(res.results.slice(0, 6));
        })
        .catch(() => {
          if (searchTokenRef.current.dest === token) setDestSuggestions([]);
        })
        .finally(() => {
          if (searchTokenRef.current.dest === token) setSearchingDest(false);
        });
    }, 280);
    return () => window.clearTimeout(timer);
  }, [destQuery, showDestDrop, isUrdu, extraLocalities]);

  // Live OSRM road route preview when both pickup and destination have valid coordinates
  useEffect(() => {
    if (!pickupPoint || !destPoint) {
      setRoadRoute(null);
      return;
    }
    let cancelled = false;
    setLoadingRoute(true);
    void fetchRoadDistance(pickupPoint.lat, pickupPoint.lng, destPoint.lat, destPoint.lng)
      .then((res) => {
        if (!cancelled) setRoadRoute(res);
      })
      .catch(() => {
        if (!cancelled) setRoadRoute(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingRoute(false);
      });
    return () => {
      cancelled = true;
    };
  }, [pickupPoint, destPoint]);

  useEffect(() => {
    if (!createdRecord) {
      setQrDataUrl('');
      return;
    }
    const url = buildGroupInviteUrl(createdRecord.groupCode);
    QRCode.toDataURL(url, {
      width: 260,
      margin: 2,
      color: { dark: '#0E4D3A', light: '#FFFFFF' },
    })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(''));
  }, [createdRecord]);

  const fareSummary = useMemo(() => {
    const km = roadRoute?.distanceKm ?? 0;
    if (km <= 0) return null;
    return calculateBookingFareSummary(
      km,
      'family',
      maxSeats,
      fareConfig,
      roadRoute?.durationMin ?? null,
      'private',
    );
  }, [roadRoute, maxSeats, fareConfig]);

  const selectSuggestion = (target: 'pickup' | 'dest', s: PlaceSuggestion) => {
    const pt: SelectedPoint = {
      label: s.label,
      lat: s.lat,
      lng: s.lng,
      verifiedLabel: s.localPlaceStatus === 'FIELD_VERIFIED' ? (isUrdu ? 'فیلڈ تصدیق شدہ' : 'Field Verified') : undefined,
    };
    if (target === 'pickup') {
      setPickupPoint(pt);
      setPickupQuery(s.label);
      setShowPickupDrop(false);
      setPickupSuggestions([]);
    } else {
      setDestPoint(pt);
      setDestQuery(s.label);
      setShowDestDrop(false);
      setDestSuggestions([]);
    }
    setFocusPoint({ lat: s.lat, lng: s.lng, zoom: 15, token: Date.now() });
    setErrorMsg('');
  };

  const applyMapPick = async (lat: number, lng: number, target: 'pickup' | 'dest') => {
    const fallbackLabel = `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
    const basePoint: SelectedPoint = { label: fallbackLabel, lat, lng };
    if (target === 'pickup') {
      setPickupPoint(basePoint);
      setPickupQuery(fallbackLabel);
    } else {
      setDestPoint(basePoint);
      setDestQuery(fallbackLabel);
    }
    setPinMode(null);
    setErrorMsg('');
    try {
      const label = await reverseGeocodePoint(lat, lng, isUrdu);
      if (label) {
        const updated: SelectedPoint = { label, lat, lng };
        if (target === 'pickup') {
          setPickupPoint(updated);
          setPickupQuery(label);
        } else {
          setDestPoint(updated);
          setDestQuery(label);
        }
      }
    } catch {
      // Keep exact coordinates label without inventing a locality name
    }
  };

  const validateStep1 = (): boolean => {
    if (!pickupPoint || !destPoint) {
      setErrorMsg(
        isUrdu
          ? 'تلاش یا نقشے سے پک اپ اور منزل دونوں منتخب کریں۔'
          : 'Select both a pickup and a destination from search or the map.',
      );
      return false;
    }
    const sameSpot =
      Math.abs(pickupPoint.lat - destPoint.lat) < 0.0004 &&
      Math.abs(pickupPoint.lng - destPoint.lng) < 0.0004;
    if (sameSpot) {
      setErrorMsg(
        isUrdu
          ? 'پک اپ اور منزل ایک ہی جگہ نہیں ہو سکتی۔'
          : 'Pickup and destination must be two different points.',
      );
      return false;
    }
    setErrorMsg('');
    return true;
  };

  const validateStep2 = (): boolean => {
    if (scheduleMode === 'later' && !scheduledTime.trim()) {
      setErrorMsg(
        isUrdu
          ? 'شیڈول سواری کے لیے تاریخ اور وقت منتخب کریں۔'
          : 'Choose a departure date and time for a scheduled ride.',
      );
      return false;
    }
    if (scheduleMode === 'later') {
      const ts = new Date(scheduledTime).getTime();
      if (Number.isNaN(ts) || ts < Date.now() - 5 * 60_000) {
        setErrorMsg(
          isUrdu
            ? 'آئندہ کا درست وقت منتخب کریں۔'
            : 'Choose a future departure date and time.',
        );
        return false;
      }
    }
    setErrorMsg('');
    return true;
  };

  const handleCreateGroup = async () => {
    if (isFrozen) {
      setErrorMsg(
        isUrdu
          ? 'آپ کا اکاؤنٹ عارضی طور پر منجمد ہے۔'
          : 'Your account is temporarily frozen from creating group rides.',
      );
      return;
    }
    if (!pickupPoint || !destPoint || !roadRoute) {
      setErrorMsg(
        isUrdu
          ? 'براہِ کرم راستہ لوڈ ہونے کا انتظار کریں۔'
          : 'Please wait for the route distance to load.',
      );
      return;
    }
    const activeRoute = routes.find((r) => r.isActive) ?? routes[0];
    if (!activeRoute) {
      setErrorMsg(isUrdu ? 'کوئی فعال روٹ دستیاب نہیں ہے۔' : 'No active route is configured yet.');
      return;
    }
    const summary =
      fareSummary ??
      calculateBookingFareSummary(
        roadRoute.distanceKm,
        'family',
        maxSeats,
        fareConfig,
        roadRoute.durationMin,
        'private',
      );
    setCreating(true);
    setErrorMsg('');
    try {
      const finalSchedule = scheduleMode === 'later' ? scheduledTime.trim() : '';
      const res = await createGroupRide({
        organizerId: uid,
        organizerName: userName,
        organizerPhone: userPhone,
        routeId: activeRoute.id,
        pickupLocation: pickupPoint.label,
        destination: destPoint.label,
        pickupLat: pickupPoint.lat,
        pickupLng: pickupPoint.lng,
        destLat: destPoint.lat,
        destLng: destPoint.lng,
        distanceKm: roadRoute.distanceKm,
        scheduledTime: finalSchedule,
        seatingGroup,
        maxSeats,
        organizerSeats,
        notes,
        estimatedVehicleFare: summary.suggestedFareToStore,
        vehicleType,
        rideMode,
        estimatedDurationMin: roadRoute.durationMin,
      });
      const localRecord: GroupRideRecord = {
        id: res.id,
        groupCode: res.groupCode,
        organizerId: uid,
        organizerName: userName,
        organizerPhone: userPhone,
        routeId: activeRoute.id,
        pickupLocation: pickupPoint.label,
        destination: destPoint.label,
        pickupLat: pickupPoint.lat,
        pickupLng: pickupPoint.lng,
        destLat: destPoint.lat,
        destLng: destPoint.lng,
        distanceKm: Math.max(0, Math.round(roadRoute.distanceKm * 10) / 10),
        scheduledTime: finalSchedule,
        seatingGroup,
        maxSeats,
        notes,
        status: 'open',
        estimatedVehicleFare: Math.max(0, Math.round(summary.suggestedFareToStore)),
        members: [
          {
            uid,
            name: userName,
            phone: userPhone,
            seats: organizerSeats,
            joinedAt: new Date().toISOString(),
            isOrganizer: true,
          },
        ],
        memberUids: [uid],
        bookingId: '',
        vehicleType,
        rideMode,
        estimatedDurationMin: roadRoute.durationMin,
      };
      setCreatedRecord(localRecord);
      setStep(4);
    } catch (err) {
      setErrorMsg(formatUserFriendlyError(err, isUrdu));
    } finally {
      setCreating(false);
    }
  };

  const handleCopyInvite = async () => {
    if (!createdRecord) return;
    try {
      await navigator.clipboard.writeText(buildGroupInviteUrl(createdRecord.groupCode));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setErrorMsg(isUrdu ? 'لنک کاپی نہیں ہو سکا۔' : 'Could not copy link.');
    }
  };

  const inputClass =
    'w-full min-h-[44px] rounded-xl border border-[#DCE3DF] dark:border-[#2B332F] bg-[#F6F8F6] dark:bg-[#161A18] px-3.5 text-sm text-[#14201B] dark:text-[#F2F6F4] placeholder:text-[#6B7B73] dark:placeholder:text-[#8E9E96] focus:outline-none focus:border-[#0E4D3A] dark:focus:border-[#34D399] disabled:opacity-60 disabled:cursor-not-allowed';

  return (
    <div className="bg-white dark:bg-[#101311] border border-[#DCE3DF] dark:border-[#2B332F] rounded-2xl overflow-hidden shadow-sm">
      {/* Header & Step Progress */}
      <div className="px-4 sm:px-6 pt-4 pb-3.5 border-b border-[#DCE3DF] dark:border-[#2B332F] bg-[#F6F8F6]/70 dark:bg-[#151A18]">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-[#14201B] dark:text-[#F2F6F4]">
              {isUrdu ? 'نئی گروپ سواری بنائیں' : 'Create a Group Ride'}
            </h2>
            <p className="text-xs text-[#52635B] dark:text-[#A8B7B0] mt-0.5">
              {isUrdu
                ? 'مرحلہ وار اپنی سواری ترتیب دیں اور دوستوں کو مدعو کریں۔'
                : 'Set up your journey step by step, then invite friends or family.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label={isUrdu ? 'بند کریں' : 'Close wizard'}
            className="min-w-[38px] min-h-[38px] rounded-xl border border-[#DCE3DF] dark:border-[#2B332F] bg-white dark:bg-[#101311] text-[#52635B] dark:text-[#C5D2CB] hover:text-[#14201B] dark:hover:text-white flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 4-Step Bar */}
        <ol className="grid grid-cols-4 gap-2 mt-4" aria-label="Create group ride steps">
          {STEPS.map((s) => {
            const active = step === s.id;
            const done = step > s.id;
            return (
              <li key={s.id} className="space-y-1.5">
                <div
                  className={`h-1.5 rounded-full transition-colors ${
                    done || active
                      ? 'bg-[#0E4D3A] dark:bg-[#34D399]'
                      : 'bg-[#DCE3DF] dark:bg-[#2B332F]'
                  }`}
                />
                <p
                  className={`text-[11px] font-semibold truncate ${
                    active
                      ? 'text-[#0E4D3A] dark:text-[#6EE7B7]'
                      : done
                        ? 'text-[#14201B] dark:text-[#D5E0DA]'
                        : 'text-[#6B7B73] dark:text-[#8E9E96]'
                  }`}
                >
                  {s.id}. {isUrdu ? s.ur : s.en}
                </p>
              </li>
            );
          })}
        </ol>
      </div>

      <div className="p-4 sm:p-6 space-y-4">
        {errorMsg && (
          <div
            role="alert"
            className="rounded-xl bg-[#FEF2F2] dark:bg-[#2C1414] border border-[#FECACA] dark:border-[#7F2D2D] px-4 py-3 text-xs font-medium text-[#991B1B] dark:text-[#FCA5A5]"
          >
            {errorMsg}
          </div>
        )}

        {/* STEP 1 — JOURNEY */}
        {step === 1 && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {/* Pickup Search */}
              <div className="relative">
                <label className="block text-xs font-semibold text-[#14201B] dark:text-[#F2F6F4] mb-1">
                  {isUrdu ? 'پک اپ مقام' : 'Pickup location'}
                </label>
                <div className="relative">
                  <input
                    type="text"
                    value={pickupQuery}
                    onFocus={() => setShowPickupDrop(true)}
                    onBlur={() => setTimeout(() => setShowPickupDrop(false), 180)}
                    onChange={(e) => {
                      setPickupQuery(e.target.value);
                      setShowPickupDrop(true);
                      if (pickupPoint && e.target.value !== pickupPoint.label) {
                        setPickupPoint(null);
                      }
                    }}
                    placeholder={isUrdu ? 'مقام تلاش کریں...' : 'Search verified places, chowks, roads...'}
                    className={inputClass}
                  />
                  {pickupPoint && (
                    <span className="absolute top-1/2 -translate-y-1/2 end-2.5 text-[#0E4D3A] dark:text-[#34D399]">
                      <Check className="w-4 h-4" />
                    </span>
                  )}
                </div>
                {showPickupDrop && (searchingPickup || pickupSuggestions.length > 0) && (
                  <div className="absolute z-30 mt-1 w-full rounded-xl border border-[#DCE3DF] dark:border-[#2B332F] bg-white dark:bg-[#141816] shadow-lg overflow-hidden max-h-56 overflow-y-auto">
                    {searchingPickup && (
                      <p className="px-3.5 py-2.5 text-xs text-[#52635B] dark:text-[#A8B7B0]">
                        {isUrdu ? 'تلاش جاری ہے...' : 'Searching places...'}
                      </p>
                    )}
                    {!searchingPickup &&
                      pickupSuggestions.map((s) => (
                        <button
                          key={s.id}
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            selectSuggestion('pickup', s);
                          }}
                          className="w-full text-start px-3.5 py-2.5 hover:bg-[#E7F0EC] dark:hover:bg-[#16362C] border-b border-[#DCE3DF]/60 dark:border-[#2B332F] last:border-b-0"
                        >
                          <p className="text-xs font-semibold text-[#14201B] dark:text-[#F2F6F4] flex items-center gap-1.5 flex-wrap">
                            <span>{s.label}</span>
                            {s.localPlaceStatus === 'FIELD_VERIFIED' && (
                              <span className="text-[10px] font-bold text-[#0E4D3A] dark:text-[#6EE7B7] inline-flex items-center gap-0.5">
                                <ShieldCheck className="w-3 h-3" />
                                {isUrdu ? 'فیلڈ تصدیق شدہ' : 'Field Verified'}
                              </span>
                            )}
                          </p>
                          {s.subtitle && (
                            <p className="text-[11px] text-[#52635B] dark:text-[#A8B7B0] truncate mt-0.5">
                              {s.subtitle}
                            </p>
                          )}
                        </button>
                      ))}
                  </div>
                )}
              </div>

              {/* Destination Search */}
              <div className="relative">
                <label className="block text-xs font-semibold text-[#14201B] dark:text-[#F2F6F4] mb-1">
                  {isUrdu ? 'منزل' : 'Destination'}
                </label>
                <div className="relative">
                  <input
                    type="text"
                    value={destQuery}
                    onFocus={() => setShowDestDrop(true)}
                    onBlur={() => setTimeout(() => setShowDestDrop(false), 180)}
                    onChange={(e) => {
                      setDestQuery(e.target.value);
                      setShowDestDrop(true);
                      if (destPoint && e.target.value !== destPoint.label) {
                        setDestPoint(null);
                      }
                    }}
                    placeholder={isUrdu ? 'منزل تلاش کریں...' : 'Search destination...'}
                    className={inputClass}
                  />
                  {destPoint && (
                    <span className="absolute top-1/2 -translate-y-1/2 end-2.5 text-[#C26E08] dark:text-[#F5A63B]">
                      <Check className="w-4 h-4" />
                    </span>
                  )}
                </div>
                {showDestDrop && (searchingDest || destSuggestions.length > 0) && (
                  <div className="absolute z-30 mt-1 w-full rounded-xl border border-[#DCE3DF] dark:border-[#2B332F] bg-white dark:bg-[#141816] shadow-lg overflow-hidden max-h-56 overflow-y-auto">
                    {searchingDest && (
                      <p className="px-3.5 py-2.5 text-xs text-[#52635B] dark:text-[#A8B7B0]">
                        {isUrdu ? 'تلاش جاری ہے...' : 'Searching places...'}
                      </p>
                    )}
                    {!searchingDest &&
                      destSuggestions.map((s) => (
                        <button
                          key={s.id}
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            selectSuggestion('dest', s);
                          }}
                          className="w-full text-start px-3.5 py-2.5 hover:bg-[#FDF3E3] dark:hover:bg-[#2B2010] border-b border-[#DCE3DF]/60 dark:border-[#2B332F] last:border-b-0"
                        >
                          <p className="text-xs font-semibold text-[#14201B] dark:text-[#F2F6F4] flex items-center gap-1.5 flex-wrap">
                            <span>{s.label}</span>
                            {s.localPlaceStatus === 'FIELD_VERIFIED' && (
                              <span className="text-[10px] font-bold text-[#0E4D3A] dark:text-[#6EE7B7] inline-flex items-center gap-0.5">
                                <ShieldCheck className="w-3 h-3" />
                                {isUrdu ? 'فیلڈ تصدیق شدہ' : 'Field Verified'}
                              </span>
                            )}
                          </p>
                          {s.subtitle && (
                            <p className="text-[11px] text-[#52635B] dark:text-[#A8B7B0] truncate mt-0.5">
                              {s.subtitle}
                            </p>
                          )}
                        </button>
                      ))}
                  </div>
                )}
              </div>
            </div>

            {/* Map Pick Controls */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowMap(true);
                  setPinMode((m) => (m === 'pickup' ? null : 'pickup'));
                }}
                className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 border transition-colors ${
                  pinMode === 'pickup'
                    ? 'bg-[#0E4D3A] text-white border-[#0E4D3A] dark:bg-[#107355] dark:border-[#34D399]'
                    : 'bg-[#F6F8F6] dark:bg-[#161A18] text-[#14201B] dark:text-[#F2F6F4] border-[#DCE3DF] dark:border-[#2B332F] hover:border-[#0E4D3A]'
                }`}
              >
                <MapPin className="w-3.5 h-3.5" />
                <span>
                  {pinMode === 'pickup'
                    ? isUrdu
                      ? 'نقشے پر پک اپ ٹیپ کریں...'
                      : 'Tap map for Pickup...'
                    : isUrdu
                      ? 'نقشے سے پک اپ'
                      : 'Pick Pickup on Map'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowMap(true);
                  setPinMode((m) => (m === 'dest' ? null : 'dest'));
                }}
                className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 border transition-colors ${
                  pinMode === 'dest'
                    ? 'bg-[#C26E08] text-white border-[#C26E08]'
                    : 'bg-[#F6F8F6] dark:bg-[#161A18] text-[#14201B] dark:text-[#F2F6F4] border-[#DCE3DF] dark:border-[#2B332F] hover:border-[#C26E08]'
                }`}
              >
                <Navigation className="w-3.5 h-3.5" />
                <span>
                  {pinMode === 'dest'
                    ? isUrdu
                      ? 'نقشے پر منزل ٹیپ کریں...'
                      : 'Tap map for Destination...'
                    : isUrdu
                      ? 'نقشے سے منزل'
                      : 'Pick Destination on Map'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setShowMap((v) => !v)}
                className="min-h-[38px] px-3 rounded-xl text-xs font-semibold border border-[#DCE3DF] dark:border-[#2B332F] bg-white dark:bg-[#101311] text-[#52635B] dark:text-[#B4C3BC]"
              >
                {showMap ? (isUrdu ? 'نقشہ چھپائیں' : 'Hide Map') : isUrdu ? 'نقشہ دکھائیں' : 'Show Map'}
              </button>
            </div>

            {showMap && (
              <div className="rounded-2xl overflow-hidden border border-[#DCE3DF] dark:border-[#2B332F]">
                <RideMap
                  pickupLat={pickupPoint?.lat ?? NOWSHERA_CENTER.lat}
                  pickupLng={pickupPoint?.lng ?? NOWSHERA_CENTER.lng}
                  pickupLabel={pickupPoint?.label || (isUrdu ? 'پک اپ' : 'Pickup')}
                  destLat={destPoint?.lat ?? NOWSHERA_CENTER.lat + 0.008}
                  destLng={destPoint?.lng ?? NOWSHERA_CENTER.lng + 0.01}
                  destLabel={destPoint?.label || (isUrdu ? 'منزل' : 'Destination')}
                  roadRoute={roadRoute}
                  heightClass="h-[240px] sm:h-[280px]"
                  language={language}
                  interactivePick={pinMode !== null}
                  onMapClick={(lat, lng) => {
                    if (pinMode) void applyMapPick(lat, lng, pinMode);
                  }}
                  draggablePins
                  onPickupDragEnd={(lat, lng) => void applyMapPick(lat, lng, 'pickup')}
                  onDestDragEnd={(lat, lng) => void applyMapPick(lat, lng, 'dest')}
                  focusPoint={focusPoint}
                  compactMode
                  extraLocalities={extraLocalities}
                  onSelectLocalityPickup={(loc) => {
                    setPickupPoint({ label: isUrdu ? loc.nameUr : loc.name, lat: loc.lat, lng: loc.lng });
                    setPickupQuery(isUrdu ? loc.nameUr : loc.name);
                  }}
                  onSelectLocalityDest={(loc) => {
                    setDestPoint({ label: isUrdu ? loc.nameUr : loc.name, lat: loc.lat, lng: loc.lng });
                    setDestQuery(isUrdu ? loc.nameUr : loc.name);
                  }}
                />
              </div>
            )}

            {/* Live OSRM Distance & ETA summary */}
            {(loadingRoute || roadRoute) && (
              <div className="rounded-xl bg-[#E7F0EC] dark:bg-[#112A22] border border-[#BBD3C8] dark:border-[#245A47] px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs text-[#14201B] dark:text-[#E6F4EE]">
                  {loadingRoute ? (
                    <span>{isUrdu ? 'سڑک کے راستے کا حساب جاری ہے...' : 'Calculating live OSRM road route...'}</span>
                  ) : (
                    <>
                      <strong className="font-mono tabular-nums">{roadRoute?.distanceKm.toFixed(1)} km</strong>{' '}
                      <span>·</span>{' '}
                      <strong className="font-mono tabular-nums">~{Math.max(1, Math.round(roadRoute?.durationMin ?? 5))} min</strong>{' '}
                      <span className="text-[#3A5248] dark:text-[#A9D5C3]">
                        ({roadRoute?.source === 'osrm'
                          ? isUrdu
                            ? 'OSRM سڑک کا راستہ'
                            : 'OSRM road route'
                          : isUrdu
                            ? 'تقریبی فاصلہ'
                            : 'approx. distance'})
                      </span>
                    </>
                  )}
                </div>
                {pickupPoint && destPoint && roadRoute && (
                  <span className="text-[11px] font-semibold text-[#0E4D3A] dark:text-[#6EE7B7]">
                    {isUrdu ? 'راستہ تیار ہے' : 'Route ready'}
                  </span>
                )}
              </div>
            )}
          </div>
        )}

        {/* STEP 2 — SCHEDULE */}
        {step === 2 && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => {
                  setScheduleMode('now');
                  setScheduledTime('');
                }}
                className={`p-4 rounded-2xl border-2 text-start transition-colors ${
                  scheduleMode === 'now'
                    ? 'border-[#0E4D3A] dark:border-[#34D399] bg-[#E7F0EC] dark:bg-[#112A22]'
                    : 'border-[#DCE3DF] dark:border-[#2B332F] bg-[#F6F8F6] dark:bg-[#161A18]'
                }`}
              >
                <p className="text-sm font-bold text-[#14201B] dark:text-[#F2F6F4] flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#0E4D3A] dark:text-[#34D399]" />
                  {isUrdu ? 'ابھی روانگی' : 'Ride Now'}
                </p>
                <p className="text-xs text-[#52635B] dark:text-[#A8B7B0] mt-1">
                  {isUrdu
                    ? 'دوستوں کے شامل ہونے کے بعد فوری طور پر گاڑی بک کریں۔'
                    : 'Confirm one vehicle as soon as your group is ready.'}
                </p>
              </button>

              <button
                type="button"
                onClick={() => setScheduleMode('later')}
                className={`p-4 rounded-2xl border-2 text-start transition-colors ${
                  scheduleMode === 'later'
                    ? 'border-[#0E4D3A] dark:border-[#34D399] bg-[#E7F0EC] dark:bg-[#112A22]'
                    : 'border-[#DCE3DF] dark:border-[#2B332F] bg-[#F6F8F6] dark:bg-[#161A18]'
                }`}
              >
                <p className="text-sm font-bold text-[#14201B] dark:text-[#F2F6F4] flex items-center gap-2">
                  <CalendarClock className="w-4 h-4 text-[#C26E08] dark:text-[#F5A63B]" />
                  {isUrdu ? 'سواری شیڈول کریں' : 'Schedule Ride'}
                </p>
                <p className="text-xs text-[#52635B] dark:text-[#A8B7B0] mt-1">
                  {isUrdu
                    ? 'آج یا آئندہ کے لیے روانگی کی تاریخ اور وقت مقرر کریں۔'
                    : 'Pick an exact departure date and time for everyone.'}
                </p>
              </button>
            </div>

            {scheduleMode === 'later' && (
              <div>
                <label className="block text-xs font-semibold text-[#14201B] dark:text-[#F2F6F4] mb-1">
                  {isUrdu ? 'روانگی کی تاریخ اور وقت' : 'Departure date & time'}
                </label>
                <input
                  type="datetime-local"
                  value={scheduledTime}
                  onChange={(e) => setScheduledTime(e.target.value)}
                  className={`${inputClass} font-mono`}
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-[#14201B] dark:text-[#F2F6F4] mb-1">
                {isUrdu ? 'اختیاری نوٹس (میٹنگ پوائنٹ وغیرہ)' : 'Optional notes (meetup gate, landmark, luggage)'}
              </label>
              <textarea
                rows={3}
                maxLength={260}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={
                  isUrdu
                    ? 'مثلاً: مین گیٹ کے باہر جمع ہوں...'
                    : 'e.g. Meet outside the main gate 10 mins early...'
                }
                className={`${inputClass} py-2.5 resize-none`}
              />
            </div>
          </div>
        )}

        {/* STEP 3 — VEHICLE & PASSENGERS */}
        {step === 3 && (
          <div className="space-y-4">
            {/* Vehicle Selection (only supported CARwaan categories) */}
            <div>
              <p className="text-xs font-semibold text-[#14201B] dark:text-[#F2F6F4] mb-2">
                {isUrdu ? 'گاڑی کی قسم منتخب کریں' : 'Select vehicle category'}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {ELIGIBLE_GROUP_VEHICLES.map((v) => {
                  const selected = vehicleType === v.type;
                  return (
                    <button
                      key={v.type}
                      type="button"
                      onClick={() => setVehicleType(v.type)}
                      className={`p-4 rounded-2xl border-2 text-start transition-colors ${
                        selected
                          ? 'border-[#0E4D3A] dark:border-[#34D399] bg-[#E7F0EC] dark:bg-[#112A22]'
                          : 'border-[#DCE3DF] dark:border-[#2B332F] bg-[#F6F8F6] dark:bg-[#161A18]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-bold text-[#14201B] dark:text-[#F2F6F4] inline-flex items-center gap-2">
                          <Car className="w-4 h-4 text-[#0E4D3A] dark:text-[#34D399]" />
                          {isUrdu ? v.labelUr : v.labelEn}
                        </p>
                        <span className="text-[11px] font-mono font-semibold text-[#52635B] dark:text-[#B5C4BC]">
                          {isUrdu ? v.typicalSeatsUr : v.typicalSeatsEn}
                        </span>
                      </div>
                      <p className="text-xs text-[#52635B] dark:text-[#A8B7B0] mt-1.5 leading-relaxed">
                        {isUrdu ? v.descUr : v.descEn}
                      </p>
                    </button>
                  );
                })}
              </div>
              {/* Clear note on unsupported bike for multi-passenger group */}
              {GROUP_VEHICLE_OPTIONS.filter((v) => !v.groupEligible).map((v) => (
                <p key={v.type} className="text-[11px] text-[#6B7B73] dark:text-[#98A8A0] mt-2">
                  {isUrdu
                    ? `${v.labelUr}: ${v.reasonNotEligibleUr} اس لیے گروپ سواری میں شامل نہیں۔`
                    : `${v.labelEn} is hidden for group rides (${v.reasonNotEligibleEn?.toLowerCase()})`}
                </p>
              ))}
            </div>

            {/* Private Vehicle vs Shared Seating Explanation */}
            <div>
              <p className="text-xs font-semibold text-[#14201B] dark:text-[#F2F6F4] mb-2">
                {isUrdu ? 'بکنگ کی نوعیت' : 'Booking arrangement'}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setRideMode('private_vehicle')}
                  className={`p-3.5 rounded-xl border text-start ${
                    rideMode === 'private_vehicle'
                      ? 'border-[#C26E08] dark:border-[#F5A63B] bg-[#FDF3E3] dark:bg-[#2B2010]'
                      : 'border-[#DCE3DF] dark:border-[#2B332F] bg-[#F6F8F6] dark:bg-[#161A18]'
                  }`}
                >
                  <p className="text-xs font-bold text-[#14201B] dark:text-[#F2F6F4]">
                    {isUrdu ? 'پوری مخصوص گاڑی (تجویز کردہ)' : 'Private Reserved Vehicle (Recommended)'}
                  </p>
                  <p className="text-[11px] text-[#52635B] dark:text-[#C4B89E] mt-1">
                    {isUrdu
                      ? 'پوری گاڑی صرف آپ کے گروپ کے لیے بک ہوگی، کوئی اجنبی مسافر نہیں ہوگا۔'
                      : 'One dedicated vehicle reserved exclusively for your group — no outside riders.'}
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => setRideMode('shared_group')}
                  className={`p-3.5 rounded-xl border text-start ${
                    rideMode === 'shared_group'
                      ? 'border-[#0E4D3A] dark:border-[#34D399] bg-[#E7F0EC] dark:bg-[#112A22]'
                      : 'border-[#DCE3DF] dark:border-[#2B332F] bg-[#F6F8F6] dark:bg-[#161A18]'
                  }`}
                >
                  <p className="text-xs font-bold text-[#14201B] dark:text-[#F2F6F4]">
                    {isUrdu ? 'مشترکہ نشستیں (کوآرڈینیشن)' : 'Shared Seating Preference'}
                  </p>
                  <p className="text-[11px] text-[#52635B] dark:text-[#A9C2B6] mt-1">
                    {isUrdu
                      ? 'آپ گروپ میں سیٹیں بک کرتے ہیں؛ ڈرائیور کے لیے پھر بھی ایک ہی گروپ بکنگ بھیجی جاتی ہے۔'
                      : 'Members reserve seats together; dispatch still sends one single vehicle request to drivers.'}
                  </p>
                </button>
              </div>
            </div>

            {/* Seats & Group Category */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#14201B] dark:text-[#F2F6F4] mb-1">
                  {isUrdu ? 'کل نشستیں (ڈرائیور کے علاوہ)' : `Total seats (2–${vehicleMaxSeats}, excl. driver)`}
                </label>
                <input
                  type="number"
                  min={2}
                  max={vehicleMaxSeats}
                  value={maxSeats}
                  onChange={(e) => setMaxSeats(Math.max(2, Math.min(vehicleMaxSeats, Number(e.target.value) || 2)))}
                  className={`${inputClass} font-mono tabular-nums`}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#14201B] dark:text-[#F2F6F4] mb-1">
                  {isUrdu ? 'آپ کی نشستیں' : 'Seats you need'}
                </label>
                <input
                  type="number"
                  min={1}
                  max={Math.max(1, maxSeats - 1)}
                  value={organizerSeats}
                  onChange={(e) => setOrganizerSeats(Math.max(1, Math.min(Math.max(1, maxSeats - 1), Number(e.target.value) || 1)))}
                  className={`${inputClass} font-mono tabular-nums`}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#14201B] dark:text-[#F2F6F4] mb-1">
                  {isUrdu ? 'گروپ زمرہ' : 'Seating preference'}
                </label>
                <select
                  value={seatingGroup}
                  onChange={(e) => setSeatingGroup(e.target.value as SeatingGroup)}
                  className={inputClass}
                >
                  <option value="family">{isUrdu ? 'فیملی / دوست' : 'Family / Mixed Group'}</option>
                  <option value="women">{isUrdu ? 'صرف خواتین' : 'Women Only'}</option>
                  <option value="men">{isUrdu ? 'صرف مرد' : 'Men Only'}</option>
                </select>
              </div>
            </div>

            {/* Estimated Fare Preview Card */}
            {fareSummary && (
              <div className="cw-fare-card--private rounded-2xl p-4 space-y-2">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-[#7C4A03] dark:text-[#FCD38D]">
                      {isUrdu ? 'متوقع کل گاڑی کا کرایہ' : 'Estimated total vehicle fare'}
                    </p>
                    <p className="cw-fare-amount font-mono text-2xl font-extrabold tabular-nums">
                      ~PKR {fareSummary.suggestedFareToStore}
                    </p>
                  </div>
                  <div className="text-end">
                    <p className="text-xs font-semibold text-[#5F4319] dark:text-[#E8D6B5]">
                      {isUrdu ? 'اندازاً فی مسافر (اگر پُر ہو)' : `Est. per passenger (${maxSeats} seats)`}
                    </p>
                    <p className="font-mono text-base font-bold text-[#14201B] dark:text-[#F2F6F4] tabular-nums">
                      ~PKR {estimatePerPersonShare(fareSummary.suggestedFareToStore, maxSeats)}
                    </p>
                  </div>
                </div>
                <p className="text-[11px] text-[#5F4319] dark:text-[#D9C7A7]">
                  {isUrdu
                    ? 'یہ ایک تخمینہ ہے۔ حتمی کرایہ ڈرائیور کی قبول شدہ پیشکش سے طے ہوگا۔ ادائیگی خودکار طریقے سے تقسیم نہیں ہوتی۔'
                    : 'Estimate only — final fare depends on the driver offer you accept. Payment splitting is not automatic (future feature).'}
                </p>
              </div>
            )}
          </div>
        )}

        {/* STEP 4 — CREATED & INVITE */}
        {step === 4 && createdRecord && (
          <div className="space-y-4">
            <div className="rounded-2xl bg-[#E7F0EC] dark:bg-[#112A22] border border-[#BBD3C8] dark:border-[#245A47] p-4 sm:p-5 text-center space-y-3">
              <div className="w-11 h-11 rounded-full bg-[#0E4D3A] dark:bg-[#107355] text-white mx-auto flex items-center justify-center">
                <Check className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-base sm:text-lg font-bold text-[#14201B] dark:text-[#F2F6F4]">
                  {isUrdu ? 'گروپ سواری تیار ہے!' : 'Your Group Ride is Created!'}
                </h3>
                <p className="text-xs text-[#3A5248] dark:text-[#B9DFCE] mt-0.5">
                  {createdRecord.pickupLocation} → {createdRecord.destination}
                </p>
              </div>

              <div className="inline-flex items-center gap-2 rounded-xl bg-white dark:bg-[#0D1311] border border-[#BBD3C8] dark:border-[#245A47] px-4 py-2">
                <span className="text-xs text-[#52635B] dark:text-[#A8B7B0]">{isUrdu ? 'کوڈ:' : 'Code:'}</span>
                <span className="font-mono text-lg font-extrabold tracking-wider text-[#0E4D3A] dark:text-[#6EE7B7]">
                  {createdRecord.groupCode}
                </span>
              </div>

              <div className="flex justify-center">
                <div className="bg-white p-2.5 rounded-xl border border-[#DCE3DF] shadow-sm">
                  {qrDataUrl ? (
                    <img
                      src={qrDataUrl}
                      alt={`Invite QR code for group ${createdRecord.groupCode}`}
                      className="w-40 h-40"
                    />
                  ) : (
                    <div className="w-40 h-40 flex items-center justify-center text-xs text-[#52635B]">
                      <QrCode className="w-6 h-6 animate-pulse" />
                    </div>
                  )}
                </div>
              </div>

              <p className="text-xs text-[#14201B] dark:text-[#E6F4EE] tabular-nums">
                <Users className="w-3.5 h-3.5 inline me-1" />
                {organizerSeats} / {createdRecord.maxSeats}{' '}
                {isUrdu ? 'نشستیں محفوظ · باقی دوستوں کو لنک بھیجیں' : 'seats reserved · share link for remaining seats'}
              </p>

              <div className="flex flex-wrap justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => void handleCopyInvite()}
                  className="min-h-[42px] px-4 rounded-xl bg-white dark:bg-[#161A18] border border-[#DCE3DF] dark:border-[#2B332F] text-xs font-semibold text-[#14201B] dark:text-[#F2F6F4] inline-flex items-center gap-1.5"
                >
                  {copied ? <Check className="w-4 h-4 text-[#0E4D3A] dark:text-[#34D399]" /> : <Copy className="w-4 h-4" />}
                  <span>{copied ? (isUrdu ? 'لنک کاپی ہو گیا' : 'Link Copied') : isUrdu ? 'لنک کاپی کریں' : 'Copy Invite Link'}</span>
                </button>
                <a
                  href={buildWhatsAppShareUrl(
                    `Join my CARwaan Group Ride (${createdRecord.pickupLocation} → ${createdRecord.destination}).\nCode: ${createdRecord.groupCode}\n${buildGroupInviteUrl(createdRecord.groupCode)}`,
                  )}
                  target="_blank"
                  rel="noreferrer"
                  className="min-h-[42px] px-4 rounded-xl bg-[#0E4D3A] dark:bg-[#107355] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Send className="w-4 h-4" />
                  <span>WhatsApp</span>
                </a>
              </div>
            </div>

            <button
              type="button"
              onClick={() =>
                onCreated({
                  id: createdRecord.id,
                  groupCode: createdRecord.groupCode,
                  group: createdRecord,
                })
              }
              className="w-full min-h-[46px] rounded-xl bg-[#0E4D3A] dark:bg-[#107355] text-white text-sm font-semibold hover:bg-[#0B3E2F] dark:hover:bg-[#0D5F46]"
            >
              {isUrdu ? 'گروپ کی تفصیلات کھولیں' : 'Open Group Ride Details'}
            </button>
          </div>
        )}

        {/* Wizard Footer Navigation (Steps 1–3) */}
        {step < 4 && (
          <div className="flex items-center justify-between gap-3 pt-3 border-t border-[#DCE3DF] dark:border-[#2B332F]">
            <button
              type="button"
              onClick={() => {
                if (step === 1) onCancel();
                else setStep((prev) => (prev - 1) as 1 | 2 | 3);
                setErrorMsg('');
              }}
              className="min-h-[44px] px-4 rounded-xl border border-[#DCE3DF] dark:border-[#2B332F] bg-white dark:bg-[#161A18] text-xs font-semibold text-[#14201B] dark:text-[#F2F6F4] inline-flex items-center gap-1.5"
            >
              <ArrowLeft className={`w-4 h-4 ${isUrdu ? 'rotate-180' : ''}`} />
              <span>{step === 1 ? (isUrdu ? 'منسوخ' : 'Cancel') : isUrdu ? 'پیچھے' : 'Back'}</span>
            </button>

            {step < 3 ? (
              <button
                type="button"
                onClick={() => {
                  if (step === 1 && !validateStep1()) return;
                  if (step === 2 && !validateStep2()) return;
                  setStep((prev) => (prev + 1) as 2 | 3);
                }}
                className="min-h-[44px] px-5 rounded-xl bg-[#0E4D3A] dark:bg-[#107355] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#0B3E2F] dark:hover:bg-[#0D5F46]"
              >
                <span>{isUrdu ? 'آگے بڑھیں' : 'Next'}</span>
                <ArrowRight className={`w-4 h-4 ${isUrdu ? 'rotate-180' : ''}`} />
              </button>
            ) : (
              <button
                type="button"
                disabled={creating || isFrozen || !roadRoute}
                onClick={() => void handleCreateGroup()}
                className="min-h-[44px] px-5 rounded-xl bg-[#0E4D3A] dark:bg-[#107355] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#0B3E2F] dark:hover:bg-[#0D5F46] disabled:bg-[#9CA8A2] disabled:dark:bg-[#2A332F] disabled:text-white/90 disabled:dark:text-[#98A8A0] disabled:cursor-not-allowed"
              >
                <span>
                  {creating
                    ? isUrdu
                      ? 'بنایا جا رہا ہے...'
                      : 'Creating...'
                    : isUrdu
                      ? 'گروپ بنائیں اور دعوت نامہ حاصل کریں'
                      : 'Create Group & Generate Invite'}
                </span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
