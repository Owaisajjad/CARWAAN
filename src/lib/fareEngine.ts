import type {
  FareRoundingMode,
  FareType,
  GroupPricingMode,
  PlatformSettings,
  PrivatePricingMode,
  RideType,
  SeatingGroup,
} from './types';

export interface FarePricingConfig {
  maxPassengerCapacity: number;
  // Shared Seat tariff (per passenger)
  minFarePkr: number;
  minDistanceKm: number;
  perKmRatePkr: number;
  roundingMode: FareRoundingMode;
  // Private Ride tariff (one reserved vehicle — provisional defaults, independent of shared)
  privatePricingMode: PrivatePricingMode;
  privateBaseFarePkr: number;
  privateMinDistanceKm: number;
  privatePerKmRatePkr: number;
  privateMinFarePkr: number;
  privateRoundingMode: FareRoundingMode;
  privateFareMultiplier: number;
  privateFixedFarePkr: number;
  // Group / Family vehicle tariff
  groupPricingMode: GroupPricingMode;
  groupFareMultiplier: number;
  groupFixedFarePkr: number;
  groupFixedPerKmPkr: number;
  // Offer bounds & promos
  maxOfferDeviationPercent: number;
  discountPercent: number;
  discountLabel: string;
  fuelCostPerKmPkr: number;
  pricingConfigVersion: string;
}

export const DEFAULT_FARE_CONFIG: FarePricingConfig = {
  maxPassengerCapacity: 8,
  minFarePkr: 40,
  minDistanceKm: 2,
  perKmRatePkr: 10,
  roundingMode: 'nearest_5',
  // Provisional Private Ride defaults (clearly labeled in Admin UI, separate from Shared Seat)
  privatePricingMode: 'base_per_km',
  privateBaseFarePkr: 120,
  privateMinDistanceKm: 2,
  privatePerKmRatePkr: 25,
  privateMinFarePkr: 150,
  privateRoundingMode: 'nearest_10',
  privateFareMultiplier: 2.5,
  privateFixedFarePkr: 250,
  groupPricingMode: 'multiplier',
  groupFareMultiplier: 2,
  groupFixedFarePkr: 140,
  groupFixedPerKmPkr: 0,
  maxOfferDeviationPercent: 30,
  discountPercent: 0,
  discountLabel: '',
  fuelCostPerKmPkr: 8,
  pricingConfigVersion: 'v2-shared-private-default',
};

export interface SmartFareBreakdown {
  distanceKm: number;
  minFarePkr: number;
  minDistanceKm: number;
  extraKm: number;
  perKmRatePkr: number;
  extraFareRaw: number;
  subtotalRaw: number;
  discountPercent: number;
  discountLabel: string;
  discountAmountRaw: number;
  afterDiscountRaw: number;
  roundingMode: FareRoundingMode;
  roundingDelta: number;
  finalFarePerPassenger: number;
  estimatedDurationMin: number;
}

export interface PrivateVehicleFareBreakdown {
  distanceKm: number;
  mode: PrivatePricingMode;
  baseFarePkr: number;
  minDistanceKm: number;
  perKmRatePkr: number;
  minFarePkr: number;
  extraKm: number;
  extraFareRaw: number;
  multiplier: number;
  fixedFarePkr: number;
  sharedReferenceFare: number;
  subtotalRaw: number;
  discountPercent: number;
  discountLabel: string;
  discountAmountRaw: number;
  afterDiscountRaw: number;
  minFloorApplied: boolean;
  rawTotalBeforeRounding: number;
  roundingMode: FareRoundingMode;
  roundingDelta: number;
  totalVehicleFare: number;
  estimatedDurationMin: number;
}

export interface GroupVehicleFareBreakdown {
  distanceKm: number;
  mode: GroupPricingMode;
  individualFarePerPassenger: number;
  multiplier: number;
  fixedBaseFarePkr: number;
  fixedPerKmPkr: number;
  extraKm: number;
  discountPercent: number;
  discountLabel: string;
  discountAmountRaw: number;
  rawTotalBeforeRounding: number;
  roundingMode: FareRoundingMode;
  roundingDelta: number;
  totalVehicleFare: number;
  estimatedDurationMin: number;
}

export function isReservedVehicleBooking(booking: {
  rideType?: RideType | string;
  seatingGroup?: SeatingGroup | string;
  fareType?: FareType | string;
}): boolean {
  return (
    booking.fareType === 'per_vehicle' ||
    booking.rideType === 'private' ||
    booking.seatingGroup === 'family'
  );
}

export function resolveFareConfig(settings?: Partial<PlatformSettings> | null): FarePricingConfig {
  const rounding: FareRoundingMode =
    settings?.roundingMode === 'nearest_5' ||
    settings?.roundingMode === 'nearest_10' ||
    settings?.roundingMode === 'exact'
      ? settings.roundingMode
      : DEFAULT_FARE_CONFIG.roundingMode;

  const privateRounding: FareRoundingMode =
    settings?.privateRoundingMode === 'nearest_5' ||
    settings?.privateRoundingMode === 'nearest_10' ||
    settings?.privateRoundingMode === 'exact'
      ? settings.privateRoundingMode
      : DEFAULT_FARE_CONFIG.privateRoundingMode;

  const privateMode: PrivatePricingMode =
    settings?.privatePricingMode === 'base_per_km' ||
    settings?.privatePricingMode === 'multiplier' ||
    settings?.privatePricingMode === 'fixed'
      ? settings.privatePricingMode
      : DEFAULT_FARE_CONFIG.privatePricingMode;

  const groupMode: GroupPricingMode =
    settings?.groupPricingMode === 'fixed' || settings?.groupPricingMode === 'multiplier'
      ? settings.groupPricingMode
      : DEFAULT_FARE_CONFIG.groupPricingMode;

  const num = (val: unknown, fallback: number, min: number, max: number, decimals = 0): number => {
    if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
    const clamped = Math.min(max, Math.max(min, val));
    if (decimals <= 0) return Math.round(clamped);
    const f = 10 ** decimals;
    return Math.round(clamped * f) / f;
  };

  return {
    maxPassengerCapacity: num(settings?.maxPassengerCapacity, DEFAULT_FARE_CONFIG.maxPassengerCapacity, 1, 12, 0),
    minFarePkr: num(settings?.minFarePkr, DEFAULT_FARE_CONFIG.minFarePkr, 10, 500, 0),
    minDistanceKm: num(settings?.minDistanceKm, DEFAULT_FARE_CONFIG.minDistanceKm, 0.5, 20, 1),
    perKmRatePkr: num(settings?.perKmRatePkr, DEFAULT_FARE_CONFIG.perKmRatePkr, 0, 200, 1),
    roundingMode: rounding,
    privatePricingMode: privateMode,
    privateBaseFarePkr: num(settings?.privateBaseFarePkr, DEFAULT_FARE_CONFIG.privateBaseFarePkr, 0, 10000, 0),
    privateMinDistanceKm: num(settings?.privateMinDistanceKm, DEFAULT_FARE_CONFIG.privateMinDistanceKm, 0.5, 20, 1),
    privatePerKmRatePkr: num(settings?.privatePerKmRatePkr, DEFAULT_FARE_CONFIG.privatePerKmRatePkr, 0, 500, 1),
    privateMinFarePkr: num(settings?.privateMinFarePkr, DEFAULT_FARE_CONFIG.privateMinFarePkr, 0, 10000, 0),
    privateRoundingMode: privateRounding,
    privateFareMultiplier: num(settings?.privateFareMultiplier, DEFAULT_FARE_CONFIG.privateFareMultiplier, 1, 10, 1),
    privateFixedFarePkr: num(settings?.privateFixedFarePkr, DEFAULT_FARE_CONFIG.privateFixedFarePkr, 0, 20000, 0),
    groupPricingMode: groupMode,
    groupFareMultiplier: num(settings?.groupFareMultiplier, DEFAULT_FARE_CONFIG.groupFareMultiplier, 1, 10, 1),
    groupFixedFarePkr: num(settings?.groupFixedFarePkr, DEFAULT_FARE_CONFIG.groupFixedFarePkr, 0, 10000, 0),
    groupFixedPerKmPkr: num(settings?.groupFixedPerKmPkr, DEFAULT_FARE_CONFIG.groupFixedPerKmPkr, 0, 200, 1),
    maxOfferDeviationPercent: num(
      settings?.maxOfferDeviationPercent,
      DEFAULT_FARE_CONFIG.maxOfferDeviationPercent,
      5,
      100,
      0,
    ),
    discountPercent: num(settings?.discountPercent, DEFAULT_FARE_CONFIG.discountPercent, 0, 50, 1),
    discountLabel: typeof settings?.discountLabel === 'string' ? settings.discountLabel.trim().slice(0, 60) : '',
    fuelCostPerKmPkr: num(settings?.fuelCostPerKmPkr, DEFAULT_FARE_CONFIG.fuelCostPerKmPkr, 0, 100, 1),
    pricingConfigVersion:
      typeof settings?.pricingConfigVersion === 'string' && settings.pricingConfigVersion.trim()
        ? settings.pricingConfigVersion.trim().slice(0, 64)
        : DEFAULT_FARE_CONFIG.pricingConfigVersion,
  };
}

export function clampPassengerCount(count: number, config: FarePricingConfig = DEFAULT_FARE_CONFIG): number {
  const maxCap = Math.max(1, config.maxPassengerCapacity || 8);
  if (!Number.isFinite(count)) return 1;
  return Math.max(1, Math.min(maxCap, Math.round(count)));
}

export function applyRounding(value: number, mode: FareRoundingMode): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  if (mode === 'nearest_5') return Math.round(value / 5) * 5;
  if (mode === 'nearest_10') return Math.round(value / 10) * 10;
  return Math.round(value);
}

/**
 * Estimates local urban rickshaw travel time from road distance when routing duration is unavailable.
 * Uses a modest ~22 km/h Nowshera city average with 2 min pickup/traffic buffer.
 */
export function estimateDurationMinutes(distanceKm: number, roadDurationMin?: number | null): number {
  if (typeof roadDurationMin === 'number' && Number.isFinite(roadDurationMin) && roadDurationMin > 0) {
    return Math.max(2, Math.round(roadDurationMin));
  }
  if (!Number.isFinite(distanceKm) || distanceKm <= 0) return 0;
  return Math.max(3, Math.round((distanceKm / 22) * 60 + 2));
}

export function calculateSmartFare(
  distanceKm: number,
  config: FarePricingConfig = DEFAULT_FARE_CONFIG,
  roadDurationMin?: number | null,
): SmartFareBreakdown {
  const safeDist = Number.isFinite(distanceKm) && distanceKm > 0 ? Math.round(distanceKm * 10) / 10 : 0;
  const extraKm = safeDist > config.minDistanceKm ? Math.round((safeDist - config.minDistanceKm) * 10) / 10 : 0;
  const extraFareRaw = Math.round(extraKm * config.perKmRatePkr * 100) / 100;
  const subtotalRaw = Math.max(0, Math.round((config.minFarePkr + extraFareRaw) * 100) / 100);
  const discountAmountRaw =
    config.discountPercent > 0 ? Math.round(((subtotalRaw * config.discountPercent) / 100) * 100) / 100 : 0;
  const afterDiscountRaw = Math.max(0, Math.round((subtotalRaw - discountAmountRaw) * 100) / 100);
  const finalFarePerPassenger = safeDist > 0 ? Math.max(0, applyRounding(afterDiscountRaw, config.roundingMode)) : 0;
  const roundingDelta =
    safeDist > 0 ? Math.round((finalFarePerPassenger - afterDiscountRaw) * 100) / 100 : 0;

  return {
    distanceKm: safeDist,
    minFarePkr: config.minFarePkr,
    minDistanceKm: config.minDistanceKm,
    extraKm,
    perKmRatePkr: config.perKmRatePkr,
    extraFareRaw,
    subtotalRaw,
    discountPercent: config.discountPercent,
    discountLabel: config.discountLabel,
    discountAmountRaw,
    afterDiscountRaw,
    roundingMode: config.roundingMode,
    roundingDelta,
    finalFarePerPassenger,
    estimatedDurationMin: estimateDurationMinutes(safeDist, roadDurationMin),
  };
}

/**
 * Computes the single TOTAL reserved-vehicle fare for a Private Ride.
 * Uses dedicated Private Ride pricing config and NEVER multiplies by passengerCount.
 */
export function calculatePrivateVehicleFare(
  distanceKm: number,
  config: FarePricingConfig = DEFAULT_FARE_CONFIG,
  roadDurationMin?: number | null,
): PrivateVehicleFareBreakdown {
  const safeDist = Number.isFinite(distanceKm) && distanceKm > 0 ? Math.round(distanceKm * 10) / 10 : 0;
  const shared = calculateSmartFare(safeDist, config, roadDurationMin);
  const extraKm =
    safeDist > config.privateMinDistanceKm
      ? Math.round((safeDist - config.privateMinDistanceKm) * 10) / 10
      : 0;

  let extraFareRaw = 0;
  let subtotalRaw = 0;
  let discountAmountRaw = 0;
  let afterDiscountRaw = 0;

  if (config.privatePricingMode === 'fixed') {
    subtotalRaw = config.privateFixedFarePkr;
    discountAmountRaw =
      config.discountPercent > 0 ? Math.round(((subtotalRaw * config.discountPercent) / 100) * 100) / 100 : 0;
    afterDiscountRaw = Math.max(0, Math.round((subtotalRaw - discountAmountRaw) * 100) / 100);
  } else if (config.privatePricingMode === 'multiplier') {
    subtotalRaw = Math.max(0, Math.round(shared.finalFarePerPassenger * config.privateFareMultiplier * 100) / 100);
    // Shared fare already reflects discountPercent, so don't double-discount here
    afterDiscountRaw = subtotalRaw;
  } else {
    // Default dedicated Private Ride model: base + extra km * privatePerKmRatePkr
    extraFareRaw = Math.round(extraKm * config.privatePerKmRatePkr * 100) / 100;
    subtotalRaw = Math.max(0, Math.round((config.privateBaseFarePkr + extraFareRaw) * 100) / 100);
    discountAmountRaw =
      config.discountPercent > 0 ? Math.round(((subtotalRaw * config.discountPercent) / 100) * 100) / 100 : 0;
    afterDiscountRaw = Math.max(0, Math.round((subtotalRaw - discountAmountRaw) * 100) / 100);
  }

  const minFloorApplied = safeDist > 0 && afterDiscountRaw < config.privateMinFarePkr;
  const rawTotalBeforeRounding = safeDist > 0 ? Math.max(config.privateMinFarePkr, afterDiscountRaw) : 0;
  const totalVehicleFare =
    safeDist > 0 ? Math.max(0, applyRounding(rawTotalBeforeRounding, config.privateRoundingMode)) : 0;
  const roundingDelta =
    safeDist > 0 ? Math.round((totalVehicleFare - rawTotalBeforeRounding) * 100) / 100 : 0;

  return {
    distanceKm: safeDist,
    mode: config.privatePricingMode,
    baseFarePkr: config.privateBaseFarePkr,
    minDistanceKm: config.privateMinDistanceKm,
    perKmRatePkr: config.privatePerKmRatePkr,
    minFarePkr: config.privateMinFarePkr,
    extraKm,
    extraFareRaw,
    multiplier: config.privateFareMultiplier,
    fixedFarePkr: config.privateFixedFarePkr,
    sharedReferenceFare: shared.finalFarePerPassenger,
    subtotalRaw,
    discountPercent: config.privatePricingMode === 'multiplier' ? 0 : config.discountPercent,
    discountLabel: config.discountLabel,
    discountAmountRaw,
    afterDiscountRaw,
    minFloorApplied,
    rawTotalBeforeRounding,
    roundingMode: config.privateRoundingMode,
    roundingDelta,
    totalVehicleFare,
    estimatedDurationMin: shared.estimatedDurationMin,
  };
}

/**
 * Computes the single TOTAL vehicle fare for a Group / Family booking (1..maxPassengerCapacity).
 * Never multiplies the individual fare by passengerCount!
 */
export function calculateGroupVehicleFare(
  distanceKm: number,
  config: FarePricingConfig = DEFAULT_FARE_CONFIG,
  roadDurationMin?: number | null,
): GroupVehicleFareBreakdown {
  const individual = calculateSmartFare(distanceKm, config, roadDurationMin);
  const safeDist = individual.distanceKm;
  const extraKm = individual.extraKm;

  if (config.groupPricingMode === 'fixed') {
    const subtotalRaw = Math.max(
      0,
      Math.round((config.groupFixedFarePkr + extraKm * config.groupFixedPerKmPkr) * 100) / 100,
    );
    const discountAmountRaw =
      config.discountPercent > 0 ? Math.round(((subtotalRaw * config.discountPercent) / 100) * 100) / 100 : 0;
    const rawTotalBeforeRounding = Math.max(0, Math.round((subtotalRaw - discountAmountRaw) * 100) / 100);
    const totalVehicleFare = safeDist > 0 ? Math.max(0, applyRounding(rawTotalBeforeRounding, config.roundingMode)) : 0;
    const roundingDelta = safeDist > 0 ? Math.round((totalVehicleFare - rawTotalBeforeRounding) * 100) / 100 : 0;

    return {
      distanceKm: safeDist,
      mode: 'fixed',
      individualFarePerPassenger: individual.finalFarePerPassenger,
      multiplier: config.groupFareMultiplier,
      fixedBaseFarePkr: config.groupFixedFarePkr,
      fixedPerKmPkr: config.groupFixedPerKmPkr,
      extraKm,
      discountPercent: config.discountPercent,
      discountLabel: config.discountLabel,
      discountAmountRaw,
      rawTotalBeforeRounding,
      roundingMode: config.roundingMode,
      roundingDelta,
      totalVehicleFare,
      estimatedDurationMin: individual.estimatedDurationMin,
    };
  }

  // Default: multiplier of the rounded individual passenger fare (e.g., PKR 75 × 2 = PKR 150 total)
  const rawTotalBeforeRounding = Math.max(
    0,
    Math.round(individual.finalFarePerPassenger * config.groupFareMultiplier * 100) / 100,
  );
  const totalVehicleFare = safeDist > 0 ? Math.max(0, applyRounding(rawTotalBeforeRounding, config.roundingMode)) : 0;
  const roundingDelta = safeDist > 0 ? Math.round((totalVehicleFare - rawTotalBeforeRounding) * 100) / 100 : 0;

  return {
    distanceKm: safeDist,
    mode: 'multiplier',
    individualFarePerPassenger: individual.finalFarePerPassenger,
    multiplier: config.groupFareMultiplier,
    fixedBaseFarePkr: config.groupFixedFarePkr,
    fixedPerKmPkr: config.groupFixedPerKmPkr,
    extraKm,
    discountPercent: config.discountPercent,
    discountLabel: config.discountLabel,
    discountAmountRaw: 0,
    rawTotalBeforeRounding,
    roundingMode: config.roundingMode,
    roundingDelta,
    totalVehicleFare,
    estimatedDurationMin: individual.estimatedDurationMin,
  };
}

/**
 * Computes fare summary for any booking combination of seatingGroup × rideType.
 * - Group / Family ('family'): ONE reserved-vehicle group fare (never multiplied by passengerCount).
 * - Private Ride (rideType === 'private', for 'women' or 'men'): ONE dedicated private vehicle fare (never multiplied by passengerCount).
 * - Shared Seat ('women' / 'men' with rideType 'shared' or 'scheduled'): perPassengerFare × passengerCount = totalCollection.
 */
export function calculateBookingFareSummary(
  distanceKm: number,
  seatingGroup: SeatingGroup,
  passengerCount: number,
  config: FarePricingConfig = DEFAULT_FARE_CONFIG,
  roadDurationMin?: number | null,
  rideType: RideType = 'shared',
) {
  const safeCount = clampPassengerCount(passengerCount, config);
  const individual = calculateSmartFare(distanceKm, config, roadDurationMin);

  if (seatingGroup === 'family') {
    const group = calculateGroupVehicleFare(distanceKm, config, roadDurationMin);
    return {
      isGroup: true,
      isPrivate: false,
      isReservedVehicle: true,
      fareType: 'per_vehicle' as FareType,
      rideType,
      seatingGroup,
      passengerCount: safeCount,
      perPassengerFare: null as number | null,
      vehicleFare: group.totalVehicleFare,
      totalCollection: group.totalVehicleFare,
      suggestedFareToStore: group.totalVehicleFare,
      pricingConfigVersion: config.pricingConfigVersion,
      individual,
      privateFare: null as PrivateVehicleFareBreakdown | null,
      group,
    };
  }

  if (rideType === 'private') {
    const privateFare = calculatePrivateVehicleFare(distanceKm, config, roadDurationMin);
    return {
      isGroup: false,
      isPrivate: true,
      isReservedVehicle: true,
      fareType: 'per_vehicle' as FareType,
      rideType,
      seatingGroup,
      passengerCount: safeCount,
      perPassengerFare: null as number | null,
      vehicleFare: privateFare.totalVehicleFare,
      totalCollection: privateFare.totalVehicleFare,
      suggestedFareToStore: privateFare.totalVehicleFare,
      pricingConfigVersion: config.pricingConfigVersion,
      individual,
      privateFare,
      group: null as GroupVehicleFareBreakdown | null,
    };
  }

  const totalCollection = Math.max(0, individual.finalFarePerPassenger * safeCount);
  return {
    isGroup: false,
    isPrivate: false,
    isReservedVehicle: false,
    fareType: 'per_passenger' as FareType,
    rideType,
    seatingGroup,
    passengerCount: safeCount,
    perPassengerFare: individual.finalFarePerPassenger,
    vehicleFare: null as number | null,
    totalCollection,
    suggestedFareToStore: individual.finalFarePerPassenger,
    pricingConfigVersion: config.pricingConfigVersion,
    individual,
    privateFare: null as PrivateVehicleFareBreakdown | null,
    group: null as GroupVehicleFareBreakdown | null,
  };
}

/**
 * Produces a compact immutable JSON snapshot (<= 550 chars) stored on new bookings
 * so historical confirmed fares are never recalculated when admin pricing changes.
 */
export function buildFareBreakdownSnapshot(
  summary: ReturnType<typeof calculateBookingFareSummary>,
): string {
  const payload = summary.isGroup && summary.group
    ? {
        t: 'group_vehicle',
        m: summary.group.mode,
        km: summary.group.distanceKm,
        pax: summary.passengerCount,
        mult: summary.group.multiplier,
        fix: summary.group.fixedBaseFarePkr,
        pkm: summary.group.fixedPerKmPkr,
        disc: summary.group.discountPercent,
        rnd: summary.group.roundingMode,
        tot: summary.group.totalVehicleFare,
        v: summary.pricingConfigVersion,
      }
    : summary.isPrivate && summary.privateFare
      ? {
          t: 'private_vehicle',
          m: summary.privateFare.mode,
          km: summary.privateFare.distanceKm,
          pax: summary.passengerCount,
          base: summary.privateFare.baseFarePkr,
          md: summary.privateFare.minDistanceKm,
          pkm: summary.privateFare.perKmRatePkr,
          min: summary.privateFare.minFarePkr,
          mult: summary.privateFare.multiplier,
          fix: summary.privateFare.fixedFarePkr,
          disc: summary.privateFare.discountPercent,
          rnd: summary.privateFare.roundingMode,
          tot: summary.privateFare.totalVehicleFare,
          v: summary.pricingConfigVersion,
        }
      : {
          t: 'shared_seat',
          km: summary.individual.distanceKm,
          pax: summary.passengerCount,
          min: summary.individual.minFarePkr,
          md: summary.individual.minDistanceKm,
          pkm: summary.individual.perKmRatePkr,
          disc: summary.individual.discountPercent,
          rnd: summary.individual.roundingMode,
          pp: summary.individual.finalFarePerPassenger,
          tot: summary.totalCollection,
          v: summary.pricingConfigVersion,
        };
  return JSON.stringify(payload).slice(0, 580);
}

/**
 * Computes allowed driver counter-offer range based on admin maxOfferDeviationPercent.
 */
export function computeOfferBounds(
  proposedFare: number,
  config: FarePricingConfig = DEFAULT_FARE_CONFIG,
): { minFare: number; maxFare: number; deviationPercent: number } {
  const safeProposed = Math.max(20, Math.round(proposedFare));
  const pct = Math.min(100, Math.max(5, config.maxOfferDeviationPercent || 30));
  const minFare = Math.max(20, Math.round((safeProposed * (100 - pct)) / 100));
  const maxFare = Math.max(minFare, Math.round((safeProposed * (100 + pct)) / 100));
  return { minFare, maxFare, deviationPercent: pct };
}

export function buildSharedCollectionTable(
  distanceKm: number,
  config: FarePricingConfig = DEFAULT_FARE_CONFIG,
) {
  const individualFare = calculateSmartFare(distanceKm, config).finalFarePerPassenger;
  const maxCap = Math.max(1, config.maxPassengerCapacity || 8);
  return Array.from({ length: maxCap }, (_, idx) => {
    const passengers = idx + 1;
    return {
      passengers,
      individualFare,
      totalCollection: individualFare * passengers,
    };
  });
}

export const SAMPLE_FARE_DISTANCES = [2, 3, 4, 5, 6, 8, 10, 12, 15];

export function buildSampleFareChart(config: FarePricingConfig) {
  return SAMPLE_FARE_DISTANCES.map((km) => ({
    label: km === config.minDistanceKm ? `1–${km} km` : `${km} km`,
    distanceKm: km,
    farePkr: calculateSmartFare(km, config).finalFarePerPassenger,
    privateFarePkr: calculatePrivateVehicleFare(km, config).totalVehicleFare,
    groupFarePkr: calculateGroupVehicleFare(km, config).totalVehicleFare,
  }));
}

export function roundingModeLabel(mode: FareRoundingMode, isUrdu = false): string {
  if (mode === 'nearest_5') return isUrdu ? 'قریب ترین 5 روپے' : 'Nearest PKR 5';
  if (mode === 'nearest_10') return isUrdu ? 'قریب ترین 10 روپے' : 'Nearest PKR 10';
  return isUrdu ? 'اصل رقم (PKR 1)' : 'Exact (PKR 1)';
}

/**
 * Single source of truth for trip revenue collection on a booking record.
 * - Reserved vehicle (Private Ride OR Group / Family OR fareType === 'per_vehicle'):
 *   ONE reserved-vehicle fare (never multiplied by passengerCount).
 * - Shared ('women' / 'men' with rideType !== 'private'): finalFare × passengerCount.
 */
export function calculateBookingCollection(booking: {
  seatingGroup: SeatingGroup;
  rideType?: RideType;
  fareType?: FareType;
  finalFare?: number;
  passengerCount?: number;
}): number {
  const fare = typeof booking.finalFare === 'number' && Number.isFinite(booking.finalFare)
    ? Math.max(0, booking.finalFare)
    : 0;
  if (isReservedVehicleBooking(booking)) return fare;
  const pax =
    typeof booking.passengerCount === 'number' && Number.isFinite(booking.passengerCount)
      ? Math.max(1, Math.round(booking.passengerCount))
      : 1;
  return fare * pax;
}

export function dedupeBookingsById<T extends { id: string }>(bookings: T[]): T[] {
  return Array.from(new Map(bookings.map((b) => [b.id, b])).values());
}
