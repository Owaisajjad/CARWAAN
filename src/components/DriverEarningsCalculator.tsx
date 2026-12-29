import React, { useEffect, useMemo, useState } from 'react';
import { Calculator, Fuel, Info, ShieldCheck, Users } from 'lucide-react';
import { CARWAAN_LOCALITIES, LOCALITY_ZONES } from '../lib/localities';
import { calculateGroupVehicleFare, calculateSmartFare, resolveFareConfig } from '../lib/fareEngine';
import { fetchRoadDistance, type RoadDistanceResult } from '../lib/roadDistance';
import type { Language, PlatformSettings } from '../lib/types';

interface Props {
  vehicleCapacity: number;
  vehicleType: string;
  platformSettings: PlatformSettings;
  language: Language;
}

const ZONES = ['A', 'B', 'C', 'D', 'E'] as const;

export const DriverEarningsCalculator: React.FC<Props> = ({
  vehicleCapacity,
  vehicleType,
  platformSettings,
  language,
}) => {
  const isUrdu = language === 'ur';
  const config = useMemo(() => resolveFareConfig(platformSettings), [platformSettings]);
  const maxSeats = Math.max(1, Math.min(config.maxPassengerCapacity, vehicleCapacity || config.maxPassengerCapacity));

  const [pickupId, setPickupId] = useState('loc-hakim-abad');
  const [destId, setDestId] = useState('loc-nowshera-cantt');
  const [tripMode, setTripMode] = useState<'shared' | 'family'>('shared');
  const [roadResult, setRoadResult] = useState<RoadDistanceResult | null>(null);
  const [occupiedSeats, setOccupiedSeats] = useState<number>(Math.min(maxSeats, vehicleType === 'bike' ? 1 : 3));
  const [customFuelPerKm, setCustomFuelPerKm] = useState<string>(String(config.fuelCostPerKmPkr));
  const [splitDistances, setSplitDistances] = useState(false);
  const [seatDistances, setSeatDistances] = useState<number[]>(() => Array.from({ length: 8 }, () => 4));

  useEffect(() => {
    setOccupiedSeats((prev) => Math.max(1, Math.min(maxSeats, prev)));
  }, [maxSeats]);

  useEffect(() => {
    setCustomFuelPerKm(String(config.fuelCostPerKmPkr));
  }, [config.fuelCostPerKmPkr]);

  const pickup = useMemo(
    () => CARWAAN_LOCALITIES.find((l) => l.id === pickupId) ?? CARWAAN_LOCALITIES[0],
    [pickupId],
  );
  const dest = useMemo(
    () =>
      CARWAAN_LOCALITIES.find((l) => l.id === destId) ??
      CARWAAN_LOCALITIES.find((l) => l.id === 'loc-nowshera-cantt') ??
      CARWAAN_LOCALITIES[0],
    [destId],
  );

  useEffect(() => {
    let cancelled = false;
    void fetchRoadDistance(pickup.lat, pickup.lng, dest.lat, dest.lng).then((res) => {
      if (!cancelled) {
        setRoadResult(res);
        setSeatDistances(Array.from({ length: Math.max(8, maxSeats) }, () => res.distanceKm));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [pickup.lat, pickup.lng, dest.lat, dest.lng, maxSeats]);

  const baseTripKm = roadResult?.distanceKm ?? 4;
  const effectiveFuelPerKm = useMemo(() => {
    const num = Number(customFuelPerKm);
    return Number.isFinite(num) && num >= 0 ? Math.min(100, num) : config.fuelCostPerKmPkr;
  }, [customFuelPerKm, config.fuelCostPerKmPkr]);

  const seatBreakdown = useMemo(() => {
    const rows: Array<{ seat: number; distanceKm: number; farePkr: number }> = [];
    for (let i = 0; i < occupiedSeats; i += 1) {
      const dist = splitDistances ? Math.max(0.5, seatDistances[i] ?? baseTripKm) : baseTripKm;
      const fare = calculateSmartFare(dist, config).finalFarePerPassenger;
      rows.push({ seat: i + 1, distanceKm: Math.round(dist * 10) / 10, farePkr: fare });
    }
    return rows;
  }, [occupiedSeats, splitDistances, seatDistances, baseTripKm, config]);

  const groupFare = useMemo(
    () => calculateGroupVehicleFare(baseTripKm, config, roadResult?.durationMin),
    [baseTripKm, config, roadResult?.durationMin],
  );

  const maxTripKm = useMemo(
    () =>
      tripMode === 'family'
        ? baseTripKm
        : seatBreakdown.reduce((max, r) => Math.max(max, r.distanceKm), baseTripKm),
    [tripMode, seatBreakdown, baseTripKm],
  );
  const totalRevenue = useMemo(
    () =>
      tripMode === 'family'
        ? groupFare.totalVehicleFare
        : seatBreakdown.reduce((sum, r) => sum + r.farePkr, 0),
    [tripMode, groupFare.totalVehicleFare, seatBreakdown],
  );
  const fuelExpense = Math.round(maxTripKm * effectiveFuelPerKm);
  const netAfterFuel = totalRevenue - fuelExpense;

  const localityOptions = ZONES.map((zone) => ({
    zone,
    label: isUrdu ? LOCALITY_ZONES[zone].ur : LOCALITY_ZONES[zone].en,
    items: CARWAAN_LOCALITIES.filter((l) => l.zone === zone),
  })).filter((g) => g.items.length > 0);

  return (
    <div className="bg-white border border-[#DCE3DF] rounded-2xl p-5 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-bold text-[#14201B] inline-flex items-center gap-2">
            <Calculator className="w-4 h-4 text-[#0E4D3A]" />
            <span>{isUrdu ? 'ڈرائیور کمائی اور فیول کیلکولیٹر' : 'Driver Trip Earnings Calculator'}</span>
          </h2>
          <p className="text-xs text-[#52635B]">
            {isUrdu
              ? 'مشترکہ اور گروپ / فیملی سواریوں کی آمدنی اور فیول کے بعد خالص کمائی دیکھیں۔'
              : 'Estimate revenue for Shared (per-passenger) and Group / Family (single vehicle fare) trips.'}
          </p>
        </div>
        <span className="text-xs font-mono font-semibold text-[#0E4D3A] inline-flex items-center gap-1">
          <Users className="w-3.5 h-3.5" />
          {occupiedSeats}/{maxSeats} {isUrdu ? 'نشستیں' : 'seats'}
        </span>
      </div>

      {/* Trip Mode Toggle */}
      <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#F6F8F6] rounded-xl border border-[#DCE3DF]">
        <button
          type="button"
          onClick={() => setTripMode('shared')}
          className={`min-h-[40px] rounded-lg text-xs font-semibold transition-colors ${
            tripMode === 'shared'
              ? 'bg-[#0E4D3A] text-white'
              : 'text-[#52635B] hover:text-[#14201B]'
          }`}
        >
          {isUrdu ? 'مشترکہ (خواتین / مرد)' : 'Shared Ride (Women / Men)'}
        </button>
        <button
          type="button"
          onClick={() => setTripMode('family')}
          className={`min-h-[40px] rounded-lg text-xs font-semibold transition-colors ${
            tripMode === 'family'
              ? 'bg-[#9A5806] text-white'
              : 'text-[#52635B] hover:text-[#14201B]'
          }`}
        >
          {isUrdu ? 'گروپ / فیملی (پوری گاڑی)' : 'Group / Family (Reserved)'}
        </button>
      </div>

      {/* Controls */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div>
          <label className="block text-[11px] font-semibold text-[#52635B] mb-1">
            {isUrdu ? 'پک اپ علاقہ' : 'Pickup Locality'}
          </label>
          <select
            value={pickupId}
            onChange={(e) => setPickupId(e.target.value)}
            className="w-full min-h-[42px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 text-xs"
          >
            {localityOptions.map((g) => (
              <optgroup key={g.zone} label={g.label}>
                {g.items.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {isUrdu ? loc.nameUr : loc.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-[#52635B] mb-1">
            {isUrdu ? 'آخری منزل' : 'Destination Locality'}
          </label>
          <select
            value={destId}
            onChange={(e) => setDestId(e.target.value)}
            className="w-full min-h-[42px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 text-xs"
          >
            {localityOptions.map((g) => (
              <optgroup key={g.zone} label={g.label}>
                {g.items.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {isUrdu ? loc.nameUr : loc.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>
      </div>

      {roadResult && (
        <div
          className={`rounded-xl px-3 py-2 text-[11px] font-medium inline-flex items-center gap-1.5 ${
            roadResult.isEstimate
              ? 'bg-[#FDF3E3] border border-[#F3D39B] text-[#7C4A03]'
              : 'bg-[#E7F0EC]/70 border border-[#BBD3C8] text-[#0E4D3A]'
          }`}
        >
          {roadResult.isEstimate ? (
            <Info className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
          )}
          <span>
            {roadResult.isEstimate
              ? isUrdu
                ? `تخمینہ فاصلہ ~${roadResult.distanceKm} km (سڑک کا ڈیٹا دستیاب نہیں)`
                : `Estimate — ~${roadResult.distanceKm} km (road data unavailable)`
              : isUrdu
                ? `سڑک کا فاصلہ ${roadResult.distanceKm} km (OSRM تصدیق شدہ)`
                : `Verified road distance: ${roadResult.distanceKm} km (OSRM)`}
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] p-3 flex items-center justify-between gap-2">
          <div>
            <p className="text-xs font-semibold text-[#14201B]">
              {tripMode === 'family'
                ? isUrdu
                  ? 'گروپ مسافروں کی تعداد'
                  : 'Group Passengers'
                : isUrdu
                  ? 'مصروف نشستیں'
                  : 'Occupied Passenger Seats'}
            </p>
            <p className="text-[11px] text-[#52635B]">
              {isUrdu ? `زیادہ سے زیادہ ${maxSeats} نشستیں (ڈرائیور الگ)` : `Max ${maxSeats} seats (driver separate)`}
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={occupiedSeats <= 1}
              onClick={() => setOccupiedSeats((n) => Math.max(1, n - 1))}
              aria-label="Decrease occupied seats"
              className="w-9 h-9 rounded-lg border border-[#DCE3DF] bg-white font-bold text-[#14201B] disabled:opacity-40"
            >
              −
            </button>
            <span className="w-8 text-center font-mono font-bold text-sm tabular-nums">
              {occupiedSeats}
            </span>
            <button
              type="button"
              disabled={occupiedSeats >= maxSeats}
              onClick={() => setOccupiedSeats((n) => Math.min(maxSeats, n + 1))}
              aria-label="Increase occupied seats"
              className="w-9 h-9 rounded-lg border border-[#DCE3DF] bg-white font-bold text-[#14201B] disabled:opacity-40"
            >
              +
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] p-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Fuel className="w-4 h-4 text-[#C26E08] shrink-0" />
            <div>
              <p className="text-xs font-semibold text-[#14201B]">
                {isUrdu ? 'فیول خرچ (PKR/km)' : 'Fuel Expense (PKR/km)'}
              </p>
              <p className="text-[11px] text-[#52635B]">
                {isUrdu ? 'تخمینہ — تبدیل کر سکتے ہیں' : 'Estimate — editable'}
              </p>
            </div>
          </div>
          <input
            type="number"
            min={0}
            max={100}
            step="0.5"
            value={customFuelPerKm}
            onChange={(e) => setCustomFuelPerKm(e.target.value)}
            aria-label="Fuel cost per km in PKR"
            className="w-20 min-h-[38px] rounded-lg border border-[#DCE3DF] bg-white px-2 text-center font-mono font-bold text-sm tabular-nums"
          />
        </div>
      </div>

      {tripMode === 'family' ? (
        <div className="rounded-xl border border-[#F3D39B] bg-[#FDF3E3]/70 p-4 text-xs space-y-1">
          <p className="font-extrabold text-[#9A5806]">
            {isUrdu ? 'گروپ / فیملی بکنگ (پوری گاڑی کا ایک کرایہ)' : 'GROUP / FAMILY VEHICLE FARE'}
          </p>
          <p className="text-[#14201B] font-semibold">
            {occupiedSeats} {isUrdu ? 'مسافر' : occupiedSeats === 1 ? 'Passenger' : 'Passengers'} ·{' '}
            {baseTripKm} km ·{' '}
            <span className="font-mono font-extrabold">PKR {groupFare.totalVehicleFare} {isUrdu ? 'کل' : 'TOTAL'}</span>
          </p>
          <p className="text-[#7C4A03]">
            {isUrdu
              ? 'گروپ بکنگ میں مسافروں کی تعداد سے ضرب نہیں دی جاتی۔ صرف ایک مجموعی گاڑی کرایہ شمار ہوتا ہے۔'
              : 'Revenue is the single vehicle fare — never multiplied by passenger count.'}
          </p>
        </div>
      ) : (
        <>
          <label className="flex items-center gap-2 text-xs text-[#52635B] cursor-pointer">
            <input
              type="checkbox"
              checked={splitDistances}
              onChange={(e) => setSplitDistances(e.target.checked)}
              className="w-4 h-4 accent-[#0E4D3A]"
            />
            <span>
              {isUrdu
                ? 'ہر مسافر کا اپنا الگ فاصلہ درج کریں (درمیان میں چڑھنے/اترنے والے مسافر)'
                : 'Set different distances for each passenger (midway joiners / shorter trips)'}
            </span>
          </label>

          <div className="border border-[#DCE3DF] rounded-xl divide-y divide-[#DCE3DF]">
            {seatBreakdown.map((row, idx) => (
              <div
                key={row.seat}
                className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
              >
                <span className="font-semibold text-[#14201B]">
                  {isUrdu ? `مسافر ${row.seat}` : `Passenger ${row.seat}`}
                </span>
                <div className="flex items-center gap-3">
                  {splitDistances ? (
                    <label className="inline-flex items-center gap-1 text-[#52635B]">
                      <input
                        type="number"
                        min={0.5}
                        max={50}
                        step="0.5"
                        value={row.distanceKm}
                        onChange={(e) => {
                          const val = Math.max(0.5, Math.min(50, Number(e.target.value) || 0.5));
                          setSeatDistances((prev) => prev.map((d, j) => (j === idx ? val : d)));
                        }}
                        className="w-16 min-h-[32px] rounded-lg border border-[#DCE3DF] bg-[#F6F8F6] px-2 text-center font-mono text-xs tabular-nums"
                      />
                      <span>km</span>
                    </label>
                  ) : (
                    <span className="text-[#52635B] font-mono tabular-nums">{row.distanceKm} km</span>
                  )}
                  <span className="font-mono font-bold text-[#0E4D3A] tabular-nums w-20 text-end">
                    PKR {row.farePkr}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {/* Trip Totals */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-xl bg-[#F6F8F6] border border-[#DCE3DF] p-3.5">
          <p className="text-[11px] text-[#52635B]">
            {isUrdu ? 'کل ٹرپ آمدنی' : 'Total Trip Revenue'}
          </p>
          <p className="font-mono font-extrabold text-xl text-[#14201B] tabular-nums mt-0.5">
            PKR {totalRevenue}
          </p>
        </div>
        <div className="rounded-xl bg-[#FDF3E3] border border-[#F3D39B] p-3.5">
          <p className="text-[11px] text-[#7C4A03]">
            {isUrdu ? `تخمینہ فیول (${maxTripKm} km)` : `Est. Fuel (${maxTripKm} km)`}
          </p>
          <p className="font-mono font-extrabold text-xl text-[#9A5806] tabular-nums mt-0.5">
            −PKR {fuelExpense}
          </p>
        </div>
        <div className="rounded-xl bg-[#E7F0EC] border border-[#BBD3C8] p-3.5">
          <p className="text-[11px] text-[#0E4D3A] font-semibold">
            {isUrdu ? 'فیول کے بعد خالص کمائی' : 'Est. Net After Fuel'}
          </p>
          <p className="font-mono font-extrabold text-xl text-[#0E4D3A] tabular-nums mt-0.5">
            PKR {netAfterFuel}
          </p>
        </div>
      </div>

      <p className="text-[11px] text-[#52635B]">
        {isUrdu
          ? 'نوٹ: تمام ڈرائیورز کے لیے یکساں کرایہ فارمولہ لاگو ہے۔ مشترکہ سواری میں ہر مسافر صرف اپنے فاصلے کا کرایہ دیتا ہے، اور گروپ بکنگ میں صرف ایک مجموعی گاڑی کرایہ شمار ہوتا ہے۔'
          : 'Consistent pricing applies to every driver. Shared rides sum all occupied seat fares; Group / Family bookings count the single total vehicle fare — never double-counted.'}
      </p>
    </div>
  );
};
