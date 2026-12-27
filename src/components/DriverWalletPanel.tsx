import React from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Info,
  ShieldAlert,
  Wallet,
} from 'lucide-react';
import { formatDateTime } from '../lib/firestoreService';
import {
  DEFAULT_WALLET_PAYMENT_INSTRUCTIONS,
  DEFAULT_WALLET_PAYMENT_INSTRUCTIONS_UR,
  isWalletEligibleForNewRides,
  isWalletNearThreshold,
  resolveCommissionPercent,
  resolveMinWalletThreshold,
  resolveWalletWarningBuffer,
} from '../lib/walletEngine';
import type {
  DriverWalletRecord,
  Language,
  PlatformSettings,
  WalletTransactionRecord,
  WalletTransactionType,
} from '../lib/types';

interface Props {
  wallet: DriverWalletRecord | null;
  transactions: WalletTransactionRecord[];
  platformSettings: PlatformSettings;
  language: Language;
}

const TX_LABELS: Record<WalletTransactionType, { en: string; ur: string }> = {
  ADMIN_RECHARGE: { en: 'Admin Recharge', ur: 'ایڈمن ری چارج' },
  RIDE_COMMISSION_DEDUCTION: { en: 'Ride Commission', ur: 'سواری کمیشن کٹوتی' },
  ADMIN_ADJUSTMENT: { en: 'Admin Adjustment', ur: 'ایڈمن ایڈجسٹمنٹ' },
  REFUND: { en: 'Refund', ur: 'واپسی (ریفنڈ)' },
};

export const DriverWalletPanel: React.FC<Props> = ({
  wallet,
  transactions,
  platformSettings,
  language,
}) => {
  const isUrdu = language === 'ur';
  const minThreshold = resolveMinWalletThreshold(platformSettings);
  const warningBuffer = resolveWalletWarningBuffer(platformSettings);
  const commissionRate = resolveCommissionPercent(platformSettings);

  const balance = wallet?.balance ?? 0;
  const totalRecharged = wallet?.totalRecharged ?? 0;
  const totalDeducted = wallet?.totalCommissionDeducted ?? 0;
  const reconciliationDue = wallet?.reconciliationDue ?? 0;
  const isEligible = isWalletEligibleForNewRides(wallet, minThreshold);
  const isNearLow = isWalletNearThreshold(wallet, minThreshold, warningBuffer);
  const needsReconciliation = reconciliationDue > 0 || wallet?.walletStatus === 'reconciliation_required';

  const instructions =
    (isUrdu
      ? DEFAULT_WALLET_PAYMENT_INSTRUCTIONS_UR
      : platformSettings.walletPaymentInstructions?.trim() || DEFAULT_WALLET_PAYMENT_INSTRUCTIONS);

  const statusLabel = needsReconciliation
    ? isUrdu
      ? 'تصفیہ اور ری چارج درکار'
      : 'Reconciliation & Recharge Required'
    : isEligible
      ? isUrdu
        ? 'فعال (نئی سواریوں کے لیے اہل)'
        : 'Active'
      : isUrdu
        ? 'ری چارج درکار ہے'
        : 'Recharge Required';

  return (
    <div className="space-y-5">
      {/* Separation clarity note */}
      <div className="rounded-2xl bg-[#E7F0EC] border border-[#BBD3C8] px-4 py-3 text-xs text-[#0E4D3A] flex items-start gap-2.5">
        <Info className="w-4 h-4 shrink-0 mt-0.5" />
        <p className="leading-relaxed">
          {isUrdu ? (
            <>
              <strong>یہ آپ کی سواریوں کی کمائی نہیں ہے۔</strong> یہ <strong>CARwaan پیشگی کمیشن والیٹ</strong> ہے
              جس سے ہر مکمل سواری کے بعد <strong>{commissionRate}%</strong> کمیشن خود بخود کاٹا جاتا ہے۔ مسافروں سے
              وصول شدہ کرایہ اور آپ کی آمدنی <strong>سواری آمدنی (Ride Earnings)</strong> ٹیب میں الگ ہے۔
            </>
          ) : (
            <>
              <strong>This is not your ride earnings balance.</strong> This is your{' '}
              <strong>CARwaan Prepaid Commission Wallet</strong>. After each completed ride, CARwaan automatically
              deducts its <strong>{commissionRate}%</strong> commission from this prepaid balance. Cash collected from
              passengers and trip income stay separate in the <strong>Ride Earnings</strong> tab.
            </>
          )}
        </p>
      </div>

      {/* Critical / Low balance warning banners */}
      {!isEligible && (
        <div className="rounded-2xl bg-[#FEF2F2] border border-[#FECACA] px-5 py-4 text-sm text-[#991B1B] flex items-start gap-3">
          <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-bold">
              {needsReconciliation
                ? isUrdu
                  ? `آپ کے CARwaan والیٹ میں PKR ${reconciliationDue} کمیشن تصفیہ باقی ہے۔`
                  : `Your CARwaan wallet has PKR ${reconciliationDue} pending commission reconciliation.`
                : isUrdu
                  ? `آپ کے CARwaan والیٹ کا بیلنس کم از کم حد Rs. ${minThreshold} تک پہنچ گیا ہے۔`
                  : `Your CARwaan wallet balance has reached the minimum limit of Rs. ${minThreshold}. Please recharge your wallet to receive new ride requests.`}
            </p>
            <p className="text-xs leading-relaxed">
              {isUrdu
                ? `موجودہ بیلنس: Rs. ${balance}۔ نئی سواریاں قبول کرنا عارضی طور پر بند ہے، لیکن آپ کی پہلے سے تصدیق شدہ یا جاری سواریاں متاثر نہیں ہوں گی۔`
                : `Current balance: Rs. ${balance}. Eligibility for new ride requests is paused until admin credits your wallet above Rs. ${minThreshold}. Your already-confirmed and active rides are not interrupted.`}
            </p>
          </div>
        </div>
      )}

      {isEligible && isNearLow && (
        <div className="rounded-2xl bg-[#FDF3E3] border border-[#F3D39B] px-5 py-3.5 text-sm text-[#7C4A03] flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-[#C26E08]" />
          <p className="text-xs leading-relaxed">
            {isUrdu ? (
              <>
                <strong>کم بیلنس انتباہ:</strong> آپ کا باقی بیلنس <strong>Rs. {balance}</strong> ہے جو کم از کم حد{' '}
                <strong>Rs. {minThreshold}</strong> کے قریب ہے۔ نئی سواریاں بلا تعطل حاصل کرنے کے لیے جلد ری چارج کروائیں۔
              </>
            ) : (
              <>
                <strong>Low balance warning:</strong> Your remaining wallet balance is <strong>Rs. {balance}</strong>,
                which is close to the minimum threshold of <strong>Rs. {minThreshold}</strong>. Recharge soon to avoid
                pausing new ride requests.
              </>
            )}
          </p>
        </div>
      )}

      {/* Primary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div
          className={`rounded-2xl border p-5 space-y-1.5 ${
            isEligible
              ? 'bg-white border-[#BBD3C8]'
              : 'bg-[#FEF2F2]/60 border-[#FECACA]'
          }`}
        >
          <p className="text-xs text-[#52635B] font-medium">
            {isUrdu ? 'موجودہ پیشگی بیلنس' : 'Current Prepaid Balance'}
          </p>
          <p
            className={`text-3xl font-extrabold font-mono tabular-nums ${
              isEligible ? 'text-[#0E4D3A]' : 'text-[#991B1B]'
            }`}
          >
            Rs. {balance.toLocaleString()}
          </p>
          <p className="text-[11px] font-semibold inline-flex items-center gap-1">
            {isEligible ? (
              <>
                <CheckCircle2 className="w-3.5 h-3.5 text-[#0E4D3A]" />
                <span className="text-[#0E4D3A]">{statusLabel}</span>
              </>
            ) : (
              <>
                <AlertTriangle className="w-3.5 h-3.5 text-[#991B1B]" />
                <span className="text-[#991B1B]">{statusLabel}</span>
              </>
            )}
          </p>
        </div>

        <div className="bg-white border border-[#DCE3DF] rounded-2xl p-5 space-y-1.5">
          <p className="text-xs text-[#52635B] font-medium">
            {isUrdu ? 'کم از کم حد (تھریش ہولڈ)' : 'Minimum Threshold'}
          </p>
          <p className="text-2xl font-bold font-mono tabular-nums text-[#14201B]">
            Rs. {minThreshold.toLocaleString()}
          </p>
          <p className="text-[11px] text-[#52635B]">
            {isUrdu
              ? `کمیشن ریٹ: ${commissionRate}% فی مکمل سواری`
              : `Commission rate: ${commissionRate}% per ride`}
          </p>
        </div>

        <div className="bg-white border border-[#DCE3DF] rounded-2xl p-5 space-y-1.5">
          <p className="text-xs text-[#52635B] font-medium">
            {isUrdu ? 'کل ری چارج رقم' : 'Total Amount Recharged'}
          </p>
          <p className="text-2xl font-bold font-mono tabular-nums text-[#0E4D3A]">
            Rs. {totalRecharged.toLocaleString()}
          </p>
          <p className="text-[11px] text-[#52635B]">
            {isUrdu ? 'ایڈمن سے تصدیق شدہ ڈپازٹس' : 'Verified admin credits'}
          </p>
        </div>

        <div className="bg-white border border-[#DCE3DF] rounded-2xl p-5 space-y-1.5">
          <p className="text-xs text-[#52635B] font-medium">
            {isUrdu ? 'کل کٹوتی شدہ کمیشن' : 'Total Commission Deducted'}
          </p>
          <p className="text-2xl font-bold font-mono tabular-nums text-[#14201B]">
            Rs. {totalDeducted.toLocaleString()}
          </p>
          {reconciliationDue > 0 ? (
            <p className="text-[11px] font-semibold text-[#991B1B] tabular-nums">
              {isUrdu ? `بقیہ تصفیہ: Rs. ${reconciliationDue}` : `Pending shortfall: Rs. ${reconciliationDue}`}
            </p>
          ) : (
            <p className="text-[11px] text-[#52635B]">
              {isUrdu ? `${wallet?.transactionCount ?? 0} لین دین` : `${wallet?.transactionCount ?? 0} ledger entries`}
            </p>
          )}
        </div>
      </div>

      {/* Payment Instructions */}
      <div className="bg-white border border-[#DCE3DF] rounded-2xl p-5 space-y-2">
        <h2 className="text-sm font-bold text-[#14201B] inline-flex items-center gap-2">
          <Wallet className="w-4 h-4 text-[#0E4D3A]" />
          <span>{isUrdu ? 'والیٹ ری چارج کرنے کی ہدایات' : 'How to Recharge Your Wallet'}</span>
        </h2>
        <p className="text-xs text-[#52635B] leading-relaxed">{instructions}</p>
        <p className="text-[11px] text-[#52635B] pt-1">
          {isUrdu
            ? `ادائیگی موصول ہونے کے بعد CARwaan ایڈمن دستی طور پر آپ کا بیلنس اپڈیٹ کرے گا۔ بیلنس Rs. ${minThreshold} سے اوپر آتے ہی نئی سواریاں خودکار طور پر کھل جائیں گی۔`
            : `Once payment is received, CARwaan administration credits your wallet manually. Eligibility for new rides is restored automatically as soon as your balance is above Rs. ${minThreshold} and no shortfall is pending.`}
        </p>
      </div>

      {/* Immutable Transaction History */}
      <div className="bg-white border border-[#DCE3DF] rounded-2xl p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-[#14201B]">
            {isUrdu ? 'والیٹ لین دین کی تاریخ' : 'Wallet Transaction History'}
          </h2>
          <span className="text-[11px] text-[#52635B] font-mono tabular-nums">
            {transactions.length} {isUrdu ? 'اندراجات' : 'entries'}
          </span>
        </div>

        {transactions.length === 0 ? (
          <p className="text-xs text-[#52635B] py-4 text-center">
            {isUrdu
              ? 'ابھی کوئی والیٹ لین دین ریکارڈ نہیں ہوا۔ نئی سواریاں حاصل کرنے کے لیے ایڈمن سے پہلا ری چارج کروائیں۔'
              : 'No wallet transactions yet. Ask CARwaan admin to credit your initial prepaid deposit to begin receiving new ride requests.'}
          </p>
        ) : (
          <div className="divide-y divide-[#DCE3DF]">
            {transactions.map((tx) => {
              const delta = tx.newBalance - tx.previousBalance;
              const isCredit = delta >= 0;
              const label = isUrdu
                ? TX_LABELS[tx.transactionType]?.ur || tx.transactionType
                : TX_LABELS[tx.transactionType]?.en || tx.transactionType;
              return (
                <div
                  key={tx.id}
                  className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1 font-bold ${
                          isCredit ? 'text-[#0E4D3A]' : 'text-[#991B1B]'
                        }`}
                      >
                        {isCredit ? (
                          <ArrowDownLeft className="w-3.5 h-3.5" />
                        ) : (
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        )}
                        {label}
                      </span>
                      {tx.reconciliationStatus === 'pending' && (
                        <span className="text-[10px] font-bold text-[#991B1B] bg-[#FEF2F2] border border-[#FECACA] px-1.5 py-0.5 rounded">
                          {isUrdu
                            ? `تصفیہ باقی: Rs. ${tx.shortfallAmount}`
                            : `Shortfall Rs. ${tx.shortfallAmount}`}
                        </span>
                      )}
                      {tx.bookingId && (
                        <span className="font-mono text-[10px] text-[#52635B]">
                          Ride: {tx.bookingId}
                        </span>
                      )}
                    </div>
                    <p className="text-[#52635B]">
                      {formatDateTime(tx.createdAt)}
                      {tx.paymentMethod ? ` · ${tx.paymentMethod.toUpperCase()}` : ''}
                      {tx.paymentReference ? ` · Ref: ${tx.paymentReference}` : ''}
                      {tx.transactionType === 'RIDE_COMMISSION_DEDUCTION' && tx.rideFare > 0
                        ? ` · ${tx.commissionRate}% of Rs. ${tx.rideFare}`
                        : ''}
                    </p>
                    {tx.note && <p className="text-[#14201B] text-[11px]">{tx.note}</p>}
                  </div>

                  <div className="sm:text-end shrink-0 font-mono tabular-nums space-y-0.5">
                    <p
                      className={`text-sm font-extrabold ${
                        isCredit ? 'text-[#0E4D3A]' : 'text-[#991B1B]'
                      }`}
                    >
                      {isCredit ? '+' : '−'}Rs. {Math.abs(delta).toLocaleString()}
                    </p>
                    <p className="text-[10px] text-[#52635B]">
                      Rs. {tx.previousBalance.toLocaleString()} → Rs. {tx.newBalance.toLocaleString()}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
