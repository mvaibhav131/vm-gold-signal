import {
  EVIDENCE_MIN_SAMPLE,
  EVIDENCE_NORMAL_SAMPLE,
  GRADE_THRESHOLDS,
  QUALITY_GROUPS,
  TIMEFRAME_MS,
  type QualityGroup,
  type StrategyKey,
} from '@vmgs/core';
import {
  exitProfileSchema,
  gateModeSchema,
  macroImportanceSchema,
  regimeSchema,
  semverSchema,
  timeframeSchema,
} from '@vmgs/contracts';
import { z } from 'zod';

import { canonicalJson, sha256Hex } from './canonical';

// Config of a strategy version, `v0.1.0` (02_Signal_Engine section 17 gives the excerpt this follows,
// key for key). The numbers are hypotheses: they may be tuned only on the training and validation
// splits, and every change creates a new immutable strategy version.
// This phase holds the decisions of a strategy: timeframes, gates, quality weights, policy, advisory
// defaults, risk and exit, and the rules of strategies A to E. The numeric definitions of indicators
// and primitives (swing pivots, displacement, trendline tolerances, ...) are added with the phase that
// implements them, as new sections with their own defaults.

const positive = z.number().positive();
const atrMultiple = z.number().positive().max(20);
const fraction = z.number().gt(0).max(1);
const candleCount = z.int().positive().max(1000);
const minutes = z.int().nonnegative().max(1440);

const timeframesSchema = z
  .strictObject({ entry: timeframeSchema, context: timeframeSchema, bias: timeframeSchema })
  .refine(
    (t) =>
      TIMEFRAME_MS[t.entry] < TIMEFRAME_MS[t.context] &&
      TIMEFRAME_MS[t.context] < TIMEFRAME_MS[t.bias],
    'timeframes must grow from entry to context to bias',
  );

/** Blocking gates (section 6) and the news window of the NEWS_WINDOW flag. */
export const gatesConfigSchema = z.strictObject({
  maxTickAgeSec: positive,
  maxClockSkewSec: positive,
  maxSpreadUsd: positive,
  /** Largest spread as a share of the stop distance. */
  maxSpreadToStop: fraction,
  gapRecoveryCandles: candleCount,
  /** Allowed stop distance as [min, max] multiples of ATR(5m). */
  stopAtr: z
    .tuple([atrMultiple, atrMultiple])
    .refine(([min, max]) => min < max, 'stopAtr must be [min, max] with min below max'),
  tp1MaxAtr: atrMultiple,
  newsWindow: z.strictObject({
    before: minutes,
    after: minutes,
    impact: z.array(macroImportanceSchema).min(1),
    currency: z.array(z.string().regex(/^[A-Z]{3}$/, 'ISO currency code')).min(1),
  }),
});
export type GatesConfig = z.infer<typeof gatesConfigSchema>;

const groupWeights = Object.fromEntries(QUALITY_GROUPS.map((group) => [group, fraction])) as Record<
  QualityGroup,
  typeof fraction
>;

/** Quality score (section 8): the threshold, the data coverage needed and the group weights (sum 1). */
export const qualityConfigSchema = z.strictObject({
  // Grades start at 65, so a lower threshold would let through a setup that has no grade.
  min: z.number().min(GRADE_THRESHOLDS.moderate).max(100),
  minCoverage: fraction,
  weights: z
    .strictObject(groupWeights)
    .refine(
      (weights) => Math.abs(Object.values(weights).reduce((sum, w) => sum + w, 0) - 1) < 1e-9,
      'weights must add up to 1',
    ),
});
export type QualityConfig = z.infer<typeof qualityConfigSchema>;

/** Rule C10 as data: signals are never throttled, and a setup produces at most one signal. */
export const policyConfigSchema = z.strictObject({
  throttles: z.literal('none'),
  dedupe: z.literal('per_setup_instance'),
});

/** Default owner mode of each advisory flag. By default every flag only warns. */
export const advisoryConfigSchema = z.strictObject({
  newsWindow: gateModeSchema,
  rollover: gateModeSchema,
  offHours: gateModeSchema,
  nearLevel: gateModeSchema,
});

/** Entry, fill and exit model (section 9). The live engine only chooses among fixed exit profiles. */
export const riskConfigSchema = z.strictObject({
  exitProfile: exitProfileSchema,
  simSlippageUsd: z.number().nonnegative(),
  /** The owner places the order this long after the signal (seconds); 0 is the confirming tick. */
  execDelaySec: z.number().nonnegative(),
  commissionUsdPerOz: z.number().nonnegative(),
  entryValidSec: z.int().positive(),
  /** maxValidEntry = entry + min(maxChaseAtr x ATR(5m), maxChaseRiskFraction x risk distance). */
  maxChaseAtr: atrMultiple,
  maxChaseRiskFraction: fraction,
  timeStopMin: z.int().positive(),
});
export type RiskConfig = z.infer<typeof riskConfigSchema>;

/** Rule C6: no win rate below 30 resolved trades, a "low sample" label below 100. Fixed, kept for the record. */
export const statsConfigSchema = z.strictObject({
  minN: z.literal(EVIDENCE_MIN_SAMPLE),
  lowSampleBelow: z.literal(EVIDENCE_NORMAL_SAMPLE),
});

const acceptedRegimes = z
  .array(regimeSchema)
  .min(1)
  .refine((regimes) => new Set(regimes).size === regimes.length, 'duplicate regime');

const stopBufferAtr = atrMultiple;

const commonShape = {
  version: semverSchema,
  acceptedRegimes,
  timeframes: timeframesSchema,
  gates: gatesConfigSchema,
  quality: qualityConfigSchema,
  policy: policyConfigSchema,
  advisory: advisoryConfigSchema,
  risk: riskConfigSchema,
  stats: statsConfigSchema,
};

const trendPullbackSchema = z.strictObject({
  strategyKey: z.literal('trend_pullback'),
  ...commonShape,
  params: z.strictObject({
    emaSlopeHours: z.int().positive(),
    rsiPullbackMax: z.number().min(0).max(100),
    rsiLookbackCandles: candleCount,
    rsiRiseLookbackCandles: candleCount,
    macdRisingCandles: candleCount,
    stopBufferAtr,
  }),
});

const sweepReversalSchema = z.strictObject({
  strategyKey: z.literal('sweep_reversal'),
  ...commonShape,
  params: z.strictObject({
    triggerWithinCandles: candleCount,
    // In a trend, a reversal is accepted only together with a 15m CHoCH in the reversal direction.
    requireChochInTrend: z.boolean(),
    stopBufferAtr,
  }),
});

const squeezeRetestSchema = z.strictObject({
  strategyKey: z.literal('squeeze_retest'),
  ...commonShape,
  params: z.strictObject({
    squeezeMinCandles15m: candleCount,
    donchianPeriod: candleCount,
    breakoutMinAtr: atrMultiple,
    retestWithinCandles: candleCount,
    retestMaxDistanceAtr: atrMultiple,
    stopBufferAtr,
  }),
});

const trendlineRetestSchema = z.strictObject({
  strategyKey: z.literal('trendline_retest'),
  ...commonShape,
  params: z.strictObject({
    minTouches: z.int().min(2).max(20),
    maxAdx1hAgainst: z.number().positive().max(100),
    breakMinAtr: atrMultiple,
    breakMinBodyFraction: fraction,
    retestWithinCandles: candleCount,
    retestMaxDistanceAtr: atrMultiple,
    retestMinWickFraction: fraction,
    retestMinRsi: z.number().min(0).max(100),
    stopBufferAtr,
  }),
});

const patternBreakoutSchema = z.strictObject({
  strategyKey: z.literal('pattern_breakout'),
  ...commonShape,
  params: z.strictObject({
    retestWithinCandles: candleCount,
    stopBufferAtr,
    // Below this measured-move multiple of the risk the setup produces no signal.
    minMeasuredMoveR: positive,
  }),
});

// Strategy F: it decides once an hour from the 1h trend and has no rule of its own beyond the averages and the stop.
const hourlyTrendSchema = z.strictObject({
  strategyKey: z.literal('hourly_trend'),
  ...commonShape,
  params: z
    .strictObject({
      emaFast: candleCount,
      emaMid: candleCount,
      emaSlow: candleCount,
      atrPeriod: candleCount,
      // The stop, in ATR(1h) from the price.
      stopAtr1h: atrMultiple,
      // How often it decides, in minutes (a multiple of 5 that divides an hour).
      everyMin: z.int().min(5).max(60),
    })
    .refine(
      (p) => p.emaFast < p.emaMid && p.emaMid < p.emaSlow,
      'the averages must grow from fast to middle to slow',
    )
    .refine((p) => p.everyMin % 5 === 0 && 60 % p.everyMin === 0, 'everyMin must divide an hour'),
});

// Strategy G: nine votes on the close of a 5m candle, a stop beyond the swing and as far as the first target. It speaks in the session only.
const confluenceSchema = z.strictObject({
  strategyKey: z.literal('confluence'),
  ...commonShape,
  params: z
    .strictObject({
      emaFast: candleCount,
      emaMid: candleCount,
      emaSlow: candleCount,
      rsiPeriod: candleCount,
      atrPeriod: candleCount,
      adxPeriod: candleCount,
      // How many of the nine votes must agree.
      minVotes: z.int().min(1).max(9),
      minBodyAtr: atrMultiple,
      // ATR(5m) over its average of the last day, at least.
      atrFloor: z.number().min(0).max(5),
      swingCandles: candleCount,
      stopBufferAtr,
      minStopAtr: atrMultiple,
      maxStopAtr: atrMultiple,
      maxStopUsd: positive,
      // At most one setup for each side in a slot of this many minutes.
      slotMin: z.int().min(5).max(1440),
      // The session in which it speaks, in minutes of the UTC day.
      sessionFromMin: minutes,
      sessionToMin: minutes,
    })
    .refine(
      (p) => p.emaFast < p.emaMid && p.emaMid < p.emaSlow,
      'the averages must grow from fast to middle to slow',
    )
    .refine((p) => p.minStopAtr < p.maxStopAtr, 'minStopAtr must be below maxStopAtr')
    .refine(
      (p) => p.slotMin % 5 === 0 && 1440 % p.slotMin === 0,
      'slotMin must be a multiple of 5 that divides a day',
    )
    .refine((p) => p.sessionFromMin < p.sessionToMin, 'the session must end after it starts'),
});

// The four paper strategies of 3 December 2026 (H to K of 02_Signal_Engine section 7.8): each reads one family of indicators, with its
// stop in ATR(5m) and no limit in dollars, so that they speak in any volatility and their results can be told apart.

// Strategy H: the reaction of a 5m candle at the support and resistance of the day (the day before, the Asian range, the day so far, the round numbers).
const levelReactionSchema = z.strictObject({
  strategyKey: z.literal('level_reaction'),
  ...commonShape,
  params: z
    .strictObject({
      atrPeriod: candleCount,
      rsiPeriod: candleCount,
      adxPeriod: candleCount,
      touchAtr: atrMultiple,
      maxPenetrationAtr: atrMultiple,
      minWickRatio: fraction,
      closeZone: fraction,
      minRangeAtr: atrMultiple,
      rsiRoom: z.number().min(0).max(50),
      maxAdx: z.number().positive().max(100),
      stopBufferAtr,
      minStopAtr: atrMultiple,
      maxStopAtr: atrMultiple,
      roundStep: positive,
      minLevelAgeCandles: z.int().nonnegative().max(1000),
      // The trading day starts at this minute of the UTC day; the Asian range ends at this minute.
      dayStartMin: z.int().nonnegative().max(1439),
      asianToMin: z.int().positive().max(1440),
    })
    .refine((p) => p.minStopAtr < p.maxStopAtr, 'minStopAtr must be below maxStopAtr'),
});

// Strategy K: Supertrend, MACD histogram over zero, the 5m averages, ADX and the 1h trend point one way.
const trendMomentumSchema = z.strictObject({
  strategyKey: z.literal('trend_momentum'),
  ...commonShape,
  params: z
    .strictObject({
      emaFast: candleCount,
      emaMid: candleCount,
      atrPeriod: candleCount,
      adxPeriod: candleCount,
      supertrendPeriod: candleCount,
      supertrendMultiplier: atrMultiple,
      macdFast: candleCount,
      macdSlow: candleCount,
      macdSignal: candleCount,
      minAdx: z.number().min(0).max(100),
      minBodyAtr: atrMultiple,
      requireHourTrend: z.boolean(),
      stopBufferAtr,
      minStopAtr: atrMultiple,
      maxStopAtr: atrMultiple,
      // At most one setup for each side in a slot of this many minutes.
      slotMin: z.int().min(5).max(1440),
    })
    .refine((p) => p.emaFast < p.emaMid, 'the fast average must be shorter than the middle one')
    .refine(
      (p) => p.macdFast < p.macdSlow,
      'the fast MACD period must be shorter than the slow one',
    )
    .refine((p) => p.minStopAtr < p.maxStopAtr, 'minStopAtr must be below maxStopAtr')
    .refine(
      (p) => p.slotMin % 5 === 0 && 1440 % p.slotMin === 0,
      'slotMin must be a multiple of 5 that divides a day',
    ),
});

// Strategy I: a close outside the Bollinger band with a stretched RSI, then a close back inside while the Stochastic RSI turns.
const bandReversionSchema = z.strictObject({
  strategyKey: z.literal('band_reversion'),
  ...commonShape,
  params: z
    .strictObject({
      bollingerPeriod: candleCount,
      rsiPeriod: candleCount,
      stochPeriod: candleCount,
      stochKPeriod: candleCount,
      stochDPeriod: candleCount,
      atrPeriod: candleCount,
      adxPeriod: candleCount,
      bandMultiplier: atrMultiple,
      rsiExtreme: z.number().min(0).lt(50),
      stochRoom: z.number().min(0).max(50),
      maxAdx: z.number().positive().max(100),
      minBodyAtr: atrMultiple,
      swingCandles: candleCount,
      stopBufferAtr,
      minStopAtr: atrMultiple,
      maxStopAtr: atrMultiple,
      slotMin: z.int().min(5).max(1440),
    })
    .refine((p) => p.minStopAtr < p.maxStopAtr, 'minStopAtr must be below maxStopAtr')
    .refine(
      (p) => p.slotMin % 5 === 0 && 1440 % p.slotMin === 0,
      'slotMin must be a multiple of 5 that divides a day',
    ),
});

// Strategy J: the first close beyond the opening range of London or New York (clock times in UTC).
const sessionBreakoutSchema = z.strictObject({
  strategyKey: z.literal('session_breakout'),
  ...commonShape,
  params: z
    .strictObject({
      atrPeriod: candleCount,
      emaFast: candleCount,
      emaMid: candleCount,
      londonFromMin: minutes,
      newYorkFromMin: minutes,
      rangeMin: z.int().min(5).max(240),
      windowMin: z.int().min(5).max(720),
      minRangeAtr: atrMultiple,
      maxRangeAtr: atrMultiple,
      minBreakAtr: z.number().min(0).max(20),
      requireTrend: z.boolean(),
      stopBufferAtr,
      minStopAtr: atrMultiple,
      maxStopAtr: atrMultiple,
    })
    .refine((p) => p.emaFast < p.emaMid, 'the fast average must be shorter than the middle one')
    .refine((p) => p.minRangeAtr < p.maxRangeAtr, 'minRangeAtr must be below maxRangeAtr')
    .refine((p) => p.minStopAtr < p.maxStopAtr, 'minStopAtr must be below maxStopAtr')
    .refine(
      (p) => p.rangeMin % 5 === 0 && p.windowMin % 5 === 0,
      'the range and the window are multiples of 5 minutes',
    )
    .refine(
      (p) => p.londonFromMin + p.rangeMin + p.windowMin <= p.newYorkFromMin,
      'the window of London must end before the range of New York starts',
    )
    .refine(
      (p) => p.newYorkFromMin + p.rangeMin + p.windowMin <= 1440,
      'the window of New York must end inside the UTC day',
    ),
});

// The five paper strategies of the second round (L to P of 02_Signal_Engine section 7.9): each reads one more family of indicators or
// of structure, on the 5m chart, with the stop in ATR(5m) and no limit in dollars.
const stopBand = {
  stopBufferAtr,
  minStopAtr: atrMultiple,
  maxStopAtr: atrMultiple,
};
const slotMin = z.int().min(5).max(1440);
const stopBandRefine = (p: { minStopAtr: number; maxStopAtr: number }) =>
  p.minStopAtr < p.maxStopAtr;
const slotRefine = (p: { slotMin: number }) => p.slotMin % 5 === 0 && 1440 % p.slotMin === 0;

// Strategy L: the close beyond the Donchian channel of the last candles, with a strong body, in a trending market.
const donchianBreakoutSchema = z.strictObject({
  strategyKey: z.literal('donchian_breakout'),
  ...commonShape,
  params: z
    .strictObject({
      donchianPeriod: candleCount,
      atrPeriod: candleCount,
      adxPeriod: candleCount,
      choppinessPeriod: z.int().min(2).max(1000),
      minBreakAtr: z.number().min(0).max(20),
      minBodyAtr: z.number().min(0).max(20),
      closeZone: fraction,
      minAdx: z.number().min(0).max(100),
      maxChoppiness: z.number().min(0).max(100),
      ...stopBand,
      slotMin,
    })
    .refine(stopBandRefine, 'minStopAtr must be below maxStopAtr')
    .refine(slotRefine, 'slotMin must be a multiple of 5 that divides a day'),
});

// Strategy M: the Ichimoku cloud on the 5m chart (the Tenkan over the Kijun, or the break of the cloud).
const ichimokuCloudSchema = z.strictObject({
  strategyKey: z.literal('ichimoku_cloud'),
  ...commonShape,
  params: z
    .strictObject({
      tenkanPeriod: candleCount,
      kijunPeriod: candleCount,
      spanBPeriod: candleCount,
      displacement: candleCount,
      atrPeriod: candleCount,
      maxCloudDistanceAtr: atrMultiple,
      ...stopBand,
      slotMin,
    })
    .refine(
      (p) => p.tenkanPeriod < p.kijunPeriod,
      'the Tenkan period must be shorter than the Kijun period',
    )
    .refine(stopBandRefine, 'minStopAtr must be below maxStopAtr')
    .refine(slotRefine, 'slotMin must be a multiple of 5 that divides a day'),
});

// Strategy N: the Parabolic SAR flips to the side of the trade, with Heikin-Ashi candles and the EMA 50 agreeing.
const heikinSarSchema = z.strictObject({
  strategyKey: z.literal('heikin_sar'),
  ...commonShape,
  params: z
    .strictObject({
      atrPeriod: candleCount,
      adxPeriod: candleCount,
      emaPeriod: candleCount,
      sarStep: z.number().positive().max(1),
      sarMax: z.number().positive().max(1),
      flipWithin: z.int().nonnegative().max(50),
      minStreak: z.int().positive().max(50),
      maxOpposingWickRatio: z.number().min(0).max(1),
      minAdx: z.number().min(0).max(100),
      ...stopBand,
      slotMin,
    })
    .refine((p) => p.sarStep <= p.sarMax, 'sarStep must not be over sarMax')
    .refine(stopBandRefine, 'minStopAtr must be below maxStopAtr')
    .refine(slotRefine, 'slotMin must be a multiple of 5 that divides a day'),
});

// Strategy O: the pullback of the last swing leg into 38.2 to 70.5 percent of it, ended by a candle that closes up.
const fibPullbackSchema = z.strictObject({
  strategyKey: z.literal('fib_pullback'),
  ...commonShape,
  params: z
    .strictObject({
      atrPeriod: candleCount,
      rsiPeriod: candleCount,
      swingK: z.int().min(1).max(20),
      minLegAtr: atrMultiple,
      zoneFrom: z.number().min(0).lt(1),
      zoneTo: z.number().gt(0).lt(1),
      maxLegAgeCandles: candleCount,
      minCloseLocation: z.number().min(0).max(1),
      maxRsi: z.number().min(0).max(100),
      ...stopBand,
    })
    .refine((p) => p.zoneFrom < p.zoneTo, 'zoneFrom must be below zoneTo')
    .refine(stopBandRefine, 'minStopAtr must be below maxStopAtr'),
});

// Strategy P: two swing lows (highs) with the price further and the RSI better (worse): a divergence, seen when the second swing is confirmed.
const rsiDivergenceSchema = z.strictObject({
  strategyKey: z.literal('rsi_divergence'),
  ...commonShape,
  params: z
    .strictObject({
      atrPeriod: candleCount,
      rsiPeriod: candleCount,
      swingK: z.int().min(1).max(20),
      minPivotGapCandles: z.int().nonnegative().max(1000),
      maxPivotGapCandles: candleCount,
      minPriceDiffAtr: z.number().min(0).max(20),
      minRsiDiff: z.number().min(0).max(100),
      rsiExtreme: z.number().min(0).lt(50),
      ...stopBand,
    })
    .refine(
      (p) => p.minPivotGapCandles <= p.maxPivotGapCandles,
      'minPivotGapCandles must not be over maxPivotGapCandles',
    )
    .refine(stopBandRefine, 'minStopAtr must be below maxStopAtr'),
});

/** The immutable config of one strategy version, stored as strategy_versions.config. */
export const strategyConfigSchema = z.discriminatedUnion('strategyKey', [
  trendPullbackSchema,
  sweepReversalSchema,
  squeezeRetestSchema,
  trendlineRetestSchema,
  patternBreakoutSchema,
  hourlyTrendSchema,
  confluenceSchema,
  levelReactionSchema,
  trendMomentumSchema,
  bandReversionSchema,
  sessionBreakoutSchema,
  donchianBreakoutSchema,
  ichimokuCloudSchema,
  heikinSarSchema,
  fibPullbackSchema,
  rsiDivergenceSchema,
]);
export type StrategyConfig = z.infer<typeof strategyConfigSchema>;

export const STRATEGY_CONFIG_VERSION = '0.1.0';

function defaultCommon(exitProfile: RiskConfig['exitProfile']) {
  return {
    version: STRATEGY_CONFIG_VERSION,
    timeframes: { entry: '5m', context: '15m', bias: '1h' },
    gates: {
      maxTickAgeSec: 10,
      maxClockSkewSec: 5,
      maxSpreadUsd: 0.6,
      maxSpreadToStop: 0.12,
      gapRecoveryCandles: 12,
      stopAtr: [0.8, 2.0],
      tp1MaxAtr: 2.5,
      newsWindow: { before: 45, after: 20, impact: ['high'], currency: ['USD'] },
    },
    quality: {
      min: 65,
      minCoverage: 0.7,
      weights: {
        trend: 0.22,
        structure: 0.22,
        trigger: 0.14,
        volatility: 0.1,
        execution: 0.12,
        sessionMacro: 0.12,
        reward: 0.08,
      },
    },
    policy: { throttles: 'none', dedupe: 'per_setup_instance' },
    advisory: { newsWindow: 'warn', rollover: 'warn', offHours: 'warn', nearLevel: 'warn' },
    risk: {
      exitProfile,
      simSlippageUsd: 0.05,
      execDelaySec: 0,
      commissionUsdPerOz: 0,
      entryValidSec: 180,
      maxChaseAtr: 0.15,
      maxChaseRiskFraction: 0.25,
      timeStopMin: 120,
    },
    stats: { minN: EVIDENCE_MIN_SAMPLE, lowSampleBelow: EVIDENCE_NORMAL_SAMPLE },
  };
}

/**
 * What the four paper strategies of December 2026 share: every regime (their rules are the filter, not the regime of the engine), a stop of
 * 1.2 to 4.5 ATR(5m) that the strategies keep themselves, and quality weights that leave out the execution and reward bands (made for stops of
 * 0.8 to 2 ATR, they would fail these stops for a reason that is not a weakness).
 */
function paperCommon(weights: QualityConfig['weights'], timeStopMin = 120) {
  const common = defaultCommon('EP1_PARTIAL');
  return {
    ...common,
    acceptedRegimes: [
      'TREND_UP',
      'TREND_DOWN',
      'RANGE',
      'SQUEEZE',
      'BREAKOUT',
      'HIGH_VOL',
      'UNCERTAIN',
    ],
    gates: { ...common.gates, stopAtr: [1.2, 4.5], tp1MaxAtr: 4.5 },
    quality: { ...common.quality, weights },
    risk: { ...common.risk, timeStopMin },
  };
}

/**
 * A fresh copy of the v0.1.0 config of a strategy (the starting point of the research phases).
 * It is parsed on every call, so a default can never drift out of the schema unnoticed.
 */
export function defaultStrategyConfig(key: StrategyKey): StrategyConfig {
  switch (key) {
    case 'trend_pullback':
      return strategyConfigSchema.parse({
        strategyKey: key,
        ...defaultCommon('EP1_PARTIAL'),
        acceptedRegimes: ['TREND_UP', 'TREND_DOWN'],
        params: {
          emaSlopeHours: 6,
          rsiPullbackMax: 45,
          rsiLookbackCandles: 12,
          rsiRiseLookbackCandles: 3,
          macdRisingCandles: 2,
          stopBufferAtr: 0.25,
        },
      });
    case 'sweep_reversal':
      return strategyConfigSchema.parse({
        strategyKey: key,
        ...defaultCommon('EP1_PARTIAL'),
        acceptedRegimes: ['RANGE', 'TREND_UP', 'TREND_DOWN', 'BREAKOUT'],
        params: { triggerWithinCandles: 6, requireChochInTrend: true, stopBufferAtr: 0.2 },
      });
    case 'squeeze_retest':
      return strategyConfigSchema.parse({
        strategyKey: key,
        ...defaultCommon('EP1_PARTIAL'),
        acceptedRegimes: ['SQUEEZE', 'BREAKOUT'],
        params: {
          squeezeMinCandles15m: 8,
          donchianPeriod: 20,
          breakoutMinAtr: 0.1,
          retestWithinCandles: 8,
          retestMaxDistanceAtr: 0.25,
          stopBufferAtr: 0.2,
        },
      });
    case 'trendline_retest':
      return strategyConfigSchema.parse({
        strategyKey: key,
        ...defaultCommon('EP1_PARTIAL'),
        acceptedRegimes: ['TREND_UP', 'TREND_DOWN', 'RANGE', 'BREAKOUT'],
        params: {
          minTouches: 3,
          maxAdx1hAgainst: 30,
          breakMinAtr: 0.1,
          breakMinBodyFraction: 0.5,
          retestWithinCandles: 8,
          retestMaxDistanceAtr: 0.3,
          retestMinWickFraction: 0.3,
          retestMinRsi: 45,
          stopBufferAtr: 0.25,
        },
      });
    case 'pattern_breakout':
      return strategyConfigSchema.parse({
        strategyKey: key,
        ...defaultCommon('EP3_STRUCTURE'),
        // Any regime except HIGH_VOL.
        acceptedRegimes: ['TREND_UP', 'TREND_DOWN', 'RANGE', 'SQUEEZE', 'BREAKOUT', 'UNCERTAIN'],
        params: { retestWithinCandles: 8, stopBufferAtr: 0.25, minMeasuredMoveR: 1.5 },
      });
    case 'hourly_trend': {
      const common = defaultCommon('EP1_PARTIAL');
      return strategyConfigSchema.parse({
        strategyKey: key,
        ...common,
        // A trend in any regime: the strategy reads the 1h chart, not the 5m regime.
        acceptedRegimes: [
          'TREND_UP',
          'TREND_DOWN',
          'RANGE',
          'SQUEEZE',
          'BREAKOUT',
          'HIGH_VOL',
          'UNCERTAIN',
        ],
        // The stop is in ATR(1h), so in ATR(5m) it is about three and a half times wider than for the 5m strategies.
        gates: { ...common.gates, stopAtr: [3, 16], tp1MaxAtr: 20 },
        // The stop and the target are scored in ATR(5m) bands made for the 5m strategies, and there is no pullback or trigger candle:
        // so the quality of an hourly setup rests on the trend, the session and news, and the volatility.
        quality: {
          ...common.quality,
          weights: {
            trend: 0.5,
            structure: 0.05,
            trigger: 0.02,
            volatility: 0.12,
            execution: 0.01,
            sessionMacro: 0.29,
            reward: 0.01,
          },
        },
        // The decision is every half hour: the entry stays valid a little longer, and a trade runs four hours at most.
        risk: { ...common.risk, entryValidSec: 300, maxChaseAtr: 0.3, timeStopMin: 240 },
        params: {
          emaFast: 20,
          emaMid: 50,
          emaSlow: 200,
          atrPeriod: 14,
          stopAtr1h: 2.5,
          everyMin: 30,
        },
      });
    }
    case 'confluence': {
      const common = defaultCommon('EP1_PARTIAL');
      return strategyConfigSchema.parse({
        strategyKey: key,
        ...common,
        // 0.2.0: the stop limit went from 16 to 25 USD (26 November 2026). A changed config is a new version: the database
        // keeps the config of 0.1.0 and refuses another config under the same version. 0.1.0 made no signal.
        version: '0.2.0',
        // The nine votes include the trend and the ADX, so the regime of the engine is not a second filter.
        acceptedRegimes: [
          'TREND_UP',
          'TREND_DOWN',
          'RANGE',
          'SQUEEZE',
          'BREAKOUT',
          'HIGH_VOL',
          'UNCERTAIN',
        ],
        // The stop is 3 to 4.2 ATR(5m) and the first target as far as the stop (1R): wider than the 5m strategies', far inside the hourly one.
        gates: { ...common.gates, stopAtr: [2.5, 5], tp1MaxAtr: 5 },
        // The bands of the execution and reward groups are made for stops of 0.8 to 2 ATR, so they would fail a 3 to 4 ATR stop for a
        // reason that is not a weakness: the quality of a setup rests on the trend, the trigger, the volatility and the session.
        quality: {
          ...common.quality,
          weights: {
            trend: 0.3,
            structure: 0.1,
            trigger: 0.2,
            volatility: 0.15,
            execution: 0.02,
            sessionMacro: 0.21,
            reward: 0.02,
          },
        },
        // The first target is 10 to 25 USD away: it takes up to two hours.
        risk: { ...common.risk, timeStopMin: 120 },
        params: {
          emaFast: 20,
          emaMid: 50,
          emaSlow: 200,
          rsiPeriod: 14,
          atrPeriod: 14,
          adxPeriod: 14,
          minVotes: 7,
          minBodyAtr: 0.4,
          atrFloor: 0.8,
          swingCandles: 10,
          stopBufferAtr: 0.5,
          minStopAtr: 3,
          maxStopAtr: 4.2,
          maxStopUsd: 25,
          slotMin: 30,
          sessionFromMin: 420,
          sessionToMin: 1230,
        },
      });
    }
    case 'level_reaction':
      return strategyConfigSchema.parse({
        strategyKey: key,
        ...paperCommon({
          trend: 0.1,
          structure: 0.3,
          trigger: 0.25,
          volatility: 0.1,
          execution: 0.02,
          sessionMacro: 0.21,
          reward: 0.02,
        }),
        params: {
          atrPeriod: 14,
          rsiPeriod: 14,
          adxPeriod: 14,
          touchAtr: 0.15,
          maxPenetrationAtr: 1.5,
          minWickRatio: 0.4,
          closeZone: 0.4,
          minRangeAtr: 0.6,
          rsiRoom: 5,
          maxAdx: 35,
          stopBufferAtr: 0.3,
          minStopAtr: 1.5,
          maxStopAtr: 3,
          roundStep: 50,
          minLevelAgeCandles: 6,
          dayStartMin: 1320,
          asianToMin: 420,
        },
      });
    case 'trend_momentum':
      return strategyConfigSchema.parse({
        strategyKey: key,
        ...paperCommon({
          trend: 0.3,
          structure: 0.1,
          trigger: 0.2,
          volatility: 0.15,
          execution: 0.02,
          sessionMacro: 0.21,
          reward: 0.02,
        }),
        params: {
          emaFast: 20,
          emaMid: 50,
          atrPeriod: 14,
          adxPeriod: 14,
          supertrendPeriod: 10,
          supertrendMultiplier: 3,
          macdFast: 12,
          macdSlow: 26,
          macdSignal: 9,
          minAdx: 18,
          minBodyAtr: 0.2,
          requireHourTrend: true,
          stopBufferAtr: 0.2,
          minStopAtr: 1.5,
          maxStopAtr: 3.5,
          slotMin: 60,
        },
      });
    case 'band_reversion':
      return strategyConfigSchema.parse({
        strategyKey: key,
        // A bet against the move of the candle before: the trend of the 1h chart weighs little in its quality.
        ...paperCommon({
          trend: 0.05,
          structure: 0.2,
          trigger: 0.3,
          volatility: 0.2,
          execution: 0.02,
          sessionMacro: 0.21,
          reward: 0.02,
        }),
        params: {
          bollingerPeriod: 20,
          rsiPeriod: 14,
          stochPeriod: 14,
          stochKPeriod: 3,
          stochDPeriod: 3,
          atrPeriod: 14,
          adxPeriod: 14,
          bandMultiplier: 2,
          rsiExtreme: 35,
          stochRoom: 10,
          maxAdx: 30,
          minBodyAtr: 0.2,
          swingCandles: 3,
          stopBufferAtr: 0.3,
          minStopAtr: 1.5,
          maxStopAtr: 3.5,
          slotMin: 30,
        },
      });
    case 'session_breakout':
      return strategyConfigSchema.parse({
        strategyKey: key,
        ...paperCommon({
          trend: 0.25,
          structure: 0.15,
          trigger: 0.2,
          volatility: 0.15,
          execution: 0.02,
          sessionMacro: 0.21,
          reward: 0.02,
        }),
        params: {
          atrPeriod: 14,
          emaFast: 20,
          emaMid: 50,
          londonFromMin: 420,
          newYorkFromMin: 810,
          rangeMin: 30,
          windowMin: 180,
          minRangeAtr: 0.8,
          maxRangeAtr: 6,
          minBreakAtr: 0.1,
          requireTrend: true,
          stopBufferAtr: 0.2,
          minStopAtr: 1.5,
          maxStopAtr: 4,
        },
      });
    case 'donchian_breakout':
      return strategyConfigSchema.parse({
        strategyKey: key,
        ...paperCommon({
          trend: 0.25,
          structure: 0.15,
          trigger: 0.25,
          volatility: 0.12,
          execution: 0.02,
          sessionMacro: 0.19,
          reward: 0.02,
        }),
        params: {
          donchianPeriod: 20,
          atrPeriod: 14,
          adxPeriod: 14,
          choppinessPeriod: 14,
          minBreakAtr: 0.1,
          minBodyAtr: 0.5,
          closeZone: 0.3,
          minAdx: 18,
          maxChoppiness: 55,
          stopBufferAtr: 0.2,
          minStopAtr: 1.5,
          maxStopAtr: 3.5,
          slotMin: 30,
        },
      });
    case 'ichimoku_cloud':
      return strategyConfigSchema.parse({
        strategyKey: key,
        ...paperCommon({
          trend: 0.35,
          structure: 0.15,
          trigger: 0.15,
          volatility: 0.1,
          execution: 0.02,
          sessionMacro: 0.21,
          reward: 0.02,
        }),
        params: {
          tenkanPeriod: 9,
          kijunPeriod: 26,
          spanBPeriod: 52,
          displacement: 26,
          atrPeriod: 14,
          maxCloudDistanceAtr: 4,
          stopBufferAtr: 0.2,
          minStopAtr: 1.5,
          maxStopAtr: 3.5,
          slotMin: 30,
        },
      });
    case 'heikin_sar':
      return strategyConfigSchema.parse({
        strategyKey: key,
        ...paperCommon({
          trend: 0.25,
          structure: 0.1,
          trigger: 0.3,
          volatility: 0.1,
          execution: 0.02,
          sessionMacro: 0.21,
          reward: 0.02,
        }),
        params: {
          atrPeriod: 14,
          adxPeriod: 14,
          emaPeriod: 50,
          sarStep: 0.02,
          sarMax: 0.2,
          flipWithin: 3,
          minStreak: 2,
          maxOpposingWickRatio: 0.35,
          minAdx: 15,
          stopBufferAtr: 0.2,
          minStopAtr: 1.5,
          maxStopAtr: 3.5,
          slotMin: 30,
        },
      });
    case 'fib_pullback':
      return strategyConfigSchema.parse({
        strategyKey: key,
        ...paperCommon({
          trend: 0.2,
          structure: 0.3,
          trigger: 0.2,
          volatility: 0.05,
          execution: 0.02,
          sessionMacro: 0.21,
          reward: 0.02,
        }),
        params: {
          atrPeriod: 14,
          rsiPeriod: 14,
          swingK: 3,
          minLegAtr: 3,
          zoneFrom: 0.382,
          zoneTo: 0.705,
          maxLegAgeCandles: 60,
          minCloseLocation: 0.5,
          maxRsi: 60,
          stopBufferAtr: 0.2,
          minStopAtr: 1.5,
          maxStopAtr: 3.5,
        },
      });
    case 'rsi_divergence':
      return strategyConfigSchema.parse({
        strategyKey: key,
        ...paperCommon({
          trend: 0.05,
          structure: 0.2,
          trigger: 0.35,
          volatility: 0.15,
          execution: 0.02,
          sessionMacro: 0.21,
          reward: 0.02,
        }),
        params: {
          atrPeriod: 14,
          rsiPeriod: 14,
          swingK: 2,
          minPivotGapCandles: 6,
          maxPivotGapCandles: 60,
          minPriceDiffAtr: 0.15,
          minRsiDiff: 3,
          rsiExtreme: 40,
          stopBufferAtr: 0.2,
          minStopAtr: 1.5,
          maxStopAtr: 3.5,
        },
      });
  }
}

/** The hash stored in strategy_versions.config_hash: SHA-256 of the canonical JSON of the validated config. */
export function strategyConfigHash(config: unknown): string {
  return sha256Hex(canonicalJson(strategyConfigSchema.parse(config)));
}
