import type { BookingRecord, BookingStatus } from './types';

/**
 * Authoritative progression rank for CARwaan booking statuses.
 * Used to guarantee monotonic forward progression and prevent stale cached
 * snapshots or out-of-order updates from reverting an active/terminal ride.
 */
export const STATUS_PROGRESSION_RANK: Record<BookingStatus, number> = {
  NEW: 0,
  COLLECTING_DETAILS: 1,
  PENDING_ADMIN_APPROVAL: 2,
  ERROR_REQUIRES_ADMIN: 2,
  LOOKING_FOR_DRIVERS: 3,
  APPROVED: 3,
  WAITING_FOR_DRIVER: 4,
  WAITING_FOR_CUSTOMER_FARE_ACCEPTANCE: 5,
  CONFIRMED: 6,
  IN_PROGRESS: 7,
  COMPLETED: 8,
  CANCELLED: 8,
  REJECTED: 8,
};

export const TERMINAL_BOOKING_STATUSES: ReadonlySet<BookingStatus> = new Set<BookingStatus>([
  'COMPLETED',
  'CANCELLED',
  'REJECTED',
]);

/**
 * Explicit allowed forward transitions for bookingStatus.
 * Once a booking reaches IN_PROGRESS, it may ONLY transition to COMPLETED.
 * Once a booking reaches COMPLETED, CANCELLED, or REJECTED, it is immutable.
 */
export const ALLOWED_STATUS_TRANSITIONS: Record<BookingStatus, ReadonlySet<BookingStatus>> = {
  NEW: new Set<BookingStatus>([
    'COLLECTING_DETAILS',
    'PENDING_ADMIN_APPROVAL',
    'LOOKING_FOR_DRIVERS',
    'APPROVED',
    'REJECTED',
    'CANCELLED',
    'ERROR_REQUIRES_ADMIN',
  ]),
  COLLECTING_DETAILS: new Set<BookingStatus>([
    'PENDING_ADMIN_APPROVAL',
    'LOOKING_FOR_DRIVERS',
    'APPROVED',
    'REJECTED',
    'CANCELLED',
    'ERROR_REQUIRES_ADMIN',
  ]),
  PENDING_ADMIN_APPROVAL: new Set<BookingStatus>([
    'COLLECTING_DETAILS',
    'LOOKING_FOR_DRIVERS',
    'APPROVED',
    'WAITING_FOR_DRIVER',
    'REJECTED',
    'CANCELLED',
    'ERROR_REQUIRES_ADMIN',
  ]),
  ERROR_REQUIRES_ADMIN: new Set<BookingStatus>([
    'COLLECTING_DETAILS',
    'PENDING_ADMIN_APPROVAL',
    'LOOKING_FOR_DRIVERS',
    'APPROVED',
    'WAITING_FOR_DRIVER',
    'REJECTED',
    'CANCELLED',
  ]),
  LOOKING_FOR_DRIVERS: new Set<BookingStatus>([
    'APPROVED',
    'WAITING_FOR_DRIVER',
    'WAITING_FOR_CUSTOMER_FARE_ACCEPTANCE',
    'CONFIRMED',
    'REJECTED',
    'CANCELLED',
    'ERROR_REQUIRES_ADMIN',
  ]),
  APPROVED: new Set<BookingStatus>([
    'LOOKING_FOR_DRIVERS',
    'WAITING_FOR_DRIVER',
    'WAITING_FOR_CUSTOMER_FARE_ACCEPTANCE',
    'CONFIRMED',
    'REJECTED',
    'CANCELLED',
    'ERROR_REQUIRES_ADMIN',
  ]),
  WAITING_FOR_DRIVER: new Set<BookingStatus>([
    'LOOKING_FOR_DRIVERS',
    'APPROVED',
    'WAITING_FOR_CUSTOMER_FARE_ACCEPTANCE',
    'CONFIRMED',
    'REJECTED',
    'CANCELLED',
    'ERROR_REQUIRES_ADMIN',
  ]),
  WAITING_FOR_CUSTOMER_FARE_ACCEPTANCE: new Set<BookingStatus>([
    'LOOKING_FOR_DRIVERS',
    'APPROVED',
    'CONFIRMED',
    'REJECTED',
    'CANCELLED',
    'ERROR_REQUIRES_ADMIN',
  ]),
  CONFIRMED: new Set<BookingStatus>([
    'IN_PROGRESS',
    'CANCELLED',
  ]),
  IN_PROGRESS: new Set<BookingStatus>([
    'COMPLETED',
  ]),
  COMPLETED: new Set<BookingStatus>([]),
  CANCELLED: new Set<BookingStatus>([]),
  REJECTED: new Set<BookingStatus>([]),
};

export function isAllowedStatusTransition(
  from: BookingStatus,
  to: BookingStatus,
): boolean {
  if (from === to) return true;
  const allowed = ALLOWED_STATUS_TRANSITIONS[from];
  return Boolean(allowed && allowed.has(to));
}

function getTsMillis(ts: unknown): number {
  if (!ts) return 0;
  if (
    typeof ts === 'object' &&
    ts !== null &&
    'toMillis' in ts &&
    typeof (ts as { toMillis: () => number }).toMillis === 'function'
  ) {
    return (ts as { toMillis: () => number }).toMillis();
  }
  if (typeof ts === 'number') return ts;
  if (typeof ts === 'string') return Date.parse(ts) || 0;
  return 0;
}

/**
 * Prevents stale cached/out-of-order Firestore snapshots from reverting a
 * server-confirmed booking status backward (e.g., IN_PROGRESS -> CONFIRMED,
 * or COMPLETED/CANCELLED/REJECTED -> active).
 *
 * Returns the authoritative record to store in memory.
 */
export function selectAuthoritativeBookingSnapshot(
  prevConfirmed: BookingRecord | undefined,
  incoming: BookingRecord,
  meta: { fromCache: boolean; hasPendingWrites: boolean },
): BookingRecord {
  if (!prevConfirmed) return incoming;

  const prevStatus = prevConfirmed.bookingStatus;
  const nextStatus = incoming.bookingStatus;

  // Never let a stale cached or pending snapshot revert a terminal status
  if (TERMINAL_BOOKING_STATUSES.has(prevStatus) && prevStatus !== nextStatus) {
    return prevConfirmed;
  }

  // Never let an older snapshot revert IN_PROGRESS backward to CONFIRMED or earlier
  if (prevStatus === 'IN_PROGRESS' && nextStatus !== 'IN_PROGRESS' && nextStatus !== 'COMPLETED') {
    return prevConfirmed;
  }

  // If incoming snapshot is from cache or has an older server updatedAt timestamp
  // while having a strictly lower progression rank, keep the newer server-confirmed record.
  const prevMs = getTsMillis(prevConfirmed.updatedAt);
  const nextMs = getTsMillis(incoming.updatedAt);
  const prevRank = STATUS_PROGRESSION_RANK[prevStatus] ?? 0;
  const nextRank = STATUS_PROGRESSION_RANK[nextStatus] ?? 0;

  if (nextRank < prevRank && (meta.fromCache || meta.hasPendingWrites || (prevMs > 0 && nextMs > 0 && nextMs < prevMs))) {
    return prevConfirmed;
  }

  // Preserve startedAt if already recorded and an older partial snapshot omits it
  if (prevConfirmed.startedAt && !incoming.startedAt && nextStatus === 'IN_PROGRESS') {
    return { ...incoming, startedAt: prevConfirmed.startedAt };
  }

  return incoming;
}
