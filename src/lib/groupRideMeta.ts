import type { GroupRideRecord, VehicleType } from './types';

export type GroupRideMode = 'shared_group' | 'private_vehicle';

export interface GroupVehicleOption {
  type: VehicleType;
  labelEn: string;
  labelUr: string;
  minPassengers: number;
  maxPassengers: number;
  typicalSeatsEn: string;
  typicalSeatsUr: string;
  descEn: string;
  descUr: string;
  groupEligible: boolean;
  reasonNotEligibleEn?: string;
  reasonNotEligibleUr?: string;
}

/**
 * Matches CARwaan's supported vehicle types (`bike`, `auto_rickshaw`, `car`)
 * from src/lib/types.ts and DriverPortal.tsx.
 * Driver is excluded from passenger seat counts. Max group capacity is 8.
 */
export const GROUP_VEHICLE_OPTIONS: GroupVehicleOption[] = [
  {
    type: 'auto_rickshaw',
    labelEn: 'Auto Rickshaw',
    labelUr: 'آٹو رکشہ',
    minPassengers: 2,
    maxPassengers: 3,
    typicalSeatsEn: '2–3 passengers',
    typicalSeatsUr: '2–3 مسافر',
    descEn: 'Affordable for small local groups across Nowshera streets and markets.',
    descUr: 'نوشہرہ کے چھوٹے گروپس اور بازاروں کے لیے موزوں اور سستا۔',
    groupEligible: true,
  },
  {
    type: 'car',
    labelEn: 'Car / Family Vehicle',
    labelUr: 'کار / فیملی گاڑی',
    minPassengers: 2,
    maxPassengers: 8,
    typicalSeatsEn: '2–4 standard · up to 8 (van/hiace)',
    typicalSeatsUr: '2–4 عام کار · 8 تک (وین/ہائی ایس)',
    descEn: 'Comfortable reserved vehicle for friends, families, or larger groups (up to 8 excl. driver).',
    descUr: 'دوستوں، خاندانوں یا بڑے گروپس (ڈرائیور کے علاوہ 8 تک) کے لیے آرام دہ مخصوص گاڑی۔',
    groupEligible: true,
  },
  {
    type: 'bike',
    labelEn: 'Bike',
    labelUr: 'موٹر سائیکل',
    minPassengers: 1,
    maxPassengers: 1,
    typicalSeatsEn: '1 passenger max',
    typicalSeatsUr: 'زیادہ سے زیادہ 1 مسافر',
    descEn: 'Solo rider only — not eligible for multi-passenger group rides.',
    descUr: 'صرف اکیلے مسافر کے لیے — گروپ سواری کے لیے دستیاب نہیں۔',
    groupEligible: false,
    reasonNotEligibleEn: 'Bikes carry 1 passenger only.',
    reasonNotEligibleUr: 'موٹر سائیکل پر صرف 1 مسافر جا سکتا ہے۔',
  },
];

export const ELIGIBLE_GROUP_VEHICLES = GROUP_VEHICLE_OPTIONS.filter((v) => v.groupEligible);

export function getGroupVehicleOption(type?: string | null): GroupVehicleOption {
  return (
    GROUP_VEHICLE_OPTIONS.find((v) => v.type === type) ||
    GROUP_VEHICLE_OPTIONS.find((v) => v.type === 'car')!
  );
}

export function getMaxSeatsForVehicle(type: VehicleType, platformMaxCap = 8): number {
  const safeCap = Math.min(8, Math.max(2, platformMaxCap));
  const opt = getGroupVehicleOption(type);
  if (!opt.groupEligible) return 1;
  return Math.min(safeCap, opt.maxPassengers);
}

export const GROUP_CANCELLATION_REASONS: Array<{ id: string; en: string; ur: string }> = [
  { id: 'plans_changed', en: 'Travel plans changed', ur: 'سفر کا پروگرام تبدیل ہو گیا' },
  { id: 'not_enough_members', en: 'Not enough members joined', ur: 'مطلوبہ تعداد میں لوگ شامل نہیں ہوئے' },
  { id: 'fare_too_high', en: 'Estimated fare or offers too high', ur: 'متوقع کرایہ یا پیشکشیں زیادہ ہیں' },
  { id: 'time_conflict', en: 'Departure time no longer works', ur: 'روانگی کا وقت اب مناسب نہیں' },
  { id: 'booked_elsewhere', en: 'Found another ride', ur: 'دوسری سواری مل گئی' },
  { id: 'other', en: 'Other reason', ur: 'کوئی اور وجہ' },
];

const META_REGEX = /\[\[CW:([a-z0-9=;.,_-]+)\]\]\s*$/i;

export interface DecodedGroupMeta {
  cleanNotes: string;
  vehicleType: VehicleType;
  rideMode: GroupRideMode;
  durationMin: number | null;
  cancellationReason: string;
}

/**
 * Encodes structured group metadata cleanly inside the existing `notes` string
 * so writes remain 100% compatible with the currently deployed `firestore.rules`
 * strict `hasOnly(...)` schema check (no unauthorized rules deployment needed).
 */
export function encodeGroupNotesWithMeta(
  userNotes: string,
  meta: {
    vehicleType: VehicleType;
    rideMode: GroupRideMode;
    durationMin?: number | null;
  },
): string {
  const stripped = userNotes.replace(META_REGEX, '').trim();
  const safeVeh: VehicleType = meta.vehicleType === 'auto_rickshaw' ? 'auto_rickshaw' : 'car';
  const modeCode = meta.rideMode === 'shared_group' ? 'sh' : 'pv';
  const durPart =
    typeof meta.durationMin === 'number' && Number.isFinite(meta.durationMin) && meta.durationMin > 0
      ? `;d=${Math.round(meta.durationMin)}`
      : '';
  const tag = `[[CW:v=${safeVeh};m=${modeCode}${durPart}]]`;
  const maxUserLen = Math.max(0, 400 - tag.length - 1);
  const clipped = stripped.slice(0, maxUserLen).trim();
  return clipped ? `${clipped} ${tag}` : tag;
}

/**
 * Reads structured metadata from first-class fields if present (future rules),
 * otherwise from the compact tag in `notes`, with safe defaults for legacy groups.
 */
export function decodeGroupMeta(
  group: Pick<GroupRideRecord, 'notes' | 'seatingGroup' | 'maxSeats'> & {
    vehicleType?: VehicleType;
    rideMode?: GroupRideMode;
    cancellationReason?: string;
    estimatedDurationMin?: number;
  },
): DecodedGroupMeta {
  const rawNotes = group.notes || '';
  const match = META_REGEX.exec(rawNotes);
  const cleanNotes = match ? rawNotes.replace(META_REGEX, '').trim() : rawNotes.trim();

  let vehicleType: VehicleType = group.vehicleType === 'auto_rickshaw' || group.vehicleType === 'car'
    ? group.vehicleType
    : group.maxSeats <= 3
      ? 'auto_rickshaw'
      : 'car';
  let rideMode: GroupRideMode =
    group.rideMode === 'shared_group' || group.rideMode === 'private_vehicle'
      ? group.rideMode
      : 'private_vehicle';
  let durationMin: number | null =
    typeof group.estimatedDurationMin === 'number' && group.estimatedDurationMin > 0
      ? Math.round(group.estimatedDurationMin)
      : null;

  if (match && match[1]) {
    const pairs = match[1].split(';');
    for (const pair of pairs) {
      const [k, v] = pair.split('=');
      if (k === 'v' && !group.vehicleType) {
        if (v === 'auto_rickshaw' || v === 'car') vehicleType = v;
      } else if (k === 'm' && !group.rideMode) {
        if (v === 'sh') rideMode = 'shared_group';
        else if (v === 'pv') rideMode = 'private_vehicle';
      } else if (k === 'd' && durationMin === null) {
        const parsed = Number(v);
        if (Number.isFinite(parsed) && parsed > 0 && parsed <= 600) {
          durationMin = Math.round(parsed);
        }
      }
    }
  }

  return {
    cleanNotes,
    vehicleType,
    rideMode,
    durationMin,
    cancellationReason: group.cancellationReason || '',
  };
}

/**
 * Computes seat usage safely for any GroupRideRecord.
 */
export function getGroupSeatStats(group: Pick<GroupRideRecord, 'members' | 'maxSeats'>) {
  const joinedPassengers = (group.members || []).reduce(
    (sum, m) => sum + Math.max(1, Number(m.seats) || 1),
    0,
  );
  const maxSeats = Math.max(2, Math.min(8, Number(group.maxSeats) || 4));
  const remainingSeats = Math.max(0, maxSeats - joinedPassengers);
  return {
    joinedPassengers,
    memberCount: (group.members || []).length,
    maxSeats,
    remainingSeats,
    isFull: remainingSeats === 0,
  };
}

/**
 * Estimates per-person share strictly as an informational estimate (never automatic payment split).
 */
export function estimatePerPersonShare(totalVehicleFare: number, seatCount: number): number {
  const safeTotal = Math.max(0, Math.round(Number(totalVehicleFare) || 0));
  const safeSeats = Math.max(1, Math.round(Number(seatCount) || 1));
  return Math.round(safeTotal / safeSeats);
}

/**
 * Masks phone numbers for non-members/unauthenticated previews to protect personal contact details.
 * Members & organizer inside an authenticated joined group can see their organizer's/co-riders' info.
 */
export function maskPhoneNumber(phone: string): string {
  const clean = (phone || '').trim();
  if (!clean) return '';
  if (clean.length <= 4) return '****';
  return `${clean.slice(0, 4)}-${'•'.repeat(Math.max(3, clean.length - 6))}${clean.slice(-2)}`;
}

/**
 * Extracts a clean CARwaan group code whether the user pastes a full invite URL or raw code.
 */
export function extractGroupCodeFromInput(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  try {
    if (trimmed.includes('?') || /^https?:\/\//i.test(trimmed)) {
      const normalized = /^https?:\/\//i.test(trimmed)
        ? trimmed
        : `https://carwaan.local/${trimmed.startsWith('?') ? trimmed : `?${trimmed}`}`;
      const url = new URL(normalized);
      const fromParam = url.searchParams.get('group');
      if (fromParam) {
        return fromParam.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
      }
    }
  } catch {
    // Fallback to raw code extraction below
  }
  const paramMatch = /[?&]group=([A-Za-z0-9]+)/i.exec(trimmed);
  if (paramMatch?.[1]) {
    return paramMatch[1].toUpperCase();
  }
  return trimmed.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function formatGroupSchedule(scheduledTime: string, isUrdu: boolean): string {
  const clean = (scheduledTime || '').trim();
  if (!clean) {
    return isUrdu ? 'ابھی روانگی' : 'Ride Now';
  }
  const dt = new Date(clean);
  if (Number.isNaN(dt.getTime())) return clean;
  try {
    return dt.toLocaleString(isUrdu ? 'ur-PK' : 'en-PK', {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return clean;
  }
}

export function getGroupStatusMeta(
  status: GroupRideRecord['status'],
  bookingStatus?: string,
  isUrdu = false,
): { label: string; badgeClass: string } {
  if (status === 'cancelled') {
    return {
      label: isUrdu ? 'منسوخ' : 'Cancelled',
      badgeClass:
        'bg-[#FEF2F2] text-[#991B1B] border-[#FECACA] dark:bg-[#2C1414] dark:text-[#FCA5A5] dark:border-[#7F2D2D]',
    };
  }
  if (status === 'confirmed') {
    if (bookingStatus === 'COMPLETED') {
      return {
        label: isUrdu ? 'مکمل' : 'Completed',
        badgeClass:
          'bg-[#E7F0EC] text-[#0E4D3A] border-[#BBD3C8] dark:bg-[#112A22] dark:text-[#6EE7B7] dark:border-[#245A47]',
      };
    }
    if (bookingStatus === 'CANCELLED') {
      return {
        label: isUrdu ? 'بکنگ منسوخ' : 'Booking Cancelled',
        badgeClass:
          'bg-[#FEF2F2] text-[#991B1B] border-[#FECACA] dark:bg-[#2C1414] dark:text-[#FCA5A5] dark:border-[#7F2D2D]',
      };
    }
    if (bookingStatus === 'IN_PROGRESS') {
      return {
        label: isUrdu ? 'جاری ہے' : 'In Progress',
        badgeClass:
          'bg-[#E7F0EC] text-[#0E4D3A] border-[#BBD3C8] dark:bg-[#112A22] dark:text-[#34D399] dark:border-[#245A47]',
      };
    }
    if (bookingStatus === 'CONFIRMED') {
      return {
        label: isUrdu ? 'ڈرائیور تصدیق شدہ' : 'Driver Confirmed',
        badgeClass:
          'bg-[#E7F0EC] text-[#0E4D3A] border-[#0E4D3A]/40 dark:bg-[#0E4D3A] dark:text-white dark:border-[#34D399]',
      };
    }
    return {
      label: isUrdu ? 'ڈرائیور تلاش جاری' : 'Finding Driver',
      badgeClass:
        'bg-[#FDF3E3] text-[#9A5806] border-[#F3D3A1] dark:bg-[#2B2010] dark:text-[#FCD38D] dark:border-[#6B4D1C]',
    };
  }
  if (status === 'closed') {
    return {
      label: isUrdu ? 'شامل ہونا بند' : 'Joining Closed',
      badgeClass:
        'bg-[#FDF3E3] text-[#9A5806] border-[#F3D3A1] dark:bg-[#2B2010] dark:text-[#FCD38D] dark:border-[#6B4D1C]',
    };
  }
  return {
    label: isUrdu ? 'کھلا ہے' : 'Open to Join',
    badgeClass:
      'bg-[#E7F0EC] text-[#0E4D3A] border-[#BBD3C8] dark:bg-[#112A22] dark:text-[#6EE7B7] dark:border-[#245A47]',
  };
}
