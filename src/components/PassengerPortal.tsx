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
  ChevronDown,
  ChevronUp,
  Loader2,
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
  formatLocationTypeLabel,
  getLocalPlaceSuggestions,
  reverseGeocodePointDetailed,
  searchPlacesDetailed,
  setCustomLocalitiesForSearch,
  setLocalPlacesForSearch,
  type AiQueryUnderstanding,
  type PlaceSource,
  type PlaceSuggestion,
} from '../lib/geocoding';
import type { LocalPlaceRecord } from '../lib/localPlaces';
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
  subscribeLocalities,
  subscribeLocalPlaces,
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
  CustomLocalityRecord,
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

function renderHighlightedMatch(
  text: string,
  query: string,
  correctedQuery?: string,
): React.ReactNode {
  const combined = `${query} ${correctedQuery || ''}`.trim();
  if (!combined || combined.length < 2) return text;
  const escapedTokens = Array.from(
    new Set(
      combined
        .split(/\s+/)
        .map((t) => t.trim())
        .filter((t) => t.length >= 2)
        .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
    ),
  );
  if (escapedTokens.length === 0) return text;
  const regex = new RegExp(`(${escapedTokens.join('|')})`, 'gi');
  const parts = text.split(regex);
  return parts.map((part, idx) =>
    idx % 2 === 1 ? (
      <mark key={idx} className="cw-mark">
        {part}
      </mark>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    ),
  );
}

function getPlaceSourceLabel(source: PlaceSource, isUrdu: boolean): string {
  switch (source) {
    case 'landmark':
    case 'locality':
      return isUrdu ? 'کاروان' : 'CARwaan';
    case 'photon':
      return 'Photon';
    case 'nominatim':
    case 'osm':
      return 'OSM';
    default:
      return 'Map';
  }
}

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
  const [showFareDetails, setShowFareDetails] = useState(false);
  const [mobileSheetExpanded, setMobileSheetExpanded] = useState(true);
  const [mapFocusPoint, setMapFocusPoint] = useState<{
    lat: number;
    lng: number;
    zoom?: number;
    token: number;
  } | null>(null);
  const [pinMode, setPinMode] = useState<'pickup' | 'dest' | null>(null);
  const [pickupSuggestions, setPickupSuggestions] = useState<PlaceSuggestion[]>([]);
  const [destSuggestions, setDestSuggestions] = useState<PlaceSuggestion[]>([]);
  const [searchingPickup, setSearchingPickup] = useState(false);
  const [searchingDest, setSearchingDest] = useState(false);
  const [pickupSearchError, setPickupSearchError] = useState(false);
  const [destSearchError, setDestSearchError] = useState(false);
  const [pickupAiIntent, setPickupAiIntent] = useState<AiQueryUnderstanding | undefined>(undefined);
  const [destAiIntent, setDestAiIntent] = useState<AiQueryUnderstanding | undefined>(undefined);
  const [pickupAmbiguous, setPickupAmbiguous] = useState(false);
  const [destAmbiguous, setDestAmbiguous] = useState(false);
  const [pickupFallbackStage, setPickupFallbackStage] = useState<string>('none');
  const [destFallbackStage, setDestFallbackStage] = useState<string>('none');
  const [pickupSelectionState, setPickupSelectionState] = useState<{
    label: string;
    source: PlaceSource;
    confirmed: boolean;
  } | null>(null);
  const [destSelectionState, setDestSelectionState] = useState<{
    label: string;
    source: PlaceSource;
    confirmed: boolean;
  } | null>(null);
  const [pickupReverseNote, setPickupReverseNote] = useState('');
  const [destReverseNote, setDestReverseNote] = useState('');
  const [customLocalities, setCustomLocalities] = useState<CustomLocalityRecord[]>([]);
  const [localPlaces, setLocalPlaces] = useState<LocalPlaceRecord[]>([]);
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
  const [liveGpsErrorKind, setLiveGpsErrorKind] = useState<'none' | 'denied' | 'unavailable'>('none');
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
    const u4 = subscribeLocalities(setCustomLocalities, () => {
      // Non-blocking fallback: built-in verified localities remain available
    });
    const u5 = subscribeLocalPlaces(setLocalPlaces, () => {
      // Non-blocking fallback: built-in verified localities remain available
    });
    return () => {
      u1();
      u2();
      u3();
      u4();
      u5();
    };
  }, [uid]);

  const customCoverageLocalities = useMemo<CoverageLocality[]>(() => {
    return customLocalities
      .filter(
        (l) =>
          l.isActive !== false &&
          (l.verificationStatus === 'verified_osm' ||
            l.verificationStatus === 'verified_google_ref') &&
          !/paradise\s*city/i.test(l.name),
      )
      .map((l) => ({
        id: l.id,
        name: l.name,
        nameUr: l.nameUr || l.name,
        zone: l.zone || 'custom',
        phase: 1,
        lat: l.lat,
        lng: l.lng,
        approx: l.isApprox,
        altNames: l.altNames || [],
        romanUrduVariants: l.romanUrduNames || [],
        locationType: l.locationType || 'neighbourhood',
        adminArea: l.address || undefined,
        city: l.city || 'Nowshera',
        tehsil: l.tehsil || 'Nowshera',
        district: l.district || 'Nowshera',
        isActive: l.isActive !== false,
        isCustom: true,
        verificationStatus: l.verificationStatus || 'verified_google_ref',
        verificationSource: l.verificationSource || 'Admin-verified locality',
        lastVerifiedDate: l.lastVerifiedDate || '',
        auditNote: l.auditNote,
      }));
  }, [customLocalities]);

  useEffect(() => {
    setCustomLocalitiesForSearch(customCoverageLocalities);
  }, [customCoverageLocalities]);

  useEffect(() => {
    setLocalPlacesForSearch(localPlaces);
  }, [localPlaces]);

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

  // Smart location search: CARwaan verified DB -> Groq query understanding -> Photon / Nominatim fallback
  useEffect(() => {
    if (!showPickupDrop || !pickupHasTyped || pickupLocation.trim().length < 2) {
      setSearchingPickup(false);
      setPickupSearchError(false);
      setPickupAiIntent(undefined);
      setPickupAmbiguous(false);
      setPickupFallbackStage('none');
      return;
    }
    const controller = new AbortController();
    let cancelled = false;
    setSearchingPickup(true);
    setPickupSearchError(false);
    const t = window.setTimeout(() => {
      void searchPlacesDetailed(pickupLocation, isUrdu, {
        signal: controller.signal,
        extraLocalities: customCoverageLocalities,
      })
        .then((res) => {
          if (!cancelled) {
            setPickupSuggestions(res.results);
            setPickupSearchError(res.providerFailed);
            setPickupAiIntent(res.ai);
            setPickupAmbiguous(Boolean(res.ambiguous));
            setPickupFallbackStage(res.fallbackStage || 'none');
            setSearchingPickup(false);
          }
        })
        .catch((err) => {
          if (err instanceof DOMException && err.name === 'AbortError') return;
          if (!cancelled) {
            setPickupSearchError(true);
            setPickupAiIntent(undefined);
            setPickupAmbiguous(false);
            setPickupFallbackStage('none');
            setSearchingPickup(false);
          }
        });
    }, 380);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
      controller.abort();
    };
  }, [pickupLocation, showPickupDrop, pickupHasTyped, isUrdu, customCoverageLocalities]);

  useEffect(() => {
    if (!showDestDrop || !destHasTyped || destination.trim().length < 2) {
      setSearchingDest(false);
      setDestSearchError(false);
      setDestAiIntent(undefined);
      setDestAmbiguous(false);
      setDestFallbackStage('none');
      return;
    }
    const controller = new AbortController();
    let cancelled = false;
    setSearchingDest(true);
    setDestSearchError(false);
    const t = window.setTimeout(() => {
      void searchPlacesDetailed(destination, isUrdu, {
        signal: controller.signal,
        extraLocalities: customCoverageLocalities,
      })
        .then((res) => {
          if (!cancelled) {
            setDestSuggestions(res.results);
            setDestSearchError(res.providerFailed);
            setDestAiIntent(res.ai);
            setDestAmbiguous(Boolean(res.ambiguous));
            setDestFallbackStage(res.fallbackStage || 'none');
            setSearchingDest(false);
          }
        })
        .catch((err) => {
          if (err instanceof DOMException && err.name === 'AbortError') return;
          if (!cancelled) {
            setDestSearchError(true);
            setDestAiIntent(undefined);
            setDestAmbiguous(false);
            setDestFallbackStage('none');
            setSearchingDest(false);
          }
        });
    }, 380);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
      controller.abort();
    };
  }, [destination, showDestDrop, destHasTyped, isUrdu, customCoverageLocalities]);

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
      setLiveGpsErrorKind('unavailable');
      setLiveGpsMessage(
        isUrdu
          ? 'اس ڈیوائس پر لوکیشن دستیاب نہیں ہے۔'
          : 'Unable to determine location.',
      );
      return;
    }
    setLiveGpsStatus('requesting');
    setLiveGpsErrorKind('none');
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
        setLiveGpsErrorKind('none');
        setLiveGpsMessage('');
        try {
          if (alsoSetPickup) {
            await applyPickupCoord(fix.lat, fix.lng);
            setMapFocusPoint({ lat: fix.lat, lng: fix.lng, zoom: 15, token: Date.now() });
          }
        } finally {
          if (alsoSetPickup) setLocatingGps(false);
        }
      },
      (err) => {
        if (alsoSetPickup) setLocatingGps(false);
        setLiveGpsStatus('error');
        const denied = err.code === err.PERMISSION_DENIED;
        setLiveGpsErrorKind(denied ? 'denied' : 'unavailable');
        const msg = denied
          ? isUrdu
            ? 'سواری بک کرنے کے لیے لوکیشن کی اجازت دینا ضروری ہے۔'
            : 'Location permission is required to book a ride.'
          : isUrdu
            ? 'آپ کی لوکیشن معلوم نہیں ہو سکی۔ براہِ کرم دوبارہ کوشش کریں۔'
            : 'Unable to determine your location. Please try again.';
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
    const res = await reverseGeocodePointDetailed(lat, lng, isUrdu);
    setPickupLocation(res.label);
    if (res.source === 'coordinates') {
      setPickupReverseNote(
        isUrdu
          ? 'قریبی نام دستیاب نہیں — درست نقاط محفوظ ہو گئے'
          : 'No named locality found — exact pin coordinates saved',
      );
    } else {
      setPickupReverseNote(res.subtitle ? `${isUrdu ? 'پک اپ:' : 'Pickup:'} ${res.subtitle}` : '');
    }
  };

  const applyDestCoord = async (lat: number, lng: number) => {
    setDestLat(lat);
    setDestLng(lng);
    const res = await reverseGeocodePointDetailed(lat, lng, isUrdu);
    setDestination(res.label);
    if (res.source === 'coordinates') {
      setDestReverseNote(
        isUrdu
          ? 'قریبی نام دستیاب نہیں — درست نقاط محفوظ ہو گئے'
          : 'No named locality found — exact pin coordinates saved',
      );
    } else {
      setDestReverseNote(res.subtitle ? `${isUrdu ? 'منزل:' : 'Dropoff:'} ${res.subtitle}` : '');
    }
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

  const handleSelectLocalityPickup = (loc: CoverageLocality) => {
    setPickupLocation(isUrdu ? loc.nameUr : loc.name);
    setPickupLat(loc.lat);
    setPickupLng(loc.lng);
    setPickupReverseNote('');
    setShowPickupDrop(false);
    setMapFocusPoint({ lat: loc.lat, lng: loc.lng, zoom: 15, token: Date.now() });
  };

  const handleSelectLocalityDest = (loc: CoverageLocality) => {
    setDestination(isUrdu ? loc.nameUr : loc.name);
    setDestLat(loc.lat);
    setDestLng(loc.lng);
    setDestReverseNote('');
    setShowDestDrop(false);
    setMapFocusPoint({ lat: loc.lat, lng: loc.lng, zoom: 15, token: Date.now() });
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
            {/* MAP-FIRST CONSUMER BOOKING EXPERIENCE */}
            {tab === 'book' && (
              <div className="flex flex-col lg:grid lg:grid-cols-12 lg:gap-6 items-start">
                {/* PRIMARY INTERACTIVE MAP (Top hero on mobile, wide sticky panel on desktop) */}
                <div className="w-full lg:col-span-7 lg:order-2 lg:sticky lg:top-20">
                  <div className="-mx-4 sm:mx-0">
                    <RideMap
                      pickupLat={pickupLat}
                      pickupLng={pickupLng}
                      pickupLabel={pickupLocation}
                      destLat={destLat}
                      destLng={destLng}
                      destLabel={destination}
                      roadRoute={roadDistResult}
                      onRetryRoute={() => setRoadRetryToken((n) => n + 1)}
                      heightClass={
                        mobileSheetExpanded
                          ? 'h-[40vh] min-h-[250px] sm:h-[46vh] lg:h-[calc(100vh-12rem)] lg:min-h-[540px] lg:max-h-[760px]'
                          : 'h-[62vh] min-h-[380px] lg:h-[calc(100vh-12rem)] lg:min-h-[540px] lg:max-h-[760px]'
                      }
                      language={language}
                      interactivePick={Boolean(pinMode)}
                      onMapClick={handleMapPinDrop}
                      draggablePins
                      onPickupDragEnd={(lat, lng) => void applyPickupCoord(lat, lng)}
                      onDestDragEnd={(lat, lng) => void applyDestCoord(lat, lng)}
                      onSelectLocalityPickup={handleSelectLocalityPickup}
                      onSelectLocalityDest={handleSelectLocalityDest}
                      focusPoint={mapFocusPoint}
                      showDistance
                      showLocalityLabels
                      extraLocalities={customCoverageLocalities}
                      compactMode
                    />
                  </div>
                </div>

                {/* CLEAN BOOKING SHEET (Collapsible bottom sheet on mobile, crisp side panel on desktop) */}
                <form
                  onSubmit={handleSubmitBooking}
                  className="w-full lg:col-span-5 lg:order-1 -mt-4 sm:mt-3 lg:mt-0 relative z-10 bg-white border border-[#DCE3DF] rounded-t-3xl sm:rounded-2xl shadow-lg lg:shadow-sm px-4 sm:px-5 pt-2.5 sm:pt-5 pb-5 space-y-4"
                >
                  {/* Mobile Sheet Handle / Collapse Toggle */}
                  <div className="lg:hidden flex flex-col items-center">
                    <button
                      type="button"
                      onClick={() => setMobileSheetExpanded((v) => !v)}
                      aria-label={mobileSheetExpanded ? 'Collapse booking panel' : 'Expand booking panel'}
                      className="w-full flex flex-col items-center gap-1 py-1 text-[#52635B]"
                    >
                      <span className="w-10 h-1 rounded-full bg-[#DCE3DF]" />
                      <span className="text-[11px] font-semibold text-[#0E4D3A] inline-flex items-center gap-1">
                        {mobileSheetExpanded ? (
                          <>
                            <ChevronDown className="w-3.5 h-3.5" />
                            <span>{isUrdu ? 'پورا نقشہ دیکھیں' : 'View full map'}</span>
                          </>
                        ) : (
                          <>
                            <ChevronUp className="w-3.5 h-3.5" />
                            <span>{isUrdu ? 'بکنگ فارم کھولیں' : 'Edit ride details'}</span>
                          </>
                        )}
                      </span>
                    </button>
                  </div>

                  {/* Sheet Header */}
                  <div className="flex items-center justify-between gap-2">
                    <h1 className="text-lg sm:text-xl font-bold text-[#14201B] tracking-tight">
                      {isUrdu ? 'کہاں جانا ہے؟' : 'Where are you going?'}
                    </h1>
                    {!mobileSheetExpanded && (
                      <span className="lg:hidden font-mono text-sm font-bold text-[#0E4D3A] tabular-nums">
                        PKR {fareSummary.isReservedVehicle ? effectiveOfferedFare : fareSummary.totalCollection}
                      </span>
                    )}
                  </div>

                  {activeRoutes.length === 0 && (
                    <div className="rounded-xl bg-[#FDF3E3] border border-[#F3D39B] px-3.5 py-2.5 text-xs text-[#7C4A03]">
                      {isUrdu
                        ? 'ابھی کوئی روٹ فعال نہیں ہے۔ ایڈمن سے روٹ آن کرنے کو کہیں۔'
                        : 'No active route is available right now.'}
                    </div>
                  )}

                  {/* Collapsed Mobile Peek Summary */}
                  {!mobileSheetExpanded && (
                    <div className="lg:hidden space-y-3">
                      <button
                        type="button"
                        onClick={() => setMobileSheetExpanded(true)}
                        className="w-full text-start rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3.5 py-2.5 flex items-center justify-between gap-2"
                      >
                        <span className="text-xs font-semibold text-[#14201B] truncate">
                          {pickupLocation || (isUrdu ? 'پک اپ' : 'Pickup')} → {destination || (isUrdu ? 'منزل' : 'Destination')}
                        </span>
                        <span className="text-[11px] font-semibold text-[#0E4D3A] shrink-0">
                          {isUrdu ? 'تبدیل' : 'Edit'}
                        </span>
                      </button>
                      <button
                        type="submit"
                        disabled={submitting || activeRoutes.length === 0}
                        className="w-full min-h-[50px] rounded-xl bg-[#0E4D3A] text-white text-sm font-semibold hover:bg-[#0B3E2F] disabled:opacity-50 transition-colors flex items-center justify-center gap-2 px-4"
                      >
                        <span>
                          {submitting
                            ? copy.submitting
                            : rideType === 'scheduled'
                              ? isUrdu
                                ? 'سواری شیڈول کریں'
                                : 'Schedule Ride'
                              : isUrdu
                                ? 'سواری تلاش کریں'
                                : 'Find a Ride'}
                        </span>
                      </button>
                    </div>
                  )}

                  {/* Full Booking Controls (always shown on desktop, expanded on mobile) */}
                  <div className={mobileSheetExpanded ? 'space-y-4' : 'hidden lg:block lg:space-y-4'}>
                    {/* Two Clean Location Fields: Pickup & Destination */}
                    <div className="relative rounded-2xl border border-[#DCE3DF] bg-[#F6F8F6] p-2.5 space-y-1.5">
                      {/* Pickup */}
                      <div className="relative flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full bg-[#0E4D3A] shrink-0 ms-1.5" aria-hidden="true" />
                        <input
                          type="text"
                          required
                          maxLength={200}
                          autoComplete="off"
                          value={pickupLocation}
                          onFocus={() => {
                            setPickupHasTyped(false);
                            setPickupSuggestions(getLocalPlaceSuggestions('', isUrdu, customCoverageLocalities));
                            setShowPickupDrop(true);
                          }}
                          onBlur={() => window.setTimeout(() => setShowPickupDrop(false), 180)}
                          onKeyDown={(e) => {
                            if (e.key === 'Escape') setShowPickupDrop(false);
                          }}
                          onChange={(e) => {
                            const val = e.target.value;
                            setPickupLocation(val);
                            setPickupReverseNote('');
                            setPickupHasTyped(true);
                            setPickupSuggestions(getLocalPlaceSuggestions(val, isUrdu, customCoverageLocalities));
                            setShowPickupDrop(true);
                            const match = findLocalPlaceByLabel(val);
                            if (match) {
                              setPickupLat(match.lat);
                              setPickupLng(match.lng);
                              setMapFocusPoint({ lat: match.lat, lng: match.lng, zoom: 15, token: Date.now() });
                            }
                          }}
                          placeholder={isUrdu ? 'پک اپ کی جگہ' : 'Pickup location'}
                          aria-label={copy.pickup}
                          className="flex-1 min-h-[44px] rounded-xl bg-white border border-transparent focus:border-[#0E4D3A] px-3 text-sm text-[#14201B] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={handleUseMyGpsForPickup}
                          disabled={locatingGps}
                          title={isUrdu ? 'میری موجودہ لوکیشن' : 'Use current location'}
                          aria-label="Use current location for pickup"
                          className="w-10 h-10 flex items-center justify-center rounded-xl bg-white border border-[#DCE3DF] hover:bg-[#E7F0EC] text-[#0E4D3A] shrink-0"
                        >
                          <Navigation className={`w-4 h-4 ${locatingGps ? 'animate-pulse' : ''}`} />
                        </button>
                      </div>

                      {showPickupDrop && (
                        <div className="absolute z-30 left-2 right-2 top-[54px] bg-white border border-[#DCE3DF] rounded-xl shadow-xl max-h-72 overflow-y-auto">
                          {searchingPickup && (
                            <div className="flex items-center gap-2 px-3.5 py-2 border-b border-[#DCE3DF] text-[11px] font-medium text-[#52635B]">
                              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0E4D3A]" />
                              <span>{isUrdu ? 'مقامات تلاش کیے جا رہے ہیں...' : 'Searching verified places & map...'}</span>
                            </div>
                          )}
                          {pickupAiIntent &&
                            pickupAiIntent.correctedQuery &&
                            pickupAiIntent.correctedQuery.toLowerCase() !== pickupLocation.trim().toLowerCase() && (
                              <div className="px-3.5 py-1.5 border-b border-[#DCE3DF] bg-[#F1F6F3] text-[11px] text-[#0E4D3A] flex flex-wrap items-center justify-between gap-1">
                                <span>
                                  {isUrdu ? 'تلاش سمجھی گئی: ' : 'Showing matches for '}
                                  <strong className="font-semibold">{pickupAiIntent.correctedQuery}</strong>
                                </span>
                                <span className="text-[10px] text-[#52635B]">
                                  {pickupAiIntent.provider === 'groq'
                                    ? isUrdu
                                      ? 'اسمارٹ تلاش'
                                      : 'Smart query match'
                                    : isUrdu
                                      ? 'املا اصلاح'
                                      : 'Spelling adjusted'}
                                </span>
                              </div>
                            )}
                          {pickupAmbiguous && pickupSuggestions.length > 1 && (
                            <div className="px-3.5 py-1.5 border-b border-[#DCE3DF] bg-[#FFFBEB] text-[10.5px] text-[#9A5506]">
                              {isUrdu
                                ? 'ایک سے زیادہ ملتے جلتے مقامات ملے — نیچے شہر/محلہ دیکھ کر منتخب کریں۔'
                                : 'Multiple similar places found — check locality and city before selecting.'}
                            </div>
                          )}
                          {pickupSuggestions.length > 0 ? (() => {
                            const verifiedItems = pickupSuggestions.filter(
                              (s) => s.source === 'locality' || s.source === 'landmark',
                            );
                            const externalItems = pickupSuggestions.filter(
                              (s) => s.source !== 'locality' && s.source !== 'landmark' && !s.uncertain,
                            );
                            const uncertainItems = pickupSuggestions.filter(
                              (s) => s.source !== 'locality' && s.source !== 'landmark' && Boolean(s.uncertain),
                            );
                            const isBroadFallback =
                              pickupFallbackStage === 'core_term' ||
                              pickupFallbackStage === 'broader_category' ||
                              pickupFallbackStage === 'parent_locality';
                            const renderPickupRow = (s: PlaceSuggestion) => {
                              const typeLabel = formatLocationTypeLabel(s.locationType, isUrdu);
                              const secondaryText =
                                s.subtitle || [s.city, s.district].filter(Boolean).join(', ');
                              const addressLine = s.fullAddress && s.fullAddress !== s.label ? s.fullAddress : secondaryText;
                              return (
                                <li key={s.id}>
                                  <button
                                    type="button"
                                    onMouseDown={(e) => {
                                      e.preventDefault();
                                      setPickupLocation(s.label);
                                      setPickupLat(s.lat);
                                      setPickupLng(s.lng);
                                      setPickupReverseNote(
                                        addressLine
                                          ? `${s.uncertain ? (isUrdu ? 'قریبی تجویز (پن چیک کریں):' : 'Nearby match (verify pin):') : (isUrdu ? 'منتخب:' : 'Selected:')} ${addressLine}`
                                          : '',
                                      );
                                      setPickupSelectionState({
                                        label: s.label,
                                        source: s.source,
                                        confirmed: !s.uncertain && (s.source === 'locality' || s.source === 'landmark'),
                                      });
                                      setMapFocusPoint({
                                        lat: s.lat,
                                        lng: s.lng,
                                        zoom: ['road', 'chowk', 'market', 'mosque', 'education', 'hospital', 'landmark'].includes(s.locationType || '') ? 16 : 15,
                                        token: Date.now(),
                                      });
                                      setPickupHasTyped(false);
                                      setShowPickupDrop(false);
                                    }}
                                    className="w-full text-start px-3.5 py-2.5 hover:bg-[#E7F0EC] transition-colors flex items-center justify-between gap-2"
                                  >
                                    <div className="min-w-0 flex-1">
                                      <p className="text-xs font-semibold text-[#14201B] truncate">
                                        {renderHighlightedMatch(
                                          s.label,
                                          pickupHasTyped ? pickupLocation : '',
                                          pickupHasTyped ? pickupAiIntent?.correctedQuery : '',
                                        )}
                                      </p>
                                      {addressLine && (
                                        <p className="text-[11px] text-[#52635B] truncate">
                                          {renderHighlightedMatch(
                                            addressLine,
                                            pickupHasTyped ? pickupLocation : '',
                                            pickupHasTyped ? pickupAiIntent?.correctedQuery : '',
                                          )}
                                        </p>
                                      )}
                                    </div>
                                    <span className="shrink-0 inline-flex items-center gap-1.5">
                                      {s.localPlaceStatus === 'FIELD_VERIFIED' && (
                                        <span className="text-[9.5px] font-bold px-1.5 py-0.5 rounded border bg-[#E7F0EC] text-[#0E4D3A] border-[#BBD3C8]">
                                          {isUrdu ? 'فیلڈ تصدیق شدہ' : 'Field Verified'}
                                        </span>
                                      )}
                                      {typeLabel && (
                                        <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-[#E7F0EC] text-[#0E4D3A]">
                                          {typeLabel}
                                        </span>
                                      )}
                                      <span className="text-[10px] font-mono uppercase tracking-tight text-[#52635B]">
                                        {getPlaceSourceLabel(s.source, isUrdu)}
                                      </span>
                                      <MapPin className="w-3.5 h-3.5 text-[#0E4D3A] opacity-70" />
                                    </span>
                                  </button>
                                </li>
                              );
                            };
                            return (
                              <div>
                                {verifiedItems.length > 0 && (
                                  <div>
                                    <div className="px-3.5 py-1.5 text-[10px] font-bold uppercase tracking-wide text-[#0E4D3A] bg-[#E7F0EC] border-b border-[#DCE3DF]">
                                      {isUrdu ? 'تصدیق شدہ مقامات' : 'Verified Localities'}
                                    </div>
                                    <ul className="divide-y divide-[#DCE3DF]">
                                      {verifiedItems.map(renderPickupRow)}
                                    </ul>
                                  </div>
                                )}
                                {externalItems.length > 0 && (
                                  <div>
                                    <div className="px-3.5 py-1.5 text-[10px] font-bold uppercase tracking-wide text-[#9A5506] bg-[#FEF3C7] border-y border-[#DCE3DF]">
                                      {isUrdu ? 'بیرونی نقشہ تجاویز — پن چیک کریں' : 'Map Suggestions — Verify Pin'}
                                    </div>
                                    <ul className="divide-y divide-[#DCE3DF]">
                                      {externalItems.map(renderPickupRow)}
                                    </ul>
                                  </div>
                                )}
                                {uncertainItems.length > 0 && (
                                  <div>
                                    <div className="px-3.5 py-1.5 text-[10px] font-bold uppercase tracking-wide text-[#9A5506] bg-[#FFFBEB] border-y border-[#DCE3DF] flex items-center justify-between gap-2">
                                      <span>
                                        {isUrdu
                                          ? 'قریبی متعلقہ مقامات (غیر یقینی — پن چیک کریں)'
                                          : isBroadFallback
                                            ? 'No exact match — Nearby Related Places (Verify Pin)'
                                            : 'Uncertain Match — Verify Pin'}
                                      </span>
                                      <button
                                        type="button"
                                        onMouseDown={(e) => {
                                          e.preventDefault();
                                          setPinMode('pickup');
                                          setShowPickupDrop(false);
                                        }}
                                        className="normal-case font-semibold text-[#0E4D3A] hover:underline whitespace-nowrap"
                                      >
                                        {isUrdu ? 'پن لگائیں' : 'Drop pin'}
                                      </button>
                                    </div>
                                    <ul className="divide-y divide-[#DCE3DF]">
                                      {uncertainItems.map(renderPickupRow)}
                                    </ul>
                                  </div>
                                )}
                              </div>
                            );
                          })() : !searchingPickup ? (
                            <div className="px-3.5 py-3 space-y-2">
                              <p className="text-xs text-[#52635B]">
                                {pickupSearchError
                                  ? isUrdu
                                    ? 'تلاش کی سروس عارضی طور پر دستیاب نہیں۔ نقشے پر پن لگائیں۔'
                                    : 'Location search is temporarily unavailable. Please drop a pin on the map.'
                                  : isUrdu
                                    ? 'کوئی درست مقام نہیں ملا — دوسری املا لکھیں یا نقشے پر پن لگائیں۔'
                                    : 'No reliable match found — try another spelling or place a pin on the map.'}
                              </p>
                              <button
                                type="button"
                                onMouseDown={(e) => {
                                  e.preventDefault();
                                  setPinMode('pickup');
                                  setShowPickupDrop(false);
                                }}
                                className="text-[11px] font-semibold text-[#0E4D3A] hover:underline inline-flex items-center gap-1"
                              >
                                <MapPin className="w-3.5 h-3.5" />
                                <span>{isUrdu ? 'نقشے پر پک اپ منتخب کریں' : 'Pick pickup on map'}</span>
                              </button>
                            </div>
                          ) : null}
                          {pickupSearchError && pickupSuggestions.length > 0 && (
                            <p className="px-3.5 py-1.5 border-t border-[#DCE3DF] text-[10.5px] text-[#9A5806]">
                              {isUrdu
                                ? 'آن لائن نقشہ تلاش دستیاب نہیں — کاروان کے تصدیق شدہ مقامات دکھائے گئے ہیں۔'
                                : 'Online search unavailable — showing verified CARwaan localities.'}
                            </p>
                          )}
                        </div>
                      )}

                      {/* Destination */}
                      <div className="relative flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-sm bg-[#C26E08] shrink-0 ms-1.5" aria-hidden="true" />
                        <input
                          type="text"
                          required
                          maxLength={200}
                          autoComplete="off"
                          value={destination}
                          onFocus={() => {
                            setDestHasTyped(false);
                            setDestSuggestions(getLocalPlaceSuggestions('', isUrdu, customCoverageLocalities));
                            setShowDestDrop(true);
                          }}
                          onBlur={() => window.setTimeout(() => setShowDestDrop(false), 180)}
                          onKeyDown={(e) => {
                            if (e.key === 'Escape') setShowDestDrop(false);
                          }}
                          onChange={(e) => {
                            const val = e.target.value;
                            setDestination(val);
                            setDestReverseNote('');
                            setDestHasTyped(true);
                            setDestSuggestions(getLocalPlaceSuggestions(val, isUrdu, customCoverageLocalities));
                            setShowDestDrop(true);
                            const match = findLocalPlaceByLabel(val);
                            if (match) {
                              setDestLat(match.lat);
                              setDestLng(match.lng);
                              setMapFocusPoint({ lat: match.lat, lng: match.lng, zoom: 15, token: Date.now() });
                            }
                          }}
                          placeholder={isUrdu ? 'منزل کی جگہ' : 'Destination'}
                          aria-label={copy.destination}
                          className="flex-1 min-h-[44px] rounded-xl bg-white border border-transparent focus:border-[#C26E08] px-3 text-sm text-[#14201B] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={handleSwapRoute}
                          title={isUrdu ? 'الٹا کریں' : 'Swap pickup & destination'}
                          aria-label="Swap pickup and destination"
                          className="w-10 h-10 flex items-center justify-center rounded-xl bg-white border border-[#DCE3DF] hover:bg-[#E7F0EC] text-[#0E4D3A] shrink-0"
                        >
                          <ArrowUpDown className="w-4 h-4" />
                        </button>
                      </div>

                      {showDestDrop && (
                        <div className="absolute z-30 left-2 right-2 top-[106px] bg-white border border-[#DCE3DF] rounded-xl shadow-xl max-h-72 overflow-y-auto">
                          {searchingDest && (
                            <div className="flex items-center gap-2 px-3.5 py-2 border-b border-[#DCE3DF] text-[11px] font-medium text-[#52635B]">
                              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#C26E08]" />
                              <span>{isUrdu ? 'مقامات تلاش کیے جا رہے ہیں...' : 'Searching verified places & map...'}</span>
                            </div>
                          )}
                          {destAiIntent &&
                            destAiIntent.correctedQuery &&
                            destAiIntent.correctedQuery.toLowerCase() !== destination.trim().toLowerCase() && (
                              <div className="px-3.5 py-1.5 border-b border-[#DCE3DF] bg-[#FFFBEB] text-[11px] text-[#9A5506] flex flex-wrap items-center justify-between gap-1">
                                <span>
                                  {isUrdu ? 'تلاش سمجھی گئی: ' : 'Showing matches for '}
                                  <strong className="font-semibold">{destAiIntent.correctedQuery}</strong>
                                </span>
                                <span className="text-[10px] text-[#52635B]">
                                  {destAiIntent.provider === 'groq'
                                    ? isUrdu
                                      ? 'اسمارٹ تلاش'
                                      : 'Smart query match'
                                    : isUrdu
                                      ? 'املا اصلاح'
                                      : 'Spelling adjusted'}
                                </span>
                              </div>
                            )}
                          {destAmbiguous && destSuggestions.length > 1 && (
                            <div className="px-3.5 py-1.5 border-b border-[#DCE3DF] bg-[#FFFBEB] text-[10.5px] text-[#9A5506]">
                              {isUrdu
                                ? 'ایک سے زیادہ ملتے جلتے مقامات ملے — نیچے شہر/محلہ دیکھ کر منتخب کریں۔'
                                : 'Multiple similar places found — check locality and city before selecting.'}
                            </div>
                          )}
                          {destSuggestions.length > 0 ? (() => {
                            const verifiedItems = destSuggestions.filter(
                              (s) => s.source === 'locality' || s.source === 'landmark',
                            );
                            const externalItems = destSuggestions.filter(
                              (s) => s.source !== 'locality' && s.source !== 'landmark' && !s.uncertain,
                            );
                            const uncertainItems = destSuggestions.filter(
                              (s) => s.source !== 'locality' && s.source !== 'landmark' && Boolean(s.uncertain),
                            );
                            const isBroadFallback =
                              destFallbackStage === 'core_term' ||
                              destFallbackStage === 'broader_category' ||
                              destFallbackStage === 'parent_locality';
                            const renderDestRow = (s: PlaceSuggestion) => {
                              const typeLabel = formatLocationTypeLabel(s.locationType, isUrdu);
                              const secondaryText =
                                s.subtitle || [s.city, s.district].filter(Boolean).join(', ');
                              const addressLine = s.fullAddress && s.fullAddress !== s.label ? s.fullAddress : secondaryText;
                              return (
                                <li key={s.id}>
                                  <button
                                    type="button"
                                    onMouseDown={(e) => {
                                      e.preventDefault();
                                      setDestination(s.label);
                                      setDestLat(s.lat);
                                      setDestLng(s.lng);
                                      setDestReverseNote(
                                        addressLine
                                          ? `${s.uncertain ? (isUrdu ? 'قریبی تجویز (پن چیک کریں):' : 'Nearby match (verify pin):') : (isUrdu ? 'منتخب:' : 'Selected:')} ${addressLine}`
                                          : '',
                                      );
                                      setDestSelectionState({
                                        label: s.label,
                                        source: s.source,
                                        confirmed: !s.uncertain && (s.source === 'locality' || s.source === 'landmark'),
                                      });
                                      setMapFocusPoint({
                                        lat: s.lat,
                                        lng: s.lng,
                                        zoom: ['road', 'chowk', 'market', 'mosque', 'education', 'hospital', 'landmark'].includes(s.locationType || '') ? 16 : 15,
                                        token: Date.now(),
                                      });
                                      setDestHasTyped(false);
                                      setShowDestDrop(false);
                                    }}
                                    className="w-full text-start px-3.5 py-2.5 hover:bg-[#E7F0EC] transition-colors flex items-center justify-between gap-2"
                                  >
                                    <div className="min-w-0 flex-1">
                                      <p className="text-xs font-semibold text-[#14201B] truncate">
                                        {renderHighlightedMatch(
                                          s.label,
                                          destHasTyped ? destination : '',
                                          destHasTyped ? destAiIntent?.correctedQuery : '',
                                        )}
                                      </p>
                                      {addressLine && (
                                        <p className="text-[11px] text-[#52635B] truncate">
                                          {renderHighlightedMatch(
                                            addressLine,
                                            destHasTyped ? destination : '',
                                            destHasTyped ? destAiIntent?.correctedQuery : '',
                                          )}
                                        </p>
                                      )}
                                    </div>
                                    <span className="shrink-0 inline-flex items-center gap-1.5">
                                      {s.localPlaceStatus === 'FIELD_VERIFIED' && (
                                        <span className="text-[9.5px] font-bold px-1.5 py-0.5 rounded border bg-[#E7F0EC] text-[#0E4D3A] border-[#BBD3C8]">
                                          {isUrdu ? 'فیلڈ تصدیق شدہ' : 'Field Verified'}
                                        </span>
                                      )}
                                      {typeLabel && (
                                        <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-[#FEF3C7] text-[#9A5506]">
                                          {typeLabel}
                                        </span>
                                      )}
                                      <span className="text-[10px] font-mono uppercase tracking-tight text-[#52635B]">
                                        {getPlaceSourceLabel(s.source, isUrdu)}
                                      </span>
                                      <MapPin className="w-3.5 h-3.5 text-[#C26E08] opacity-70" />
                                    </span>
                                  </button>
                                </li>
                              );
                            };
                            return (
                              <div>
                                {verifiedItems.length > 0 && (
                                  <div>
                                    <div className="px-3.5 py-1.5 text-[10px] font-bold uppercase tracking-wide text-[#0E4D3A] bg-[#E7F0EC] border-b border-[#DCE3DF]">
                                      {isUrdu ? 'تصدیق شدہ مقامات' : 'Verified Localities'}
                                    </div>
                                    <ul className="divide-y divide-[#DCE3DF]">
                                      {verifiedItems.map(renderDestRow)}
                                    </ul>
                                  </div>
                                )}
                                {externalItems.length > 0 && (
                                  <div>
                                    <div className="px-3.5 py-1.5 text-[10px] font-bold uppercase tracking-wide text-[#9A5506] bg-[#FEF3C7] border-y border-[#DCE3DF]">
                                      {isUrdu ? 'بیرونی نقشہ تجاویز — پن چیک کریں' : 'Map Suggestions — Verify Pin'}
                                    </div>
                                    <ul className="divide-y divide-[#DCE3DF]">
                                      {externalItems.map(renderDestRow)}
                                    </ul>
                                  </div>
                                )}
                                {uncertainItems.length > 0 && (
                                  <div>
                                    <div className="px-3.5 py-1.5 text-[10px] font-bold uppercase tracking-wide text-[#9A5506] bg-[#FFFBEB] border-y border-[#DCE3DF] flex items-center justify-between gap-2">
                                      <span>
                                        {isUrdu
                                          ? 'قریبی متعلقہ مقامات (غیر یقینی — پن چیک کریں)'
                                          : isBroadFallback
                                            ? 'No exact match — Nearby Related Places (Verify Pin)'
                                            : 'Uncertain Match — Verify Pin'}
                                      </span>
                                      <button
                                        type="button"
                                        onMouseDown={(e) => {
                                          e.preventDefault();
                                          setPinMode('dest');
                                          setShowDestDrop(false);
                                        }}
                                        className="normal-case font-semibold text-[#9A5506] hover:underline whitespace-nowrap"
                                      >
                                        {isUrdu ? 'پن لگائیں' : 'Drop pin'}
                                      </button>
                                    </div>
                                    <ul className="divide-y divide-[#DCE3DF]">
                                      {uncertainItems.map(renderDestRow)}
                                    </ul>
                                  </div>
                                )}
                              </div>
                            );
                          })() : !searchingDest ? (
                            <div className="px-3.5 py-3 space-y-2">
                              <p className="text-xs text-[#52635B]">
                                {destSearchError
                                  ? isUrdu
                                    ? 'تلاش کی سروس عارضی طور پر دستیاب نہیں۔ نقشے پر پن لگائیں۔'
                                    : 'Location search is temporarily unavailable. Please drop a pin on the map.'
                                  : isUrdu
                                    ? 'کوئی درست مقام نہیں ملا — دوسری املا لکھیں یا نقشے پر پن لگائیں۔'
                                    : 'No reliable match found — try another spelling or place a pin on the map.'}
                              </p>
                              <button
                                type="button"
                                onMouseDown={(e) => {
                                  e.preventDefault();
                                  setPinMode('dest');
                                  setShowDestDrop(false);
                                }}
                                className="text-[11px] font-semibold text-[#C26E08] hover:underline inline-flex items-center gap-1"
                              >
                                <MapPin className="w-3.5 h-3.5" />
                                <span>{isUrdu ? 'نقشے پر منزل منتخب کریں' : 'Pick dropoff on map'}</span>
                              </button>
                            </div>
                          ) : null}
                          {destSearchError && destSuggestions.length > 0 && (
                            <p className="px-3.5 py-1.5 border-t border-[#DCE3DF] text-[10.5px] text-[#9A5806]">
                              {isUrdu
                                ? 'آن لائن نقشہ تلاش دستیاب نہیں — کاروان کے تصدیق شدہ مقامات دکھائے گئے ہیں۔'
                                : 'Online search unavailable — showing verified CARwaan localities.'}
                            </p>
                          )}
                        </div>
                      )}

                      {(pickupReverseNote || destReverseNote) && (
                        <div className="px-1.5 pt-0.5 space-y-1 text-[10.5px] text-[#52635B]">
                          {pickupReverseNote && (
                            <div className="flex items-center justify-between gap-2">
                              <p className="truncate flex-1">{pickupReverseNote}</p>
                              {pickupSelectionState && !pickupSelectionState.confirmed && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPickupSelectionState((prev) =>
                                      prev ? { ...prev, confirmed: true } : null,
                                    )
                                  }
                                  className="shrink-0 inline-flex items-center gap-1 text-[10px] font-semibold text-[#0E4D3A] hover:underline"
                                >
                                  <Check className="w-3 h-3" />
                                  <span>{isUrdu ? 'پک اپ پن ٹھیک ہے' : 'Confirm pickup pin'}</span>
                                </button>
                              )}
                            </div>
                          )}
                          {destReverseNote && (
                            <div className="flex items-center justify-between gap-2">
                              <p className="truncate flex-1">{destReverseNote}</p>
                              {destSelectionState && !destSelectionState.confirmed && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDestSelectionState((prev) =>
                                      prev ? { ...prev, confirmed: true } : null,
                                    )
                                  }
                                  className="shrink-0 inline-flex items-center gap-1 text-[10px] font-semibold text-[#9A5506] hover:underline"
                                >
                                  <Check className="w-3 h-3" />
                                  <span>{isUrdu ? 'منزل پن ٹھیک ہے' : 'Confirm dropoff pin'}</span>
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Subtle Map Tap Selection Row */}
                      <div className="flex flex-wrap items-center gap-1.5 px-1 pt-0.5">
                        <button
                          type="button"
                          onClick={() => setPinMode((m) => (m === 'pickup' ? null : 'pickup'))}
                          className={`text-[11px] font-semibold px-2.5 py-1 rounded-lg transition-colors ${
                            pinMode === 'pickup'
                              ? 'bg-[#0E4D3A] text-white'
                              : 'text-[#52635B] hover:text-[#0E4D3A] hover:bg-white'
                          }`}
                        >
                          {pinMode === 'pickup'
                            ? isUrdu
                              ? 'نقشے پر پک اپ ٹیپ کریں...'
                              : 'Tap map for pickup...'
                            : isUrdu
                              ? 'نقشے پر پک اپ'
                              : 'Pick pickup on map'}
                        </button>
                        <span className="text-[#DCE3DF]" aria-hidden="true">·</span>
                        <button
                          type="button"
                          onClick={() => setPinMode((m) => (m === 'dest' ? null : 'dest'))}
                          className={`text-[11px] font-semibold px-2.5 py-1 rounded-lg transition-colors ${
                            pinMode === 'dest'
                              ? 'bg-[#C26E08] text-white'
                              : 'text-[#52635B] hover:text-[#9A5806] hover:bg-white'
                          }`}
                        >
                          {pinMode === 'dest'
                            ? isUrdu
                              ? 'نقشے پر منزل ٹیپ کریں...'
                              : 'Tap map for dropoff...'
                            : isUrdu
                              ? 'نقشے پر منزل'
                              : 'Pick dropoff on map'}
                        </button>
                      </div>
                    </div>

                    {/* Ride Category (Women / Men / Group & Family) */}
                    <div className="space-y-2.5">
                      <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#F6F8F6] border border-[#DCE3DF]">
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
                            className={`min-h-[40px] px-2 rounded-lg text-xs font-semibold transition-colors ${
                              seatingGroup === sg
                                ? 'bg-[#123D32] text-white shadow-sm'
                                : 'text-[#52635B] hover:text-[#14201B]'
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

                      {/* Ride Mode: Shared Seat vs Private Ride */}
                      {seatingGroup !== 'family' ? (
                        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Ride type">
                          {(['shared', 'private'] as RideType[]).map((rt) => {
                            const selected = (rideType === 'private' ? 'private' : 'shared') === rt;
                            return (
                              <button
                                key={rt}
                                type="button"
                                role="radio"
                                aria-checked={selected}
                                onClick={() => saveRideTypePreference(rt)}
                                className={`cw-ride-option text-start p-2.5 rounded-xl border transition-colors ${
                                  selected
                                    ? rt === 'private'
                                      ? 'cw-ride-option--private-active'
                                      : 'cw-ride-option--shared-active'
                                    : ''
                                }`}
                              >
                                <span className="cw-ride-option__title block text-xs font-bold">
                                  {rt === 'shared'
                                    ? isUrdu
                                      ? 'مشترکہ سیٹ'
                                      : 'Shared Seat'
                                    : isUrdu
                                      ? 'پرائیویٹ سواری'
                                      : 'Private Ride'}
                                </span>
                                <span className="cw-ride-option__sub block text-[10.5px] mt-0.5 leading-snug">
                                  {rt === 'shared'
                                    ? isUrdu
                                      ? 'الگ سیٹیں بک کریں اور گاڑی بانٹیں'
                                      : 'Book individual seats and share the vehicle'
                                    : isUrdu
                                      ? 'پوری گاڑی اپنے لیے مخصوص کریں'
                                      : 'Reserve the entire vehicle'}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      ) : (
                        <p className="cw-fare-card--private text-[11px] font-medium text-[#7C4A03] rounded-xl px-3 py-2">
                          {isUrdu
                            ? 'گروپ / فیملی میں پوری گاڑی مخصوص ہوتی ہے (ایک کل کرایہ)۔'
                            : 'Reserves the entire vehicle at one total fare.'}
                        </p>
                      )}
                    </div>

                    {/* Compact Passenger Selector */}
                    <div className="flex items-center justify-between gap-3 py-1">
                      <span className="text-sm font-semibold text-[#14201B]">
                        {isUrdu ? 'مسافر' : 'Passengers'}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={passengerCount <= 1}
                          onClick={() => setPassengerCount((c) => Math.max(1, c - 1))}
                          aria-label="Decrease passengers"
                          className="w-10 h-10 rounded-xl border border-[#DCE3DF] bg-white text-lg font-bold text-[#14201B] hover:bg-[#E7F0EC] disabled:opacity-40 disabled:cursor-not-allowed"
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
                          className="w-12 h-10 rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] text-center font-mono font-bold text-sm tabular-nums"
                        />
                        <button
                          type="button"
                          disabled={passengerCount >= maxCapacity}
                          onClick={() => setPassengerCount((c) => Math.min(maxCapacity, c + 1))}
                          aria-label="Increase passengers"
                          className="w-10 h-10 rounded-xl border border-[#DCE3DF] bg-white text-lg font-bold text-[#14201B] hover:bg-[#E7F0EC] disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          +
                        </button>
                      </div>
                    </div>
                    {passengerCount >= maxCapacity && (
                      <p className="text-[11px] font-medium text-[#9A5806] -mt-2">
                        {isUrdu
                          ? `زیادہ سے زیادہ ${maxCapacity} مسافر نشستیں۔`
                          : `Maximum ${maxCapacity} passenger seats.`}
                      </p>
                    )}

                    {/* Ride Timing: Ride Now vs Schedule Ride */}
                    <div className="space-y-2">
                      <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#F6F8F6] rounded-xl border border-[#DCE3DF]">
                        <button
                          type="button"
                          onClick={switchToRideNow}
                          className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors ${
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
                          className={`min-h-[38px] rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                            rideType === 'scheduled'
                              ? 'bg-white text-[#0E4D3A] shadow-sm'
                              : 'text-[#52635B] hover:text-[#14201B]'
                          }`}
                        >
                          <Clock className="w-3.5 h-3.5" />
                          <span>{isUrdu ? 'شیڈول سواری' : 'Schedule Ride'}</span>
                        </button>
                      </div>

                      {rideType === 'scheduled' && (
                        <div className="rounded-xl border border-[#BBD3C8] bg-[#E7F0EC]/60 p-3 space-y-2">
                          <div className="flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              onClick={() => applySchedulePreset('plus1h')}
                              className="px-2.5 py-1.5 rounded-lg bg-white border border-[#DCE3DF] text-[11px] font-semibold text-[#0E4D3A]"
                            >
                              {isUrdu ? '1 گھنٹہ بعد' : '+1 hour'}
                            </button>
                            <button
                              type="button"
                              onClick={() => applySchedulePreset('tomorrow8')}
                              className="px-2.5 py-1.5 rounded-lg bg-white border border-[#DCE3DF] text-[11px] font-semibold text-[#0E4D3A]"
                            >
                              {isUrdu ? 'کل صبح 8 بجے' : 'Tomorrow 8 AM'}
                            </button>
                            <button
                              type="button"
                              onClick={() => applySchedulePreset('tomorrow17')}
                              className="px-2.5 py-1.5 rounded-lg bg-white border border-[#DCE3DF] text-[11px] font-semibold text-[#0E4D3A]"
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
                            className="w-full min-h-[42px] rounded-xl border border-[#DCE3DF] bg-white px-3 text-sm font-mono tabular-nums"
                          />
                        </div>
                      )}
                    </div>

                    {/* Clean Simplified Fare Summary + Expandable Details */}
                    <div
                      className={`rounded-2xl px-4 py-3 space-y-2 ${
                        fareSummary.isReservedVehicle
                          ? 'cw-fare-card--private'
                          : 'cw-fare-card--shared'
                      }`}
                    >
                      <div className="flex items-baseline justify-between gap-3">
                        <div className="min-w-0">
                          {fareSummary.isReservedVehicle ? (
                            <span className="cw-fare-amount font-mono text-xl font-extrabold tabular-nums">
                              PKR {fareSummary.isGroup && fareSummary.group ? fareSummary.group.totalVehicleFare : fareSummary.privateFare?.totalVehicleFare ?? effectiveOfferedFare}{' '}
                              <span className="text-xs font-sans font-semibold text-[#9A5806]">
                                {isUrdu ? 'کل کرایہ' : 'total'}
                              </span>
                            </span>
                          ) : (
                            <div>
                              <span className="cw-fare-amount font-mono text-xl font-extrabold tabular-nums">
                                PKR {smartFare.finalFarePerPassenger}{' '}
                                <span className="text-xs font-sans font-medium text-[#52635B]">
                                  / {isUrdu ? 'مسافر' : 'passenger'}
                                </span>
                              </span>
                              {passengerCount > 1 && (
                                <p className="text-[11px] font-medium text-[#14201B] tabular-nums mt-0.5">
                                  {passengerCount} {isUrdu ? 'مسافر' : 'passengers'} × PKR {smartFare.finalFarePerPassenger} ={' '}
                                  <span className="font-mono font-bold">PKR {fareSummary.totalCollection}</span>{' '}
                                  {isUrdu ? 'کل' : 'total'}
                                </p>
                              )}
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => setShowFareDetails((v) => !v)}
                          className="text-[11px] font-semibold text-[#0E4D3A] hover:underline shrink-0 inline-flex items-center gap-0.5"
                        >
                          <span>{isUrdu ? 'کرایہ کی تفصیل' : 'View fare details'}</span>
                          {showFareDetails ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                        </button>
                      </div>

                      {showFareDetails && (
                        <div className="pt-2 border-t border-[#DCE3DF]/80 space-y-1 text-[11px] text-[#52635B]">
                          <div className="flex justify-between gap-2">
                            <span>{isUrdu ? 'سڑک کا فاصلہ' : 'Road distance'}</span>
                            <span className="font-mono tabular-nums text-[#14201B]">
                              {loadingRoadDist
                                ? '...'
                                : `${roadDistResult?.isEstimate ? '~' : ''}${
                                    fareSummary.isGroup && fareSummary.group
                                      ? fareSummary.group.distanceKm
                                      : fareSummary.isPrivate && fareSummary.privateFare
                                        ? fareSummary.privateFare.distanceKm
                                        : smartFare.distanceKm
                                  } km · ~${
                                    fareSummary.isGroup && fareSummary.group
                                      ? fareSummary.group.estimatedDurationMin
                                      : fareSummary.isPrivate && fareSummary.privateFare
                                        ? fareSummary.privateFare.estimatedDurationMin
                                        : smartFare.estimatedDurationMin
                                  } min`}
                            </span>
                          </div>
                          {!fareSummary.isReservedVehicle && (
                            <>
                              <div className="flex justify-between gap-2">
                                <span>
                                  {isUrdu ? `کم از کم کرایہ (پہلے ${smartFare.minDistanceKm} کلومیٹر)` : `Minimum fare (first ${smartFare.minDistanceKm} km)`}
                                </span>
                                <span className="font-mono tabular-nums text-[#14201B]">PKR {smartFare.minFarePkr}</span>
                              </div>
                              {smartFare.extraKm > 0 && (
                                <div className="flex justify-between gap-2">
                                  <span>
                                    {isUrdu ? `اضافی فاصلہ (${smartFare.extraKm} کلومیٹر)` : `Extra distance (${smartFare.extraKm} km)`}
                                  </span>
                                  <span className="font-mono tabular-nums text-[#14201B]">
                                    PKR {smartFare.perKmRatePkr}/km
                                  </span>
                                </div>
                              )}
                              {smartFare.discountPercent > 0 && (
                                <div className="flex justify-between gap-2 text-[#0E4D3A] font-semibold">
                                  <span>{smartFare.discountLabel || (isUrdu ? 'رعایت' : 'Discount')}</span>
                                  <span className="font-mono tabular-nums">-{smartFare.discountPercent}%</span>
                                </div>
                              )}
                            </>
                          )}
                          <div className="flex justify-between gap-2 font-semibold text-[#14201B] pt-1 border-t border-[#DCE3DF]/60">
                            <span>{isUrdu ? 'حتمی رقم' : 'Final calculated fare'}</span>
                            <span className="font-mono tabular-nums">
                              PKR {fareSummary.isReservedVehicle ? effectiveOfferedFare : fareSummary.totalCollection}{' '}
                              {isUrdu ? 'کل' : 'total'}
                            </span>
                          </div>
                          <div className="pt-1 text-end">
                            <button
                              type="button"
                              onClick={() => setTab('calculator')}
                              className="text-[#0E4D3A] font-semibold hover:underline"
                            >
                              {isUrdu ? 'مکمل کرایہ کیلکولیٹر' : 'Open Fare Calculator'}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Clean Location Status (plain user-friendly wording) */}
                    <div className="cw-gps-card flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs">
                      <span className="inline-flex items-center gap-2 min-w-0">
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            liveGpsStatus === 'ready' && liveGpsFix
                              ? 'bg-[#0E4D3A]'
                              : liveGpsStatus === 'requesting'
                                ? 'bg-[#C26E08] animate-pulse'
                                : 'bg-[#C26E08]'
                          }`}
                          aria-hidden="true"
                        />
                        <span className="font-medium truncate">
                          {liveGpsStatus === 'ready' && liveGpsFix
                            ? isUrdu
                              ? 'لوکیشن معلوم ہو گئی'
                              : 'Location detected'
                            : liveGpsStatus === 'requesting'
                              ? isUrdu
                                ? 'آپ کی لوکیشن حاصل کی جا رہی ہے...'
                                : 'Getting your location...'
                              : liveGpsErrorKind === 'denied'
                                ? isUrdu
                                  ? 'لوکیشن کی اجازت درکار ہے'
                                  : 'Location permission required'
                                : isUrdu
                                  ? 'لوکیشن معلوم نہیں ہو سکی'
                                  : 'Unable to determine location'}
                        </span>
                      </span>
                      <button
                        type="button"
                        disabled={liveGpsStatus === 'requesting'}
                        onClick={() => captureLiveGps(false)}
                        className="text-[11px] font-semibold text-[#0E4D3A] hover:underline shrink-0 disabled:opacity-50"
                      >
                        {liveGpsStatus === 'ready' && liveGpsFix
                          ? isUrdu
                            ? 'تازہ کریں'
                            : 'Refresh Location'
                          : isUrdu
                            ? 'اجازت دیں'
                            : 'Refresh Location'}
                      </button>
                    </div>

                    {/* One Prominent Primary CTA */}
                    <button
                      type="submit"
                      disabled={submitting || activeRoutes.length === 0}
                      className="w-full min-h-[54px] rounded-xl bg-[#0E4D3A] text-white text-sm font-bold hover:bg-[#0B3E2F] disabled:opacity-50 transition-colors flex items-center justify-center gap-2 px-4 shadow-sm"
                    >
                      <span>
                        {submitting
                          ? copy.submitting
                          : rideType === 'scheduled'
                            ? isUrdu
                              ? 'سواری شیڈول کریں'
                              : 'Schedule Ride'
                            : isUrdu
                              ? 'سواری تلاش کریں'
                              : 'Find a Ride'}
                      </span>
                      {!submitting && (
                        <span className="font-mono text-xs text-white/90 tabular-nums">
                          · PKR {fareSummary.isReservedVehicle ? effectiveOfferedFare : fareSummary.totalCollection}
                        </span>
                      )}
                    </button>

                    {/* Expandable Secondary Preferences & Notes */}
                    <div className="pt-1 border-t border-[#DCE3DF]/80">
                      <button
                        type="button"
                        onClick={() => setShowRideOptions((v) => !v)}
                        className="w-full flex items-center justify-between py-1 text-xs font-semibold text-[#52635B] hover:text-[#0E4D3A]"
                      >
                        <span>
                          {isUrdu ? 'مزید اختیارات (نوٹ، گاڑی، مقررہ روٹس)' : 'More options'}
                          {notes.trim() || preferredVehicleType !== 'any' ? ' · •' : ''}
                        </span>
                        {showRideOptions ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                      </button>

                      {showRideOptions && (
                        <div className="pt-2.5 space-y-3">
                          {activeRoutes.length > 0 && (
                            <div className="space-y-1.5">
                              <span className="block text-[11px] font-semibold text-[#52635B]">
                                {isUrdu ? 'تیز روٹس' : 'Popular routes'}
                              </span>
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
                                    className={`min-h-[32px] px-2.5 rounded-lg border text-[11px] font-semibold transition-colors ${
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
                            placeholder={isUrdu ? 'قریبی نشانی یا نوٹ (اختیاری)' : 'Landmark or driver note (optional)'}
                            className="w-full min-h-[42px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3.5 text-xs"
                          />

                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <button
                              type="button"
                              onClick={() => setTab('assistant')}
                              className="text-[#0E4D3A] font-semibold hover:underline"
                            >
                              {isUrdu ? 'اردو بکنگ اسسٹنٹ' : 'Urdu Assistant'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setTab('calculator')}
                              className="text-[#0E4D3A] font-semibold hover:underline"
                            >
                              {isUrdu ? 'کرایہ کیلکولیٹر' : 'Fare Calculator'}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </form>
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
            bookings={bookings}
            extraLocalities={customCoverageLocalities}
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
