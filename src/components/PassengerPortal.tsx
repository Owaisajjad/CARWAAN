import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  MapPin,
  MessageSquare,
  PlusCircle,
  Clock,
  User,
  Bell,
  LogOut,
  QrCode,
  X,
  Check,
  ShieldCheck,
  ArrowUpDown,
  Star,
  Flag,
  Navigation,
  Moon,
  Sun,
  HelpCircle,
  Calculator,
  Users,
} from 'lucide-react';
import {
  calculateDistanceKm,
  CANCELLABLE_STATUSES,
  CHAT_OPEN_STATUSES,
  DEFAULT_PILOT_ROUTE,
  generateRequestKey,
  PILOT_LANDMARKS,
  REPORT_STATUS_LABELS,
  RIDE_TYPE_LABELS,
  SEATING_LABELS,
  TERMINAL_STATUSES,
  TRACKING_ACTIVE_STATUSES,
} from '../lib/constants';
import {
  findLocalPlaceByLabel,
  findLocalPlaceFuzzy,
  getLocalPlaceSuggestions,
  reverseGeocodePoint,
  searchPlacesNowshera,
  type PlaceSuggestion,
} from '../lib/geocoding';
import {
  createBookingRequest,
  DEFAULT_PLATFORM_SETTINGS,
  formatDateTime,
  formatScheduledTime,
  formatTimeAgo,
  markNotificationRead,
  passengerCancelBooking,
  passengerProvideMissingDetails,
  passengerRespondToFare,
  publishPassengerLocation,
  subscribeDriverLocation,
  subscribeNotifications,
  subscribePassengerBookings,
  subscribePassengerLocation,
  subscribePassengerRatings,
  subscribePassengerReports,
  subscribePlatformSettings,
  toMillis,
  upsertUserProfile,
} from '../lib/firestoreService';
import { formatUserFriendlyError } from '../lib/firebase';
import { getCopy } from '../lib/i18n';
import { useNotificationAlerts } from '../lib/notifications';
import { AiAssistantPanel } from './AiAssistantPanel';
import { RideMap } from './RideMap';
import { RideChatModal } from './RideChatModal';
import { PassengerOffersList } from './PassengerOffersList';
import { PassengerFareCalculator } from './PassengerFareCalculator';
import { GroupRidesPanel } from './GroupRidesPanel';
import { RateReportModal } from './RateReportModal';
import { BookingStatusText } from './StatusText';
import { PWAInstallButton } from './PWAInstallButton';
import { NotificationDropdown } from './NotificationDropdown';
import {
  buildFareBreakdownSnapshot,
  calculateBookingCollection,
  calculateBookingFareSummary,
  clampPassengerCount,
  isReservedVehicleBooking,
  resolveFareConfig,
} from '../lib/fareEngine';
import { fetchRoadDistance, type RoadDistanceResult } from '../lib/roadDistance';
import type { CoverageLocality } from '../lib/localities';
import type {
  BookingRecord,
  DriverLocationRecord,
  DriverRatingRecord,
  DriverReportRecord,
  ExtractedBookingDraft,
  FareRuleRecord,
  FareVehicleType,
  Language,
  NotificationRecord,
  PassengerLocationRecord,
  PlatformSettings,
  RideType,
  RouteRecord,
  SeatingGroup,
  UserPrivateContact,
  UserProfile,
} from '../lib/types';

type Tab = 'book' | 'groups' | 'calculator' | 'assistant' | 'rides' | 'profile';

interface Props {
  uid: string;
  email: string;
  profile: UserProfile | null;
  contact: UserPrivateContact | null;
  routes: RouteRecord[];
  fareRules: FareRuleRecord[];
  language: Language;
  onToggleLanguage: (lang: Language) => void;
  onProfileSaved: () => Promise<void>;
  onSignOut: () => void;
  onOpenQr: () => void;
  isAdminUser: boolean;
  onOpenAdmin: () => void;
  isDispatcherUser?: boolean;
  onOpenDispatcher?: () => void;
  theme: 'light' | 'black';
  onToggleTheme: () => void;
  onOpenTour: () => void;
  initialGroupCode?: string | null;
  onClearInitialGroupCode?: () => void;
}

export const PassengerPortal: React.FC<Props> = ({
  uid,
  email,
  profile,
  contact,
  routes,
  fareRules,
  language,
  onToggleLanguage,
  onProfileSaved,
  onSignOut,
  onOpenQr,
  isAdminUser,
  onOpenAdmin,
  isDispatcherUser,
  onOpenDispatcher,
  theme,
  onToggleTheme,
  onOpenTour,
  initialGroupCode,
  onClearInitialGroupCode,
}) => {
  const copy = getCopy(language);
  const isUrdu = language === 'ur';
  const isUrduRef = useRef(isUrdu);
  isUrduRef.current = isUrdu;

  const [tab, setTab] = useState<Tab>(initialGroupCode ? 'groups' : 'book');
  useEffect(() => {
    if (initialGroupCode) setTab('groups');
  }, [initialGroupCode]);
  const [bookings, setBookings] = useState<BookingRecord[]>([]);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [platformSettings, setPlatformSettings] = useState<PlatformSettings>({
    ...DEFAULT_PLATFORM_SETTINGS,
  });
  const [roadDistResult, setRoadDistResult] = useState<RoadDistanceResult | null>(null);
  const [loadingRoadDist, setLoadingRoadDist] = useState(false);
  const [roadRetryToken, setRoadRetryToken] = useState(0);
  const [showNotifs, setShowNotifs] = useState(false);
  const notifBellRef = React.useRef<HTMLButtonElement | null>(null);

  const [loadingBookings, setLoadingBookings] = useState(true);
  const [errorBanner, setErrorBanner] = useState('');
  const [successBanner, setSuccessBanner] = useState('');

  const { toast, dismissToast, permission, enableAlerts } = useNotificationAlerts(
    notifications,
    language,
  );

  // Form state
  const activeRoutes = useMemo(() => routes.filter((r) => r.isActive), [routes]);
  const [selectedRouteId, setSelectedRouteId] = useState(activeRoutes[0]?.id || DEFAULT_PILOT_ROUTE.id);
  const [pickupLocation, setPickupLocation] = useState(PILOT_LANDMARKS[0].name);
  const [pickupLat, setPickupLat] = useState(PILOT_LANDMARKS[0].lat);
  const [pickupLng, setPickupLng] = useState(PILOT_LANDMARKS[0].lng);
  const [destination, setDestination] = useState(PILOT_LANDMARKS[3].name);
  const [destLat, setDestLat] = useState(PILOT_LANDMARKS[3].lat);
  const [destLng, setDestLng] = useState(PILOT_LANDMARKS[3].lng);
  const [rideType, setRideType] = useState<RideType>(() => {
    try {
      const saved = localStorage.getItem(`carwaan_ridetype_${uid}`);
      if (saved === 'shared' || saved === 'private') return saved;
    } catch {
      // Ignore storage error
    }
    return 'shared';
  });
  const [passengerCount, setPassengerCount] = useState(1);
  const [seatingGroup, setSeatingGroup] = useState<SeatingGroup>(() => {
    try {
      const saved = localStorage.getItem(`carwaan_seating_${uid}`);
      if (saved === 'women' || saved === 'men' || saved === 'family') return saved;
    } catch {
      // Ignore storage error
    }
    return 'men';
  });
  const [scheduledTime, setScheduledTime] = useState('');
  const [notes, setNotes] = useState('');
  const [preferredVehicleType, setPreferredVehicleType] = useState<FareVehicleType>('any');
  const [showRideOptions, setShowRideOptions] = useState(false);
  const [showMobileMap, setShowMobileMap] = useState(false);
  const [pinMode, setPinMode] = useState<'pickup' | 'dest' | null>(null);
  const [pickupSuggestions, setPickupSuggestions] = useState<PlaceSuggestion[]>([]);
  const [destSuggestions, setDestSuggestions] = useState<PlaceSuggestion[]>([]);
  const [showPickupDrop, setShowPickupDrop] = useState(false);
  const [showDestDrop, setShowDestDrop] = useState(false);
  const [pickupHasTyped, setPickupHasTyped] = useState(false);
  const [destHasTyped, setDestHasTyped] = useState(false);
  const [locatingGps, setLocatingGps] = useState(false);
  const [liveGpsFix, setLiveGpsFix] = useState<{
    lat: number;
    lng: number;
    accuracy: number;
    capturedAt: number;
  } | null>(null);
  const [liveGpsStatus, setLiveGpsStatus] = useState<'idle' | 'requesting' | 'ready' | 'error'>('idle');
  const [liveGpsMessage, setLiveGpsMessage] = useState('');
  const [aiSummary, setAiSummary] = useState('');
  const [requestKey, setRequestKey] = useState(() => generateRequestKey());
  const [submitting, setSubmitting] = useState(false);

  // Profile fields
  const [fullName, setFullName] = useState(profile?.fullName || '');
  const [phone, setPhone] = useState(contact?.phone || '');
  const [savingProfile, setSavingProfile] = useState(false);

  // Active modals & live GPS sharing
  const [chatBooking, setChatBooking] = useState<BookingRecord | null>(null);
  const [mapBooking, setMapBooking] = useState<BookingRecord | null>(null);
  const [driverLoc, setDriverLoc] = useState<DriverLocationRecord | null>(null);
  const [paxLoc, setPaxLoc] = useState<PassengerLocationRecord | null>(null);
  const [paxGpsBookingId, setPaxGpsBookingId] = useState<string | null>(null);
  const [paxGpsError, setPaxGpsError] = useState('');
  const paxWatchIdRef = useRef<number | null>(null);
  const paxLocExistsRef = useRef(false);
  const lastPaxPushRef = useRef(0);
  const autoStartedGpsForRef = useRef<Set<string>>(new Set());
  const autoPromptedBookGpsRef = useRef(false);
  const [detailsBooking, setDetailsBooking] = useState<BookingRecord | null>(null);
  const [detailsNote, setDetailsNote] = useState('');
  const [ratings, setRatings] = useState<DriverRatingRecord[]>([]);
  const [reports, setReports] = useState<DriverReportRecord[]>([]);
  const [rateReportModal, setRateReportModal] = useState<{
    booking: BookingRecord;
    mode: 'rate' | 'report';
  } | null>(null);

  const hasCompletedProfile = Boolean(
    profile?.fullName?.trim() && contact?.phone?.trim() && contact.phone.trim().length >= 6,
  );

  useEffect(() => {
    setFullName(profile?.fullName || '');
  }, [profile?.fullName]);

  useEffect(() => {
    setPhone(contact?.phone || '');
  }, [contact?.phone]);

  useEffect(() => {
    if (activeRoutes.length > 0 && !activeRoutes.some((r) => r.id === selectedRouteId)) {
      setSelectedRouteId(activeRoutes[0].id);
    }
  }, [activeRoutes, selectedRouteId]);

  useEffect(() => {
    setLoadingBookings(true);
    const unsub = subscribePassengerBookings(
      uid,
      (rows) => {
        setBookings(rows);
        setLoadingBookings(false);
      },
      (err) => {
        setErrorBanner(formatUserFriendlyError(err, isUrduRef.current));
        setLoadingBookings(false);
      },
    );
    return unsub;
  }, [uid]);

  useEffect(() => {
    const unsub = subscribeNotifications(uid, setNotifications);
    return unsub;
  }, [uid]);

  useEffect(() => {
    const u1 = subscribePassengerRatings(uid, setRatings);
    const u2 = subscribePassengerReports(uid, setReports);
    const u3 = subscribePlatformSettings(setPlatformSettings);
    return () => {
      u1();
      u2();
      u3();
    };
  }, [uid]);

  const activeRideForTracking = useMemo(
    () =>
      bookings.find((b) => b.bookingStatus === 'IN_PROGRESS') ||
      bookings.find((b) => TRACKING_ACTIVE_STATUSES.includes(b.bookingStatus)) ||
      null,
    [bookings],
  );
  const liveMapBooking = useMemo(
    () => (mapBooking ? bookings.find((b) => b.id === mapBooking.id) || mapBooking : null),
    [bookings, mapBooking],
  );
  const trackedBookingId = liveMapBooking?.id || activeRideForTracking?.id || null;

  useEffect(() => {
    if (!trackedBookingId) {
      setDriverLoc(null);
      setPaxLoc(null);
      return;
    }
    const u1 = subscribeDriverLocation(trackedBookingId, setDriverLoc);
    const u2 = subscribePassengerLocation(trackedBookingId, (loc) => {
      setPaxLoc(loc);
      paxLocExistsRef.current = Boolean(loc);
    });
    return () => {
      u1();
      u2();
    };
  }, [trackedBookingId]);

  // Cleanup passenger GPS watcher on unmount
  useEffect(() => {
    return () => {
      if (paxWatchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
        navigator.geolocation.clearWatch(paxWatchIdRef.current);
      }
    };
  }, []);

  // Automatically stop sharing if the ride is no longer in CONFIRMED / IN_PROGRESS
  useEffect(() => {
    if (!paxGpsBookingId) return;
    const current = bookings.find((b) => b.id === paxGpsBookingId);
    if (!current || !TRACKING_ACTIVE_STATUSES.includes(current.bookingStatus)) {
      if (paxWatchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(paxWatchIdRef.current);
        paxWatchIdRef.current = null;
      }
      if (paxLoc) {
        void publishPassengerLocation({
          bookingId: paxGpsBookingId,
          passengerId: uid,
          latitude: paxLoc.latitude,
          longitude: paxLoc.longitude,
          accuracy: paxLoc.accuracy,
          sharingActive: false,
          exists: true,
        }).catch(() => {});
      }
      setPaxGpsBookingId(null);
    }
  }, [bookings, paxGpsBookingId]);

  // Automatically start required live GPS sharing when passenger has an active ride
  useEffect(() => {
    const activeRide = bookings.find((b) => TRACKING_ACTIVE_STATUSES.includes(b.bookingStatus));
    if (!activeRide) return;
    if (paxGpsBookingId === activeRide.id) return;
    if (autoStartedGpsForRef.current.has(activeRide.id)) return;
    autoStartedGpsForRef.current.add(activeRide.id);
    startPassengerGps(activeRide);
  }, [bookings, paxGpsBookingId]);

  // Fetch real road distance & geometry whenever pickup or dropoff coordinates change
  useEffect(() => {
    let cancelled = false;
    setLoadingRoadDist(true);
    void fetchRoadDistance(pickupLat, pickupLng, destLat, destLng, {
      skipCache: roadRetryToken > 0,
      retries: 1,
    }).then((res) => {
      if (!cancelled) {
        setRoadDistResult(res);
        setLoadingRoadDist(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [pickupLat, pickupLng, destLat, destLng, roadRetryToken]);

  const fareConfig = useMemo(() => resolveFareConfig(platformSettings), [platformSettings]);
  const maxCapacity = fareConfig.maxPassengerCapacity;

  useEffect(() => {
    setPassengerCount((c) => Math.max(1, Math.min(maxCapacity, c)));
  }, [maxCapacity]);

  const estimatedDistanceKm = useMemo(() => {
    if (roadDistResult && roadDistResult.distanceKm > 0) return roadDistResult.distanceKm;
    return calculateDistanceKm(pickupLat, pickupLng, destLat, destLng);
  }, [roadDistResult, pickupLat, pickupLng, destLat, destLng]);

  const effectiveBookingRideType: RideType = seatingGroup === 'family' ? 'private' : rideType;
  const fareSummary = useMemo(
    () =>
      calculateBookingFareSummary(
        estimatedDistanceKm,
        seatingGroup,
        passengerCount,
        fareConfig,
        roadDistResult?.durationMin,
        effectiveBookingRideType,
      ),
    [estimatedDistanceKm, seatingGroup, passengerCount, fareConfig, roadDistResult?.durationMin, effectiveBookingRideType],
  );
  const smartFare = fareSummary.individual;
  const effectiveOfferedFare = fareSummary.suggestedFareToStore;

  // Enrich instant local suggestions with OpenStreetMap results once the user types 2+ chars
  useEffect(() => {
    if (!showPickupDrop || !pickupHasTyped || pickupLocation.trim().length < 2) return;
    let cancelled = false;
    const t = window.setTimeout(() => {
      void searchPlacesNowshera(pickupLocation, isUrdu).then((results) => {
        if (!cancelled) setPickupSuggestions(results);
      });
    }, 260);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [pickupLocation, showPickupDrop, pickupHasTyped, isUrdu]);

  useEffect(() => {
    if (!showDestDrop || !destHasTyped || destination.trim().length < 2) return;
    let cancelled = false;
    const t = window.setTimeout(() => {
      void searchPlacesNowshera(destination, isUrdu).then((results) => {
        if (!cancelled) setDestSuggestions(results);
      });
    }, 260);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [destination, showDestDrop, destHasTyped, isUrdu]);

  const unreadCount = notifications.filter((n) => !n.isRead).length;
  const activeBookings = bookings.filter((b) => !TERMINAL_STATUSES.includes(b.bookingStatus));
  const historyBookings = bookings.filter((b) => TERMINAL_STATUSES.includes(b.bookingStatus));

  const handleApplyAiDraft = (draft: ExtractedBookingDraft) => {
    if (draft.pickupLocation) {
      setPickupLocation(draft.pickupLocation);
      const match = findLocalPlaceFuzzy(draft.pickupLocation);
      if (match) {
        setPickupLat(match.lat);
        setPickupLng(match.lng);
      }
    }
    if (draft.destination) {
      setDestination(draft.destination);
      const match = findLocalPlaceFuzzy(draft.destination);
      if (match) {
        setDestLat(match.lat);
        setDestLng(match.lng);
      }
    }
    if (draft.passengerCount) setPassengerCount(clampPassengerCount(draft.passengerCount, fareConfig));
    if (draft.seatingGroup) setSeatingGroup(draft.seatingGroup);
    if (draft.rideType) setRideType(draft.rideType);
    if (draft.scheduledTime) setScheduledTime(draft.scheduledTime);
    if (draft.notes) setNotes(draft.notes);
    if (draft.summary) setAiSummary(draft.summary);
    setShowRideOptions(true);
    setSuccessBanner(
      isUrdu
        ? 'اسسٹنٹ کی تفصیلات فارم میں بھر دی گئیں۔ براہِ کرم جائزہ لے کر بھیجیں۔'
        : 'Assistant details added to the form. Please review and submit your request.',
    );
    setTab('book');
  };

  const saveSeatingPreference = (sg: SeatingGroup) => {
    setSeatingGroup(sg);
    try {
      localStorage.setItem(`carwaan_seating_${uid}`, sg);
    } catch {
      // Ignore storage error
    }
  };

  const saveRideTypePreference = (rt: RideType) => {
    setRideType(rt);
    if (rt === 'shared' || rt === 'private') {
      try {
        localStorage.setItem(`carwaan_ridetype_${uid}`, rt);
      } catch {
        // Ignore storage error
      }
    }
  };

  const toLocalDateTimeInput = (d: Date): string => {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };

  const applySchedulePreset = (preset: 'plus1h' | 'tomorrow8' | 'tomorrow17') => {
    const d = new Date();
    if (preset === 'plus1h') {
      d.setHours(d.getHours() + 1);
      d.setMinutes(Math.ceil(d.getMinutes() / 5) * 5, 0, 0);
    } else if (preset === 'tomorrow8') {
      d.setDate(d.getDate() + 1);
      d.setHours(8, 0, 0, 0);
    } else {
      d.setDate(d.getDate() + 1);
      d.setHours(17, 0, 0, 0);
    }
    setRideType('scheduled');
    setScheduledTime(toLocalDateTimeInput(d));
  };

  const switchToRideNow = () => {
    let preferred: RideType = 'shared';
    try {
      const saved = localStorage.getItem(`carwaan_ridetype_${uid}`);
      if (saved === 'shared' || saved === 'private') preferred = saved;
    } catch {
      // Ignore storage error
    }
    setRideType(preferred);
  };

  const switchToSchedule = () => {
    setRideType('scheduled');
    if (!scheduledTime.trim()) {
      applySchedulePreset('plus1h');
    }
  };

  const handleSwapRoute = () => {
    setPickupLocation(destination);
    setDestination(pickupLocation);
    setPickupLat(destLat);
    setPickupLng(destLng);
    setDestLat(pickupLat);
    setDestLng(pickupLng);
  };

  const captureLiveGps = (alsoSetPickup = false) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setLiveGpsStatus('error');
      setLiveGpsMessage(
        isUrdu
          ? 'اس ڈیوائس پر جی پی ایس دستیاب نہیں ہے۔ سواری بک کرنے کے لیے لائیو لوکیشن ضروری ہے۔'
          : 'GPS is not available on this device. Live location is required to book a ride.',
      );
      return;
    }
    setLiveGpsStatus('requesting');
    setLiveGpsMessage('');
    if (alsoSetPickup) setLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const fix = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: Math.max(1, Math.round(pos.coords.accuracy || 20)),
          capturedAt: Date.now(),
        };
        setLiveGpsFix(fix);
        setLiveGpsStatus('ready');
        setLiveGpsMessage('');
        try {
          if (alsoSetPickup) {
            await applyPickupCoord(fix.lat, fix.lng);
          }
        } finally {
          if (alsoSetPickup) setLocatingGps(false);
        }
      },
      (err) => {
        if (alsoSetPickup) setLocatingGps(false);
        setLiveGpsStatus('error');
        const msg =
          err.code === err.PERMISSION_DENIED
            ? isUrdu
              ? 'سواری بک کرنے کے لیے لوکیشن کی اجازت دینا ضروری ہے۔ براؤزر سیٹنگ میں GPS آن کریں۔'
              : 'Live location permission is required to book a ride. Please allow GPS access in your browser.'
            : isUrdu
              ? 'لائیو لوکیشن حاصل نہیں ہو سکی۔ براہِ کرم GPS آن کر کے دوبارہ کوشش کریں۔'
              : 'Could not read your live GPS location. Please enable GPS and tap Retry.';
        setLiveGpsMessage(msg);
        if (alsoSetPickup) setErrorBanner(msg);
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 15000 },
    );
  };

  useEffect(() => {
    if (tab !== 'book' || autoPromptedBookGpsRef.current || liveGpsFix) return;
    autoPromptedBookGpsRef.current = true;
    captureLiveGps(false);
  }, [tab]);

  const startPassengerGps = (booking: BookingRecord) => {
    setPaxGpsError('');
    if (!navigator.geolocation) {
      setPaxGpsError(
        isUrdu
          ? 'اس ڈیوائس پر جی پی ایس دستیاب نہیں ہے۔ چیٹ میں اپنی نشانی بتائیں۔'
          : 'GPS is not available on this device. Share your landmark in Ride Chat instead.',
      );
      return;
    }
    if (!TRACKING_ACTIVE_STATUSES.includes(booking.bookingStatus)) return;
    if (paxWatchIdRef.current !== null) {
      navigator.geolocation.clearWatch(paxWatchIdRef.current);
    }
    lastPaxPushRef.current = 0;
    setPaxGpsBookingId(booking.id);
    paxWatchIdRef.current = navigator.geolocation.watchPosition(
      async (pos) => {
        const now = Date.now();
        if (now - lastPaxPushRef.current < 4000) return;
        lastPaxPushRef.current = now;
        try {
          await publishPassengerLocation({
            bookingId: booking.id,
            passengerId: uid,
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
            accuracy: pos.coords.accuracy || 20,
            sharingActive: true,
            exists: paxLocExistsRef.current,
          });
          paxLocExistsRef.current = true;
          setPaxLoc({
            bookingId: booking.id,
            passengerId: uid,
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
            accuracy: pos.coords.accuracy || 20,
            sharingActive: true,
            updatedAt: now,
          });
        } catch (err) {
          setPaxGpsError(formatUserFriendlyError(err, isUrdu));
        }
      },
      (err) => {
        setPaxGpsBookingId(null);
        setPaxGpsError(
          err.code === err.PERMISSION_DENIED
            ? isUrdu
              ? 'لوکیشن کی اجازت مسترد کر دی گئی ہے۔ براؤزر سیٹنگ سے GPS آن کریں۔'
              : 'Location permission was denied. Enable GPS in your browser/app settings.'
            : isUrdu
              ? 'لوکیشن حاصل نہیں ہو سکی۔ دوبارہ کوشش کریں۔'
              : 'Could not read GPS signal right now. Please try again.',
        );
      },
      { enableHighAccuracy: true, maximumAge: 10000, timeout: 15000 },
    );
  };

  const applyPickupCoord = async (lat: number, lng: number) => {
    setPickupLat(lat);
    setPickupLng(lng);
    const label = await reverseGeocodePoint(lat, lng, isUrdu);
    setPickupLocation(label);
  };

  const applyDestCoord = async (lat: number, lng: number) => {
    setDestLat(lat);
    setDestLng(lng);
    const label = await reverseGeocodePoint(lat, lng, isUrdu);
    setDestination(label);
  };

  const handleUseMyGpsForPickup = () => {
    setErrorBanner('');
    captureLiveGps(true);
  };

  const handleMapPinDrop = (lat: number, lng: number) => {
    if (!pinMode) return;
    if (pinMode === 'pickup') {
      void applyPickupCoord(lat, lng);
    } else {
      void applyDestCoord(lat, lng);
    }
    setPinMode(null);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim() || phone.trim().length < 6) {
      setErrorBanner(
        isUrdu
          ? 'براہِ کرم اپنا نام اور درست فون نمبر درج کریں۔'
          : 'Please enter your name and a valid phone number.',
      );
      return;
    }
    setSavingProfile(true);
    setErrorBanner('');
    setSuccessBanner('');
    const cleanPhone = phone.trim();
    try {
      await upsertUserProfile({
        uid,
        fullName: fullName.trim(),
        role: profile?.role || 'passenger',
        language,
        email,
        phone: cleanPhone,
        existingProfile: profile,
      });
      saveSeatingPreference(seatingGroup);
      saveRideTypePreference(rideType);
      await onProfileSaved();
      setSuccessBanner(
        hasCompletedProfile
          ? isUrdu
            ? 'پروفائل محفوظ ہو گیا۔'
            : 'Profile saved.'
          : isUrdu
            ? 'خوش آمدید! اب آپ صرف چند سیکنڈ میں سواری بک کر سکتے ہیں۔'
            : 'Profile ready! You can now book rides in seconds.',
      );
      setTab('book');
    } catch (err) {
      setErrorBanner(formatUserFriendlyError(err, isUrdu));
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSubmitBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorBanner('');
    setSuccessBanner('');

    if (profile?.isFrozen) {
      setErrorBanner(
        isUrdu
          ? `آپ کا اکاؤنٹ نئی بکنگ کے لیے منجمد ہے: ${profile.freezeReason || 'ایڈمن سے رابطہ کریں'}`
          : `Your account is frozen from creating new bookings. Reason: ${profile.freezeReason || 'Contact CARwaan admin.'}`,
      );
      return;
    }

    if (activeRoutes.length === 0) {
      setErrorBanner(
        isUrdu
          ? 'ابھی کوئی فعال روٹ شامل نہیں ہے۔ ایڈمن سے روٹ سیٹ اپ کرنے کو کہیں۔'
          : 'No active route is configured yet. Please ask dispatch admin to set up the pilot route.',
      );
      return;
    }
    const savedName = (profile?.fullName || fullName).trim();
    const savedPhone = (contact?.phone || phone).trim();
    if (!savedName || savedPhone.length < 6) {
      setErrorBanner(
        isUrdu
          ? 'پہلے اپنا نام اور فون نمبر محفوظ کریں۔'
          : 'Please complete your profile first.',
      );
      return;
    }
    if (!pickupLocation.trim() || !destination.trim()) {
      setErrorBanner(
        isUrdu ? 'پک اپ اور منزل دونوں درج کرنا ضروری ہے۔' : 'Please enter both pickup and destination.',
      );
      return;
    }
    if (rideType === 'scheduled') {
      if (!scheduledTime.trim()) {
        setErrorBanner(
          isUrdu ? 'پیشگی سواری کے لیے تاریخ اور وقت منتخب کریں۔' : 'Please pick a date and time for your scheduled ride.',
        );
        return;
      }
      const chosenMs = new Date(scheduledTime).getTime();
      if (!Number.isNaN(chosenMs) && chosenMs < Date.now() - 60_000) {
        setErrorBanner(
          isUrdu ? 'براہِ کرم آنے والا وقت منتخب کریں۔' : 'Please choose a future date and time.',
        );
        return;
      }
    }

    if (passengerCount < 1 || passengerCount > maxCapacity) {
      setErrorBanner(
        isUrdu
          ? `براہِ کرم مسافروں کی درست تعداد درج کریں (1 تا ${maxCapacity})۔`
          : `Please specify passenger count (1–${maxCapacity}). Maximum capacity reached.`,
      );
      return;
    }

    if (!liveGpsFix) {
      setErrorBanner(
        isUrdu
          ? 'سواری طلب کرنے کے لیے آپ کی لائیو لوکیشن ضروری ہے۔ براہِ کرم پہلے لوکیشن آن کریں۔'
          : 'Your live GPS location is required to request a ride. Please enable location access.',
      );
      captureLiveGps(false);
      return;
    }

    setSubmitting(true);
    try {
      const autoPublishEnabled = platformSettings.autoApprovalEnabled !== false;
      const result = await createBookingRequest({
        passengerId: uid,
        passengerName: savedName,
        passengerPhone: savedPhone,
        routeId: selectedRouteId,
        pickupLocation: pickupLocation.trim(),
        destination: destination.trim(),
        pickupLat,
        pickupLng,
        destLat,
        destLng,
        passengerCount,
        seatingGroup,
        rideType: seatingGroup === 'family' ? 'private' : rideType,
        scheduledTime: rideType === 'scheduled' ? scheduledTime : '',
        notes: notes.trim(),
        suggestedFare: effectiveOfferedFare,
        fareType: fareSummary.fareType,
        pricingConfigVersion: fareSummary.pricingConfigVersion,
        fareBreakdownSnapshot: buildFareBreakdownSnapshot(fareSummary),
        distanceKm: estimatedDistanceKm,
        distanceIsEstimate: Boolean(roadDistResult?.isEstimate),
        autoPublish: autoPublishEnabled,
        maxCapacity,
        requestKey,
        aiSummary,
      });

      // Persist the required live GPS fix immediately on the new booking
      try {
        await publishPassengerLocation({
          bookingId: result.bookingId,
          passengerId: uid,
          latitude: liveGpsFix.lat,
          longitude: liveGpsFix.lng,
          accuracy: liveGpsFix.accuracy,
          sharingActive: true,
          exists: false,
        });
      } catch {
        // Non-blocking: live GPS watcher will retry automatically when ride confirms
      }

      setRequestKey(generateRequestKey());
      setNotes('');
      setAiSummary('');
      if (result.status === 'LOOKING_FOR_DRIVERS') {
        setSuccessBanner(
          fareSummary.isReservedVehicle
            ? isUrdu
              ? `${fareSummary.isPrivate ? 'پرائیویٹ' : 'فیملی / گروپ'} سواری فوراً اہل ڈرائیورز کے لیے شائع ہو گئی (کل گاڑی کرایہ PKR ${effectiveOfferedFare}${roadDistResult?.isEstimate ? ' تخمینہ' : ''})!`
              : `${fareSummary.isPrivate ? 'Private Ride' : 'Group / Family ride'} published live to eligible drivers (PKR ${effectiveOfferedFare} total vehicle fare${roadDistResult?.isEstimate ? ', est. distance' : ''})!`
            : isUrdu
              ? `سواری فوراً اہل ڈرائیورز کے نقشے اور فہرست میں شائع ہو گئی (فی مسافر PKR ${effectiveOfferedFare}${roadDistResult?.isEstimate ? ' تخمینہ' : ''})!`
              : `Ride published live to eligible drivers (PKR ${effectiveOfferedFare}/pax${roadDistResult?.isEstimate ? ', est. distance' : ''})!`,
        );
      } else {
        setSuccessBanner(
          isUrdu
            ? `آپ کی درخواست محفوظ کر کے ایڈمن جائزہ (Needs Attention) میں بھیج دی گئی ہے۔ وجہ: ${result.exceptionReason}`
            : `Ride saved for manual review (Needs Attention): ${result.exceptionReason}`,
        );
      }
      setTab('rides');
    } catch (err) {
      setErrorBanner(formatUserFriendlyError(err, isUrdu));
    } finally {
      setSubmitting(false);
    }
  };

  const handleFareDecision = async (b: BookingRecord, accept: boolean) => {
    setErrorBanner('');
    try {
      await passengerRespondToFare(b, accept);
      setSuccessBanner(
        accept
          ? isUrdu
            ? 'آپ کی سواری تصدیق شدہ ہو گئی ہے!'
            : 'Fare accepted. Your ride is now confirmed.'
          : isUrdu
            ? 'کرایہ مسترد کر دیا گیا؛ ایڈمن دوبارہ جائزہ لے گا۔'
            : 'Fare declined. Dispatch admin has been notified to review.',
      );
    } catch (err) {
      setErrorBanner(formatUserFriendlyError(err, isUrdu));
    }
  };

  const handleCancel = async (b: BookingRecord) => {
    setErrorBanner('');
    try {
      await passengerCancelBooking(b);
      setSuccessBanner(isUrdu ? 'درخواست منسوخ کر دی گئی۔' : 'Booking request cancelled.');
    } catch (err) {
      setErrorBanner(formatUserFriendlyError(err, isUrdu));
    }
  };

  const handleResubmitDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detailsBooking) return;
    try {
      await passengerProvideMissingDetails(
        detailsBooking.id,
        {
          pickupLocation: detailsBooking.pickupLocation,
          destination: detailsBooking.destination,
          passengerCount: detailsBooking.passengerCount,
          seatingGroup: detailsBooking.seatingGroup,
          scheduledTime: detailsBooking.scheduledTime,
          notes: detailsNote.trim() || detailsBooking.notes,
        },
        fareConfig.maxPassengerCapacity,
        platformSettings.autoApprovalEnabled !== false,
        detailsBooking.finalFare || 0,
      );
      setDetailsBooking(null);
      setDetailsNote('');
      setSuccessBanner(
        isUrdu ? 'تفصیلات دوبارہ بھیج دی گئیں۔' : 'Updated details submitted.',
      );
    } catch (err) {
      setErrorBanner(formatUserFriendlyError(err, isUrdu));
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F8F6] text-[#14201B] pb-24 md:pb-12">
      {/* Compact Sticky Header */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-[#DCE3DF]">
        <div className="max-w-6xl mx-auto px-4 md:px-8 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-6 min-w-0">
            <span className="text-lg font-extrabold tracking-tight text-[#0E4D3A] whitespace-nowrap shrink-0">
              {copy.brand}
            </span>
            {hasCompletedProfile && (
              <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[#52635B]">
                {(
                  [
                    ['book', copy.bookRide],
                    ['groups', isUrdu ? 'گروپ سواری' : 'Groups'],
                    ['calculator', isUrdu ? 'کرایہ کیلکولیٹر' : 'Fare Calculator'],
                    ['assistant', copy.aiAssistant],
                    ['rides', copy.myRides],
                    ['profile', copy.profile],
                  ] as [Tab, string][]
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setTab(key)}
                    className={`py-1 whitespace-nowrap shrink-0 transition-colors ${
                      tab === key
                        ? 'text-[#0E4D3A] font-semibold border-b-2 border-[#0E4D3A]'
                        : 'hover:text-[#14201B]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </nav>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isAdminUser ? (
              <button
                type="button"
                onClick={onOpenAdmin}
                className="hidden sm:inline-flex min-h-[38px] px-3 rounded-xl bg-[#FDF3E3] text-[#9A5806] text-xs font-semibold items-center whitespace-nowrap"
              >
                {copy.openAdmin}
              </button>
            ) : isDispatcherUser && onOpenDispatcher ? (
              <button
                type="button"
                onClick={onOpenDispatcher}
                className="hidden sm:inline-flex min-h-[38px] px-3 rounded-xl bg-[#E7F0EC] text-[#0E4D3A] text-xs font-semibold items-center whitespace-nowrap"
              >
                {isUrdu ? 'ڈسپیچ پینل' : 'Dispatcher Panel'}
              </button>
            ) : null}
            <button
              type="button"
              onClick={onOpenTour}
              title={isUrdu ? 'رہنمائی ٹور' : 'Guided Tour'}
              aria-label="Open guided tour"
              className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl border border-[#DCE3DF] hover:bg-[#E7F0EC]"
            >
              <HelpCircle className="w-4 h-4 text-[#0E4D3A]" />
            </button>
            <button
              type="button"
              onClick={onToggleTheme}
              title={theme === 'black' ? 'Light theme' : 'Black theme'}
              aria-label={theme === 'black' ? 'Switch to light theme' : 'Switch to black theme'}
              className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl border border-[#DCE3DF] hover:bg-[#E7F0EC]"
            >
              {theme === 'black' ? <Sun className="w-4 h-4 text-[#F5A63B]" /> : <Moon className="w-4 h-4 text-[#14201B]" />}
            </button>
            <button
              type="button"
              onClick={() => onToggleLanguage(isUrdu ? 'en' : 'ur')}
              className="min-h-[38px] px-2.5 rounded-xl border border-[#DCE3DF] text-xs font-semibold whitespace-nowrap"
            >
              {isUrdu ? 'EN' : 'اردو'}
            </button>
            <button
              ref={notifBellRef}
              type="button"
              onClick={() => setShowNotifs((prev) => !prev)}
              aria-label="Notifications"
              aria-expanded={showNotifs}
              aria-haspopup="dialog"
              className="relative min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl hover:bg-[#F6F8F6]"
            >
              <Bell className="w-5 h-5 text-[#14201B]" />
              {unreadCount > 0 && (
                <span className="absolute top-1.5 right-1.5 min-w-[16px] h-4 px-1 rounded-full bg-[#C26E08] text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                  {unreadCount}
                </span>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Live Toast Alert */}
      {toast && (
        <div className="max-w-6xl mx-auto px-4 md:px-8 pt-2">
          <div className="rounded-xl bg-[#0E4D3A] text-white px-4 py-3 text-xs flex items-center justify-between gap-3 shadow-md">
            <span className="font-medium truncate">{toast.message}</span>
            <div className="flex items-center gap-2 shrink-0">
              {toast.notificationType === 'chat_message' && toast.bookingId && (
                <button
                  type="button"
                  onClick={() => {
                    const match = bookings.find((b) => b.id === toast.bookingId);
                    if (match) setChatBooking(match);
                    void markNotificationRead(toast.id);
                    dismissToast();
                  }}
                  className="px-2.5 py-1 rounded-lg bg-white text-[#0E4D3A] font-semibold"
                >
                  {isUrdu ? 'چیٹ کھولیں' : 'Open Chat'}
                </button>
              )}
              <button type="button" onClick={dismissToast} aria-label="Dismiss alert">
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Floating Notifications Overlay */}
      <NotificationDropdown
        open={showNotifs}
        anchorRef={notifBellRef}
        notifications={notifications}
        isUrdu={isUrdu}
        permission={permission}
        onEnableAlerts={() => void enableAlerts()}
        onMarkRead={(id) => void markNotificationRead(id)}
        onClose={() => setShowNotifs(false)}
      />

      <main className="max-w-6xl mx-auto px-4 md:px-8 py-6 space-y-6">
        {profile?.isFrozen && (
          <div className="rounded-xl bg-[#FEF2F2] border border-[#FECACA] px-4 py-3 text-sm text-[#991B1B] space-y-1">
            <p className="font-bold">
              {isUrdu ? 'آپ کا اکاؤنٹ عارضی طور پر منجمد ہے' : 'Account Temporarily Frozen'}
            </p>
            <p className="text-xs">
              {isUrdu
                ? `وجہ: ${profile.freezeReason || 'براہِ کرم ایڈمن سے رابطہ کریں۔'} آپ نئی سواریاں بک نہیں کر سکتے، تاہم موجودہ تاریخ محفوظ ہے۔`
                : `Reason: ${profile.freezeReason || 'Please contact CARwaan admin.'} You cannot create new bookings while frozen; your ride history remains intact.`}
            </p>
          </div>
        )}
        {errorBanner && (
          <div className="rounded-xl bg-[#FEF2F2] border border-[#FECACA] px-4 py-3 text-sm text-[#991B1B] flex items-center justify-between gap-3">
            <span>{errorBanner}</span>
            <button type="button" onClick={() => setErrorBanner('')} aria-label="Dismiss error">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
        {successBanner && (
          <div className="rounded-xl bg-[#E7F0EC] border border-[#BBD3C8] px-4 py-3 text-sm text-[#0E4D3A] flex items-center justify-between gap-3">
            <span className="inline-flex items-center gap-2">
              <Check className="w-4 h-4 shrink-0" />
              {successBanner}
            </span>
            <button type="button" onClick={() => setSuccessBanner('')} aria-label="Dismiss notice">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* ONE-TIME PASSENGER ONBOARDING */}
        {!hasCompletedProfile ? (
          <form
            onSubmit={handleSaveProfile}
            className="max-w-md mx-auto bg-white border border-[#DCE3DF] rounded-2xl p-6 space-y-5"
          >
            <div className="space-y-1">
              <h1 className="text-2xl font-bold text-[#14201B]">
                {isUrdu ? 'صرف ایک بار پروفائل بنائیں' : 'Quick Passenger Setup'}
              </h1>
              <p className="text-sm text-[#52635B]">
                {isUrdu
                  ? 'یہ معلومات صرف ایک بار درکار ہیں — آگے ہر سواری چند سیکنڈ میں بک ہوگی۔'
                  : 'Save your details once so every future ride takes only a few taps.'}
              </p>
            </div>

            <div>
              <label className="block text-sm font-semibold text-[#14201B] mb-1.5">{copy.fullName}</label>
              <input
                type="text"
                required
                maxLength={120}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder={isUrdu ? 'اپنا نام لکھیں' : 'Your name'}
                className="w-full min-h-[48px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3.5 text-sm"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-[#14201B] mb-1.5">{copy.phone}</label>
              <input
                type="tel"
                required
                maxLength={32}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="03XX-XXXXXXX"
                className="w-full min-h-[48px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3.5 text-sm font-mono tabular-nums"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-[#14201B] mb-1.5 inline-flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-[#0E4D3A]" />
                <span>{isUrdu ? 'ترجیحی سیٹنگ گروپ' : 'Default Seating Group'}</span>
              </label>
              <div className="grid grid-cols-3 gap-2">
                {(['women', 'men', 'family'] as SeatingGroup[]).map((sg) => (
                  <button
                    key={sg}
                    type="button"
                    onClick={() => saveSeatingPreference(sg)}
                    className={`min-h-[46px] px-2 rounded-xl border text-xs font-semibold transition-colors ${
                      seatingGroup === sg
                        ? 'border-[#0E4D3A] bg-[#0E4D3A] text-white'
                        : 'border-[#DCE3DF] bg-white text-[#14201B] hover:bg-[#F6F8F6]'
                    }`}
                  >
                    {isUrdu ? SEATING_LABELS[sg].ur : SEATING_LABELS[sg].en}
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-[#52635B] mt-1.5">
                {isUrdu
                  ? 'مرد اور خواتین کی نشستیں ہمیشہ علیحدہ رکھی جاتی ہیں۔'
                  : 'Men and women are never seated together in the same section.'}
              </p>
            </div>

            <div>
              <label className="block text-sm font-semibold text-[#14201B] mb-1.5">
                {isUrdu ? 'ترجیحی سواری' : 'Default Ride Type'}
              </label>
              <div className="grid grid-cols-2 gap-2">
                {(['shared', 'private'] as RideType[]).map((rt) => (
                  <button
                    key={rt}
                    type="button"
                    onClick={() => saveRideTypePreference(rt)}
                    className={`min-h-[44px] px-2 rounded-xl border text-xs font-semibold transition-colors ${
                      rideType === rt
                        ? 'border-[#0E4D3A] bg-[#E7F0EC] text-[#0E4D3A]'
                        : 'border-[#DCE3DF] bg-white text-[#14201B] hover:bg-[#F6F8F6]'
                    }`}
                  >
                    {isUrdu ? RIDE_TYPE_LABELS[rt].ur : rt === 'shared' ? 'Shared Seat' : 'Private Ride'}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="submit"
              disabled={savingProfile}
              className="w-full min-h-[52px] rounded-xl bg-[#0E4D3A] text-white text-sm font-semibold hover:bg-[#0B3E2F] disabled:opacity-50"
            >
              {savingProfile
                ? '...'
                : isUrdu
                  ? 'محفوظ کریں اور سواری بک کریں'
                  : 'Save & Book a Ride'}
            </button>
          </form>
        ) : (
          <>
            {/* ULTRA-SHORT BOOK A RIDE TAB */}
            {tab === 'book' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <form
                  onSubmit={handleSubmitBooking}
                  className="lg:col-span-7 bg-white border border-[#DCE3DF] rounded-2xl p-5 space-y-4"
                >
                  <div className="flex items-center justify-between gap-3">
                    <h1 className="text-xl font-bold text-[#14201B]">{copy.bookRide}</h1>
                    <button
                      type="button"
                      onClick={() => setTab('profile')}
                      className="text-xs text-[#52635B] hover:text-[#0E4D3A] truncate max-w-[60%]"
                    >
                      {profile?.fullName} · <span className="font-mono">{contact?.phone}</span>
                    </button>
                  </div>

                  {activeRoutes.length === 0 && (
                    <div className="rounded-xl bg-[#FDF3E3] border border-[#F3D39B] px-3.5 py-2.5 text-xs text-[#7C4A03]">
                      {isUrdu
                        ? 'ابھی کوئی روٹ فعال نہیں ہے۔ ایڈمن سے روٹ آن کرنے کو کہیں۔'
                        : 'No active route yet — ask admin to activate ASC → Shobra Chowk.'}
                    </div>
                  )}

                  {/* Defined Routes Quick Select (plus custom locations below) */}
                  {activeRoutes.length > 0 && (
                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-semibold text-[#52635B]">
                        {isUrdu ? 'مقررہ روٹس (یا نیچے اپنا پتہ لکھیں)' : 'Defined Routes (or type any custom pickup & dropoff below)'}
                      </label>
                      <div className="flex flex-wrap gap-1.5">
                        {activeRoutes.map((r) => (
                          <button
                            key={r.id}
                            type="button"
                            onClick={() => {
                              setSelectedRouteId(r.id);
                              setPickupLocation(r.pickupArea);
                              setPickupLat(r.pickupLat);
                              setPickupLng(r.pickupLng);
                              setDestination(r.destinationArea);
                              setDestLat(r.destLat);
                              setDestLng(r.destLng);
                              setShowPickupDrop(false);
                              setShowDestDrop(false);
                            }}
                            className={`min-h-[34px] px-3 rounded-lg border text-xs font-semibold transition-colors ${
                              selectedRouteId === r.id
                                ? 'bg-[#E7F0EC] border-[#0E4D3A] text-[#0E4D3A]'
                                : 'bg-white border-[#DCE3DF] text-[#52635B] hover:bg-[#F6F8F6]'
                            }`}
                          >
                            {r.routeName}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Custom Pickup / Swap / Dropoff with Live Search & GPS */}
                  <div className="space-y-2.5">
                    <div className="relative">
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          required
                          maxLength={200}
                          autoComplete="off"
                          value={pickupLocation}
                          onFocus={() => {
                            setPickupHasTyped(false);
                            setPickupSuggestions(getLocalPlaceSuggestions('', isUrdu));
                            setShowPickupDrop(true);
                          }}
                          onBlur={() => window.setTimeout(() => setShowPickupDrop(false), 180)}
                          onKeyDown={(e) => {
                            if (e.key === 'Escape') setShowPickupDrop(false);
                          }}
                          onChange={(e) => {
                            const val = e.target.value;
                            setPickupLocation(val);
                            setPickupHasTyped(true);
                            setPickupSuggestions(getLocalPlaceSuggestions(val, isUrdu));
                            setShowPickupDrop(true);
                            const match = findLocalPlaceByLabel(val);
                            if (match) {
                              setPickupLat(match.lat);
                              setPickupLng(match.lng);
                            }
                          }}
                          placeholder={isUrdu ? 'پک اپ کی جگہ لکھیں یا تلاش کریں...' : 'Write or search pickup location...'}
                          aria-label={copy.pickup}
                          className="flex-1 min-h-[48px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3.5 text-sm focus:bg-white focus:border-[#0E4D3A] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={handleUseMyGpsForPickup}
                          disabled={locatingGps}
                          title={isUrdu ? 'میری موجودہ لوکیشن' : 'Use my GPS'}
                          aria-label="Use my GPS location for pickup"
                          className="min-h-[48px] min-w-[48px] flex items-center justify-center rounded-xl border border-[#DCE3DF] bg-white hover:bg-[#E7F0EC] text-[#0E4D3A] shrink-0"
                        >
                          <Navigation className={`w-4 h-4 ${locatingGps ? 'animate-pulse' : ''}`} />
                        </button>
                        <button
                          type="button"
                          onClick={handleSwapRoute}
                          title={isUrdu ? 'الٹا کریں' : 'Swap pickup & destination'}
                          aria-label="Swap pickup and destination"
                          className="min-h-[48px] min-w-[48px] flex items-center justify-center rounded-xl border border-[#DCE3DF] bg-white hover:bg-[#E7F0EC] text-[#0E4D3A] shrink-0"
                        >
                          <ArrowUpDown className="w-4 h-4" />
                        </button>
                      </div>
                      {showPickupDrop && (
                        <div className="absolute z-30 left-0 right-0 mt-1 bg-white border border-[#DCE3DF] rounded-xl shadow-lg max-h-64 overflow-y-auto">
                          <div className="sticky top-0 bg-[#F6F8F6] border-b border-[#DCE3DF] px-3.5 py-1.5 text-[11px] font-medium text-[#52635B] flex items-center justify-between">
                            <span>{isUrdu ? 'نوشہرہ کے علاقے اور اسٹاپس' : 'Nowshera areas & stops'}</span>
                            <span className="tabular-nums">{pickupSuggestions.length}</span>
                          </div>
                          {pickupSuggestions.length > 0 ? (
                            <ul className="divide-y divide-[#DCE3DF]">
                              {pickupSuggestions.map((s) => (
                                <li key={s.id}>
                                  <button
                                    type="button"
                                    onMouseDown={(e) => {
                                      e.preventDefault();
                                      setPickupLocation(s.label);
                                      setPickupLat(s.lat);
                                      setPickupLng(s.lng);
                                      setPickupHasTyped(false);
                                      setShowPickupDrop(false);
                                    }}
                                    className="w-full text-start px-3.5 py-2.5 hover:bg-[#E7F0EC] transition-colors flex items-start justify-between gap-2"
                                  >
                                    <div className="min-w-0">
                                      <p className="text-xs font-semibold text-[#14201B]">{s.label}</p>
                                      {s.subtitle && <p className="text-[11px] text-[#52635B] truncate">{s.subtitle}</p>}
                                    </div>
                                    <MapPin className="w-3.5 h-3.5 text-[#0E4D3A] shrink-0 mt-0.5 opacity-60" />
                                  </button>
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <p className="px-3.5 py-3 text-xs text-[#52635B]">
                              {isUrdu
                                ? 'فہرست میں کوئی مماثل علاقہ نہیں ملا — آپ اپنا پتہ برقرار رکھ سکتے ہیں یا نقشے پر پن لگائیں۔'
                                : 'No matching locality found — keep typing your address or drop a pin on the map.'}
                            </p>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="relative">
                      <input
                        type="text"
                        required
                        maxLength={200}
                        autoComplete="off"
                        value={destination}
                        onFocus={() => {
                          setDestHasTyped(false);
                          setDestSuggestions(getLocalPlaceSuggestions('', isUrdu));
                          setShowDestDrop(true);
                        }}
                        onBlur={() => window.setTimeout(() => setShowDestDrop(false), 180)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') setShowDestDrop(false);
                        }}
                        onChange={(e) => {
                          const val = e.target.value;
                          setDestination(val);
                          setDestHasTyped(true);
                          setDestSuggestions(getLocalPlaceSuggestions(val, isUrdu));
                          setShowDestDrop(true);
                          const match = findLocalPlaceByLabel(val);
                          if (match) {
                            setDestLat(match.lat);
                            setDestLng(match.lng);
                          }
                        }}
                        placeholder={isUrdu ? 'منزل کی جگہ لکھیں یا تلاش کریں...' : 'Write or search dropoff location...'}
                        aria-label={copy.destination}
                        className="w-full min-h-[48px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3.5 text-sm focus:bg-white focus:border-[#0E4D3A] focus:outline-none"
                      />
                      {showDestDrop && (
                        <div className="absolute z-30 left-0 right-0 mt-1 bg-white border border-[#DCE3DF] rounded-xl shadow-lg max-h-64 overflow-y-auto">
                          <div className="sticky top-0 bg-[#F6F8F6] border-b border-[#DCE3DF] px-3.5 py-1.5 text-[11px] font-medium text-[#52635B] flex items-center justify-between">
                            <span>{isUrdu ? 'نوشہرہ کے علاقے اور اسٹاپس' : 'Nowshera areas & stops'}</span>
                            <span className="tabular-nums">{destSuggestions.length}</span>
                          </div>
                          {destSuggestions.length > 0 ? (
                            <ul className="divide-y divide-[#DCE3DF]">
                              {destSuggestions.map((s) => (
                                <li key={s.id}>
                                  <button
                                    type="button"
                                    onMouseDown={(e) => {
                                      e.preventDefault();
                                      setDestination(s.label);
                                      setDestLat(s.lat);
                                      setDestLng(s.lng);
                                      setDestHasTyped(false);
                                      setShowDestDrop(false);
                                    }}
                                    className="w-full text-start px-3.5 py-2.5 hover:bg-[#E7F0EC] transition-colors flex items-start justify-between gap-2"
                                  >
                                    <div className="min-w-0">
                                      <p className="text-xs font-semibold text-[#14201B]">{s.label}</p>
                                      {s.subtitle && <p className="text-[11px] text-[#52635B] truncate">{s.subtitle}</p>}
                                    </div>
                                    <MapPin className="w-3.5 h-3.5 text-[#C26E08] shrink-0 mt-0.5 opacity-60" />
                                  </button>
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <p className="px-3.5 py-3 text-xs text-[#52635B]">
                              {isUrdu
                                ? 'فہرست میں کوئی مماثل علاقہ نہیں ملا — آپ اپنا پتہ برقرار رکھ سکتے ہیں یا نقشے پر پن لگائیں۔'
                                : 'No matching locality found — keep typing your address or drop a pin on the map.'}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Always-visible Seating Group & Passenger Count (Mandatory for Group Trips) */}
                  <div className="rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] p-3.5 space-y-3">
                    <div className="grid grid-cols-3 gap-1.5">
                      {(['women', 'men', 'family'] as SeatingGroup[]).map((sg) => (
                        <button
                          key={sg}
                          type="button"
                          onClick={() => {
                            saveSeatingPreference(sg);
                            if (sg === 'family' && passengerCount < 2) {
                              setPassengerCount(2);
                            }
                          }}
                          className={`min-h-[40px] px-2 rounded-lg border text-xs font-semibold transition-colors ${
                            seatingGroup === sg
                              ? 'border-[#0E4D3A] bg-[#0E4D3A] text-white'
                              : 'border-[#DCE3DF] bg-white text-[#14201B] hover:bg-[#E7F0EC]'
                          }`}
                        >
                          {sg === 'family'
                            ? isUrdu
                              ? 'فیملی / گروپ'
                              : 'Group / Family'
                            : isUrdu
                              ? SEATING_LABELS[sg].ur
                              : sg === 'women'
                                ? 'Women'
                                : 'Men'}
                        </button>
                      ))}
                    </div>

                    {seatingGroup !== 'family' ? (
                      <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="Ride type">
                        {(['shared', 'private'] as RideType[]).map((rt) => (
                          <button
                            key={rt}
                            type="button"
                            role="radio"
                            aria-checked={(rideType === 'private' ? 'private' : 'shared') === rt}
                            onClick={() => saveRideTypePreference(rt)}
                            className={`min-h-[38px] px-2 rounded-lg border text-xs font-semibold transition-colors ${
                              (rideType === 'private' ? 'private' : 'shared') === rt
                                ? rt === 'private'
                                  ? 'border-[#9A5806] bg-[#9A5806] text-white'
                                  : 'border-[#0E4D3A] bg-[#E7F0EC] text-[#0E4D3A]'
                                : 'border-[#DCE3DF] bg-white text-[#14201B] hover:bg-[#F6F8F6]'
                            }`}
                          >
                            {rt === 'shared'
                              ? isUrdu
                                ? 'مشترکہ سیٹ (فی مسافر)'
                                : 'Shared Seat (/pax)'
                              : isUrdu
                                ? 'پرائیویٹ گاڑی (مکمل گاڑی)'
                                : 'Private Ride (vehicle)'}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <p className="text-[11px] font-semibold text-[#7C4A03] bg-[#FDF3E3] border border-[#F3D39B] rounded-lg px-2.5 py-1.5">
                        {isUrdu
                          ? 'فیملی / گروپ میں پوری گاڑی مخصوص ہوتی ہے (ایک کل کرایہ)۔'
                          : 'Group / Family automatically reserves one whole vehicle (single total fare).'}
                      </p>
                    )}

                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-[#14201B]">
                          {isUrdu ? 'مسافروں کی تعداد' : 'Number of Passengers'}
                          {seatingGroup === 'family' && <span className="text-[#C26E08]"> *</span>}
                        </p>
                        <p className="text-[11px] text-[#52635B]">
                          {seatingGroup === 'family'
                            ? isUrdu
                              ? `گروپ بکنگ (1 تا ${maxCapacity} مسافر، ڈرائیور الگ)`
                              : `One group party (1–${maxCapacity} riders, driver separate)`
                            : isUrdu
                              ? `1 تا ${maxCapacity} نشستیں منتخب کریں (ڈرائیور الگ)`
                              : `Choose exact seat count (1–${maxCapacity}, driver separate)`}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={passengerCount <= 1}
                          onClick={() => setPassengerCount((c) => Math.max(1, c - 1))}
                          aria-label="Decrease passengers"
                          className="w-10 h-10 rounded-lg border border-[#DCE3DF] bg-white text-lg font-bold text-[#14201B] hover:bg-[#E7F0EC] disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          −
                        </button>
                        <input
                          type="number"
                          min={1}
                          max={maxCapacity}
                          required
                          value={passengerCount}
                          onChange={(e) => {
                            const val = Math.max(1, Math.min(maxCapacity, Math.round(Number(e.target.value) || 1)));
                            setPassengerCount(val);
                          }}
                          aria-label="Passenger count"
                          className="w-14 h-10 rounded-lg border border-[#DCE3DF] bg-white text-center font-mono font-bold text-sm tabular-nums"
                        />
                        <button
                          type="button"
                          disabled={passengerCount >= maxCapacity}
                          onClick={() => setPassengerCount((c) => Math.min(maxCapacity, c + 1))}
                          aria-label="Increase passengers"
                          className="w-10 h-10 rounded-lg border border-[#DCE3DF] bg-white text-lg font-bold text-[#14201B] hover:bg-[#E7F0EC] disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          +
                        </button>
                      </div>
                    </div>

                    {passengerCount >= maxCapacity && (
                      <p className="text-[11px] font-semibold text-[#9A5806] bg-[#FDF3E3] border border-[#F3D39B] rounded-lg px-3 py-1.5">
                        {isUrdu
                          ? `زیادہ سے زیادہ گنجائش پوری ہو گئی ہے (${maxCapacity} مسافر نشستیں، ڈرائیور الگ)۔`
                          : `Maximum capacity reached (${maxCapacity} passenger seats; driver separate).`}
                      </p>
                    )}
                  </div>

                  {/* Distinct Fare Card: Shared (Women/Men) vs Group / Family */}
                  {fareSummary.isGroup && fareSummary.group ? (
                    <div className="rounded-xl border border-[#F3D39B] bg-[#FDF3E3]/75 p-4 space-y-2.5">
                      <div className="flex items-start justify-between gap-3">
                        <div className="space-y-0.5 min-w-0">
                          <p className="text-xs font-extrabold uppercase tracking-wide text-[#9A5806]">
                            {isUrdu ? 'گروپ / فیملی گاڑی کرایہ' : 'GROUP / FAMILY VEHICLE FARE'}
                          </p>
                          <p className="text-[11px] text-[#52635B] font-mono tabular-nums">
                            {loadingRoadDist
                              ? isUrdu
                                ? 'سڑک کا فاصلہ معلوم ہو رہا ہے...'
                                : 'Checking road distance...'
                              : `${isUrdu ? 'سڑک فاصلہ: ' : 'Road Distance: '}${roadDistResult?.isEstimate ? '~' : ''}${fareSummary.group.distanceKm} km · ~${fareSummary.group.estimatedDurationMin} min`}
                          </p>
                        </div>
                        <div className="text-end shrink-0">
                          <span className="font-mono text-2xl font-extrabold text-[#14201B] tabular-nums block leading-tight">
                            PKR {fareSummary.group.totalVehicleFare} {isUrdu ? 'کل' : 'TOTAL'}
                          </span>
                          <span className="text-[10px] font-semibold text-[#9A5806]">
                            {passengerCount} {isUrdu ? 'مسافر' : passengerCount === 1 ? 'Passenger' : 'Passengers'}
                          </span>
                        </div>
                      </div>

                      <div className="text-[11px] text-[#7C4A03] space-y-1 pt-2 border-t border-[#F3D39B]">
                        <p className="font-bold text-[#14201B]">
                          {isUrdu
                            ? `ادائیگی: کل PKR ${fareSummary.group.totalVehicleFare}، فی مسافر نہیں۔`
                            : `Payment: PKR ${fareSummary.group.totalVehicleFare} total, not PKR ${fareSummary.group.totalVehicleFare} per passenger.`}
                        </p>
                        <p>
                          {isUrdu
                            ? 'آپ کے گروپ کے لیے پوری ایک گاڑی مخصوص ہے۔'
                            : 'One vehicle reserved for your group.'}
                        </p>
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <span className={roadDistResult?.isEstimate ? 'text-[#9A5806] font-medium' : 'text-[#0E4D3A] font-medium'}>
                            {roadDistResult?.isEstimate
                              ? isUrdu
                                ? 'تخمینہ (سڑک ڈیٹا دستیاب نہیں)'
                                : 'Estimate — road distance unavailable'
                              : isUrdu
                                ? 'تصدیق شدہ سڑک فاصلہ (OSRM)'
                                : 'Verified road distance (OSRM)'}
                          </span>
                          <button
                            type="button"
                            onClick={() => setTab('calculator')}
                            className="text-[#0E4D3A] font-semibold hover:underline"
                          >
                            {isUrdu ? 'مکمل کرایہ چارٹ دیکھیں' : 'Open Fare Calculator'}
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : fareSummary.isPrivate && fareSummary.privateFare ? (
                    <div className="rounded-xl border border-[#F3D39B] bg-[#FDF3E3]/75 p-4 space-y-2.5">
                      <div className="flex items-start justify-between gap-3">
                        <div className="space-y-0.5 min-w-0">
                          <p className="text-xs font-extrabold uppercase tracking-wide text-[#9A5806]">
                            {isUrdu ? 'پرائیویٹ گاڑی کرایہ (مکمل گاڑی)' : 'OFFICIAL PRIVATE FARE (PER VEHICLE)'}
                          </p>
                          <p className="text-[11px] text-[#52635B] font-mono tabular-nums">
                            {loadingRoadDist
                              ? isUrdu
                                ? 'سڑک کا فاصلہ معلوم ہو رہا ہے...'
                                : 'Checking road distance...'
                              : `${isUrdu ? 'سڑک فاصلہ: ' : 'Road Distance: '}${roadDistResult?.isEstimate ? '~' : ''}${fareSummary.privateFare.distanceKm} km · ~${fareSummary.privateFare.estimatedDurationMin} min`}
                          </p>
                        </div>
                        <div className="text-end shrink-0">
                          <span className="font-mono text-2xl font-extrabold text-[#14201B] tabular-nums block leading-tight">
                            PKR {fareSummary.privateFare.totalVehicleFare} {isUrdu ? 'کل' : 'TOTAL'}
                          </span>
                          <span className="text-[10px] font-semibold text-[#9A5806]">
                            {passengerCount} {isUrdu ? 'مسافر · پوری گاڑی' : passengerCount === 1 ? 'pax · reserved vehicle' : 'pax · reserved vehicle'}
                          </span>
                        </div>
                      </div>

                      <div className="text-[11px] text-[#7C4A03] space-y-1 pt-2 border-t border-[#F3D39B]">
                        <p className="font-bold text-[#14201B]">
                          {isUrdu
                            ? `پرائیویٹ گاڑی: کل PKR ${fareSummary.privateFare.totalVehicleFare} (فی مسافر ضرب نہیں)۔`
                            : `Payment: PKR ${fareSummary.privateFare.totalVehicleFare} total vehicle fare — NOT multiplied by passengers.`}
                        </p>
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <span className={roadDistResult?.isEstimate ? 'text-[#9A5806] font-medium' : 'text-[#0E4D3A] font-medium'}>
                            {roadDistResult?.isEstimate
                              ? isUrdu
                                ? 'تخمینہ (سڑک ڈیٹا دستیاب نہیں)'
                                : 'Estimate — road distance unavailable'
                              : isUrdu
                                ? 'تصدیق شدہ سڑک فاصلہ (OSRM)'
                                : 'Verified road distance (OSRM)'}
                          </span>
                          <button
                            type="button"
                            onClick={() => setTab('calculator')}
                            className="text-[#0E4D3A] font-semibold hover:underline"
                          >
                            {isUrdu ? 'مکمل کرایہ چارٹ دیکھیں' : 'Open Fare Calculator'}
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-[#BBD3C8] bg-[#E7F0EC]/70 p-4 space-y-2.5">
                      <div className="flex items-start justify-between gap-3">
                        <div className="space-y-0.5 min-w-0">
                          <p className="text-xs font-extrabold uppercase tracking-wide text-[#0E4D3A]">
                            {isUrdu ? 'آفیشل اسمارٹ کرایہ (فی مسافر)' : 'OFFICIAL SMART FARE (PER PASSENGER)'}
                          </p>
                          <p className="text-[11px] text-[#52635B] font-mono tabular-nums">
                            {loadingRoadDist
                              ? isUrdu
                                ? 'سڑک کا فاصلہ معلوم ہو رہا ہے...'
                                : 'Checking road distance...'
                              : `${isUrdu ? 'سڑک فاصلہ: ' : 'Road Distance: '}${roadDistResult?.isEstimate ? '~' : ''}${smartFare.distanceKm} km · ~${smartFare.estimatedDurationMin} min`}
                          </p>
                        </div>
                        <div className="text-end shrink-0">
                          <span className="font-mono text-2xl font-extrabold text-[#0E4D3A] tabular-nums block leading-tight">
                            PKR {smartFare.finalFarePerPassenger}
                          </span>
                          <span className="text-[10px] font-medium text-[#52635B]">
                            {isUrdu ? '/ مسافر' : '/ passenger'}
                          </span>
                        </div>
                      </div>

                      <div className="text-[11px] text-[#52635B] space-y-1 pt-2 border-t border-[#BBD3C8]/70">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span>
                            {isUrdu
                              ? `پہلے ${smartFare.minDistanceKm} کلومیٹر: PKR ${smartFare.minFarePkr}`
                              : `First ${smartFare.minDistanceKm} km: PKR ${smartFare.minFarePkr}`}
                            {smartFare.extraKm > 0
                              ? ` + ${smartFare.extraKm} km × PKR ${smartFare.perKmRatePkr}`
                              : ''}
                          </span>
                          <span className="font-mono font-bold text-[#14201B] tabular-nums">
                            {passengerCount}{' '}
                            {isUrdu
                              ? `مسافر = کل PKR ${fareSummary.totalCollection}`
                              : `${passengerCount === 1 ? 'Passenger' : 'Passengers'} = PKR ${fareSummary.totalCollection} total`}
                          </span>
                        </div>
                        {smartFare.discountPercent > 0 && (
                          <p className="text-[#0E4D3A] font-semibold">
                            {smartFare.discountPercent}% {smartFare.discountLabel || (isUrdu ? 'رعایت' : 'discount')} applied
                          </p>
                        )}
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <span className={roadDistResult?.isEstimate ? 'text-[#9A5806] font-medium' : 'text-[#0E4D3A] font-medium'}>
                            {roadDistResult?.isEstimate
                              ? isUrdu
                                ? 'تخمینہ (سڑک ڈیٹا دستیاب نہیں)'
                                : 'Estimate — road distance unavailable'
                              : isUrdu
                                ? 'تصدیق شدہ سڑک فاصلہ (OSRM)'
                                : 'Verified road distance (OSRM)'}
                          </span>
                          <button
                            type="button"
                            onClick={() => setTab('calculator')}
                            className="text-[#0E4D3A] font-semibold hover:underline"
                          >
                            {isUrdu ? 'مکمل کرایہ چارٹ دیکھیں' : 'Open Fare Calculator'}
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Ride Now / Schedule Toggle */}
                  <div className="space-y-2">
                    <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#F6F8F6] rounded-xl border border-[#DCE3DF]">
                      <button
                        type="button"
                        onClick={switchToRideNow}
                        className={`min-h-[40px] rounded-lg text-xs font-semibold transition-colors ${
                          rideType !== 'scheduled'
                            ? 'bg-white text-[#0E4D3A] shadow-sm'
                            : 'text-[#52635B] hover:text-[#14201B]'
                        }`}
                      >
                        {isUrdu ? 'ابھی سواری' : 'Ride Now'}
                      </button>
                      <button
                        type="button"
                        onClick={switchToSchedule}
                        className={`min-h-[40px] rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                          rideType === 'scheduled'
                            ? 'bg-white text-[#0E4D3A] shadow-sm'
                            : 'text-[#52635B] hover:text-[#14201B]'
                        }`}
                      >
                        <Clock className="w-3.5 h-3.5" />
                        <span>{isUrdu ? 'بعد کے لیے شیڈول' : 'Schedule Ride'}</span>
                      </button>
                    </div>

                    {rideType === 'scheduled' && (
                      <div className="rounded-xl border border-[#BBD3C8] bg-[#E7F0EC]/60 p-3 space-y-2">
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={() => applySchedulePreset('plus1h')}
                            className="px-2.5 py-1.5 rounded-lg bg-white border border-[#DCE3DF] text-[11px] font-semibold text-[#0E4D3A] hover:bg-[#E7F0EC]"
                          >
                            {isUrdu ? '1 گھنٹہ بعد' : '+1 hour'}
                          </button>
                          <button
                            type="button"
                            onClick={() => applySchedulePreset('tomorrow8')}
                            className="px-2.5 py-1.5 rounded-lg bg-white border border-[#DCE3DF] text-[11px] font-semibold text-[#0E4D3A] hover:bg-[#E7F0EC]"
                          >
                            {isUrdu ? 'کل صبح 8 بجے' : 'Tomorrow 8 AM'}
                          </button>
                          <button
                            type="button"
                            onClick={() => applySchedulePreset('tomorrow17')}
                            className="px-2.5 py-1.5 rounded-lg bg-white border border-[#DCE3DF] text-[11px] font-semibold text-[#0E4D3A] hover:bg-[#E7F0EC]"
                          >
                            {isUrdu ? 'کل شام 5 بجے' : 'Tomorrow 5 PM'}
                          </button>
                        </div>
                        <input
                          type="datetime-local"
                          required
                          min={toLocalDateTimeInput(new Date())}
                          value={scheduledTime}
                          onChange={(e) => setScheduledTime(e.target.value)}
                          aria-label={copy.scheduledTime}
                          className="w-full min-h-[44px] rounded-xl border border-[#DCE3DF] bg-white px-3.5 text-sm font-mono tabular-nums"
                        />
                      </div>
                    )}
                  </div>

                  {/* Single-line Saved Defaults Summary + Toggle */}
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3.5 py-2.5 text-xs">
                    <span className="text-[#14201B] font-medium truncate">
                      <span className="tabular-nums">{passengerCount}</span>{' '}
                      {isUrdu ? 'سیٹ' : passengerCount === 1 ? 'seat' : 'seats'} ·{' '}
                      {isUrdu
                        ? SEATING_LABELS[seatingGroup].ur
                        : seatingGroup === 'women'
                          ? 'Women'
                          : seatingGroup === 'men'
                            ? 'Men'
                            : 'Family'}{' '}
                      ·{' '}
                      {isUrdu
                        ? RIDE_TYPE_LABELS[rideType].ur
                        : rideType === 'shared'
                          ? 'Shared'
                          : rideType === 'private'
                            ? 'Private'
                            : scheduledTime
                              ? formatScheduledTime(scheduledTime)
                              : 'Scheduled'}
                      {notes.trim() ? ' · +note' : ''}
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowRideOptions((v) => !v)}
                      className="text-[#0E4D3A] font-semibold whitespace-nowrap shrink-0 hover:underline"
                    >
                      {showRideOptions ? (isUrdu ? 'بند کریں' : 'Done') : isUrdu ? 'تبدیل کریں' : 'Change'}
                    </button>
                  </div>

                  {/* Expandable Ride Options (Hidden by default for 2-tap booking) */}
                  {showRideOptions && (
                    <div className="rounded-xl border border-[#DCE3DF] p-3.5 space-y-3 bg-white">
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                        <div className="sm:col-span-5 grid grid-cols-4 gap-1.5">
                          {[1, 2, 3, 4].map((n) => (
                            <button
                              key={n}
                              type="button"
                              onClick={() => setPassengerCount(n)}
                              className={`min-h-[42px] rounded-xl border text-sm font-bold tabular-nums transition-colors ${
                                passengerCount === n
                                  ? 'border-[#0E4D3A] bg-[#0E4D3A] text-white'
                                  : 'border-[#DCE3DF] bg-white text-[#14201B] hover:bg-[#F6F8F6]'
                              }`}
                            >
                              {n}
                            </button>
                          ))}
                        </div>
                        <div className="sm:col-span-7 grid grid-cols-3 gap-1.5">
                          {(['women', 'men', 'family'] as SeatingGroup[]).map((sg) => (
                            <button
                              key={sg}
                              type="button"
                              onClick={() => saveSeatingPreference(sg)}
                              className={`min-h-[42px] px-1.5 rounded-xl border text-xs font-semibold transition-colors ${
                                seatingGroup === sg
                                  ? 'border-[#0E4D3A] bg-[#E7F0EC] text-[#0E4D3A]'
                                  : 'border-[#DCE3DF] bg-white text-[#52635B] hover:bg-[#F6F8F6]'
                              }`}
                            >
                              {isUrdu ? SEATING_LABELS[sg].ur : sg === 'women' ? 'Women' : sg === 'men' ? 'Men' : 'Family'}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#F6F8F6] rounded-xl border border-[#DCE3DF]">
                        {(['shared', 'private'] as RideType[]).map((rt) => (
                          <button
                            key={rt}
                            type="button"
                            onClick={() => saveRideTypePreference(rt)}
                            className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors ${
                              rideType === rt
                                ? 'bg-white text-[#0E4D3A] shadow-sm'
                                : 'text-[#52635B] hover:text-[#14201B]'
                            }`}
                          >
                            {isUrdu ? RIDE_TYPE_LABELS[rt].ur : rt === 'shared' ? 'Shared Seat' : 'Private Ride'}
                          </button>
                        ))}
                      </div>

                      <select
                        value={preferredVehicleType}
                        onChange={(e) => setPreferredVehicleType(e.target.value as FareVehicleType)}
                        aria-label={isUrdu ? 'گاڑی کی قسم' : 'Vehicle type preference'}
                        className="w-full min-h-[42px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 text-xs"
                      >
                        <option value="any">{isUrdu ? 'کوئی بھی دستیاب گاڑی' : 'Any Available Vehicle'}</option>
                        <option value="bike">{isUrdu ? 'بائیک (Bike)' : 'Bike'}</option>
                        <option value="car">{isUrdu ? 'کار (Car)' : 'Car'}</option>
                        <option value="auto_rickshaw">{isUrdu ? 'رکشہ (Rickshaw)' : 'Rickshaw'}</option>
                      </select>

                      <input
                        type="text"
                        maxLength={500}
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        placeholder={isUrdu ? 'قریبی نشانی یا نوٹ (اختیاری)' : 'Landmark or note (optional)'}
                        className="w-full min-h-[42px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3.5 text-sm"
                      />
                    </div>
                  )}

                  {/* Required Passenger Live GPS */}
                  <div
                    className={`rounded-xl border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs ${
                      liveGpsStatus === 'ready' && liveGpsFix
                        ? 'bg-[#E7F0EC]/70 border-[#BBD3C8] text-[#0E4D3A]'
                        : 'bg-[#FDF3E3] border-[#F3D39B] text-[#7C4A03]'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Navigation
                        className={`w-4 h-4 shrink-0 ${
                          liveGpsStatus === 'requesting' ? 'animate-pulse' : ''
                        }`}
                      />
                      <span className="font-semibold">
                        {liveGpsStatus === 'ready' && liveGpsFix
                          ? isUrdu
                            ? `لائیو لوکیشن فعال ہے (±${liveGpsFix.accuracy}m)`
                            : `Live location ready (±${liveGpsFix.accuracy}m)`
                          : liveGpsStatus === 'requesting'
                            ? isUrdu
                              ? 'لائیو لوکیشن حاصل کی جا رہی ہے...'
                              : 'Getting your live GPS location...'
                            : isUrdu
                              ? 'سواری بک کرنے کے لیے لائیو لوکیشن ضروری ہے'
                              : 'Live location is required to book a ride'}
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={liveGpsStatus === 'requesting'}
                      onClick={() => captureLiveGps(false)}
                      className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold shrink-0 disabled:opacity-50 ${
                        liveGpsStatus === 'ready' && liveGpsFix
                          ? 'bg-white border border-[#BBD3C8] text-[#0E4D3A]'
                          : 'bg-[#0E4D3A] text-white'
                      }`}
                    >
                      {liveGpsStatus === 'ready' && liveGpsFix
                        ? isUrdu
                          ? 'تازہ کریں'
                          : 'Refresh GPS'
                        : isUrdu
                          ? 'لوکیشن آن کریں'
                          : 'Enable Live Location'}
                    </button>
                    {liveGpsMessage && (
                      <p className="w-full text-[11px] text-[#991B1B]">{liveGpsMessage}</p>
                    )}
                  </div>

                  <button
                    type="submit"
                    disabled={submitting || activeRoutes.length === 0}
                    className="w-full min-h-[54px] rounded-xl bg-[#0E4D3A] text-white text-sm font-semibold hover:bg-[#0B3E2F] disabled:opacity-50 transition-colors flex items-center justify-center gap-2 px-4"
                  >
                    <span>
                      {submitting
                        ? copy.submitting
                        : rideType === 'scheduled'
                          ? isUrdu
                            ? 'سواری شیڈول کریں'
                            : 'Schedule Ride'
                          : isUrdu
                            ? 'سواری طلب کریں'
                            : 'Request Ride'}
                    </span>
                    {!submitting && (
                      <span className="font-mono text-xs text-white/90 tabular-nums">
                        · PKR {effectiveOfferedFare} {fareSummary.isReservedVehicle ? (isUrdu ? 'کل' : 'total') : isUrdu ? '/مسافر' : '/pax'}
                      </span>
                    )}
                  </button>

                  <div className="flex items-center justify-between gap-2 text-[11px] text-[#52635B] pt-0.5">
                    <span className="truncate">
                      {isUrdu
                        ? 'علیحدہ نشستیں · ڈرائیورز کے نقشے پر فوراً نظر آئے گی'
                        : 'Separate seating · Shown live on all active drivers’ maps'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowMobileMap((v) => !v)}
                      className="lg:hidden text-[#0E4D3A] font-semibold inline-flex items-center gap-1 shrink-0"
                    >
                      <MapPin className="w-3.5 h-3.5" />
                      <span>{showMobileMap ? (isUrdu ? 'نقشہ بند' : 'Hide map') : isUrdu ? 'نقشہ' : 'Map'}</span>
                    </button>
                  </div>
                </form>

                {/* Route Preview (Always visible on desktop, toggled on mobile) */}
                <div className={`lg:col-span-5 space-y-4 ${showMobileMap ? 'block' : 'hidden lg:block'}`}>
                  <div className="bg-white border border-[#DCE3DF] rounded-2xl p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-bold text-[#14201B] inline-flex items-center gap-1.5">
                        <MapPin className="w-4 h-4 text-[#0E4D3A]" />
                        <span>{isUrdu ? 'روٹ کا نقشہ' : 'Route Preview'}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setTab('assistant')}
                        className="text-xs font-semibold text-[#0E4D3A] hover:underline"
                      >
                        {isUrdu ? 'اردو اسسٹنٹ' : 'Urdu Assistant'}
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setPinMode((m) => (m === 'pickup' ? null : 'pickup'))}
                        className={`min-h-[34px] px-3 rounded-lg border text-xs font-semibold transition-colors ${
                          pinMode === 'pickup'
                            ? 'bg-[#0E4D3A] text-white border-[#0E4D3A]'
                            : 'bg-[#F6F8F6] text-[#14201B] border-[#DCE3DF] hover:bg-[#E7F0EC]'
                        }`}
                      >
                        {isUrdu ? 'نقشے پر پک اپ (P)' : 'Drop Pickup Pin (P)'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setPinMode((m) => (m === 'dest' ? null : 'dest'))}
                        className={`min-h-[34px] px-3 rounded-lg border text-xs font-semibold transition-colors ${
                          pinMode === 'dest'
                            ? 'bg-[#C26E08] text-white border-[#C26E08]'
                            : 'bg-[#F6F8F6] text-[#14201B] border-[#DCE3DF] hover:bg-[#FDF3E3]'
                        }`}
                      >
                        {isUrdu ? 'نقشے پر منزل (D)' : 'Drop Dropoff Pin (D)'}
                      </button>
                      {pinMode && (
                        <button
                          type="button"
                          onClick={() => setPinMode(null)}
                          className="min-h-[34px] px-2.5 rounded-lg text-xs text-[#52635B] hover:text-[#14201B]"
                        >
                          {isUrdu ? 'منسوخ' : 'Cancel'}
                        </button>
                      )}
                    </div>
                    {pinMode && (
                      <p className="text-[11px] font-medium text-[#0E4D3A]">
                        {pinMode === 'pickup'
                          ? isUrdu
                            ? 'پک اپ پن لگانے کے لیے نقشے پر کہیں بھی ٹیپ کریں۔'
                            : 'Tap anywhere on the map to place your pickup pin.'
                          : isUrdu
                            ? 'منزل کا پن لگانے کے لیے نقشے پر کہیں بھی ٹیپ کریں۔'
                            : 'Tap anywhere on the map to place your dropoff pin.'}
                      </p>
                    )}
                    <RideMap
                      pickupLat={pickupLat}
                      pickupLng={pickupLng}
                      pickupLabel={pickupLocation}
                      destLat={destLat}
                      destLng={destLng}
                      destLabel={destination}
                      roadRoute={roadDistResult}
                      onRetryRoute={() => setRoadRetryToken((n) => n + 1)}
                      heightClass="h-72 lg:h-80"
                      language={language}
                      interactivePick={Boolean(pinMode)}
                      onMapClick={handleMapPinDrop}
                      draggablePins
                      onPickupDragEnd={(lat, lng) => void applyPickupCoord(lat, lng)}
                      onDestDragEnd={(lat, lng) => void applyDestCoord(lat, lng)}
                      showDistance
                    />
                  </div>
                </div>
              </div>
            )}

        {/* GROUP RIDES & INVITATIONS TAB */}
        {tab === 'groups' && (
          <GroupRidesPanel
            uid={uid}
            userName={profile?.fullName || fullName || 'Passenger'}
            userPhone={contact?.phone || phone || ''}
            language={language}
            routes={activeRoutes}
            platformSettings={platformSettings}
            isFrozen={Boolean(profile?.isFrozen)}
            initialGroupCode={initialGroupCode}
            onClearInitialGroupCode={onClearInitialGroupCode}
            onBookingCreated={(msg) => {
              setSuccessBanner(msg);
              setTab('rides');
            }}
          />
        )}

        {/* PASSENGER FARE CALCULATOR TAB */}
        {tab === 'calculator' && (
          <PassengerFareCalculator
            language={language}
            platformSettings={platformSettings}
            onBookRoute={(
              p: CoverageLocality,
              d: CoverageLocality,
              mode: SeatingGroup,
              count: number,
              chosenRideType: RideType,
            ) => {
              setPickupLocation(isUrdu ? p.nameUr : p.name);
              setPickupLat(p.lat);
              setPickupLng(p.lng);
              setDestination(isUrdu ? d.nameUr : d.name);
              setDestLat(d.lat);
              setDestLng(d.lng);
              setSeatingGroup(mode);
              saveSeatingPreference(mode);
              saveRideTypePreference(mode === 'family' ? 'private' : chosenRideType);
              setPassengerCount(Math.max(1, Math.min(maxCapacity, count)));
              setTab('book');
            }}
          />
        )}

        {/* AI ASSISTANT TAB */}
        {tab === 'assistant' && (
          <div className="max-w-3xl mx-auto">
            <AiAssistantPanel
              language={language}
              routes={activeRoutes}
              currentDraft={{
                pickupLocation,
                destination,
                passengerCount,
                seatingGroup,
                rideType,
                scheduledTime,
                notes,
              }}
              onApplyDraft={handleApplyAiDraft}
            />
          </div>
        )}

        {/* MY RIDES & HISTORY TAB */}
        {tab === 'rides' && (
          <div className="space-y-6">
            <div className="flex items-center justify-between gap-4">
              <h1 className="text-2xl font-bold text-[#14201B]">{copy.myRides}</h1>
              <button
                type="button"
                onClick={() => setTab('book')}
                className="min-h-[42px] px-4 rounded-xl bg-[#0E4D3A] text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <PlusCircle className="w-4 h-4" />
                <span>{copy.bookRide}</span>
              </button>
            </div>

            {loadingBookings ? (
              <div className="bg-white border border-[#DCE3DF] rounded-2xl p-6 text-sm text-[#52635B]">
                {isUrdu ? 'سواریاں لوڈ ہو رہی ہیں...' : 'Loading your rides...'}
              </div>
            ) : bookings.length === 0 ? (
              <div className="bg-white border border-[#DCE3DF] rounded-2xl p-8 text-center space-y-3">
                <p className="text-sm text-[#52635B]">{copy.noBookings}</p>
                <button
                  type="button"
                  onClick={() => setTab('book')}
                  className="min-h-[44px] px-5 rounded-xl bg-[#0E4D3A] text-white text-sm font-semibold"
                >
                  {copy.bookRide}
                </button>
              </div>
            ) : (
              <>
                {activeBookings.length > 0 && (
                  <div className="space-y-4">
                    <h2 className="text-sm font-semibold text-[#52635B]">
                      {isUrdu ? 'جاری اور زیرِ غور درخواستیں' : 'Active Requests'}
                    </h2>
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                      {activeBookings.map((b) => (
                        <div key={b.id} className="bg-white border border-[#DCE3DF] rounded-2xl p-5 space-y-4">
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <p className="text-base font-bold text-[#14201B]">
                                {b.pickupLocation} → {b.destination}
                              </p>
                              <p className="text-xs text-[#52635B] mt-0.5 tabular-nums">
                                {b.passengerCount} pax · {isUrdu ? SEATING_LABELS[b.seatingGroup].ur : SEATING_LABELS[b.seatingGroup].en} · {isUrdu ? RIDE_TYPE_LABELS[b.rideType].ur : RIDE_TYPE_LABELS[b.rideType].en}
                              </p>
                            </div>
                            <BookingStatusText status={b.bookingStatus} language={language} />
                          </div>

                          <div className="text-xs text-[#52635B] flex flex-wrap gap-x-4 gap-y-1 border-t border-[#DCE3DF] pt-3">
                            <span className="font-mono tabular-nums">
                              {b.finalFare > 0
                                ? isUrdu
                                  ? 'حتمی کرایہ: '
                                  : 'Final fare: '
                                : isUrdu
                                  ? 'آپ کی پیشکش: '
                                  : 'Your offer: '}
                              <strong className="text-[#14201B]">
                                {b.finalFare > 0
                                  ? `PKR ${b.finalFare}${isReservedVehicleBooking(b) ? (isUrdu ? ' کل (گاڑی مخصوص)' : ' total (vehicle reserved)') : isUrdu ? ' / مسافر' : ' / pax'}`
                                  : b.suggestedFare > 0
                                    ? `PKR ${b.suggestedFare}${isReservedVehicleBooking(b) ? (isUrdu ? ' کل (گاڑی مخصوص)' : ' total (vehicle reserved)') : isUrdu ? ' / مسافر' : ' / pax'}`
                                    : isUrdu
                                      ? 'زیرِ غور'
                                      : 'Pending'}
                              </strong>
                            </span>
                            {!isReservedVehicleBooking(b) && b.passengerCount > 1 && (b.finalFare > 0 || b.suggestedFare > 0) && (
                              <span className="font-mono font-semibold text-[#0E4D3A] tabular-nums">
                                ({b.passengerCount} pax = PKR {(b.finalFare || b.suggestedFare) * b.passengerCount})
                              </span>
                            )}
                            {b.distanceKm && b.distanceKm > 0 ? (
                              <span className="font-mono tabular-nums">~{b.distanceKm} km</span>
                            ) : null}
                            {b.assignedDriverName && (
                              <span>
                                {isUrdu ? 'ڈرائیور:' : 'Driver:'}{' '}
                                <strong className="text-[#14201B]">
                                  {b.assignedDriverName} ({b.assignedVehicleReg})
                                </strong>
                              </span>
                            )}
                            {b.scheduledTime && (
                              <span className="inline-flex items-center gap-1 font-semibold text-[#0E4D3A]">
                                <Clock className="w-3.5 h-3.5" />
                                {formatScheduledTime(b.scheduledTime)}
                              </span>
                            )}
                            <span>{formatDateTime(b.createdAt)}</span>
                          </div>

                          {b.adminNote && (
                            <p className="text-xs text-[#7C4A03] bg-[#FDF3E3] rounded-xl px-3 py-2">
                              {isUrdu ? 'ایڈمن پیغام: ' : 'Admin note: '}
                              {b.adminNote}
                            </p>
                          )}

                          {/* Passenger Missing Info Action */}
                          {b.bookingStatus === 'COLLECTING_DETAILS' && (
                            <button
                              type="button"
                              onClick={() => {
                                setDetailsBooking(b);
                                setDetailsNote(b.notes);
                              }}
                              className="w-full min-h-[44px] rounded-xl bg-[#C26E08] text-white text-sm font-semibold"
                            >
                              {isUrdu ? 'مطلوبہ معلومات درج کریں' : 'Provide Requested Details'}
                            </button>
                          )}

                          {/* Live Driver Offers & Counter-Offers */}
                          <PassengerOffersList
                            booking={b}
                            language={language}
                            onAccepted={(msg) => setSuccessBanner(msg)}
                            onError={(msg) => setErrorBanner(msg)}
                          />

                          {/* Fare Acceptance Action */}
                          {b.bookingStatus === 'WAITING_FOR_CUSTOMER_FARE_ACCEPTANCE' && (
                            <div className="rounded-xl bg-[#FDF3E3] border border-[#F3D39B] p-4 space-y-3">
                              <p className="text-sm font-semibold text-[#14201B]">
                                {isUrdu
                                  ? `منظور شدہ حتمی کرایہ PKR ${b.finalFare} ہے۔ کیا آپ متفق ہیں؟`
                                  : `Admin approved final fare of PKR ${b.finalFare}. Accept to confirm your ride.`}
                              </p>
                              <div className="grid grid-cols-2 gap-2.5">
                                <button
                                  type="button"
                                  onClick={() => handleFareDecision(b, true)}
                                  className="min-h-[44px] rounded-xl bg-[#0E4D3A] text-white text-sm font-semibold"
                                >
                                  {copy.acceptFare}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleFareDecision(b, false)}
                                  className="min-h-[44px] rounded-xl border border-[#DCE3DF] bg-white text-[#991B1B] text-sm font-semibold"
                                >
                                  {copy.rejectFare}
                                </button>
                              </div>
                            </div>
                          )}

                          {TRACKING_ACTIVE_STATUSES.includes(b.bookingStatus) && (() => {
                            const isStarted = b.bookingStatus === 'IN_PROGRESS';
                            const isSharingMine = paxGpsBookingId === b.id && !paxGpsError;
                            const hasDriverLoc =
                              Boolean(driverLoc) &&
                              driverLoc?.bookingId === b.id &&
                              driverLoc.sharingActive;
                            const driverLocMs = hasDriverLoc && driverLoc ? toMillis(driverLoc.updatedAt) : 0;
                            const isDriverStale = Boolean(driverLocMs && Date.now() - driverLocMs > 120_000);
                            return (
                              <div className="space-y-1.5">
                                {isStarted ? (
                                  <div className="rounded-xl border border-[#7DBAA0] bg-[#E7F0EC] p-3 flex flex-wrap items-center justify-between gap-2">
                                    <div className="space-y-0.5 min-w-0">
                                      <span className="text-xs font-bold inline-flex items-center gap-1.5 text-[#0E4D3A]">
                                        <Navigation className="w-4 h-4 shrink-0" />
                                        <span>
                                          {isUrdu
                                            ? 'سواری شروع ہو گئی — لائیو ٹریکنگ فعال ہے'
                                            : 'Ride Started — Live tracking active'}
                                        </span>
                                      </span>
                                      <p className="text-[11px] text-[#284C3F] tabular-nums">
                                        {b.startedAt
                                          ? `${isUrdu ? 'شروع:' : 'Started:'} ${formatDateTime(b.startedAt)} · `
                                          : ''}
                                        {hasDriverLoc && driverLoc
                                          ? `${isUrdu ? 'ڈرائیور GPS:' : 'Driver GPS:'} ${formatTimeAgo(driverLoc.updatedAt, isUrdu)}${
                                              driverLoc.accuracy > 0 ? ` (±${Math.round(driverLoc.accuracy)}m)` : ''
                                            }${isDriverStale ? (isUrdu ? ' (پرانی)' : ' (stale)') : ''}`
                                          : isUrdu
                                            ? 'ڈرائیور کے لائیو GPS سگنل کا انتظار ہے...'
                                            : 'Waiting for driver live GPS signal...'}
                                      </p>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => setMapBooking(b)}
                                      className="min-h-[38px] px-3.5 rounded-xl bg-[#0E4D3A] text-white text-xs font-semibold shrink-0"
                                    >
                                      {isUrdu ? 'لائیو نقشہ کھولیں' : 'Open Live Map'}
                                    </button>
                                  </div>
                                ) : (
                                  <div
                                    className={`rounded-xl border p-3 flex flex-wrap items-center justify-between gap-2 ${
                                      isSharingMine
                                        ? 'bg-[#E7F0EC]/70 border-[#BBD3C8]'
                                        : 'bg-[#FDF3E3] border-[#F3D39B]'
                                    }`}
                                  >
                                    <div className="space-y-0.5 min-w-0">
                                      <span
                                        className={`text-xs font-semibold inline-flex items-center gap-1.5 ${
                                          isSharingMine ? 'text-[#0E4D3A]' : 'text-[#7C4A03]'
                                        }`}
                                      >
                                        <Navigation className="w-4 h-4 shrink-0" />
                                        <span>
                                          {isUrdu
                                            ? 'سواری تصدیق شدہ — ڈرائیور کے شروع کرنے کا انتظار ہے'
                                            : 'Ride Confirmed — waiting for driver to start'}
                                        </span>
                                      </span>
                                      <p className="text-[11px] text-[#52635B]">
                                        {isSharingMine
                                          ? isUrdu
                                            ? 'آپ کی پک اپ لوکیشن ڈرائیور کے ساتھ شیئر ہو رہی ہے'
                                            : 'Your pickup GPS location is actively shared with your driver'
                                          : isUrdu
                                            ? 'براہِ کرم پک اپ کے لیے GPS آن کریں'
                                            : 'Enable GPS so your driver can see your pickup location'}
                                      </p>
                                    </div>
                                    {!isSharingMine && (
                                      <button
                                        type="button"
                                        onClick={() => startPassengerGps(b)}
                                        className="min-h-[38px] px-3.5 rounded-xl bg-[#0E4D3A] text-white text-xs font-semibold"
                                      >
                                        {isUrdu ? 'لائیو لوکیشن آن کریں' : 'Enable Live Location'}
                                      </button>
                                    )}
                                  </div>
                                )}
                                {isStarted && !isSharingMine && (
                                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#F3D39B] bg-[#FDF3E3] px-2.5 py-1.5 text-[11px] text-[#7C4A03]">
                                    <span>
                                      {isUrdu
                                        ? 'اپنی لائیو لوکیشن بھی آن کریں تاکہ ڈرائیور آسانی سے پہچان سکے۔'
                                        : 'Enable your GPS too if you want your driver to see your live pin.'}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => startPassengerGps(b)}
                                      className="font-semibold underline"
                                    >
                                      {isUrdu ? 'آن کریں' : 'Enable'}
                                    </button>
                                  </div>
                                )}
                                {paxGpsError && (
                                  <p className="text-[11px] text-[#991B1B]">{paxGpsError}</p>
                                )}
                              </div>
                            );
                          })()}

                          <div className="flex flex-wrap gap-2 pt-1">
                            {CHAT_OPEN_STATUSES.includes(b.bookingStatus) && (() => {
                              const unreadChat = notifications.filter(
                                (n) => !n.isRead && n.notificationType === 'chat_message' && n.bookingId === b.id,
                              ).length;
                              return (
                                <button
                                  type="button"
                                  onClick={() => {
                                    notifications
                                      .filter((n) => !n.isRead && n.notificationType === 'chat_message' && n.bookingId === b.id)
                                      .forEach((n) => void markNotificationRead(n.id));
                                    setChatBooking(b);
                                  }}
                                  className="min-h-[42px] px-4 rounded-xl bg-[#E7F0EC] text-[#0E4D3A] text-xs font-semibold inline-flex items-center gap-1.5"
                                >
                                  <MessageSquare className="w-4 h-4" />
                                  <span>{copy.openChat}</span>
                                  {unreadChat > 0 && (
                                    <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#C26E08] text-white text-[10px] font-bold inline-flex items-center justify-center tabular-nums">
                                      {unreadChat}
                                    </span>
                                  )}
                                </button>
                              );
                            })()}
                            <button
                              type="button"
                              onClick={() => setMapBooking(b)}
                              className="min-h-[42px] px-4 rounded-xl border border-[#DCE3DF] bg-white text-[#14201B] text-xs font-semibold inline-flex items-center gap-1.5"
                            >
                              <MapPin className="w-4 h-4 text-[#0E4D3A]" />
                              <span>{copy.viewMap}</span>
                            </button>
                            {CANCELLABLE_STATUSES.includes(b.bookingStatus) && (
                              <button
                                type="button"
                                onClick={() => handleCancel(b)}
                                className="min-h-[42px] px-4 rounded-xl border border-[#FECACA] text-[#991B1B] text-xs font-semibold"
                              >
                                {copy.cancelRide}
                              </button>
                            )}
                            {b.driverId && (
                              <button
                                type="button"
                                onClick={() => setRateReportModal({ booking: b, mode: 'report' })}
                                className="min-h-[42px] px-4 rounded-xl border border-[#FECACA] bg-white text-[#991B1B] text-xs font-semibold inline-flex items-center gap-1.5"
                              >
                                <Flag className="w-3.5 h-3.5" />
                                <span>{isUrdu ? 'شکایت' : 'Report'}</span>
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {historyBookings.length > 0 && (
                  <div className="space-y-3 pt-4 border-t border-[#DCE3DF]">
                    <h2 className="text-sm font-semibold text-[#52635B]">
                      {isUrdu ? 'سابقہ سواریاں' : 'Booking History'}
                    </h2>
                    <div className="bg-white border border-[#DCE3DF] rounded-2xl divide-y divide-[#DCE3DF]">
                      {historyBookings.map((b) => {
                        const existingRating = ratings.find((r) => r.bookingId === b.id);
                        const existingReport = reports.find((r) => r.bookingId === b.id);
                        return (
                          <div key={b.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-[#14201B]">
                                {b.pickupLocation} → {b.destination}
                              </p>
                              <p className="text-xs text-[#52635B] tabular-nums">
                                {formatDateTime(b.createdAt)} · {b.finalFare > 0 ? `PKR ${calculateBookingCollection(b)}${isReservedVehicleBooking(b) ? (isUrdu ? ' (کل گاڑی)' : ' (total vehicle)') : ''}` : '—'}
                                {b.assignedDriverName ? ` · ${b.assignedDriverName}` : ''}
                              </p>
                              {b.bookingStatus === 'COMPLETED' && (
                                <p
                                  className={`text-[11px] mt-0.5 font-medium ${
                                    b.paymentStatus === 'paid' ? 'text-[#0E4D3A]' : 'text-[#9A5806]'
                                  }`}
                                >
                                  {b.paymentStatus === 'paid'
                                    ? isUrdu
                                      ? `رسید: PKR ${b.paidAmount || calculateBookingCollection(b)} نقد ادا شدہ`
                                      : `Receipt: Paid PKR ${b.paidAmount || calculateBookingCollection(b)} (Cash)`
                                    : isUrdu
                                      ? 'ادائیگی کی تصدیق باقی ہے'
                                      : 'Cash payment awaiting driver confirmation'}
                                </p>
                              )}
                              {existingReport && (
                                <p className="text-[11px] text-[#991B1B] mt-0.5 font-medium">
                                  {isUrdu ? 'شکایت: ' : 'Report: '}
                                  {isUrdu
                                    ? REPORT_STATUS_LABELS[existingReport.status].ur
                                    : REPORT_STATUS_LABELS[existingReport.status].en}
                                </p>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-2.5">
                              <BookingStatusText status={b.bookingStatus} language={language} />
                              {b.bookingStatus === 'COMPLETED' && b.driverId && (
                                existingRating ? (
                                  <span className="text-xs font-semibold text-[#9A5806] inline-flex items-center gap-1 tabular-nums">
                                    <Star className="w-3.5 h-3.5 fill-[#C26E08] text-[#C26E08]" />
                                    {existingRating.rating}/5
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setRateReportModal({ booking: b, mode: 'rate' })}
                                    className="min-h-[34px] px-3 rounded-lg bg-[#FDF3E3] text-[#9A5806] text-xs font-semibold inline-flex items-center gap-1"
                                  >
                                    <Star className="w-3.5 h-3.5" />
                                    <span>{isUrdu ? 'ریٹ کریں' : 'Rate'}</span>
                                  </button>
                                )
                              )}
                              {b.driverId && (
                                <button
                                  type="button"
                                  onClick={() => setRateReportModal({ booking: b, mode: 'report' })}
                                  className="min-h-[34px] px-3 rounded-lg border border-[#FECACA] text-[#991B1B] text-xs font-semibold inline-flex items-center gap-1"
                                >
                                  <Flag className="w-3.5 h-3.5" />
                                  <span>{isUrdu ? 'شکایت' : 'Report'}</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setChatBooking(b)}
                                className="text-xs font-semibold text-[#0E4D3A] underline"
                              >
                                {isUrdu ? 'چیٹ ریکارڈ' : 'Chat log'}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* PROFILE TAB */}
        {tab === 'profile' && (
          <div className="max-w-xl bg-white border border-[#DCE3DF] rounded-2xl p-6 space-y-5">
            <h1 className="text-2xl font-bold text-[#14201B]">{copy.profile}</h1>
            <form onSubmit={handleSaveProfile} className="space-y-4">
              <div>
                <label className="block text-sm font-semibold text-[#14201B] mb-1.5">{copy.fullName}</label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full min-h-[46px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-[#14201B] mb-1.5">{copy.phone}</label>
                <input
                  type="tel"
                  maxLength={32}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full min-h-[46px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3.5 text-sm font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-[#14201B] mb-1.5 inline-flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-[#0E4D3A]" />
                  <span>{isUrdu ? 'ترجیحی سیٹنگ گروپ' : 'Default Seating Group'}</span>
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(['women', 'men', 'family'] as SeatingGroup[]).map((sg) => (
                    <button
                      key={sg}
                      type="button"
                      onClick={() => saveSeatingPreference(sg)}
                      className={`min-h-[44px] px-2 rounded-xl border text-xs font-semibold transition-colors ${
                        seatingGroup === sg
                          ? 'border-[#0E4D3A] bg-[#0E4D3A] text-white'
                          : 'border-[#DCE3DF] bg-white text-[#14201B] hover:bg-[#F6F8F6]'
                      }`}
                    >
                      {isUrdu ? SEATING_LABELS[sg].ur : SEATING_LABELS[sg].en}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="block text-sm font-semibold text-[#14201B] mb-1.5">
                  {isUrdu ? 'ترجیحی سواری' : 'Default Ride Type'}
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {(['shared', 'private'] as RideType[]).map((rt) => (
                    <button
                      key={rt}
                      type="button"
                      onClick={() => saveRideTypePreference(rt)}
                      className={`min-h-[44px] px-2 rounded-xl border text-xs font-semibold transition-colors ${
                        rideType === rt
                          ? 'border-[#0E4D3A] bg-[#E7F0EC] text-[#0E4D3A]'
                          : 'border-[#DCE3DF] bg-white text-[#14201B] hover:bg-[#F6F8F6]'
                      }`}
                    >
                      {isUrdu ? RIDE_TYPE_LABELS[rt].ur : rt === 'shared' ? 'Shared Seat' : 'Private Ride'}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="block text-sm font-semibold text-[#14201B] mb-1.5">Email</label>
                <p className="text-sm text-[#52635B]">{email}</p>
              </div>
              <button
                type="submit"
                disabled={savingProfile}
                className="min-h-[46px] px-6 rounded-xl bg-[#0E4D3A] text-white text-sm font-semibold"
              >
                {savingProfile ? '...' : copy.saveProfile}
              </button>
            </form>

            <div className="pt-4 border-t border-[#DCE3DF] flex flex-wrap items-center gap-3">
              <PWAInstallButton language={language} />
              {permission !== 'granted' && permission !== 'unsupported' && (
                <button
                  type="button"
                  onClick={() => void enableAlerts()}
                  className="min-h-[40px] px-4 rounded-xl bg-[#FDF3E3] border border-[#F3D39B] text-[#9A5806] text-xs font-semibold inline-flex items-center gap-2"
                >
                  <Bell className="w-4 h-4" />
                  <span>{isUrdu ? 'فون الارٹس آن کریں' : 'Enable Alerts'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={onOpenQr}
                className="min-h-[40px] px-4 rounded-xl border border-[#DCE3DF] text-xs font-semibold inline-flex items-center gap-2"
              >
                <QrCode className="w-4 h-4 text-[#0E4D3A]" />
                <span>{copy.qrShare}</span>
              </button>
              <button
                type="button"
                onClick={onSignOut}
                className="min-h-[40px] px-4 rounded-xl border border-[#FECACA] text-[#991B1B] text-xs font-semibold inline-flex items-center gap-2"
              >
                <LogOut className="w-4 h-4" />
                <span>{copy.signOut}</span>
              </button>
            </div>
          </div>
        )}
          </>
        )}
      </main>

      {/* Mobile Bottom Tab Bar */}
      {hasCompletedProfile && (
        <nav className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-[#DCE3DF] grid grid-cols-6 h-16 pb-safe">
          {(
            [
              ['book', copy.bookRide, PlusCircle],
              ['groups', isUrdu ? 'گروپ' : 'Groups', Users],
              ['calculator', isUrdu ? 'کرایہ' : 'Fare', Calculator],
              ['assistant', isUrdu ? 'اسسٹنٹ' : 'AI', MessageSquare],
              ['rides', copy.myRides, Clock],
              ['profile', copy.profile, User],
            ] as [Tab, string, React.ComponentType<{ className?: string }>][]
          ).map(([key, label, Icon]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold ${
                tab === key ? 'text-[#0E4D3A]' : 'text-[#52635B]'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="truncate max-w-[60px]">{label}</span>
            </button>
          ))}
        </nav>
      )}

      {/* Chat Modal */}
      {chatBooking && (
        <RideChatModal
          booking={chatBooking}
          currentUid={uid}
          currentName={fullName || 'Passenger'}
          currentRole="passenger"
          language={language}
          onClose={() => setChatBooking(null)}
        />
      )}

      {/* Live Map Modal */}
      {liveMapBooking && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-2xl bg-white border border-[#DCE3DF] rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-[#14201B]">
                  {liveMapBooking.bookingStatus === 'IN_PROGRESS'
                    ? isUrdu
                      ? 'سواری شروع ہو گئی — لائیو ٹریکنگ'
                      : 'Ride Started — Live Tracking'
                    : copy.viewMap}
                </h3>
                <p className="text-xs text-[#52635B]">
                  {liveMapBooking.pickupLocation} → {liveMapBooking.destination}
                  {liveMapBooking.startedAt
                    ? ` · ${isUrdu ? 'شروع:' : 'Started:'} ${formatDateTime(liveMapBooking.startedAt)}`
                    : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMapBooking(null)}
                aria-label="Close map"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-[#F6F8F6]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {TRACKING_ACTIVE_STATUSES.includes(liveMapBooking.bookingStatus) && (
              <p
                className={`text-xs font-medium ${
                  liveMapBooking.bookingStatus === 'IN_PROGRESS'
                    ? 'text-[#0E4D3A]'
                    : paxLoc?.sharingActive
                      ? 'text-[#0E4D3A]'
                      : 'text-[#7C4A03]'
                }`}
              >
                {liveMapBooking.bookingStatus === 'IN_PROGRESS'
                  ? isUrdu
                    ? 'سواری جاری ہے — ڈرائیور (R) اور آپ (U) کی لائیو لوکیشن نقشے پر اپ ڈیٹ ہو رہی ہے۔'
                    : 'Ride Started — Live tracking active. Driver (R) moves smoothly on the map as GPS updates arrive.'
                  : paxLoc?.sharingActive
                    ? isUrdu
                      ? 'سواری تصدیق شدہ — ڈرائیور کے شروع کرنے کا انتظار ہے۔ آپ کی لوکیشن (U) شیئر ہو رہی ہے۔'
                      : 'Ride Confirmed — waiting for driver to start. Your live location (U) is shared.'
                    : isUrdu
                      ? 'لائیو لوکیشن لازمی ہے — براہِ کرم GPS آن کریں۔'
                      : 'Live location is required — waiting for GPS signal.'}
              </p>
            )}
            <RideMap
              pickupLat={liveMapBooking.pickupLat}
              pickupLng={liveMapBooking.pickupLng}
              pickupLabel={liveMapBooking.pickupLocation}
              destLat={liveMapBooking.destLat}
              destLng={liveMapBooking.destLng}
              destLabel={liveMapBooking.destination}
              driverLocation={driverLoc?.bookingId === liveMapBooking.id ? driverLoc : null}
              passengerLocation={paxLoc?.bookingId === liveMapBooking.id ? paxLoc : null}
              heightClass="h-80"
              language={language}
            />
          </div>
        </div>
      )}

      {/* Provide Missing Details Modal */}
      {detailsBooking && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleResubmitDetails} className="w-full max-w-md bg-white border border-[#DCE3DF] rounded-2xl p-5 space-y-4">
            <h3 className="text-lg font-bold text-[#14201B]">
              {isUrdu ? 'مطلوبہ معلومات مکمل کریں' : 'Provide Missing Ride Details'}
            </h3>
            {detailsBooking.adminNote && (
              <p className="text-xs bg-[#FDF3E3] rounded-xl p-3 text-[#7C4A03]">{detailsBooking.adminNote}</p>
            )}
            <textarea
              rows={3}
              required
              maxLength={500}
              value={detailsNote}
              onChange={(e) => setDetailsNote(e.target.value)}
              placeholder={isUrdu ? 'مکمل پتہ یا مطلوبہ وضاحت لکھیں...' : 'Add exact landmark, timing, or requested details...'}
              className="w-full rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] p-3 text-sm"
            />
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setDetailsBooking(null)}
                className="min-h-[44px] rounded-xl border border-[#DCE3DF] text-sm font-semibold"
              >
                {isUrdu ? 'بند کریں' : 'Cancel'}
              </button>
              <button
                type="submit"
                className="min-h-[44px] rounded-xl bg-[#0E4D3A] text-white text-sm font-semibold"
              >
                {isUrdu ? 'بھیجیں' : 'Resubmit'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Rate / Report Driver Modal */}
      {rateReportModal && (
        <RateReportModal
          booking={rateReportModal.booking}
          initialMode={rateReportModal.mode}
          existingRating={ratings.find((r) => r.bookingId === rateReportModal.booking.id)}
          passengerId={uid}
          passengerName={profile?.fullName || fullName || 'Passenger'}
          language={language}
          onClose={() => setRateReportModal(null)}
          onSubmitted={(msg) => setSuccessBanner(msg)}
        />
      )}
    </div>
  );
};
