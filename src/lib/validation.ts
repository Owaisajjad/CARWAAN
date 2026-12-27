/**
 * Pure validation helpers for CARwaan driver verification (CNIC, DOB 18+)
 * and group ride invite codes.
 */

export function formatPakistaniCnic(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 13);
  if (digits.length <= 5) return digits;
  if (digits.length <= 12) return `${digits.slice(0, 5)}-${digits.slice(5)}`;
  return `${digits.slice(0, 5)}-${digits.slice(5, 12)}-${digits.slice(12)}`;
}

export function isValidPakistaniCnic(value: string): boolean {
  const formatted = formatPakistaniCnic(value);
  return /^\d{5}-\d{7}-\d{1}$/.test(formatted);
}

export function calculateAgeYears(dateOfBirth: string, now: Date = new Date()): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateOfBirth.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1920 || month < 1 || month > 12 || day < 1 || day > 31) return null;

  const dob = new Date(Date.UTC(year, month - 1, day));
  if (
    dob.getUTCFullYear() !== year ||
    dob.getUTCMonth() !== month - 1 ||
    dob.getUTCDate() !== day
  ) {
    return null;
  }

  const todayYear = now.getUTCFullYear();
  const todayMonth = now.getUTCMonth() + 1;
  const todayDay = now.getUTCDate();
  if (dob.getTime() > now.getTime()) return -1;

  let age = todayYear - year;
  if (todayMonth < month || (todayMonth === month && todayDay < day)) {
    age -= 1;
  }
  return age;
}

export function isAtLeastAge18(dateOfBirth: string, now: Date = new Date()): boolean {
  const age = calculateAgeYears(dateOfBirth, now);
  return age !== null && age >= 18 && age <= 100;
}

export function generateGroupRideCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = 'CW';
  for (let i = 0; i < 6; i += 1) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

export function buildGroupInviteUrl(groupCode: string): string {
  const clean = groupCode.trim().toUpperCase();
  if (typeof window === 'undefined') return `?group=${clean}`;
  return `${window.location.origin}${window.location.pathname}?group=${encodeURIComponent(clean)}`;
}

export function buildWhatsAppShareUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}
