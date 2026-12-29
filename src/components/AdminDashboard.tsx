import React, { useEffect, useMemo, useState } from 'react';
import {
  LayoutDashboard,
  ClipboardList,
  Users,
  Map as MapIcon,
  QrCode,
  LogOut,
  MessageSquare,
  Check,
  AlertTriangle,
  Plus,
  Flag,
  Star,
  Wallet,
  Shield,
  History,
  Zap,
  X,
  Moon,
  Sun,
  Landmark,
  Lock,
  Unlock,
} from 'lucide-react';
import {
  areSeatsCompatible,
  DEFAULT_PILOT_ROUTE,
  REPORT_CATEGORY_LABELS,
  REPORT_STATUS_LABELS,
  RIDE_TYPE_LABELS,
  SEATING_LABELS,
  STATUS_LABELS,
} from '../lib/constants';
import {
  adminMarkBookingPaymentPaid,
  adminRecordPayout,
  adminSaveDispatcher,
  adminSaveFareRule,
  adminSavePlatformSettings,
  adminSaveRoute,
  adminSeedPilotRoute,
  adminSetDriverFreeze,
  adminSetUserFreeze,
  adminUpdateBooking,
  adminUpdateDriver,
  adminUpdateDriverReport,
  computeFareFromRule,
  DEFAULT_PLATFORM_SETTINGS,
  findMatchingFareRule,
  formatDateTime,
  formatScheduledTime,
  generateSettlementId,
  subscribeAdminBookings,
  subscribeAdminDrivers,
  subscribeAdminDriverWallets,
  subscribeAdminPayouts,
  subscribeAdminRatings,
  subscribeAdminReports,
  subscribeAdminUsers,
  subscribeAdminWalletTransactions,
  subscribeAllDriverLocations,
  subscribeAllPassengerLocations,
  subscribeAuditLogs,
  subscribeDispatchers,
  subscribeFareHistory,
  subscribePlatformSettings,
  toMillis,
  writeAuditLog,
  type AuditActor,
} from '../lib/firestoreService';
import { formatUserFriendlyError } from '../lib/firebase';
import { getCopy } from '../lib/i18n';
import { BookingStatusText } from './StatusText';
import { RideChatModal } from './RideChatModal';
import { RideMap } from './RideMap';
import { AdminWalletsPanel } from './AdminWalletsPanel';
import { AdminLocalitiesPanel } from './AdminLocalitiesPanel';
import {
  buildSampleFareChart,
  calculateBookingCollection,
  calculateBookingFareSummary,
  dedupeBookingsById,
  isReservedVehicleBooking,
  resolveFareConfig,
} from '../lib/fareEngine';
import { calculateAgeYears, isValidPakistaniCnic } from '../lib/validation';
import {
  computeWalletStatus,
  DEFAULT_WALLET_PAYMENT_INSTRUCTIONS,
  isWalletEligibleForNewRides,
  resolveMinWalletThreshold,
} from '../lib/walletEngine';
import type {
  AuditLogRecord,
  AuditTargetType,
  BookingRecord,
  BookingStatus,
  DispatcherRecord,
  DriverLocationRecord,
  DriverPayoutRecord,
  DriverRatingRecord,
  DriverRecord,
  DriverReportRecord,
  DriverReportStatus,
  DriverWalletRecord,
  FareHistoryRecord,
  FareRoundingMode,
  FareRuleRecord,
  FareVehicleType,
  GroupPricingMode,
  Language,
  PassengerLocationRecord,
  PayoutMethod,
  PlatformSettings,
  PrivatePricingMode,
  RideType,
  RouteRecord,
  UserProfile,
  WalletTransactionRecord,
} from '../lib/types';

type AdminTab =
  | 'overview'
  | 'bookings'
  | 'drivers'
  | 'wallets'
  | 'earnings'
  | 'safety'
  | 'routes'
  | 'live'
  | 'dispatchers'
  | 'audit'
  | 'setup';

type QueueFilter = 'exceptions' | 'open' | 'confirmed' | 'in_progress' | 'completed' | 'cancelled' | 'all';

const VEHICLE_TYPE_LABELS: Record<FareVehicleType, string> = {
  any: 'Any Vehicle',
  bike: 'Bike',
  car: 'Car',
  auto_rickshaw: 'Rickshaw',
};

interface Props {
  uid: string;
  adminName: string;
  accessRole?: 'admin' | 'dispatcher';
  dispatcherRecord?: DispatcherRecord | null;
  routes: RouteRecord[];
  fareRules: FareRuleRecord[];
  onRefreshCatalog: () => Promise<void>;
  language: Language;
  onToggleLanguage: (lang: Language) => void;
  onSignOut: () => void;
  onOpenQr: () => void;
  onSwitchToPassenger: () => void;
  theme: 'light' | 'black';
  onToggleTheme: () => void;
}

export const AdminDashboard: React.FC<Props> = ({
  uid,
  adminName,
  accessRole = 'admin',
  dispatcherRecord = null,
  routes,
  fareRules,
  onRefreshCatalog,
  language,
  onToggleLanguage,
  onSignOut,
  onOpenQr,
  onSwitchToPassenger,
  theme,
  onToggleTheme,
}) => {
  const copy = getCopy(language);
  const isUrdu = language === 'ur';

  const isFullAdmin = accessRole !== 'dispatcher';
  const canApproveBookings = isFullAdmin || Boolean(dispatcherRecord?.canApproveBookings);
  const canManageFares = isFullAdmin || Boolean(dispatcherRecord?.canManageFares);
  const canSettleFinances = isFullAdmin || Boolean(dispatcherRecord?.canSettleFinances);

  const actor: AuditActor = useMemo(
    () => ({ uid, name: adminName, role: isFullAdmin ? 'admin' : 'dispatcher' }),
    [uid, adminName, isFullAdmin],
  );

  const [tab, setTab] = useState<AdminTab>(isFullAdmin ? 'overview' : 'bookings');
  const [bookings, setBookings] = useState<BookingRecord[]>([]);
  const [drivers, setDrivers] = useState<DriverRecord[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [locations, setLocations] = useState<DriverLocationRecord[]>([]);
  const [passengerLocations, setPassengerLocations] = useState<PassengerLocationRecord[]>([]);
  const [ratings, setRatings] = useState<DriverRatingRecord[]>([]);
  const [reports, setReports] = useState<DriverReportRecord[]>([]);
  const [payouts, setPayouts] = useState<DriverPayoutRecord[]>([]);
  const [driverWallets, setDriverWallets] = useState<DriverWalletRecord[]>([]);
  const [walletTransactions, setWalletTransactions] = useState<WalletTransactionRecord[]>([]);
  const [walletFocusDriverId, setWalletFocusDriverId] = useState('');
  const [fareHistory, setFareHistory] = useState<FareHistoryRecord[]>([]);
  const [dispatchers, setDispatchers] = useState<DispatcherRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);

  const [platformSettings, setPlatformSettings] = useState<PlatformSettings>({
    ...DEFAULT_PLATFORM_SETTINGS,
  });
  const [commissionInput, setCommissionInput] = useState('10');
  const [minWalletInput, setMinWalletInput] = useState('100');
  const [walletWarningBufferInput, setWalletWarningBufferInput] = useState('100');
  const [walletInstructionsInput, setWalletInstructionsInput] = useState(
    DEFAULT_WALLET_PAYMENT_INSTRUCTIONS,
  );
  const [autoApproveInput, setAutoApproveInput] = useState(true);
  const [responseTimeoutInput, setResponseTimeoutInput] = useState('5');
  const [maxCapacityInput, setMaxCapacityInput] = useState('8');
  const [minFareInput, setMinFareInput] = useState('40');
  const [minDistInput, setMinDistInput] = useState('2');
  const [perKmInput, setPerKmInput] = useState('10');
  const [roundingInput, setRoundingInput] = useState<FareRoundingMode>('nearest_5');
  const [groupPricingModeInput, setGroupPricingModeInput] = useState<GroupPricingMode>('multiplier');
  const [groupMultiplierInput, setGroupMultiplierInput] = useState('2');
  const [groupFixedFareInput, setGroupFixedFareInput] = useState('140');
  const [groupFixedPerKmInput, setGroupFixedPerKmInput] = useState('0');
  const [privatePricingModeInput, setPrivatePricingModeInput] =
    useState<PrivatePricingMode>('base_per_km');
  const [privateBaseFareInput, setPrivateBaseFareInput] = useState('120');
  const [privateMinDistInput, setPrivateMinDistInput] = useState('2');
  const [privatePerKmInput, setPrivatePerKmInput] = useState('25');
  const [privateMinFareInput, setPrivateMinFareInput] = useState('150');
  const [privateRoundingInput, setPrivateRoundingInput] =
    useState<FareRoundingMode>('nearest_10');
  const [privateMultiplierInput, setPrivateMultiplierInput] = useState('2.5');
  const [privateFixedFareInput, setPrivateFixedFareInput] = useState('250');
  const [maxOfferDevInput, setMaxOfferDevInput] = useState('30');
  const [discountPctInput, setDiscountPctInput] = useState('0');
  const [discountLabelInput, setDiscountLabelInput] = useState('');
  const [fuelPerKmInput, setFuelPerKmInput] = useState('8');
  const [savingSettings, setSavingSettings] = useState(false);

  // Account freeze/unfreeze modal state
  const [freezeTarget, setFreezeTarget] = useState<{
    kind: 'driver' | 'user';
    driver?: DriverRecord;
    user?: UserProfile;
    freeze: boolean;
  } | null>(null);
  const [freezeReason, setFreezeReason] = useState('');
  const [savingFreeze, setSavingFreeze] = useState(false);

  // Settlement modal state
  const [settleModal, setSettleModal] = useState<{
    driver: DriverRecord;
    settlementId: string;
    gross: number;
    cashConfirmed: number;
    onlineConfirmed: number;
    commission: number;
    net: number;
    paidOut: number;
    balanceDue: number;
  } | null>(null);
  const [settleAmount, setSettleAmount] = useState('');
  const [settleMethod, setSettleMethod] = useState<PayoutMethod>('cash');
  const [settleDate, setSettleDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [settleRef, setSettleRef] = useState('');
  const [settleNote, setSettleNote] = useState('');
  const [settleConfirmed, setSettleConfirmed] = useState(false);
  const [savingPayout, setSavingPayout] = useState(false);

  // Payment method picker for completed unpaid rides in ledger
  const [ledgerPayMethod, setLedgerPayMethod] = useState<Record<string, PayoutMethod>>({});

  // Dispatcher form state
  const [dispTargetUid, setDispTargetUid] = useState('');
  const [dispIsActive, setDispIsActive] = useState(true);
  const [dispCanApprove, setDispCanApprove] = useState(true);
  const [dispCanFares, setDispCanFares] = useState(false);
  const [dispCanSettle, setDispCanSettle] = useState(false);
  const [savingDispatcher, setSavingDispatcher] = useState(false);

  // Audit filters
  const [auditTargetFilter, setAuditTargetFilter] = useState<'all' | AuditTargetType>('all');
  const [auditSearch, setAuditSearch] = useState('');

  const [editingReportStatus, setEditingReportStatus] = useState<Record<string, DriverReportStatus>>({});
  const [editingReportNote, setEditingReportNote] = useState<Record<string, string>>({});

  const [errorBanner, setErrorBanner] = useState('');
  const [successBanner, setSuccessBanner] = useState('');

  // Filters
  const [queueFilter, setQueueFilter] = useState<QueueFilter>('exceptions');
  const [statusFilter, setStatusFilter] = useState<'all' | BookingStatus>('all');
  const [dateFilter, setDateFilter] = useState('');

  // Booking editor state
  const [editingFare, setEditingFare] = useState<Record<string, string>>({});
  const [editingNote, setEditingNote] = useState<Record<string, string>>({});
  const [editingOverrideReason, setEditingOverrideReason] = useState<Record<string, string>>({});
  const [chatBooking, setChatBooking] = useState<BookingRecord | null>(null);
  const [runningAutoApprove, setRunningAutoApprove] = useState(false);
  const autoProcessedRef = React.useRef<Set<string>>(new Set());

  // Route & fare form state
  const [newRouteName, setNewRouteName] = useState('');
  const [newPickupArea, setNewPickupArea] = useState('');
  const [newDestArea, setNewDestArea] = useState('');
  const [newDistanceKm, setNewDistanceKm] = useState(4.1);
  const [fareRouteId, setFareRouteId] = useState(routes[0]?.id || DEFAULT_PILOT_ROUTE.id);
  const [fareVehicleType, setFareVehicleType] = useState<FareVehicleType>('any');
  const [fareRideType, setFareRideType] = useState<RideType>('shared');
  const [baseFare, setBaseFare] = useState(0);
  const [perPassengerFare, setPerPassengerFare] = useState(0);
  const [fareIsActive, setFareIsActive] = useState(true);
  const [fareNotes, setFareNotes] = useState('');
  const [fareChangeReason, setFareChangeReason] = useState('');

  useEffect(() => {
    const unsubs: Array<() => void> = [];
    unsubs.push(
      subscribeAdminBookings(setBookings, (e) => setErrorBanner(formatUserFriendlyError(e, isUrdu))),
    );
    unsubs.push(
      subscribeAdminDrivers(setDrivers, (e) => setErrorBanner(formatUserFriendlyError(e, isUrdu))),
    );
    unsubs.push(
      subscribePlatformSettings((s) => {
        setPlatformSettings(s);
        setCommissionInput(String(s.commissionPercent));
        setAutoApproveInput(s.autoApprovalEnabled);
        setResponseTimeoutInput(String(s.driverResponseTimeoutMinutes));
        setMaxCapacityInput(String(s.maxPassengerCapacity ?? 8));
        setMinFareInput(String(s.minFarePkr ?? 40));
        setMinDistInput(String(s.minDistanceKm ?? 2));
        setPerKmInput(String(s.perKmRatePkr ?? 10));
        setRoundingInput(s.roundingMode ?? 'nearest_5');
        setGroupPricingModeInput(s.groupPricingMode ?? 'multiplier');
        setGroupMultiplierInput(String(s.groupFareMultiplier ?? 2));
        setGroupFixedFareInput(String(s.groupFixedFarePkr ?? 140));
        setGroupFixedPerKmInput(String(s.groupFixedPerKmPkr ?? 0));
        setPrivatePricingModeInput(s.privatePricingMode ?? 'base_per_km');
        setPrivateBaseFareInput(String(s.privateBaseFarePkr ?? 120));
        setPrivateMinDistInput(String(s.privateMinDistanceKm ?? 2));
        setPrivatePerKmInput(String(s.privatePerKmRatePkr ?? 25));
        setPrivateMinFareInput(String(s.privateMinFarePkr ?? 150));
        setPrivateRoundingInput(s.privateRoundingMode ?? 'nearest_10');
        setPrivateMultiplierInput(String(s.privateFareMultiplier ?? 2.5));
        setPrivateFixedFareInput(String(s.privateFixedFarePkr ?? 250));
        setMaxOfferDevInput(String(s.maxOfferDeviationPercent ?? 30));
        setDiscountPctInput(String(s.discountPercent ?? 0));
        setDiscountLabelInput(s.discountLabel ?? '');
        setFuelPerKmInput(String(s.fuelCostPerKmPkr ?? 8));
        setMinWalletInput(String(s.minWalletBalancePkr ?? 100));
        setWalletWarningBufferInput(String(s.walletLowWarningBufferPkr ?? 100));
        setWalletInstructionsInput(
          s.walletPaymentInstructions ?? DEFAULT_WALLET_PAYMENT_INSTRUCTIONS,
        );
      }),
    );

    if (canSettleFinances) {
      unsubs.push(subscribeAdminPayouts(setPayouts));
      unsubs.push(
        subscribeAdminDriverWallets(setDriverWallets, (e) =>
          setErrorBanner(formatUserFriendlyError(e, isUrdu)),
        ),
      );
      unsubs.push(
        subscribeAdminWalletTransactions(setWalletTransactions, (e) =>
          setErrorBanner(formatUserFriendlyError(e, isUrdu)),
        ),
      );
    }
    if (canManageFares) {
      unsubs.push(subscribeFareHistory(setFareHistory));
    }
    if (isFullAdmin) {
      unsubs.push(subscribeAdminUsers(setUsers, () => {}));
      unsubs.push(subscribeAllDriverLocations(setLocations));
      unsubs.push(subscribeAllPassengerLocations(setPassengerLocations));
      unsubs.push(subscribeAdminRatings(setRatings));
      unsubs.push(subscribeAdminReports(setReports));
      unsubs.push(subscribeDispatchers(setDispatchers));
      unsubs.push(subscribeAuditLogs(setAuditLogs));
    }

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [isUrdu, isFullAdmin, canSettleFinances, canManageFares]);

  useEffect(() => {
    if (routes.length > 0 && !routes.some((r) => r.id === fareRouteId)) {
      setFareRouteId(routes[0].id);
    }
  }, [routes, fareRouteId]);

  const approvedActiveDrivers = useMemo(
    () => drivers.filter((d) => d.approvalStatus === 'approved' && d.isActive),
    [drivers],
  );

  const getBookingException = (b: BookingRecord): string | null => {
    const timeoutMs = (platformSettings.driverResponseTimeoutMinutes || 5) * 60_000;
    if (b.bookingStatus === 'ERROR_REQUIRES_ADMIN') {
      return b.adminNote ? `System error: ${b.adminNote}` : 'System error';
    }
    if (b.fareAcceptanceStatus === 'rejected') return 'Fare dispute — passenger declined fare';
    if (b.bookingStatus === 'REJECTED') return 'Rejected booking';
    if (b.bookingStatus === 'COLLECTING_DETAILS') return 'Missing booking details';
    if (b.bookingStatus === 'PENDING_ADMIN_APPROVAL') {
      return b.adminNote?.trim()
        ? b.adminNote.trim()
        : 'Held for manual review — not yet published to drivers';
    }
    if (b.bookingStatus === 'APPROVED' && !b.driverId) {
      const sinceMs = toMillis(b.updatedAt) || toMillis(b.createdAt);
      if (sinceMs > 0 && Date.now() - sinceMs >= timeoutMs) {
        const mins = Math.max(
          platformSettings.driverResponseTimeoutMinutes || 5,
          Math.floor((Date.now() - sinceMs) / 60_000),
        );
        return `No driver offer yet (${mins}m)`;
      }
      return null;
    }
    if (b.bookingStatus === 'LOOKING_FOR_DRIVERS' && !b.driverId) {
      const sinceMs = toMillis(b.updatedAt) || toMillis(b.createdAt);
      if (sinceMs > 0 && Date.now() - sinceMs >= timeoutMs) {
        const mins = Math.max(
          platformSettings.driverResponseTimeoutMinutes || 5,
          Math.floor((Date.now() - sinceMs) / 60_000),
        );
        return `No driver accepted (${mins}m)`;
      }
      return null;
    }
    if (b.bookingStatus === 'WAITING_FOR_DRIVER') {
      const sinceMs = toMillis(b.updatedAt) || toMillis(b.createdAt);
      if (sinceMs > 0 && Date.now() - sinceMs >= timeoutMs) {
        const mins = Math.max(
          platformSettings.driverResponseTimeoutMinutes || 5,
          Math.floor((Date.now() - sinceMs) / 60_000),
        );
        return `Driver no-response (${mins}m)`;
      }
    }
    return null;
  };

  const exceptionBookings = useMemo(
    () => bookings.filter((b) => Boolean(getBookingException(b))),
    [bookings, platformSettings.driverResponseTimeoutMinutes],
  );

  const openLookingBookings = useMemo(
    () => bookings.filter((b) => ['LOOKING_FOR_DRIVERS', 'APPROVED'].includes(b.bookingStatus) && !b.driverId),
    [bookings],
  );

  const filteredOverviewBookings = useMemo(() => {
    return bookings.filter((b) => {
      if (statusFilter !== 'all' && b.bookingStatus !== statusFilter) return false;
      if (dateFilter) {
        const ms = toMillis(b.createdAt);
        if (!ms) return false;
        const iso = new Date(ms).toISOString().slice(0, 10);
        if (iso !== dateFilter) return false;
      }
      return true;
    });
  }, [bookings, statusFilter, dateFilter]);

  const queueBookings = useMemo(() => {
    return bookings.filter((b) => {
      if (queueFilter === 'exceptions') return Boolean(getBookingException(b));
      if (queueFilter === 'open') {
        return ['LOOKING_FOR_DRIVERS', 'APPROVED'].includes(b.bookingStatus) && !b.driverId;
      }
      if (queueFilter === 'confirmed') {
        return ['WAITING_FOR_DRIVER', 'WAITING_FOR_CUSTOMER_FARE_ACCEPTANCE', 'CONFIRMED'].includes(
          b.bookingStatus,
        );
      }
      if (queueFilter === 'in_progress') return b.bookingStatus === 'IN_PROGRESS';
      if (queueFilter === 'completed') return b.bookingStatus === 'COMPLETED';
      if (queueFilter === 'cancelled') return ['CANCELLED', 'REJECTED'].includes(b.bookingStatus);
      return true;
    });
  }, [bookings, queueFilter, platformSettings.driverResponseTimeoutMinutes]);

  const stats = useMemo(() => {
    const total = filteredOverviewBookings.length;
    const pending = filteredOverviewBookings.filter((b) =>
      ['NEW', 'COLLECTING_DETAILS', 'PENDING_ADMIN_APPROVAL', 'LOOKING_FOR_DRIVERS', 'APPROVED', 'WAITING_FOR_DRIVER', 'WAITING_FOR_CUSTOMER_FARE_ACCEPTANCE'].includes(b.bookingStatus),
    ).length;
    const confirmed = filteredOverviewBookings.filter((b) =>
      ['CONFIRMED', 'IN_PROGRESS'].includes(b.bookingStatus),
    ).length;
    const completed = filteredOverviewBookings.filter((b) => b.bookingStatus === 'COMPLETED').length;
    const cancelled = filteredOverviewBookings.filter((b) =>
      ['CANCELLED', 'REJECTED'].includes(b.bookingStatus),
    ).length;
    const estRevenue = filteredOverviewBookings
      .filter((b) => ['CONFIRMED', 'IN_PROGRESS', 'COMPLETED'].includes(b.bookingStatus))
      .reduce((sum, b) => sum + (b.finalFare || 0), 0);
    const passengerCount = users.filter((u) => u.role === 'passenger').length;
    return { total, pending, confirmed, completed, cancelled, estRevenue, passengerCount };
  }, [filteredOverviewBookings, users]);

  const checkSeatingConflict = (driverId: string, candidate: BookingRecord): string | null => {
    if (!driverId) return 'No driver selected.';
    const driverObj = drivers.find((d) => d.id === driverId);
    if (!driverObj) return 'Driver not found.';
    const activeOnDriver = bookings.filter(
      (b) =>
        b.id !== candidate.id &&
        b.driverId === driverId &&
        ['WAITING_FOR_DRIVER', 'WAITING_FOR_CUSTOMER_FARE_ACCEPTANCE', 'CONFIRMED', 'IN_PROGRESS'].includes(
          b.bookingStatus,
        ),
    );
    if (candidate.rideType === 'private' && activeOnDriver.length > 0) {
      return 'Conflict: Driver already has an active booking and cannot take a private ride.';
    }
    const occupiedSeats = activeOnDriver.reduce((s, b) => s + b.passengerCount, 0);
    if (occupiedSeats + candidate.passengerCount > driverObj.vehicleCapacity) {
      return `Capacity warning: ${occupiedSeats + candidate.passengerCount}/${driverObj.vehicleCapacity} seats would exceed approved capacity.`;
    }
    for (const existing of activeOnDriver) {
      if (existing.rideType === 'private') {
        return `Conflict: Driver already has a private ride (${existing.pickupLocation}).`;
      }
      if (!areSeatsCompatible(existing.seatingGroup, candidate.seatingGroup)) {
        return `Seating conflict: Driver already has a ${existing.seatingGroup} booking — cannot mix with ${candidate.seatingGroup}.`;
      }
    }
    return null;
  };

  const evaluateAutoApproval = (
    b: BookingRecord,
  ):
    | { eligible: true; fare: number; rule: FareRuleRecord | null }
    | { eligible: false; reason: string } => {
    if (b.bookingStatus !== 'PENDING_ADMIN_APPROVAL') {
      return { eligible: false, reason: 'Not pending approval' };
    }
    const route = routes.find((r) => r.id === b.routeId && r.isActive);
    if (!route) return { eligible: false, reason: 'Inactive or missing route' };
    if (!b.pickupLocation.trim() || !b.destination.trim()) {
      return { eligible: false, reason: 'Missing pickup/destination' };
    }
    const maxCap = Math.max(1, platformSettings.maxPassengerCapacity ?? 8);
    if (!b.passengerCount || b.passengerCount < 1 || b.passengerCount > maxCap) {
      return { eligible: false, reason: 'Invalid passenger count' };
    }
    if (b.rideType === 'scheduled' && !b.scheduledTime.trim()) {
      return { eligible: false, reason: 'Missing scheduled time' };
    }

    const rule = findMatchingFareRule(fareRules, b.routeId, b.rideType, 'any');
    const computedFare = rule
      ? computeFareFromRule(rule, b.rideType, b.passengerCount)
      : b.suggestedFare || 0;
    return { eligible: true, fare: Math.max(0, computedFare), rule: rule ?? null };
  };

  const handleRunAutoApprove = async (silent = false) => {
    if (!canApproveBookings || runningAutoApprove) return;
    const candidates = bookings.filter((b) => {
      if (b.bookingStatus !== 'PENDING_ADMIN_APPROVAL') return false;
      if (silent && autoProcessedRef.current.has(b.id)) return false;
      return evaluateAutoApproval(b).eligible;
    });
    if (candidates.length === 0) {
      if (!silent) setSuccessBanner('No pending bookings currently meet all auto-approval rules.');
      return;
    }
    setRunningAutoApprove(true);
    let publishedCount = 0;
    try {
      for (const b of candidates) {
        const res = evaluateAutoApproval(b);
        if (!res.eligible) continue;
        autoProcessedRef.current.add(b.id);
        await adminUpdateBooking(
          b,
          {
            bookingStatus: 'LOOKING_FOR_DRIVERS',
            driverId: '',
            assignedDriverName: '',
            assignedVehicleReg: '',
            assignedVehicleType: '',
            finalFare: res.fare,
            ...(res.rule ? { fareRuleId: res.rule.id } : {}),
            fareAcceptanceStatus: 'pending',
            adminNote: 'Auto-published to eligible drivers on the map and Available Rides.',
          },
          res.fare > 0
            ? `Booking published at PKR ${res.fare} to eligible drivers.`
            : 'Booking published to eligible drivers for offers.',
          {
            actor,
            action: 'booking_auto_published',
            reason: res.rule
              ? `Matched route and fare rule ${res.rule.id}; published to eligible drivers`
              : 'Auto-published directly to eligible drivers',
          },
        );
        publishedCount += 1;
      }
      if (publishedCount > 0) {
        setSuccessBanner(`Published ${publishedCount} eligible booking(s) to drivers.`);
      }
    } catch (err) {
      if (!silent) setErrorBanner(formatUserFriendlyError(err, isUrdu));
    } finally {
      setRunningAutoApprove(false);
    }
  };

  useEffect(() => {
    if (!platformSettings.autoApprovalEnabled || !canApproveBookings || bookings.length === 0) return;
    void handleRunAutoApprove(true);
  }, [platformSettings.autoApprovalEnabled, canApproveBookings, bookings.length, approvedActiveDrivers.length, fareRules.length]);

  const handleReleaseOpenRide = async (b: BookingRecord) => {
    if (!canApproveBookings) {
      setErrorBanner('You do not have permission to publish bookings or set fares.');
      return;
    }
    setErrorBanner('');
    setSuccessBanner('');
    const matchedRule = findMatchingFareRule(fareRules, b.routeId, b.rideType, 'any');
    const ruleFare = matchedRule ? computeFareFromRule(matchedRule, b.rideType, b.passengerCount) : b.suggestedFare || 0;
    const rawFare = (editingFare[b.id] ?? String(b.finalFare || ruleFare || 0)).trim();
    const parsedFare = rawFare === '' ? Math.max(0, Math.round(b.suggestedFare || 0)) : Math.round(Number(rawFare));
    if (!Number.isFinite(parsedFare) || parsedFare < 0) {
      setErrorBanner('Enter a valid fare in PKR (or 0 for open bidding).');
      return;
    }
    const isFareOverride = ruleFare > 0 && parsedFare > 0 && parsedFare !== ruleFare;
    const overrideReason = (editingOverrideReason[b.id] ?? b.fareOverrideReason ?? '').trim();
    if (isFareOverride && overrideReason.length < 3) {
      setErrorBanner(
        `Fare differs from configured rule (PKR ${ruleFare}). Please enter a fare override reason.`,
      );
      return;
    }
    try {
      await adminUpdateBooking(
        b,
        {
          bookingStatus: 'LOOKING_FOR_DRIVERS',
          driverId: '',
          assignedDriverName: '',
          assignedVehicleReg: '',
          assignedVehicleType: '',
          finalFare: parsedFare,
          fareAcceptanceStatus: 'pending',
          adminNote: (editingNote[b.id] ?? b.adminNote).trim(),
          ...(matchedRule ? { fareRuleId: matchedRule.id } : {}),
          ...(isFareOverride ? { fareOverrideReason: overrideReason } : {}),
        },
        parsedFare > 0
          ? `Booking published at PKR ${parsedFare} to eligible drivers.`
          : 'Booking published to eligible drivers for fare offers.',
        {
          actor,
          action: 'booking_released_open_rides',
          reason: isFareOverride ? overrideReason : (editingNote[b.id] ?? b.adminNote).trim(),
        },
      );
      setSuccessBanner(
        parsedFare > 0
          ? `Published ride to eligible drivers (map & Available Rides) at PKR ${parsedFare}.`
          : 'Published ride to eligible drivers (map & Available Rides) for open bidding.',
      );
    } catch (err) {
      setErrorBanner(formatUserFriendlyError(err, isUrdu));
    }
  };

  const handleQuickStatus = async (b: BookingRecord, status: BookingStatus, msg: string) => {
    setErrorBanner('');
    try {
      await adminUpdateBooking(
        b,
        {
          bookingStatus: status,
          adminNote: (editingNote[b.id] ?? b.adminNote).trim(),
        },
        msg,
        {
          actor,
          action:
            status === 'REJECTED'
              ? 'booking_rejected'
              : status === 'CANCELLED'
                ? 'booking_cancelled'
                : `booking_status_${status.toLowerCase()}`,
          reason: (editingNote[b.id] ?? b.adminNote).trim() || msg,
        },
      );
      setSuccessBanner(`Booking updated to ${STATUS_LABELS[status].en}.`);
    } catch (err) {
      setErrorBanner(formatUserFriendlyError(err, isUrdu));
    }
  };

  const handleSeedPilot = async () => {
    setErrorBanner('');
    try {
      await adminSeedPilotRoute();
      await onRefreshCatalog();
      setSuccessBanner('Pilot route ASC Housing Society → Shobra Chowk activated.');
    } catch (err) {
      setErrorBanner(formatUserFriendlyError(err, isUrdu));
    }
  };

  const handleAddRoute = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorBanner('');
    const id = newRouteName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 60) || `route-${Date.now()}`;
    try {
      await adminSaveRoute(
        {
          id,
          routeName: newRouteName.trim(),
          pickupArea: newPickupArea.trim(),
          destinationArea: newDestArea.trim(),
          pickupLat: 33.9734,
          pickupLng: 71.9831,
          destLat: 34.0085,
          destLng: 71.9912,
          distanceKm: Number(newDistanceKm) || 0,
          isActive: true,
        },
        !routes.some((r) => r.id === id),
      );
      setNewRouteName('');
      setNewPickupArea('');
      setNewDestArea('');
      await onRefreshCatalog();
      setSuccessBanner('Route saved.');
    } catch (err) {
      setErrorBanner(formatUserFriendlyError(err, isUrdu));
    }
  };

  const handleSaveFareRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageFares) {
      setErrorBanner('You do not have permission to edit fare rules.');
      return;
    }
    setErrorBanner('');
    if (fareChangeReason.trim().length < 3) {
      setErrorBanner('Enter a brief mandatory reason for this fare rule change.');
      return;
    }
    const id = `${fareRouteId}-${fareVehicleType}-${fareRideType}`.slice(0, 120);
    const existingRule = fareRules.find((r) => r.id === id) || null;
    try {
      await adminSaveFareRule(
        {
          id,
          routeId: fareRouteId,
          vehicleType: fareVehicleType,
          rideType: fareRideType,
          baseFare: Math.max(0, Number(baseFare) || 0),
          perPassengerFare: Math.max(0, Number(perPassengerFare) || 0),
          isActive: fareIsActive,
          notes: fareNotes.trim(),
        },
        !existingRule,
        {
          previousRule: existingRule,
          reason: fareChangeReason.trim(),
          actor,
        },
      );
      setFareNotes('');
      setFareChangeReason('');
      await onRefreshCatalog();
      setSuccessBanner('Approved fare rule saved and recorded in fare history.');
    } catch (err) {
      setErrorBanner(formatUserFriendlyError(err, isUrdu));
    }
  };

  const openReportsCount = reports.filter((r) => r.status === 'open' || r.status === 'reviewing').length;

  const handleSaveReportReview = async (report: DriverReportRecord) => {
    setErrorBanner('');
    setSuccessBanner('');
    const nextStatus = editingReportStatus[report.id] || report.status;
    const nextNote = editingReportNote[report.id] ?? report.adminNote;
    try {
      await adminUpdateDriverReport(report.id, nextStatus, nextNote);
      setSuccessBanner(`Report updated to ${REPORT_STATUS_LABELS[nextStatus].en}.`);
    } catch (err) {
      setErrorBanner(formatUserFriendlyError(err, isUrdu));
    }
  };

  const driverRatingSummary = useMemo(() => {
    const byDriver = new Map<string, { name: string; total: number; count: number }>();
    for (const r of ratings) {
      const existing = byDriver.get(r.driverId);
      if (existing) {
        existing.total += r.rating;
        existing.count += 1;
      } else {
        byDriver.set(r.driverId, { name: r.driverName, total: r.rating, count: 1 });
      }
    }
    return Array.from(byDriver.entries()).map(([driverId, info]) => ({
      driverId,
      name: info.name,
      avg: info.total / info.count,
      count: info.count,
    }));
  }, [ratings]);

  const earningsSummary = useMemo(() => {
    const completed = dedupeBookingsById(
      bookings.filter((b) => b.bookingStatus === 'COMPLETED'),
    );
    const rate = platformSettings.commissionPercent / 100;
    const perDriver = drivers.map((d) => {
      const rides = completed.filter((b) => b.driverId === d.id);
      const gross = rides.reduce((s, b) => s + calculateBookingCollection(b), 0);
      const cashConfirmed = rides
        .filter((b) => b.paymentStatus === 'paid' && (!b.paymentMethod || b.paymentMethod === 'cash'))
        .reduce((s, b) => s + (b.paidAmount || calculateBookingCollection(b)), 0);
      const onlineConfirmed = rides
        .filter((b) => b.paymentStatus === 'paid' && Boolean(b.paymentMethod) && b.paymentMethod !== 'cash')
        .reduce((s, b) => s + (b.paidAmount || calculateBookingCollection(b)), 0);
      const commission = Math.round(gross * rate);
      const net = Math.max(0, gross - commission);
      const paidOut = payouts
        .filter((p) => p.driverId === d.id)
        .reduce((s, p) => s + (p.amount || 0), 0);
      return {
        driver: d,
        ridesCount: rides.length,
        gross,
        cashConfirmed,
        onlineConfirmed,
        commission,
        net,
        paidOut,
        balanceDue: Math.max(0, net - paidOut),
      };
    });
    const totalGross = completed.reduce((s, b) => s + calculateBookingCollection(b), 0);
    const totalCash = completed
      .filter((b) => b.paymentStatus === 'paid' && (!b.paymentMethod || b.paymentMethod === 'cash'))
      .reduce((s, b) => s + (b.paidAmount || calculateBookingCollection(b)), 0);
    const totalOnline = completed
      .filter((b) => b.paymentStatus === 'paid' && Boolean(b.paymentMethod) && b.paymentMethod !== 'cash')
      .reduce((s, b) => s + (b.paidAmount || calculateBookingCollection(b)), 0);
    const totalCommission = Math.round(totalGross * rate);
    const totalNet = Math.max(0, totalGross - totalCommission);
    const totalPaidOut = payouts.reduce((s, p) => s + (p.amount || 0), 0);
    return {
      completed,
      perDriver,
      totalGross,
      totalCash,
      totalOnline,
      totalCommission,
      totalNet,
      totalPaidOut,
      totalBalance: Math.max(0, totalNet - totalPaidOut),
    };
  }, [bookings, drivers, payouts, platformSettings.commissionPercent]);

  const handleSavePlatformSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isFullAdmin) return;
    setErrorBanner('');
    setSuccessBanner('');
    const num = Number(commissionInput);
    const timeoutNum = Math.round(Number(responseTimeoutInput));
    if (!Number.isFinite(num) || num < 0 || num > 50) {
      setErrorBanner('Enter a commission percentage between 0 and 50.');
      return;
    }
    if (!Number.isFinite(timeoutNum) || timeoutNum < 1 || timeoutNum > 60) {
      setErrorBanner('Enter a driver response timeout between 1 and 60 minutes.');
      return;
    }
    const maxCapNum = Math.round(Number(maxCapacityInput));
    const minFareNum = Number(minFareInput);
    const minDistNum = Number(minDistInput);
    const perKmNum = Number(perKmInput);
    const groupMultNum = Number(groupMultiplierInput);
    const groupFixedNum = Number(groupFixedFareInput);
    const groupFixedPerKmNum = Number(groupFixedPerKmInput);
    const discNum = Number(discountPctInput);
    const fuelNum = Number(fuelPerKmInput);
    const minWalletNum = Math.round(Number(minWalletInput));
    const walletBufferNum = Math.round(Number(walletWarningBufferInput));
    if (!Number.isFinite(minWalletNum) || minWalletNum < 0 || minWalletNum > 10000) {
      setErrorBanner('Enter a minimum wallet threshold between PKR 0 and PKR 10,000 (default 100).');
      return;
    }
    if (!Number.isFinite(walletBufferNum) || walletBufferNum < 0 || walletBufferNum > 5000) {
      setErrorBanner('Enter a low-balance warning buffer between PKR 0 and PKR 5,000.');
      return;
    }
    if (!Number.isFinite(maxCapNum) || maxCapNum < 1 || maxCapNum > 12) {
      setErrorBanner('Enter a maximum passenger capacity between 1 and 12 (default 8).');
      return;
    }
    if (!Number.isFinite(minFareNum) || minFareNum < 10 || minFareNum > 500) {
      setErrorBanner('Enter a minimum fare between PKR 10 and PKR 500.');
      return;
    }
    if (!Number.isFinite(minDistNum) || minDistNum < 0.5 || minDistNum > 20) {
      setErrorBanner('Enter a minimum distance between 0.5 and 20 km.');
      return;
    }
    if (!Number.isFinite(perKmNum) || perKmNum < 0 || perKmNum > 200) {
      setErrorBanner('Enter a per-km rate between PKR 0 and PKR 200.');
      return;
    }
    if (!Number.isFinite(groupMultNum) || groupMultNum < 1 || groupMultNum > 10) {
      setErrorBanner('Enter a group/family multiplier between 1 and 10.');
      return;
    }
    if (!Number.isFinite(groupFixedNum) || groupFixedNum < 0 || groupFixedNum > 10000) {
      setErrorBanner('Enter a group fixed base fare between PKR 0 and PKR 10,000.');
      return;
    }
    if (!Number.isFinite(groupFixedPerKmNum) || groupFixedPerKmNum < 0 || groupFixedPerKmNum > 200) {
      setErrorBanner('Enter a group fixed extra per-km rate between PKR 0 and PKR 200.');
      return;
    }
    if (!Number.isFinite(discNum) || discNum < 0 || discNum > 50) {
      setErrorBanner('Enter a temporary discount between 0% and 50%.');
      return;
    }
    if (!Number.isFinite(fuelNum) || fuelNum < 0 || fuelNum > 100) {
      setErrorBanner('Enter a default fuel expense estimate between PKR 0 and PKR 100/km.');
      return;
    }
    const privateBaseNum = Number(privateBaseFareInput);
    const privateMinDistNum = Number(privateMinDistInput);
    const privatePerKmNum = Number(privatePerKmInput);
    const privateMinFareNum = Number(privateMinFareInput);
    const privateMultNum = Number(privateMultiplierInput);
    const privateFixedNum = Number(privateFixedFareInput);
    const maxOfferDevNum = Math.round(Number(maxOfferDevInput));
    if (!Number.isFinite(privateBaseNum) || privateBaseNum < 0 || privateBaseNum > 10000) {
      setErrorBanner('Enter a private ride base fare between PKR 0 and PKR 10,000.');
      return;
    }
    if (!Number.isFinite(privateMinDistNum) || privateMinDistNum < 0.5 || privateMinDistNum > 20) {
      setErrorBanner('Enter a private ride minimum distance between 0.5 and 20 km.');
      return;
    }
    if (!Number.isFinite(privatePerKmNum) || privatePerKmNum < 0 || privatePerKmNum > 500) {
      setErrorBanner('Enter a private ride per-km rate between PKR 0 and PKR 500.');
      return;
    }
    if (!Number.isFinite(privateMinFareNum) || privateMinFareNum < 0 || privateMinFareNum > 10000) {
      setErrorBanner('Enter a private ride minimum fare floor between PKR 0 and PKR 10,000.');
      return;
    }
    if (!Number.isFinite(privateMultNum) || privateMultNum < 1 || privateMultNum > 10) {
      setErrorBanner('Enter a private ride multiplier between 1 and 10.');
      return;
    }
    if (!Number.isFinite(privateFixedNum) || privateFixedNum < 0 || privateFixedNum > 20000) {
      setErrorBanner('Enter a private ride fixed fare between PKR 0 and PKR 20,000.');
      return;
    }
    if (!Number.isFinite(maxOfferDevNum) || maxOfferDevNum < 5 || maxOfferDevNum > 100) {
      setErrorBanner('Enter a maximum driver counter-offer deviation between 5% and 100%.');
      return;
    }
    setSavingSettings(true);
    try {
      await adminSavePlatformSettings(
        {
          commissionPercent: num,
          autoApprovalEnabled: autoApproveInput,
          driverResponseTimeoutMinutes: timeoutNum,
          maxPassengerCapacity: maxCapNum,
          minFarePkr: minFareNum,
          minDistanceKm: minDistNum,
          perKmRatePkr: perKmNum,
          roundingMode: roundingInput,
          groupPricingMode: groupPricingModeInput,
          groupFareMultiplier: groupMultNum,
          groupFixedFarePkr: groupFixedNum,
          groupFixedPerKmPkr: groupFixedPerKmNum,
          privatePricingMode: privatePricingModeInput,
          privateBaseFarePkr: privateBaseNum,
          privateMinDistanceKm: privateMinDistNum,
          privatePerKmRatePkr: privatePerKmNum,
          privateMinFarePkr: privateMinFareNum,
          privateRoundingMode: privateRoundingInput,
          privateFareMultiplier: privateMultNum,
          privateFixedFarePkr: privateFixedNum,
          maxOfferDeviationPercent: maxOfferDevNum,
          discountPercent: discNum,
          discountLabel: discountLabelInput.trim(),
          fuelCostPerKmPkr: fuelNum,
          minWalletBalancePkr: minWalletNum,
          walletLowWarningBufferPkr: walletBufferNum,
          walletPaymentInstructions: walletInstructionsInput.trim(),
        },
        actor,
        platformSettings,
      );
      setSuccessBanner('Operations, wallet, capacity & smart fare pricing settings saved — passenger and driver apps updated.');
    } catch (err) {
      setErrorBanner(formatUserFriendlyError(err, isUrdu));
    } finally {
      setSavingSettings(false);
    }
  };

  const handleConfirmFreeze = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!freezeTarget) return;
    const clean = freezeReason.trim();
    if (clean.length < 3) {
      setErrorBanner('Please enter a reason (at least 3 characters) before updating account status.');
      return;
    }
    setErrorBanner('');
    setSuccessBanner('');
    setSavingFreeze(true);
    try {
      if (freezeTarget.kind === 'driver' && freezeTarget.driver) {
        await adminSetDriverFreeze({
          driver: freezeTarget.driver,
          freeze: freezeTarget.freeze,
          reason: clean,
          actor,
        });
        setSuccessBanner(
          freezeTarget.freeze
            ? `Driver ${freezeTarget.driver.fullName} frozen for new rides. Active rides and history preserved.`
            : `Driver ${freezeTarget.driver.fullName} restored and unfrozen.`,
        );
      } else if (freezeTarget.kind === 'user' && freezeTarget.user) {
        await adminSetUserFreeze({
          user: freezeTarget.user,
          freeze: freezeTarget.freeze,
          reason: clean,
          actor,
        });
        setSuccessBanner(
          freezeTarget.freeze
            ? `Passenger ${freezeTarget.user.fullName} frozen from new bookings. Active rides and history preserved.`
            : `Passenger ${freezeTarget.user.fullName} restored and unfrozen.`,
        );
      }
      setFreezeTarget(null);
      setFreezeReason('');
    } catch (err) {
      setErrorBanner(formatUserFriendlyError(err, isUrdu));
    } finally {
      setSavingFreeze(false);
    }
  };

  const openSettleModal = (row: (typeof earningsSummary.perDriver)[number]) => {
    setSettleModal({
      driver: row.driver,
      settlementId: generateSettlementId(),
      gross: row.gross,
      cashConfirmed: row.cashConfirmed,
      onlineConfirmed: row.onlineConfirmed,
      commission: row.commission,
      net: row.net,
      paidOut: row.paidOut,
      balanceDue: row.balanceDue,
    });
    setSettleAmount(row.balanceDue > 0 ? String(row.balanceDue) : '');
    setSettleMethod('cash');
    setSettleDate(new Date().toISOString().slice(0, 10));
    setSettleRef('');
    setSettleNote('');
    setSettleConfirmed(false);
  };

  const handleConfirmSettlement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settleModal || !canSettleFinances) return;
    setErrorBanner('');
    setSuccessBanner('');
    const amt = Math.round(Number(settleAmount));
    if (!Number.isFinite(amt) || amt <= 0) {
      setErrorBanner('Enter a valid positive settlement amount in PKR.');
      return;
    }
    if (!settleConfirmed) {
      setErrorBanner('Please confirm that the settlement details are accurate before recording.');
      return;
    }
    setSavingPayout(true);
    try {
      const sid = await adminRecordPayout({
        driverId: settleModal.driver.id,
        driverName: settleModal.driver.fullName,
        amount: amt,
        method: settleMethod,
        reference: settleRef,
        note: settleNote,
        recordedByUid: uid,
        recordedByName: adminName,
        actorRole: isFullAdmin ? 'admin' : 'dispatcher',
        settlementId: settleModal.settlementId,
        settlementDate: settleDate,
        grossAmount: settleModal.gross,
        commissionAmount: settleModal.commission,
        cashCollectedAmount: settleModal.cashConfirmed,
        onlinePaidAmount: settleModal.onlineConfirmed,
        netAmount: settleModal.net,
      });
      setSettleModal(null);
      setSuccessBanner(`Settlement ${sid} recorded: PKR ${amt} paid to ${settleModal.driver.fullName}.`);
    } catch (err) {
      setErrorBanner(formatUserFriendlyError(err, isUrdu));
    } finally {
      setSavingPayout(false);
    }
  };

  const handleRecordRidePayment = async (b: BookingRecord) => {
    if (!canSettleFinances) return;
    const method = ledgerPayMethod[b.id] || 'cash';
    setErrorBanner('');
    setSuccessBanner('');
    try {
      const amount = calculateBookingCollection(b);
      await adminMarkBookingPaymentPaid(b, method, actor);
      setSuccessBanner(`Marked booking paid via ${method.toUpperCase()} (PKR ${amount}).`);
    } catch (err) {
      setErrorBanner(formatUserFriendlyError(err, isUrdu));
    }
  };

  const handleSaveDispatcher = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isFullAdmin) return;
    const userObj = users.find((u) => u.uid === dispTargetUid);
    const existing = dispatchers.find((d) => d.uid === dispTargetUid) || null;
    if (!userObj && !existing) {
      setErrorBanner('Select a registered user to grant dispatcher access.');
      return;
    }
    setSavingDispatcher(true);
    setErrorBanner('');
    setSuccessBanner('');
    try {
      await adminSaveDispatcher({
        targetUser: {
          uid: userObj?.uid || existing!.uid,
          email: existing?.email || '',
          fullName: userObj?.fullName || existing!.fullName,
        },
        isActive: dispIsActive,
        canApproveBookings: dispCanApprove,
        canManageFares: dispCanFares,
        canSettleFinances: dispCanSettle,
        actor,
        existing,
      });
      setSuccessBanner(
        `Updated dispatcher permissions for ${userObj?.fullName || existing!.fullName}.`,
      );
      setDispTargetUid('');
    } catch (err) {
      setErrorBanner(formatUserFriendlyError(err, isUrdu));
    } finally {
      setSavingDispatcher(false);
    }
  };

  const filteredAuditLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    return auditLogs.filter((l) => {
      if (auditTargetFilter !== 'all' && l.targetType !== auditTargetFilter) return false;
      if (!q) return true;
      return (
        l.actorName.toLowerCase().includes(q) ||
        l.action.toLowerCase().includes(q) ||
        l.targetId.toLowerCase().includes(q) ||
        l.reason.toLowerCase().includes(q)
      );
    });
  }, [auditLogs, auditTargetFilter, auditSearch]);

  const driverWalletMap = useMemo(() => {
    const map = new Map<string, DriverWalletRecord>();
    for (const w of driverWallets) map.set(w.driverId, w);
    return map;
  }, [driverWallets]);

  const minWalletThreshold = resolveMinWalletThreshold(platformSettings);
  const blockedWalletsCount = useMemo(() => {
    return drivers.filter((d) => {
      if (d.approvalStatus !== 'approved' || !d.isActive) return false;
      const w = driverWalletMap.get(d.id);
      return !isWalletEligibleForNewRides(w, minWalletThreshold);
    }).length;
  }, [drivers, driverWalletMap, minWalletThreshold]);

  const navItems: [AdminTab, string, React.ComponentType<{ className?: string }>][] = [
    ['overview', copy.overview, LayoutDashboard],
    [
      'bookings',
      exceptionBookings.length > 0
        ? `Attention (${exceptionBookings.length})`
        : copy.bookings,
      ClipboardList,
    ],
    ['drivers', copy.drivers, Users],
    ...(canSettleFinances
      ? ([
          [
            'wallets',
            blockedWalletsCount > 0
              ? `Driver Wallets (${blockedWalletsCount})`
              : 'Driver Wallets',
            Landmark,
          ],
          ['earnings', 'Earnings & Payouts', Wallet],
        ] as [AdminTab, string, React.ComponentType<{ className?: string }>][])
      : []),
    ...(isFullAdmin
      ? ([
          ['safety', openReportsCount > 0 ? `Safety & Ratings (${openReportsCount})` : 'Safety & Ratings', Flag],
        ] as [AdminTab, string, React.ComponentType<{ className?: string }>][])
      : []),
    ...(canManageFares
      ? ([['routes', copy.routesFares, MapIcon]] as [AdminTab, string, React.ComponentType<{ className?: string }>][])
      : []),
    ...(isFullAdmin
      ? ([
          ['live', copy.liveMonitor, MapIcon],
          ['dispatchers', 'Dispatchers', Shield],
          ['audit', 'Audit Log', History],
          ['setup', 'Settings & QR', QrCode],
        ] as [AdminTab, string, React.ComponentType<{ className?: string }>][])
      : []),
  ];

  const activeLocs = locations.filter((l) => l.sharingActive);
  const activePaxLocs = passengerLocations.filter((l) => l.sharingActive);

  return (
    <div className="min-h-screen bg-[#F6F8F6] text-[#14201B] flex flex-col lg:flex-row">
      {/* Sidebar */}
      <aside className="lg:w-64 shrink-0 bg-white border-b lg:border-b-0 lg:border-r border-[#DCE3DF] flex flex-col">
        <div className="px-5 h-16 flex items-center justify-between gap-2 border-b border-[#DCE3DF]">
          <span className="text-lg font-extrabold tracking-tight text-[#0E4D3A] whitespace-nowrap">
            {copy.brand}
          </span>
          <div className="flex items-center gap-2">
            <span className="text-xs text-[#52635B]">
              {isFullAdmin ? copy.adminDashboard : 'Dispatcher Console'}
            </span>
            <button
              type="button"
              onClick={onToggleTheme}
              title={theme === 'black' ? 'Light theme' : 'Black theme'}
              aria-label={theme === 'black' ? 'Switch to light theme' : 'Switch to black theme'}
              className="lg:hidden min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl border border-[#DCE3DF] hover:bg-[#E7F0EC]"
            >
              {theme === 'black' ? <Sun className="w-4 h-4 text-[#F5A63B]" /> : <Moon className="w-4 h-4 text-[#14201B]" />}
            </button>
          </div>
        </div>

        <nav className="flex lg:flex-col overflow-x-auto lg:overflow-visible p-3 gap-1">
          {navItems.map(([key, label, Icon]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`min-h-[42px] px-3.5 py-2 rounded-xl text-sm font-medium inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 transition-colors ${
                tab === key
                  ? 'bg-[#E7F0EC] text-[#0E4D3A] font-semibold'
                  : 'text-[#52635B] hover:bg-[#F6F8F6] hover:text-[#14201B]'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{label}</span>
            </button>
          ))}
        </nav>

        <div className="hidden lg:flex flex-col gap-2 p-4 mt-auto border-t border-[#DCE3DF]">
          <button
            type="button"
            onClick={onToggleTheme}
            className="min-h-[40px] px-3 rounded-xl border border-[#DCE3DF] text-xs font-semibold hover:bg-[#F6F8F6] inline-flex items-center justify-center gap-2"
          >
            {theme === 'black' ? (
              <>
                <Sun className="w-4 h-4 text-[#F5A63B]" />
                <span>{isUrdu ? 'لائٹ تھیم' : 'Light Theme'}</span>
              </>
            ) : (
              <>
                <Moon className="w-4 h-4" />
                <span>{isUrdu ? 'بلیک تھیم' : 'Black Theme'}</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={onSwitchToPassenger}
            className="min-h-[40px] px-3 rounded-xl border border-[#DCE3DF] text-xs font-semibold hover:bg-[#F6F8F6]"
          >
            {isUrdu ? 'مسافر پورٹل دیکھیں' : 'Passenger View'}
          </button>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onToggleLanguage(isUrdu ? 'en' : 'ur')}
              className="min-h-[38px] rounded-xl border border-[#DCE3DF] text-xs font-semibold"
            >
              {isUrdu ? 'EN' : 'اردو'}
            </button>
            <button
              type="button"
              onClick={onSignOut}
              className="min-h-[38px] rounded-xl border border-[#FECACA] text-[#991B1B] text-xs font-semibold inline-flex items-center justify-center gap-1"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Exit</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 min-w-0 p-4 md:p-8 space-y-6">
        {errorBanner && (
          <div className="rounded-xl bg-[#FEF2F2] border border-[#FECACA] px-4 py-3 text-sm text-[#991B1B] inline-flex items-center gap-2 w-full">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorBanner}</span>
          </div>
        )}
        {successBanner && (
          <div className="rounded-xl bg-[#E7F0EC] border border-[#BBD3C8] px-4 py-3 text-sm text-[#0E4D3A] inline-flex items-center gap-2 w-full">
            <Check className="w-4 h-4 shrink-0" />
            <span>{successBanner}</span>
          </div>
        )}

        {/* OVERVIEW */}
        {tab === 'overview' && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h1 className="text-2xl font-bold text-[#14201B]">{copy.overview}</h1>
                <p className="text-sm text-[#52635B]">
                  ASC Housing Society → Shobra Chowk dispatch summary
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="date"
                  value={dateFilter}
                  onChange={(e) => setDateFilter(e.target.value)}
                  className="min-h-[40px] rounded-xl border border-[#DCE3DF] bg-white px-3 text-xs font-mono"
                />
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as 'all' | BookingStatus)}
                  className="min-h-[40px] rounded-xl border border-[#DCE3DF] bg-white px-3 text-xs"
                >
                  <option value="all">All Statuses</option>
                  {Object.keys(STATUS_LABELS).map((st) => (
                    <option key={st} value={st}>
                      {STATUS_LABELS[st as BookingStatus].en}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {[
                ['Total Bookings', stats.total],
                ['Pending Requests', stats.pending],
                ['Confirmed / Active', stats.confirmed],
                ['Completed Rides', stats.completed],
                ['Cancelled / Rejected', stats.cancelled],
                ['Active Approved Drivers', approvedActiveDrivers.length],
                ['Registered Passengers', stats.passengerCount],
                ['Est. Recorded Fares (PKR)', stats.estRevenue],
              ].map(([label, val]) => (
                <div key={label as string} className="bg-white border border-[#DCE3DF] rounded-2xl p-4 space-y-1">
                  <p className="text-xs text-[#52635B]">{label}</p>
                  <p className="text-2xl font-bold font-mono tabular-nums text-[#14201B]">{val}</p>
                </div>
              ))}
            </div>
            <p className="text-xs text-[#52635B]">
              Note: Estimated recorded fares are calculated strictly from recorded approved booking fares and do not represent confirmed cash received.
            </p>

            {/* Simple Horizontal Distribution Bar Chart */}
            <div className="bg-white border border-[#DCE3DF] rounded-2xl p-6 space-y-4">
              <h2 className="text-base font-bold text-[#14201B]">Booking Status Breakdown</h2>
              <div className="space-y-3">
                {[
                  ['Pending / Waiting', stats.pending, '#C26E08'],
                  ['Confirmed / Active', stats.confirmed, '#0E4D3A'],
                  ['Completed', stats.completed, '#14201B'],
                  ['Cancelled / Rejected', stats.cancelled, '#991B1B'],
                ].map(([label, value, color]) => {
                  const pct = stats.total > 0 ? Math.round(((value as number) / stats.total) * 100) : 0;
                  return (
                    <div key={label as string} className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="font-medium text-[#14201B]">{label}</span>
                        <span className="font-mono tabular-nums text-[#52635B]">
                          {value} ({pct}%)
                        </span>
                      </div>
                      <div className="h-2.5 w-full rounded-full bg-[#F6F8F6] overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all"
                          style={{ width: `${pct}%`, backgroundColor: color as string }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* EXCEPTION-ONLY BOOKINGS QUEUE */}
        {tab === 'bookings' && (
          <div className="space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h1 className="text-2xl font-bold text-[#14201B]">
                  {queueFilter === 'exceptions'
                    ? 'Needs Attention (Exceptions)'
                    : queueFilter === 'open'
                      ? 'Looking for Drivers'
                      : 'Ride Monitoring & Bookings'}
                </h1>
                <p className="text-xs text-[#52635B] mt-0.5">
                  Driver non-response threshold: <strong className="font-mono">{platformSettings.driverResponseTimeoutMinutes}m</strong> · Auto-Publish Eligible Rides:{' '}
                  <strong className={platformSettings.autoApprovalEnabled ? 'text-[#0E4D3A]' : 'text-[#9A5806]'}>
                    {platformSettings.autoApprovalEnabled
                      ? 'Enabled (instant driver dispatch)'
                      : 'Manual Dispatch Mode (new rides held here)'}
                  </strong>
                </p>
              </div>
              {canApproveBookings && (
                <button
                  type="button"
                  disabled={runningAutoApprove}
                  onClick={() => void handleRunAutoApprove(false)}
                  className="min-h-[40px] px-4 rounded-xl bg-[#E7F0EC] text-[#0E4D3A] border border-[#BBD3C8] text-xs font-semibold inline-flex items-center gap-1.5 self-start"
                >
                  <Zap className="w-3.5 h-3.5" />
                  <span>{runningAutoApprove ? 'Publishing...' : 'Publish Eligible Held Rides'}</span>
                </button>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              {(
                [
                  ['exceptions', `Needs Attention (${exceptionBookings.length})`],
                  ['open', `Looking for Drivers (${openLookingBookings.length})`],
                  ['confirmed', 'Confirmed / Assigned'],
                  ['in_progress', 'In Progress'],
                  ['completed', 'Completed'],
                  ['cancelled', 'Cancelled / Rejected'],
                  ['all', `All Bookings (${bookings.length})`],
                ] as [QueueFilter, string][]
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setQueueFilter(key)}
                  className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold transition-colors ${
                    queueFilter === key
                      ? 'bg-[#0E4D3A] text-white'
                      : 'bg-white border border-[#DCE3DF] text-[#52635B] hover:text-[#14201B]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {queueBookings.length === 0 ? (
              <div className="bg-white border border-[#DCE3DF] rounded-2xl p-8 text-center text-sm text-[#52635B]">
                {queueFilter === 'exceptions'
                  ? 'No bookings need attention right now. Switch filters above to view confirmed, in-progress, or completed rides.'
                  : 'No bookings match this filter.'}
              </div>
            ) : (
              <div className="space-y-4">
                {queueBookings.map((b) => {
                  const matchedRule = findMatchingFareRule(
                    fareRules,
                    b.routeId,
                    b.rideType,
                    'any',
                  );
                  const ruleFare = matchedRule
                    ? computeFareFromRule(matchedRule, b.rideType, b.passengerCount)
                    : b.suggestedFare || 0;
                  const currentFareVal = Number(editingFare[b.id] ?? String(b.finalFare || ruleFare || 0));
                  const needsOverrideReason =
                    ruleFare > 0 && currentFareVal > 0 && Number.isFinite(currentFareVal) && currentFareVal !== ruleFare;
                  const exceptionReason = getBookingException(b);
                  const autoCheck =
                    b.bookingStatus === 'PENDING_ADMIN_APPROVAL' ? evaluateAutoApproval(b) : null;

                  return (
                    <div key={b.id} className="bg-white border border-[#DCE3DF] rounded-2xl p-5 space-y-4">
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-base font-bold text-[#14201B]">
                              {b.pickupLocation} → {b.destination}
                            </p>
                            {exceptionReason && (
                              <span className="px-2 py-0.5 rounded-md bg-[#FDF3E3] text-[#9A5806] text-[11px] font-semibold">
                                {exceptionReason}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-[#52635B] mt-0.5 tabular-nums">
                            {b.passengerName} · {b.passengerPhone} · {b.passengerCount} pax ·{' '}
                            {SEATING_LABELS[b.seatingGroup].en} · {RIDE_TYPE_LABELS[b.rideType].en} ·{' '}
                            {formatDateTime(b.createdAt)}
                          </p>
                          {b.scheduledTime && (
                            <p className="text-xs font-semibold text-[#0E4D3A] mt-1">
                              Scheduled for: {formatScheduledTime(b.scheduledTime)}
                            </p>
                          )}
                          {autoCheck && (
                            <p
                              className={`text-[11px] font-semibold mt-1 ${
                                autoCheck.eligible ? 'text-[#0E4D3A]' : 'text-[#52635B]'
                              }`}
                            >
                              {autoCheck.eligible
                                ? autoCheck.fare > 0
                                  ? `Auto-eligible: open to all drivers · PKR ${autoCheck.fare}`
                                  : 'Auto-eligible: open to all drivers for offers'
                                : `Manual review required: ${autoCheck.reason}`}
                            </p>
                          )}
                        </div>
                        <BookingStatusText status={b.bookingStatus} language={language} />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs bg-[#F6F8F6] rounded-xl p-3">
                        <span>Rule Fare: <strong className="font-mono tabular-nums">{ruleFare > 0 ? `PKR ${ruleFare}` : 'No rule'}</strong></span>
                        <span>
                          Final Fare:{' '}
                          <strong className="font-mono tabular-nums">
                            {b.finalFare > 0
                              ? `PKR ${b.finalFare} ${isReservedVehicleBooking(b) ? '(vehicle)' : '/ pax'}`
                              : 'Unset'}
                          </strong>
                          {b.finalFare > 0 && (
                            <span className="ml-1 text-[10px] text-[#52635B]">
                              (Total PKR {calculateBookingCollection(b)})
                            </span>
                          )}
                        </span>
                        <span>Fare Decision: <strong>{b.fareAcceptanceStatus}</strong></span>
                        <span>
                          Payment:{' '}
                          <strong className={b.paymentStatus === 'paid' ? 'text-[#0E4D3A]' : 'text-[#9A5806]'}>
                            {b.paymentStatus === 'paid'
                              ? `Paid (${(b.paymentMethod || 'cash').toUpperCase()})`
                              : 'Unpaid'}
                          </strong>
                        </span>
                      </div>

                      {b.fareOverrideReason && (
                        <p className="text-xs text-[#7C4A03]">Fare override reason: {b.fareOverrideReason}</p>
                      )}
                      {b.notes && <p className="text-xs text-[#52635B]">Passenger note: {b.notes}</p>}
                      {b.aiSummary && <p className="text-xs text-[#0E4D3A]">Assistant summary: {b.aiSummary}</p>}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-semibold text-[#52635B] mb-1">
                            Final Fare (PKR){!canApproveBookings ? ' (read-only)' : ''}
                          </label>
                          <input
                            type="number"
                            min={0}
                            disabled={!canApproveBookings}
                            value={editingFare[b.id] ?? String(b.finalFare || ruleFare || '')}
                            onChange={(e) =>
                              setEditingFare((prev) => ({ ...prev, [b.id]: e.target.value }))
                            }
                            placeholder="Enter approved PKR"
                            className="w-full min-h-[42px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 text-xs font-mono tabular-nums disabled:opacity-60"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-[#52635B] mb-1">
                            Admin / Dispatcher Note
                          </label>
                          <input
                            type="text"
                            value={editingNote[b.id] ?? b.adminNote}
                            onChange={(e) =>
                              setEditingNote((prev) => ({ ...prev, [b.id]: e.target.value }))
                            }
                            placeholder="Optional message to passenger"
                            className="w-full min-h-[42px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 text-xs"
                          />
                        </div>
                      </div>

                      {needsOverrideReason && canApproveBookings && (
                        <div>
                          <label className="block text-[11px] font-semibold text-[#9A5806] mb-1">
                            Mandatory Fare Override Reason (rule fare is PKR {ruleFare})
                          </label>
                          <input
                            type="text"
                            maxLength={400}
                            value={editingOverrideReason[b.id] ?? b.fareOverrideReason ?? ''}
                            onChange={(e) =>
                              setEditingOverrideReason((prev) => ({ ...prev, [b.id]: e.target.value }))
                            }
                            placeholder="Explain why final fare differs from approved fare table..."
                            className="w-full min-h-[40px] rounded-xl border border-[#F3D39B] bg-[#FDF3E3] px-3 text-xs"
                          />
                        </div>
                      )}

                      <div className="flex flex-wrap gap-2">
                        {canApproveBookings && (
                          <button
                            type="button"
                            onClick={() => void handleReleaseOpenRide(b)}
                            className="min-h-[40px] px-4 rounded-xl bg-[#0E4D3A] text-white text-xs font-semibold"
                          >
                            {b.bookingStatus === 'LOOKING_FOR_DRIVERS' || b.bookingStatus === 'APPROVED'
                              ? 'Update Fare & Re-Publish'
                              : 'Publish to Eligible Drivers'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            void handleQuickStatus(
                              b,
                              'COLLECTING_DETAILS',
                              'Admin requested additional details for your booking.',
                            )
                          }
                          className="min-h-[40px] px-3.5 rounded-xl border border-[#F3D39B] bg-[#FDF3E3] text-[#7C4A03] text-xs font-semibold"
                        >
                          Request Info
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void handleQuickStatus(b, 'REJECTED', 'Booking could not be approved at this time.')
                          }
                          className="min-h-[40px] px-3.5 rounded-xl border border-[#FECACA] text-[#991B1B] text-xs font-semibold"
                        >
                          Reject
                        </button>
                        <button
                          type="button"
                          onClick={() => setChatBooking(b)}
                          className="min-h-[40px] px-3.5 rounded-xl border border-[#DCE3DF] text-xs font-semibold inline-flex items-center gap-1.5"
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                          <span>Support Chat</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* DRIVERS */}
        {tab === 'drivers' && (
          <div className="space-y-5">
            <h1 className="text-2xl font-bold text-[#14201B]">Driver Registrations</h1>
            {drivers.length === 0 ? (
              <div className="bg-white border border-[#DCE3DF] rounded-2xl p-8 text-center text-sm text-[#52635B]">
                No driver registrations yet. Drivers can register via the public QR link.
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {drivers.map((d) => (
                  <div key={d.id} className="bg-white border border-[#DCE3DF] rounded-2xl p-5 space-y-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-base font-bold text-[#14201B]">{d.fullName}</p>
                        <p className="text-xs text-[#52635B] tabular-nums">
                          {d.phone} · {d.vehicleType} · {d.vehicleRegistration} · Capacity {d.vehicleCapacity}
                        </p>
                        <p
                          className={`text-[11px] font-semibold mt-1 ${
                            d.phoneVerified ? 'text-[#0E4D3A]' : 'text-[#9A5806]'
                          }`}
                        >
                          {d.phoneVerified ? 'Phone Verified (Manual)' : 'Phone Unverified'}
                        </p>
                        {(() => {
                          const age = d.dateOfBirth ? calculateAgeYears(d.dateOfBirth) : null;
                          const cnicOk = d.cnic ? isValidPakistaniCnic(d.cnic) : false;
                          return (
                            <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                              <span
                                className={`px-2 py-0.5 rounded-md font-mono font-semibold border ${
                                  d.cnicVerified
                                    ? 'bg-[#E7F0EC] text-[#0E4D3A] border-[#B8D8C9]'
                                    : cnicOk
                                      ? 'bg-[#FDF3E3] text-[#9A5806] border-[#F3D39B]'
                                      : 'bg-[#F6F8F6] text-[#52635B] border-[#DCE3DF]'
                                }`}
                              >
                                {d.cnic ? `CNIC: ${d.cnic}` : 'CNIC missing'}
                                {d.cnicVerified ? ' · Verified' : ''}
                              </span>
                              {d.dateOfBirth ? (
                                <span
                                  className={`px-2 py-0.5 rounded-md font-semibold border ${
                                    age !== null && age >= 18
                                      ? 'bg-[#E7F0EC] text-[#0E4D3A] border-[#B8D8C9]'
                                      : 'bg-[#FEE2E2] text-[#991B1B] border-[#FECACA]'
                                  }`}
                                >
                                  DOB: {d.dateOfBirth} ({age !== null ? `${age} yrs` : 'Invalid'})
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded-md bg-[#F6F8F6] text-[#52635B] border border-[#DCE3DF]">
                                  DOB missing
                                </span>
                              )}
                            </div>
                          );
                        })()}
                      </div>
                      <div className="flex flex-col items-end gap-1">
                        <span className="text-xs font-semibold uppercase text-[#0E4D3A]">
                          {d.approvalStatus}
                        </span>
                        {d.isFrozen && (
                          <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-[#FEE2E2] text-[#991B1B] border border-[#FECACA]">
                            FROZEN
                          </span>
                        )}
                      </div>
                    </div>
                    {d.isFrozen && (
                      <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B]">
                        <p className="font-bold">Account Frozen for New Rides</p>
                        {d.freezeReason && <p className="mt-0.5">Reason: {d.freezeReason}</p>}
                      </div>
                    )}
                    {d.restrictionHistory && d.restrictionHistory.length > 0 && (
                      <p className="text-[10px] text-[#52635B] font-mono">
                        Last restriction event: {d.restrictionHistory[d.restrictionHistory.length - 1]}
                      </p>
                    )}
                    <p className="text-xs text-[#52635B]">{d.seatingNotes}</p>
                    {canSettleFinances && (() => {
                      const w = driverWalletMap.get(d.id);
                      const balance = w ? w.balance : 0;
                      const reconDue = w ? w.reconciliationDue || 0 : 0;
                      const wStatus = computeWalletStatus(balance, minWalletThreshold, reconDue);
                      const badgeClass =
                        wStatus === 'reconciliation_required'
                          ? 'bg-[#FEE2E2] text-[#991B1B] border-[#FECACA]'
                          : wStatus === 'recharge_required'
                            ? 'bg-[#FDF3E3] text-[#9A5806] border-[#F3D39B]'
                            : 'bg-[#E7F0EC] text-[#0E4D3A] border-[#B8D8C9]';
                      return (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 py-2">
                          <div className="text-xs">
                            <span className="text-[#52635B]">Prepaid Wallet: </span>
                            <span className="font-mono font-bold text-[#14201B]">
                              Rs. {balance}
                            </span>
                            {reconDue > 0 && (
                              <span className="ml-2 text-[#991B1B] font-semibold">
                                (Shortfall Rs. {reconDue})
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2">
                            <span
                              className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full border ${badgeClass}`}
                            >
                              {wStatus === 'active'
                                ? 'Eligible'
                                : wStatus === 'reconciliation_required'
                                  ? 'Reconcile'
                                  : 'Low / Blocked'}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setWalletFocusDriverId(d.fullName);
                                setTab('wallets');
                              }}
                              className="text-[11px] font-semibold text-[#0E4D3A] underline"
                            >
                              Open Wallet
                            </button>
                          </div>
                        </div>
                      );
                    })()}
                    {isFullAdmin && (
                      <div className="flex flex-wrap gap-2">
                        {d.approvalStatus !== 'approved' && (
                          <button
                            type="button"
                            onClick={() =>
                              adminUpdateDriver(d.id, { approvalStatus: 'approved', isActive: true })
                                .then(() =>
                                  writeAuditLog({
                                    actor,
                                    action: 'driver_approved',
                                    targetType: 'driver',
                                    targetId: d.id,
                                    previousValue: `status=${d.approvalStatus}, active=${d.isActive}`,
                                    newValue: 'status=approved, active=true',
                                    reason: `Approved driver ${d.fullName}`,
                                  }),
                                )
                                .catch((e) => setErrorBanner(formatUserFriendlyError(e, isUrdu)))
                            }
                            className="min-h-[40px] px-4 rounded-xl bg-[#0E4D3A] text-white text-xs font-semibold"
                          >
                            Approve & Activate
                          </button>
                        )}
                        {d.approvalStatus !== 'rejected' && (
                          <button
                            type="button"
                            onClick={() =>
                              adminUpdateDriver(d.id, { approvalStatus: 'rejected', isActive: false })
                                .then(() =>
                                  writeAuditLog({
                                    actor,
                                    action: 'driver_rejected',
                                    targetType: 'driver',
                                    targetId: d.id,
                                    previousValue: `status=${d.approvalStatus}, active=${d.isActive}`,
                                    newValue: 'status=rejected, active=false',
                                    reason: `Rejected driver ${d.fullName}`,
                                  }),
                                )
                                .catch((e) => setErrorBanner(formatUserFriendlyError(e, isUrdu)))
                            }
                            className="min-h-[40px] px-4 rounded-xl border border-[#FECACA] text-[#991B1B] text-xs font-semibold"
                          >
                            Reject
                          </button>
                        )}
                        {d.approvalStatus === 'approved' && (
                          <button
                            type="button"
                            onClick={() =>
                              adminUpdateDriver(d.id, { isActive: !d.isActive })
                                .then(() =>
                                  writeAuditLog({
                                    actor,
                                    action: !d.isActive ? 'driver_activated' : 'driver_deactivated',
                                    targetType: 'driver',
                                    targetId: d.id,
                                    previousValue: `active=${d.isActive}`,
                                    newValue: `active=${!d.isActive}`,
                                    reason: `Toggled driver status for ${d.fullName}`,
                                  }),
                                )
                                .catch((e) => setErrorBanner(formatUserFriendlyError(e, isUrdu)))
                            }
                            className="min-h-[40px] px-4 rounded-xl border border-[#DCE3DF] text-xs font-semibold"
                          >
                            {d.isActive ? 'Deactivate Driver' : 'Activate Driver'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            adminUpdateDriver(d.id, {
                              phoneVerified: !d.phoneVerified,
                              verifiedPhone: !d.phoneVerified ? d.phone : '',
                            }).catch((e) => setErrorBanner(formatUserFriendlyError(e, isUrdu)))
                          }
                          className="min-h-[40px] px-4 rounded-xl border border-[#DCE3DF] text-xs font-semibold text-[#0E4D3A]"
                        >
                          {d.phoneVerified ? 'Unverify Phone' : 'Mark Phone Verified'}
                        </button>
                        {d.cnic && isValidPakistaniCnic(d.cnic) && (
                          <button
                            type="button"
                            onClick={() =>
                              adminUpdateDriver(d.id, { cnicVerified: !d.cnicVerified })
                                .then(() =>
                                  writeAuditLog({
                                    actor,
                                    action: d.cnicVerified ? 'driver_cnic_unverified' : 'driver_cnic_verified',
                                    targetType: 'driver',
                                    targetId: d.id,
                                    previousValue: `cnicVerified=${Boolean(d.cnicVerified)}`,
                                    newValue: `cnicVerified=${!d.cnicVerified}`,
                                    reason: `Admin toggled CNIC verification for ${d.fullName}`,
                                  }),
                                )
                                .catch((e) => setErrorBanner(formatUserFriendlyError(e, isUrdu)))
                            }
                            className="min-h-[40px] px-4 rounded-xl border border-[#B8D8C9] bg-[#E7F0EC] text-xs font-semibold text-[#0E4D3A]"
                          >
                            {d.cnicVerified ? 'Unverify CNIC' : 'Verify CNIC'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setFreezeReason('');
                            setFreezeTarget({ kind: 'driver', driver: d, freeze: !d.isFrozen });
                          }}
                          className={`min-h-[40px] px-4 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 ${
                            d.isFrozen
                              ? 'bg-[#0E4D3A] text-white'
                              : 'border border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]'
                          }`}
                        >
                          {d.isFrozen ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                          <span>{d.isFrozen ? 'Unfreeze Account' : 'Freeze Account'}</span>
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Registered Passengers — Account Freezing & Status */}
            {isFullAdmin && (
              <div className="pt-4 space-y-3">
                <div>
                  <h2 className="text-lg font-bold text-[#14201B]">
                    Registered Passengers ({users.filter((u) => u.role === 'passenger').length})
                  </h2>
                  <p className="text-xs text-[#52635B]">
                    Freeze prevents new ride bookings without deleting history or interrupting active rides.
                  </p>
                </div>
                {users.filter((u) => u.role === 'passenger').length === 0 ? (
                  <div className="bg-white border border-[#DCE3DF] rounded-2xl p-6 text-center text-sm text-[#52635B]">
                    No passenger profiles loaded yet.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                    {users
                      .filter((u) => u.role === 'passenger')
                      .map((u) => (
                        <div
                          key={u.uid}
                          className={`bg-white border rounded-2xl p-4 flex flex-col gap-2.5 ${
                            u.isFrozen ? 'border-[#FECACA]' : 'border-[#DCE3DF]'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <p className="text-sm font-bold text-[#14201B] truncate">{u.fullName}</p>
                              <p className="text-[11px] text-[#52635B] font-mono truncate">{u.uid}</p>
                            </div>
                            <span
                              className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full border shrink-0 ${
                                u.isFrozen
                                  ? 'bg-[#FEE2E2] text-[#991B1B] border-[#FECACA]'
                                  : 'bg-[#E7F0EC] text-[#0E4D3A] border-[#B8D8C9]'
                              }`}
                            >
                              {u.isFrozen ? 'FROZEN' : 'ACTIVE'}
                            </span>
                          </div>
                          {u.isFrozen && u.freezeReason && (
                            <p className="text-xs text-[#991B1B] bg-[#FEF2F2] border border-[#FECACA] rounded-xl px-3 py-1.5">
                              Reason: {u.freezeReason}
                            </p>
                          )}
                          {u.restrictionHistory && u.restrictionHistory.length > 0 && (
                            <p className="text-[10px] text-[#52635B] font-mono truncate">
                              Last: {u.restrictionHistory[u.restrictionHistory.length - 1]}
                            </p>
                          )}
                          <div className="flex justify-end">
                            <button
                              type="button"
                              onClick={() => {
                                setFreezeReason('');
                                setFreezeTarget({ kind: 'user', user: u, freeze: !u.isFrozen });
                              }}
                              className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 ${
                                u.isFrozen
                                  ? 'bg-[#0E4D3A] text-white'
                                  : 'border border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]'
                              }`}
                            >
                              {u.isFrozen ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                              <span>{u.isFrozen ? 'Unfreeze Passenger' : 'Freeze Passenger'}</span>
                            </button>
                          </div>
                        </div>
                      ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* PREPAID COMMISSION WALLETS */}
        {tab === 'wallets' && canSettleFinances && (
          <AdminWalletsPanel
            key={walletFocusDriverId || 'all'}
            drivers={drivers}
            wallets={driverWallets}
            transactions={walletTransactions}
            bookings={bookings}
            platformSettings={platformSettings}
            actor={actor}
            isUrdu={isUrdu}
            initialDriverId={walletFocusDriverId}
            onSuccess={(msg) => {
              setErrorBanner('');
              setSuccessBanner(msg);
            }}
            onError={(msg) => {
              setSuccessBanner('');
              setErrorBanner(msg);
            }}
          />
        )}

        {/* EARNINGS, CASH/ONLINE LEDGER & SETTLEMENTS */}
        {tab === 'earnings' && canSettleFinances && (
          <div className="space-y-6">
            <h1 className="text-2xl font-bold text-[#14201B]">Driver Earnings & Settlements</h1>

            <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
              {[
                { label: 'Total Completed Fares', value: `PKR ${earningsSummary.totalGross}` },
                { label: 'Cash Collected', value: `PKR ${earningsSummary.totalCash}` },
                { label: 'Online Payments', value: `PKR ${earningsSummary.totalOnline}` },
                {
                  label: `Deductions (${platformSettings.commissionPercent}%)`,
                  value: `PKR ${earningsSummary.totalCommission}`,
                },
                { label: 'Outstanding Balance', value: `PKR ${earningsSummary.totalBalance}` },
              ].map((card) => (
                <div key={card.label} className="bg-white border border-[#DCE3DF] rounded-2xl p-4 space-y-1">
                  <p className="text-xs text-[#52635B]">{card.label}</p>
                  <p className="text-lg font-bold font-mono tabular-nums text-[#14201B]">{card.value}</p>
                </div>
              ))}
            </div>

            <div className="bg-white border border-[#DCE3DF] rounded-2xl p-5 space-y-3 overflow-x-auto">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold text-[#14201B]">Driver Earnings & Balances</h2>
                <span className="text-xs text-[#52635B]">
                  All financial settlement records are immutable and cannot be deleted.
                </span>
              </div>
              {earningsSummary.perDriver.length === 0 ? (
                <p className="text-xs text-[#52635B]">No drivers registered yet.</p>
              ) : (
                <table className="w-full text-xs text-left min-w-[780px]">
                  <thead className="text-[#52635B] border-b border-[#DCE3DF]">
                    <tr>
                      <th className="py-2 pr-3">Driver</th>
                      <th className="py-2 px-2">Rides</th>
                      <th className="py-2 px-2">Gross</th>
                      <th className="py-2 px-2">Cash</th>
                      <th className="py-2 px-2">Online</th>
                      <th className="py-2 px-2">Deductions</th>
                      <th className="py-2 px-2">Settled</th>
                      <th className="py-2 px-2">Balance</th>
                      <th className="py-2 pl-2 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DCE3DF] font-mono tabular-nums">
                    {earningsSummary.perDriver.map((row) => (
                      <tr key={row.driver.id}>
                        <td className="py-2.5 pr-3 font-sans font-semibold text-[#14201B]">
                          {row.driver.fullName}
                        </td>
                        <td className="py-2.5 px-2">{row.ridesCount}</td>
                        <td className="py-2.5 px-2">PKR {row.gross}</td>
                        <td className="py-2.5 px-2">PKR {row.cashConfirmed}</td>
                        <td className="py-2.5 px-2">PKR {row.onlineConfirmed}</td>
                        <td className="py-2.5 px-2">PKR {row.commission}</td>
                        <td className="py-2.5 px-2">PKR {row.paidOut}</td>
                        <td className="py-2.5 px-2 font-bold text-[#0E4D3A]">PKR {row.balanceDue}</td>
                        <td className="py-2.5 pl-2 text-right font-sans">
                          <button
                            type="button"
                            onClick={() => openSettleModal(row)}
                            className="min-h-[34px] px-3 rounded-lg bg-[#0E4D3A] text-white text-xs font-semibold"
                          >
                            Settle Balance
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-white border border-[#DCE3DF] rounded-2xl p-5 space-y-3">
                <h2 className="text-base font-bold text-[#14201B]">Completed Ride Payments Ledger</h2>
                {earningsSummary.completed.length === 0 ? (
                  <p className="text-xs text-[#52635B]">No completed rides yet.</p>
                ) : (
                  <div className="divide-y divide-[#DCE3DF] max-h-80 overflow-y-auto">
                    {earningsSummary.completed.map((b) => (
                      <div key={b.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                        <div>
                          <p className="font-semibold text-[#14201B]">
                            {b.pickupLocation} → {b.destination}
                          </p>
                          <p className="text-[#52635B]">
                            {b.assignedDriverName || 'Unassigned'} · PKR {b.finalFare}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {b.paymentStatus === 'paid' ? (
                            <span className="font-semibold text-[#0E4D3A] uppercase">
                              Paid ({b.paymentMethod || 'cash'})
                            </span>
                          ) : (
                            <>
                              <select
                                value={ledgerPayMethod[b.id] || 'cash'}
                                onChange={(e) =>
                                  setLedgerPayMethod((prev) => ({
                                    ...prev,
                                    [b.id]: e.target.value as PayoutMethod,
                                  }))
                                }
                                className="min-h-[32px] rounded-lg border border-[#DCE3DF] bg-[#F6F8F6] px-2 text-xs"
                              >
                                <option value="cash">Cash</option>
                                <option value="easypaisa">Easypaisa</option>
                                <option value="jazzcash">JazzCash</option>
                                <option value="bank">Bank</option>
                              </select>
                              <button
                                type="button"
                                onClick={() => void handleRecordRidePayment(b)}
                                className="min-h-[32px] px-2.5 rounded-lg bg-[#0E4D3A] text-white text-xs font-semibold"
                              >
                                Mark Paid
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="bg-white border border-[#DCE3DF] rounded-2xl p-5 space-y-3">
                <h2 className="text-base font-bold text-[#14201B]">Settlement History ({payouts.length})</h2>
                {payouts.length === 0 ? (
                  <p className="text-xs text-[#52635B]">No settlements recorded yet.</p>
                ) : (
                  <div className="divide-y divide-[#DCE3DF] max-h-80 overflow-y-auto">
                    {payouts.map((p) => (
                      <div key={p.id} className="py-2.5 flex items-start justify-between gap-3 text-xs">
                        <div>
                          <p className="font-semibold text-[#14201B]">
                            {p.driverName}{' '}
                            <span className="font-mono text-[11px] text-[#52635B]">
                              {p.settlementId || p.id}
                            </span>
                          </p>
                          <p className="text-[#52635B]">
                            <span className="uppercase">{p.method}</span> · {p.settlementDate || formatDateTime(p.createdAt)}
                            {p.recordedByName ? ` · By ${p.recordedByName}` : ''}
                            {p.reference ? ` · Ref: ${p.reference}` : ''}
                          </p>
                        </div>
                        <span className="font-mono font-bold text-[#0E4D3A] tabular-nums shrink-0">
                          PKR {p.amount}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ROUTES & FIXED FARE RULES */}
        {tab === 'routes' && canManageFares && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h1 className="text-2xl font-bold text-[#14201B]">{copy.routesFares}</h1>
              {isFullAdmin && !routes.some((r) => r.id === DEFAULT_PILOT_ROUTE.id) && (
                <button
                  type="button"
                  onClick={handleSeedPilot}
                  className="min-h-[42px] px-4 rounded-xl bg-[#0E4D3A] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Plus className="w-4 h-4" />
                  <span>Activate Pilot Route (ASC → Shobra Chowk)</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {isFullAdmin && (
                <form onSubmit={handleAddRoute} className="bg-white border border-[#DCE3DF] rounded-2xl p-6 space-y-4">
                  <h2 className="text-base font-bold">Add Service Route</h2>
                  <input
                    type="text"
                    required
                    value={newRouteName}
                    onChange={(e) => setNewRouteName(e.target.value)}
                    placeholder="Route name (e.g. ASC Colony → Cantt Market)"
                    className="w-full min-h-[44px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 text-sm"
                  />
                  <div className="grid grid-cols-2 gap-3">
                    <input
                      type="text"
                      required
                      value={newPickupArea}
                      onChange={(e) => setNewPickupArea(e.target.value)}
                      placeholder="Pickup area"
                      className="w-full min-h-[44px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 text-sm"
                    />
                    <input
                      type="text"
                      required
                      value={newDestArea}
                      onChange={(e) => setNewDestArea(e.target.value)}
                      placeholder="Destination area"
                      className="w-full min-h-[44px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 text-sm"
                    />
                  </div>
                  <input
                    type="number"
                    step="0.1"
                    min={0.1}
                    value={newDistanceKm}
                    onChange={(e) => setNewDistanceKm(Number(e.target.value))}
                    placeholder="Distance km"
                    className="w-full min-h-[44px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 text-sm font-mono tabular-nums"
                  />
                  <button type="submit" className="min-h-[44px] px-5 rounded-xl bg-[#0E4D3A] text-white text-sm font-semibold">
                    Save Route
                  </button>
                </form>
              )}

              <form onSubmit={handleSaveFareRule} className="bg-white border border-[#DCE3DF] rounded-2xl p-6 space-y-4">
                <h2 className="text-base font-bold">Configure Fixed Fare Rule</h2>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <select
                    value={fareRouteId}
                    onChange={(e) => setFareRouteId(e.target.value)}
                    className="min-h-[44px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 text-xs"
                  >
                    {routes.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.routeName}
                      </option>
                    ))}
                  </select>
                  <select
                    value={fareVehicleType}
                    onChange={(e) => setFareVehicleType(e.target.value as FareVehicleType)}
                    className="min-h-[44px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 text-xs"
                  >
                    {(Object.keys(VEHICLE_TYPE_LABELS) as FareVehicleType[]).map((vt) => (
                      <option key={vt} value={vt}>
                        {VEHICLE_TYPE_LABELS[vt]}
                      </option>
                    ))}
                  </select>
                  <select
                    value={fareRideType}
                    onChange={(e) => setFareRideType(e.target.value as RideType)}
                    className="min-h-[44px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 text-xs"
                  >
                    <option value="shared">Shared Seat</option>
                    <option value="private">Private / Urgent</option>
                    <option value="scheduled">Scheduled</option>
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-[#52635B] mb-1">Base Fare (PKR)</label>
                    <input
                      type="number"
                      min={0}
                      value={baseFare}
                      onChange={(e) => setBaseFare(Number(e.target.value))}
                      className="w-full min-h-[44px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 text-sm font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#52635B] mb-1">Per Passenger (PKR)</label>
                    <input
                      type="number"
                      min={0}
                      value={perPassengerFare}
                      onChange={(e) => setPerPassengerFare(Number(e.target.value))}
                      className="w-full min-h-[44px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 text-sm font-mono tabular-nums"
                    />
                  </div>
                </div>
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#14201B]">
                  <input
                    type="checkbox"
                    checked={fareIsActive}
                    onChange={(e) => setFareIsActive(e.target.checked)}
                    className="w-4 h-4 accent-[#0E4D3A]"
                  />
                  Rule is active
                </label>
                <input
                  type="text"
                  required
                  minLength={3}
                  maxLength={400}
                  value={fareChangeReason}
                  onChange={(e) => setFareChangeReason(e.target.value)}
                  placeholder="Mandatory reason for change (e.g. Fuel price adjustment)"
                  className="w-full min-h-[44px] rounded-xl border border-[#F3D39B] bg-[#FDF3E3] px-3 text-xs"
                />
                <input
                  type="text"
                  value={fareNotes}
                  onChange={(e) => setFareNotes(e.target.value)}
                  placeholder="Policy note (optional)"
                  className="w-full min-h-[42px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 text-xs"
                />
                <button
                  type="submit"
                  disabled={routes.length === 0}
                  className="min-h-[44px] px-5 rounded-xl bg-[#0E4D3A] text-white text-sm font-semibold disabled:opacity-50"
                >
                  Save Fare Rule & Log History
                </button>
              </form>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-white border border-[#DCE3DF] rounded-2xl p-5">
                <h3 className="text-sm font-bold mb-3">Active Routes</h3>
                {routes.length === 0 ? (
                  <p className="text-xs text-[#52635B]">No routes added yet.</p>
                ) : (
                  <ul className="divide-y divide-[#DCE3DF] text-xs">
                    {routes.map((r) => (
                      <li key={r.id} className="py-2.5 flex justify-between">
                        <span className="font-semibold">{r.routeName}</span>
                        <span className="font-mono text-[#52635B]">{r.distanceKm} km</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div className="bg-white border border-[#DCE3DF] rounded-2xl p-5">
                <h3 className="text-sm font-bold mb-3">Configured Fixed Fare Rules</h3>
                {fareRules.length === 0 ? (
                  <p className="text-xs text-[#52635B]">No fare rules configured yet — bookings default to manual admin pricing.</p>
                ) : (
                  <ul className="divide-y divide-[#DCE3DF] text-xs">
                    {fareRules.map((fr) => (
                      <li key={fr.id} className="py-2.5 flex items-center justify-between gap-2">
                        <div>
                          <p className="font-semibold">
                            {fr.routeId} · {VEHICLE_TYPE_LABELS[fr.vehicleType || 'any']} · {fr.rideType}
                            {!fr.isActive && <span className="text-[#991B1B] ml-1.5">(Inactive)</span>}
                          </p>
                          <p className="font-mono tabular-nums text-[#52635B]">
                            Base PKR {fr.baseFare} · +PKR {fr.perPassengerFare}/pax
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setFareRouteId(fr.routeId);
                            setFareVehicleType(fr.vehicleType || 'any');
                            setFareRideType(fr.rideType);
                            setBaseFare(fr.baseFare);
                            setPerPassengerFare(fr.perPassengerFare);
                            setFareIsActive(fr.isActive);
                            setFareNotes(fr.notes);
                          }}
                          className="text-xs font-semibold text-[#0E4D3A] underline shrink-0"
                        >
                          Edit
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            <div className="bg-white border border-[#DCE3DF] rounded-2xl p-5 space-y-3 overflow-x-auto">
              <h3 className="text-sm font-bold text-[#14201B]">Fare Change History ({fareHistory.length})</h3>
              {fareHistory.length === 0 ? (
                <p className="text-xs text-[#52635B]">No fare rule changes recorded yet.</p>
              ) : (
                <table className="w-full text-xs text-left min-w-[680px]">
                  <thead className="text-[#52635B] border-b border-[#DCE3DF]">
                    <tr>
                      <th className="py-2 pr-3">When</th>
                      <th className="py-2 px-2">Rule</th>
                      <th className="py-2 px-2">Previous</th>
                      <th className="py-2 px-2">New</th>
                      <th className="py-2 px-2">Changed By</th>
                      <th className="py-2 pl-2">Reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DCE3DF]">
                    {fareHistory.map((h) => (
                      <tr key={h.id}>
                        <td className="py-2 pr-3 whitespace-nowrap text-[#52635B]">{formatDateTime(h.createdAt)}</td>
                        <td className="py-2 px-2 font-semibold">
                          {h.routeId} · {VEHICLE_TYPE_LABELS[h.vehicleType]} · {h.rideType}
                        </td>
                        <td className="py-2 px-2 font-mono text-[#52635B]">
                          {h.previousBaseFare} / +{h.previousPerPassengerFare}
                        </td>
                        <td className="py-2 px-2 font-mono font-semibold text-[#0E4D3A]">
                          {h.newBaseFare} / +{h.newPerPassengerFare}
                        </td>
                        <td className="py-2 px-2">
                          {h.changedByName} <span className="text-[#52635B]">({h.changedByRole})</span>
                        </td>
                        <td className="py-2 pl-2 text-[#14201B]">{h.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
            <AdminLocalitiesPanel
              uid={uid}
              language={language}
              isFullAdmin={isFullAdmin}
              actor={actor}
              auditLogs={auditLogs}
            />
          </div>
        )}

        {/* LIVE MONITOR */}
        {tab === 'live' && (() => {
          const trackedBookingId = activeLocs[0]?.bookingId || activePaxLocs[0]?.bookingId || '';
          const trackedBooking =
            bookings.find((bk) => bk.id === trackedBookingId) ||
            bookings.find((bk) => bk.bookingStatus === 'IN_PROGRESS' || bk.bookingStatus === 'CONFIRMED') ||
            null;
          return (
            <div className="space-y-5">
              <h1 className="text-2xl font-bold text-[#14201B]">Live Ride Monitor</h1>
              <div className="bg-white border border-[#DCE3DF] rounded-2xl p-5 space-y-4">
                {trackedBooking && (
                  <p className="text-xs font-semibold text-[#0E4D3A]">
                    Tracking active route: {trackedBooking.pickupLocation} → {trackedBooking.destination} ({trackedBooking.assignedDriverName || 'Assigned driver'})
                  </p>
                )}
                <RideMap
                  pickupLat={trackedBooking?.pickupLat ?? DEFAULT_PILOT_ROUTE.pickupLat}
                  pickupLng={trackedBooking?.pickupLng ?? DEFAULT_PILOT_ROUTE.pickupLng}
                  pickupLabel={trackedBooking?.pickupLocation ?? 'ASC Housing Society'}
                  destLat={trackedBooking?.destLat ?? DEFAULT_PILOT_ROUTE.destLat}
                  destLng={trackedBooking?.destLng ?? DEFAULT_PILOT_ROUTE.destLng}
                  destLabel={trackedBooking?.destination ?? 'Shobra Chowk'}
                  driverLocation={activeLocs[0] || null}
                  passengerLocation={activePaxLocs[0] || null}
                  heightClass="h-96"
                  language={language}
                  showDistance
                />
                <p className="text-xs text-[#52635B]">
                  Active driver GPS streams: <strong className="font-mono tabular-nums">{activeLocs.length}</strong> · Active passenger GPS streams: <strong className="font-mono tabular-nums">{activePaxLocs.length}</strong>. Planned road route (solid green) is displayed separately from live GPS pins.
                </p>
              </div>
            </div>
          );
        })()}

        {/* SAFETY & RATINGS */}
        {tab === 'safety' && (
          <div className="space-y-6">
            <h1 className="text-2xl font-bold text-[#14201B]">Safety Reports & Driver Ratings</h1>

            {/* Driver Rating Averages */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {driverRatingSummary.length === 0 ? (
                <div className="sm:col-span-2 lg:col-span-3 bg-white border border-[#DCE3DF] rounded-2xl p-5 text-sm text-[#52635B]">
                  No driver ratings submitted yet.
                </div>
              ) : (
                driverRatingSummary.map((d) => (
                  <div key={d.driverId} className="bg-white border border-[#DCE3DF] rounded-2xl p-5 flex items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-bold text-[#14201B]">{d.name}</p>
                      <p className="text-xs text-[#52635B] tabular-nums">
                        {d.count} {d.count === 1 ? 'rating' : 'ratings'}
                      </p>
                    </div>
                    <span className="text-lg font-bold font-mono tabular-nums text-[#9A5806] inline-flex items-center gap-1">
                      <Star className="w-4 h-4 fill-[#C26E08] text-[#C26E08]" />
                      {d.avg.toFixed(1)}
                    </span>
                  </div>
                ))
              )}
            </div>

            {/* Confidential Reports Queue */}
            <div className="space-y-3">
              <h2 className="text-base font-bold text-[#14201B]">Confidential Driver Reports ({reports.length})</h2>
              {reports.length === 0 ? (
                <div className="bg-white border border-[#DCE3DF] rounded-2xl p-6 text-sm text-[#52635B]">
                  No reports filed.
                </div>
              ) : (
                <div className="space-y-3">
                  {reports.map((rep) => (
                    <div key={rep.id} className="bg-white border border-[#DCE3DF] rounded-2xl p-5 space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                        <div>
                          <p className="text-sm font-bold text-[#14201B]">
                            {REPORT_CATEGORY_LABELS[rep.category].en} · Driver: {rep.driverName}
                          </p>
                          <p className="text-xs text-[#52635B] mt-0.5 tabular-nums">
                            Reported by {rep.passengerName} · Booking {rep.bookingId} · {formatDateTime(rep.createdAt)}
                          </p>
                        </div>
                        <span className="text-xs font-semibold text-[#991B1B] uppercase">
                          {REPORT_STATUS_LABELS[rep.status].en}
                        </span>
                      </div>
                      <p className="text-sm text-[#14201B] bg-[#F6F8F6] rounded-xl p-3">{rep.details}</p>
                      <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
                        <select
                          value={editingReportStatus[rep.id] || rep.status}
                          onChange={(e) =>
                            setEditingReportStatus((prev) => ({
                              ...prev,
                              [rep.id]: e.target.value as DriverReportStatus,
                            }))
                          }
                          className="md:col-span-3 min-h-[40px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 text-xs font-semibold"
                        >
                          <option value="open">Open</option>
                          <option value="reviewing">Under Review</option>
                          <option value="resolved">Resolved</option>
                          <option value="dismissed">Dismissed</option>
                        </select>
                        <input
                          type="text"
                          maxLength={400}
                          value={editingReportNote[rep.id] ?? rep.adminNote}
                          onChange={(e) =>
                            setEditingReportNote((prev) => ({ ...prev, [rep.id]: e.target.value }))
                          }
                          placeholder="Internal review note..."
                          className="md:col-span-6 min-h-[40px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => handleSaveReportReview(rep)}
                          className="md:col-span-3 min-h-[40px] rounded-xl bg-[#0E4D3A] text-white text-xs font-semibold"
                        >
                          Save Update
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Recent Ratings List */}
            <div className="space-y-3">
              <h2 className="text-base font-bold text-[#14201B]">Recent Passenger Ratings ({ratings.length})</h2>
              {ratings.length === 0 ? (
                <div className="bg-white border border-[#DCE3DF] rounded-2xl p-6 text-sm text-[#52635B]">
                  No passenger ratings yet.
                </div>
              ) : (
                <div className="bg-white border border-[#DCE3DF] rounded-2xl divide-y divide-[#DCE3DF]">
                  {ratings.map((rat) => (
                    <div key={rat.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-[#14201B]">
                          {rat.driverName}{' '}
                          <span className="font-normal text-[#52635B]">rated by {rat.passengerName}</span>
                        </p>
                        {rat.comment && <p className="text-xs text-[#52635B] mt-0.5">{rat.comment}</p>}
                        <p className="text-[11px] text-[#52635B] mt-0.5 tabular-nums">{formatDateTime(rat.createdAt)}</p>
                      </div>
                      <span className="text-sm font-bold font-mono tabular-nums text-[#9A5806] inline-flex items-center gap-1 shrink-0">
                        <Star className="w-4 h-4 fill-[#C26E08] text-[#C26E08]" />
                        {rat.rating}/5
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* HELPER DISPATCHERS (ADMIN ONLY) */}
        {tab === 'dispatchers' && isFullAdmin && (
          <div className="space-y-6">
            <div>
              <h1 className="text-2xl font-bold text-[#14201B]">Helper Dispatchers (RBAC)</h1>
              <p className="text-sm text-[#52635B] mt-1">
                Permissions are enforced strictly by Firestore backend security rules. Dispatchers can never manage API credentials, core settings, admins, security rules, or view audit logs.
              </p>
            </div>

            <form onSubmit={handleSaveDispatcher} className="bg-white border border-[#DCE3DF] rounded-2xl p-6 space-y-4 max-w-2xl">
              <h2 className="text-base font-bold text-[#14201B]">Assign / Update Dispatcher</h2>
              <select
                required
                value={dispTargetUid}
                onChange={(e) => {
                  const target = e.target.value;
                  setDispTargetUid(target);
                  const existing = dispatchers.find((d) => d.uid === target);
                  if (existing) {
                    setDispIsActive(existing.isActive);
                    setDispCanApprove(existing.canApproveBookings);
                    setDispCanFares(existing.canManageFares);
                    setDispCanSettle(existing.canSettleFinances);
                  } else {
                    setDispIsActive(true);
                    setDispCanApprove(true);
                    setDispCanFares(false);
                    setDispCanSettle(false);
                  }
                }}
                className="w-full min-h-[44px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 text-sm"
              >
                <option value="">Select a registered user...</option>
                {users
                  .filter((u) => u.uid !== uid)
                  .map((u) => (
                    <option key={u.uid} value={u.uid}>
                      {u.fullName} ({u.role})
                    </option>
                  ))}
              </select>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs font-semibold">
                <label className="inline-flex items-center gap-2 p-3 rounded-xl border border-[#DCE3DF]">
                  <input
                    type="checkbox"
                    checked={dispIsActive}
                    onChange={(e) => setDispIsActive(e.target.checked)}
                    className="w-4 h-4 accent-[#0E4D3A]"
                  />
                  Active Dispatcher Access
                </label>
                <label className="inline-flex items-center gap-2 p-3 rounded-xl border border-[#DCE3DF]">
                  <input
                    type="checkbox"
                    checked={dispCanApprove}
                    onChange={(e) => setDispCanApprove(e.target.checked)}
                    className="w-4 h-4 accent-[#0E4D3A]"
                  />
                  Can Approve Bookings & Set Ride Fares
                </label>
                <label className="inline-flex items-center gap-2 p-3 rounded-xl border border-[#DCE3DF]">
                  <input
                    type="checkbox"
                    checked={dispCanFares}
                    onChange={(e) => setDispCanFares(e.target.checked)}
                    className="w-4 h-4 accent-[#0E4D3A]"
                  />
                  Can Manage Core Fare Rules
                </label>
                <label className="inline-flex items-center gap-2 p-3 rounded-xl border border-[#DCE3DF]">
                  <input
                    type="checkbox"
                    checked={dispCanSettle}
                    onChange={(e) => setDispCanSettle(e.target.checked)}
                    className="w-4 h-4 accent-[#0E4D3A]"
                  />
                  Can Settle Driver Finances
                </label>
              </div>

              <button
                type="submit"
                disabled={savingDispatcher}
                className="min-h-[44px] px-5 rounded-xl bg-[#0E4D3A] text-white text-sm font-semibold disabled:opacity-50"
              >
                {savingDispatcher ? 'Saving...' : 'Save Dispatcher Permissions'}
              </button>
            </form>

            <div className="bg-white border border-[#DCE3DF] rounded-2xl p-5 space-y-3 overflow-x-auto">
              <h2 className="text-base font-bold text-[#14201B]">Current Dispatchers ({dispatchers.length})</h2>
              {dispatchers.length === 0 ? (
                <p className="text-xs text-[#52635B]">No helper dispatchers added yet.</p>
              ) : (
                <table className="w-full text-xs text-left min-w-[620px]">
                  <thead className="text-[#52635B] border-b border-[#DCE3DF]">
                    <tr>
                      <th className="py-2 pr-3">Name</th>
                      <th className="py-2 px-2">Status</th>
                      <th className="py-2 px-2">Approve Bookings</th>
                      <th className="py-2 px-2">Manage Fares</th>
                      <th className="py-2 px-2">Settle Finances</th>
                      <th className="py-2 pl-2 text-right">Edit</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DCE3DF]">
                    {dispatchers.map((d) => (
                      <tr key={d.uid}>
                        <td className="py-2.5 pr-3 font-semibold">{d.fullName}</td>
                        <td className={`py-2.5 px-2 font-semibold ${d.isActive ? 'text-[#0E4D3A]' : 'text-[#991B1B]'}`}>
                          {d.isActive ? 'Active' : 'Disabled'}
                        </td>
                        <td className="py-2.5 px-2">{d.canApproveBookings ? 'Yes' : 'No'}</td>
                        <td className="py-2.5 px-2">{d.canManageFares ? 'Yes' : 'No'}</td>
                        <td className="py-2.5 px-2">{d.canSettleFinances ? 'Yes' : 'No'}</td>
                        <td className="py-2.5 pl-2 text-right">
                          <button
                            type="button"
                            onClick={() => {
                              setDispTargetUid(d.uid);
                              setDispIsActive(d.isActive);
                              setDispCanApprove(d.canApproveBookings);
                              setDispCanFares(d.canManageFares);
                              setDispCanSettle(d.canSettleFinances);
                            }}
                            className="text-xs font-semibold text-[#0E4D3A] underline"
                          >
                            Edit
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}

        {/* IMMUTABLE ACTIVITY AUDIT LOG (ADMIN ONLY) */}
        {tab === 'audit' && isFullAdmin && (
          <div className="space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h1 className="text-2xl font-bold text-[#14201B]">Activity Audit Log</h1>
                <p className="text-xs text-[#52635B] mt-0.5">
                  Immutable log of approvals, assignments, fare changes, cancellations, settlements, and permission updates. Admin-only.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <select
                  value={auditTargetFilter}
                  onChange={(e) => setAuditTargetFilter(e.target.value as 'all' | AuditTargetType)}
                  className="min-h-[40px] rounded-xl border border-[#DCE3DF] bg-white px-3 text-xs"
                >
                  <option value="all">All Actions</option>
                  <option value="booking">Bookings</option>
                  <option value="driver">Drivers</option>
                  <option value="fare_rule">Fare Rules</option>
                  <option value="settlement">Settlements</option>
                  <option value="dispatcher">Dispatchers</option>
                  <option value="settings">Settings</option>
                </select>
                <input
                  type="search"
                  value={auditSearch}
                  onChange={(e) => setAuditSearch(e.target.value)}
                  placeholder="Search actor, action, ID..."
                  className="min-h-[40px] rounded-xl border border-[#DCE3DF] bg-white px-3 text-xs"
                />
              </div>
            </div>

            <div className="bg-white border border-[#DCE3DF] rounded-2xl p-5 overflow-x-auto">
              {filteredAuditLogs.length === 0 ? (
                <p className="text-xs text-[#52635B]">No audit log entries match your filter.</p>
              ) : (
                <table className="w-full text-xs text-left min-w-[780px]">
                  <thead className="text-[#52635B] border-b border-[#DCE3DF]">
                    <tr>
                      <th className="py-2 pr-3">Time</th>
                      <th className="py-2 px-2">Actor</th>
                      <th className="py-2 px-2">Action</th>
                      <th className="py-2 px-2">Target</th>
                      <th className="py-2 px-2">Previous → New</th>
                      <th className="py-2 pl-2">Reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DCE3DF]">
                    {filteredAuditLogs.map((l) => (
                      <tr key={l.id}>
                        <td className="py-2.5 pr-3 whitespace-nowrap text-[#52635B]">
                          {formatDateTime(l.createdAt)}
                        </td>
                        <td className="py-2.5 px-2">
                          <p className="font-semibold text-[#14201B]">{l.actorName}</p>
                          <p className="text-[11px] text-[#52635B] uppercase">{l.actorRole}</p>
                        </td>
                        <td className="py-2.5 px-2 font-mono text-[11px]">{l.action}</td>
                        <td className="py-2.5 px-2 font-mono text-[11px] text-[#52635B]">
                          {l.targetType}:{l.targetId.slice(0, 14)}
                        </td>
                        <td className="py-2.5 px-2 text-[11px] max-w-[260px]">
                          {l.previousValue && (
                            <p className="text-[#52635B] truncate" title={l.previousValue}>
                              Prev: {l.previousValue}
                            </p>
                          )}
                          <p className="text-[#0E4D3A] font-medium truncate" title={l.newValue}>
                            New: {l.newValue}
                          </p>
                        </td>
                        <td className="py-2.5 pl-2 text-[#14201B] max-w-[180px]">{l.reason || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}

        {/* OPERATIONS SETTINGS, QR & PILOT SETUP */}
        {tab === 'setup' && isFullAdmin && (
          <div className="space-y-6 max-w-3xl">
            <h1 className="text-2xl font-bold text-[#14201B]">Operations Settings & Pilot Setup</h1>

            <form onSubmit={handleSavePlatformSettings} className="bg-white border border-[#DCE3DF] rounded-2xl p-6 space-y-5">
              <h2 className="text-base font-bold text-[#14201B]">Automation, Thresholds & Commission</h2>

              <label className="flex items-start gap-3 p-4 rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoApproveInput}
                  onChange={(e) => setAutoApproveInput(e.target.checked)}
                  className="w-4 h-4 mt-0.5 accent-[#0E4D3A]"
                />
                <span className="text-xs leading-relaxed">
                  <strong className="block text-sm text-[#14201B]">Auto-Publish Eligible Rides</strong>
                  When <strong>Enabled (recommended)</strong>, valid bookings calculate road distance & fare automatically and publish immediately to eligible drivers as <strong>Looking for Drivers</strong> — no manual admin review required. Only invalid or exception bookings land in <strong>Needs Attention</strong>. Turn off to switch intentionally to <strong>Manual Dispatch Mode</strong> where all new bookings are held for admin review.
                </span>
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#14201B] mb-1.5">
                    Driver Non-Response Threshold (minutes)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={60}
                    value={responseTimeoutInput}
                    onChange={(e) => setResponseTimeoutInput(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 text-sm font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#14201B] mb-1.5">
                    Platform Commission / Deduction (%)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    step="0.5"
                    value={commissionInput}
                    onChange={(e) => setCommissionInput(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 text-sm font-mono tabular-nums"
                  />
                </div>
              </div>

              <div className="pt-4 border-t border-[#DCE3DF] space-y-3">
                <div>
                  <h3 className="text-sm font-bold text-[#14201B]">
                    Driver Prepaid Commission Wallet Policy
                  </h3>
                  <p className="text-xs text-[#52635B] mt-0.5">
                    Drivers pay offline; admin recharges their prepaid wallet. Commission ({commissionInput || '10'}%) is automatically deducted on each completed ride. At or below the minimum threshold, new rides pause without interrupting active rides.
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-[#14201B] mb-1.5">
                      Minimum Wallet Balance Threshold (PKR)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={10000}
                      step="10"
                      value={minWalletInput}
                      onChange={(e) => setMinWalletInput(e.target.value)}
                      className="w-full min-h-[44px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 text-sm font-mono tabular-nums"
                    />
                    <p className="text-[10px] text-[#52635B] mt-0.5">
                      Default Rs. 100 — balance ≤ this blocks new ride offers
                    </p>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#14201B] mb-1.5">
                      Low-Balance Warning Buffer (PKR)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={5000}
                      step="10"
                      value={walletWarningBufferInput}
                      onChange={(e) => setWalletWarningBufferInput(e.target.value)}
                      className="w-full min-h-[44px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 text-sm font-mono tabular-nums"
                    />
                    <p className="text-[10px] text-[#52635B] mt-0.5">
                      Warn drivers when balance is within this amount above threshold
                    </p>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#14201B] mb-1.5">
                    Driver Recharge Payment Instructions
                  </label>
                  <textarea
                    rows={2}
                    value={walletInstructionsInput}
                    onChange={(e) => setWalletInstructionsInput(e.target.value)}
                    placeholder={DEFAULT_WALLET_PAYMENT_INSTRUCTIONS}
                    className="w-full rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 py-2 text-xs leading-relaxed"
                  />
                </div>
              </div>

              <div className="pt-4 border-t border-[#DCE3DF] space-y-4">
                <div>
                  <h3 className="text-sm font-bold text-[#14201B]">
                    Smart Distance-Based Fare Pricing (Per Passenger)
                  </h3>
                  <p className="text-xs text-[#52635B] mt-0.5">
                    Changes update both the Passenger Fare Calculator and Driver Earnings Calculator automatically.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#14201B] mb-1">
                      Max Passenger Capacity
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={12}
                      value={maxCapacityInput}
                      onChange={(e) => setMaxCapacityInput(e.target.value)}
                      className="w-full min-h-[42px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 text-sm font-mono tabular-nums"
                    />
                    <p className="text-[10px] text-[#52635B] mt-0.5">Default 8 seats (driver separate)</p>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#14201B] mb-1">
                      Minimum Fare (PKR)
                    </label>
                    <input
                      type="number"
                      min={10}
                      max={500}
                      value={minFareInput}
                      onChange={(e) => setMinFareInput(e.target.value)}
                      className="w-full min-h-[42px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 text-sm font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#14201B] mb-1">
                      Minimum Distance (km)
                    </label>
                    <input
                      type="number"
                      min={0.5}
                      max={20}
                      step="0.5"
                      value={minDistInput}
                      onChange={(e) => setMinDistInput(e.target.value)}
                      className="w-full min-h-[42px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 text-sm font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#14201B] mb-1">
                      Per-km Rate (PKR/km)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={200}
                      step="1"
                      value={perKmInput}
                      onChange={(e) => setPerKmInput(e.target.value)}
                      className="w-full min-h-[42px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 text-sm font-mono tabular-nums"
                    />
                  </div>
                </div>

                {/* Group / Family Vehicle Tariff Controls */}
                <div className="rounded-xl border border-[#F3D39B] bg-[#FDF3E3]/60 p-4 space-y-3">
                  <div>
                    <h4 className="text-xs font-extrabold uppercase tracking-wide text-[#9A5806]">
                      Group / Family Vehicle Tariff
                    </h4>
                    <p className="text-[11px] text-[#7C4A03] mt-0.5">
                      Reserved single-vehicle fare for families/groups (1–{Number(maxCapacityInput) || 8} passengers) — never multiplied by passenger count.
                    </p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-[#14201B] mb-1">
                        Group Pricing Mode
                      </label>
                      <select
                        value={groupPricingModeInput}
                        onChange={(e) => setGroupPricingModeInput(e.target.value as GroupPricingMode)}
                        className="w-full min-h-[42px] rounded-xl border border-[#F3D39B] bg-white px-3 text-xs font-semibold"
                      >
                        <option value="multiplier">Multiplier of individual fare</option>
                        <option value="fixed">Fixed vehicle-distance tariff</option>
                      </select>
                    </div>
                    {groupPricingModeInput === 'multiplier' ? (
                      <div>
                        <label className="block text-xs font-semibold text-[#14201B] mb-1">
                          Multiplier (default 2×)
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={10}
                          step="0.5"
                          value={groupMultiplierInput}
                          onChange={(e) => setGroupMultiplierInput(e.target.value)}
                          className="w-full min-h-[42px] rounded-xl border border-[#F3D39B] bg-white px-3 text-sm font-mono tabular-nums"
                        />
                      </div>
                    ) : (
                      <>
                        <div>
                          <label className="block text-xs font-semibold text-[#14201B] mb-1">
                            Fixed Base Fare (PKR)
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={10000}
                            step="5"
                            value={groupFixedFareInput}
                            onChange={(e) => setGroupFixedFareInput(e.target.value)}
                            className="w-full min-h-[42px] rounded-xl border border-[#F3D39B] bg-white px-3 text-sm font-mono tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-[#14201B] mb-1">
                            Extra Rate After Min Dist (PKR/km)
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={200}
                            step="1"
                            value={groupFixedPerKmInput}
                            onChange={(e) => setGroupFixedPerKmInput(e.target.value)}
                            className="w-full min-h-[42px] rounded-xl border border-[#F3D39B] bg-white px-3 text-sm font-mono tabular-nums"
                          />
                        </div>
                      </>
                    )}
                  </div>
                </div>

                {/* Private Ride Tariff Controls (Independent of Shared Seat) */}
                <div className="rounded-xl border border-[#B8D8C9] bg-[#E7F0EC]/60 p-4 space-y-3">
                  <div>
                    <h4 className="text-xs font-extrabold uppercase tracking-wide text-[#0E4D3A]">
                      Private Ride Tariff — Provisional Defaults (Independent of Shared Seat)
                    </h4>
                    <p className="text-[11px] text-[#52635B] mt-0.5">
                      One reserved vehicle price for solo or private passengers — never multiplied by passenger count. Adjust these provisional defaults to match local Nowshera rates.
                    </p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-[#14201B] mb-1">
                        Private Pricing Mode
                      </label>
                      <select
                        value={privatePricingModeInput}
                        onChange={(e) => setPrivatePricingModeInput(e.target.value as PrivatePricingMode)}
                        className="w-full min-h-[42px] rounded-xl border border-[#B8D8C9] bg-white px-3 text-xs font-semibold"
                      >
                        <option value="base_per_km">Base + per-km (dedicated)</option>
                        <option value="multiplier">Multiplier of shared fare</option>
                        <option value="fixed">Fixed vehicle fare</option>
                      </select>
                    </div>
                    {privatePricingModeInput === 'base_per_km' && (
                      <>
                        <div>
                          <label className="block text-xs font-semibold text-[#14201B] mb-1">
                            Base Fare (PKR)
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={10000}
                            step="5"
                            value={privateBaseFareInput}
                            onChange={(e) => setPrivateBaseFareInput(e.target.value)}
                            className="w-full min-h-[42px] rounded-xl border border-[#B8D8C9] bg-white px-3 text-sm font-mono tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-[#14201B] mb-1">
                            Min Distance (km)
                          </label>
                          <input
                            type="number"
                            min={0.5}
                            max={20}
                            step="0.5"
                            value={privateMinDistInput}
                            onChange={(e) => setPrivateMinDistInput(e.target.value)}
                            className="w-full min-h-[42px] rounded-xl border border-[#B8D8C9] bg-white px-3 text-sm font-mono tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-[#14201B] mb-1">
                            Extra Rate (PKR/km)
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={500}
                            step="1"
                            value={privatePerKmInput}
                            onChange={(e) => setPrivatePerKmInput(e.target.value)}
                            className="w-full min-h-[42px] rounded-xl border border-[#B8D8C9] bg-white px-3 text-sm font-mono tabular-nums"
                          />
                        </div>
                      </>
                    )}
                    {privatePricingModeInput === 'multiplier' && (
                      <div>
                        <label className="block text-xs font-semibold text-[#14201B] mb-1">
                          Multiplier (default 2.5×)
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={10}
                          step="0.1"
                          value={privateMultiplierInput}
                          onChange={(e) => setPrivateMultiplierInput(e.target.value)}
                          className="w-full min-h-[42px] rounded-xl border border-[#B8D8C9] bg-white px-3 text-sm font-mono tabular-nums"
                        />
                      </div>
                    )}
                    {privatePricingModeInput === 'fixed' && (
                      <div>
                        <label className="block text-xs font-semibold text-[#14201B] mb-1">
                          Fixed Vehicle Fare (PKR)
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={20000}
                          step="10"
                          value={privateFixedFareInput}
                          onChange={(e) => setPrivateFixedFareInput(e.target.value)}
                          className="w-full min-h-[42px] rounded-xl border border-[#B8D8C9] bg-white px-3 text-sm font-mono tabular-nums"
                        />
                      </div>
                    )}
                    <div>
                      <label className="block text-xs font-semibold text-[#14201B] mb-1">
                        Min Fare Floor (PKR)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={10000}
                        step="10"
                        value={privateMinFareInput}
                        onChange={(e) => setPrivateMinFareInput(e.target.value)}
                        className="w-full min-h-[42px] rounded-xl border border-[#B8D8C9] bg-white px-3 text-sm font-mono tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#14201B] mb-1">
                        Private Rounding
                      </label>
                      <select
                        value={privateRoundingInput}
                        onChange={(e) => setPrivateRoundingInput(e.target.value as FareRoundingMode)}
                        className="w-full min-h-[42px] rounded-xl border border-[#B8D8C9] bg-white px-3 text-xs font-semibold"
                      >
                        <option value="nearest_10">Nearest PKR 10</option>
                        <option value="nearest_5">Nearest PKR 5</option>
                        <option value="exact">Exact (PKR 1)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#14201B] mb-1">
                        Max Driver Offer Deviation (%)
                      </label>
                      <input
                        type="number"
                        min={5}
                        max={100}
                        step="5"
                        value={maxOfferDevInput}
                        onChange={(e) => setMaxOfferDevInput(e.target.value)}
                        className="w-full min-h-[42px] rounded-xl border border-[#B8D8C9] bg-white px-3 text-sm font-mono tabular-nums"
                      />
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#14201B] mb-1">
                      Shared Rounding Method
                    </label>
                    <select
                      value={roundingInput}
                      onChange={(e) => setRoundingInput(e.target.value as FareRoundingMode)}
                      className="w-full min-h-[42px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 text-xs font-semibold"
                    >
                      <option value="nearest_5">Nearest PKR 5</option>
                      <option value="nearest_10">Nearest PKR 10</option>
                      <option value="exact">Exact (PKR 1)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#14201B] mb-1">
                      Temporary Discount (%)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={50}
                      step="1"
                      value={discountPctInput}
                      onChange={(e) => setDiscountPctInput(e.target.value)}
                      className="w-full min-h-[42px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 text-sm font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#14201B] mb-1">
                      Discount Label (optional)
                    </label>
                    <input
                      type="text"
                      maxLength={60}
                      value={discountLabelInput}
                      onChange={(e) => setDiscountLabelInput(e.target.value)}
                      placeholder="e.g. Launch Offer"
                      className="w-full min-h-[42px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#14201B] mb-1">
                      Default Fuel Cost (PKR/km)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step="0.5"
                      value={fuelPerKmInput}
                      onChange={(e) => setFuelPerKmInput(e.target.value)}
                      className="w-full min-h-[42px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 text-sm font-mono tabular-nums"
                    />
                  </div>
                </div>

                {(() => {
                  const previewCfg = resolveFareConfig({
                    maxPassengerCapacity: Number(maxCapacityInput) || 8,
                    minFarePkr: Number(minFareInput) || 40,
                    minDistanceKm: Number(minDistInput) || 2,
                    perKmRatePkr: Number(perKmInput) || 0,
                    roundingMode: roundingInput,
                    privatePricingMode: privatePricingModeInput,
                    privateBaseFarePkr: Number(privateBaseFareInput) || 0,
                    privateMinDistanceKm: Number(privateMinDistInput) || 2,
                    privatePerKmRatePkr: Number(privatePerKmInput) || 0,
                    privateMinFarePkr: Number(privateMinFareInput) || 0,
                    privateRoundingMode: privateRoundingInput,
                    privateFareMultiplier: Number(privateMultiplierInput) || 2.5,
                    privateFixedFarePkr: Number(privateFixedFareInput) || 0,
                    maxOfferDeviationPercent: Number(maxOfferDevInput) || 30,
                    groupPricingMode: groupPricingModeInput,
                    groupFareMultiplier: Number(groupMultiplierInput) || 2,
                    groupFixedFarePkr: Number(groupFixedFareInput) || 0,
                    groupFixedPerKmPkr: Number(groupFixedPerKmInput) || 0,
                    discountPercent: Number(discountPctInput) || 0,
                    discountLabel: discountLabelInput,
                  });
                  const sh1 = calculateBookingFareSummary(5.6, 'women', 1, previewCfg, null, 'shared').totalCollection;
                  const sh2 = calculateBookingFareSummary(5.6, 'women', 2, previewCfg, null, 'shared').totalCollection;
                  const sh3 = calculateBookingFareSummary(5.6, 'women', 3, previewCfg, null, 'shared').totalCollection;
                  const pr1 = calculateBookingFareSummary(5.6, 'women', 1, previewCfg, null, 'private').totalCollection;
                  const pr2 = calculateBookingFareSummary(5.6, 'women', 2, previewCfg, null, 'private').totalCollection;
                  const pr3 = calculateBookingFareSummary(5.6, 'women', 3, previewCfg, null, 'private').totalCollection;
                  const gr1 = calculateBookingFareSummary(5.6, 'family', 4, previewCfg, null, 'private').totalCollection;

                  return (
                    <div className="rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] p-3.5 space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                        <div className="bg-white border border-[#DCE3DF] rounded-lg p-2.5">
                          <p className="text-[10px] font-bold uppercase text-[#0E4D3A]">5.6 km Shared Seat</p>
                          <p className="font-mono font-bold text-[#14201B] mt-0.5">
                            1={sh1} · 2={sh2} · 3={sh3} PKR
                          </p>
                          <p className="text-[10px] text-[#52635B]">Multiplied per passenger</p>
                        </div>
                        <div className="bg-white border border-[#B8D8C9] rounded-lg p-2.5">
                          <p className="text-[10px] font-bold uppercase text-[#0E4D3A]">5.6 km Private Ride</p>
                          <p className="font-mono font-bold text-[#0E4D3A] mt-0.5">
                            1={pr1} · 2={pr2} · 3={pr3} PKR
                          </p>
                          <p className="text-[10px] text-[#52635B]">Single reserved vehicle</p>
                        </div>
                        <div className="bg-white border border-[#F3D39B] rounded-lg p-2.5">
                          <p className="text-[10px] font-bold uppercase text-[#9A5806]">5.6 km Group / Family</p>
                          <p className="font-mono font-bold text-[#9A5806] mt-0.5">
                            {gr1} PKR total
                          </p>
                          <p className="text-[10px] text-[#52635B]">1–{previewCfg.maxPassengerCapacity} pax vehicle</p>
                        </div>
                      </div>
                      <p className="text-[11px] font-bold text-[#0E4D3A]">
                        Live Fare Chart Preview (Shared / pax · Private · Group)
                      </p>
                      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 text-xs">
                        {buildSampleFareChart(previewCfg).map((row) => (
                          <div key={row.distanceKm} className="bg-white border border-[#DCE3DF] rounded-lg px-2.5 py-2 space-y-0.5">
                            <p className="text-[#52635B] text-[10px] font-semibold">{row.label}</p>
                            <div className="flex flex-col font-mono text-[10px] tabular-nums">
                              <span className="font-bold text-[#14201B]">Sh {row.farePkr}/pax</span>
                              <span className="font-bold text-[#0E4D3A]">Prv {row.privateFarePkr}</span>
                              <span className="font-bold text-[#9A5806]">Grp {row.groupFarePkr}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })()}
              </div>

              <button
                type="submit"
                disabled={savingSettings}
                className="min-h-[44px] px-5 rounded-xl bg-[#0E4D3A] text-white text-sm font-semibold disabled:opacity-50"
              >
                {savingSettings ? 'Saving...' : 'Save Settings & Fare Pricing'}
              </button>
            </form>

            <div className="bg-white border border-[#DCE3DF] rounded-2xl p-6 space-y-4">
              <p className="text-sm text-[#52635B]">
                Generate and print the public QR code for vehicles, pickup stands, and ASC Housing Society gates. It opens Passenger and Driver options only — Admin dispatch stays restricted to verified admin accounts.
              </p>
              <button
                type="button"
                onClick={onOpenQr}
                className="min-h-[46px] px-5 rounded-xl bg-[#0E4D3A] text-white text-sm font-semibold inline-flex items-center gap-2"
              >
                <QrCode className="w-4 h-4" />
                <span>Open Printable QR Code</span>
              </button>
            </div>
          </div>
        )}
      </main>

      {/* SETTLEMENT CONFIRMATION MODAL */}
      {settleModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
          <form
            onSubmit={handleConfirmSettlement}
            className="w-full max-w-lg bg-white border border-[#DCE3DF] rounded-2xl p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-[#14201B]">Confirm Driver Settlement</h3>
                <p className="text-xs text-[#52635B]">
                  {settleModal.driver.fullName} · ID:{' '}
                  <span className="font-mono font-semibold text-[#14201B]">{settleModal.settlementId}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSettleModal(null)}
                aria-label="Close settlement dialog"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl hover:bg-[#F6F8F6]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs bg-[#F6F8F6] rounded-xl p-3 font-mono tabular-nums">
              <span>Gross Completed: PKR {settleModal.gross}</span>
              <span>Deductions: PKR {settleModal.commission}</span>
              <span>Cash Collected: PKR {settleModal.cashConfirmed}</span>
              <span>Online Paid: PKR {settleModal.onlineConfirmed}</span>
              <span>Already Settled: PKR {settleModal.paidOut}</span>
              <span className="font-bold text-[#0E4D3A]">Balance Due: PKR {settleModal.balanceDue}</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-[#52635B] mb-1">
                  Exact Amount (PKR)
                </label>
                <input
                  type="number"
                  min={1}
                  required
                  value={settleAmount}
                  onChange={(e) => setSettleAmount(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 text-sm font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#52635B] mb-1">
                  Payment Method
                </label>
                <select
                  value={settleMethod}
                  onChange={(e) => setSettleMethod(e.target.value as PayoutMethod)}
                  className="w-full min-h-[42px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 text-xs"
                >
                  <option value="cash">Cash</option>
                  <option value="easypaisa">Easypaisa</option>
                  <option value="jazzcash">JazzCash</option>
                  <option value="bank">Bank Transfer</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#52635B] mb-1">
                  Settlement Date
                </label>
                <input
                  type="date"
                  required
                  value={settleDate}
                  onChange={(e) => setSettleDate(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#52635B] mb-1">
                  Transaction Reference (optional)
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={settleRef}
                  onChange={(e) => setSettleRef(e.target.value)}
                  placeholder="Receipt / TID #"
                  className="w-full min-h-[42px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 text-xs"
                />
              </div>
            </div>

            <input
              type="text"
              maxLength={300}
              value={settleNote}
              onChange={(e) => setSettleNote(e.target.value)}
              placeholder="Note (optional)"
              className="w-full min-h-[40px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 text-xs"
            />

            <label className="flex items-start gap-2.5 text-xs text-[#14201B] bg-[#FDF3E3] border border-[#F3D39B] rounded-xl p-3 cursor-pointer">
              <input
                type="checkbox"
                checked={settleConfirmed}
                onChange={(e) => setSettleConfirmed(e.target.checked)}
                className="w-4 h-4 mt-0.5 accent-[#0E4D3A]"
              />
              <span>
                I confirm the exact amount, payment method, and date above. This settlement record cannot be edited or deleted once saved.
              </span>
            </label>

            <div className="grid grid-cols-2 gap-3 pt-1">
              <button
                type="button"
                onClick={() => setSettleModal(null)}
                className="min-h-[44px] rounded-xl border border-[#DCE3DF] text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingPayout || !settleConfirmed}
                className="min-h-[44px] rounded-xl bg-[#0E4D3A] text-white text-xs font-semibold disabled:opacity-50"
              >
                {savingPayout ? 'Recording...' : 'Confirm & Record Settlement'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* FREEZE / UNFREEZE ACCOUNT MODAL */}
      {freezeTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleConfirmFreeze}
            className="w-full max-w-md bg-white border border-[#DCE3DF] rounded-2xl p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-[#14201B]">
                  {freezeTarget.freeze ? 'Freeze Account' : 'Unfreeze Account'}
                </h3>
                <p className="text-xs text-[#52635B]">
                  {freezeTarget.kind === 'driver'
                    ? `Driver: ${freezeTarget.driver?.fullName}`
                    : `Passenger: ${freezeTarget.user?.fullName}`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFreezeTarget(null)}
                aria-label="Close freeze dialog"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl hover:bg-[#F6F8F6]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[#52635B] rounded-xl bg-[#F6F8F6] border border-[#DCE3DF] p-3">
              {freezeTarget.freeze
                ? freezeTarget.kind === 'driver'
                  ? 'Freezing blocks this driver from accepting or offering on new rides. Active rides, wallet ledger, and history are NOT affected.'
                  : 'Freezing blocks this passenger from creating new bookings. Active rides and booking history are NOT affected.'
                : 'Unfreezing restores full eligibility (provided wallet balance and approval requirements are met).'}
            </p>
            <div>
              <label className="block text-xs font-semibold text-[#14201B] mb-1">
                Reason (required — saved to audit log & restriction history)
              </label>
              <textarea
                required
                minLength={3}
                maxLength={300}
                rows={3}
                value={freezeReason}
                onChange={(e) => setFreezeReason(e.target.value)}
                placeholder={
                  freezeTarget.freeze
                    ? 'e.g. Pending CNIC verification / repeated no-shows'
                    : 'e.g. Issue resolved and documents verified'
                }
                className="w-full rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 py-2 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setFreezeTarget(null)}
                className="min-h-[44px] rounded-xl border border-[#DCE3DF] text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingFreeze || freezeReason.trim().length < 3}
                className={`min-h-[44px] rounded-xl text-white text-xs font-semibold disabled:opacity-50 ${
                  freezeTarget.freeze ? 'bg-[#991B1B]' : 'bg-[#0E4D3A]'
                }`}
              >
                {savingFreeze
                  ? 'Saving...'
                  : freezeTarget.freeze
                    ? 'Confirm Freeze'
                    : 'Confirm Unfreeze'}
              </button>
            </div>
          </form>
        </div>
      )}

      {chatBooking && (
        <RideChatModal
          booking={chatBooking}
          currentUid={uid}
          currentName={adminName}
          currentRole="admin"
          language={language}
          onClose={() => setChatBooking(null)}
        />
      )}
    </div>
  );
};
