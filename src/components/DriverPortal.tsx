import React, { useEffect, useRef, useState } from 'react';
import {
  MapPin,
  MessageSquare,
  Navigation,
  LogOut,
  Check,
  X,
  Clock,
  ShieldCheck,
  Star,
  Bell,
  Wallet,
  Moon,
  Sun,
  HelpCircle,
} from 'lucide-react';
import {
  areSeatsCompatible,
  calculateDistanceKm,
  CHAT_OPEN_STATUSES,
  RIDE_TYPE_LABELS,
  SEATING_LABELS,
  TERMINAL_STATUSES,
  TRACKING_ACTIVE_STATUSES,
} from '../lib/constants';
import {
  DEFAULT_PLATFORM_SETTINGS,
  driverAdvanceStatus,
  driverClaimOpenBooking,
  driverCompleteRideWithCommission,
  driverMarkCashCollected,
  driverRespondAssignment,
  formatDateTime,
  formatScheduledTime,
  markNotificationRead,
  publishDriverLocation,
  subscribeDriverBookings,
  subscribeDriverLocation,
  subscribeDriverPayouts,
  subscribeDriverRatings,
  subscribeDriverWallet,
  subscribeDriverWalletTransactions,
  subscribeNotifications,
  subscribeOpenBookings,
  subscribePassengerLocation,
  subscribePlatformSettings,
  submitDriverRegistration,
  upsertUserProfile,
} from '../lib/firestoreService';
import { formatUserFriendlyError } from '../lib/firebase';
import { getCopy } from '../lib/i18n';
import { useNotificationAlerts } from '../lib/notifications';
import { RideMap } from './RideMap';
import { OpenRidesMap } from './OpenRidesMap';
import { DriverOpenRideCard } from './DriverOpenRideCard';
import { DriverEarningsCalculator } from './DriverEarningsCalculator';
import { DriverWalletPanel } from './DriverWalletPanel';
import { RideChatModal } from './RideChatModal';
import { BookingStatusText } from './StatusText';
import { NotificationDropdown } from './NotificationDropdown';
import {
  calculateBookingCollection,
  dedupeBookingsById,
  isReservedVehicleBooking,
} from '../lib/fareEngine';
import {
  calculateAgeYears,
  formatPakistaniCnic,
  isAtLeastAge18,
  isValidPakistaniCnic,
} from '../lib/validation';
import {
  isWalletEligibleForNewRides,
  isWalletNearThreshold,
  resolveMinWalletThreshold,
  resolveWalletWarningBuffer,
} from '../lib/walletEngine';
import type {
  BookingRecord,
  DriverLocationRecord,
  DriverPayoutRecord,
  DriverRatingRecord,
  DriverRecord,
  DriverWalletRecord,
  Language,
  NotificationRecord,
  PassengerLocationRecord,
  PlatformSettings,
  UserPrivateContact,
  UserProfile,
  VehicleType,
  WalletTransactionRecord,
} from '../lib/types';

interface Props {
  uid: string;
  email: string;
  profile: UserProfile | null;
  contact: UserPrivateContact | null;
  driverRecord: DriverRecord | null;
  language: Language;
  onToggleLanguage: (lang: Language) => void;
  onReloadDriver: () => Promise<void>;
  onSignOut: () => void;
  onSwitchToPassenger: () => void;
  theme: 'light' | 'black';
  onToggleTheme: () => void;
  onOpenTour: () => void;
}

export const DriverPortal: React.FC<Props> = ({
  uid,
  email,
  profile,
  contact,
  driverRecord,
  language,
  onToggleLanguage,
  onReloadDriver,
  onSignOut,
  onSwitchToPassenger,
  theme,
  onToggleTheme,
  onOpenTour,
}) => {
  const copy = getCopy(language);
  const isUrdu = language === 'ur';
  const isUrduRef = useRef(isUrdu);
  isUrduRef.current = isUrdu;

  const [driverTab, setDriverTab] = useState<'rides' | 'open' | 'wallet' | 'earnings'>('open');
  const [bookings, setBookings] = useState<BookingRecord[]>([]);
  const [openBookings, setOpenBookings] = useState<BookingRecord[]>([]);
  const [payouts, setPayouts] = useState<DriverPayoutRecord[]>([]);
  const [driverWallet, setDriverWallet] = useState<DriverWalletRecord | null>(null);
  const [walletLoaded, setWalletLoaded] = useState(false);
  const [walletTransactions, setWalletTransactions] = useState<WalletTransactionRecord[]>([]);
  const [platformSettings, setPlatformSettings] = useState<PlatformSettings>({
    ...DEFAULT_PLATFORM_SETTINGS,
  });
  const [claimingId, setClaimingId] = useState<string | null>(null);
  const [startingId, setStartingId] = useState<string | null>(null);
  const [completingId, setCompletingId] = useState<string | null>(null);
  const [selectedOpenId, setSelectedOpenId] = useState<string | null>(null);
  const [ratings, setRatings] = useState<DriverRatingRecord[]>([]);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [showNotifs, setShowNotifs] = useState(false);
  const notifBellRef = useRef<HTMLButtonElement | null>(null);
  const [errorBanner, setErrorBanner] = useState('');
  const [successBanner, setSuccessBanner] = useState('');

  const { toast, dismissToast, permission, enableAlerts } = useNotificationAlerts(
    notifications,
    language,
  );

  // Registration form
  const [fullName, setFullName] = useState(driverRecord?.fullName || profile?.fullName || '');
  const [phone, setPhone] = useState(driverRecord?.phone || contact?.phone || '');
  const [cnic, setCnic] = useState(driverRecord?.cnic || '');
  const [dateOfBirth, setDateOfBirth] = useState(driverRecord?.dateOfBirth || '');
  const normalizeDriverVehicle = (vt?: string): VehicleType =>
    vt === 'bike' || vt === 'car' || vt === 'auto_rickshaw' ? vt : 'auto_rickshaw';
  const [vehicleType, setVehicleType] = useState<VehicleType>(normalizeDriverVehicle(driverRecord?.vehicleType));
  const [vehicleRegistration, setVehicleRegistration] = useState(driverRecord?.vehicleRegistration || '');
  const [vehicleCapacity, setVehicleCapacity] = useState(driverRecord?.vehicleCapacity || 3);
  const [seatingNotes, setSeatingNotes] = useState(
    driverRecord?.seatingNotes || 'Standard local seating — men and women kept separate.',
  );
  const [savingReg, setSavingReg] = useState(false);

  // Active modals & GPS sharing
  const [chatBooking, setChatBooking] = useState<BookingRecord | null>(null);
  const [mapBooking, setMapBooking] = useState<BookingRecord | null>(null);
  const [gpsBookingId, setGpsBookingId] = useState<string | null>(null);
  const [gpsStatus, setGpsStatus] = useState<'idle' | 'active' | 'retrying' | 'error'>('idle');
  const [gpsError, setGpsError] = useState('');
  const [liveLoc, setLiveLoc] = useState<DriverLocationRecord | null>(null);
  const [paxLoc, setPaxLoc] = useState<PassengerLocationRecord | null>(null);
  const watchIdRef = useRef<number | null>(null);
  const locExistsRef = useRef<boolean>(false);
  const lastGpsPublishRef = useRef<{ ms: number; lat: number; lng: number } | null>(null);
  const gpsRetryTimerRef = useRef<number | null>(null);
  const activeGpsBookingRef = useRef<BookingRecord | null>(null);
  const seenOpenIdsRef = useRef<Set<string>>(new Set());
  const openFeedInitializedRef = useRef(false);

  useEffect(() => {
    if (driverRecord) {
      setFullName(driverRecord.fullName);
      setPhone(driverRecord.phone);
      setCnic(driverRecord.cnic || '');
      setDateOfBirth(driverRecord.dateOfBirth || '');
      setVehicleType(normalizeDriverVehicle(driverRecord.vehicleType));
      setVehicleRegistration(driverRecord.vehicleRegistration);
      setVehicleCapacity(driverRecord.vehicleCapacity);
      setSeatingNotes(driverRecord.seatingNotes);
    }
  }, [driverRecord]);

  useEffect(() => {
    const unsub = subscribeNotifications(uid, setNotifications);
    return unsub;
  }, [uid]);

  useEffect(() => {
    if (!driverRecord || driverRecord.approvalStatus !== 'approved') return;
    const u1 = subscribeDriverBookings(
      uid,
      setBookings,
      (err) => setErrorBanner(formatUserFriendlyError(err, isUrduRef.current)),
    );
    const u2 = subscribeDriverRatings(uid, setRatings);
    const u4 = subscribeDriverPayouts(uid, setPayouts, () => {});
    const u5 = subscribePlatformSettings(setPlatformSettings);
    const u6 = subscribeDriverWallet(
      uid,
      (w) => {
        setDriverWallet(w);
        setWalletLoaded(true);
      },
      () => setWalletLoaded(true),
    );
    const u7 = subscribeDriverWalletTransactions(uid, setWalletTransactions, () => {});
    return () => {
      u1();
      u2();
      u4();
      u5();
      u6();
      u7();
    };
  }, [uid, driverRecord?.approvalStatus]);

  const minWalletThreshold = resolveMinWalletThreshold(platformSettings);
  const walletWarningBuffer = resolveWalletWarningBuffer(platformSettings);
  const walletEligible = isWalletEligibleForNewRides(driverWallet, minWalletThreshold);
  const walletNearLow = isWalletNearThreshold(driverWallet, minWalletThreshold, walletWarningBuffer);
  const walletBalance = driverWallet?.balance ?? 0;
  const walletReconciliationDue = driverWallet?.reconciliationDue ?? 0;
  const walletWarningText = isUrdu
    ? walletReconciliationDue > 0
      ? `آپ کے CARwaan والیٹ میں PKR ${walletReconciliationDue} کمیشن تصفیہ باقی ہے۔ نئی سواریاں حاصل کرنے کے لیے ایڈمن سے رابطہ اور ری چارج کریں۔`
      : `آپ کے CARwaan والیٹ کا بیلنس کم از کم حد Rs. ${minWalletThreshold} تک پہنچ گیا ہے۔ نئی سواریاں حاصل کرنے کے لیے اپنا والیٹ ری چارج کروائیں۔`
    : walletReconciliationDue > 0
      ? `Your CARwaan wallet has Rs. ${walletReconciliationDue} pending commission reconciliation. Please recharge and contact admin to receive new ride requests.`
      : `Your CARwaan wallet balance has reached the minimum limit of Rs. ${minWalletThreshold}. Please recharge your wallet to receive new ride requests.`;

  // Only subscribe to open ride dispatch feed when driver is active AND wallet balance > min threshold
  useEffect(() => {
    if (!driverRecord || driverRecord.approvalStatus !== 'approved' || !driverRecord.isActive || !walletEligible) {
      setOpenBookings([]);
      seenOpenIdsRef.current.clear();
      openFeedInitializedRef.current = false;
      return;
    }
    const unsub = subscribeOpenBookings(
      (rows) => {
        if (openFeedInitializedRef.current) {
          const fresh = rows.find((r) => !seenOpenIdsRef.current.has(r.id));
          if (fresh) {
            const fare = fresh.finalFare > 0 ? fresh.finalFare : fresh.suggestedFare;
            const alertMsg = isUrdu
              ? `نئی سواری دستیاب: ${fresh.pickupLocation} → ${fresh.destination}${fare > 0 ? ` (PKR ${fare})` : ''}`
              : `New ride request: ${fresh.pickupLocation} → ${fresh.destination}${fare > 0 ? ` (PKR ${fare})` : ''}`;
            setSuccessBanner(alertMsg);
            try {
              if (
                typeof Notification !== 'undefined' &&
                Notification.permission === 'granted'
              ) {
                new Notification('CARwaan', { body: alertMsg });
              }
            } catch {
              // Ignore browser notification errors in restricted iframes
            }
          }
        }
        seenOpenIdsRef.current = new Set(rows.map((r) => r.id));
        openFeedInitializedRef.current = true;
        setOpenBookings(rows);
        setSelectedOpenId((prev) => (prev && rows.some((r) => r.id === prev) ? prev : rows[0]?.id || null));
      },
      (err) => setErrorBanner(formatUserFriendlyError(err, isUrdu)),
    );
    return unsub;
  }, [driverRecord?.approvalStatus, driverRecord?.isActive, walletEligible, isUrdu]);

  useEffect(() => {
    if (!mapBooking) {
      setLiveLoc(null);
      setPaxLoc(null);
      return;
    }
    const u1 = subscribeDriverLocation(mapBooking.id, (loc) => {
      setLiveLoc(loc);
      locExistsRef.current = Boolean(loc);
    });
    const u2 = subscribePassengerLocation(mapBooking.id, setPaxLoc);
    return () => {
      u1();
      u2();
    };
  }, [mapBooking?.id]);

  // Stop GPS watcher & retry timers safely on unmount
  useEffect(() => {
    return () => {
      if (gpsRetryTimerRef.current !== null) {
        window.clearTimeout(gpsRetryTimerRef.current);
        gpsRetryTimerRef.current = null;
      }
      if (watchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
    };
  }, []);

  const clearGpsTimers = () => {
    if (gpsRetryTimerRef.current !== null) {
      window.clearTimeout(gpsRetryTimerRef.current);
      gpsRetryTimerRef.current = null;
    }
    if (watchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
  };

  const stopGpsSharing = async (bookingId: string) => {
    clearGpsTimers();
    activeGpsBookingRef.current = null;
    lastGpsPublishRef.current = null;
    setGpsBookingId(null);
    setGpsStatus('idle');
    setGpsError('');
    if (liveLoc && liveLoc.bookingId === bookingId) {
      try {
        await publishDriverLocation({
          bookingId,
          driverId: uid,
          latitude: liveLoc.latitude,
          longitude: liveLoc.longitude,
          accuracy: liveLoc.accuracy,
          sharingActive: false,
          exists: true,
        });
      } catch {
        // Non-blocking cleanup
      }
    }
  };

  const startGpsSharing = (booking: BookingRecord, allowWhileStarting = false) => {
    setGpsError('');
    if (!navigator.geolocation) {
      setGpsStatus('error');
      setGpsError(
        isUrdu
          ? 'اس ڈیوائس پر جی پی ایس دستیاب نہیں ہے۔ چیٹ میں اپنی قریبی نشانی بتائیں۔'
          : 'Geolocation is not supported on this device. Please update the passenger via Ride Chat.',
      );
      return;
    }
    if (!allowWhileStarting && !TRACKING_ACTIVE_STATUSES.includes(booking.bookingStatus)) {
      return;
    }

    clearGpsTimers();
    activeGpsBookingRef.current = booking;
    lastGpsPublishRef.current = null;
    setGpsBookingId(booking.id);
    setGpsStatus('active');

    const id = navigator.geolocation.watchPosition(
      async (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        const rawAccuracy = Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : 20;
        const accuracy = Math.max(1, Math.min(2000, Math.round(rawAccuracy)));
        if (
          !Number.isFinite(lat) ||
          !Number.isFinite(lng) ||
          lat < -90 ||
          lat > 90 ||
          lng < -180 ||
          lng > 180 ||
          (lat === 0 && lng === 0)
        ) {
          return;
        }
        // Reject wildly inaccurate readings (> 1500m) when we already have a recent good fix
        const prev = lastGpsPublishRef.current;
        const now = Date.now();
        if (prev && accuracy > 1500 && now - prev.ms < 60_000) {
          return;
        }
        // Throttle writes: publish immediately on first fix, otherwise >= 5s or >= 10m movement
        if (prev) {
          const elapsedMs = now - prev.ms;
          const movedKm = calculateDistanceKm(prev.lat, prev.lng, lat, lng);
          if (elapsedMs < 5000 && movedKm < 0.01) {
            setLiveLoc((cur) =>
              cur && cur.bookingId === booking.id
                ? { ...cur, latitude: lat, longitude: lng, accuracy, updatedAt: now }
                : cur,
            );
            return;
          }
        }
        lastGpsPublishRef.current = { ms: now, lat, lng };
        setGpsStatus('active');
        setGpsError('');
        setLiveLoc({
          bookingId: booking.id,
          driverId: uid,
          latitude: lat,
          longitude: lng,
          accuracy,
          sharingActive: true,
          updatedAt: now,
        });
        try {
          await publishDriverLocation({
            bookingId: booking.id,
            driverId: uid,
            latitude: lat,
            longitude: lng,
            accuracy,
            sharingActive: true,
            exists: locExistsRef.current,
          });
          locExistsRef.current = true;
        } catch (err) {
          setGpsStatus('retrying');
          setGpsError(formatUserFriendlyError(err, isUrdu));
        }
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          clearGpsTimers();
          activeGpsBookingRef.current = null;
          setGpsBookingId(null);
          setGpsStatus('error');
          setGpsError(
            isUrdu
              ? 'جی پی ایس کی اجازت مسترد کر دی گئی ہے۔ براہِ کرم براؤزر سیٹنگ میں لوکیشن آن کریں یا چیٹ میں اپنی نشانی بھیجیں۔'
              : 'Location permission was denied. Enable GPS in browser settings, or share your landmark manually in Ride Chat.',
          );
        } else {
          // Transient signal loss: keep booking attached and auto-retry in 8s
          setGpsStatus('retrying');
          setGpsError(
            isUrdu
              ? 'لوکیشن سگنل کمزور ہے — دوبارہ کوشش جاری ہے۔'
              : 'GPS signal weak — retrying automatically in a few seconds.',
          );
          if (gpsRetryTimerRef.current === null && activeGpsBookingRef.current?.id === booking.id) {
            gpsRetryTimerRef.current = window.setTimeout(() => {
              gpsRetryTimerRef.current = null;
              const target = activeGpsBookingRef.current;
              if (target && target.id === booking.id) {
                startGpsSharing(target, true);
              }
            }, 8000);
          }
        }
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 },
    );
    watchIdRef.current = id;
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorBanner('');
    setSuccessBanner('');
    const cleanPhone = phone.trim();
    const formattedCnic = formatPakistaniCnic(cnic);
    if (!isValidPakistaniCnic(formattedCnic)) {
      setErrorBanner(
        isUrdu
          ? 'براہِ کرم درست CNIC نمبر درج کریں (مثال: 17201-1234567-1)۔'
          : 'Please enter a valid 13-digit Pakistani CNIC (format: XXXXX-XXXXXXX-X).',
      );
      return;
    }
    if (!isAtLeastAge18(dateOfBirth)) {
      const age = calculateAgeYears(dateOfBirth);
      setErrorBanner(
        isUrdu
          ? `ڈرائیور رجسٹریشن کے لیے کم از کم عمر 18 سال ہونی چاہیے${age !== null && age >= 0 ? ` (درج عمر: ${age} سال)` : ''}۔`
          : `Drivers must be at least 18 years old${age !== null && age >= 0 ? ` (entered age: ${age})` : ''}. Please enter a valid date of birth.`,
      );
      return;
    }
    setSavingReg(true);
    try {
      await upsertUserProfile({
        uid,
        fullName: fullName.trim(),
        role: 'driver',
        language,
        email,
        phone: cleanPhone,
        existingProfile: profile,
      });
      await submitDriverRegistration({
        uid,
        fullName: fullName.trim(),
        phone: cleanPhone,
        cnic: formattedCnic,
        dateOfBirth: dateOfBirth.trim(),
        vehicleType,
        vehicleRegistration: vehicleRegistration.trim(),
        vehicleCapacity,
        seatingNotes: seatingNotes.trim(),
        exists: Boolean(driverRecord),
      });
      await onReloadDriver();
      setSuccessBanner(
        isUrdu
          ? 'ڈرائیور رجسٹریشن محفوظ ہو گئی۔ ایڈمن کی منظوری کا انتظار کریں۔'
          : 'Driver registration saved. Waiting for dispatch admin approval.',
      );
    } catch (err) {
      setErrorBanner(formatUserFriendlyError(err, isUrdu));
    } finally {
      setSavingReg(false);
    }
  };

  const unreadCount = notifications.filter((n) => !n.isRead).length;
  const activeRides = bookings.filter((b) => !TERMINAL_STATUSES.includes(b.bookingStatus));
  const pastRides = bookings.filter((b) => TERMINAL_STATUSES.includes(b.bookingStatus));
  // Deduplicate by booking ID so no booking is ever counted twice
  const completedRides = dedupeBookingsById(
    bookings.filter((b) => b.bookingStatus === 'COMPLETED'),
  );
  const totalPassengersServed = completedRides.reduce((s, b) => s + Math.max(1, b.passengerCount || 1), 0);
  const sharedCollection = completedRides
    .filter((b) => !isReservedVehicleBooking(b))
    .reduce((s, b) => s + calculateBookingCollection(b), 0);
  const groupCollection = completedRides
    .filter((b) => isReservedVehicleBooking(b))
    .reduce((s, b) => s + calculateBookingCollection(b), 0);
  const grossEarnings = sharedCollection + groupCollection;
  const estimatedFuelTotal = Math.round(
    completedRides.reduce((s, b) => s + Math.max(0, b.distanceKm || 0), 0) *
      (platformSettings.fuelCostPerKmPkr ?? 8),
  );
  const netAfterFuelEarnings = grossEarnings - estimatedFuelTotal;
  const cashCollected = completedRides
    .filter((b) => b.paymentStatus === 'paid' && (!b.paymentMethod || b.paymentMethod === 'cash'))
    .reduce((s, b) => s + (b.paidAmount || calculateBookingCollection(b)), 0);
  const onlineCollected = completedRides
    .filter((b) => b.paymentStatus === 'paid' && Boolean(b.paymentMethod) && b.paymentMethod !== 'cash')
    .reduce((s, b) => s + (b.paidAmount || calculateBookingCollection(b)), 0);
  const commissionCut = Math.round(grossEarnings * (platformSettings.commissionPercent / 100));
  const netEarnings = Math.max(0, grossEarnings - commissionCut);
  const totalPaidOut = payouts.reduce((s, p) => s + (p.amount || 0), 0);
  const balanceDue = Math.max(0, netEarnings - totalPaidOut);

  const checkOpenRideConflict = (candidate: BookingRecord): string | null => {
    if (!driverRecord) return 'Driver profile not ready.';
    const current = bookings.filter((b) =>
      ['WAITING_FOR_DRIVER', 'WAITING_FOR_CUSTOMER_FARE_ACCEPTANCE', 'CONFIRMED', 'IN_PROGRESS'].includes(
        b.bookingStatus,
      ),
    );
    if (candidate.rideType === 'private' && current.length > 0) {
      return isUrdu ? 'پرائیویٹ سواری کے لیے پہلے موجودہ سواری مکمل کریں۔' : 'Finish your active ride before claiming a private ride.';
    }
    const occupied = current.reduce((s, b) => s + b.passengerCount, 0);
    if (occupied + candidate.passengerCount > driverRecord.vehicleCapacity) {
      return isUrdu
        ? `گنجائش سے زیادہ (${occupied + candidate.passengerCount}/${driverRecord.vehicleCapacity})`
        : `Exceeds seat capacity (${occupied + candidate.passengerCount}/${driverRecord.vehicleCapacity}).`;
    }
    for (const ex of current) {
      if (ex.rideType === 'private') {
        return isUrdu ? 'آپ کے پاس پہلے سے پرائیویٹ سواری ہے۔' : 'You already have an active private ride.';
      }
      if (!areSeatsCompatible(ex.seatingGroup, candidate.seatingGroup)) {
        return isUrdu
          ? 'سیٹنگ گروپ ٹکراؤ: مرد اور خواتین اکٹھے نہیں بٹھائے جا سکتے۔'
          : `Seating conflict: active ${ex.seatingGroup} ride cannot mix with ${candidate.seatingGroup}.`;
      }
    }
    return null;
  };

  const handleClaimOpenRide = async (b: BookingRecord) => {
    if (!driverRecord || !driverRecord.isActive) return;
    if (!walletEligible) {
      setErrorBanner(walletWarningText);
      setDriverTab('wallet');
      return;
    }
    const conflict = checkOpenRideConflict(b);
    if (conflict) {
      setErrorBanner(conflict);
      return;
    }
    setClaimingId(b.id);
    setErrorBanner('');
    setSuccessBanner('');
    try {
      await driverClaimOpenBooking(b, driverRecord);
      setSuccessBanner(
        isUrdu
          ? 'سواری آپ نے قبول کر لی! مسافر کے کرایہ تصدیق کرنے کا انتظار کریں۔'
          : 'Ride claimed! Waiting for the passenger to confirm the approved fare.',
      );
      setDriverTab('rides');
    } catch (err) {
      setErrorBanner(formatUserFriendlyError(err, isUrdu));
    } finally {
      setClaimingId(null);
    }
  };

  const handleStartRide = async (b: BookingRecord) => {
    if (startingId === b.id) return;
    setStartingId(b.id);
    setErrorBanner('');
    setSuccessBanner('');
    try {
      await driverAdvanceStatus(b, 'IN_PROGRESS', uid);
      if (gpsBookingId !== b.id) {
        startGpsSharing({ ...b, bookingStatus: 'IN_PROGRESS' }, true);
      }
      setSuccessBanner(
        isUrdu
          ? 'سواری شروع ہو گئی — لائیو GPS ٹریکنگ فعال ہے۔'
          : 'Ride Started — live GPS tracking active.',
      );
    } catch (e) {
      setErrorBanner(formatUserFriendlyError(e, isUrdu));
    } finally {
      setStartingId(null);
    }
  };

  const handleCompleteRide = async (b: BookingRecord) => {
    setCompletingId(b.id);
    setErrorBanner('');
    setSuccessBanner('');
    try {
      await stopGpsSharing(b.id);
      const res = await driverCompleteRideWithCommission(b);
      if (res.alreadyProcessed) {
        setSuccessBanner(
          isUrdu ? 'یہ سواری پہلے ہی مکمل ہو چکی ہے۔' : 'This ride was already completed and processed.',
        );
      } else if (res.shortfallAmount > 0) {
        setErrorBanner(
          isUrdu
            ? `سواری مکمل ہوئی۔ کمیشن Rs. ${res.commissionAmount} والیٹ بیلنس سے زیادہ تھا (بقیہ Rs. ${res.shortfallAmount} تصفیے کے لیے درج)۔ نئی سواریاں ری چارج تک بند ہیں۔`
            : `Ride completed. Commission Rs. ${res.commissionAmount} exceeded wallet balance (shortfall Rs. ${res.shortfallAmount} flagged for admin reconciliation). New ride requests are paused until recharged.`,
        );
      } else if (res.commissionAmount > 0) {
        setSuccessBanner(
          isUrdu
            ? `سواری مکمل! کمیشن Rs. ${res.deductedAmount} خود بخود کاٹا گیا۔ باقی والیٹ بیلنس: Rs. ${res.newBalance}`
            : `Ride completed! Commission Rs. ${res.deductedAmount} auto-deducted from prepaid wallet. Remaining balance: Rs. ${res.newBalance}.`,
        );
      } else {
        setSuccessBanner(isUrdu ? 'سواری مکمل ہو گئی۔' : 'Ride completed.');
      }
    } catch (e) {
      setErrorBanner(formatUserFriendlyError(e, isUrdu));
    } finally {
      setCompletingId(null);
    }
  };

  const handleConfirmCashPaid = async (b: BookingRecord) => {
    setErrorBanner('');
    setSuccessBanner('');
    const totalCollected = calculateBookingCollection(b);
    try {
      await driverMarkCashCollected(b);
      setSuccessBanner(
        isUrdu
          ? `نقد ادائیگی PKR ${totalCollected} کی تصدیق ہو گئی۔`
          : `Cash receipt confirmed for PKR ${totalCollected}.`,
      );
    } catch (err) {
      setErrorBanner(formatUserFriendlyError(err, isUrdu));
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F8F6] text-[#14201B] pb-12">
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-[#DCE3DF]">
        <div className="max-w-6xl mx-auto px-4 md:px-8 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <span className="text-lg font-extrabold tracking-tight text-[#0E4D3A] whitespace-nowrap shrink-0">
              {copy.brand}
            </span>
            <span className="text-xs text-[#52635B] whitespace-nowrap hidden sm:inline">
              {copy.driverPortal}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {permission === 'default' && (
              <button
                type="button"
                onClick={() => void enableAlerts()}
                className="hidden sm:inline-flex min-h-[38px] px-3 rounded-xl bg-[#FDF3E3] text-[#9A5806] text-xs font-semibold items-center gap-1 whitespace-nowrap"
              >
                <Bell className="w-3.5 h-3.5" />
                <span>{isUrdu ? 'الارٹس آن کریں' : 'Enable Alerts'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onSwitchToPassenger}
              className="min-h-[38px] px-3 rounded-xl border border-[#DCE3DF] text-xs font-semibold whitespace-nowrap"
            >
              {isUrdu ? 'مسافر ویو' : 'Passenger View'}
            </button>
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
              className="relative min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl hover:bg-[#F6F8F6]"
            >
              <Bell className="w-4 h-4 text-[#14201B]" />
              {unreadCount > 0 && (
                <span className="absolute top-1 right-1 min-w-[16px] h-4 px-1 rounded-full bg-[#C26E08] text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                  {unreadCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={onSignOut}
              aria-label="Sign out"
              className="min-h-[38px] px-3 rounded-xl border border-[#FECACA] text-[#991B1B] text-xs font-semibold inline-flex items-center gap-1"
            >
              <LogOut className="w-3.5 h-3.5" />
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
        {errorBanner && (
          <div className="rounded-xl bg-[#FEF2F2] border border-[#FECACA] px-4 py-3 text-sm text-[#991B1B]">
            {errorBanner}
          </div>
        )}
        {successBanner && (
          <div className="rounded-xl bg-[#E7F0EC] border border-[#BBD3C8] px-4 py-3 text-sm text-[#0E4D3A] inline-flex items-center gap-2">
            <Check className="w-4 h-4" />
            <span>{successBanner}</span>
          </div>
        )}
        {driverRecord?.isFrozen && (
          <div className="rounded-xl bg-[#FEF2F2] border border-[#FECACA] px-4 py-3 text-sm text-[#991B1B] space-y-1">
            <p className="font-bold">
              {isUrdu ? 'آپ کا ڈرائیور اکاؤنٹ منجمد ہے' : 'Driver Account Frozen for New Rides'}
            </p>
            <p className="text-xs">
              {isUrdu
                ? `وجہ: ${driverRecord.freezeReason || 'براہِ کرم ایڈمن سے رابطہ کریں۔'} نئی سواریاں بند ہیں، مگر جاری/تصدیق شدہ سواریاں متاثر نہیں ہوں گی۔`
                : `Reason: ${driverRecord.freezeReason || 'Please contact CARwaan admin.'} New ride requests are blocked. Active or already-confirmed rides are not interrupted.`}
            </p>
          </div>
        )}
        {gpsError && (
          <div className="rounded-xl bg-[#FDF3E3] border border-[#F3D39B] px-4 py-3 text-sm text-[#7C4A03]">
            {gpsError}
          </div>
        )}

        {/* Not registered yet OR pending / rejected */}
        {!driverRecord || driverRecord.approvalStatus !== 'approved' ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 bg-white border border-[#DCE3DF] rounded-2xl p-6 space-y-5">
              <div>
                <h1 className="text-2xl font-bold text-[#14201B]">
                  {driverRecord
                    ? driverRecord.approvalStatus === 'rejected'
                      ? copy.driverRejectedTitle
                      : copy.driverPendingTitle
                    : isUrdu
                      ? 'ڈرائیور رجسٹریشن فارم'
                      : 'Driver Registration'}
                </h1>
                <p className="text-sm text-[#52635B] mt-1">
                  {driverRecord
                    ? driverRecord.approvalStatus === 'rejected'
                      ? copy.driverRejectedBody
                      : copy.driverPendingBody
                    : isUrdu
                      ? 'اپنی گاڑی کی معلومات جمع کروائیں۔ ایڈمن کی منظوری کے بعد آپ سواریاں قبول کر سکیں گے۔'
                      : 'Submit your vehicle details below (bike, car, or rickshaw). Dispatch admin must approve your account before rides can be assigned.'}
                </p>
              </div>

              <form onSubmit={handleRegister} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-semibold mb-1.5">{copy.fullName}</label>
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
                    <label className="block text-sm font-semibold mb-1.5">{copy.phone}</label>
                    <input
                      type="tel"
                      required
                      maxLength={32}
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="03XX-XXXXXXX"
                      className="w-full min-h-[46px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3.5 text-sm font-mono tabular-nums"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-semibold mb-1.5">
                      {isUrdu ? 'قومی شناختی کارڈ (CNIC)' : 'CNIC Number'}
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={15}
                      value={cnic}
                      onChange={(e) => setCnic(formatPakistaniCnic(e.target.value))}
                      placeholder="17201-1234567-1"
                      className="w-full min-h-[46px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3.5 text-sm font-mono tabular-nums"
                    />
                    <p className="text-[11px] text-[#52635B] mt-1">
                      {isUrdu ? 'صرف ایڈمن تصدیق کے لیے، مسافروں کو نظر نہیں آئے گا۔' : 'Private — visible to admin for verification only.'}
                    </p>
                  </div>
                  <div>
                    <label className="block text-sm font-semibold mb-1.5">
                      {isUrdu ? 'تاریخِ پیدائش (18+)' : 'Date of Birth (Min Age 18)'}
                    </label>
                    <input
                      type="date"
                      required
                      value={dateOfBirth}
                      onChange={(e) => setDateOfBirth(e.target.value)}
                      className="w-full min-h-[46px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3.5 text-sm font-mono"
                    />
                    {dateOfBirth && (
                      <p className={`text-[11px] mt-1 font-medium ${isAtLeastAge18(dateOfBirth) ? 'text-[#0E4D3A]' : 'text-[#991B1B]'}`}>
                        {(() => {
                          const age = calculateAgeYears(dateOfBirth);
                          if (age === null || age < 0) return isUrdu ? 'درست تاریخ درج کریں۔' : 'Enter a valid date.';
                          return isAtLeastAge18(dateOfBirth)
                            ? isUrdu ? `عمر: ${age} سال (اہل)` : `Age: ${age} years (eligible)`
                            : isUrdu ? `عمر: ${age} سال (کم از کم 18 سال ضروری)` : `Age: ${age} years (must be 18+)`;
                        })()}
                      </p>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-sm font-semibold mb-1.5">
                      {isUrdu ? 'گاڑی کی قسم' : 'Vehicle Type'}
                    </label>
                    <select
                      value={vehicleType}
                      onChange={(e) => {
                        const vt = e.target.value as VehicleType;
                        setVehicleType(vt);
                        if (vt === 'bike') setVehicleCapacity(1);
                      }}
                      className="w-full min-h-[46px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 text-sm"
                    >
                      <option value="bike">{isUrdu ? 'بائیک (Bike)' : 'Bike'}</option>
                      <option value="car">{isUrdu ? 'کار (Car)' : 'Car'}</option>
                      <option value="auto_rickshaw">{isUrdu ? 'رکشہ (Rickshaw)' : 'Rickshaw'}</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-semibold mb-1.5">
                      {isUrdu ? 'رجسٹریشن نمبر' : 'Registration No.'}
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={40}
                      value={vehicleRegistration}
                      onChange={(e) => setVehicleRegistration(e.target.value)}
                      placeholder="NWR-1234"
                      className="w-full min-h-[46px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3.5 text-sm font-mono uppercase"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-semibold mb-1.5">
                      {isUrdu ? 'گنجائش (سیٹیں)' : 'Seat Capacity'}
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={platformSettings.maxPassengerCapacity ?? 8}
                      required
                      value={vehicleCapacity}
                      onChange={(e) =>
                        setVehicleCapacity(
                          Math.max(1, Math.min(platformSettings.maxPassengerCapacity ?? 8, Number(e.target.value) || 1)),
                        )
                      }
                      className="w-full min-h-[46px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3.5 text-sm font-mono tabular-nums"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-semibold mb-1.5">
                    {isUrdu ? 'سیٹنگ کی تفصیل' : 'Existing Seating Notes'}
                  </label>
                  <textarea
                    rows={2}
                    maxLength={300}
                    value={seatingNotes}
                    onChange={(e) => setSeatingNotes(e.target.value)}
                    className="w-full rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] p-3 text-sm"
                  />
                </div>

                <button
                  type="submit"
                  disabled={savingReg}
                  className="min-h-[48px] px-6 rounded-xl bg-[#0E4D3A] text-white text-sm font-semibold hover:bg-[#0B3E2F]"
                >
                  {savingReg
                    ? '...'
                    : driverRecord
                      ? isUrdu
                        ? 'تفصیل اپڈیٹ کریں'
                        : 'Update Registration Details'
                      : isUrdu
                        ? 'رجسٹریشن جمع کروائیں'
                        : 'Submit Registration'}
                </button>
              </form>
            </div>

            <div className="lg:col-span-5 bg-white border border-[#DCE3DF] rounded-2xl p-6 space-y-4">
              <h2 className="text-lg font-bold text-[#14201B] inline-flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-[#0E4D3A]" />
                <span>{isUrdu ? 'ڈرائیور اصول' : 'Driver Rules'}</span>
              </h2>
              <ul className="space-y-3 text-sm text-[#52635B] leading-relaxed">
                <li>· {isUrdu ? 'کوئی ڈرائیور خود کو منظور نہیں کر سکتا۔' : 'Drivers cannot approve their own registration.'}</li>
                <li>· {isUrdu ? 'مرد اور خواتین کو ایک ہی نشست میں نہ بٹھائیں۔' : 'Keep vehicle seating separation intact — never mix men and women in the same section.'}</li>
                <li>· {isUrdu ? 'کرایہ صرف ایڈمن کی منظوری سے طے ہوگا۔' : 'Fares are set and approved strictly by dispatch admin.'}</li>
                <li>· {isUrdu ? 'لائیو جی پی ایس صرف فعال سواری کے دوران شیئر ہوتا ہے۔' : 'Live GPS sharing runs only during active confirmed rides and stops on completion.'}</li>
              </ul>
              {driverRecord && (
                <div className="pt-3 border-t border-[#DCE3DF] text-xs text-[#52635B] space-y-1">
                  <p>
                    {isUrdu ? 'منظوری کی حیثیت:' : 'Approval status:'}{' '}
                    <strong className="text-[#9A5806] uppercase">{driverRecord.approvalStatus}</strong>
                  </p>
                  <p>
                    {isUrdu ? 'فعال:' : 'Active:'}{' '}
                    <strong>{driverRecord.isActive ? (isUrdu ? 'جی ہاں' : 'Yes') : isUrdu ? 'نہیں' : 'No'}</strong>
                  </p>
                </div>
              )}
            </div>
          </div>
        ) : (
          /* Approved Driver Active Console */
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white border border-[#DCE3DF] rounded-2xl p-5">
              <div>
                <h1 className="text-xl font-bold text-[#14201B]">{driverRecord.fullName}</h1>
                <p className="text-xs text-[#52635B] mt-0.5 tabular-nums">
                  {driverRecord.vehicleRegistration} · {driverRecord.vehicleType} · Capacity {driverRecord.vehicleCapacity}
                </p>
              </div>
              <div className="flex flex-col sm:items-end gap-1">
                <div className="text-sm font-semibold">
                  {driverRecord.isActive ? (
                    <span className="text-[#0E4D3A]">{isUrdu ? 'فعال ڈرائیور' : 'Active & Available'}</span>
                  ) : (
                    <span className="text-[#9A5806]">{isUrdu ? 'غیر فعال (ایڈمن سے رابطہ کریں)' : 'Paused by Admin'}</span>
                  )}
                </div>
                {ratings.length > 0 && (
                  <p className="text-xs font-semibold text-[#9A5806] inline-flex items-center gap-1 tabular-nums">
                    <Star className="w-3.5 h-3.5 fill-[#C26E08] text-[#C26E08]" />
                    <span>
                      {(ratings.reduce((sum, r) => sum + r.rating, 0) / ratings.length).toFixed(1)} ({ratings.length}{' '}
                      {isUrdu ? 'ریٹنگز' : ratings.length === 1 ? 'rating' : 'ratings'})
                    </span>
                  </p>
                )}
              </div>
            </div>

            {/* Persistent Prepaid Commission Wallet Warning Banner */}
            {walletLoaded && !walletEligible && (
              <div className="rounded-2xl bg-[#FEF2F2] border border-[#FECACA] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm text-[#991B1B]">
                <div className="space-y-0.5">
                  <p className="font-bold">{walletWarningText}</p>
                  <p className="text-xs">
                    {isUrdu
                      ? `موجودہ والیٹ بیلنس: Rs. ${walletBalance} · پہلے سے تصدیق شدہ اور جاری سواریاں متاثر نہیں ہوں گی۔`
                      : `Remaining wallet balance: Rs. ${walletBalance} · Already-confirmed and active rides are not interrupted.`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDriverTab('wallet')}
                  className="min-h-[40px] px-4 rounded-xl bg-[#991B1B] text-white text-xs font-semibold shrink-0"
                >
                  {isUrdu ? 'والیٹ دیکھیں' : 'Open Wallet'}
                </button>
              </div>
            )}

            {walletLoaded && walletEligible && walletNearLow && (
              <div className="rounded-2xl bg-[#FDF3E3] border border-[#F3D39B] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-[#7C4A03]">
                <span>
                  {isUrdu
                    ? `کم بیلنس انتباہ: CARwaan والیٹ میں Rs. ${walletBalance} باقی ہیں۔ نئی سواریاں جاری رکھنے کے لیے جلد ری چارج کریں (حد: Rs. ${minWalletThreshold})۔`
                    : `Low wallet balance: Rs. ${walletBalance} remaining (close to Rs. ${minWalletThreshold} minimum limit). Recharge soon to keep receiving new rides.`}
                </span>
                <button
                  type="button"
                  onClick={() => setDriverTab('wallet')}
                  className="font-bold text-[#9A5806] hover:underline shrink-0"
                >
                  {isUrdu ? 'والیٹ دیکھیں' : 'View Wallet'}
                </button>
              </div>
            )}

            {/* Driver Console Tabs */}
            <div className="flex flex-wrap gap-2 border-b border-[#DCE3DF] pb-2">
              {(
                [
                  ['open', isUrdu ? `دستیاب سواریاں (${openBookings.length})` : `Available Rides (${openBookings.length})`],
                  ['rides', isUrdu ? `میری سواریاں (${activeRides.length})` : `My Rides (${activeRides.length})`],
                  [
                    'wallet',
                    isUrdu
                      ? `CARwaan والیٹ (Rs. ${walletBalance})`
                      : `CARwaan Wallet (Rs. ${walletBalance})`,
                  ],
                  ['earnings', isUrdu ? 'سواری آمدنی (Earnings)' : 'Ride Earnings'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setDriverTab(key)}
                  className={`min-h-[40px] px-4 rounded-xl text-xs font-semibold transition-colors inline-flex items-center gap-1.5 ${
                    driverTab === key
                      ? 'bg-[#0E4D3A] text-white'
                      : key === 'wallet' && walletLoaded && !walletEligible
                        ? 'bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B]'
                        : 'bg-white border border-[#DCE3DF] text-[#52635B] hover:text-[#14201B]'
                  }`}
                >
                  <span>{label}</span>
                  {key === 'wallet' && walletLoaded && !walletEligible && (
                    <span className="w-2 h-2 rounded-full bg-[#991B1B]" />
                  )}
                </button>
              ))}
            </div>

            {driverTab === 'wallet' && (
              <DriverWalletPanel
                wallet={driverWallet}
                transactions={walletTransactions}
                platformSettings={platformSettings}
                language={language}
              />
            )}

            {driverTab === 'open' && (
              <div className="space-y-4">
                {!driverRecord.isActive ? (
                  <div className="bg-white border border-[#DCE3DF] rounded-2xl p-6 text-sm text-[#9A5806]">
                    {isUrdu
                      ? 'آپ کا اکاؤنٹ فی الحال غیر فعال ہے۔ کھلی سواریاں قبول کرنے کے لیے ایڈمن سے رابطہ کریں۔'
                      : 'Your account is paused by admin. You cannot view or bid on open rides right now.'}
                  </div>
                ) : !walletEligible ? (
                  <div className="bg-white border border-[#FECACA] rounded-2xl p-6 space-y-3 text-sm text-[#991B1B]">
                    <p className="font-bold">{walletWarningText}</p>
                    <p className="text-xs text-[#52635B]">
                      {isUrdu
                        ? `موجودہ پیشگی والیٹ بیلنس: Rs. ${walletBalance} (نئی سواریوں کے لیے Rs. ${minWalletThreshold} سے زیادہ ہونا ضروری ہے)۔`
                        : `Current prepaid wallet balance: Rs. ${walletBalance}. Balance must be above Rs. ${minWalletThreshold} (with no pending shortfall) to receive new ride requests.`}
                    </p>
                    <button
                      type="button"
                      onClick={() => setDriverTab('wallet')}
                      className="min-h-[42px] px-4 rounded-xl bg-[#0E4D3A] text-white text-xs font-semibold"
                    >
                      {isUrdu ? 'ری چارج کی ہدایات اور والیٹ کھولیں' : 'View Recharge Instructions & Wallet'}
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                    <div className="lg:col-span-7 bg-white border border-[#DCE3DF] rounded-2xl p-4 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <h2 className="text-sm font-bold text-[#14201B] inline-flex items-center gap-1.5">
                          <MapPin className="w-4 h-4 text-[#0E4D3A]" />
                          <span>
                            {isUrdu
                              ? `نقشے پر دستیاب سواریاں (${openBookings.length})`
                              : `Live Ride Requests Map (${openBookings.length})`}
                          </span>
                        </h2>
                        <span className="text-[11px] font-mono text-[#0E4D3A]">
                          PKR {platformSettings.minFarePkr ?? 40} ({platformSettings.minDistanceKm ?? 2}km) + PKR {platformSettings.perKmRatePkr ?? 10}/km
                        </span>
                      </div>
                      <OpenRidesMap
                        bookings={openBookings}
                        selectedId={selectedOpenId}
                        onSelect={(b) => setSelectedOpenId(b.id)}
                        language={language}
                        heightClass="h-72 md:h-96"
                      />
                    </div>

                    <div className="lg:col-span-5 space-y-3 max-h-[540px] overflow-y-auto pr-0.5">
                      {openBookings.length === 0 ? (
                        <div className="bg-white border border-[#DCE3DF] rounded-2xl p-8 text-center text-sm text-[#52635B]">
                          {isUrdu
                            ? 'ابھی کوئی نئی سواری دستیاب نہیں ہے۔ جیسے ہی کوئی مسافر درخواست کرے گا، نقشے پر نظر آئے گی۔'
                            : 'No open ride requests right now. New passenger requests appear here and on the map instantly.'}
                        </div>
                      ) : (
                        openBookings.map((b) => (
                          <DriverOpenRideCard
                            key={b.id}
                            booking={b}
                            driver={driverRecord}
                            platformSettings={platformSettings}
                            selected={selectedOpenId === b.id}
                            conflict={checkOpenRideConflict(b)}
                            walletEligible={walletEligible && !driverRecord.isFrozen}
                            walletWarning={
                              driverRecord.isFrozen
                                ? driverRecord.freezeReason || (isUrdu ? 'آپ کا اکاؤنٹ منجمد ہے۔' : 'Your account is frozen for new rides.')
                                : walletWarningText
                            }
                            language={language}
                            onSelect={() => setSelectedOpenId(b.id)}
                            onSuccess={(msg) => setSuccessBanner(msg)}
                            onError={(msg) => setErrorBanner(msg)}
                          />
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {driverTab === 'earnings' && (
              <div className="space-y-5">
                <DriverEarningsCalculator
                  vehicleCapacity={driverRecord.vehicleCapacity}
                  vehicleType={driverRecord.vehicleType}
                  platformSettings={platformSettings}
                  language={language}
                />
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  {[
                    { label: isUrdu ? 'کل مسافر (مکمل)' : 'Total Passengers', val: `${totalPassengersServed}` },
                    { label: isUrdu ? 'مشترکہ سواری وصولی' : 'Shared Collections', val: `PKR ${sharedCollection}` },
                    { label: isUrdu ? 'گروپ / فیملی وصولی' : 'Group / Family Collections', val: `PKR ${groupCollection}` },
                    { label: isUrdu ? 'کل ٹرپ آمدنی' : 'Total Trip Revenue', val: `PKR ${grossEarnings}` },
                    { label: isUrdu ? 'تخمینہ فیول خرچ' : 'Est. Fuel Expense', val: `−PKR ${estimatedFuelTotal}` },
                    { label: isUrdu ? 'فیول کے بعد خالص آمدنی' : 'Est. Net After Fuel', val: `PKR ${netAfterFuelEarnings}` },
                    {
                      label: isUrdu
                        ? `کمیشن (${platformSettings.commissionPercent}%)`
                        : `Commission (${platformSettings.commissionPercent}%)`,
                      val: `PKR ${commissionCut}`,
                    },
                    { label: isUrdu ? 'باقی ادا طلب' : 'Balance Due', val: `PKR ${balanceDue}` },
                  ].map((card) => (
                    <div key={card.label} className="bg-white border border-[#DCE3DF] rounded-2xl p-4 space-y-1">
                      <p className="text-xs text-[#52635B]">{card.label}</p>
                      <p className="text-lg font-bold font-mono tabular-nums text-[#14201B]">{card.val}</p>
                    </div>
                  ))}
                </div>
                <div className="bg-white border border-[#DCE3DF] rounded-2xl p-4 text-xs text-[#52635B] flex flex-wrap gap-x-6 gap-y-1.5">
                  <span>
                    {isUrdu ? 'نقد وصول شدہ:' : 'Cash collected:'}{' '}
                    <strong className="font-mono text-[#0E4D3A]">PKR {cashCollected}</strong>
                  </span>
                  <span>
                    {isUrdu ? 'آن لائن ادائیگیاں:' : 'Online payments received:'}{' '}
                    <strong className="font-mono text-[#0E4D3A]">PKR {onlineCollected}</strong>
                  </span>
                  <span>
                    {isUrdu ? 'ایڈمن سے ادا شدہ:' : 'Total settled:'}{' '}
                    <strong className="font-mono text-[#14201B]">PKR {totalPaidOut}</strong>
                  </span>
                  <span>
                    {isUrdu ? 'مکمل سواریاں:' : 'Completed rides:'}{' '}
                    <strong className="font-mono">{completedRides.length}</strong>
                  </span>
                </div>

                <div className="bg-white border border-[#DCE3DF] rounded-2xl p-5 space-y-3">
                  <h2 className="text-sm font-bold text-[#14201B] inline-flex items-center gap-2">
                    <Wallet className="w-4 h-4 text-[#0E4D3A]" />
                    <span>{isUrdu ? 'ادائیگیوں کا ریکارڈ' : 'Settlement History'}</span>
                  </h2>
                  {payouts.length === 0 ? (
                    <p className="text-xs text-[#52635B]">
                      {isUrdu ? 'ابھی کوئی ادائیگی ریکارڈ نہیں ہوئی۔' : 'No settlements recorded yet.'}
                    </p>
                  ) : (
                    <div className="divide-y divide-[#DCE3DF]">
                      {payouts.map((p) => (
                        <div key={p.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                          <div>
                            <p className="font-semibold text-[#14201B]">
                              <span className="uppercase">{p.method}</span>
                              {p.settlementId ? (
                                <span className="font-mono text-[11px] text-[#52635B] ml-2">
                                  {p.settlementId}
                                </span>
                              ) : null}
                            </p>
                            <p className="text-[#52635B]">
                              {p.settlementDate || formatDateTime(p.createdAt)}
                              {p.recordedByName ? ` · By ${p.recordedByName}` : ''}
                              {p.reference ? ` · Ref: ${p.reference}` : ''}
                              {p.note ? ` · ${p.note}` : ''}
                            </p>
                          </div>
                          <span className="font-mono font-bold text-[#0E4D3A] tabular-nums">
                            PKR {p.amount}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {driverTab === 'rides' && (
            <>
            {activeRides.length === 0 ? (
              <div className="bg-white border border-[#DCE3DF] rounded-2xl p-8 text-center text-sm text-[#52635B]">
                {isUrdu
                  ? 'ابھی کوئی تصدیق شدہ سواری نہیں ہے۔ دستیاب سواریوں سے پیشکش بھیجیں یا قبول کریں۔'
                  : 'No confirmed rides right now. Accept or send an offer from Available Rides to get started.'}
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {activeRides.map((b) => {
                  const isSharingThis = gpsBookingId === b.id;
                  const canTrack = TRACKING_ACTIVE_STATUSES.includes(b.bookingStatus);
                  return (
                    <div key={b.id} className="bg-white border border-[#DCE3DF] rounded-2xl p-5 space-y-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-base font-bold text-[#14201B]">
                            {b.pickupLocation} → {b.destination}
                          </p>
                          <p className="text-xs text-[#52635B] mt-0.5 tabular-nums">
                            {b.passengerName} · {b.passengerPhone} · {b.passengerCount} pax ·{' '}
                            {isUrdu ? SEATING_LABELS[b.seatingGroup].ur : SEATING_LABELS[b.seatingGroup].en} ·{' '}
                            {isUrdu ? RIDE_TYPE_LABELS[b.rideType].ur : RIDE_TYPE_LABELS[b.rideType].en}
                          </p>
                        </div>
                        <BookingStatusText status={b.bookingStatus} language={language} />
                      </div>

                      <div className="text-xs text-[#52635B] border-t border-[#DCE3DF] pt-3 flex flex-wrap gap-x-4 gap-y-1">
                        <span className="font-mono tabular-nums">
                          {isUrdu ? 'منظور شدہ کرایہ:' : 'Approved fare:'}{' '}
                          <strong className="text-[#14201B]">PKR {b.finalFare}</strong>
                        </span>
                        {b.scheduledTime && (
                          <span className="font-semibold text-[#0E4D3A]">
                            {isUrdu ? 'وقت: ' : 'Scheduled: '}
                            {formatScheduledTime(b.scheduledTime)}
                          </span>
                        )}
                        {b.notes && <span>Note: {b.notes}</span>}
                      </div>

                      {/* Accept / Decline */}
                      {b.bookingStatus === 'WAITING_FOR_DRIVER' && (
                        <div className="grid grid-cols-2 gap-3">
                          <button
                            type="button"
                            onClick={() => driverRespondAssignment(b, true, 'Accepted').catch((e) => setErrorBanner(formatUserFriendlyError(e, isUrdu)))}
                            className="min-h-[46px] rounded-xl bg-[#0E4D3A] text-white text-sm font-semibold"
                          >
                            {copy.acceptRide}
                          </button>
                          <button
                            type="button"
                            onClick={() => driverRespondAssignment(b, false, 'Unavailable').catch((e) => setErrorBanner(formatUserFriendlyError(e, isUrdu)))}
                            className="min-h-[46px] rounded-xl border border-[#FECACA] text-[#991B1B] text-sm font-semibold"
                          >
                            {copy.declineRide}
                          </button>
                        </div>
                      )}

                      {/* Start / Complete & Live GPS */}
                      {canTrack && (
                        <div className="space-y-3">
                          <div className="rounded-xl bg-[#F6F8F6] border border-[#DCE3DF] p-3 flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-medium text-[#14201B] inline-flex items-center gap-1.5">
                              <Navigation
                                className={`w-4 h-4 ${
                                  isSharingThis && gpsStatus === 'active'
                                    ? 'text-[#0E4D3A]'
                                    : isSharingThis && gpsStatus === 'retrying'
                                      ? 'text-[#C26E08]'
                                      : 'text-[#52635B]'
                                }`}
                              />
                              <span>
                                {isSharingThis
                                  ? gpsStatus === 'retrying'
                                    ? isUrdu
                                      ? 'سگنل کمزور — دوبارہ کوشش...'
                                      : 'Signal weak — retrying'
                                    : isUrdu
                                      ? 'GPS لائیو'
                                      : 'GPS Live'
                                  : copy.gpsStopped}
                                {isSharingThis && liveLoc?.bookingId === b.id && liveLoc.accuracy > 0
                                  ? ` (±${Math.round(liveLoc.accuracy)}m)`
                                  : ''}
                              </span>
                            </span>
                            <button
                              type="button"
                              onClick={() => (isSharingThis ? stopGpsSharing(b.id) : startGpsSharing(b))}
                              className={`min-h-[40px] px-3.5 rounded-xl text-xs font-semibold ${
                                isSharingThis
                                  ? 'bg-[#991B1B] text-white'
                                  : 'bg-[#0E4D3A] text-white'
                              }`}
                            >
                              {isSharingThis ? copy.stopGps : copy.shareGps}
                            </button>
                          </div>

                          {gpsError && (isSharingThis || b.bookingStatus === 'IN_PROGRESS') && (
                            <p className="text-[11px] text-[#991B1B]">{gpsError}</p>
                          )}

                          {b.bookingStatus === 'IN_PROGRESS' && b.startedAt && (
                            <p className="text-[11px] text-[#0E4D3A] font-medium">
                              {isUrdu
                                ? `شروع ہوا: ${formatDateTime(b.startedAt)}`
                                : `Started: ${formatDateTime(b.startedAt)}`}
                            </p>
                          )}

                          {b.bookingStatus === 'CONFIRMED' && (
                            <button
                              type="button"
                              disabled={startingId === b.id}
                              onClick={() => void handleStartRide(b)}
                              className="w-full min-h-[46px] rounded-xl bg-[#0E4D3A] text-white text-sm font-semibold disabled:opacity-60"
                            >
                              {startingId === b.id
                                ? isUrdu
                                  ? 'سواری شروع ہو رہی ہے...'
                                  : 'Starting...'
                                : copy.startRide}
                            </button>
                          )}
                          {b.bookingStatus === 'IN_PROGRESS' && (
                            <button
                              type="button"
                              disabled={completingId === b.id}
                              onClick={() => void handleCompleteRide(b)}
                              className="w-full min-h-[46px] rounded-xl bg-[#14201B] text-white text-sm font-semibold disabled:opacity-60"
                            >
                              {completingId === b.id
                                ? isUrdu
                                  ? 'مکمل کیا جا رہا ہے...'
                                  : 'Completing & deducting commission...'
                                : copy.completeRide}
                            </button>
                          )}
                        </div>
                      )}

                      <div className="flex flex-wrap gap-2">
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
                          className="min-h-[42px] px-4 rounded-xl border border-[#DCE3DF] text-xs font-semibold inline-flex items-center gap-1.5"
                        >
                          <MapPin className="w-4 h-4 text-[#0E4D3A]" />
                          <span>{copy.viewMap}</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {pastRides.length > 0 && (
              <div className="space-y-3 pt-4 border-t border-[#DCE3DF]">
                <h2 className="text-sm font-semibold text-[#52635B] inline-flex items-center gap-1.5">
                  <Clock className="w-4 h-4" />
                  <span>{isUrdu ? 'پچھلی سواریاں' : 'Previous Rides'}</span>
                </h2>
                <div className="bg-white border border-[#DCE3DF] rounded-2xl divide-y divide-[#DCE3DF]">
                  {pastRides.map((b) => (
                    <div key={b.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <p className="text-sm font-semibold text-[#14201B]">
                          {b.pickupLocation} → {b.destination}
                        </p>
                        <p className="text-xs text-[#52635B] tabular-nums">
                          {formatDateTime(b.createdAt)} · PKR {calculateBookingCollection(b)}
                          {b.seatingGroup !== 'family' && b.passengerCount > 1
                            ? ` (${b.passengerCount} × ${b.finalFare})`
                            : ''}
                          {b.commissionAmount && b.commissionAmount > 0
                            ? isUrdu
                              ? ` · کمیشن: Rs. ${b.commissionAmount}`
                              : ` · Commission: Rs. ${b.commissionAmount}`
                            : ''}
                        </p>
                        {b.bookingStatus === 'COMPLETED' && b.paymentStatus === 'paid' && (
                          <p className="text-[11px] font-semibold text-[#0E4D3A] mt-0.5">
                            {isUrdu
                              ? `رسید: PKR ${b.paidAmount || calculateBookingCollection(b)} نقد ادا شدہ`
                              : `Receipt: Cash paid PKR ${b.paidAmount || calculateBookingCollection(b)}`}
                          </p>
                        )}
                        {b.bookingStatus === 'COMPLETED' && b.commissionStatus === 'reconciliation_required' && (
                          <p className="text-[11px] font-semibold text-[#991B1B] mt-0.5">
                            {isUrdu
                              ? 'کمیشن تصفیہ باقی ہے — والیٹ چیک کریں۔'
                              : 'Commission shortfall flagged for admin reconciliation.'}
                          </p>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {b.bookingStatus === 'COMPLETED' && b.paymentStatus !== 'paid' && b.finalFare > 0 && (
                          <button
                            type="button"
                            onClick={() => void handleConfirmCashPaid(b)}
                            className="min-h-[36px] px-3 rounded-lg bg-[#0E4D3A] text-white text-xs font-semibold"
                          >
                            {isUrdu ? 'نقد وصول کی تصدیق' : `Confirm Cash Paid`}
                          </button>
                        )}
                        <BookingStatusText status={b.bookingStatus} language={language} />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
            </>
            )}
          </div>
        )}
      </main>

      {chatBooking && (
        <RideChatModal
          booking={chatBooking}
          currentUid={uid}
          currentName={driverRecord?.fullName || fullName || 'Driver'}
          currentRole="driver"
          language={language}
          onClose={() => setChatBooking(null)}
        />
      )}

      {mapBooking && (() => {
        const liveMapBooking = bookings.find((row) => row.id === mapBooking.id) || mapBooking;
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
            <div className="w-full max-w-2xl bg-white border border-[#DCE3DF] rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-lg font-bold text-[#14201B]">{copy.viewMap}</h3>
                  <p className="text-xs text-[#52635B]">
                    {liveMapBooking.pickupLocation} → {liveMapBooking.destination}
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
              <p className="text-xs text-[#52635B]">
                {paxLoc && paxLoc.sharingActive
                  ? isUrdu
                    ? 'نیلا پن (U) مسافر کی لائیو لوکیشن دکھا رہا ہے۔'
                    : 'Blue pin (U) shows the passenger’s live GPS location.'
                  : isUrdu
                    ? 'مسافر کی لائیو لوکیشن موصول ہونے کا انتظار ہے — پک اپ پن (P) دکھایا جا رہا ہے۔'
                    : 'Waiting for passenger’s live GPS — showing pickup landmark (P).'}
              </p>
              <RideMap
                pickupLat={liveMapBooking.pickupLat}
                pickupLng={liveMapBooking.pickupLng}
                pickupLabel={liveMapBooking.pickupLocation}
                destLat={liveMapBooking.destLat}
                destLng={liveMapBooking.destLng}
                destLabel={liveMapBooking.destination}
                driverLocation={liveLoc}
                passengerLocation={paxLoc}
                heightClass="h-80"
                language={language}
              />
            </div>
          </div>
        );
      })()}
    </div>
  );
};
