export type UserRole = 'passenger' | 'driver' | 'admin';
export type Language = 'en' | 'ur';
export type RideType = 'shared' | 'private' | 'scheduled';
export type SeatingGroup = 'women' | 'men' | 'family';
export type VehicleType = 'bike' | 'car' | 'auto_rickshaw';
export type DriverApprovalStatus = 'pending' | 'approved' | 'rejected';
export type FareAcceptanceStatus = 'pending' | 'awaiting_passenger' | 'accepted' | 'rejected';

export type BookingStatus =
  | 'NEW'
  | 'COLLECTING_DETAILS'
  | 'PENDING_ADMIN_APPROVAL'
  | 'LOOKING_FOR_DRIVERS'
  | 'APPROVED'
  | 'WAITING_FOR_DRIVER'
  | 'WAITING_FOR_CUSTOMER_FARE_ACCEPTANCE'
  | 'CONFIRMED'
  | 'IN_PROGRESS'
  | 'COMPLETED'
  | 'REJECTED'
  | 'CANCELLED'
  | 'ERROR_REQUIRES_ADMIN';

export interface UserProfile {
  uid: string;
  fullName: string;
  role: UserRole;
  language: Language;
  isFrozen?: boolean;
  freezeReason?: string;
  frozenByUid?: string;
  frozenAt?: string;
  restrictionHistory?: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserPrivateContact {
  uid: string;
  phone: string;
  email: string;
  phoneVerified?: boolean;
  verifiedPhone?: string;
  updatedAt?: unknown;
}

export interface DriverRecord {
  id: string;
  profileId: string;
  fullName: string;
  phone: string;
  cnic?: string;
  dateOfBirth?: string;
  cnicVerified?: boolean;
  vehicleType: VehicleType;
  vehicleRegistration: string;
  vehicleCapacity: number;
  seatingNotes: string;
  approvalStatus: DriverApprovalStatus;
  isActive: boolean;
  isFrozen?: boolean;
  freezeReason?: string;
  frozenByUid?: string;
  frozenAt?: string;
  restrictionHistory?: string[];
  phoneVerified?: boolean;
  verifiedPhone?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface RouteRecord {
  id: string;
  routeName: string;
  pickupArea: string;
  destinationArea: string;
  pickupLat: number;
  pickupLng: number;
  destLat: number;
  destLng: number;
  distanceKm: number;
  isActive: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type FareVehicleType = 'any' | VehicleType;

export interface FareRuleRecord {
  id: string;
  routeId: string;
  vehicleType?: FareVehicleType;
  rideType: RideType;
  baseFare: number;
  perPassengerFare: number;
  isActive: boolean;
  notes: string;
  updatedAt?: unknown;
}

export interface FareHistoryRecord {
  id: string;
  fareRuleId: string;
  routeId: string;
  vehicleType: FareVehicleType;
  rideType: RideType;
  previousBaseFare: number;
  newBaseFare: number;
  previousPerPassengerFare: number;
  newPerPassengerFare: number;
  previousIsActive: boolean;
  newIsActive: boolean;
  reason: string;
  changedByUid: string;
  changedByName: string;
  changedByRole: 'admin' | 'dispatcher';
  createdAt?: unknown;
}

export interface BookingRecord {
  id: string;
  passengerId: string;
  passengerName: string;
  passengerPhone: string;
  driverId: string;
  assignedDriverName: string;
  assignedVehicleReg: string;
  assignedVehicleType: string;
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
  finalFare: number;
  fareAcceptanceStatus: FareAcceptanceStatus;
  bookingStatus: BookingStatus;
  requestKey: string;
  aiSummary: string;
  adminNote: string;
  driverDecisionNote: string;
  paymentStatus?: 'unpaid' | 'paid';
  paymentMethod?: PayoutMethod;
  paidAmount?: number;
  paidAt?: string;
  fareOverrideReason?: string;
  fareRuleId?: string;
  distanceKm?: number;
  fareType?: FareType;
  pricingConfigVersion?: string;
  fareBreakdownSnapshot?: string;
  groupRideId?: string;
  commissionStatus?: 'pending' | 'deducted' | 'reconciliation_required' | 'exempt';
  commissionAmount?: number;
  commissionRate?: number;
  commissionTxId?: string;
  commissionDeductedAt?: string;
  startedAt?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface RideOfferRecord {
  id: string;
  bookingId: string;
  driverId: string;
  driverName: string;
  vehicleType: string;
  vehicleReg: string;
  vehicleCapacity: number;
  offeredFare: number;
  isProposedFare: boolean;
  note: string;
  status: 'pending' | 'accepted' | 'declined' | 'withdrawn';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ChatMessageRecord {
  id: string;
  bookingId: string;
  senderId: string;
  senderName: string;
  senderRole: UserRole;
  message: string;
  readByPassenger: boolean;
  readByDriver: boolean;
  createdAt?: unknown;
}

export interface DriverLocationRecord {
  bookingId: string;
  driverId: string;
  latitude: number;
  longitude: number;
  accuracy: number;
  sharingActive: boolean;
  updatedAt?: unknown;
}

export interface PassengerLocationRecord {
  bookingId: string;
  passengerId: string;
  latitude: number;
  longitude: number;
  accuracy: number;
  sharingActive: boolean;
  updatedAt?: unknown;
}

export interface NotificationRecord {
  id: string;
  userId: string;
  bookingId: string;
  notificationType: string;
  message: string;
  isRead: boolean;
  createdAt?: unknown;
}

export interface ExtractedBookingDraft {
  pickupLocation?: string;
  destination?: string;
  passengerCount?: number;
  seatingGroup?: SeatingGroup;
  rideType?: RideType;
  scheduledTime?: string;
  notes?: string;
  language?: Language;
  summary?: string;
}

export interface AiChatResponse {
  reply: string;
  provider: 'groq' | 'gemini' | 'fallback';
  extracted: ExtractedBookingDraft;
  missingFields: string[];
  fallbackNotice?: string;
}

export type DriverReportCategory =
  | 'late_arrival'
  | 'fare_issue'
  | 'unsafe_driving'
  | 'seating_violation'
  | 'misconduct'
  | 'other';

export type DriverReportStatus = 'open' | 'reviewing' | 'resolved' | 'dismissed';

export interface DriverRatingRecord {
  id: string;
  bookingId: string;
  driverId: string;
  driverName: string;
  passengerId: string;
  passengerName: string;
  rating: number;
  comment: string;
  createdAt?: unknown;
}

export interface DriverReportRecord {
  id: string;
  bookingId: string;
  driverId: string;
  driverName: string;
  passengerId: string;
  passengerName: string;
  category: DriverReportCategory;
  details: string;
  status: DriverReportStatus;
  adminNote: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type PayoutMethod = 'cash' | 'bank' | 'easypaisa' | 'jazzcash';
export type FareRoundingMode = 'nearest_5' | 'nearest_10' | 'exact';
export type GroupPricingMode = 'multiplier' | 'fixed';
export type PrivatePricingMode = 'base_per_km' | 'multiplier' | 'fixed';
export type FareType = 'per_passenger' | 'per_vehicle';

export interface PlatformSettings {
  commissionPercent: number;
  autoApprovalEnabled: boolean;
  driverResponseTimeoutMinutes: number;
  currency: 'PKR';
  maxPassengerCapacity?: number;
  minFarePkr?: number;
  minDistanceKm?: number;
  perKmRatePkr?: number;
  roundingMode?: FareRoundingMode;
  privatePricingMode?: PrivatePricingMode;
  privateBaseFarePkr?: number;
  privateMinDistanceKm?: number;
  privatePerKmRatePkr?: number;
  privateMinFarePkr?: number;
  privateRoundingMode?: FareRoundingMode;
  privateFareMultiplier?: number;
  privateFixedFarePkr?: number;
  maxOfferDeviationPercent?: number;
  pricingConfigVersion?: string;
  groupPricingMode?: GroupPricingMode;
  groupFareMultiplier?: number;
  groupFixedFarePkr?: number;
  groupFixedPerKmPkr?: number;
  discountPercent?: number;
  discountLabel?: string;
  fuelCostPerKmPkr?: number;
  minWalletBalancePkr?: number;
  walletLowWarningBufferPkr?: number;
  walletPaymentInstructions?: string;
  updatedAt?: unknown;
}

export interface DriverPayoutRecord {
  id: string;
  driverId: string;
  driverName: string;
  amount: number;
  method: PayoutMethod;
  reference: string;
  note: string;
  recordedByUid: string;
  recordedByName?: string;
  settlementId?: string;
  settlementDate?: string;
  grossAmount?: number;
  commissionAmount?: number;
  cashCollectedAmount?: number;
  onlinePaidAmount?: number;
  netAmount?: number;
  createdAt?: unknown;
}

export interface DispatcherRecord {
  uid: string;
  email: string;
  fullName: string;
  isActive: boolean;
  canApproveBookings: boolean;
  canManageFares: boolean;
  canSettleFinances: boolean;
  grantedByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type AuditTargetType =
  | 'booking'
  | 'driver'
  | 'user'
  | 'group_ride'
  | 'fare_rule'
  | 'settlement'
  | 'wallet'
  | 'dispatcher'
  | 'settings'
  | 'locality';

export interface AuditLogRecord {
  id: string;
  actorUid: string;
  actorName: string;
  actorRole: 'admin' | 'dispatcher' | 'system';
  action: string;
  targetType: AuditTargetType;
  targetId: string;
  previousValue: string;
  newValue: string;
  reason: string;
  createdAt?: unknown;
}

export type WalletStatus = 'active' | 'recharge_required' | 'reconciliation_required';

export type WalletTransactionType =
  | 'ADMIN_RECHARGE'
  | 'RIDE_COMMISSION_DEDUCTION'
  | 'ADMIN_ADJUSTMENT'
  | 'REFUND';

export type WalletReconciliationStatus = 'none' | 'pending' | 'resolved';

export interface DriverWalletRecord {
  driverId: string;
  driverName: string;
  balance: number;
  walletStatus: WalletStatus;
  totalRecharged: number;
  totalCommissionDeducted: number;
  reconciliationDue: number;
  transactionCount: number;
  lastTransactionId: string;
  lastRechargedAt?: string;
  lastDeductionAt?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface WalletTransactionRecord {
  id: string;
  txId: string;
  driverId: string;
  driverName: string;
  bookingId: string;
  transactionType: WalletTransactionType;
  amount: number;
  shortfallAmount: number;
  commissionRate: number;
  rideFare: number;
  previousBalance: number;
  newBalance: number;
  adminUid: string;
  adminName: string;
  paymentMethod: string;
  paymentReference: string;
  note: string;
  reconciliationStatus: WalletReconciliationStatus;
  createdAt?: unknown;
}

export type GroupRideStatus = 'open' | 'closed' | 'confirmed' | 'cancelled';

export interface GroupRideMember {
  uid: string;
  name: string;
  phone: string;
  seats: number;
  joinedAt: string;
  isOrganizer: boolean;
}

export interface GroupRideRecord {
  id: string;
  groupCode: string;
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
  notes: string;
  status: GroupRideStatus;
  estimatedVehicleFare: number;
  members: GroupRideMember[];
  memberUids: string[];
  bookingId?: string;
  vehicleType?: VehicleType;
  rideMode?: 'shared_group' | 'private_vehicle';
  estimatedDurationMin?: number;
  cancellationReason?: string;
  cancelledByUid?: string;
  cancelledAt?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CustomLocalityRecord {
  id: string;
  name: string;
  nameUr: string;
  altNames: string[];
  romanUrduNames?: string[];
  locationType?:
    | 'city'
    | 'town'
    | 'suburb'
    | 'neighbourhood'
    | 'housing_society'
    | 'colony'
    | 'village'
    | 'station'
    | 'chowk'
    | 'road'
    | 'market'
    | 'education'
    | 'hospital'
    | 'mosque'
    | 'shop'
    | 'landmark'
    | 'other';
  address?: string;
  lat: number;
  lng: number;
  city: string;
  tehsil: string;
  district: string;
  zone: 'A' | 'B' | 'C' | 'D' | 'E' | 'custom';
  isActive: boolean;
  isApprox: boolean;
  verificationStatus?: 'needs_admin_verification' | 'imported_unverified' | 'verified_osm' | 'verified_google_ref' | 'rejected';
  verificationSource?: string;
  lastVerifiedDate?: string;
  auditNote?: string;
  createdByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

