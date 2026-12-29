import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  addDoc,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { ADMIN_EMAIL, DEFAULT_PILOT_ROUTE, generateRequestKey } from './constants';
import { calculateBookingCollection, DEFAULT_FARE_CONFIG, isReservedVehicleBooking } from './fareEngine';
import {
  isAllowedStatusTransition,
  selectAuthoritativeBookingSnapshot,
  TERMINAL_BOOKING_STATUSES,
} from './bookingLifecycle';
import { formatPakistaniCnic, generateGroupRideCode } from './validation';
import {
  computeCommissionDeductionOutcome,
  computeWalletStatus,
  DEFAULT_MIN_WALLET_THRESHOLD_PKR,
  DEFAULT_WALLET_PAYMENT_INSTRUCTIONS,
  DEFAULT_WALLET_WARNING_BUFFER_PKR,
  getCommissionTxId,
  resolveCommissionPercent,
  resolveMinWalletThreshold,
  resolveWalletWarningBuffer,
} from './walletEngine';
import type {
  AuditLogRecord,
  AuditTargetType,
  BookingRecord,
  BookingStatus,
  ChatMessageRecord,
  CustomLocalityRecord,
  DispatcherRecord,
  DriverLocationRecord,
  DriverPayoutRecord,
  DriverRatingRecord,
  DriverRecord,
  DriverReportCategory,
  DriverReportRecord,
  DriverReportStatus,
  DriverWalletRecord,
  FareHistoryRecord,
  FareRuleRecord,
  FareType,
  FareVehicleType,
  GroupRideMember,
  GroupRideRecord,
  GroupRideStatus,
  Language,
  NotificationRecord,
  PassengerLocationRecord,
  PayoutMethod,
  PlatformSettings,
  PrivatePricingMode,
  RideOfferRecord,
  RideType,
  RouteRecord,
  SeatingGroup,
  UserPrivateContact,
  UserProfile,
  UserRole,
  VehicleType,
  WalletTransactionRecord,
  WalletTransactionType,
} from './types';
import {
  isExcludedPlaceName,
  isValidCoordPair,
  makeLocalPlaceId,
  sanitizeHttpsMapsUrl,
  slugifyPlaceId,
  type LocalPlaceDraft,
  type LocalPlaceRecord,
  type LocalPlaceVerificationStatus,
} from './localPlaces';

export const DEFAULT_PLATFORM_SETTINGS: PlatformSettings = {
  commissionPercent: 10,
  autoApprovalEnabled: true,
  driverResponseTimeoutMinutes: 5,
  currency: 'PKR',
  maxPassengerCapacity: 8,
  minFarePkr: DEFAULT_FARE_CONFIG.minFarePkr,
  minDistanceKm: DEFAULT_FARE_CONFIG.minDistanceKm,
  perKmRatePkr: DEFAULT_FARE_CONFIG.perKmRatePkr,
  roundingMode: DEFAULT_FARE_CONFIG.roundingMode,
  privatePricingMode: DEFAULT_FARE_CONFIG.privatePricingMode,
  privateBaseFarePkr: DEFAULT_FARE_CONFIG.privateBaseFarePkr,
  privateMinDistanceKm: DEFAULT_FARE_CONFIG.privateMinDistanceKm,
  privatePerKmRatePkr: DEFAULT_FARE_CONFIG.privatePerKmRatePkr,
  privateMinFarePkr: DEFAULT_FARE_CONFIG.privateMinFarePkr,
  privateRoundingMode: DEFAULT_FARE_CONFIG.privateRoundingMode,
  privateFareMultiplier: DEFAULT_FARE_CONFIG.privateFareMultiplier,
  privateFixedFarePkr: DEFAULT_FARE_CONFIG.privateFixedFarePkr,
  maxOfferDeviationPercent: DEFAULT_FARE_CONFIG.maxOfferDeviationPercent,
  pricingConfigVersion: DEFAULT_FARE_CONFIG.pricingConfigVersion,
  groupPricingMode: DEFAULT_FARE_CONFIG.groupPricingMode,
  groupFareMultiplier: DEFAULT_FARE_CONFIG.groupFareMultiplier,
  groupFixedFarePkr: DEFAULT_FARE_CONFIG.groupFixedFarePkr,
  groupFixedPerKmPkr: DEFAULT_FARE_CONFIG.groupFixedPerKmPkr,
  discountPercent: DEFAULT_FARE_CONFIG.discountPercent,
  discountLabel: DEFAULT_FARE_CONFIG.discountLabel,
  fuelCostPerKmPkr: DEFAULT_FARE_CONFIG.fuelCostPerKmPkr,
  minWalletBalancePkr: DEFAULT_MIN_WALLET_THRESHOLD_PKR,
  walletLowWarningBufferPkr: DEFAULT_WALLET_WARNING_BUFFER_PKR,
  walletPaymentInstructions: DEFAULT_WALLET_PAYMENT_INSTRUCTIONS,
};

export interface AuditActor {
  uid: string;
  name: string;
  role: 'admin' | 'dispatcher' | 'system';
}

export function generateSettlementId(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const rand = generateRequestKey().replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 6);
  return `STL-${y}${m}${d}-${rand}`;
}

function makeDocId(prefix: string): string {
  const rand = generateRequestKey().slice(0, 12);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function isBootstrappedAdmin(email?: string | null, emailVerified?: boolean | null): boolean {
  return Boolean(emailVerified && email && email.toLowerCase() === ADMIN_EMAIL.toLowerCase());
}

export async function checkIsAdmin(uid: string, email?: string | null, emailVerified?: boolean | null): Promise<boolean> {
  if (isBootstrappedAdmin(email, emailVerified)) return true;
  try {
    const snap = await getDoc(doc(db, 'admins', uid));
    return snap.exists();
  } catch {
    return false;
  }
}

export async function getUserProfile(uid: string): Promise<UserProfile | null> {
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    return snap.exists() ? (snap.data() as UserProfile) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${uid}`);
  }
}

export async function getUserPrivateContact(uid: string): Promise<UserPrivateContact | null> {
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'private', 'contact'));
    return snap.exists() ? (snap.data() as UserPrivateContact) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${uid}/private/contact`);
  }
}

export async function upsertUserProfile(params: {
  uid: string;
  fullName: string;
  role: UserRole;
  language: Language;
  email: string;
  phone: string;
  phoneVerified?: boolean;
  verifiedPhone?: string;
  existingProfile?: UserProfile | null;
}): Promise<void> {
  const {
    uid,
    fullName,
    role,
    language,
    email,
    phone,
    phoneVerified,
    verifiedPhone,
    existingProfile,
  } = params;
  const cleanName = fullName.trim().slice(0, 120) || 'CARwaan User';
  const cleanPhone = phone.trim().slice(0, 32);
  const cleanEmail = email.trim().slice(0, 200);

  try {
    if (!existingProfile) {
      await setDoc(doc(db, 'users', uid), {
        uid,
        fullName: cleanName,
        role,
        language,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const nextRole: UserRole =
        existingProfile.role === 'admin'
          ? 'admin'
          : existingProfile.role === 'passenger' && role === 'driver'
            ? 'driver'
            : existingProfile.role;
      const updatePayload: Record<string, unknown> = {
        fullName: cleanName,
        language,
        updatedAt: serverTimestamp(),
      };
      if (nextRole !== existingProfile.role) {
        updatePayload.role = nextRole;
      }
      await updateDoc(doc(db, 'users', uid), updatePayload);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}`);
  }

  try {
    const existingContact = await getDoc(doc(db, 'users', uid, 'private', 'contact'));
    const contactPayload: Record<string, unknown> = {
      phone: cleanPhone,
      email: cleanEmail,
      updatedAt: serverTimestamp(),
    };
    if (typeof phoneVerified === 'boolean') {
      contactPayload.phoneVerified = phoneVerified;
    }
    if (typeof verifiedPhone === 'string') {
      contactPayload.verifiedPhone = verifiedPhone.trim().slice(0, 32);
    }
    if (!existingContact.exists()) {
      await setDoc(doc(db, 'users', uid, 'private', 'contact'), {
        uid,
        ...contactPayload,
      });
    } else {
      await updateDoc(doc(db, 'users', uid, 'private', 'contact'), contactPayload);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}/private/contact`);
  }
}

export async function getDriverRecord(driverId: string): Promise<DriverRecord | null> {
  try {
    const snap = await getDoc(doc(db, 'drivers', driverId));
    return snap.exists() ? ({ id: snap.id, ...snap.data() } as DriverRecord) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `drivers/${driverId}`);
  }
}

export async function submitDriverRegistration(params: {
  uid: string;
  fullName: string;
  phone: string;
  cnic?: string;
  dateOfBirth?: string;
  vehicleType: VehicleType;
  vehicleRegistration: string;
  vehicleCapacity: number;
  seatingNotes: string;
  phoneVerified?: boolean;
  verifiedPhone?: string;
  exists: boolean;
}): Promise<void> {
  const path = `drivers/${params.uid}`;
  try {
    const payload: Record<string, unknown> = {
      fullName: params.fullName.trim().slice(0, 120),
      phone: params.phone.trim().slice(0, 32),
      vehicleType: params.vehicleType,
      vehicleRegistration: params.vehicleRegistration.trim().toUpperCase().slice(0, 40),
      vehicleCapacity: Math.max(1, Math.min(12, Math.round(params.vehicleCapacity))),
      seatingNotes: params.seatingNotes.trim().slice(0, 300),
      updatedAt: serverTimestamp(),
    };
    if (typeof params.cnic === 'string' && params.cnic.trim()) {
      payload.cnic = formatPakistaniCnic(params.cnic).slice(0, 20);
    }
    if (typeof params.dateOfBirth === 'string' && params.dateOfBirth.trim()) {
      payload.dateOfBirth = params.dateOfBirth.trim().slice(0, 16);
    }
    if (typeof params.phoneVerified === 'boolean') {
      payload.phoneVerified = params.phoneVerified;
    }
    if (typeof params.verifiedPhone === 'string') {
      payload.verifiedPhone = params.verifiedPhone.trim().slice(0, 32);
    }
    if (!params.exists) {
      await setDoc(doc(db, 'drivers', params.uid), {
        profileId: params.uid,
        ...payload,
        approvalStatus: 'pending',
        isActive: false,
        createdAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'drivers', params.uid), payload);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function adminUpdateDriver(
  driverId: string,
  updates: {
    approvalStatus?: DriverRecord['approvalStatus'];
    isActive?: boolean;
    cnicVerified?: boolean;
    phoneVerified?: boolean;
    verifiedPhone?: string;
  },
): Promise<void> {
  const path = `drivers/${driverId}`;
  try {
    await updateDoc(doc(db, 'drivers', driverId), {
      ...updates,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fetchRoutes(): Promise<RouteRecord[]> {
  try {
    const snap = await getDocs(query(collection(db, 'routes'), limit(30)));
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as RouteRecord);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'routes');
  }
}

export async function fetchFareRules(): Promise<FareRuleRecord[]> {
  try {
    const snap = await getDocs(query(collection(db, 'fareRules'), limit(60)));
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as FareRuleRecord);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'fareRules');
  }
}

export async function adminSaveRoute(route: Omit<RouteRecord, 'createdAt' | 'updatedAt'>, isNew: boolean): Promise<void> {
  const path = `routes/${route.id}`;
  try {
    const { id, ...rest } = route;
    if (isNew) {
      await setDoc(doc(db, 'routes', id), {
        ...rest,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'routes', id), {
        ...rest,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function adminSaveFareRule(
  rule: Omit<FareRuleRecord, 'updatedAt'>,
  isNew: boolean,
  auditMeta?: {
    previousRule?: FareRuleRecord | null;
    reason: string;
    actor: AuditActor;
  },
): Promise<void> {
  const path = `fareRules/${rule.id}`;
  const cleanVehicleType: FareVehicleType = rule.vehicleType || 'any';
  const payload = {
    routeId: rule.routeId,
    vehicleType: cleanVehicleType,
    rideType: rule.rideType,
    baseFare: Math.max(0, Number(rule.baseFare) || 0),
    perPassengerFare: Math.max(0, Number(rule.perPassengerFare) || 0),
    isActive: Boolean(rule.isActive),
    notes: rule.notes.trim().slice(0, 240),
    updatedAt: serverTimestamp(),
  };

  try {
    if (isNew) {
      await setDoc(doc(db, 'fareRules', rule.id), payload);
    } else {
      await updateDoc(doc(db, 'fareRules', rule.id), payload);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }

  if (auditMeta) {
    const prev = auditMeta.previousRule;
    const cleanReason = auditMeta.reason.trim().slice(0, 400);
    const historyId = makeDocId('fh');
    try {
      await setDoc(doc(db, 'fareHistory', historyId), {
        fareRuleId: rule.id,
        routeId: rule.routeId,
        vehicleType: cleanVehicleType,
        rideType: rule.rideType,
        previousBaseFare: prev ? Number(prev.baseFare) || 0 : 0,
        newBaseFare: payload.baseFare,
        previousPerPassengerFare: prev ? Number(prev.perPassengerFare) || 0 : 0,
        newPerPassengerFare: payload.perPassengerFare,
        previousIsActive: prev ? Boolean(prev.isActive) : false,
        newIsActive: payload.isActive,
        reason: cleanReason.length >= 3 ? cleanReason : 'Fare rule updated',
        changedByUid: auditMeta.actor.uid,
        changedByName: auditMeta.actor.name.trim().slice(0, 120) || 'Admin',
        changedByRole: auditMeta.actor.role === 'dispatcher' ? 'dispatcher' : 'admin',
        createdAt: serverTimestamp(),
      });
    } catch (err) {
      console.warn('Fare history write skipped:', err instanceof Error ? err.message : String(err));
    }

    await writeAuditLog({
      actor: auditMeta.actor,
      action: isNew ? 'fare_rule_created' : 'fare_rule_updated',
      targetType: 'fare_rule',
      targetId: rule.id,
      previousValue: prev
        ? `base=${prev.baseFare}, perPax=${prev.perPassengerFare}, active=${prev.isActive}`
        : 'none',
      newValue: `route=${rule.routeId}, vehicle=${cleanVehicleType}, type=${rule.rideType}, base=${payload.baseFare}, perPax=${payload.perPassengerFare}, active=${payload.isActive}`,
      reason: cleanReason,
    });
  }
}

export function subscribeFareHistory(
  onData: (rows: FareHistoryRecord[]) => void,
  onError?: (err: unknown) => void,
) {
  const q = query(collection(db, 'fareHistory'), orderBy('createdAt', 'desc'), limit(150));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<FareHistoryRecord, 'id'>) })));
    },
    (err) => {
      if (onError) onError(err);
    },
  );
}

export async function adminSeedPilotRoute(): Promise<void> {
  try {
    await setDoc(doc(db, 'routes', DEFAULT_PILOT_ROUTE.id), {
      routeName: DEFAULT_PILOT_ROUTE.routeName,
      pickupArea: DEFAULT_PILOT_ROUTE.pickupArea,
      destinationArea: DEFAULT_PILOT_ROUTE.destinationArea,
      pickupLat: DEFAULT_PILOT_ROUTE.pickupLat,
      pickupLng: DEFAULT_PILOT_ROUTE.pickupLng,
      destLat: DEFAULT_PILOT_ROUTE.destLat,
      destLng: DEFAULT_PILOT_ROUTE.destLng,
      distanceKm: DEFAULT_PILOT_ROUTE.distanceKm,
      isActive: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await setDoc(doc(db, 'config', 'pilot'), {
      isSeeded: true,
      pilotName: 'ASC Housing Society → Shobra Chowk Pilot',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'routes/asc-to-shobra-chowk');
  }
}

export function findMatchingFareRule(
  rules: FareRuleRecord[],
  routeId: string,
  rideType: RideType,
  vehicleType?: FareVehicleType,
): FareRuleRecord | null {
  const active = rules.filter((r) => r.routeId === routeId && r.rideType === rideType && r.isActive);
  if (active.length === 0) return null;
  if (vehicleType && vehicleType !== 'any') {
    const exact = active.find((r) => r.vehicleType === vehicleType);
    if (exact) return exact;
  }
  const anyRule = active.find((r) => r.vehicleType === 'any');
  if (anyRule) return anyRule;
  const legacyRule = active.find((r) => !r.vehicleType);
  return legacyRule || null;
}

export function computeFareFromRule(
  rule: FareRuleRecord,
  rideType: RideType,
  passengerCount: number,
): number {
  if (rideType === 'private') {
    return Math.round(rule.baseFare);
  }
  return Math.round(rule.baseFare + rule.perPassengerFare * Math.max(1, passengerCount));
}

export function calculateSuggestedFare(
  rules: FareRuleRecord[],
  routeId: string,
  rideType: RideType,
  passengerCount: number,
  vehicleType?: FareVehicleType,
): number {
  const rule = findMatchingFareRule(rules, routeId, rideType, vehicleType);
  if (!rule) return 0;
  return computeFareFromRule(rule, rideType, passengerCount);
}

export async function createNotification(params: {
  userId: string;
  bookingId: string;
  notificationType: string;
  message: string;
}): Promise<void> {
  try {
    await addDoc(collection(db, 'notifications'), {
      userId: params.userId,
      bookingId: params.bookingId,
      notificationType: params.notificationType.slice(0, 64),
      message: params.message.slice(0, 400),
      isRead: false,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    console.warn('Notification write skipped:', error instanceof Error ? error.message : String(error));
  }
}

export async function createBookingRequest(params: {
  passengerId: string;
  passengerName: string;
  passengerPhone: string;
  routeId: string;
  pickupLocation: string;
  destination: string;
  pickupLat: number;
  pickupLng: number;
  destLat: number;
  destLng: number;
  passengerCount: number;
  seatingGroup: SeatingGroup;
  rideType: RideType;
  scheduledTime: string;
  notes: string;
  suggestedFare: number;
  fareType?: FareType;
  pricingConfigVersion?: string;
  fareBreakdownSnapshot?: string;
  groupRideId?: string;
  distanceKm?: number;
  distanceIsEstimate?: boolean;
  autoPublish?: boolean;
  exceptionReason?: string;
  maxCapacity?: number;
  requestKey: string;
  aiSummary?: string;
}): Promise<{ bookingId: string; status: BookingStatus; exceptionReason: string }> {
  // Guard against duplicate submissions from repeated clicks using passenger requestKey query
  try {
    const dupQuery = query(
      collection(db, 'bookings'),
      where('passengerId', '==', params.passengerId),
      where('requestKey', '==', params.requestKey),
      limit(1),
    );
    const dupSnap = await getDocs(dupQuery);
    if (!dupSnap.empty) {
      const existingData = dupSnap.docs[0].data() as Partial<BookingRecord>;
      return {
        bookingId: dupSnap.docs[0].id,
        status: existingData.bookingStatus || 'LOOKING_FOR_DRIVERS',
        exceptionReason: existingData.adminNote || '',
      };
    }
  } catch {
    // Proceed to create if duplicate query index unavailable
  }

  const bookingId = makeDocId('bk');
  const safeFare = Math.max(0, Math.round(params.suggestedFare));
  const safeDistance =
    typeof params.distanceKm === 'number' && Number.isFinite(params.distanceKm) && params.distanceKm > 0
      ? Math.round(params.distanceKm * 10) / 10
      : 0;
  const safeMaxCap =
    typeof params.maxCapacity === 'number' && Number.isFinite(params.maxCapacity)
      ? Math.max(1, Math.min(12, Math.round(params.maxCapacity)))
      : 8;
  const requestedPax = Math.round(params.passengerCount);
  if (!Number.isFinite(requestedPax) || requestedPax < 1 || requestedPax > safeMaxCap) {
    throw new Error(`Invalid passenger count (${params.passengerCount}). Allowed range is 1–${safeMaxCap}.`);
  }
  const safePassengerCount = requestedPax;

  const cleanPickup = params.pickupLocation.trim().slice(0, 200);
  const cleanDest = params.destination.trim().slice(0, 200);
  const cleanScheduled = params.scheduledTime.trim().slice(0, 64);

  // Determine whether this booking meets all auto-publish eligibility checks
  let holdReason = (params.exceptionReason || '').trim();
  const validCoords =
    Number.isFinite(params.pickupLat) &&
    Number.isFinite(params.pickupLng) &&
    Number.isFinite(params.destLat) &&
    Number.isFinite(params.destLng) &&
    params.pickupLat >= -90 &&
    params.pickupLat <= 90 &&
    params.pickupLng >= -180 &&
    params.pickupLng <= 180 &&
    params.destLat >= -90 &&
    params.destLat <= 90 &&
    params.destLng >= -180 &&
    params.destLng <= 180 &&
    params.pickupLat !== 0 &&
    params.destLat !== 0;

  if (!holdReason && (!cleanPickup || !cleanDest)) {
    holdReason = 'Missing pickup or destination label.';
  } else if (!holdReason && !validCoords) {
    holdReason = 'Unresolved pickup or destination coordinates.';
  } else if (!holdReason && params.rideType === 'scheduled' && !cleanScheduled) {
    holdReason = 'Missing scheduled date and time.';
  } else if (!holdReason && safeFare <= 0) {
    holdReason = 'Automatic fare calculation unavailable — admin review required.';
  } else if (!holdReason && params.autoPublish === false) {
    holdReason = 'Held for manual dispatch (Auto-Publish is turned off).';
  }

  const autoPublishNow = !holdReason && params.autoPublish !== false;
  const bookingStatus: BookingStatus = autoPublishNow ? 'LOOKING_FOR_DRIVERS' : 'PENDING_ADMIN_APPROVAL';
  const finalFareToStore = autoPublishNow ? safeFare : 0;
  const adminNoteToStore = autoPublishNow
    ? (params.distanceIsEstimate
        ? 'Auto-published to eligible drivers (estimated distance).'
        : 'Auto-published to eligible drivers using verified road distance.')
    : holdReason.slice(0, 400);

  try {
    await setDoc(doc(db, 'bookings', bookingId), {
      passengerId: params.passengerId,
      passengerName: params.passengerName.trim().slice(0, 120),
      passengerPhone: params.passengerPhone.trim().slice(0, 32),
      driverId: '',
      assignedDriverName: '',
      assignedVehicleReg: '',
      assignedVehicleType: '',
      routeId: params.routeId,
      pickupLocation: cleanPickup,
      destination: cleanDest,
      pickupLat: params.pickupLat,
      pickupLng: params.pickupLng,
      destLat: params.destLat,
      destLng: params.destLng,
      passengerCount: safePassengerCount,
      seatingGroup: params.seatingGroup,
      rideType: params.rideType,
      scheduledTime: cleanScheduled,
      notes: params.notes.trim().slice(0, 500),
      suggestedFare: safeFare,
      finalFare: finalFareToStore,
      fareAcceptanceStatus: 'pending',
      bookingStatus,
      requestKey: params.requestKey.slice(0, 128),
      aiSummary: (params.aiSummary ?? '').trim().slice(0, 500),
      adminNote: adminNoteToStore,
      driverDecisionNote: '',
      ...(safeDistance > 0 ? { distanceKm: safeDistance } : {}),
      fareType: params.fareType ?? (isReservedVehicleBooking({ rideType: params.rideType, seatingGroup: params.seatingGroup }) ? 'per_vehicle' : 'per_passenger'),
      ...(params.pricingConfigVersion ? { pricingConfigVersion: params.pricingConfigVersion.slice(0, 64) } : {}),
      ...(params.fareBreakdownSnapshot ? { fareBreakdownSnapshot: params.fareBreakdownSnapshot.slice(0, 600) } : {}),
      ...(params.groupRideId ? { groupRideId: params.groupRideId.slice(0, 128) } : {}),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `bookings/${bookingId}`);
  }

  await createNotification({
    userId: params.passengerId,
    bookingId,
    notificationType: autoPublishNow ? 'booking_published' : 'booking_created',
    message: autoPublishNow
      ? `Ride published to eligible drivers (${cleanPickup} → ${cleanDest}, official fare PKR ${safeFare}${params.distanceIsEstimate ? ' est.' : ''}). Drivers can accept or send an offer.`
      : `Ride received (${cleanPickup} → ${cleanDest}) and sent to Needs Attention: ${holdReason}`,
  });

  return { bookingId, status: bookingStatus, exceptionReason: autoPublishNow ? '' : holdReason };
}

export async function passengerProvideMissingDetails(
  bookingId: string,
  updates: {
    pickupLocation: string;
    destination: string;
    passengerCount: number;
    seatingGroup: SeatingGroup;
    scheduledTime: string;
    notes: string;
  },
  maxCapacity = 8,
  autoPublish = false,
  existingFinalFare = 0,
): Promise<void> {
  const safeMax = Math.max(1, Math.min(12, Math.round(maxCapacity)));
  const safeCount = Math.max(1, Math.min(safeMax, Math.round(updates.passengerCount || 1)));
  const canRepublish =
    autoPublish &&
    Boolean(updates.pickupLocation.trim()) &&
    Boolean(updates.destination.trim()) &&
    existingFinalFare > 0;
  try {
    await updateDoc(doc(db, 'bookings', bookingId), {
      ...updates,
      passengerCount: safeCount,
      bookingStatus: canRepublish ? 'LOOKING_FOR_DRIVERS' : 'PENDING_ADMIN_APPROVAL',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `bookings/${bookingId}`);
  }
}

export async function passengerRespondToFare(
  booking: BookingRecord,
  accept: boolean,
): Promise<void> {
  const bookingRef = doc(db, 'bookings', booking.id);
  const nextStatus: BookingStatus = accept ? 'CONFIRMED' : 'APPROVED';
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(bookingRef);
      if (!snap.exists()) {
        throw new Error('Booking record no longer exists.');
      }
      const fresh = snap.data() as BookingRecord;
      if (fresh.bookingStatus === 'CONFIRMED' && accept) {
        return; // Idempotent repeat click
      }
      if (fresh.bookingStatus !== 'WAITING_FOR_CUSTOMER_FARE_ACCEPTANCE') {
        throw new Error(
          `Cannot update fare response because booking is already ${fresh.bookingStatus}.`,
        );
      }
      if (!isAllowedStatusTransition(fresh.bookingStatus, nextStatus)) {
        throw new Error(`Invalid status transition from ${fresh.bookingStatus} to ${nextStatus}.`);
      }
      tx.update(bookingRef, {
        bookingStatus: nextStatus,
        fareAcceptanceStatus: accept ? 'accepted' : 'rejected',
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    if (error instanceof Error && (error.message.includes('Booking record') || error.message.includes('Cannot update') || error.message.includes('Invalid status'))) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, `bookings/${booking.id}`);
  }

  if (booking.driverId) {
    await createNotification({
      userId: booking.driverId,
      bookingId: booking.id,
      notificationType: accept ? 'booking_confirmed' : 'fare_rejected',
      message: accept
        ? `Passenger accepted PKR ${booking.finalFare}. Ride is now CONFIRMED.`
        : `Passenger declined the proposed fare of PKR ${booking.finalFare}.`,
    });
  }
}

export async function passengerCancelBooking(booking: BookingRecord): Promise<void> {
  const bookingRef = doc(db, 'bookings', booking.id);
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(bookingRef);
      if (!snap.exists()) {
        throw new Error('Booking record no longer exists.');
      }
      const fresh = snap.data() as BookingRecord;
      if (fresh.bookingStatus === 'CANCELLED') {
        return; // Idempotent
      }
      if (fresh.bookingStatus === 'IN_PROGRESS') {
        throw new Error('Cannot cancel a ride that is already in progress.');
      }
      if (TERMINAL_BOOKING_STATUSES.has(fresh.bookingStatus)) {
        throw new Error(`Cannot cancel a booking that is already ${fresh.bookingStatus}.`);
      }
      if (!isAllowedStatusTransition(fresh.bookingStatus, 'CANCELLED')) {
        throw new Error(`Cannot cancel a booking in status ${fresh.bookingStatus}.`);
      }
      tx.update(bookingRef, {
        bookingStatus: 'CANCELLED',
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    if (error instanceof Error && (error.message.includes('Booking record') || error.message.includes('Cannot cancel'))) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, `bookings/${booking.id}`);
  }

  if (booking.driverId) {
    await createNotification({
      userId: booking.driverId,
      bookingId: booking.id,
      notificationType: 'booking_cancelled',
      message: `Booking from ${booking.pickupLocation} was cancelled by the passenger.`,
    });
  }
}

export async function driverRespondAssignment(
  booking: BookingRecord,
  accept: boolean,
  note: string,
): Promise<void> {
  const bookingRef = doc(db, 'bookings', booking.id);
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(bookingRef);
      if (!snap.exists()) {
        throw new Error('Booking record no longer exists.');
      }
      const fresh = snap.data() as BookingRecord;
      if (fresh.bookingStatus !== 'WAITING_FOR_DRIVER') {
        throw new Error(
          `This assignment is no longer waiting for a response (status: ${fresh.bookingStatus}).`,
        );
      }
      if (accept) {
        tx.update(bookingRef, {
          bookingStatus: 'WAITING_FOR_CUSTOMER_FARE_ACCEPTANCE',
          fareAcceptanceStatus: 'awaiting_passenger',
          driverDecisionNote: note.trim().slice(0, 400),
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.update(bookingRef, {
          bookingStatus: 'APPROVED',
          driverId: '',
          assignedDriverName: '',
          assignedVehicleReg: '',
          assignedVehicleType: '',
          driverDecisionNote: note.trim().slice(0, 400) || 'Driver unavailable',
          updatedAt: serverTimestamp(),
        });
      }
    });
  } catch (error) {
    if (error instanceof Error && (error.message.includes('Booking record') || error.message.includes('no longer waiting'))) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, `bookings/${booking.id}`);
  }

  await createNotification({
    userId: booking.passengerId,
    bookingId: booking.id,
    notificationType: accept ? 'fare_ready' : 'driver_declined',
    message: accept
      ? `Driver accepted your ride. Please review and accept the final fare of PKR ${booking.finalFare}.`
      : 'Assigned driver could not take this ride. Admin will assign another available driver.',
  });
}

export async function driverAdvanceStatus(
  booking: BookingRecord,
  nextStatus: 'IN_PROGRESS' | 'COMPLETED',
  actorUid?: string,
): Promise<{ bookingStatus: 'IN_PROGRESS' | 'COMPLETED'; startedAt?: string }> {
  if (nextStatus === 'COMPLETED') {
    await driverCompleteRideWithCommission(booking);
    return { bookingStatus: 'COMPLETED' };
  }

  const bookingRef = doc(db, 'bookings', booking.id);
  const startedAtIso = new Date().toISOString();
  let confirmedStartedAt = startedAtIso;

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(bookingRef);
      if (!snap.exists()) {
        throw new Error('Booking record no longer exists.');
      }
      const fresh = snap.data() as BookingRecord;
      const expectedDriver = actorUid || booking.driverId;
      if (!fresh.driverId || fresh.driverId !== expectedDriver) {
        throw new Error('Only the assigned driver can start this ride.');
      }
      if (fresh.bookingStatus === 'IN_PROGRESS') {
        confirmedStartedAt = fresh.startedAt || startedAtIso;
        return; // Idempotent: ride is already started on the authoritative backend record
      }
      if (fresh.bookingStatus === 'CANCELLED' || fresh.bookingStatus === 'REJECTED') {
        throw new Error('Cannot start a cancelled or rejected booking.');
      }
      if (fresh.bookingStatus === 'COMPLETED') {
        throw new Error('Cannot start a booking that is already completed.');
      }
      if (
        fresh.bookingStatus !== 'CONFIRMED' ||
        !isAllowedStatusTransition(fresh.bookingStatus, 'IN_PROGRESS')
      ) {
        throw new Error(`Ride must be CONFIRMED before starting (current status: ${fresh.bookingStatus}).`);
      }

      tx.update(bookingRef, {
        bookingStatus: 'IN_PROGRESS',
        startedAt: startedAtIso,
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('assigned driver') ||
        error.message.includes('Cannot start') ||
        error.message.includes('must be CONFIRMED') ||
        error.message.includes('no longer exists'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, `bookings/${booking.id}`);
  }

  try {
    await createNotification({
      userId: booking.passengerId,
      bookingId: booking.id,
      notificationType: 'ride_started',
      message: `Your CARwaan ride (${booking.pickupLocation} → ${booking.destination}) has started. Live tracking is now active.`,
    });
  } catch {
    // Non-blocking notification failure must not undo a successful start
  }

  return { bookingStatus: 'IN_PROGRESS', startedAt: confirmedStartedAt };
}

export async function adminUpdateBooking(
  booking: BookingRecord,
  updates: {
    bookingStatus?: BookingStatus;
    driverId?: string;
    assignedDriverName?: string;
    assignedVehicleReg?: string;
    assignedVehicleType?: string;
    finalFare?: number;
    fareAcceptanceStatus?: BookingRecord['fareAcceptanceStatus'];
    adminNote?: string;
    fareOverrideReason?: string;
    fareRuleId?: string;
  },
  notificationText?: string,
  auditMeta?: {
    actor: AuditActor;
    action: string;
    reason?: string;
  },
): Promise<void> {
  const payload: Record<string, unknown> = {
    ...updates,
    updatedAt: serverTimestamp(),
  };
  if (typeof updates.fareOverrideReason === 'string') {
    payload.fareOverrideReason = updates.fareOverrideReason.trim().slice(0, 400);
  }
  if (typeof updates.fareRuleId === 'string') {
    payload.fareRuleId = updates.fareRuleId.trim().slice(0, 128);
  }
  const bookingRef = doc(db, 'bookings', booking.id);
  try {
    if (updates.bookingStatus) {
      const requestedStatus = updates.bookingStatus;
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(bookingRef);
        if (!snap.exists()) {
          throw new Error('Booking record no longer exists.');
        }
        const fresh = snap.data() as BookingRecord;
        if (!isAllowedStatusTransition(fresh.bookingStatus, requestedStatus)) {
          throw new Error(
            `Cannot revert or move booking from ${fresh.bookingStatus} to ${requestedStatus}.`,
          );
        }
        tx.update(bookingRef, payload);
      });
    } else {
      await updateDoc(bookingRef, payload);
    }
  } catch (error) {
    if (error instanceof Error && (error.message.includes('Booking record') || error.message.includes('Cannot revert'))) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, `bookings/${booking.id}`);
  }

  if (auditMeta) {
    const prevSummary = `status=${booking.bookingStatus}, driver=${booking.assignedDriverName || 'none'}, fare=${booking.finalFare}`;
    const nextStatus = updates.bookingStatus ?? booking.bookingStatus;
    const nextDriver = updates.assignedDriverName ?? booking.assignedDriverName;
    const nextFare = updates.finalFare ?? booking.finalFare;
    const nextSummary = `status=${nextStatus}, driver=${nextDriver || 'none'}, fare=${nextFare}`;
    await writeAuditLog({
      actor: auditMeta.actor,
      action: auditMeta.action,
      targetType: 'booking',
      targetId: booking.id,
      previousValue: prevSummary,
      newValue: nextSummary,
      reason: auditMeta.reason || updates.fareOverrideReason || updates.adminNote || '',
    });
  }

  if (notificationText) {
    await createNotification({
      userId: booking.passengerId,
      bookingId: booking.id,
      notificationType: 'admin_update',
      message: notificationText,
    });
    const notifyDriverId = updates.driverId ?? booking.driverId;
    if (notifyDriverId && updates.bookingStatus === 'WAITING_FOR_DRIVER') {
      await createNotification({
        userId: notifyDriverId,
        bookingId: booking.id,
        notificationType: 'driver_assigned',
        message: `New ride assigned: ${booking.pickupLocation} → ${booking.destination} (${booking.passengerCount} ${booking.seatingGroup}).`,
      });
    }
  }
}

export async function adminMarkBookingPaymentPaid(
  booking: BookingRecord,
  method: PayoutMethod,
  actor: AuditActor,
): Promise<void> {
  const path = `bookings/${booking.id}`;
  const paidAt = new Date().toISOString();
  const collectedAmount = calculateBookingCollection(booking);
  try {
    await updateDoc(doc(db, 'bookings', booking.id), {
      paymentStatus: 'paid',
      paymentMethod: method,
      paidAmount: collectedAmount,
      paidAt,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  await writeAuditLog({
    actor,
    action: 'booking_payment_recorded',
    targetType: 'booking',
    targetId: booking.id,
    previousValue: `paymentStatus=${booking.paymentStatus || 'unpaid'}`,
    newValue: `paymentStatus=paid, method=${method}, amount=${collectedAmount}`,
    reason: `Recorded ${method} payment receipt`,
  });

  try {
    await createNotification({
      userId: booking.passengerId,
      bookingId: booking.id,
      notificationType: 'payment_confirmed',
      message: `Payment confirmed: PKR ${collectedAmount} via ${method} for ${booking.pickupLocation} → ${booking.destination}.`,
    });
  } catch {
    // Non-blocking
  }
}

export interface BookingSyncMeta {
  fromCache: boolean;
  hasPendingWrites: boolean;
}

function subscribeBookingsMonotonic(
  q: ReturnType<typeof query>,
  onData: (rows: BookingRecord[], meta?: BookingSyncMeta) => void,
  onError: (err: unknown) => void,
  logPermissionErrors = false,
) {
  const confirmedById = new Map<string, BookingRecord>();
  return onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snap) => {
      const meta: BookingSyncMeta = {
        fromCache: snap.metadata.fromCache,
        hasPendingWrites: snap.metadata.hasPendingWrites,
      };
      const seenIds = new Set<string>();
      const rows: BookingRecord[] = [];
      for (const d of snap.docs) {
        const incoming = { id: d.id, ...(d.data() as Omit<BookingRecord, 'id'>) } as BookingRecord;
        seenIds.add(d.id);
        const prevConfirmed = confirmedById.get(d.id);
        const authoritative = selectAuthoritativeBookingSnapshot(prevConfirmed, incoming, meta);
        if (authoritative !== incoming) {
          console.warn(
            `[CARwaan Sync] Ignored stale booking snapshot for ${d.id}: kept ${authoritative.bookingStatus} over ${incoming.bookingStatus} (fromCache=${meta.fromCache}, hasPendingWrites=${meta.hasPendingWrites})`,
          );
        } else if (!meta.fromCache && !meta.hasPendingWrites) {
          confirmedById.set(d.id, authoritative);
        }
        rows.push(authoritative);
      }
      // Remove docs that have authoritatively left this query result (e.g., declined/unassigned)
      if (!meta.fromCache && !meta.hasPendingWrites) {
        for (const existingId of Array.from(confirmedById.keys())) {
          if (!seenIds.has(existingId)) {
            confirmedById.delete(existingId);
          }
        }
      }
      rows.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
      onData(rows, meta);
    },
    (error) => {
      onError(error);
      if (logPermissionErrors) {
        try {
          handleFirestoreError(error, OperationType.LIST, 'bookings');
        } catch {
          // already logged
        }
      }
    },
  );
}

export function subscribePassengerBookings(
  uid: string,
  onData: (rows: BookingRecord[], meta?: BookingSyncMeta) => void,
  onError: (err: unknown) => void,
) {
  const q = query(
    collection(db, 'bookings'),
    where('passengerId', '==', uid),
    limit(50),
  );
  return subscribeBookingsMonotonic(q, onData, onError, true);
}

export function subscribeDriverBookings(
  uid: string,
  onData: (rows: BookingRecord[], meta?: BookingSyncMeta) => void,
  onError: (err: unknown) => void,
) {
  const q = query(
    collection(db, 'bookings'),
    where('driverId', '==', uid),
    limit(50),
  );
  return subscribeBookingsMonotonic(q, onData, onError, false);
}

export function subscribeAdminBookings(
  onData: (rows: BookingRecord[], meta?: BookingSyncMeta) => void,
  onError: (err: unknown) => void,
) {
  const q = query(collection(db, 'bookings'), limit(120));
  return subscribeBookingsMonotonic(q, onData, onError, false);
}

export function subscribeAdminDrivers(
  onData: (rows: DriverRecord[]) => void,
  onError: (err: unknown) => void,
) {
  const q = query(collection(db, 'drivers'), limit(80));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as DriverRecord));
    },
    (error) => onError(error),
  );
}

export function subscribeAdminUsers(
  onData: (rows: UserProfile[]) => void,
  onError: (err: unknown) => void,
) {
  const q = query(collection(db, 'users'), limit(120));
  return onSnapshot(
    q,
    (snap) => onData(snap.docs.map((d) => d.data() as UserProfile)),
    (error) => onError(error),
  );
}

export function subscribeChatMessages(
  bookingId: string,
  onData: (rows: ChatMessageRecord[]) => void,
  onError: (err: unknown) => void,
) {
  const path = `bookings/${bookingId}/messages`;
  const q = query(collection(db, path), orderBy('createdAt', 'asc'), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as ChatMessageRecord));
    },
    (error) => onError(error),
  );
}

export async function sendChatMessage(params: {
  booking: BookingRecord;
  senderId: string;
  senderName: string;
  senderRole: UserRole;
  message: string;
}): Promise<void> {
  const text = params.message.trim().slice(0, 600);
  if (!text) return;
  const msgId = makeDocId('msg');
  const path = `bookings/${params.booking.id}/messages/${msgId}`;
  try {
    await setDoc(doc(db, 'bookings', params.booking.id, 'messages', msgId), {
      bookingId: params.booking.id,
      senderId: params.senderId,
      senderName: params.senderName.trim().slice(0, 120) || 'User',
      senderRole: params.senderRole,
      message: text,
      readByPassenger: params.senderRole === 'passenger',
      readByDriver: params.senderRole === 'driver',
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  const recipientId =
    params.senderRole === 'passenger'
      ? params.booking.driverId
      : params.senderRole === 'driver'
        ? params.booking.passengerId
        : params.booking.passengerId;
  if (recipientId) {
    try {
      await createNotification({
        userId: recipientId,
        bookingId: params.booking.id,
        notificationType: 'chat_message',
        message: `${params.senderName}: ${text.slice(0, 120)}`,
      });
    } catch {
      // Non-blocking: chat message is already persisted cleanly.
    }
  }
}

export async function markChatMessagesRead(
  bookingId: string,
  messages: ChatMessageRecord[],
  readerRole: UserRole,
): Promise<void> {
  if (readerRole !== 'passenger' && readerRole !== 'driver') return;
  const unread = messages.filter((m) =>
    readerRole === 'passenger' ? !m.readByPassenger : !m.readByDriver,
  );
  for (const m of unread.slice(-15)) {
    try {
      await updateDoc(
        doc(db, 'bookings', bookingId, 'messages', m.id),
        readerRole === 'passenger' ? { readByPassenger: true } : { readByDriver: true },
      );
    } catch {
      // Ignore individual read-receipt failures
    }
  }
}

export async function publishDriverLocation(params: {
  bookingId: string;
  driverId: string;
  latitude: number;
  longitude: number;
  accuracy: number;
  sharingActive: boolean;
  exists: boolean;
}): Promise<void> {
  const path = `driverLocations/${params.bookingId}`;
  try {
    if (!params.exists) {
      await setDoc(doc(db, 'driverLocations', params.bookingId), {
        bookingId: params.bookingId,
        driverId: params.driverId,
        latitude: params.latitude,
        longitude: params.longitude,
        accuracy: Math.min(50000, Math.max(0, Math.round(params.accuracy))),
        sharingActive: params.sharingActive,
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'driverLocations', params.bookingId), {
        latitude: params.latitude,
        longitude: params.longitude,
        accuracy: Math.min(50000, Math.max(0, Math.round(params.accuracy))),
        sharingActive: params.sharingActive,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeDriverLocation(
  bookingId: string,
  onData: (loc: DriverLocationRecord | null) => void,
) {
  return onSnapshot(
    doc(db, 'driverLocations', bookingId),
    (snap) => onData(snap.exists() ? (snap.data() as DriverLocationRecord) : null),
    () => onData(null),
  );
}

export function subscribeAllDriverLocations(
  onData: (rows: DriverLocationRecord[]) => void,
) {
  return onSnapshot(
    query(collection(db, 'driverLocations'), limit(40)),
    (snap) => onData(snap.docs.map((d) => d.data() as DriverLocationRecord)),
    () => onData([]),
  );
}

export async function publishPassengerLocation(params: {
  bookingId: string;
  passengerId: string;
  latitude: number;
  longitude: number;
  accuracy: number;
  sharingActive: boolean;
  exists: boolean;
}): Promise<void> {
  const path = `passengerLocations/${params.bookingId}`;
  try {
    if (!params.exists) {
      await setDoc(doc(db, 'passengerLocations', params.bookingId), {
        bookingId: params.bookingId,
        passengerId: params.passengerId,
        latitude: params.latitude,
        longitude: params.longitude,
        accuracy: Math.min(50000, Math.max(0, Math.round(params.accuracy))),
        sharingActive: params.sharingActive,
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'passengerLocations', params.bookingId), {
        latitude: params.latitude,
        longitude: params.longitude,
        accuracy: Math.min(50000, Math.max(0, Math.round(params.accuracy))),
        sharingActive: params.sharingActive,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribePassengerLocation(
  bookingId: string,
  onData: (loc: PassengerLocationRecord | null) => void,
) {
  return onSnapshot(
    doc(db, 'passengerLocations', bookingId),
    (snap) => onData(snap.exists() ? (snap.data() as PassengerLocationRecord) : null),
    () => onData(null),
  );
}

export function subscribeAllPassengerLocations(
  onData: (rows: PassengerLocationRecord[]) => void,
) {
  return onSnapshot(
    query(collection(db, 'passengerLocations'), limit(40)),
    (snap) => onData(snap.docs.map((d) => d.data() as PassengerLocationRecord)),
    () => onData([]),
  );
}

export function subscribeNotifications(
  uid: string,
  onData: (rows: NotificationRecord[]) => void,
) {
  const q = query(
    collection(db, 'notifications'),
    where('userId', '==', uid),
    limit(30),
  );
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as NotificationRecord);
      rows.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
      onData(rows);
    },
    () => onData([]),
  );
}

export async function markNotificationRead(id: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'notifications', id), { isRead: true });
  } catch {
    // Non-blocking
  }
}

export function toMillis(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === 'object' && ts !== null && 'toMillis' in ts && typeof (ts as { toMillis: () => number }).toMillis === 'function') {
    return (ts as { toMillis: () => number }).toMillis();
  }
  if (typeof ts === 'number') return ts;
  if (typeof ts === 'string') return Date.parse(ts) || 0;
  return 0;
}

export function formatTimeAgo(ts: unknown, isUrdu = false): string {
  const ms = toMillis(ts);
  if (!ms) return isUrdu ? 'ابھی' : 'just now';
  const diffSec = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (diffSec < 60) return isUrdu ? `${diffSec} سیکنڈ پہلے` : `${diffSec}s ago`;
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return isUrdu ? `${diffMin} منٹ پہلے` : `${diffMin}m ago`;
  const d = new Date(ms);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function formatDateTime(ts: unknown): string {
  const ms = toMillis(ts);
  if (!ms) return '—';
  return new Date(ms).toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatScheduledTime(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '';
  const d = new Date(trimmed);
  if (Number.isNaN(d.getTime())) return trimmed;
  return d.toLocaleString([], {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

// ─── Driver Ratings & Confidential Reports ─────────────────────────────────

export async function submitDriverRating(params: {
  booking: BookingRecord;
  passengerId: string;
  passengerName: string;
  rating: number;
  comment: string;
}): Promise<void> {
  const bookingId = params.booking.id;
  if (!params.booking.driverId) {
    throw new Error('No driver is assigned to this ride.');
  }
  const safeRating = Math.min(5, Math.max(1, Math.round(params.rating)));
  const path = `driverRatings/${bookingId}`;
  try {
    await setDoc(doc(db, 'driverRatings', bookingId), {
      bookingId,
      driverId: params.booking.driverId,
      driverName: (params.booking.assignedDriverName || 'Driver').slice(0, 120),
      passengerId: params.passengerId,
      passengerName: (params.passengerName || params.booking.passengerName || 'Passenger').slice(0, 120),
      rating: safeRating,
      comment: params.comment.trim().slice(0, 500),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function submitDriverReport(params: {
  booking: BookingRecord;
  passengerId: string;
  passengerName: string;
  category: DriverReportCategory;
  details: string;
}): Promise<string> {
  if (!params.booking.driverId) {
    throw new Error('No driver is assigned to this ride.');
  }
  const reportId = makeDocId('rpt');
  const trimmedDetails = params.details.trim().slice(0, 800);
  if (trimmedDetails.length < 5) {
    throw new Error('Please describe the issue in at least a few words.');
  }
  const path = `driverReports/${reportId}`;
  try {
    await setDoc(doc(db, 'driverReports', reportId), {
      bookingId: params.booking.id,
      driverId: params.booking.driverId,
      driverName: (params.booking.assignedDriverName || 'Driver').slice(0, 120),
      passengerId: params.passengerId,
      passengerName: (params.passengerName || params.booking.passengerName || 'Passenger').slice(0, 120),
      category: params.category,
      details: trimmedDetails,
      status: 'open',
      adminNote: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return reportId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function adminUpdateDriverReport(
  reportId: string,
  status: DriverReportStatus,
  adminNote: string,
): Promise<void> {
  const path = `driverReports/${reportId}`;
  try {
    await updateDoc(doc(db, 'driverReports', reportId), {
      status,
      adminNote: adminNote.trim().slice(0, 400),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribePassengerRatings(
  passengerId: string,
  onData: (rows: DriverRatingRecord[]) => void,
  onError?: (err: unknown) => void,
) {
  const q = query(
    collection(db, 'driverRatings'),
    where('passengerId', '==', passengerId),
    limit(100),
  );
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DriverRatingRecord, 'id'>) }));
      rows.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
      onData(rows);
    },
    (err) => {
      if (onError) onError(err);
    },
  );
}

export function subscribePassengerReports(
  passengerId: string,
  onData: (rows: DriverReportRecord[]) => void,
  onError?: (err: unknown) => void,
) {
  const q = query(
    collection(db, 'driverReports'),
    where('passengerId', '==', passengerId),
    limit(100),
  );
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DriverReportRecord, 'id'>) }));
      rows.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
      onData(rows);
    },
    (err) => {
      if (onError) onError(err);
    },
  );
}

export function subscribeDriverRatings(
  driverId: string,
  onData: (rows: DriverRatingRecord[]) => void,
  onError?: (err: unknown) => void,
) {
  const q = query(
    collection(db, 'driverRatings'),
    where('driverId', '==', driverId),
    limit(100),
  );
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DriverRatingRecord, 'id'>) }));
      rows.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
      onData(rows);
    },
    (err) => {
      if (onError) onError(err);
    },
  );
}

export function subscribeAdminRatings(
  onData: (rows: DriverRatingRecord[]) => void,
  onError?: (err: unknown) => void,
) {
  const q = query(collection(db, 'driverRatings'), orderBy('createdAt', 'desc'), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DriverRatingRecord, 'id'>) })));
    },
    (err) => {
      if (onError) onError(err);
    },
  );
}

export function subscribeAdminReports(
  onData: (rows: DriverReportRecord[]) => void,
  onError?: (err: unknown) => void,
) {
  const q = query(collection(db, 'driverReports'), orderBy('createdAt', 'desc'), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DriverReportRecord, 'id'>) })));
    },
    (err) => {
      if (onError) onError(err);
    },
  );
}

// ─── Open Rides & Driver Fare Offers (Live Bidding) ──────────────────────────

export function subscribeOpenBookings(
  onData: (rows: BookingRecord[]) => void,
  onError?: (err: unknown) => void,
) {
  const q = query(
    collection(db, 'bookings'),
    where('bookingStatus', 'in', ['LOOKING_FOR_DRIVERS', 'APPROVED']),
    where('driverId', '==', ''),
    limit(60),
  );
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<BookingRecord, 'id'>) }));
      rows.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
      onData(rows);
    },
    (err) => {
      if (onError) onError(err);
    },
  );
}

export async function driverClaimOpenBooking(
  booking: BookingRecord,
  driver: DriverRecord,
): Promise<void> {
  const path = `bookings/${booking.id}`;
  const bookingRef = doc(db, 'bookings', booking.id);
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(bookingRef);
      if (!snap.exists()) {
        throw new Error('This ride is no longer available.');
      }
      const fresh = snap.data() as BookingRecord;
      if (fresh.driverId) {
        throw new Error('Another driver has already been assigned to this ride.');
      }
      if (fresh.bookingStatus !== 'APPROVED' && fresh.bookingStatus !== 'LOOKING_FOR_DRIVERS') {
        throw new Error(`This ride is no longer open (current status: ${fresh.bookingStatus}).`);
      }
      tx.update(bookingRef, {
        bookingStatus: 'WAITING_FOR_CUSTOMER_FARE_ACCEPTANCE',
        driverId: driver.id,
        assignedDriverName: driver.fullName,
        assignedVehicleReg: driver.vehicleRegistration,
        assignedVehicleType: driver.vehicleType,
        fareAcceptanceStatus: 'awaiting_passenger',
        driverDecisionNote: 'Claimed from open rides',
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    if (error instanceof Error && (error.message.includes('no longer available') || error.message.includes('already been assigned') || error.message.includes('no longer open'))) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  try {
    await createNotification({
      userId: booking.passengerId,
      bookingId: booking.id,
      notificationType: 'fare_ready',
      message: `${driver.fullName} (${driver.vehicleRegistration}) accepted your ride. Please confirm the fare of PKR ${booking.finalFare}.`,
    });
  } catch {
    // Non-blocking notification
  }
}

export async function driverSubmitOffer(params: {
  booking: BookingRecord;
  driver: DriverRecord;
  offeredFare: number;
  isProposedFare: boolean;
  note?: string;
}): Promise<void> {
  const safeFare = Math.max(20, Math.round(params.offeredFare));
  const path = `bookings/${params.booking.id}/offers/${params.driver.id}`;
  const offerRef = doc(db, 'bookings', params.booking.id, 'offers', params.driver.id);
  try {
    const existing = await getDoc(offerRef);
    if (existing.exists()) {
      await updateDoc(offerRef, {
        offeredFare: safeFare,
        isProposedFare: params.isProposedFare,
        note: (params.note || '').trim().slice(0, 200),
        status: 'pending',
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(offerRef, {
        bookingId: params.booking.id,
        driverId: params.driver.id,
        driverName: params.driver.fullName.trim().slice(0, 120),
        vehicleType: params.driver.vehicleType,
        vehicleReg: params.driver.vehicleRegistration.trim().slice(0, 40),
        vehicleCapacity: params.driver.vehicleCapacity,
        offeredFare: safeFare,
        isProposedFare: params.isProposedFare,
        note: (params.note || '').trim().slice(0, 200),
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }

  try {
    const targetFare = params.booking.finalFare > 0 ? params.booking.finalFare : params.booking.suggestedFare;
    await createNotification({
      userId: params.booking.passengerId,
      bookingId: params.booking.id,
      notificationType: 'driver_offer',
      message: params.isProposedFare
        ? `${params.driver.fullName} (${params.driver.vehicleRegistration}) accepted your proposed fare of PKR ${safeFare}!`
        : `${params.driver.fullName} (${params.driver.vehicleRegistration}) offered PKR ${safeFare}${targetFare > 0 ? ` (your fare: PKR ${targetFare})` : ''}.`,
    });
  } catch {
    // Non-blocking notification
  }
}

export async function driverWithdrawOffer(bookingId: string, driverId: string): Promise<void> {
  const path = `bookings/${bookingId}/offers/${driverId}`;
  try {
    await updateDoc(doc(db, 'bookings', bookingId, 'offers', driverId), {
      status: 'withdrawn',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeBookingOffers(
  bookingId: string,
  onData: (rows: RideOfferRecord[]) => void,
  onError?: (err: unknown) => void,
) {
  const q = query(collection(db, 'bookings', bookingId, 'offers'), limit(30));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<RideOfferRecord, 'id'>) }));
      rows.sort((a, b) => a.offeredFare - b.offeredFare);
      onData(rows);
    },
    (err) => {
      if (onError) onError(err);
    },
  );
}

export function subscribeDriverOfferForBooking(
  bookingId: string,
  driverId: string,
  onData: (offer: RideOfferRecord | null) => void,
) {
  return onSnapshot(
    doc(db, 'bookings', bookingId, 'offers', driverId),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      onData({ id: snap.id, ...(snap.data() as Omit<RideOfferRecord, 'id'>) });
    },
    () => onData(null),
  );
}

export async function passengerAcceptOffer(
  booking: BookingRecord,
  offer: RideOfferRecord,
): Promise<void> {
  const path = `bookings/${booking.id}`;
  const offerRef = doc(db, 'bookings', booking.id, 'offers', offer.driverId);
  const bookingRef = doc(db, 'bookings', booking.id);
  const decisionNote = (
    offer.isProposedFare
      ? 'Accepted proposed fare'
      : `Passenger accepted custom offer of PKR ${offer.offeredFare}`
  ).slice(0, 400);

  // Read competing offers first so we can atomically decline them in the same transaction
  // while booking.driverId is still empty (satisfies firestore.rules and prevents double claims).
  let competingOfferIds: string[] = [];
  try {
    const offersSnap = await getDocs(collection(db, 'bookings', booking.id, 'offers'));
    competingOfferIds = offersSnap.docs
      .filter((d) => {
        if (d.id === offer.driverId) return false;
        const st = (d.data() as { status?: string }).status;
        return st === 'pending' || st === 'accepted';
      })
      .map((d) => d.id);
  } catch {
    competingOfferIds = [];
  }

  try {
    await runTransaction(db, async (tx) => {
      const bookingSnap = await tx.get(bookingRef);
      if (!bookingSnap.exists()) {
        throw new Error('This ride is no longer available.');
      }
      const liveBooking = bookingSnap.data() as BookingRecord;
      if (liveBooking.driverId) {
        throw new Error('Another driver has already been assigned to this ride.');
      }
      if (
        liveBooking.bookingStatus !== 'LOOKING_FOR_DRIVERS' &&
        liveBooking.bookingStatus !== 'APPROVED'
      ) {
        throw new Error('This ride is no longer open for offers.');
      }

      const liveOfferSnap = await tx.get(offerRef);
      if (!liveOfferSnap.exists()) {
        throw new Error('This driver offer is no longer available.');
      }
      const liveOffer = liveOfferSnap.data() as RideOfferRecord;
      if (liveOffer.status !== 'pending' && liveOffer.status !== 'accepted') {
        throw new Error('This driver offer was withdrawn or is no longer active.');
      }

      // Read competing offers inside transaction so a race withdrawal cannot trigger permission-denied.
      const toDeclineRefs = [];
      for (const otherDriverId of competingOfferIds) {
        const otherRef = doc(db, 'bookings', booking.id, 'offers', otherDriverId);
        const otherSnap = await tx.get(otherRef);
        if (otherSnap.exists()) {
          const st = (otherSnap.data() as { status?: string }).status;
          if (st === 'pending' || st === 'accepted') {
            toDeclineRefs.push(otherRef);
          }
        }
      }

      const finalDecisionNote = (
        liveOffer.isProposedFare
          ? 'Accepted proposed fare'
          : `Passenger accepted custom offer of PKR ${liveOffer.offeredFare}`
      ).slice(0, 400);

      if (liveOffer.status !== 'accepted') {
        tx.update(offerRef, {
          status: 'accepted',
          updatedAt: serverTimestamp(),
        });
      }

      for (const otherRef of toDeclineRefs) {
        tx.update(otherRef, {
          status: 'declined',
          updatedAt: serverTimestamp(),
        });
      }

      tx.update(bookingRef, {
        bookingStatus: 'CONFIRMED',
        driverId: offer.driverId,
        assignedDriverName: liveOffer.driverName,
        assignedVehicleReg: liveOffer.vehicleReg,
        assignedVehicleType: liveOffer.vehicleType,
        finalFare: liveOffer.offeredFare,
        fareAcceptanceStatus: 'accepted',
        driverDecisionNote: finalDecisionNote || decisionNote,
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }

  try {
    await createNotification({
      userId: offer.driverId,
      bookingId: booking.id,
      notificationType: 'booking_confirmed',
      message: `${booking.passengerName} accepted your offer of PKR ${offer.offeredFare}! Ride ${booking.pickupLocation} → ${booking.destination} is CONFIRMED.`,
    });
  } catch {
    // Non-blocking notification
  }
}

export async function passengerDeclineOffer(
  booking: BookingRecord,
  offer: RideOfferRecord,
): Promise<void> {
  const offerPath = `bookings/${booking.id}/offers/${offer.driverId}`;
  try {
    await updateDoc(doc(db, 'bookings', booking.id, 'offers', offer.driverId), {
      status: 'declined',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, offerPath);
  }

  try {
    await createNotification({
      userId: offer.driverId,
      bookingId: booking.id,
      notificationType: 'offer_declined',
      message: `Passenger declined your offer of PKR ${offer.offeredFare} for ${booking.pickupLocation} → ${booking.destination}.`,
    });
  } catch {
    // Non-blocking notification
  }
}

// ─── Cash Payment Confirmation ───────────────────────────────────────────────

export async function driverMarkCashCollected(booking: BookingRecord): Promise<void> {
  const path = `bookings/${booking.id}`;
  const paidAt = new Date().toISOString();
  const collectedAmount = calculateBookingCollection(booking);
  try {
    await updateDoc(doc(db, 'bookings', booking.id), {
      paymentStatus: 'paid',
      paymentMethod: 'cash',
      paidAmount: collectedAmount,
      paidAt,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  try {
    await createNotification({
      userId: booking.passengerId,
      bookingId: booking.id,
      notificationType: 'payment_confirmed',
      message: `Cash receipt confirmed: PKR ${collectedAmount} paid for ${booking.pickupLocation} → ${booking.destination}.`,
    });
  } catch {
    // Non-blocking notification
  }
}

// ─── Platform Commission, Operations Settings & Driver Settlements ──────────

export function subscribePlatformSettings(
  onData: (settings: PlatformSettings) => void,
) {
  return onSnapshot(
    doc(db, 'config', 'platform'),
    (snap) => {
      if (snap.exists()) {
        const data = snap.data() as Partial<PlatformSettings>;
        const roundingMode =
          data.roundingMode === 'nearest_5' ||
          data.roundingMode === 'nearest_10' ||
          data.roundingMode === 'exact'
            ? data.roundingMode
            : 'nearest_5';
        const groupPricingMode =
          data.groupPricingMode === 'fixed' || data.groupPricingMode === 'multiplier'
            ? data.groupPricingMode
            : 'multiplier';
        const privateRoundingMode =
          data.privateRoundingMode === 'nearest_5' ||
          data.privateRoundingMode === 'nearest_10' ||
          data.privateRoundingMode === 'exact'
            ? data.privateRoundingMode
            : DEFAULT_FARE_CONFIG.privateRoundingMode;
        const privatePricingMode: PrivatePricingMode =
          data.privatePricingMode === 'base_per_km' ||
          data.privatePricingMode === 'multiplier' ||
          data.privatePricingMode === 'fixed'
            ? data.privatePricingMode
            : DEFAULT_FARE_CONFIG.privatePricingMode;
        onData({
          commissionPercent:
            typeof data.commissionPercent === 'number' ? data.commissionPercent : 10,
          autoApprovalEnabled:
            typeof data.autoApprovalEnabled === 'boolean' ? data.autoApprovalEnabled : true,
          driverResponseTimeoutMinutes:
            typeof data.driverResponseTimeoutMinutes === 'number' &&
            data.driverResponseTimeoutMinutes >= 1 &&
            data.driverResponseTimeoutMinutes <= 60
              ? Math.round(data.driverResponseTimeoutMinutes)
              : 5,
          currency: 'PKR',
          maxPassengerCapacity:
            typeof data.maxPassengerCapacity === 'number' &&
            data.maxPassengerCapacity >= 1 &&
            data.maxPassengerCapacity <= 12
              ? Math.round(data.maxPassengerCapacity)
              : 8,
          minFarePkr:
            typeof data.minFarePkr === 'number' && data.minFarePkr >= 10 && data.minFarePkr <= 500
              ? data.minFarePkr
              : DEFAULT_FARE_CONFIG.minFarePkr,
          minDistanceKm:
            typeof data.minDistanceKm === 'number' && data.minDistanceKm >= 0.5 && data.minDistanceKm <= 20
              ? data.minDistanceKm
              : DEFAULT_FARE_CONFIG.minDistanceKm,
          perKmRatePkr:
            typeof data.perKmRatePkr === 'number' && data.perKmRatePkr >= 0 && data.perKmRatePkr <= 200
              ? data.perKmRatePkr
              : DEFAULT_FARE_CONFIG.perKmRatePkr,
          roundingMode,
          privatePricingMode,
          privateBaseFarePkr:
            typeof data.privateBaseFarePkr === 'number' && data.privateBaseFarePkr >= 0 && data.privateBaseFarePkr <= 10000
              ? data.privateBaseFarePkr
              : DEFAULT_FARE_CONFIG.privateBaseFarePkr,
          privateMinDistanceKm:
            typeof data.privateMinDistanceKm === 'number' && data.privateMinDistanceKm >= 0.5 && data.privateMinDistanceKm <= 20
              ? data.privateMinDistanceKm
              : DEFAULT_FARE_CONFIG.privateMinDistanceKm,
          privatePerKmRatePkr:
            typeof data.privatePerKmRatePkr === 'number' && data.privatePerKmRatePkr >= 0 && data.privatePerKmRatePkr <= 500
              ? data.privatePerKmRatePkr
              : DEFAULT_FARE_CONFIG.privatePerKmRatePkr,
          privateMinFarePkr:
            typeof data.privateMinFarePkr === 'number' && data.privateMinFarePkr >= 0 && data.privateMinFarePkr <= 10000
              ? data.privateMinFarePkr
              : DEFAULT_FARE_CONFIG.privateMinFarePkr,
          privateRoundingMode,
          privateFareMultiplier:
            typeof data.privateFareMultiplier === 'number' && data.privateFareMultiplier >= 1 && data.privateFareMultiplier <= 10
              ? data.privateFareMultiplier
              : DEFAULT_FARE_CONFIG.privateFareMultiplier,
          privateFixedFarePkr:
            typeof data.privateFixedFarePkr === 'number' && data.privateFixedFarePkr >= 0 && data.privateFixedFarePkr <= 20000
              ? data.privateFixedFarePkr
              : DEFAULT_FARE_CONFIG.privateFixedFarePkr,
          maxOfferDeviationPercent:
            typeof data.maxOfferDeviationPercent === 'number' && data.maxOfferDeviationPercent >= 5 && data.maxOfferDeviationPercent <= 100
              ? Math.round(data.maxOfferDeviationPercent)
              : DEFAULT_FARE_CONFIG.maxOfferDeviationPercent,
          pricingConfigVersion:
            typeof data.pricingConfigVersion === 'string' && data.pricingConfigVersion.trim()
              ? data.pricingConfigVersion.trim().slice(0, 64)
              : DEFAULT_FARE_CONFIG.pricingConfigVersion,
          groupPricingMode,
          groupFareMultiplier:
            typeof data.groupFareMultiplier === 'number' &&
            data.groupFareMultiplier >= 1 &&
            data.groupFareMultiplier <= 10
              ? data.groupFareMultiplier
              : 2,
          groupFixedFarePkr:
            typeof data.groupFixedFarePkr === 'number' &&
            data.groupFixedFarePkr >= 0 &&
            data.groupFixedFarePkr <= 10000
              ? data.groupFixedFarePkr
              : 140,
          groupFixedPerKmPkr:
            typeof data.groupFixedPerKmPkr === 'number' &&
            data.groupFixedPerKmPkr >= 0 &&
            data.groupFixedPerKmPkr <= 200
              ? data.groupFixedPerKmPkr
              : 0,
          discountPercent:
            typeof data.discountPercent === 'number' && data.discountPercent >= 0 && data.discountPercent <= 50
              ? data.discountPercent
              : 0,
          discountLabel: typeof data.discountLabel === 'string' ? data.discountLabel.slice(0, 60) : '',
          fuelCostPerKmPkr:
            typeof data.fuelCostPerKmPkr === 'number' && data.fuelCostPerKmPkr >= 0 && data.fuelCostPerKmPkr <= 100
              ? data.fuelCostPerKmPkr
              : 8,
          minWalletBalancePkr:
            typeof data.minWalletBalancePkr === 'number' && data.minWalletBalancePkr >= 0 && data.minWalletBalancePkr <= 10000
              ? Math.round(data.minWalletBalancePkr)
              : DEFAULT_MIN_WALLET_THRESHOLD_PKR,
          walletLowWarningBufferPkr:
            typeof data.walletLowWarningBufferPkr === 'number' &&
            data.walletLowWarningBufferPkr >= 0 &&
            data.walletLowWarningBufferPkr <= 5000
              ? Math.round(data.walletLowWarningBufferPkr)
              : DEFAULT_WALLET_WARNING_BUFFER_PKR,
          walletPaymentInstructions:
            typeof data.walletPaymentInstructions === 'string' && data.walletPaymentInstructions.trim()
              ? data.walletPaymentInstructions.trim().slice(0, 500)
              : DEFAULT_WALLET_PAYMENT_INSTRUCTIONS,
          updatedAt: data.updatedAt,
        });
      } else {
        onData({ ...DEFAULT_PLATFORM_SETTINGS });
      }
    },
    () => onData({ ...DEFAULT_PLATFORM_SETTINGS }),
  );
}

export async function adminSavePlatformSettings(
  settings: {
    commissionPercent: number;
    autoApprovalEnabled?: boolean;
    driverResponseTimeoutMinutes?: number;
    maxPassengerCapacity?: number;
    minFarePkr?: number;
    minDistanceKm?: number;
    perKmRatePkr?: number;
    roundingMode?: PlatformSettings['roundingMode'];
    privatePricingMode?: PlatformSettings['privatePricingMode'];
    privateBaseFarePkr?: number;
    privateMinDistanceKm?: number;
    privatePerKmRatePkr?: number;
    privateMinFarePkr?: number;
    privateRoundingMode?: PlatformSettings['roundingMode'];
    privateFareMultiplier?: number;
    privateFixedFarePkr?: number;
    maxOfferDeviationPercent?: number;
    groupPricingMode?: PlatformSettings['groupPricingMode'];
    groupFareMultiplier?: number;
    groupFixedFarePkr?: number;
    groupFixedPerKmPkr?: number;
    discountPercent?: number;
    discountLabel?: string;
    fuelCostPerKmPkr?: number;
    minWalletBalancePkr?: number;
    walletLowWarningBufferPkr?: number;
    walletPaymentInstructions?: string;
  },
  actor?: AuditActor,
  previous?: PlatformSettings,
): Promise<void> {
  const safePercent = Math.min(50, Math.max(0, Math.round(settings.commissionPercent * 10) / 10));
  const safeAuto = Boolean(settings.autoApprovalEnabled ?? previous?.autoApprovalEnabled ?? true);
  const safeTimeout = Math.min(
    60,
    Math.max(1, Math.round(settings.driverResponseTimeoutMinutes ?? previous?.driverResponseTimeoutMinutes ?? 5)),
  );
  const safeMaxCap = Math.min(
    12,
    Math.max(1, Math.round(settings.maxPassengerCapacity ?? previous?.maxPassengerCapacity ?? 8)),
  );
  const safeMinFare = Math.min(500, Math.max(10, Math.round(settings.minFarePkr ?? previous?.minFarePkr ?? 40)));
  const safeMinDist = Math.min(20, Math.max(0.5, Math.round((settings.minDistanceKm ?? previous?.minDistanceKm ?? 2) * 10) / 10));
  const safePerKm = Math.min(200, Math.max(0, Math.round((settings.perKmRatePkr ?? previous?.perKmRatePkr ?? 10) * 10) / 10));
  const rawRounding = settings.roundingMode ?? previous?.roundingMode ?? 'nearest_5';
  const safeRounding =
    rawRounding === 'nearest_5' || rawRounding === 'nearest_10' || rawRounding === 'exact'
      ? rawRounding
      : 'nearest_5';
  const rawPrivMode = settings.privatePricingMode ?? previous?.privatePricingMode ?? DEFAULT_FARE_CONFIG.privatePricingMode;
  const safePrivMode: PrivatePricingMode =
    rawPrivMode === 'base_per_km' || rawPrivMode === 'multiplier' || rawPrivMode === 'fixed'
      ? rawPrivMode
      : DEFAULT_FARE_CONFIG.privatePricingMode;
  const safePrivBase = Math.min(10000, Math.max(0, Math.round(settings.privateBaseFarePkr ?? previous?.privateBaseFarePkr ?? DEFAULT_FARE_CONFIG.privateBaseFarePkr)));
  const safePrivMinDist = Math.min(20, Math.max(0.5, Math.round((settings.privateMinDistanceKm ?? previous?.privateMinDistanceKm ?? DEFAULT_FARE_CONFIG.privateMinDistanceKm) * 10) / 10));
  const safePrivPerKm = Math.min(500, Math.max(0, Math.round((settings.privatePerKmRatePkr ?? previous?.privatePerKmRatePkr ?? DEFAULT_FARE_CONFIG.privatePerKmRatePkr) * 10) / 10));
  const safePrivMinFare = Math.min(10000, Math.max(0, Math.round(settings.privateMinFarePkr ?? previous?.privateMinFarePkr ?? DEFAULT_FARE_CONFIG.privateMinFarePkr)));
  const rawPrivRounding = settings.privateRoundingMode ?? previous?.privateRoundingMode ?? DEFAULT_FARE_CONFIG.privateRoundingMode;
  const safePrivRounding =
    rawPrivRounding === 'nearest_5' || rawPrivRounding === 'nearest_10' || rawPrivRounding === 'exact'
      ? rawPrivRounding
      : DEFAULT_FARE_CONFIG.privateRoundingMode;
  const safePrivMult = Math.min(10, Math.max(1, Math.round((settings.privateFareMultiplier ?? previous?.privateFareMultiplier ?? DEFAULT_FARE_CONFIG.privateFareMultiplier) * 10) / 10));
  const safePrivFixed = Math.min(20000, Math.max(0, Math.round(settings.privateFixedFarePkr ?? previous?.privateFixedFarePkr ?? DEFAULT_FARE_CONFIG.privateFixedFarePkr)));
  const safeOfferDev = Math.min(100, Math.max(5, Math.round(settings.maxOfferDeviationPercent ?? previous?.maxOfferDeviationPercent ?? DEFAULT_FARE_CONFIG.maxOfferDeviationPercent)));
  const pricingVersion = `cfg_${Date.now().toString(36)}`;
  const rawGroupMode = settings.groupPricingMode ?? previous?.groupPricingMode ?? 'multiplier';
  const safeGroupMode = rawGroupMode === 'fixed' || rawGroupMode === 'multiplier' ? rawGroupMode : 'multiplier';
  const safeGroupMultiplier = Math.min(
    10,
    Math.max(1, Math.round((settings.groupFareMultiplier ?? previous?.groupFareMultiplier ?? 2) * 10) / 10),
  );
  const safeGroupFixedFare = Math.min(
    10000,
    Math.max(0, Math.round(settings.groupFixedFarePkr ?? previous?.groupFixedFarePkr ?? 140)),
  );
  const safeGroupFixedPerKm = Math.min(
    200,
    Math.max(0, Math.round((settings.groupFixedPerKmPkr ?? previous?.groupFixedPerKmPkr ?? 0) * 10) / 10),
  );
  const safeDiscount = Math.min(50, Math.max(0, Math.round((settings.discountPercent ?? previous?.discountPercent ?? 0) * 10) / 10));
  const safeDiscountLabel = (settings.discountLabel ?? previous?.discountLabel ?? '').trim().slice(0, 60);
  const safeFuelPerKm = Math.min(100, Math.max(0, Math.round((settings.fuelCostPerKmPkr ?? previous?.fuelCostPerKmPkr ?? 8) * 10) / 10));
  const safeMinWallet = Math.min(
    10000,
    Math.max(0, Math.round(settings.minWalletBalancePkr ?? previous?.minWalletBalancePkr ?? DEFAULT_MIN_WALLET_THRESHOLD_PKR)),
  );
  const safeWarningBuffer = Math.min(
    5000,
    Math.max(0, Math.round(settings.walletLowWarningBufferPkr ?? previous?.walletLowWarningBufferPkr ?? DEFAULT_WALLET_WARNING_BUFFER_PKR)),
  );
  const safeWalletInstructions = (
    settings.walletPaymentInstructions ??
    previous?.walletPaymentInstructions ??
    DEFAULT_WALLET_PAYMENT_INSTRUCTIONS
  )
    .trim()
    .slice(0, 500);

  try {
    await setDoc(doc(db, 'config', 'platform'), {
      commissionPercent: safePercent,
      autoApprovalEnabled: safeAuto,
      driverResponseTimeoutMinutes: safeTimeout,
      currency: 'PKR',
      maxPassengerCapacity: safeMaxCap,
      minFarePkr: safeMinFare,
      minDistanceKm: safeMinDist,
      perKmRatePkr: safePerKm,
      roundingMode: safeRounding,
      privatePricingMode: safePrivMode,
      privateBaseFarePkr: safePrivBase,
      privateMinDistanceKm: safePrivMinDist,
      privatePerKmRatePkr: safePrivPerKm,
      privateMinFarePkr: safePrivMinFare,
      privateRoundingMode: safePrivRounding,
      privateFareMultiplier: safePrivMult,
      privateFixedFarePkr: safePrivFixed,
      maxOfferDeviationPercent: safeOfferDev,
      pricingConfigVersion: pricingVersion,
      groupPricingMode: safeGroupMode,
      groupFareMultiplier: safeGroupMultiplier,
      groupFixedFarePkr: safeGroupFixedFare,
      groupFixedPerKmPkr: safeGroupFixedPerKm,
      discountPercent: safeDiscount,
      discountLabel: safeDiscountLabel,
      fuelCostPerKmPkr: safeFuelPerKm,
      minWalletBalancePkr: safeMinWallet,
      walletLowWarningBufferPkr: safeWarningBuffer,
      walletPaymentInstructions: safeWalletInstructions,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'config/platform');
  }

  if (actor) {
    await writeAuditLog({
      actor,
      action: 'platform_settings_updated',
      targetType: 'settings',
      targetId: 'platform',
      previousValue: previous
        ? `commission=${previous.commissionPercent}%, shared=${previous.minFarePkr ?? 40}/${previous.perKmRatePkr ?? 10}, priv=${previous.privatePricingMode ?? 'base_per_km'}:${previous.privateBaseFarePkr ?? 120}+${previous.privatePerKmRatePkr ?? 25}/km(min=${previous.privateMinFarePkr ?? 150}), offerDev=${previous.maxOfferDeviationPercent ?? 30}%`
        : 'default',
      newValue: `commission=${safePercent}%, shared=${safeMinFare}/${safePerKm}, priv=${safePrivMode}:${safePrivBase}+${safePrivPerKm}/km(min=${safePrivMinFare}), offerDev=${safeOfferDev}%, v=${pricingVersion}`,
      reason: 'Updated platform operations, shared/private tariffs & wallet settings',
    });
  }
}

export async function adminRecordPayout(params: {
  driverId: string;
  driverName: string;
  amount: number;
  method: PayoutMethod;
  reference: string;
  note: string;
  recordedByUid: string;
  recordedByName?: string;
  actorRole?: 'admin' | 'dispatcher';
  settlementId?: string;
  settlementDate?: string;
  grossAmount?: number;
  commissionAmount?: number;
  cashCollectedAmount?: number;
  onlinePaidAmount?: number;
  netAmount?: number;
}): Promise<string> {
  const safeAmount = Math.round(params.amount);
  if (!Number.isFinite(safeAmount) || safeAmount <= 0) {
    throw new Error('Enter a valid positive settlement amount in PKR.');
  }
  const cleanSettlementId = (params.settlementId || generateSettlementId())
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 80);
  if (!cleanSettlementId) {
    throw new Error('Settlement ID is invalid.');
  }

  const path = `driverPayouts/${cleanSettlementId}`;
  // Prevent duplicate settlements using deterministic doc ID check + Firestore immutable create rules
  try {
    const existing = await getDoc(doc(db, 'driverPayouts', cleanSettlementId));
    if (existing.exists()) {
      throw new Error(`Duplicate settlement ID (${cleanSettlementId}). Please try again.`);
    }
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('Duplicate settlement ID')) {
      throw err;
    }
  }

  const settlementDate = (params.settlementDate || new Date().toISOString().slice(0, 10)).slice(0, 64);
  const recordedByName = (params.recordedByName || 'Admin').trim().slice(0, 120);

  const payload: Record<string, unknown> = {
    driverId: params.driverId,
    driverName: params.driverName.trim().slice(0, 120) || 'Driver',
    amount: safeAmount,
    method: params.method,
    reference: params.reference.trim().slice(0, 120),
    note: params.note.trim().slice(0, 300),
    recordedByUid: params.recordedByUid,
    recordedByName,
    settlementId: cleanSettlementId,
    settlementDate,
    createdAt: serverTimestamp(),
  };
  if (typeof params.grossAmount === 'number') payload.grossAmount = Math.max(0, Math.round(params.grossAmount));
  if (typeof params.commissionAmount === 'number') payload.commissionAmount = Math.max(0, Math.round(params.commissionAmount));
  if (typeof params.cashCollectedAmount === 'number') payload.cashCollectedAmount = Math.max(0, Math.round(params.cashCollectedAmount));
  if (typeof params.onlinePaidAmount === 'number') payload.onlinePaidAmount = Math.max(0, Math.round(params.onlinePaidAmount));
  if (typeof params.netAmount === 'number') payload.netAmount = Math.max(0, Math.round(params.netAmount));

  try {
    await setDoc(doc(db, 'driverPayouts', cleanSettlementId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  await writeAuditLog({
    actor: {
      uid: params.recordedByUid,
      name: recordedByName,
      role: params.actorRole || 'admin',
    },
    action: 'settlement_recorded',
    targetType: 'settlement',
    targetId: cleanSettlementId,
    previousValue: typeof params.netAmount === 'number' ? `netEarned=${params.netAmount}` : '',
    newValue: `driver=${params.driverName}, amount=PKR ${safeAmount}, method=${params.method}, date=${settlementDate}`,
    reason: params.note.trim() || `Settlement ${cleanSettlementId}`,
  });

  try {
    await createNotification({
      userId: params.driverId,
      bookingId: cleanSettlementId,
      notificationType: 'payout_recorded',
      message: `Settlement ${cleanSettlementId} recorded: PKR ${safeAmount} via ${params.method}.`,
    });
  } catch {
    // Non-blocking notification
  }

  return cleanSettlementId;
}

// ─── Helper Dispatchers (RBAC) ──────────────────────────────────────────────

export async function getDispatcherRecord(uid: string): Promise<DispatcherRecord | null> {
  try {
    const snap = await getDoc(doc(db, 'dispatchers', uid));
    return snap.exists() ? (snap.data() as DispatcherRecord) : null;
  } catch {
    return null;
  }
}

export function subscribeDispatchers(
  onData: (rows: DispatcherRecord[]) => void,
  onError?: (err: unknown) => void,
) {
  const q = query(collection(db, 'dispatchers'), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => d.data() as DispatcherRecord));
    },
    (err) => {
      if (onError) onError(err);
    },
  );
}

export async function adminSaveDispatcher(params: {
  targetUser: { uid: string; email: string; fullName: string };
  isActive: boolean;
  canApproveBookings: boolean;
  canManageFares: boolean;
  canSettleFinances: boolean;
  actor: AuditActor;
  existing?: DispatcherRecord | null;
}): Promise<void> {
  const path = `dispatchers/${params.targetUser.uid}`;
  const cleanName = params.targetUser.fullName.trim().slice(0, 120) || 'Dispatcher';
  const cleanEmail = params.targetUser.email.trim().slice(0, 200);
  try {
    if (!params.existing) {
      await setDoc(doc(db, 'dispatchers', params.targetUser.uid), {
        uid: params.targetUser.uid,
        email: cleanEmail,
        fullName: cleanName,
        isActive: params.isActive,
        canApproveBookings: params.canApproveBookings,
        canManageFares: params.canManageFares,
        canSettleFinances: params.canSettleFinances,
        grantedByUid: params.actor.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'dispatchers', params.targetUser.uid), {
        email: cleanEmail || params.existing.email,
        fullName: cleanName || params.existing.fullName,
        isActive: params.isActive,
        canApproveBookings: params.canApproveBookings,
        canManageFares: params.canManageFares,
        canSettleFinances: params.canSettleFinances,
        grantedByUid: params.actor.uid,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }

  const prev = params.existing
    ? `active=${params.existing.isActive}, approve=${params.existing.canApproveBookings}, fares=${params.existing.canManageFares}, settle=${params.existing.canSettleFinances}`
    : 'none';
  const next = `active=${params.isActive}, approve=${params.canApproveBookings}, fares=${params.canManageFares}, settle=${params.canSettleFinances}`;

  await writeAuditLog({
    actor: params.actor,
    action: params.existing ? 'dispatcher_permissions_updated' : 'dispatcher_added',
    targetType: 'dispatcher',
    targetId: params.targetUser.uid,
    previousValue: prev,
    newValue: next,
    reason: `Dispatcher access updated for ${cleanName}`,
  });
}

// ─── Immutable Activity Audit Log ───────────────────────────────────────────

export async function writeAuditLog(params: {
  actor: AuditActor;
  action: string;
  targetType: AuditTargetType;
  targetId: string;
  previousValue: string;
  newValue: string;
  reason: string;
}): Promise<void> {
  const logId = makeDocId('log');
  try {
    await setDoc(doc(db, 'auditLogs', logId), {
      actorUid: params.actor.uid,
      actorName: (params.actor.name || 'User').trim().slice(0, 120),
      actorRole: params.actor.role,
      action: params.action.trim().slice(0, 80),
      targetType: params.targetType,
      targetId: params.targetId.trim().slice(0, 128),
      previousValue: params.previousValue.trim().slice(0, 600),
      newValue: params.newValue.trim().slice(0, 600),
      reason: params.reason.trim().slice(0, 400),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn('Audit log write skipped:', err instanceof Error ? err.message : String(err));
  }
}

export function subscribeAuditLogs(
  onData: (rows: AuditLogRecord[]) => void,
  onError?: (err: unknown) => void,
) {
  const q = query(collection(db, 'auditLogs'), orderBy('createdAt', 'desc'), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AuditLogRecord, 'id'>) })));
    },
    (err) => {
      if (onError) onError(err);
    },
  );
}

export function subscribeDriverPayouts(
  driverId: string,
  onData: (rows: DriverPayoutRecord[]) => void,
  onError?: (err: unknown) => void,
) {
  const q = query(
    collection(db, 'driverPayouts'),
    where('driverId', '==', driverId),
    limit(100),
  );
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DriverPayoutRecord, 'id'>) }));
      rows.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
      onData(rows);
    },
    (err) => {
      if (onError) onError(err);
    },
  );
}

export function subscribeAdminPayouts(
  onData: (rows: DriverPayoutRecord[]) => void,
  onError?: (err: unknown) => void,
) {
  const q = query(collection(db, 'driverPayouts'), orderBy('createdAt', 'desc'), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DriverPayoutRecord, 'id'>) })));
    },
    (err) => {
      if (onError) onError(err);
    },
  );
}

// ─── Driver Prepaid Commission Wallet (Atomic, Ledger-Backed) ───────────────

export function subscribeDriverWallet(
  driverId: string,
  onData: (wallet: DriverWalletRecord | null) => void,
  onError?: (err: unknown) => void,
) {
  return onSnapshot(
    doc(db, 'driverWallets', driverId),
    (snap) => {
      onData(snap.exists() ? (snap.data() as DriverWalletRecord) : null);
    },
    (err) => {
      if (onError) onError(err);
    },
  );
}

export function subscribeAdminDriverWallets(
  onData: (rows: DriverWalletRecord[]) => void,
  onError?: (err: unknown) => void,
) {
  const q = query(collection(db, 'driverWallets'), limit(150));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => d.data() as DriverWalletRecord));
    },
    (err) => {
      if (onError) onError(err);
    },
  );
}

export function subscribeDriverWalletTransactions(
  driverId: string,
  onData: (rows: WalletTransactionRecord[]) => void,
  onError?: (err: unknown) => void,
) {
  const q = query(
    collection(db, 'walletTransactions'),
    where('driverId', '==', driverId),
    limit(150),
  );
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<WalletTransactionRecord, 'id'>),
      }));
      rows.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
      onData(rows);
    },
    (err) => {
      if (onError) onError(err);
    },
  );
}

export function subscribeAdminWalletTransactions(
  onData: (rows: WalletTransactionRecord[]) => void,
  onError?: (err: unknown) => void,
) {
  const q = query(collection(db, 'walletTransactions'), orderBy('createdAt', 'desc'), limit(250));
  return onSnapshot(
    q,
    (snap) => {
      onData(
        snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<WalletTransactionRecord, 'id'>),
        })),
      );
    },
    (err) => {
      if (onError) onError(err);
    },
  );
}

export interface RideCompletionResult {
  commissionAmount: number;
  deductedAmount: number;
  shortfallAmount: number;
  newBalance: number;
  newReconciliationDue: number;
  walletStatus: DriverWalletRecord['walletStatus'] | null;
  commissionStatus: 'deducted' | 'reconciliation_required' | 'exempt';
  alreadyProcessed: boolean;
}

/**
 * Atomically marks an IN_PROGRESS ride as COMPLETED, calculates CARwaan's
 * commission from the server-stored booking fare & platform commission rate,
 * deducts from the driver's prepaid wallet, and records a permanent idempotent
 * wallet transaction (`comm_<bookingId>`).
 */
export async function driverCompleteRideWithCommission(
  booking: BookingRecord,
): Promise<RideCompletionResult> {
  const bookingRef = doc(db, 'bookings', booking.id);
  const configRef = doc(db, 'config', 'platform');
  const txId = getCommissionTxId(booking.id);
  const txRef = doc(db, 'walletTransactions', txId);
  const deductedAtIso = new Date().toISOString();

  let result: RideCompletionResult | null = null;
  let driverIdForNotify = booking.driverId;
  let minThresholdUsed = DEFAULT_MIN_WALLET_THRESHOLD_PKR;
  let warningBufferUsed = DEFAULT_WALLET_WARNING_BUFFER_PKR;

  try {
    result = await runTransaction(db, async (trx) => {
      const [bookingSnap, configSnap, existingTxSnap] = await Promise.all([
        trx.get(bookingRef),
        trx.get(configRef),
        trx.get(txRef),
      ]);

      if (!bookingSnap.exists()) {
        throw new Error('Booking not found.');
      }

      const freshBooking = { id: bookingSnap.id, ...(bookingSnap.data() as Omit<BookingRecord, 'id'>) };
      const driverId = freshBooking.driverId;
      driverIdForNotify = driverId;

      if (freshBooking.bookingStatus === 'COMPLETED' || existingTxSnap.exists()) {
        return {
          commissionAmount: freshBooking.commissionAmount ?? 0,
          deductedAmount: existingTxSnap.exists()
            ? Math.max(0, (existingTxSnap.data().amount || 0) - (existingTxSnap.data().shortfallAmount || 0))
            : 0,
          shortfallAmount: existingTxSnap.exists() ? existingTxSnap.data().shortfallAmount || 0 : 0,
          newBalance: existingTxSnap.exists() ? existingTxSnap.data().newBalance || 0 : 0,
          newReconciliationDue: 0,
          walletStatus: null,
          commissionStatus:
            freshBooking.commissionStatus === 'reconciliation_required'
              ? 'reconciliation_required'
              : freshBooking.commissionStatus === 'exempt'
                ? 'exempt'
                : 'deducted',
          alreadyProcessed: true,
        };
      }

      if (freshBooking.bookingStatus !== 'IN_PROGRESS') {
        throw new Error('Only an in-progress ride can be completed.');
      }

      const cfg = configSnap.exists() ? (configSnap.data() as Partial<PlatformSettings>) : null;
      const commissionPercent = resolveCommissionPercent(cfg);
      const minThreshold = resolveMinWalletThreshold(cfg);
      const warningBuffer = resolveWalletWarningBuffer(cfg);
      minThresholdUsed = minThreshold;
      warningBufferUsed = warningBuffer;

      const eligibleFarePkr = calculateBookingCollection(freshBooking);
      const walletRef = doc(db, 'driverWallets', driverId);
      const walletSnap = await trx.get(walletRef);
      const existingWallet = walletSnap.exists() ? (walletSnap.data() as DriverWalletRecord) : null;

      const outcome = computeCommissionDeductionOutcome({
        currentBalance: existingWallet?.balance ?? 0,
        currentReconciliationDue: existingWallet?.reconciliationDue ?? 0,
        eligibleFarePkr,
        commissionPercent,
        minThreshold,
      });

      if (outcome.commissionAmount <= 0) {
        trx.update(bookingRef, {
          bookingStatus: 'COMPLETED',
          commissionStatus: 'exempt',
          commissionAmount: 0,
          commissionRate: outcome.commissionRate,
          updatedAt: serverTimestamp(),
        });
        return {
          commissionAmount: 0,
          deductedAmount: 0,
          shortfallAmount: 0,
          newBalance: existingWallet?.balance ?? 0,
          newReconciliationDue: existingWallet?.reconciliationDue ?? 0,
          walletStatus: existingWallet?.walletStatus ?? null,
          commissionStatus: 'exempt',
          alreadyProcessed: false,
        };
      }

      const driverName = (freshBooking.assignedDriverName || existingWallet?.driverName || 'Driver')
        .trim()
        .slice(0, 120);

      // 1. Update booking to COMPLETED with exact commission snapshot
      trx.update(bookingRef, {
        bookingStatus: 'COMPLETED',
        commissionStatus: outcome.bookingCommissionStatus,
        commissionAmount: outcome.commissionAmount,
        commissionRate: outcome.commissionRate,
        commissionTxId: txId,
        commissionDeductedAt: deductedAtIso,
        updatedAt: serverTimestamp(),
      });

      // 2. Write permanent immutable commission deduction transaction
      const note =
        outcome.shortfallAmount > 0
          ? `Ride commission PKR ${outcome.commissionAmount} (${outcome.commissionRate}% of PKR ${outcome.eligibleFarePkr}). Deducted PKR ${outcome.deductedAmount}; shortfall PKR ${outcome.shortfallAmount} flagged for reconciliation.`
          : `Auto-deducted ${outcome.commissionRate}% commission on ride fare PKR ${outcome.eligibleFarePkr} (${freshBooking.pickupLocation} → ${freshBooking.destination}).`;

      trx.set(txRef, {
        txId,
        driverId,
        driverName,
        bookingId: freshBooking.id,
        transactionType: 'RIDE_COMMISSION_DEDUCTION',
        amount: outcome.commissionAmount,
        shortfallAmount: outcome.shortfallAmount,
        commissionRate: outcome.commissionRate,
        rideFare: outcome.eligibleFarePkr,
        previousBalance: outcome.previousBalance,
        newBalance: outcome.newBalance,
        adminUid: '',
        adminName: 'CARwaan System',
        paymentMethod: '',
        paymentReference: '',
        note: note.slice(0, 400),
        reconciliationStatus: outcome.reconciliationStatus,
        createdAt: serverTimestamp(),
      });

      // 3. Update or initialize the driver's prepaid wallet atomically
      if (existingWallet) {
        trx.update(walletRef, {
          driverName,
          balance: outcome.newBalance,
          walletStatus: outcome.walletStatus,
          totalRecharged: existingWallet.totalRecharged,
          totalCommissionDeducted: existingWallet.totalCommissionDeducted + outcome.deductedAmount,
          reconciliationDue: outcome.newReconciliationDue,
          transactionCount: (existingWallet.transactionCount || 0) + 1,
          lastTransactionId: txId,
          lastDeductionAt: deductedAtIso,
          updatedAt: serverTimestamp(),
        });
      } else {
        trx.set(walletRef, {
          driverId,
          driverName,
          balance: 0,
          walletStatus: 'reconciliation_required',
          totalRecharged: 0,
          totalCommissionDeducted: 0,
          reconciliationDue: outcome.shortfallAmount,
          transactionCount: 1,
          lastTransactionId: txId,
          lastDeductionAt: deductedAtIso,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      return {
        commissionAmount: outcome.commissionAmount,
        deductedAmount: outcome.deductedAmount,
        shortfallAmount: outcome.shortfallAmount,
        newBalance: outcome.newBalance,
        newReconciliationDue: outcome.newReconciliationDue,
        walletStatus: outcome.walletStatus,
        commissionStatus: outcome.bookingCommissionStatus,
        alreadyProcessed: false,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `bookings/${booking.id}`);
  }

  // Stop live GPS sharing immediately when ride ends (non-blocking)
  try {
    await updateDoc(doc(db, 'driverLocations', booking.id), {
      sharingActive: false,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Location doc may not exist if GPS was never enabled
  }

  if (!result.alreadyProcessed) {
    await createNotification({
      userId: booking.passengerId,
      bookingId: booking.id,
      notificationType: 'ride_completed',
      message: 'Your CARwaan ride is completed. Thank you for riding with us!',
    });

    if (driverIdForNotify && result.commissionAmount > 0) {
      if (result.shortfallAmount > 0) {
        await createNotification({
          userId: driverIdForNotify,
          bookingId: booking.id,
          notificationType: 'wallet_reconciliation',
          message: `Ride completed. Commission Rs. ${result.commissionAmount} exceeded your wallet balance (shortfall Rs. ${result.shortfallAmount} flagged for admin reconciliation). New ride requests are paused until recharged.`,
        });
      } else if (result.newBalance <= minThresholdUsed) {
        await createNotification({
          userId: driverIdForNotify,
          bookingId: booking.id,
          notificationType: 'wallet_low',
          message: `Commission Rs. ${result.deductedAmount} deducted. Your CARwaan wallet balance (Rs. ${result.newBalance}) has reached the minimum limit of Rs. ${minThresholdUsed}. Please recharge to receive new ride requests.`,
        });
      } else if (result.newBalance <= minThresholdUsed + warningBufferUsed) {
        await createNotification({
          userId: driverIdForNotify,
          bookingId: booking.id,
          notificationType: 'wallet_low',
          message: `Commission Rs. ${result.deductedAmount} deducted. Remaining wallet balance is Rs. ${result.newBalance} (close to minimum limit Rs. ${minThresholdUsed}).`,
        });
      }
    }
  }

  return result;
}

/**
 * Admin manually credits an offline payment into a driver's prepaid commission
 * wallet. Atomically updates driverWallets and inserts an immutable ledger entry.
 */
export async function adminRechargeDriverWallet(params: {
  driver: Pick<DriverRecord, 'id' | 'fullName'>;
  amount: number;
  method: PayoutMethod;
  reference: string;
  note: string;
  actor: AuditActor;
}): Promise<{ txId: string; previousBalance: number; newBalance: number; walletStatus: DriverWalletRecord['walletStatus'] }> {
  const safeAmount = Math.round(params.amount);
  if (!Number.isFinite(safeAmount) || safeAmount <= 0 || safeAmount > 1_000_000) {
    throw new Error('Enter a valid recharge amount between PKR 1 and PKR 1,000,000.');
  }

  const txId = makeDocId('rech');
  const walletRef = doc(db, 'driverWallets', params.driver.id);
  const txRef = doc(db, 'walletTransactions', txId);
  const configRef = doc(db, 'config', 'platform');
  const nowIso = new Date().toISOString();
  const cleanName = params.driver.fullName.trim().slice(0, 120) || 'Driver';
  const cleanRef = params.reference.trim().slice(0, 120);
  const cleanNote = (params.note.trim() || `Manual recharge received via ${params.method.toUpperCase()}`).slice(0, 400);

  let prevBalance = 0;
  let nextBalance = safeAmount;
  let nextStatus: DriverWalletRecord['walletStatus'] = 'active';
  let minThresholdUsed = DEFAULT_MIN_WALLET_THRESHOLD_PKR;

  try {
    await runTransaction(db, async (trx) => {
      const [walletSnap, configSnap] = await Promise.all([
        trx.get(walletRef),
        trx.get(configRef),
      ]);
      const cfg = configSnap.exists() ? (configSnap.data() as Partial<PlatformSettings>) : null;
      const minThreshold = resolveMinWalletThreshold(cfg);
      minThresholdUsed = minThreshold;

      const existing = walletSnap.exists() ? (walletSnap.data() as DriverWalletRecord) : null;
      prevBalance = existing ? Math.max(0, Math.round(existing.balance)) : 0;
      nextBalance = prevBalance + safeAmount;
      const currentDue = existing ? Math.max(0, Math.round(existing.reconciliationDue || 0)) : 0;
      nextStatus = computeWalletStatus(nextBalance, minThreshold, currentDue);

      trx.set(txRef, {
        txId,
        driverId: params.driver.id,
        driverName: cleanName,
        bookingId: '',
        transactionType: 'ADMIN_RECHARGE',
        amount: safeAmount,
        shortfallAmount: 0,
        commissionRate: 0,
        rideFare: 0,
        previousBalance: prevBalance,
        newBalance: nextBalance,
        adminUid: params.actor.uid,
        adminName: (params.actor.name || 'Admin').trim().slice(0, 120),
        paymentMethod: params.method,
        paymentReference: cleanRef,
        note: cleanNote,
        reconciliationStatus: 'none',
        createdAt: serverTimestamp(),
      });

      if (existing) {
        trx.update(walletRef, {
          driverName: cleanName,
          balance: nextBalance,
          walletStatus: nextStatus,
          totalRecharged: (existing.totalRecharged || 0) + safeAmount,
          totalCommissionDeducted: existing.totalCommissionDeducted || 0,
          reconciliationDue: currentDue,
          transactionCount: (existing.transactionCount || 0) + 1,
          lastTransactionId: txId,
          lastRechargedAt: nowIso,
          updatedAt: serverTimestamp(),
        });
      } else {
        trx.set(walletRef, {
          driverId: params.driver.id,
          driverName: cleanName,
          balance: nextBalance,
          walletStatus: nextStatus,
          totalRecharged: safeAmount,
          totalCommissionDeducted: 0,
          reconciliationDue: 0,
          transactionCount: 1,
          lastTransactionId: txId,
          lastRechargedAt: nowIso,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `driverWallets/${params.driver.id}`);
  }

  await writeAuditLog({
    actor: params.actor,
    action: 'wallet_recharged',
    targetType: 'wallet',
    targetId: params.driver.id,
    previousValue: `balance=PKR ${prevBalance}`,
    newValue: `balance=PKR ${nextBalance} (+${safeAmount} via ${params.method}${cleanRef ? `, ref=${cleanRef}` : ''})`,
    reason: cleanNote,
  });

  await createNotification({
    userId: params.driver.id,
    bookingId: txId,
    notificationType: 'wallet_recharged',
    message:
      nextStatus === 'active'
        ? `Wallet recharged: +Rs. ${safeAmount} (${params.method.toUpperCase()}). New balance: Rs. ${nextBalance}. You are eligible to receive new ride requests.`
        : `Wallet recharged: +Rs. ${safeAmount} (${params.method.toUpperCase()}). New balance: Rs. ${nextBalance}. Minimum required balance is above Rs. ${minThresholdUsed}.`,
  });

  return { txId, previousBalance: prevBalance, newBalance: nextBalance, walletStatus: nextStatus };
}

/**
 * Admin adjustment, refund, or pending shortfall settlement.
 */
export async function adminAdjustDriverWallet(params: {
  driver: Pick<DriverRecord, 'id' | 'fullName'>;
  transactionType: Extract<WalletTransactionType, 'ADMIN_ADJUSTMENT' | 'REFUND'>;
  direction: 'credit' | 'debit';
  amount: number;
  bookingId?: string;
  paymentMethod?: string;
  reference?: string;
  note: string;
  clearReconciliation?: boolean;
  actor: AuditActor;
}): Promise<{ txId: string; previousBalance: number; newBalance: number; walletStatus: DriverWalletRecord['walletStatus'] }> {
  const safeAmount = Math.round(params.amount);
  if (!Number.isFinite(safeAmount) || safeAmount <= 0 || safeAmount > 1_000_000) {
    throw new Error('Enter a valid positive adjustment amount in PKR.');
  }
  const cleanNote = params.note.trim().slice(0, 400);
  if (cleanNote.length < 3) {
    throw new Error('A clear note is required for every wallet adjustment or refund.');
  }

  const txId = makeDocId(params.transactionType === 'REFUND' ? 'ref' : 'adj');
  const walletRef = doc(db, 'driverWallets', params.driver.id);
  const txRef = doc(db, 'walletTransactions', txId);
  const configRef = doc(db, 'config', 'platform');
  const cleanName = params.driver.fullName.trim().slice(0, 120) || 'Driver';
  const cleanBookingId = (params.bookingId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  const cleanRef = (params.reference || '').trim().slice(0, 120);

  let prevBalance = 0;
  let nextBalance = 0;
  let nextStatus: DriverWalletRecord['walletStatus'] = 'active';
  let nextDue = 0;

  try {
    await runTransaction(db, async (trx) => {
      const [walletSnap, configSnap] = await Promise.all([
        trx.get(walletRef),
        trx.get(configRef),
      ]);
      const cfg = configSnap.exists() ? (configSnap.data() as Partial<PlatformSettings>) : null;
      const minThreshold = resolveMinWalletThreshold(cfg);

      const existing = walletSnap.exists() ? (walletSnap.data() as DriverWalletRecord) : null;
      prevBalance = existing ? Math.max(0, Math.round(existing.balance)) : 0;
      const currentDue = existing ? Math.max(0, Math.round(existing.reconciliationDue || 0)) : 0;

      if (params.direction === 'debit' && prevBalance < safeAmount) {
        throw new Error(`Insufficient wallet balance (Rs. ${prevBalance}) to debit Rs. ${safeAmount}.`);
      }

      nextBalance = params.direction === 'credit' ? prevBalance + safeAmount : prevBalance - safeAmount;
      nextDue = params.clearReconciliation ? Math.max(0, currentDue - safeAmount) : currentDue;
      nextStatus = computeWalletStatus(nextBalance, minThreshold, nextDue);

      trx.set(txRef, {
        txId,
        driverId: params.driver.id,
        driverName: cleanName,
        bookingId: cleanBookingId,
        transactionType: params.transactionType,
        amount: safeAmount,
        shortfallAmount: 0,
        commissionRate: 0,
        rideFare: 0,
        previousBalance: prevBalance,
        newBalance: nextBalance,
        adminUid: params.actor.uid,
        adminName: (params.actor.name || 'Admin').trim().slice(0, 120),
        paymentMethod: (params.paymentMethod || '').trim().slice(0, 40),
        paymentReference: cleanRef,
        note: cleanNote,
        reconciliationStatus: params.clearReconciliation && currentDue > 0 ? 'resolved' : 'none',
        createdAt: serverTimestamp(),
      });

      if (existing) {
        trx.update(walletRef, {
          driverName: cleanName,
          balance: nextBalance,
          walletStatus: nextStatus,
          totalRecharged: existing.totalRecharged || 0,
          totalCommissionDeducted: existing.totalCommissionDeducted || 0,
          reconciliationDue: nextDue,
          transactionCount: (existing.transactionCount || 0) + 1,
          lastTransactionId: txId,
          updatedAt: serverTimestamp(),
        });
      } else {
        trx.set(walletRef, {
          driverId: params.driver.id,
          driverName: cleanName,
          balance: nextBalance,
          walletStatus: nextStatus,
          totalRecharged: 0,
          totalCommissionDeducted: 0,
          reconciliationDue: 0,
          transactionCount: 1,
          lastTransactionId: txId,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('Insufficient wallet balance')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `driverWallets/${params.driver.id}`);
  }

  await writeAuditLog({
    actor: params.actor,
    action: params.transactionType === 'REFUND' ? 'wallet_refund' : 'wallet_adjusted',
    targetType: 'wallet',
    targetId: params.driver.id,
    previousValue: `balance=PKR ${prevBalance}`,
    newValue: `balance=PKR ${nextBalance} (${params.direction === 'credit' ? '+' : '-'}${safeAmount}${params.clearReconciliation ? `, recDue=${nextDue}` : ''})`,
    reason: cleanNote,
  });

  await createNotification({
    userId: params.driver.id,
    bookingId: cleanBookingId || txId,
    notificationType: params.transactionType === 'REFUND' ? 'wallet_refund' : 'wallet_adjustment',
    message:
      params.direction === 'credit'
        ? `Wallet ${params.transactionType === 'REFUND' ? 'refund' : 'credit'}: +Rs. ${safeAmount}. New balance: Rs. ${nextBalance}.`
        : `Wallet adjustment: -Rs. ${safeAmount}${params.clearReconciliation ? ' (pending shortfall settled)' : ''}. New balance: Rs. ${nextBalance}.`,
  });

  return { txId, previousBalance: prevBalance, newBalance: nextBalance, walletStatus: nextStatus };
}

// ─── Account Freezing & Restriction History (Admin Only) ────────────────────

export function subscribeAllUsers(onData: (rows: UserProfile[]) => void) {
  const q = query(collection(db, 'users'), limit(150));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs.map((d) => d.data() as UserProfile);
      rows.sort((a, b) => a.fullName.localeCompare(b.fullName));
      onData(rows);
    },
    () => onData([]),
  );
}

export async function adminSetDriverFreeze(params: {
  driver: DriverRecord;
  freeze: boolean;
  reason: string;
  actor: AuditActor;
}): Promise<void> {
  const cleanReason = params.reason.trim().slice(0, 300);
  if (!cleanReason) {
    throw new Error('A reason is required to freeze or unfreeze an account.');
  }
  const nowIso = new Date().toISOString();
  const entry = `[${nowIso.slice(0, 10)}] ${params.freeze ? 'FROZEN' : 'UNFROZEN'} by ${params.actor.name}: ${cleanReason}`.slice(0, 200);
  const nextHistory = [...(params.driver.restrictionHistory ?? []).slice(-19), entry];
  const path = `drivers/${params.driver.id}`;
  try {
    await updateDoc(doc(db, 'drivers', params.driver.id), {
      isFrozen: params.freeze,
      freezeReason: params.freeze ? cleanReason : '',
      frozenByUid: params.freeze ? params.actor.uid : '',
      frozenAt: params.freeze ? nowIso : '',
      restrictionHistory: nextHistory,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  await writeAuditLog({
    actor: params.actor,
    action: params.freeze ? 'driver_frozen' : 'driver_unfrozen',
    targetType: 'driver',
    targetId: params.driver.id,
    previousValue: `isFrozen=${Boolean(params.driver.isFrozen)}`,
    newValue: `isFrozen=${params.freeze}`,
    reason: cleanReason,
  });

  await createNotification({
    userId: params.driver.id,
    bookingId: `drv_${params.driver.id}`.slice(0, 128),
    notificationType: params.freeze ? 'account_frozen' : 'account_unfrozen',
    message: params.freeze
      ? `Your CARwaan driver account has been frozen for new rides. Reason: ${cleanReason}`
      : `Your CARwaan driver account has been restored. Note: ${cleanReason}`,
  });
}

export async function adminSetUserFreeze(params: {
  user: UserProfile;
  freeze: boolean;
  reason: string;
  actor: AuditActor;
}): Promise<void> {
  const cleanReason = params.reason.trim().slice(0, 300);
  if (!cleanReason) {
    throw new Error('A reason is required to freeze or unfreeze an account.');
  }
  const nowIso = new Date().toISOString();
  const entry = `[${nowIso.slice(0, 10)}] ${params.freeze ? 'FROZEN' : 'UNFROZEN'} by ${params.actor.name}: ${cleanReason}`.slice(0, 200);
  const nextHistory = [...(params.user.restrictionHistory ?? []).slice(-19), entry];
  const path = `users/${params.user.uid}`;
  try {
    await updateDoc(doc(db, 'users', params.user.uid), {
      isFrozen: params.freeze,
      freezeReason: params.freeze ? cleanReason : '',
      frozenByUid: params.freeze ? params.actor.uid : '',
      frozenAt: params.freeze ? nowIso : '',
      restrictionHistory: nextHistory,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  await writeAuditLog({
    actor: params.actor,
    action: params.freeze ? 'user_frozen' : 'user_unfrozen',
    targetType: 'user',
    targetId: params.user.uid,
    previousValue: `isFrozen=${Boolean(params.user.isFrozen)}`,
    newValue: `isFrozen=${params.freeze}`,
    reason: cleanReason,
  });

  await createNotification({
    userId: params.user.uid,
    bookingId: `usr_${params.user.uid}`.slice(0, 128),
    notificationType: params.freeze ? 'account_frozen' : 'account_unfrozen',
    message: params.freeze
      ? `Your CARwaan account has been frozen from creating new bookings. Reason: ${cleanReason}`
      : `Your CARwaan account has been restored. Note: ${cleanReason}`,
  });
}

// ─── Group Ride Creation & Invitations ──────────────────────────────────────

export function subscribeUserGroupRides(
  uid: string,
  onData: (rows: GroupRideRecord[]) => void,
) {
  const q = query(
    collection(db, 'groupRides'),
    where('memberUids', 'array-contains', uid),
    limit(40),
  );
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<GroupRideRecord, 'id'>) }));
      rows.sort((a, b) => {
        const at = (a.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
        const bt = (b.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
        return bt - at;
      });
      onData(rows);
    },
    () => onData([]),
  );
}

export async function findGroupRideByCode(groupCodeOrUrl: string): Promise<GroupRideRecord | null> {
  const { extractGroupCodeFromInput } = await import('./groupRideMeta');
  const cleanCode = extractGroupCodeFromInput(groupCodeOrUrl);
  if (!cleanCode) return null;
  try {
    const q = query(
      collection(db, 'groupRides'),
      where('groupCode', '==', cleanCode),
      limit(1),
    );
    const snap = await getDocs(q);
    if (snap.empty) return null;
    const d = snap.docs[0];
    return { id: d.id, ...(d.data() as Omit<GroupRideRecord, 'id'>) };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `groupRides?groupCode=${cleanCode}`);
  }
}

export async function createGroupRide(params: {
  organizerId: string;
  organizerName: string;
  organizerPhone: string;
  routeId: string;
  pickupLocation: string;
  destination: string;
  pickupLat: number;
  pickupLng: number;
  destLat: number;
  destLng: number;
  distanceKm: number;
  scheduledTime: string;
  seatingGroup: SeatingGroup;
  maxSeats: number;
  organizerSeats?: number;
  notes: string;
  estimatedVehicleFare: number;
  vehicleType?: VehicleType;
  rideMode?: 'shared_group' | 'private_vehicle';
  estimatedDurationMin?: number | null;
}): Promise<{ id: string; groupCode: string }> {
  const { encodeGroupNotesWithMeta } = await import('./groupRideMeta');
  const id = makeDocId('grp');
  const groupCode = generateGroupRideCode();
  const safeMaxSeats = Math.max(2, Math.min(8, Math.round(params.maxSeats)));
  const orgSeats = Math.max(1, Math.min(safeMaxSeats, Math.round(params.organizerSeats ?? 1)));
  const encodedNotes = encodeGroupNotesWithMeta(params.notes, {
    vehicleType: params.vehicleType === 'auto_rickshaw' ? 'auto_rickshaw' : 'car',
    rideMode: params.rideMode === 'shared_group' ? 'shared_group' : 'private_vehicle',
    durationMin: params.estimatedDurationMin ?? null,
  });
  const organizerMember: GroupRideMember = {
    uid: params.organizerId,
    name: params.organizerName.trim().slice(0, 120),
    phone: params.organizerPhone.trim().slice(0, 32),
    seats: orgSeats,
    joinedAt: new Date().toISOString(),
    isOrganizer: true,
  };
  try {
    // Strictly matches deployed firestore.rules isValidGroupRide hasOnly keys
    await setDoc(doc(db, 'groupRides', id), {
      groupCode,
      organizerId: params.organizerId,
      organizerName: organizerMember.name,
      organizerPhone: organizerMember.phone,
      routeId: params.routeId,
      pickupLocation: params.pickupLocation.trim().slice(0, 200),
      destination: params.destination.trim().slice(0, 200),
      pickupLat: params.pickupLat,
      pickupLng: params.pickupLng,
      destLat: params.destLat,
      destLng: params.destLng,
      distanceKm: Math.max(0, Math.round(params.distanceKm * 10) / 10),
      scheduledTime: params.scheduledTime.trim().slice(0, 64),
      seatingGroup: params.seatingGroup,
      maxSeats: safeMaxSeats,
      notes: encodedNotes,
      status: 'open' as GroupRideStatus,
      estimatedVehicleFare: Math.max(0, Math.round(params.estimatedVehicleFare)),
      members: [organizerMember],
      memberUids: [params.organizerId],
      bookingId: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `groupRides/${id}`);
  }
  return { id, groupCode };
}

export async function joinGroupRide(params: {
  groupId: string;
  uid: string;
  name: string;
  phone: string;
  seats?: number;
}): Promise<GroupRideRecord> {
  const ref = doc(db, 'groupRides', params.groupId);
  const reqSeats = Math.max(1, Math.min(8, Math.round(params.seats ?? 1)));
  try {
    let updated: GroupRideRecord | null = null;
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists()) {
        throw new Error('Group ride invitation not found.');
      }
      const live = { id: snap.id, ...(snap.data() as Omit<GroupRideRecord, 'id'>) };
      if (live.status !== 'open') {
        throw new Error('This group ride is no longer accepting new members.');
      }
      if (live.memberUids.includes(params.uid)) {
        throw new Error('You have already joined this group ride.');
      }
      const usedSeats = live.members.reduce((sum, m) => sum + Math.max(1, m.seats || 1), 0);
      if (usedSeats + reqSeats > live.maxSeats) {
        throw new Error(`Only ${Math.max(0, live.maxSeats - usedSeats)} seat(s) remain in this group ride.`);
      }
      const newMember: GroupRideMember = {
        uid: params.uid,
        name: params.name.trim().slice(0, 120),
        phone: params.phone.trim().slice(0, 32),
        seats: reqSeats,
        joinedAt: new Date().toISOString(),
        isOrganizer: false,
      };
      const nextMembers = [...live.members, newMember];
      const nextUids = [...live.memberUids, params.uid];
      tx.update(ref, {
        members: nextMembers,
        memberUids: nextUids,
        updatedAt: serverTimestamp(),
      });
      updated = { ...live, members: nextMembers, memberUids: nextUids };
    });

    if (updated && (updated as GroupRideRecord).organizerId !== params.uid) {
      const g = updated as GroupRideRecord;
      void createNotification({
        userId: g.organizerId,
        bookingId: g.bookingId || g.id,
        notificationType: 'group_member_joined',
        message: `${params.name.trim()} joined your group ride ${g.groupCode} (${reqSeats} seat${reqSeats > 1 ? 's' : ''}).`,
      });
    }
    return updated!;
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('already joined') ||
        error.message.includes('no longer accepting') ||
        error.message.includes('seat(s) remain') ||
        error.message.includes('not found'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `groupRides/${params.groupId}`);
  }
}

export async function leaveGroupRide(params: {
  groupId: string;
  uid: string;
  userName: string;
}): Promise<{ organizerId: string; groupCode: string }> {
  const ref = doc(db, 'groupRides', params.groupId);
  let meta = { organizerId: '', groupCode: '' };
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists()) throw new Error('Group ride not found.');
      const live = snap.data() as Omit<GroupRideRecord, 'id'>;
      if (live.organizerId === params.uid) {
        throw new Error('Organizers cannot leave their own group. Cancel the group ride instead.');
      }
      if (live.status === 'confirmed' || live.status === 'cancelled') {
        throw new Error('Cannot leave after the group ride booking is confirmed or cancelled.');
      }
      if (!live.memberUids.includes(params.uid)) {
        throw new Error('You are not a member of this group ride.');
      }
      const nextMembers = live.members.filter((m) => m.uid !== params.uid);
      const nextUids = live.memberUids.filter((u) => u !== params.uid);
      tx.update(ref, {
        members: nextMembers,
        memberUids: nextUids,
        updatedAt: serverTimestamp(),
      });
      meta = { organizerId: live.organizerId, groupCode: live.groupCode };
    });

    if (meta.organizerId) {
      void createNotification({
        userId: meta.organizerId,
        bookingId: params.groupId,
        notificationType: 'group_member_left',
        message: `${params.userName.trim()} left group ride ${meta.groupCode}. Their seat(s) are now available.`,
      });
    }
    return meta;
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.includes('permission-denied') || msg.includes('Missing or insufficient permissions')) {
      throw new Error(
        'SELF_LEAVE_RULES_PENDING: Direct member self-leave requires the pending Firestore security rules update. Please ask the group organizer to remove you for now.',
      );
    }
    if (
      error instanceof Error &&
      (error.message.includes('Organizers cannot') ||
        error.message.includes('Cannot leave') ||
        error.message.includes('not a member') ||
        error.message.includes('not found'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `groupRides/${params.groupId}`);
  }
}

export async function removeGroupRideMember(params: {
  groupId: string;
  targetUid: string;
  targetName?: string;
}): Promise<void> {
  const ref = doc(db, 'groupRides', params.groupId);
  let groupCode = '';
  let bookingId = '';
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists()) throw new Error('Group ride not found.');
      const live = snap.data() as Omit<GroupRideRecord, 'id'>;
      if (live.status === 'confirmed') {
        throw new Error('Cannot remove members after the ride booking is confirmed.');
      }
      if (live.status === 'cancelled') {
        throw new Error('Cannot remove members from a cancelled group ride.');
      }
      if (live.organizerId === params.targetUid) {
        throw new Error('The group organizer cannot be removed.');
      }
      const nextMembers = live.members.filter((m) => m.uid !== params.targetUid);
      const nextUids = live.memberUids.filter((u) => u !== params.targetUid);
      tx.update(ref, {
        members: nextMembers,
        memberUids: nextUids,
        updatedAt: serverTimestamp(),
      });
      groupCode = live.groupCode;
      bookingId = live.bookingId || params.groupId;
    });

    void createNotification({
      userId: params.targetUid,
      bookingId: bookingId || params.groupId,
      notificationType: 'group_member_removed',
      message: `You were removed from group ride ${groupCode} by the organizer.`,
    });
  } catch (error) {
    if (error instanceof Error && (error.message.includes('Cannot') || error.message.includes('organizer cannot'))) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `groupRides/${params.groupId}`);
  }
}

export async function setGroupRideStatus(groupId: string, status: GroupRideStatus): Promise<void> {
  try {
    await updateDoc(doc(db, 'groupRides', groupId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `groupRides/${groupId}`);
  }
}

export async function cancelGroupRide(params: {
  group: GroupRideRecord;
  reason: string;
  linkedBooking?: BookingRecord | null;
}): Promise<{ bookingCancelled: boolean }> {
  const cleanReason = params.reason.trim().slice(0, 200);
  if (!cleanReason) {
    throw new Error('Please provide a cancellation reason.');
  }

  let bookingCancelled = false;
  if (params.linkedBooking && params.linkedBooking.bookingStatus !== 'CANCELLED') {
    await passengerCancelBooking(params.linkedBooking);
    bookingCancelled = true;
  }

  const ref = doc(db, 'groupRides', params.group.id);
  try {
    // Strictly updates only keys allowed by deployed firestore.rules
    await updateDoc(ref, {
      status: 'cancelled' as GroupRideStatus,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `groupRides/${params.group.id}`);
  }

  // Attempt best-effort notification to non-organizer members (note: cross-user group notifications
  // before a booking exists require the pending firestore.rules update; organizer self-notification works today).
  const targetMembers = params.group.members.filter((m) => m.uid !== params.group.organizerId);
  for (const m of targetMembers) {
    void createNotification({
      userId: m.uid,
      bookingId: params.group.bookingId || params.group.id,
      notificationType: 'group_cancelled',
      message: `Group ride ${params.group.groupCode} (${params.group.pickupLocation} → ${params.group.destination}) was cancelled. Reason: ${cleanReason}`,
    });
  }

  return { bookingCancelled };
}

export async function confirmGroupRideBooking(params: {
  group: GroupRideRecord;
  vehicleFare: number;
  pricingConfigVersion?: string;
  fareBreakdownSnapshot?: string;
  autoPublish?: boolean;
  maxCapacity?: number;
  vehicleType?: VehicleType;
}): Promise<{ bookingId: string; status: BookingStatus }> {
  // Atomic pre-check prevents multiple bookings for the same group ride
  const groupRef = doc(db, 'groupRides', params.group.id);
  const liveSnap = await getDoc(groupRef);
  if (!liveSnap.exists()) {
    throw new Error('Group ride no longer exists.');
  }
  const liveGroup = { id: liveSnap.id, ...(liveSnap.data() as Omit<GroupRideRecord, 'id'>) };
  if (liveGroup.status === 'cancelled') {
    throw new Error('Cannot book a cancelled group ride.');
  }
  if (liveGroup.bookingId && liveGroup.status === 'confirmed') {
    throw new Error('A vehicle booking has already been created for this group ride.');
  }

  const totalSeats = liveGroup.members.reduce((sum, m) => sum + Math.max(1, m.seats || 1), 0);
  const safeCap = Math.min(8, Math.max(2, params.maxCapacity ?? 8));
  if (totalSeats > safeCap) {
    throw new Error(`Total passengers (${totalSeats}) exceeds maximum capacity (${safeCap}).`);
  }

  const vehicleNote = params.vehicleType === 'auto_rickshaw' ? 'Auto Rickshaw requested' : 'Car/Family vehicle requested';
  const cleanUserNotes = liveGroup.notes.replace(/\[\[CW:[^\]]+\]\]\s*$/i, '').trim();

  const res = await createBookingRequest({
    passengerId: liveGroup.organizerId,
    passengerName: liveGroup.organizerName,
    passengerPhone: liveGroup.organizerPhone,
    routeId: liveGroup.routeId,
    pickupLocation: liveGroup.pickupLocation,
    destination: liveGroup.destination,
    pickupLat: liveGroup.pickupLat,
    pickupLng: liveGroup.pickupLng,
    destLat: liveGroup.destLat,
    destLng: liveGroup.destLng,
    passengerCount: Math.max(1, Math.min(safeCap, totalSeats)),
    seatingGroup: 'family',
    rideType: 'private',
    scheduledTime: liveGroup.scheduledTime,
    notes: `${cleanUserNotes ? `${cleanUserNotes} · ` : ''}Group ${liveGroup.groupCode} (${liveGroup.members.length} member${liveGroup.members.length > 1 ? 's' : ''}, ${totalSeats} pax · ${vehicleNote})`.slice(0, 500),
    suggestedFare: params.vehicleFare,
    fareType: 'per_vehicle',
    pricingConfigVersion: params.pricingConfigVersion,
    fareBreakdownSnapshot: params.fareBreakdownSnapshot,
    groupRideId: liveGroup.id,
    distanceKm: liveGroup.distanceKm,
    autoPublish: params.autoPublish ?? true,
    maxCapacity: safeCap,
    requestKey: `grp_${liveGroup.id}`,
  });

  await updateDoc(groupRef, {
    status: 'confirmed',
    bookingId: res.bookingId,
    estimatedVehicleFare: Math.max(0, Math.round(params.vehicleFare)),
    updatedAt: serverTimestamp(),
  });

  // Notify joined members (best-effort; full cross-member group notifications depend on pending rules update)
  for (const m of liveGroup.members) {
    if (m.uid === liveGroup.organizerId) continue;
    void createNotification({
      userId: m.uid,
      bookingId: res.bookingId,
      notificationType: 'group_booking_created',
      message: `Group ${liveGroup.groupCode} booking submitted for one reserved vehicle (${totalSeats} pax, est. PKR ${Math.round(params.vehicleFare)}).`,
    });
  }

  return { bookingId: res.bookingId, status: res.status };
}

// ─── Admin-Managed Verified Localities ───────────────────────────────────────
export function subscribeLocalities(
  onData: (rows: CustomLocalityRecord[]) => void,
  onError?: (err: unknown) => void,
): () => void {
  const q = query(collection(db, 'localities'), orderBy('name', 'asc'), limit(300));
  return onSnapshot(
    q,
    (snap) => {
      const rows: CustomLocalityRecord[] = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<CustomLocalityRecord, 'id'>),
      }));
      onData(rows);
    },
    (err) => {
      if (onError) onError(err);
      else handleFirestoreError(err, OperationType.LIST, 'localities');
    },
  );
}

export async function adminSaveLocality(params: {
  id?: string;
  name: string;
  nameUr?: string;
  altNames: string[];
  romanUrduNames?: string[];
  locationType?: CustomLocalityRecord['locationType'];
  address?: string;
  lat: number;
  lng: number;
  city: string;
  tehsil: string;
  district: string;
  zone: 'A' | 'B' | 'C' | 'D' | 'E' | 'custom';
  isActive: boolean;
  isApprox: boolean;
  verificationStatus:
    | 'needs_admin_verification'
    | 'imported_unverified'
    | 'verified_osm'
    | 'verified_google_ref'
    | 'rejected';
  verificationSource: string;
  lastVerifiedDate: string;
  auditNote?: string;
  reason?: string;
  actor?: AuditActor;
  createdByUid: string;
  existing?: CustomLocalityRecord | null;
}): Promise<string> {
  const cleanName = params.name.trim().slice(0, 140);
  if (cleanName.length < 2) throw new Error('Locality name must be at least 2 characters.');
  if (/paradise\s*city/i.test(cleanName)) {
    throw new Error('Paradise City Nowshera is explicitly excluded from CARwaan coverage.');
  }
  if (
    !Number.isFinite(params.lat) ||
    !Number.isFinite(params.lng) ||
    params.lat < -90 ||
    params.lat > 90 ||
    params.lng < -180 ||
    params.lng > 180 ||
    (params.lat === 0 && params.lng === 0)
  ) {
    throw new Error('Please provide valid map coordinates.');
  }

  const isVerified =
    params.verificationStatus === 'verified_osm' ||
    params.verificationStatus === 'verified_google_ref';
  const cleanSource = params.verificationSource.trim().slice(0, 240);
  const cleanDate = params.lastVerifiedDate.trim().slice(0, 32);
  const cleanNote = (params.auditNote || '').trim().slice(0, 400);
  const cleanReason = (params.reason || '').trim().slice(0, 400);

  // Never allow unverified locality corrections to be published automatically
  const safeActive = isVerified ? Boolean(params.isActive) : false;
  if (isVerified && cleanSource.length < 5) {
    throw new Error('A geographic verification source (e.g., OSM node/way ID or field GPS log) is required before publishing.');
  }
  if (isVerified && cleanDate.length < 8) {
    throw new Error('A valid verification date (YYYY-MM-DD) is required before publishing.');
  }

  const slug = cleanName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  const localityId = params.id?.trim() || `cloc_${slug || 'place'}_${Date.now().toString(36)}`;
  const ref = doc(db, 'localities', localityId);

  const altNames = params.altNames
    .map((s) => s.trim().slice(0, 80))
    .filter(Boolean)
    .slice(0, 12);
  const romanUrduNames = (params.romanUrduNames || [])
    .map((s) => s.trim().slice(0, 80))
    .filter(Boolean)
    .slice(0, 12);
  const ALLOWED_LOCATION_TYPES = new Set([
    'city', 'town', 'suburb', 'neighbourhood', 'housing_society', 'colony', 'village',
    'station', 'chowk', 'road', 'market', 'education', 'hospital', 'mosque', 'shop',
    'landmark', 'other',
  ]);
  const cleanLocationType =
    params.locationType && ALLOWED_LOCATION_TYPES.has(params.locationType)
      ? params.locationType
      : undefined;
  const cleanAddress = (params.address || '').trim().slice(0, 200);
  const nextLat = Number(params.lat.toFixed(6));
  const nextLng = Number(params.lng.toFixed(6));

  const optionalFields: Record<string, unknown> = {
    romanUrduNames,
    address: cleanAddress,
  };
  if (cleanLocationType) {
    optionalFields.locationType = cleanLocationType;
  }

  try {
    if (params.existing) {
      await updateDoc(ref, {
        name: cleanName,
        nameUr: (params.nameUr || '').trim().slice(0, 160),
        altNames,
        ...optionalFields,
        lat: nextLat,
        lng: nextLng,
        city: params.city.trim().slice(0, 100),
        tehsil: params.tehsil.trim().slice(0, 100),
        district: params.district.trim().slice(0, 100),
        zone: params.zone,
        isActive: safeActive,
        isApprox: params.isApprox,
        verificationStatus: params.verificationStatus,
        verificationSource: cleanSource,
        lastVerifiedDate: cleanDate,
        auditNote: cleanNote,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        name: cleanName,
        nameUr: (params.nameUr || '').trim().slice(0, 160),
        altNames,
        ...optionalFields,
        lat: nextLat,
        lng: nextLng,
        city: params.city.trim().slice(0, 100),
        tehsil: params.tehsil.trim().slice(0, 100),
        district: params.district.trim().slice(0, 100),
        zone: params.zone,
        isActive: safeActive,
        isApprox: params.isApprox,
        verificationStatus: params.verificationStatus,
        verificationSource: cleanSource,
        lastVerifiedDate: cleanDate,
        auditNote: cleanNote,
        createdByUid: params.createdByUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    if (params.actor) {
      const prevSummary = params.existing
        ? `${params.existing.name} (${params.existing.lat.toFixed(5)}, ${params.existing.lng.toFixed(5)}) · ${params.existing.verificationStatus || 'needs_admin_verification'} · ${params.existing.isActive ? 'live' : 'hidden'}`
        : 'New locality submission';
      const typeTag = cleanLocationType ? ` · ${cleanLocationType}` : '';
      const newSummary = `${cleanName}${typeTag} (${nextLat.toFixed(5)}, ${nextLng.toFixed(5)}) · ${params.verificationStatus} · ${safeActive ? 'live' : 'hidden'}`;
      const action = !params.existing
        ? 'locality_created'
        : params.verificationStatus === 'rejected'
          ? 'locality_rejected'
          : isVerified && safeActive
            ? 'locality_verified_published'
            : 'locality_updated';
      await writeAuditLog({
        actor: params.actor,
        action,
        targetType: 'locality',
        targetId: localityId,
        previousValue: prevSummary,
        newValue: newSummary,
        reason: cleanReason || cleanSource || 'Admin locality verification update',
      });
    }

    return localityId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `localities/${localityId}`);
  }
}

export async function adminDeleteLocality(
  localityId: string,
  meta?: { name?: string; actor?: AuditActor; reason?: string },
): Promise<void> {
  try {
    await deleteDoc(doc(db, 'localities', localityId));
    if (meta?.actor) {
      await writeAuditLog({
        actor: meta.actor,
        action: 'locality_deleted',
        targetType: 'locality',
        targetId: localityId,
        previousValue: meta.name || localityId,
        newValue: 'deleted',
        reason: (meta.reason || 'Deleted unverified manual locality record').slice(0, 400),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `localities/${localityId}`);
  }
}

// ─── Structured Local Places Geography Database (/localPlaces) ──────────────
function sanitizeLocalPlaceId(raw: string): string {
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  return cleaned || `lp_${Date.now().toString(36)}`;
}

function buildValidatedLocalPlacePayload(params: {
  id: string;
  draft: LocalPlaceDraft;
  actor?: AuditActor;
  createdByUid: string;
  existing?: LocalPlaceRecord | null;
}): { payload: Record<string, unknown>; safeActive: boolean; safeStatus: LocalPlaceVerificationStatus } {
  const cleanName = params.draft.name.trim().slice(0, 160);
  if (cleanName.length < 2) {
    throw new Error('Place name must be at least 2 characters.');
  }
  const excl = isExcludedPlaceName(cleanName);
  if (excl.excluded) {
    throw new Error(excl.reason);
  }

  const coordsValid = isValidCoordPair(params.draft.latitude, params.draft.longitude);
  const latitude = coordsValid ? Number((params.draft.latitude as number).toFixed(6)) : null;
  const longitude = coordsValid ? Number((params.draft.longitude as number).toFixed(6)) : null;
  const safeUrl = sanitizeHttpsMapsUrl(params.draft.googleMapsUrl);
  const cleanSource = params.draft.source.trim().slice(0, 300);

  let safeStatus: LocalPlaceVerificationStatus = params.draft.verificationStatus || 'UNVERIFIED';
  if (safeStatus === 'FIELD_VERIFIED' && (!coordsValid || cleanSource.length < 3)) {
    throw new Error('FIELD_VERIFIED places require valid coordinates and a verification source (at least 3 characters).');
  }
  if (safeStatus === 'SOURCE_VERIFIED' && !coordsValid) {
    safeStatus = 'UNVERIFIED';
  }

  // Strictly publish ONLY explicitly approved FIELD_VERIFIED records.
  const safeActive =
    Boolean(params.draft.isActive) &&
    coordsValid &&
    cleanSource.length >= 3 &&
    safeStatus === 'FIELD_VERIFIED';

  const isFieldVerifiedNow = safeStatus === 'FIELD_VERIFIED';
  const verifiedByUid = isFieldVerifiedNow
    ? (params.actor?.uid || params.existing?.verifiedByUid || params.createdByUid).slice(0, 128)
    : params.existing?.verifiedByUid && safeStatus === 'SOURCE_VERIFIED'
      ? params.existing.verifiedByUid.slice(0, 128)
      : '';
  const verifiedByName = isFieldVerifiedNow
    ? (params.actor?.name || params.existing?.verifiedByName || 'Admin').slice(0, 120)
    : '';
  const verifiedAt = isFieldVerifiedNow
    ? (params.existing?.verificationStatus === 'FIELD_VERIFIED' && params.existing.verifiedAt
        ? params.existing.verifiedAt
        : new Date().toISOString()
      ).slice(0, 64)
    : '';

  const payload: Record<string, unknown> = {
    id: params.id,
    name: cleanName,
    aliases: Array.from(new Set(params.draft.aliases.map((s) => s.trim().slice(0, 100)).filter(Boolean))).slice(0, 24),
    urduName: (params.draft.urduName || '').trim().slice(0, 160),
    romanNames: Array.from(new Set(params.draft.romanNames.map((s) => s.trim().slice(0, 100)).filter(Boolean))).slice(0, 24),
    category: params.draft.category || 'neighbourhood',
    city: (params.draft.city || 'Nowshera').trim().slice(0, 100) || 'Nowshera',
    locality: (params.draft.locality || '').trim().slice(0, 140),
    parentLocationId: (params.draft.parentLocationId || '').trim().slice(0, 128),
    phase: (params.draft.phase || '').trim().slice(0, 64),
    block: (params.draft.block || '').trim().slice(0, 64),
    street: (params.draft.street || '').trim().slice(0, 120),
    latitude,
    longitude,
    geometryType:
      coordsValid
        ? params.draft.geometryType === 'polygon_ref'
          ? 'polygon_ref'
          : 'point'
        : 'unknown',
    plusCode: (params.draft.plusCode || '').trim().slice(0, 32),
    googleMapsUrl: safeUrl,
    source: cleanSource,
    verificationStatus: safeStatus,
    confidenceLevel: params.draft.confidenceLevel || (isFieldVerifiedNow ? 'HIGH' : coordsValid ? 'MEDIUM' : 'LOW'),
    notes: (params.draft.notes || '').trim().slice(0, 600),
    isActive: safeActive,
    verifiedByUid,
    verifiedByName,
    verifiedAt,
    createdByUid: params.existing?.createdByUid || params.createdByUid,
  };

  return { payload, safeActive, safeStatus };
}

export function subscribeLocalPlaces(
  onData: (rows: LocalPlaceRecord[]) => void,
  onError?: (err: unknown) => void,
): () => void {
  const q = query(collection(db, 'localPlaces'), orderBy('name', 'asc'), limit(500));
  return onSnapshot(
    q,
    (snap) => {
      const rows: LocalPlaceRecord[] = snap.docs.map((d) => ({
        ...(d.data() as LocalPlaceRecord),
        id: d.id,
      }));
      onData(rows);
    },
    (err) => {
      if (onError) onError(err);
      else handleFirestoreError(err, OperationType.LIST, 'localPlaces');
    },
  );
}

export async function adminSaveLocalPlace(params: {
  id?: string;
  draft: LocalPlaceDraft;
  actor?: AuditActor;
  createdByUid: string;
  existing?: LocalPlaceRecord | null;
  reason?: string;
}): Promise<string> {
  const placeId = sanitizeLocalPlaceId(
    params.existing?.id || params.id || makeLocalPlaceId(params.draft.name),
  );
  const { payload, safeActive, safeStatus } = buildValidatedLocalPlacePayload({
    id: placeId,
    draft: params.draft,
    actor: params.actor,
    createdByUid: params.createdByUid,
    existing: params.existing,
  });

  const ref = doc(db, 'localPlaces', placeId);
  try {
    if (params.existing) {
      await updateDoc(ref, {
        ...payload,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    if (params.actor) {
      await writeAuditLog({
        actor: params.actor,
        action: !params.existing
          ? 'local_place_created'
          : safeStatus === 'FIELD_VERIFIED'
            ? 'local_place_field_verified'
            : 'local_place_updated',
        targetType: 'locality',
        targetId: placeId,
        previousValue: params.existing
          ? `${params.existing.name} · ${params.existing.verificationStatus} (${params.existing.latitude ?? 'null'}, ${params.existing.longitude ?? 'null'})`
          : 'New localPlace record',
        newValue: `${String(payload.name)} · ${safeStatus} · ${safeActive ? 'live' : 'hidden'} (${payload.latitude ?? 'null'}, ${payload.longitude ?? 'null'})`,
        reason: (params.reason || String(payload.source) || 'Admin local place update').slice(0, 400),
      });
    }

    return placeId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `localPlaces/${placeId}`);
  }
}

export async function adminDeleteLocalPlace(
  placeId: string,
  meta?: { name?: string; actor?: AuditActor; reason?: string },
): Promise<void> {
  try {
    await deleteDoc(doc(db, 'localPlaces', placeId));
    if (meta?.actor) {
      await writeAuditLog({
        actor: meta.actor,
        action: 'local_place_deleted',
        targetType: 'locality',
        targetId: placeId,
        previousValue: meta.name || placeId,
        newValue: 'deleted',
        reason: (meta.reason || 'Deleted local place record').slice(0, 400),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `localPlaces/${placeId}`);
  }
}

export interface BatchImportResult {
  created: number;
  updated: number;
  skippedVerified: number;
  skippedExcluded: number;
  failed: number;
  errors: string[];
}

/**
 * Idempotent chunked batch import into /localPlaces.
 * Never deletes existing records and never silently overwrites VERIFIED records unless overwriteVerified is true.
 */
export async function adminBatchImportLocalPlaces(params: {
  items: Array<{ id: string; draft: LocalPlaceDraft }>;
  actor: AuditActor;
  createdByUid: string;
  overwriteVerified?: boolean;
}): Promise<BatchImportResult> {
  const result: BatchImportResult = {
    created: 0,
    updated: 0,
    skippedVerified: 0,
    skippedExcluded: 0,
    failed: 0,
    errors: [],
  };

  // Single bounded snapshot to stay idempotent & protect existing VERIFIED records
  const existingSnap = await getDocs(query(collection(db, 'localPlaces'), limit(500)));
  const existingMap = new Map<string, LocalPlaceRecord>();
  existingSnap.docs.forEach((d) => {
    existingMap.set(d.id, { ...(d.data() as LocalPlaceRecord), id: d.id });
  });

  // Resolve parentLocationId hints inside this batch before writing
  const nameToId = new Map<string, string>();
  existingMap.forEach((rec) => {
    nameToId.set(rec.name.trim().toLowerCase(), rec.id);
  });
  for (const item of params.items) {
    const id = sanitizeLocalPlaceId(item.id || `lp_${slugifyPlaceId(item.draft.name)}`);
    nameToId.set(item.draft.name.trim().toLowerCase(), id);
  }

  const CHUNK_SIZE = 100;
  for (let start = 0; start < params.items.length; start += CHUNK_SIZE) {
    const slice = params.items.slice(start, start + CHUNK_SIZE);
    const batch = writeBatch(db);
    let opsInBatch = 0;
    let chunkCreated = 0;
    let chunkUpdated = 0;

    for (const item of slice) {
      const placeId = sanitizeLocalPlaceId(item.id || makeLocalPlaceId(item.draft.name));
      const excl = isExcludedPlaceName(item.draft.name);
      if (excl.excluded) {
        result.skippedExcluded += 1;
        continue;
      }

      const existing = existingMap.get(placeId) || null;
      if (existing && existing.verificationStatus === 'FIELD_VERIFIED' && !params.overwriteVerified) {
        result.skippedVerified += 1;
        continue;
      }

      // Auto-link parentLocationId only when an unambiguous matching record exists
      const resolvedParentId =
        item.draft.parentLocationId ||
        (item.draft.parentNameHint
          ? nameToId.get(item.draft.parentNameHint.trim().toLowerCase()) || ''
          : '');
      const draftWithParent: LocalPlaceDraft = {
        ...item.draft,
        parentLocationId: resolvedParentId === placeId ? '' : resolvedParentId,
      };

      try {
        const { payload } = buildValidatedLocalPlacePayload({
          id: placeId,
          draft: draftWithParent,
          actor: params.actor,
          createdByUid: params.createdByUid,
          existing,
        });
        const ref = doc(db, 'localPlaces', placeId);
        if (existing) {
          batch.update(ref, { ...payload, updatedAt: serverTimestamp() });
          chunkUpdated += 1;
        } else {
          batch.set(ref, { ...payload, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
          chunkCreated += 1;
        }
        opsInBatch += 1;
      } catch (err) {
        result.failed += 1;
        result.errors.push(`${item.draft.name}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    if (opsInBatch > 0) {
      await batch.commit();
      result.created += chunkCreated;
      result.updated += chunkUpdated;
    }
  }

  try {
    await writeAuditLog({
      actor: params.actor,
      action: 'local_places_batch_import',
      targetType: 'locality',
      targetId: `batch_${Date.now().toString(36)}`,
      previousValue: `items=${params.items.length}`,
      newValue: `created=${result.created}, updated=${result.updated}, skippedVerified=${result.skippedVerified}, skippedExcluded=${result.skippedExcluded}, failed=${result.failed}`,
      reason: 'Admin idempotent batch import into localPlaces database',
    });
  } catch {
    // Non-blocking audit log warning
  }

  return result;
}

