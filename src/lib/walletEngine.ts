import type {
  DriverWalletRecord,
  PlatformSettings,
  WalletReconciliationStatus,
  WalletStatus,
} from './types';

export const DEFAULT_MIN_WALLET_THRESHOLD_PKR = 100;
export const DEFAULT_WALLET_WARNING_BUFFER_PKR = 100;
export const DEFAULT_WALLET_PAYMENT_INSTRUCTIONS =
  'Transfer your prepaid commission deposit to CARwaan administration via JazzCash, EasyPaisa, Bank Transfer, or Cash. Share the receipt / reference ID with admin so your wallet can be credited.';

export const DEFAULT_WALLET_PAYMENT_INSTRUCTIONS_UR =
  'اپنا پیشگی کمیشن ڈپازٹ جاز کیش، ایزی پیسہ، بینک ٹرانسفر یا نقد کے ذریعے CARwaan ایڈمن کو جمع کروائیں اور رسید / ریفرنس نمبر شیئر کریں تاکہ آپ کا والیٹ کریڈٹ ہو سکے۔';

export function resolveMinWalletThreshold(settings?: Partial<PlatformSettings> | null): number {
  const raw = settings?.minWalletBalancePkr;
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 && raw <= 10000) {
    return Math.round(raw);
  }
  return DEFAULT_MIN_WALLET_THRESHOLD_PKR;
}

export function resolveWalletWarningBuffer(settings?: Partial<PlatformSettings> | null): number {
  const raw = settings?.walletLowWarningBufferPkr;
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 && raw <= 5000) {
    return Math.round(raw);
  }
  return DEFAULT_WALLET_WARNING_BUFFER_PKR;
}

export function resolveCommissionPercent(settings?: Partial<PlatformSettings> | null): number {
  const raw = settings?.commissionPercent;
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 && raw <= 50) {
    return raw;
  }
  return 10;
}

export function getCommissionTxId(bookingId: string): string {
  return `comm_${bookingId}`;
}

export function calculateRideCommission(eligibleFarePkr: number, commissionPercent: number): number {
  const safeFare = Math.max(0, Number.isFinite(eligibleFarePkr) ? eligibleFarePkr : 0);
  const safeRate = Math.max(0, Math.min(50, Number.isFinite(commissionPercent) ? commissionPercent : 0));
  return Math.round((safeFare * safeRate) / 100);
}

export function computeWalletStatus(
  balance: number,
  minThreshold = DEFAULT_MIN_WALLET_THRESHOLD_PKR,
  reconciliationDue = 0,
): WalletStatus {
  if (reconciliationDue > 0) return 'reconciliation_required';
  if (balance <= minThreshold) return 'recharge_required';
  return 'active';
}

export function isWalletEligibleForNewRides(
  wallet: Pick<DriverWalletRecord, 'balance' | 'walletStatus' | 'reconciliationDue'> | null | undefined,
  minThreshold = DEFAULT_MIN_WALLET_THRESHOLD_PKR,
): boolean {
  if (!wallet) return false;
  return (
    wallet.walletStatus === 'active' &&
    (wallet.reconciliationDue || 0) <= 0 &&
    wallet.balance > minThreshold
  );
}

export function isWalletNearThreshold(
  wallet: Pick<DriverWalletRecord, 'balance' | 'reconciliationDue'> | null | undefined,
  minThreshold = DEFAULT_MIN_WALLET_THRESHOLD_PKR,
  buffer = DEFAULT_WALLET_WARNING_BUFFER_PKR,
): boolean {
  if (!wallet || buffer <= 0) return false;
  if ((wallet.reconciliationDue || 0) > 0) return false;
  return wallet.balance > minThreshold && wallet.balance <= minThreshold + buffer;
}

export interface CommissionDeductionOutcome {
  eligibleFarePkr: number;
  commissionRate: number;
  commissionAmount: number;
  deductedAmount: number;
  shortfallAmount: number;
  previousBalance: number;
  newBalance: number;
  newReconciliationDue: number;
  walletStatus: WalletStatus;
  reconciliationStatus: WalletReconciliationStatus;
  bookingCommissionStatus: 'deducted' | 'reconciliation_required' | 'exempt';
}

/**
 * Pure deterministic calculation for ride-completion commission deduction.
 * Never silently drives the prepaid wallet balance negative: any shortfall is
 * recorded explicitly for admin reconciliation and freezes new-ride eligibility.
 */
export function computeCommissionDeductionOutcome(params: {
  currentBalance: number;
  currentReconciliationDue: number;
  eligibleFarePkr: number;
  commissionPercent: number;
  minThreshold?: number;
}): CommissionDeductionOutcome {
  const minThreshold =
    typeof params.minThreshold === 'number' && Number.isFinite(params.minThreshold)
      ? Math.max(0, Math.round(params.minThreshold))
      : DEFAULT_MIN_WALLET_THRESHOLD_PKR;
  const previousBalance = Math.max(0, Math.round(params.currentBalance || 0));
  const currentDue = Math.max(0, Math.round(params.currentReconciliationDue || 0));
  const eligibleFarePkr = Math.max(0, Math.round(params.eligibleFarePkr || 0));
  const commissionRate = Math.max(0, Math.min(50, params.commissionPercent || 0));
  const commissionAmount = calculateRideCommission(eligibleFarePkr, commissionRate);

  if (commissionAmount <= 0) {
    return {
      eligibleFarePkr,
      commissionRate,
      commissionAmount: 0,
      deductedAmount: 0,
      shortfallAmount: 0,
      previousBalance,
      newBalance: previousBalance,
      newReconciliationDue: currentDue,
      walletStatus: computeWalletStatus(previousBalance, minThreshold, currentDue),
      reconciliationStatus: 'none',
      bookingCommissionStatus: 'exempt',
    };
  }

  if (previousBalance >= commissionAmount) {
    const newBalance = previousBalance - commissionAmount;
    return {
      eligibleFarePkr,
      commissionRate,
      commissionAmount,
      deductedAmount: commissionAmount,
      shortfallAmount: 0,
      previousBalance,
      newBalance,
      newReconciliationDue: currentDue,
      walletStatus: computeWalletStatus(newBalance, minThreshold, currentDue),
      reconciliationStatus: 'none',
      bookingCommissionStatus: 'deducted',
    };
  }

  const deductedAmount = previousBalance;
  const shortfallAmount = commissionAmount - deductedAmount;
  const newBalance = 0;
  const newReconciliationDue = currentDue + shortfallAmount;

  return {
    eligibleFarePkr,
    commissionRate,
    commissionAmount,
    deductedAmount,
    shortfallAmount,
    previousBalance,
    newBalance,
    newReconciliationDue,
    walletStatus: 'reconciliation_required',
    reconciliationStatus: 'pending',
    bookingCommissionStatus: 'reconciliation_required',
  };
}
