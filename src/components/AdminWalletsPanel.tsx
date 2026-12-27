import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  PlusCircle,
  RefreshCw,
  Search,
  ShieldAlert,
  Wallet,
  X,
} from 'lucide-react';
import {
  adminAdjustDriverWallet,
  adminRechargeDriverWallet,
  formatDateTime,
  type AuditActor,
} from '../lib/firestoreService';
import { formatUserFriendlyError } from '../lib/firebase';
import {
  computeWalletStatus,
  isWalletEligibleForNewRides,
  resolveCommissionPercent,
  resolveMinWalletThreshold,
} from '../lib/walletEngine';
import type {
  BookingRecord,
  DriverRecord,
  DriverWalletRecord,
  PayoutMethod,
  PlatformSettings,
  WalletTransactionRecord,
  WalletTransactionType,
} from '../lib/types';

interface Props {
  drivers: DriverRecord[];
  wallets: DriverWalletRecord[];
  transactions: WalletTransactionRecord[];
  bookings: BookingRecord[];
  platformSettings: PlatformSettings;
  actor: AuditActor;
  isUrdu?: boolean;
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
  initialDriverId?: string;
}

type WalletFilter = 'all' | 'active' | 'recharge_required' | 'reconciliation_required';
type TxFilter = 'all' | WalletTransactionType;

const TX_TYPE_LABELS: Record<WalletTransactionType, string> = {
  ADMIN_RECHARGE: 'Recharge',
  RIDE_COMMISSION_DEDUCTION: 'Commission',
  ADMIN_ADJUSTMENT: 'Adjustment',
  REFUND: 'Refund',
};

export const AdminWalletsPanel: React.FC<Props> = ({
  drivers,
  wallets,
  transactions,
  bookings,
  platformSettings,
  actor,
  isUrdu = false,
  onSuccess,
  onError,
  initialDriverId = '',
}) => {
  const minThreshold = resolveMinWalletThreshold(platformSettings);
  const commissionRate = resolveCommissionPercent(platformSettings);

  const [searchQuery, setSearchQuery] = useState(initialDriverId);
  const [statusFilter, setStatusFilter] = useState<WalletFilter>('all');
  const [txFilter, setTxFilter] = useState<TxFilter>('all');
  const [txDriverFilter, setTxDriverFilter] = useState<string>(initialDriverId);

  // Recharge modal
  const [rechargeDriver, setRechargeDriver] = useState<DriverRecord | null>(null);
  const [rechargeAmount, setRechargeAmount] = useState('1000');
  const [rechargeMethod, setRechargeMethod] = useState<PayoutMethod>('easypaisa');
  const [rechargeRef, setRechargeRef] = useState('');
  const [rechargeNote, setRechargeNote] = useState('');
  const [savingRecharge, setSavingRecharge] = useState(false);

  // Adjust / Refund / Reconcile modal
  const [adjustDriver, setAdjustDriver] = useState<DriverRecord | null>(null);
  const [adjustType, setAdjustType] = useState<'ADMIN_ADJUSTMENT' | 'REFUND'>('ADMIN_ADJUSTMENT');
  const [adjustDirection, setAdjustDirection] = useState<'credit' | 'debit'>('debit');
  const [adjustAmount, setAdjustAmount] = useState('');
  const [adjustBookingId, setAdjustBookingId] = useState('');
  const [adjustRef, setAdjustRef] = useState('');
  const [adjustNote, setAdjustNote] = useState('');
  const [clearReconciliation, setClearReconciliation] = useState(false);
  const [savingAdjust, setSavingAdjust] = useState(false);

  const walletMap = useMemo(() => {
    const map = new Map<string, DriverWalletRecord>();
    for (const w of wallets) map.set(w.driverId, w);
    return map;
  }, [wallets]);

  const bookingMap = useMemo(() => {
    const map = new Map<string, BookingRecord>();
    for (const b of bookings) map.set(b.id, b);
    return map;
  }, [bookings]);

  const rows = useMemo(() => {
    return drivers.map((driver) => {
      const wallet = walletMap.get(driver.id) || null;
      const balance = wallet?.balance ?? 0;
      const due = wallet?.reconciliationDue ?? 0;
      const derivedStatus = computeWalletStatus(balance, minThreshold, due);
      const eligible = isWalletEligibleForNewRides(
        wallet ? { ...wallet, walletStatus: derivedStatus } : null,
        minThreshold,
      );
      return { driver, wallet, balance, due, derivedStatus, eligible };
    });
  }, [drivers, walletMap, minThreshold]);

  const summary = useMemo(() => {
    const totalFloat = wallets.reduce((s, w) => s + (w.balance || 0), 0);
    const totalRecharged = wallets.reduce((s, w) => s + (w.totalRecharged || 0), 0);
    const totalCommission = wallets.reduce((s, w) => s + (w.totalCommissionDeducted || 0), 0);
    const totalDue = wallets.reduce((s, w) => s + (w.reconciliationDue || 0), 0);
    const blockedCount = rows.filter((r) => r.driver.approvalStatus === 'approved' && !r.eligible).length;
    return { totalFloat, totalRecharged, totalCommission, totalDue, blockedCount };
  }, [wallets, rows]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rows.filter((r) => {
      if (statusFilter !== 'all' && r.derivedStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        r.driver.fullName.toLowerCase().includes(q) ||
        r.driver.id.toLowerCase().includes(q) ||
        r.driver.vehicleRegistration.toLowerCase().includes(q) ||
        r.driver.phone.toLowerCase().includes(q)
      );
    });
  }, [rows, statusFilter, searchQuery]);

  const filteredTransactions = useMemo(() => {
    return transactions.filter((tx) => {
      if (txFilter !== 'all' && tx.transactionType !== txFilter) return false;
      if (txDriverFilter && tx.driverId !== txDriverFilter) return false;
      return true;
    });
  }, [transactions, txFilter, txDriverFilter]);

  const openRechargeModal = (driver: DriverRecord) => {
    setRechargeDriver(driver);
    setRechargeAmount('1000');
    setRechargeMethod('easypaisa');
    setRechargeRef('');
    setRechargeNote('');
  };

  const openAdjustModal = (
    driver: DriverRecord,
    opts?: { settleShortfall?: number; type?: 'ADMIN_ADJUSTMENT' | 'REFUND' },
  ) => {
    setAdjustDriver(driver);
    const shortfall = opts?.settleShortfall ?? 0;
    if (shortfall > 0) {
      setAdjustType('ADMIN_ADJUSTMENT');
      setAdjustDirection('debit');
      setAdjustAmount(String(shortfall));
      setClearReconciliation(true);
      setAdjustNote('Settled pending ride commission shortfall from wallet balance.');
    } else {
      setAdjustType(opts?.type || 'REFUND');
      setAdjustDirection('credit');
      setAdjustAmount('');
      setClearReconciliation(false);
      setAdjustNote('');
    }
    setAdjustBookingId('');
    setAdjustRef('');
  };

  const handleConfirmRecharge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rechargeDriver) return;
    const amt = Math.round(Number(rechargeAmount));
    if (!Number.isFinite(amt) || amt <= 0) {
      onError('Enter a valid positive recharge amount in PKR.');
      return;
    }
    setSavingRecharge(true);
    try {
      const res = await adminRechargeDriverWallet({
        driver: { id: rechargeDriver.id, fullName: rechargeDriver.fullName },
        amount: amt,
        method: rechargeMethod,
        reference: rechargeRef,
        note: rechargeNote,
        actor,
      });
      setRechargeDriver(null);
      onSuccess(
        `Wallet recharged for ${rechargeDriver.fullName}: +Rs. ${amt} (${rechargeMethod.toUpperCase()}). Balance: Rs. ${res.previousBalance} → Rs. ${res.newBalance}. Status: ${res.walletStatus.replace('_', ' ')}.`,
      );
    } catch (err) {
      onError(formatUserFriendlyError(err, isUrdu));
    } finally {
      setSavingRecharge(false);
    }
  };

  const handleConfirmAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustDriver) return;
    const amt = Math.round(Number(adjustAmount));
    if (!Number.isFinite(amt) || amt <= 0) {
      onError('Enter a valid positive amount in PKR.');
      return;
    }
    setSavingAdjust(true);
    try {
      const res = await adminAdjustDriverWallet({
        driver: { id: adjustDriver.id, fullName: adjustDriver.fullName },
        transactionType: adjustType,
        direction: adjustDirection,
        amount: amt,
        bookingId: adjustBookingId,
        reference: adjustRef,
        note: adjustNote,
        clearReconciliation: clearReconciliation && adjustDirection === 'debit',
        actor,
      });
      setAdjustDriver(null);
      onSuccess(
        `Wallet ${adjustType === 'REFUND' ? 'refund' : 'adjustment'} saved for ${adjustDriver.fullName}: ${adjustDirection === 'credit' ? '+' : '−'}Rs. ${amt}. Balance: Rs. ${res.previousBalance} → Rs. ${res.newBalance}.`,
      );
    } catch (err) {
      onError(formatUserFriendlyError(err, isUrdu));
    } finally {
      setSavingAdjust(false);
    }
  };

  const rechargeCurrentBalance = rechargeDriver ? walletMap.get(rechargeDriver.id)?.balance ?? 0 : 0;
  const rechargeDue = rechargeDriver ? walletMap.get(rechargeDriver.id)?.reconciliationDue ?? 0 : 0;
  const rechargePreviewNew =
    rechargeCurrentBalance + Math.max(0, Math.round(Number(rechargeAmount) || 0));
  const rechargePreviewStatus = computeWalletStatus(rechargePreviewNew, minThreshold, rechargeDue);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold text-[#14201B]">Driver Prepaid Commission Wallets</h1>
          <p className="text-xs text-[#52635B] mt-0.5">
            Separate from driver ride earnings. Auto-deducts <strong>{commissionRate}%</strong> per completed ride ·
            Minimum threshold: <strong>Rs. {minThreshold}</strong>.
          </p>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {[
          { label: 'Total Prepaid Balance', value: `Rs. ${summary.totalFloat.toLocaleString()}`, tone: 'default' },
          { label: 'Total Recharged', value: `Rs. ${summary.totalRecharged.toLocaleString()}`, tone: 'green' },
          { label: 'Commission Deducted', value: `Rs. ${summary.totalCommission.toLocaleString()}`, tone: 'default' },
          { label: 'Pending Shortfalls', value: `Rs. ${summary.totalDue.toLocaleString()}`, tone: summary.totalDue > 0 ? 'red' : 'default' },
          { label: 'Paused (Low Wallet)', value: String(summary.blockedCount), tone: summary.blockedCount > 0 ? 'amber' : 'default' },
        ].map((card) => (
          <div key={card.label} className="bg-white border border-[#DCE3DF] rounded-2xl p-4 space-y-1">
            <p className="text-xs text-[#52635B]">{card.label}</p>
            <p
              className={`text-lg font-bold font-mono tabular-nums ${
                card.tone === 'green'
                  ? 'text-[#0E4D3A]'
                  : card.tone === 'red'
                    ? 'text-[#991B1B]'
                    : card.tone === 'amber'
                      ? 'text-[#9A5806]'
                      : 'text-[#14201B]'
              }`}
            >
              {card.value}
            </p>
          </div>
        ))}
      </div>

      {/* Search & Status Filters */}
      <div className="bg-white border border-[#DCE3DF] rounded-2xl p-4 flex flex-col md:flex-row md:items-center gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#52635B] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search driver by name, ID, phone, or plate..."
            className="w-full min-h-[42px] pl-9 pr-3 rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] text-xs"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['all', 'All'],
              ['active', 'Active'],
              ['recharge_required', 'Recharge Req.'],
              ['reconciliation_required', 'Reconciliation'],
            ] as [WalletFilter, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setStatusFilter(key)}
              className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold ${
                statusFilter === key
                  ? 'bg-[#0E4D3A] text-white'
                  : 'bg-[#F6F8F6] text-[#52635B] border border-[#DCE3DF]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Driver Wallet Cards */}
      {filteredRows.length === 0 ? (
        <div className="bg-white border border-[#DCE3DF] rounded-2xl p-8 text-center text-sm text-[#52635B]">
          No drivers match your search or wallet filter.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filteredRows.map(({ driver, wallet, balance, due, derivedStatus, eligible }) => (
            <div
              key={driver.id}
              className={`bg-white border rounded-2xl p-5 space-y-4 ${
                derivedStatus === 'reconciliation_required'
                  ? 'border-[#FECACA]'
                  : derivedStatus === 'recharge_required'
                    ? 'border-[#F3D39B]'
                    : 'border-[#DCE3DF]'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-base font-bold text-[#14201B] truncate">{driver.fullName}</p>
                  <p className="text-[11px] text-[#52635B] font-mono truncate">
                    ID: {driver.id}
                  </p>
                  <p className="text-xs text-[#52635B] mt-0.5 tabular-nums">
                    {driver.vehicleRegistration} · {driver.phone} ·{' '}
                    <span className="uppercase">{driver.approvalStatus}</span>
                  </p>
                </div>
                <div className="text-end shrink-0">
                  <p
                    className={`text-2xl font-extrabold font-mono tabular-nums ${
                      eligible ? 'text-[#0E4D3A]' : 'text-[#991B1B]'
                    }`}
                  >
                    Rs. {balance.toLocaleString()}
                  </p>
                  <p
                    className={`text-[11px] font-bold inline-flex items-center gap-1 ${
                      derivedStatus === 'active'
                        ? 'text-[#0E4D3A]'
                        : derivedStatus === 'reconciliation_required'
                          ? 'text-[#991B1B]'
                          : 'text-[#9A5806]'
                    }`}
                  >
                    {derivedStatus === 'active' ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Active</span>
                      </>
                    ) : derivedStatus === 'reconciliation_required' ? (
                      <>
                        <ShieldAlert className="w-3.5 h-3.5" />
                        <span>Reconciliation Required</span>
                      </>
                    ) : (
                      <>
                        <AlertTriangle className="w-3.5 h-3.5" />
                        <span>Recharge Required</span>
                      </>
                    )}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 text-xs bg-[#F6F8F6] rounded-xl p-3 font-mono tabular-nums">
                <div>
                  <p className="text-[10px] text-[#52635B] font-sans">Recharged</p>
                  <p className="font-bold text-[#0E4D3A]">Rs. {(wallet?.totalRecharged ?? 0).toLocaleString()}</p>
                </div>
                <div>
                  <p className="text-[10px] text-[#52635B] font-sans">Commission</p>
                  <p className="font-bold text-[#14201B]">
                    Rs. {(wallet?.totalCommissionDeducted ?? 0).toLocaleString()}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] text-[#52635B] font-sans">Shortfall Due</p>
                  <p className={`font-bold ${due > 0 ? 'text-[#991B1B]' : 'text-[#52635B]'}`}>
                    Rs. {due.toLocaleString()}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => openRechargeModal(driver)}
                  className="min-h-[40px] px-4 rounded-xl bg-[#0E4D3A] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <PlusCircle className="w-3.5 h-3.5" />
                  <span>Recharge Wallet</span>
                </button>
                <button
                  type="button"
                  onClick={() => openAdjustModal(driver, { type: 'REFUND' })}
                  className="min-h-[40px] px-3.5 rounded-xl border border-[#DCE3DF] text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Adjust / Refund</span>
                </button>
                {due > 0 && balance >= due && (
                  <button
                    type="button"
                    onClick={() => openAdjustModal(driver, { settleShortfall: due })}
                    className="min-h-[40px] px-3.5 rounded-xl bg-[#991B1B] text-white text-xs font-semibold"
                  >
                    Settle Shortfall (Rs. {due})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setTxDriverFilter(txDriverFilter === driver.id ? '' : driver.id)}
                  className={`min-h-[40px] px-3.5 rounded-xl text-xs font-semibold border ${
                    txDriverFilter === driver.id
                      ? 'bg-[#E7F0EC] border-[#BBD3C8] text-[#0E4D3A]'
                      : 'border-[#DCE3DF] text-[#52635B]'
                  }`}
                >
                  {txDriverFilter === driver.id ? 'Showing History' : 'Filter History'}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Permanent Transaction Ledger */}
      <div className="bg-white border border-[#DCE3DF] rounded-2xl p-5 space-y-4 overflow-x-auto">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="text-sm font-bold text-[#14201B] inline-flex items-center gap-2">
            <Wallet className="w-4 h-4 text-[#0E4D3A]" />
            <span>
              Wallet Transaction Ledger
              {txDriverFilter ? ` · Filtered: ${drivers.find((d) => d.id === txDriverFilter)?.fullName || txDriverFilter}` : ''}
            </span>
          </h2>
          <div className="flex flex-wrap items-center gap-1.5">
            {txDriverFilter && (
              <button
                type="button"
                onClick={() => setTxDriverFilter('')}
                className="min-h-[34px] px-2.5 rounded-lg border border-[#DCE3DF] text-[11px] font-semibold text-[#991B1B]"
              >
                Clear Driver Filter
              </button>
            )}
            {(
              [
                ['all', 'All'],
                ['ADMIN_RECHARGE', 'Recharges'],
                ['RIDE_COMMISSION_DEDUCTION', 'Commissions'],
                ['ADMIN_ADJUSTMENT', 'Adjustments'],
                ['REFUND', 'Refunds'],
              ] as [TxFilter, string][]
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTxFilter(key)}
                className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-semibold ${
                  txFilter === key
                    ? 'bg-[#0E4D3A] text-white'
                    : 'bg-[#F6F8F6] border border-[#DCE3DF] text-[#52635B]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {filteredTransactions.length === 0 ? (
          <p className="text-xs text-[#52635B] py-4 text-center">No matching wallet transactions found.</p>
        ) : (
          <table className="w-full text-xs text-left min-w-[780px]">
            <thead>
              <tr className="border-b border-[#DCE3DF] text-[#52635B]">
                <th className="py-2 pr-2 font-semibold">Date / TX ID</th>
                <th className="py-2 px-2 font-semibold">Driver</th>
                <th className="py-2 px-2 font-semibold">Type</th>
                <th className="py-2 px-2 font-semibold">Related Ride / Ref</th>
                <th className="py-2 px-2 font-semibold text-right">Amount</th>
                <th className="py-2 px-2 font-semibold text-right">Balance</th>
                <th className="py-2 pl-2 font-semibold">Actor / Note</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DCE3DF]">
              {filteredTransactions.map((tx) => {
                const delta = tx.newBalance - tx.previousBalance;
                const isCredit = delta >= 0;
                const ride = tx.bookingId ? bookingMap.get(tx.bookingId) : undefined;
                return (
                  <tr key={tx.id} className="align-top">
                    <td className="py-2.5 pr-2 whitespace-nowrap">
                      <p className="text-[#14201B]">{formatDateTime(tx.createdAt)}</p>
                      <p className="font-mono text-[10px] text-[#52635B]">{tx.txId}</p>
                    </td>
                    <td className="py-2.5 px-2">
                      <p className="font-semibold text-[#14201B]">{tx.driverName}</p>
                      <p className="font-mono text-[10px] text-[#52635B]">{tx.driverId.slice(0, 12)}</p>
                    </td>
                    <td className="py-2.5 px-2 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1 font-semibold ${
                          isCredit ? 'text-[#0E4D3A]' : 'text-[#991B1B]'
                        }`}
                      >
                        {isCredit ? (
                          <ArrowDownLeft className="w-3 h-3" />
                        ) : (
                          <ArrowUpRight className="w-3 h-3" />
                        )}
                        {TX_TYPE_LABELS[tx.transactionType]}
                      </span>
                      {tx.reconciliationStatus === 'pending' && (
                        <p className="text-[10px] font-bold text-[#991B1B]">
                          Shortfall Rs. {tx.shortfallAmount}
                        </p>
                      )}
                      {tx.reconciliationStatus === 'resolved' && (
                        <p className="text-[10px] font-semibold text-[#0E4D3A]">Reconciled</p>
                      )}
                    </td>
                    <td className="py-2.5 px-2 max-w-[200px]">
                      {ride ? (
                        <div>
                          <p className="font-medium text-[#14201B] truncate">
                            {ride.pickupLocation} → {ride.destination}
                          </p>
                          <p className="font-mono text-[10px] text-[#52635B]">
                            {tx.bookingId} · Fare Rs. {tx.rideFare} ({tx.commissionRate}%)
                          </p>
                        </div>
                      ) : tx.bookingId ? (
                        <p className="font-mono text-[10px] text-[#52635B]">{tx.bookingId}</p>
                      ) : (
                        <p className="text-[#52635B]">
                          {tx.paymentMethod ? tx.paymentMethod.toUpperCase() : '—'}
                          {tx.paymentReference ? ` · Ref: ${tx.paymentReference}` : ''}
                        </p>
                      )}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                      <span className={`font-bold ${isCredit ? 'text-[#0E4D3A]' : 'text-[#991B1B]'}`}>
                        {isCredit ? '+' : '−'}Rs. {Math.abs(delta).toLocaleString()}
                      </span>
                      {tx.shortfallAmount > 0 && (
                        <p className="text-[10px] text-[#52635B]">Due: Rs. {tx.amount}</p>
                      )}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums whitespace-nowrap text-[11px] text-[#52635B]">
                      {tx.previousBalance} → <strong className="text-[#14201B]">{tx.newBalance}</strong>
                    </td>
                    <td className="py-2.5 pl-2 max-w-[220px]">
                      <p className="text-[10px] text-[#52635B] font-semibold">
                        {tx.adminName || (tx.adminUid ? tx.adminUid.slice(0, 10) : 'System')}
                      </p>
                      <p className="text-[11px] text-[#14201B]">{tx.note || '—'}</p>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* MANUAL RECHARGE MODAL */}
      {rechargeDriver && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
          <form
            onSubmit={handleConfirmRecharge}
            className="w-full max-w-lg bg-white border border-[#DCE3DF] rounded-2xl p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-[#14201B]">Recharge Driver Wallet</h3>
                <p className="text-xs text-[#52635B]">
                  {rechargeDriver.fullName} · {rechargeDriver.vehicleRegistration}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRechargeDriver(null)}
                aria-label="Close recharge dialog"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl hover:bg-[#F6F8F6]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="rounded-xl bg-[#F6F8F6] border border-[#DCE3DF] p-3.5 grid grid-cols-3 gap-2 text-xs font-mono tabular-nums">
              <div>
                <p className="text-[10px] text-[#52635B] font-sans">Current</p>
                <p className="font-bold text-[#14201B]">Rs. {rechargeCurrentBalance.toLocaleString()}</p>
              </div>
              <div>
                <p className="text-[10px] text-[#52635B] font-sans">Adding</p>
                <p className="font-bold text-[#0E4D3A]">
                  +Rs. {Math.max(0, Math.round(Number(rechargeAmount) || 0)).toLocaleString()}
                </p>
              </div>
              <div>
                <p className="text-[10px] text-[#52635B] font-sans">New Balance</p>
                <p className="font-bold text-[#0E4D3A]">Rs. {rechargePreviewNew.toLocaleString()}</p>
              </div>
            </div>

            {rechargeDue > 0 && (
              <div className="rounded-xl bg-[#FDF3E3] border border-[#F3D39B] px-3.5 py-2.5 text-xs text-[#7C4A03]">
                Note: This driver has a pending shortfall of <strong>Rs. {rechargeDue}</strong>. After crediting this
                recharge, use <strong>Settle Shortfall</strong> to deduct it cleanly as a separate ledger entry and
                restore eligibility.
              </div>
            )}

            <p className="text-xs text-[#52635B]">
              Resulting status:{' '}
              <strong
                className={
                  rechargePreviewStatus === 'active'
                    ? 'text-[#0E4D3A]'
                    : rechargePreviewStatus === 'reconciliation_required'
                      ? 'text-[#991B1B]'
                      : 'text-[#9A5806]'
                }
              >
                {rechargePreviewStatus === 'active'
                  ? 'Active (eligible for new rides)'
                  : rechargePreviewStatus === 'reconciliation_required'
                    ? 'Reconciliation Required'
                    : `Recharge Required (must exceed Rs. ${minThreshold})`}
              </strong>
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-[#52635B] mb-1">
                  Amount Received (PKR)
                </label>
                <input
                  type="number"
                  min={1}
                  max={1000000}
                  required
                  value={rechargeAmount}
                  onChange={(e) => setRechargeAmount(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 text-sm font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#52635B] mb-1">
                  Payment Method
                </label>
                <select
                  value={rechargeMethod}
                  onChange={(e) => setRechargeMethod(e.target.value as PayoutMethod)}
                  className="w-full min-h-[42px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 text-xs font-semibold"
                >
                  <option value="easypaisa">EasyPaisa</option>
                  <option value="jazzcash">JazzCash</option>
                  <option value="bank">Bank Transfer</option>
                  <option value="cash">Cash</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#52635B] mb-1">
                Payment Reference / TID
              </label>
              <input
                type="text"
                maxLength={120}
                value={rechargeRef}
                onChange={(e) => setRechargeRef(e.target.value)}
                placeholder="e.g. EP-12345678 / Cash Receipt #"
                className="w-full min-h-[42px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 text-xs"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#52635B] mb-1">
                Admin Note (optional)
              </label>
              <textarea
                rows={2}
                maxLength={400}
                value={rechargeNote}
                onChange={(e) => setRechargeNote(e.target.value)}
                placeholder="Verified deposit received by admin..."
                className="w-full rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] p-3 text-xs"
              />
            </div>

            <div className="grid grid-cols-2 gap-3 pt-1">
              <button
                type="button"
                onClick={() => setRechargeDriver(null)}
                className="min-h-[44px] rounded-xl border border-[#DCE3DF] text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingRecharge}
                className="min-h-[44px] rounded-xl bg-[#0E4D3A] text-white text-xs font-semibold disabled:opacity-50"
              >
                {savingRecharge ? 'Crediting...' : 'Confirm Recharge'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ADJUST / REFUND / SETTLE SHORTFALL MODAL */}
      {adjustDriver && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
          <form
            onSubmit={handleConfirmAdjust}
            className="w-full max-w-lg bg-white border border-[#DCE3DF] rounded-2xl p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-[#14201B]">Wallet Adjustment / Refund</h3>
                <p className="text-xs text-[#52635B]">
                  {adjustDriver.fullName} · Current Balance: Rs.{' '}
                  {(walletMap.get(adjustDriver.id)?.balance ?? 0).toLocaleString()}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAdjustDriver(null)}
                aria-label="Close adjustment dialog"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl hover:bg-[#F6F8F6]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-[#52635B] mb-1">Type</label>
                <select
                  value={adjustType}
                  onChange={(e) => {
                    const next = e.target.value as 'ADMIN_ADJUSTMENT' | 'REFUND';
                    setAdjustType(next);
                    if (next === 'REFUND') {
                      setAdjustDirection('credit');
                      setClearReconciliation(false);
                    }
                  }}
                  className="w-full min-h-[42px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 text-xs font-semibold"
                >
                  <option value="ADMIN_ADJUSTMENT">Admin Adjustment</option>
                  <option value="REFUND">Commission Refund</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#52635B] mb-1">Direction</label>
                <select
                  value={adjustDirection}
                  disabled={adjustType === 'REFUND'}
                  onChange={(e) => setAdjustDirection(e.target.value as 'credit' | 'debit')}
                  className="w-full min-h-[42px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 text-xs font-semibold disabled:opacity-60"
                >
                  <option value="credit">Credit (+ Add)</option>
                  <option value="debit">Debit (− Deduct)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-[#52635B] mb-1">Amount (PKR)</label>
                <input
                  type="number"
                  min={1}
                  max={1000000}
                  required
                  value={adjustAmount}
                  onChange={(e) => setAdjustAmount(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 text-sm font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#52635B] mb-1">
                  Related Booking ID (optional)
                </label>
                <input
                  type="text"
                  maxLength={128}
                  value={adjustBookingId}
                  onChange={(e) => setAdjustBookingId(e.target.value)}
                  placeholder="bk_..."
                  className="w-full min-h-[42px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 text-xs font-mono"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#52635B] mb-1">Reference (optional)</label>
              <input
                type="text"
                maxLength={120}
                value={adjustRef}
                onChange={(e) => setAdjustRef(e.target.value)}
                className="w-full min-h-[40px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 text-xs"
              />
            </div>

            {adjustDirection === 'debit' && (walletMap.get(adjustDriver.id)?.reconciliationDue ?? 0) > 0 && (
              <label className="flex items-start gap-2.5 text-xs bg-[#FDF3E3] border border-[#F3D39B] rounded-xl p-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={clearReconciliation}
                  onChange={(e) => setClearReconciliation(e.target.checked)}
                  className="w-4 h-4 mt-0.5 accent-[#0E4D3A]"
                />
                <span>
                  Apply this debit toward clearing the driver&apos;s pending reconciliation shortfall (Rs.{' '}
                  {walletMap.get(adjustDriver.id)?.reconciliationDue ?? 0}).
                </span>
              </label>
            )}

            <div>
              <label className="block text-[11px] font-semibold text-[#52635B] mb-1">
                Mandatory Note / Reason
              </label>
              <textarea
                rows={2}
                required
                minLength={3}
                maxLength={400}
                value={adjustNote}
                onChange={(e) => setAdjustNote(e.target.value)}
                placeholder="Explain the reason for this immutable ledger adjustment..."
                className="w-full rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] p-3 text-xs"
              />
            </div>

            <div className="grid grid-cols-2 gap-3 pt-1">
              <button
                type="button"
                onClick={() => setAdjustDriver(null)}
                className="min-h-[44px] rounded-xl border border-[#DCE3DF] text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingAdjust}
                className="min-h-[44px] rounded-xl bg-[#0E4D3A] text-white text-xs font-semibold disabled:opacity-50"
              >
                {savingAdjust ? 'Saving...' : 'Record Transaction'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
