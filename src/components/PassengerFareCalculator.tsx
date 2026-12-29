import React, { useEffect, useMemo, useState } from 'react';
import { ArrowUpDown, Calculator, Clock, Info, Route, ShieldCheck, Users } from 'lucide-react';
import { CARWAAN_LOCALITIES, LOCALITY_ZONES, type CoverageLocality } from '../lib/localities';
import {
  buildSampleFareChart,
  buildSharedCollectionTable,
  calculateBookingFareSummary,
  resolveFareConfig,
  roundingModeLabel,
} from '../lib/fareEngine';
import { fetchRoadDistance, type RoadDistanceResult } from '../lib/roadDistance';
import { RideMap } from './RideMap';
import type { Language, PlatformSettings, RideType, SeatingGroup } from '../lib/types';

interface Props {
  language: Language;
  platformSettings: PlatformSettings;
  onBookRoute: (
    pickup: CoverageLocality,
    destination: CoverageLocality,
    seatingGroup: SeatingGroup,
    passengerCount: number,
    rideType: RideType,
  ) => void;
}

const ZONES = ['A', 'B', 'C', 'D', 'E'] as const;
const MODES: SeatingGroup[] = ['women', 'men', 'family'];

export const PassengerFareCalculator: React.FC<Props> = ({
  language,
  platformSettings,
  onBookRoute,
}) => {
  const isUrdu = language === 'ur';
  const config = useMemo(() => resolveFareConfig(platformSettings), [platformSettings]);
  const maxCapacity = config.maxPassengerCapacity;

  const [pickupId, setPickupId] = useState<string>('loc-hakim-abad');
  const [destId, setDestId] = useState<string>('loc-nowshera-cantt');
  const [seatingGroup, setSeatingGroup] = useState<SeatingGroup>('men');
  const [rideType, setRideType] = useState<RideType>('shared');
  const [passengerCount, setPassengerCount] = useState<number>(1);
  const [roadResult, setRoadResult] = useState<RoadDistanceResult | null>(null);
  const [loadingRoad, setLoadingRoad] = useState(false);
  const [roadRetryToken, setRoadRetryToken] = useState(0);

  useEffect(() => {
    setPassengerCount((c) => Math.max(1, Math.min(maxCapacity, c)));
  }, [maxCapacity]);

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
    setLoadingRoad(true);
    void fetchRoadDistance(pickup.lat, pickup.lng, dest.lat, dest.lng, {
      skipCache: roadRetryToken > 0,
      retries: 1,
    }).then((res) => {
      if (!cancelled) {
        setRoadResult(res);
        setLoadingRoad(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [pickup.lat, pickup.lng, dest.lat, dest.lng, roadRetryToken]);

  const sameSpot = pickup.id === dest.id;
  const effectiveRideType: RideType = seatingGroup === 'family' ? 'private' : rideType;
  const fareSummary = useMemo(
    () =>
      sameSpot || !roadResult
        ? null
        : calculateBookingFareSummary(
            roadResult.distanceKm,
            seatingGroup,
            passengerCount,
            config,
            roadResult.durationMin,
            effectiveRideType,
          ),
    [sameSpot, roadResult, seatingGroup, passengerCount, config, effectiveRideType],
  );

  const sharedTable = useMemo(
    () =>
      sameSpot || !roadResult
        ? []
        : buildSharedCollectionTable(roadResult.distanceKm, config),
    [sameSpot, roadResult, config],
  );

  const sampleChart = useMemo(() => buildSampleFareChart(config), [config]);

  const handleSwap = () => {
    setPickupId(destId);
    setDestId(pickupId);
  };

  const localityOptions = ZONES.map((zone) => ({
    zone,
    label: isUrdu ? LOCALITY_ZONES[zone].ur : LOCALITY_ZONES[zone].en,
    items: CARWAAN_LOCALITIES.filter((l) => l.zone === zone),
  })).filter((g) => g.items.length > 0);

  const atMaxCapacity = passengerCount >= maxCapacity;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Main Calculator Card */}
        <div className="lg:col-span-7 bg-white border border-[#DCE3DF] rounded-2xl p-5 space-y-5">
          <div className="space-y-1">
            <h1 className="text-xl font-bold text-[#14201B] inline-flex items-center gap-2">
              <Calculator className="w-5 h-5 text-[#0E4D3A]" />
              <span>{isUrdu ? 'اسمارٹ کرایہ کیلکولیٹر' : 'Smart Fare Calculator'}</span>
            </h1>
            <p className="text-xs text-[#52635B]">
              {isUrdu
                ? 'حکیم آباد، نوشہرہ اور امان گڑھ کے درمیان شفاف کرایہ معلوم کریں۔'
                : 'Transparent road-distance fare between Hakim Abad, Nowshera & Aman Garh.'}
            </p>
          </div>

          {/* Selectors */}
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-[#14201B] mb-1.5">
                {isUrdu ? 'پک اپ علاقہ منتخب کریں' : 'Pickup Locality'}
              </label>
              <select
                value={pickupId}
                onChange={(e) => setPickupId(e.target.value)}
                className="w-full min-h-[48px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3.5 text-sm font-medium focus:bg-white focus:border-[#0E4D3A] focus:outline-none"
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

            <div className="flex justify-center">
              <button
                type="button"
                onClick={handleSwap}
                className="min-h-[36px] px-3.5 rounded-xl border border-[#DCE3DF] bg-white hover:bg-[#E7F0EC] text-[#0E4D3A] text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <ArrowUpDown className="w-3.5 h-3.5" />
                <span>{isUrdu ? 'جگہ الٹیں' : 'Swap'}</span>
              </button>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#14201B] mb-1.5">
                {isUrdu ? 'منزل کا علاقہ منتخب کریں' : 'Destination Locality'}
              </label>
              <select
                value={destId}
                onChange={(e) => setDestId(e.target.value)}
                className="w-full min-h-[48px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3.5 text-sm font-medium focus:bg-white focus:border-[#0E4D3A] focus:outline-none"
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

          {/* 3 Booking Modes + Passenger Count */}
          <div className="rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] p-3.5 space-y-3">
            <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Booking mode">
              {MODES.map((sg) => (
                <button
                  key={sg}
                  type="button"
                  role="radio"
                  aria-checked={seatingGroup === sg}
                  onClick={() => setSeatingGroup(sg)}
                  className={`min-h-[42px] px-2 rounded-lg border text-xs font-semibold transition-colors ${
                    seatingGroup === sg
                      ? 'border-[#0E4D3A] bg-[#0E4D3A] text-white'
                      : 'border-[#DCE3DF] bg-white text-[#14201B] hover:bg-[#E7F0EC]'
                  }`}
                >
                  {sg === 'family'
                    ? isUrdu
                      ? 'فیملی / گروپ'
                      : 'Group / Family'
                    : sg === 'women'
                      ? isUrdu
                        ? 'خواتین'
                        : 'Women'
                      : isUrdu
                        ? 'مرد حضرات'
                        : 'Men'}
                </button>
              ))}
            </div>

            {seatingGroup !== 'family' ? (
              <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="Ride type">
                {(['shared', 'private'] as RideType[]).map((rt) => (
                  <button
                    key={rt}
                    type="button"
                    role="radio"
                    aria-checked={rideType === rt}
                    onClick={() => setRideType(rt)}
                    className={`min-h-[40px] px-2 rounded-lg border text-xs font-semibold transition-colors ${
                      rideType === rt
                        ? rt === 'private'
                          ? 'border-[#9A5806] bg-[#9A5806] text-white'
                          : 'border-[#0E4D3A] bg-[#E7F0EC] text-[#0E4D3A]'
                        : 'border-[#DCE3DF] bg-white text-[#14201B] hover:bg-[#F6F8F6]'
                    }`}
                  >
                    {rt === 'shared'
                      ? isUrdu
                        ? 'مشترکہ سیٹ (فی مسافر)'
                        : 'Shared Seat (/pax)'
                      : isUrdu
                        ? 'پرائیویٹ گاڑی (مکمل گاڑی)'
                        : 'Private Ride (whole vehicle)'}
                  </button>
                ))}
              </div>
            ) : (
              <p className="text-[11px] font-semibold text-[#7C4A03] bg-[#FDF3E3] border border-[#F3D39B] rounded-lg px-2.5 py-1.5">
                {isUrdu
                  ? 'فیملی / گروپ میں ہمیشہ پوری گاڑی مخصوص ہوتی ہے (ایک کل کرایہ)۔'
                  : 'Group / Family automatically reserves one whole vehicle (single total fare).'}
              </p>
            )}

            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-bold text-[#14201B] inline-flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-[#0E4D3A]" />
                  <span>{isUrdu ? 'مسافروں کی تعداد' : 'Passengers'}</span>
                </p>
                <p className="text-[11px] text-[#52635B]">
                  {isUrdu
                    ? `1 تا ${maxCapacity} نشستیں (ڈرائیور الگ)`
                    : `1–${maxCapacity} passenger seats (driver separate)`}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={passengerCount <= 1}
                  onClick={() => setPassengerCount((c) => Math.max(1, c - 1))}
                  aria-label="Decrease passengers"
                  className="w-10 h-10 rounded-lg border border-[#DCE3DF] bg-white text-lg font-bold text-[#14201B] hover:bg-[#E7F0EC] disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  −
                </button>
                <span className="w-10 text-center font-mono font-bold text-base tabular-nums text-[#14201B]">
                  {passengerCount}
                </span>
                <button
                  type="button"
                  disabled={atMaxCapacity}
                  onClick={() => setPassengerCount((c) => Math.min(maxCapacity, c + 1))}
                  aria-label="Increase passengers"
                  className="w-10 h-10 rounded-lg border border-[#DCE3DF] bg-white text-lg font-bold text-[#14201B] hover:bg-[#E7F0EC] disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  +
                </button>
              </div>
            </div>

            {atMaxCapacity && (
              <p className="text-[11px] font-semibold text-[#9A5806] bg-[#FDF3E3] border border-[#F3D39B] rounded-lg px-2.5 py-1.5">
                {isUrdu
                  ? `زیادہ سے زیادہ گنجائش پوری ہو گئی ہے (${maxCapacity} مسافر نشستیں، ڈرائیور الگ)۔`
                  : `Maximum capacity reached (${maxCapacity} passenger seats; driver separate).`}
              </p>
            )}
          </div>

          {/* Large Readable Result */}
          {sameSpot ? (
            <div className="rounded-2xl bg-[#FDF3E3] border border-[#F3D39B] p-5 text-center text-sm text-[#7C4A03]">
              {isUrdu
                ? 'براہِ کرم مختلف پک اپ اور منزل منتخب کریں۔'
                : 'Please choose two different localities to calculate the fare.'}
            </div>
          ) : loadingRoad || !fareSummary || !roadResult ? (
            <div className="rounded-2xl bg-[#F6F8F6] border border-[#DCE3DF] p-6 text-center text-sm text-[#52635B]">
              {isUrdu ? 'سڑک کا فاصلہ معلوم کیا جا رہا ہے...' : 'Calculating road distance...'}
            </div>
          ) : fareSummary.isGroup && fareSummary.group ? (
            /* GROUP / FAMILY VEHICLE FARE CARD */
            <div className="rounded-2xl bg-[#FDF3E3]/70 border border-[#F3D39B] p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                <div className="space-y-1">
                  <p className="text-xs font-extrabold uppercase tracking-wide text-[#9A5806]">
                    {isUrdu ? 'گروپ / فیملی گاڑی کرایہ' : 'GROUP / FAMILY VEHICLE FARE'}
                  </p>
                  <p className="font-mono text-4xl font-extrabold text-[#14201B] tabular-nums tracking-tight">
                    PKR {fareSummary.group.totalVehicleFare}
                    <span className="text-base font-bold text-[#9A5806] ms-2">
                      {isUrdu ? 'کل' : 'TOTAL'}
                    </span>
                  </p>
                  <p className="text-xs font-semibold text-[#7C4A03]">
                    {isUrdu
                      ? `${fareSummary.passengerCount} مسافر · آپ کے گروپ کے لیے پوری گاڑی مخصوص۔`
                      : `${fareSummary.passengerCount} ${fareSummary.passengerCount === 1 ? 'Passenger' : 'Passengers'} · One vehicle reserved for your group.`}
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <div className="bg-white border border-[#F3D39B] rounded-xl px-3 py-2">
                    <p className="text-[#52635B] inline-flex items-center gap-1">
                      <Route className="w-3.5 h-3.5 text-[#9A5806]" />
                      <span>{isUrdu ? 'سڑک فاصلہ' : 'Road Distance'}</span>
                    </p>
                    <p className="font-mono font-bold text-base text-[#14201B] tabular-nums mt-0.5">
                      {roadResult.isEstimate ? '~' : ''}
                      {fareSummary.group.distanceKm} km
                    </p>
                  </div>
                  <div className="bg-white border border-[#F3D39B] rounded-xl px-3 py-2">
                    <p className="text-[#52635B] inline-flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5 text-[#9A5806]" />
                      <span>{isUrdu ? 'وقت' : 'Est. Time'}</span>
                    </p>
                    <p className="font-mono font-bold text-base text-[#14201B] tabular-nums mt-0.5">
                      ~{fareSummary.group.estimatedDurationMin} min
                    </p>
                  </div>
                </div>
              </div>

              <div className="bg-white border border-[#F3D39B] rounded-xl p-3.5 text-xs space-y-1.5">
                <p className="font-bold text-[#14201B]">
                  {isUrdu
                    ? `ادائیگی: کل PKR ${fareSummary.group.totalVehicleFare}، فی مسافر نہیں۔`
                    : `Payment: PKR ${fareSummary.group.totalVehicleFare} total, not PKR ${fareSummary.group.totalVehicleFare} per passenger.`}
                </p>
                <p className="text-[#52635B]">
                  {fareSummary.group.mode === 'multiplier'
                    ? isUrdu
                      ? `ٹیرف: گروپ پیکیج (${fareSummary.group.multiplier}× انفرادی کرایہ، زیادہ سے زیادہ ${maxCapacity} نشستیں)۔ راؤنڈنگ: ${roundingModeLabel(fareSummary.group.roundingMode, true)}۔`
                      : `Tariff: Promotional group vehicle rate (${fareSummary.group.multiplier}× single-passenger rate, up to ${maxCapacity} seats). Rounded: ${roundingModeLabel(fareSummary.group.roundingMode, false)}.`
                    : isUrdu
                      ? `ٹیرف: مقررہ گاڑی کرایہ PKR ${fareSummary.group.fixedBaseFarePkr}${fareSummary.group.fixedPerKmPkr > 0 ? ` + PKR ${fareSummary.group.fixedPerKmPkr}/km` : ''}۔ راؤنڈنگ: ${roundingModeLabel(fareSummary.group.roundingMode, true)}۔`
                      : `Tariff: Fixed group vehicle rate PKR ${fareSummary.group.fixedBaseFarePkr}${fareSummary.group.fixedPerKmPkr > 0 ? ` + PKR ${fareSummary.group.fixedPerKmPkr}/km` : ''}. Rounded: ${roundingModeLabel(fareSummary.group.roundingMode, false)}.`}
                </p>
              </div>

              <div
                className={`rounded-xl px-3 py-2 text-[11px] font-medium inline-flex items-center gap-1.5 ${
                  roadResult.isEstimate
                    ? 'bg-white border border-[#F3D39B] text-[#7C4A03]'
                    : 'bg-white border border-[#BBD3C8] text-[#0E4D3A]'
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
                      ? 'سڑک کے فاصلے کا ڈیٹا دستیاب نہیں — یہ کرایہ تخمینہ (Estimate) ہے۔'
                      : 'Road-distance data unavailable right now — shown as an estimate.'
                    : isUrdu
                      ? 'تصدیق شدہ سڑک فاصلہ (OSRM)۔'
                      : 'Verified road distance (OSRM).'}
                </span>
              </div>

              <button
                type="button"
                onClick={() => onBookRoute(pickup, dest, seatingGroup, passengerCount, 'private')}
                className="w-full min-h-[48px] rounded-xl bg-[#0E4D3A] text-white text-sm font-semibold hover:bg-[#0B3E2F] transition-colors"
              >
                {isUrdu
                  ? `فیملی / گروپ بک کریں · کل PKR ${fareSummary.group.totalVehicleFare}`
                  : `Book Group / Family · PKR ${fareSummary.group.totalVehicleFare} total`}
              </button>
            </div>
          ) : fareSummary.isPrivate && fareSummary.privateFare ? (
            /* PRIVATE RIDE (RESERVED WHOLE VEHICLE) FARE CARD */
            <div className="rounded-2xl bg-[#FDF3E3]/70 border border-[#F3D39B] p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                <div className="space-y-1">
                  <p className="text-xs font-extrabold uppercase tracking-wide text-[#9A5806]">
                    {isUrdu ? 'پرائیویٹ گاڑی کرایہ (مکمل گاڑی)' : 'OFFICIAL PRIVATE FARE (PER VEHICLE)'}
                  </p>
                  <p className="font-mono text-4xl font-extrabold text-[#14201B] tabular-nums tracking-tight">
                    PKR {fareSummary.privateFare.totalVehicleFare}
                    <span className="text-base font-bold text-[#9A5806] ms-2">
                      {isUrdu ? 'کل' : 'TOTAL'}
                    </span>
                  </p>
                  <p className="text-xs font-semibold text-[#7C4A03]">
                    {isUrdu
                      ? `${fareSummary.passengerCount} مسافر · پوری گاڑی مخصوص — فی مسافر ضرب نہیں۔`
                      : `${fareSummary.passengerCount} ${fareSummary.passengerCount === 1 ? 'Passenger' : 'Passengers'} · One reserved vehicle — NOT multiplied by passengers.`}
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <div className="bg-white border border-[#F3D39B] rounded-xl px-3 py-2">
                    <p className="text-[#52635B] inline-flex items-center gap-1">
                      <Route className="w-3.5 h-3.5 text-[#9A5806]" />
                      <span>{isUrdu ? 'سڑک فاصلہ' : 'Road Distance'}</span>
                    </p>
                    <p className="font-mono font-bold text-base text-[#14201B] tabular-nums mt-0.5">
                      {roadResult.isEstimate ? '~' : ''}
                      {fareSummary.privateFare.distanceKm} km
                    </p>
                  </div>
                  <div className="bg-white border border-[#F3D39B] rounded-xl px-3 py-2">
                    <p className="text-[#52635B] inline-flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5 text-[#9A5806]" />
                      <span>{isUrdu ? 'وقت' : 'Est. Time'}</span>
                    </p>
                    <p className="font-mono font-bold text-base text-[#14201B] tabular-nums mt-0.5">
                      ~{fareSummary.privateFare.estimatedDurationMin} min
                    </p>
                  </div>
                </div>
              </div>

              <div className="bg-white border border-[#F3D39B] rounded-xl p-3.5 space-y-1.5 text-xs">
                <p className="font-bold text-[#14201B]">
                  {isUrdu ? 'پرائیویٹ گاڑی کرایہ کی تفصیل' : 'Private Vehicle Fare Breakdown'}
                </p>
                {fareSummary.privateFare.mode === 'base_per_km' ? (
                  <>
                    <div className="flex justify-between text-[#52635B]">
                      <span>{isUrdu ? `بنیادی کرایہ (پہلے ${fareSummary.privateFare.minDistanceKm} km)` : `Base fare (first ${fareSummary.privateFare.minDistanceKm} km)`}</span>
                      <span className="font-mono font-semibold text-[#14201B] tabular-nums">PKR {fareSummary.privateFare.baseFarePkr}</span>
                    </div>
                    <div className="flex justify-between text-[#52635B]">
                      <span>{fareSummary.privateFare.extraKm > 0 ? `${fareSummary.privateFare.extraKm} km × PKR ${fareSummary.privateFare.perKmRatePkr}/km` : isUrdu ? 'اضافی فاصلہ نہیں' : 'No extra distance'}</span>
                      <span className="font-mono font-semibold text-[#14201B] tabular-nums">PKR {fareSummary.privateFare.extraFareRaw.toFixed(0)}</span>
                    </div>
                    {fareSummary.privateFare.minFloorApplied && (
                      <div className="flex justify-between text-[#9A5806] font-medium">
                        <span>{isUrdu ? 'کم از کم پرائیویٹ کرایہ' : 'Minimum private vehicle fare'}</span>
                        <span className="font-mono tabular-nums">PKR {fareSummary.privateFare.minFarePkr}</span>
                      </div>
                    )}
                  </>
                ) : fareSummary.privateFare.mode === 'multiplier' ? (
                  <div className="flex justify-between text-[#52635B]">
                    <span>{`${fareSummary.privateFare.multiplier}× shared fare (PKR ${fareSummary.privateFare.sharedReferenceFare})`}</span>
                    <span className="font-mono font-semibold text-[#14201B] tabular-nums">PKR {fareSummary.privateFare.subtotalRaw.toFixed(0)}</span>
                  </div>
                ) : (
                  <div className="flex justify-between text-[#52635B]">
                    <span>{isUrdu ? 'مقررہ پرائیویٹ گاڑی کرایہ' : 'Fixed private vehicle fare'}</span>
                    <span className="font-mono font-semibold text-[#14201B] tabular-nums">PKR {fareSummary.privateFare.fixedFarePkr}</span>
                  </div>
                )}
                <div className="flex justify-between text-[#52635B]">
                  <span>{isUrdu ? 'راؤنڈنگ' : 'Rounding'} ({roundingModeLabel(fareSummary.privateFare.roundingMode, isUrdu)})</span>
                  <span className="font-mono tabular-nums">
                    {fareSummary.privateFare.roundingDelta >= 0 ? '+' : ''}
                    {fareSummary.privateFare.roundingDelta.toFixed(1)} PKR
                  </span>
                </div>
                <div className="pt-2 border-t border-[#F3D39B] flex justify-between font-bold text-[#14201B] text-sm">
                  <span>{isUrdu ? 'کل گاڑی کرایہ' : 'Total Reserved Vehicle Fare'}</span>
                  <span className="font-mono text-[#9A5806] tabular-nums">PKR {fareSummary.privateFare.totalVehicleFare}</span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onBookRoute(pickup, dest, seatingGroup, passengerCount, 'private')}
                className="w-full min-h-[48px] rounded-xl bg-[#9A5806] text-white text-sm font-semibold hover:bg-[#7C4A03] transition-colors"
              >
                {isUrdu
                  ? `پرائیویٹ گاڑی بک کریں · کل PKR ${fareSummary.privateFare.totalVehicleFare}`
                  : `Book Private Ride · PKR ${fareSummary.privateFare.totalVehicleFare} total`}
              </button>
            </div>
          ) : (
            /* SHARED RIDE (WOMEN / MEN) PER-PASSENGER FARE CARD */
            <div className="rounded-2xl bg-[#E7F0EC]/75 border border-[#BBD3C8] p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                <div className="space-y-1">
                  <p className="text-xs font-extrabold uppercase tracking-wide text-[#0E4D3A]">
                    {isUrdu ? 'آفیشل اسمارٹ کرایہ (فی مسافر)' : 'OFFICIAL SMART FARE (PER PASSENGER)'}
                  </p>
                  <p className="font-mono text-4xl font-extrabold text-[#0E4D3A] tabular-nums tracking-tight">
                    PKR {fareSummary.individual.finalFarePerPassenger}
                    <span className="text-sm font-semibold text-[#52635B] ms-1.5">
                      {isUrdu ? '/ مسافر' : '/ passenger'}
                    </span>
                  </p>
                  <p className="text-xs font-bold text-[#14201B] font-mono tabular-nums">
                    {fareSummary.passengerCount}{' '}
                    {isUrdu
                      ? `مسافر = کل PKR ${fareSummary.totalCollection}`
                      : `${fareSummary.passengerCount === 1 ? 'Passenger' : 'Passengers'} = PKR ${fareSummary.totalCollection} total`}
                  </p>
                  {config.discountPercent > 0 && (
                    <p className="text-xs font-semibold text-[#0E4D3A]">
                      {config.discountPercent}% {config.discountLabel || (isUrdu ? 'عارضی رعایت' : 'discount')} applied
                    </p>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <div className="bg-white border border-[#DCE3DF] rounded-xl px-3 py-2">
                    <p className="text-[#52635B] inline-flex items-center gap-1">
                      <Route className="w-3.5 h-3.5 text-[#0E4D3A]" />
                      <span>{isUrdu ? 'سڑک فاصلہ' : 'Road Distance'}</span>
                    </p>
                    <p className="font-mono font-bold text-base text-[#14201B] tabular-nums mt-0.5">
                      {roadResult.isEstimate ? '~' : ''}
                      {fareSummary.individual.distanceKm} km
                    </p>
                  </div>
                  <div className="bg-white border border-[#DCE3DF] rounded-xl px-3 py-2">
                    <p className="text-[#52635B] inline-flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5 text-[#0E4D3A]" />
                      <span>{isUrdu ? 'وقت' : 'Est. Time'}</span>
                    </p>
                    <p className="font-mono font-bold text-base text-[#14201B] tabular-nums mt-0.5">
                      ~{fareSummary.individual.estimatedDurationMin} min
                    </p>
                  </div>
                </div>
              </div>

              <div
                className={`rounded-xl px-3 py-2 text-[11px] font-medium inline-flex items-center gap-1.5 ${
                  roadResult.isEstimate
                    ? 'bg-[#FDF3E3] border border-[#F3D39B] text-[#7C4A03]'
                    : 'bg-white border border-[#BBD3C8] text-[#0E4D3A]'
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
                      ? 'سڑک کے فاصلے کا ڈیٹا دستیاب نہیں — یہ کرایہ تخمینہ (Estimate) ہے۔'
                      : 'Road-distance data unavailable right now — shown as an estimate.'
                    : isUrdu
                      ? 'تصدیق شدہ سڑک فاصلہ (OSRM)۔'
                      : 'Verified road distance (OSRM).'}
                </span>
              </div>

              {/* Transparent Breakdown */}
              <div className="bg-white border border-[#DCE3DF] rounded-xl p-3.5 space-y-2 text-xs">
                <p className="font-bold text-[#14201B]">
                  {isUrdu ? 'کرایہ کی تفصیل' : 'Transparent Fare Breakdown'}
                </p>
                <div className="flex justify-between text-[#52635B]">
                  <span>
                    {isUrdu
                      ? `کم از کم کرایہ (پہلے ${fareSummary.individual.minDistanceKm} کلومیٹر)`
                      : `Minimum fare (first ${fareSummary.individual.minDistanceKm} km)`}
                  </span>
                  <span className="font-mono font-semibold text-[#14201B] tabular-nums">
                    PKR {fareSummary.individual.minFarePkr}
                  </span>
                </div>
                <div className="flex justify-between text-[#52635B]">
                  <span>
                    {fareSummary.individual.extraKm > 0
                      ? isUrdu
                        ? `اضافی فاصلہ (${fareSummary.individual.extraKm} km × PKR ${fareSummary.individual.perKmRatePkr})`
                        : `Extra distance (${fareSummary.individual.extraKm} km × PKR ${fareSummary.individual.perKmRatePkr}/km)`
                      : isUrdu
                        ? 'اضافی فاصلہ نہیں'
                        : 'No extra distance beyond minimum'}
                  </span>
                  <span className="font-mono font-semibold text-[#14201B] tabular-nums">
                    PKR {fareSummary.individual.extraFareRaw.toFixed(0)}
                  </span>
                </div>
                {fareSummary.individual.discountAmountRaw > 0 && (
                  <div className="flex justify-between text-[#0E4D3A] font-medium">
                    <span>
                      {isUrdu
                        ? `رعایت (${fareSummary.individual.discountPercent}%)`
                        : `Discount (${fareSummary.individual.discountPercent}%${fareSummary.individual.discountLabel ? ` · ${fareSummary.individual.discountLabel}` : ''})`}
                    </span>
                    <span className="font-mono tabular-nums">
                      -PKR {fareSummary.individual.discountAmountRaw.toFixed(1)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between text-[#52635B]">
                  <span>
                    {isUrdu ? 'راؤنڈنگ' : 'Rounding'} ({roundingModeLabel(fareSummary.individual.roundingMode, isUrdu)})
                  </span>
                  <span className="font-mono tabular-nums">
                    {fareSummary.individual.roundingDelta >= 0 ? '+' : ''}
                    {fareSummary.individual.roundingDelta.toFixed(1)} PKR
                  </span>
                </div>
                <div className="pt-2 border-t border-[#DCE3DF] flex justify-between font-bold text-[#14201B] text-sm">
                  <span>{isUrdu ? 'فی مسافر کرایہ' : 'Final Fare (per passenger)'}</span>
                  <span className="font-mono text-[#0E4D3A] tabular-nums">
                    PKR {fareSummary.individual.finalFarePerPassenger}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onBookRoute(pickup, dest, seatingGroup, passengerCount, 'shared')}
                className="w-full min-h-[48px] rounded-xl bg-[#0E4D3A] text-white text-sm font-semibold hover:bg-[#0B3E2F] transition-colors"
              >
                {isUrdu
                  ? `یہ روٹ بک کریں · PKR ${fareSummary.individual.finalFarePerPassenger} فی مسافر`
                  : `Book This Route · PKR ${fareSummary.individual.finalFarePerPassenger}/pax`}
              </button>
            </div>
          )}

          {/* Fair pricing rules summary */}
          <div className="rounded-xl bg-[#F6F8F6] border border-[#DCE3DF] p-3.5 text-[11px] text-[#52635B] space-y-1">
            <p className="font-semibold text-[#14201B]">
              {isUrdu ? 'کاروان کرایہ کے اصول' : 'Fair Pricing Promise'}
            </p>
            <p>
              {isUrdu
                ? `• زیادہ سے زیادہ ${maxCapacity} مسافر نشستیں (ڈرائیور الگ)۔ مشترکہ سواری میں ہر مسافر صرف اپنے فاصلے کا کرایہ دیتا ہے۔ فیملی / گروپ بکنگ میں پوری گاڑی کا صرف ایک مجموعی کرایہ وصول کیا جاتا ہے۔`
                : `• Max ${maxCapacity} passenger seats (driver separate). In shared Women/Men rides, each passenger pays only their own pickup-to-dropoff distance. In Group / Family bookings, you pay one total vehicle fare.`}
            </p>
          </div>
        </div>

        {/* Right Column: Live Road Route Preview + Shared Collection Table + Sample Fare Chart */}
        <div className="lg:col-span-5 space-y-4">
          {!sameSpot && (
            <div className="bg-white border border-[#DCE3DF] rounded-2xl p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-[#14201B]">
                  {isUrdu ? 'روٹ کا پیش نظارہ' : 'Route Preview'}
                </h2>
                <span className="text-[11px] font-medium text-[#52635B]">
                  {roadResult?.source === 'osrm'
                    ? isUrdu
                      ? 'اصل سڑک راستہ'
                      : 'OSRM road route'
                    : isUrdu
                      ? 'تخمینہ'
                      : 'Estimate mode'}
                </span>
              </div>
              <RideMap
                pickupLat={pickup.lat}
                pickupLng={pickup.lng}
                pickupLabel={isUrdu ? pickup.nameUr : pickup.name}
                destLat={dest.lat}
                destLng={dest.lng}
                destLabel={isUrdu ? dest.nameUr : dest.name}
                roadRoute={roadResult}
                onRetryRoute={() => setRoadRetryToken((n) => n + 1)}
                heightClass="h-56"
                language={language}
                showDistance
              />
            </div>
          )}

          {!sameSpot && roadResult && seatingGroup !== 'family' && rideType !== 'private' && sharedTable.length > 0 && (
            <div className="bg-white border border-[#DCE3DF] rounded-2xl p-5 space-y-3">
              <div>
                <h2 className="text-base font-bold text-[#14201B]">
                  {isUrdu
                    ? `مشترکہ کل وصولی (${roadResult.distanceKm} km)`
                    : `Shared Collection (${roadResult.distanceKm} km)`}
                </h2>
                <p className="text-xs text-[#52635B] mt-0.5">
                  {isUrdu
                    ? `ہر مسافر کا کرایہ PKR ${sharedTable[0].individualFare} (کم فاصلے والے مسافر کم ادا کرتے ہیں)`
                    : `Each at PKR ${sharedTable[0].individualFare} (shorter midway riders pay less)`}
                </p>
              </div>
              <div className="border border-[#DCE3DF] rounded-xl overflow-hidden">
                <table className="w-full text-xs">
                  <thead className="bg-[#F6F8F6] border-b border-[#DCE3DF] text-[#52635B]">
                    <tr>
                      <th className="py-2 px-3 text-start font-semibold">{isUrdu ? 'مسافر' : 'Passengers'}</th>
                      <th className="py-2 px-3 text-end font-semibold">{isUrdu ? 'فی مسافر' : 'Individual'}</th>
                      <th className="py-2 px-3 text-end font-semibold">{isUrdu ? 'کل وصولی' : 'Total'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DCE3DF]">
                    {sharedTable.map((row) => (
                      <tr
                        key={row.passengers}
                        className={row.passengers === passengerCount ? 'bg-[#E7F0EC]/80 font-bold' : ''}
                      >
                        <td className="py-1.5 px-3 tabular-nums">{row.passengers}</td>
                        <td className="py-1.5 px-3 text-end font-mono tabular-nums">Rs. {row.individualFare}</td>
                        <td className="py-1.5 px-3 text-end font-mono font-bold text-[#0E4D3A] tabular-nums">
                          Rs. {row.totalCollection}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="bg-white border border-[#DCE3DF] rounded-2xl p-5 space-y-3">
            <div>
              <h2 className="text-base font-bold text-[#14201B]">
                {isUrdu ? 'موجودہ کرایہ چارٹ' : 'Current Fare Chart'}
              </h2>
              <p className="text-xs text-[#52635B] mt-0.5 font-mono">
                {isUrdu
                  ? `کم از کم PKR ${config.minFarePkr} (${config.minDistanceKm}km) + PKR ${config.perKmRatePkr}/km`
                  : `Base PKR ${config.minFarePkr} (${config.minDistanceKm} km) + PKR ${config.perKmRatePkr}/km`}
              </p>
            </div>

            <div className="border border-[#DCE3DF] rounded-xl overflow-hidden">
              <table className="w-full text-xs">
                <thead className="bg-[#F6F8F6] border-b border-[#DCE3DF] text-[#52635B]">
                  <tr>
                    <th className="py-2.5 px-2.5 text-start font-semibold">
                      {isUrdu ? 'فاصلہ' : 'Distance'}
                    </th>
                    <th className="py-2.5 px-2 text-end font-semibold">
                      {isUrdu ? 'مشترکہ' : 'Shared/pax'}
                    </th>
                    <th className="py-2.5 px-2 text-end font-semibold">
                      {isUrdu ? 'پرائیویٹ' : 'Private'}
                    </th>
                    <th className="py-2.5 px-2.5 text-end font-semibold">
                      {isUrdu ? 'گروپ کل' : 'Group'}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DCE3DF]">
                  {sampleChart.map((row) => (
                    <tr key={row.distanceKm} className="hover:bg-[#F6F8F6]/60">
                      <td className="py-2 px-2.5 text-[#14201B] font-medium tabular-nums">
                        {row.label}
                      </td>
                      <td className="py-2 px-2 text-end font-mono font-bold text-[#0E4D3A] tabular-nums">
                        Rs. {row.farePkr}
                      </td>
                      <td className="py-2 px-2 text-end font-mono font-bold text-[#9A5806] tabular-nums">
                        Rs. {row.privateFarePkr}
                      </td>
                      <td className="py-2 px-2.5 text-end font-mono font-bold text-[#7C4A03] tabular-nums">
                        Rs. {row.groupFarePkr}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <p className="text-[11px] text-[#52635B]">
              {isUrdu
                ? 'نوٹ: پرائیویٹ اور گروپ کرایہ پوری گاڑی کا ایک کل کرایہ ہے (فی مسافر ضرب نہیں)۔ ایڈمن تبدیلی تمام کیلکولیٹرز پر فوراً لاگو ہوتی ہے۔'
                : 'Private & Group fares are provisional whole-vehicle tariffs (never multiplied by passengers). Admin edits apply live everywhere.'}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
