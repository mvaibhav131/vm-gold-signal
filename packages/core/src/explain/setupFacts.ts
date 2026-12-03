import type {
  BandReversionFacts,
  ConfluenceFacts,
  ConfluenceVote,
  DonchianBreakoutFacts,
  FibPullbackFacts,
  HeikinSarFacts,
  HourlyTrendFacts,
  IchimokuCloudFacts,
  LevelReactionFacts,
  LevelKind,
  PatternBreakoutFacts,
  PullbackFacts,
  RsiDivergenceFacts,
  SessionBreakoutFacts,
  SqueezeFacts,
  SweepFacts,
  TrendMomentumFacts,
  TrendlineRetestFacts,
} from '../strategies';
import { CONFLUENCE_VOTES } from '../strategies';
import { atrText, fixedText, percentText, plainRText, priceText } from './format';
import { PATTERN_TEXT } from './names';
import type { ExplanationFact } from './types';

/** The facts of the strategy that made the setup, with the strategy they belong to. */
export type SetupSource =
  | { readonly strategyKey: 'trend_pullback'; readonly facts: PullbackFacts }
  | { readonly strategyKey: 'sweep_reversal'; readonly facts: SweepFacts }
  | { readonly strategyKey: 'squeeze_retest'; readonly facts: SqueezeFacts }
  | { readonly strategyKey: 'trendline_retest'; readonly facts: TrendlineRetestFacts }
  | { readonly strategyKey: 'pattern_breakout'; readonly facts: PatternBreakoutFacts }
  | { readonly strategyKey: 'hourly_trend'; readonly facts: HourlyTrendFacts }
  | { readonly strategyKey: 'confluence'; readonly facts: ConfluenceFacts }
  | { readonly strategyKey: 'level_reaction'; readonly facts: LevelReactionFacts }
  | { readonly strategyKey: 'trend_momentum'; readonly facts: TrendMomentumFacts }
  | { readonly strategyKey: 'band_reversion'; readonly facts: BandReversionFacts }
  | { readonly strategyKey: 'session_breakout'; readonly facts: SessionBreakoutFacts }
  | { readonly strategyKey: 'donchian_breakout'; readonly facts: DonchianBreakoutFacts }
  | { readonly strategyKey: 'ichimoku_cloud'; readonly facts: IchimokuCloudFacts }
  | { readonly strategyKey: 'heikin_sar'; readonly facts: HeikinSarFacts }
  | { readonly strategyKey: 'fib_pullback'; readonly facts: FibPullbackFacts }
  | { readonly strategyKey: 'rsi_divergence'; readonly facts: RsiDivergenceFacts };

const LEVEL_TEXT: Readonly<Record<LevelKind, string>> = {
  PDH: 'high of the day before',
  PDL: 'low of the day before',
  AH: 'high of the Asian range',
  AL: 'low of the Asian range',
  DH: 'high of the day so far',
  DL: 'low of the day so far',
  ROUND: 'round number',
};

const VOTE_TEXT: Readonly<Record<ConfluenceVote, string>> = {
  TREND_1H: '1h trend',
  TREND_15M: '15m trend',
  EMA_STACK_5M: '5m EMA 20/50',
  RSI: 'RSI',
  MACD: 'MACD',
  ADX: 'ADX',
  DAY_MEAN: 'day mean',
  BREAKOUT: '6-candle breakout',
  NOT_STRETCHED: 'not stretched',
};

/** The lines a strategy adds to the structure group and to the trigger group (its own rules, in numbers). */
export interface SetupFactLines {
  readonly structure: ExplanationFact[];
  readonly trigger: ExplanationFact[];
}

const ZONE_TEXT = {
  EMA: 'EMA zone',
  FIB: 'Fibonacci zone',
  'EMA+FIB': 'EMA and Fibonacci zone',
} as const;

const yesNo = (value: boolean): string => (value ? 'yes' : 'no');
const candlesAgo = (n: number): string => `${String(n)} candle${n === 1 ? '' : 's'} ago`;

/** How the retest candle behaved against the broken level: `held 4018.000: stayed 0.20 x ATR away, wick 40%`. */
function retestText(level: number, distanceAtr: number, wickRatio: number): string {
  const reach =
    distanceAtr >= 0
      ? `stayed ${fixedText(distanceAtr, 2)} x ATR away`
      : `went ${fixedText(-distanceAtr, 2)} x ATR through it`;
  return `held ${priceText(level)}: ${reach}, wick ${percentText(wickRatio)}`;
}

function pullbackLines(f: PullbackFacts): SetupFactLines {
  const structure: ExplanationFact[] = [
    {
      label: 'Pullback',
      value: `${priceText(f.legStart.price)} \u2192 ${priceText(f.legExtreme)}, ${ZONE_TEXT[f.zone]}`,
    },
  ];
  if (f.breakLevel !== null) {
    structure.push({
      label: '5m swing level',
      value: `${priceText(f.breakLevel)}, ${f.brokeLevel ? 'closed beyond it' : 'not broken yet'}`,
    });
  }
  return { structure, trigger: [{ label: 'Displacement candle', value: yesNo(f.displacement) }] };
}

function sweepLines(f: SweepFacts): SetupFactLines {
  const trigger: ExplanationFact[] = [
    { label: 'Trigger candle size', value: atrText(f.displacementAtr) },
  ];
  if (f.rsiDivergence) trigger.push({ label: 'RSI divergence', value: 'yes' });
  return {
    structure: [
      {
        label: 'Swept level',
        value: `${priceText(f.level)} (extreme ${priceText(f.sweepLow)}), reclaimed ${candlesAgo(f.candlesSinceReclaim)}`,
      },
      { label: '5m CHoCH', value: `broke ${priceText(f.chochLevel)}` },
      { label: '15m CHoCH', value: yesNo(f.choch15m) },
    ],
    trigger,
  };
}

function squeezeLines(f: SqueezeFacts): SetupFactLines {
  return {
    structure: [
      {
        label: 'Breakout level',
        value: `${priceText(f.level)}, closed ${atrText(f.breakoutCloseAtr)} beyond it, displacement ${atrText(f.breakoutDisplacementAtr)}`,
      },
      {
        label: 'Squeeze (15m)',
        value: `lasted ${String(f.squeezeCandles15m)} candles, released ${candlesAgo(f.candlesSinceRelease15m)}`,
      },
    ],
    trigger: [{ label: 'Retest', value: retestText(f.level, f.retestDistanceAtr, f.wickRatio) }],
  };
}

function trendlineLines(f: TrendlineRetestFacts): SetupFactLines {
  return {
    structure: [
      {
        label: 'Trendline 15m',
        value: `${String(f.touches)} touches, ${priceText(f.lineValue)} at the retest, broken ${candlesAgo(f.candlesSinceBreak)}`,
      },
      {
        label: 'Break',
        value: `${atrText(f.breakBeyondAtr)} beyond the line, body ${percentText(f.breakBodyRatio)} of the candle`,
      },
    ],
    trigger: [
      { label: 'Retest', value: retestText(f.lineValue, f.retestDistanceAtr, f.wickRatio) },
      { label: 'RSI at the retest', value: Math.round(f.rsi) },
    ],
  };
}

function patternLines(f: PatternBreakoutFacts): SetupFactLines {
  return {
    structure: [
      {
        label: 'Pattern 15m',
        value: `${PATTERN_TEXT[f.pattern]}, boundary ${priceText(f.level)}, target ${priceText(f.target)} (${plainRText(f.measuredMoveR)})`,
      },
      {
        label: 'Break',
        value: `${atrText(f.breakBeyondAtr)} beyond the boundary, displacement ${atrText(f.breakDisplacementAtr)}, ${candlesAgo(f.candlesSinceBreak)}`,
      },
    ],
    trigger: [{ label: 'Retest', value: retestText(f.level, f.retestDistanceAtr, f.wickRatio) }],
  };
}

/** The strategy's own facts as explanation lines. Real prices, never mirrored. */
function hourlyTrendLines(f: HourlyTrendFacts): SetupFactLines {
  const stack = f.trend === 'UP' ? 'above' : 'below';
  return {
    structure: [
      {
        label: 'Trend 1h',
        value: `${f.trend === 'UP' ? 'up' : 'down'}: EMA 20 ${priceText(f.emaFast)} ${f.trend === 'UP' ? 'over' : 'under'} EMA 50 ${priceText(f.emaMid)}, close ${priceText(f.hourClose)} ${stack} EMA 200 ${priceText(f.emaSlow)}`,
      },
    ],
    trigger: [
      {
        label: 'Slot decision',
        value: `with the trend, stop ${fixedText(f.stopAtr1h, 1)} x ATR 1h (${priceText(f.atr1h)}) from the price`,
      },
    ],
  };
}

/** The strategy's own facts as explanation lines. Real prices, never mirrored. */
function confluenceLines(f: ConfluenceFacts): SetupFactLines {
  const trendText = (trend: 'UP' | 'DOWN' | null): string =>
    trend === null ? 'none' : trend === 'UP' ? 'up' : 'down';
  return {
    structure: [
      { label: 'Trend 1h / 15m', value: `${trendText(f.trend1h)} / ${trendText(f.trend15m)}` },
      {
        label: 'Stop structure',
        value: `swing ${priceText(f.swingLevel)}, stop ${fixedText(f.stopAtr, 1)} x ATR (${priceText(f.stopUsd)} USD) from the close`,
      },
    ],
    trigger: [
      {
        label: 'Votes',
        value: `${String(f.votes.length)} of ${String(CONFLUENCE_VOTES.length)}: ${f.votes.map((vote) => VOTE_TEXT[vote]).join(', ')}`,
      },
      {
        label: 'Momentum',
        value: `RSI ${fixedText(f.rsi, 0)}, ADX ${fixedText(f.adx, 0)} (+DI ${fixedText(f.plusDI, 0)} / -DI ${fixedText(f.minusDI, 0)}), MACD histogram ${fixedText(f.macdHistogram, 2)}`,
      },
      {
        label: 'Range of the market',
        value: `ATR(5m) ${priceText(f.atr5m)}, ${fixedText(f.atrRatio, 2)} x its average of the day`,
      },
    ],
  };
}

/** The strategy's own facts as explanation lines. Real prices, never mirrored. */
function levelReactionLines(f: LevelReactionFacts): SetupFactLines {
  const through =
    f.penetrationAtr >= 0
      ? `wick ${fixedText(f.penetrationAtr, 2)} x ATR through it`
      : `wick stopped ${fixedText(-f.penetrationAtr, 2)} x ATR short of it`;
  return {
    structure: [
      { label: 'Level', value: `${LEVEL_TEXT[f.kind]} ${priceText(f.level)}` },
      {
        label: 'Reaction',
        value: `${through}, wick ${percentText(f.wickRatio)} of the candle, closed ${atrText(f.closeAwayAtr)} from the level`,
      },
    ],
    trigger: [
      { label: 'Momentum', value: `RSI ${fixedText(f.rsi, 0)}, ADX ${fixedText(f.adx, 0)}` },
      {
        label: 'Stop',
        value: `beyond the wick, ${fixedText(f.stopAtr, 1)} x ATR (${priceText(f.stopUsd)} USD) from the close`,
      },
    ],
  };
}

/** The strategy's own facts as explanation lines. Real prices, never mirrored. */
function trendMomentumLines(f: TrendMomentumFacts): SetupFactLines {
  const trend = f.trend1h === null ? 'not read' : f.trend1h === 'UP' ? 'up' : 'down';
  return {
    structure: [
      { label: 'Trend 1h', value: trend },
      {
        label: 'Trend 5m',
        value: `EMA 20 ${priceText(f.emaFast5m)}, EMA 50 ${priceText(f.emaMid5m)}, Supertrend line ${priceText(f.supertrend)}`,
      },
    ],
    trigger: [
      {
        label: 'MACD histogram',
        value: `turned over zero: ${fixedText(f.macdHistogramBefore, 2)} \u2192 ${fixedText(f.macdHistogram, 2)}`,
      },
      {
        label: 'Trend strength',
        value: `ADX ${fixedText(f.adx, 0)} (+DI ${fixedText(f.plusDI, 0)} / -DI ${fixedText(f.minusDI, 0)}), candle body ${atrText(f.bodyAtr)}`,
      },
      {
        label: 'Stop',
        value: `Supertrend line and a buffer, ${fixedText(f.stopAtr, 1)} x ATR (${priceText(f.stopUsd)} USD) from the close`,
      },
    ],
  };
}

/** The strategy's own facts as explanation lines. Real prices, never mirrored. */
function bandReversionLines(f: BandReversionFacts): SetupFactLines {
  return {
    structure: [
      {
        label: 'Bollinger band',
        value: `the candle before closed ${atrText(f.outsideAtr)} outside ${priceText(f.band)}; the middle is ${priceText(f.middle)}`,
      },
    ],
    trigger: [
      {
        label: 'Stretch',
        value: `RSI ${fixedText(f.rsiExtreme, 0)}, Stochastic RSI K ${fixedText(f.stochK, 0)} over D ${fixedText(f.stochD, 0)}, ADX ${fixedText(f.adx, 0)}`,
      },
      {
        label: 'Stop',
        value: `beyond the last candles, ${fixedText(f.stopAtr, 1)} x ATR (${priceText(f.stopUsd)} USD) from the close`,
      },
    ],
  };
}

/** The strategy's own facts as explanation lines. Real prices, never mirrored. */
function sessionBreakoutLines(f: SessionBreakoutFacts): SetupFactLines {
  return {
    structure: [
      {
        label: `Opening range (${f.session === 'LONDON' ? 'London' : 'New York'})`,
        value: `${priceText(f.rangeLow)} to ${priceText(f.rangeHigh)}, ${fixedText(f.rangeAtr, 1)} x ATR wide`,
      },
      {
        label: 'Trend 5m',
        value: `EMA 20 ${priceText(f.emaFast5m)}, EMA 50 ${priceText(f.emaMid5m)}`,
      },
    ],
    trigger: [
      { label: 'Break', value: `the first close ${atrText(f.breakAtr)} beyond the range` },
      {
        label: 'Stop',
        value: `the other side of the range, ${fixedText(f.stopAtr, 1)} x ATR (${priceText(f.stopUsd)} USD) from the close`,
      },
    ],
  };
}

/** The strategy's own facts as explanation lines. Real prices, never mirrored. */
function donchianBreakoutLines(f: DonchianBreakoutFacts): SetupFactLines {
  return {
    structure: [
      {
        label: 'Donchian channel (20 candles)',
        value: `${priceText(f.channelLow)} to ${priceText(f.channelHigh)}`,
      },
      {
        label: 'Trend',
        value: `ADX ${fixedText(f.adx, 0)} (+DI ${fixedText(f.plusDI, 0)} / -DI ${fixedText(f.minusDI, 0)}), choppiness ${fixedText(f.choppiness, 0)}`,
      },
    ],
    trigger: [
      {
        label: 'Break',
        value: `closed ${atrText(f.breakAtr)} beyond the channel, body ${atrText(f.bodyAtr)}`,
      },
      {
        label: 'Stop',
        value: `the middle of the channel, ${fixedText(f.stopAtr, 1)} x ATR (${priceText(f.stopUsd)} USD) from the close`,
      },
    ],
  };
}

/** The strategy's own facts as explanation lines. Real prices, never mirrored. */
function ichimokuCloudLines(f: IchimokuCloudFacts): SetupFactLines {
  return {
    structure: [
      {
        label: 'Cloud',
        value: `${priceText(f.cloudBottom)} to ${priceText(f.cloudTop)}, the close is ${atrText(f.distanceAtr)} beyond it`,
      },
      {
        label: 'Lagging span',
        value: `the close is ${atrText(f.chikouAtr)} beyond the close 26 candles ago`,
      },
    ],
    trigger: [
      {
        label: f.trigger === 'TK_CROSS' ? 'Tenkan / Kijun cross' : 'Break of the cloud',
        value: `Tenkan ${priceText(f.tenkan)}, Kijun ${priceText(f.kijun)}`,
      },
      {
        label: 'Stop',
        value: `beyond the Kijun or the cloud, ${fixedText(f.stopAtr, 1)} x ATR (${priceText(f.stopUsd)} USD) from the close`,
      },
    ],
  };
}

/** The strategy's own facts as explanation lines. Real prices, never mirrored. */
function heikinSarLines(f: HeikinSarFacts): SetupFactLines {
  const flip =
    f.flippedCandlesAgo === 0 ? 'on this candle' : `${String(f.flippedCandlesAgo)} candle(s) ago`;
  return {
    structure: [
      {
        label: 'Trend 5m',
        value: `the close is on the right side of the EMA 50 (${priceText(f.ema)}), ADX ${fixedText(f.adx, 0)}`,
      },
    ],
    trigger: [
      { label: 'Parabolic SAR', value: `flipped ${flip}, now at ${priceText(f.sar)}` },
      {
        label: 'Heikin-Ashi',
        value: `${String(f.haStreak)} candle(s) in a row, wick against the trade ${percentText(f.haOpposingWick)} of the range`,
      },
      {
        label: 'Stop',
        value: `beyond the SAR, ${fixedText(f.stopAtr, 1)} x ATR (${priceText(f.stopUsd)} USD) from the close`,
      },
    ],
  };
}

/** The strategy's own facts as explanation lines. Real prices, never mirrored. */
function fibPullbackLines(f: FibPullbackFacts): SetupFactLines {
  return {
    structure: [
      {
        label: 'Leg',
        value: `${priceText(f.legStart)} to ${priceText(f.legEnd)}, ${fixedText(f.legAtr, 1)} x ATR long; the swings point ${f.structure === 'UP' ? 'up' : f.structure === 'DOWN' ? 'down' : 'sideways'}`,
      },
      { label: 'Pullback', value: `${percentText(f.retracement)} of the leg` },
    ],
    trigger: [
      {
        label: 'Candle',
        value: `closed back with a wick of ${percentText(f.wickRatio)} of its range, RSI ${fixedText(f.rsi, 0)}`,
      },
      {
        label: 'Stop',
        value: `beyond the extreme of the candle, ${fixedText(f.stopAtr, 1)} x ATR (${priceText(f.stopUsd)} USD) from the close`,
      },
    ],
  };
}

/** The strategy's own facts as explanation lines. Real prices, never mirrored. */
function rsiDivergenceLines(f: RsiDivergenceFacts): SetupFactLines {
  return {
    structure: [
      {
        label: 'Swings',
        value: `${priceText(f.price1)} then ${priceText(f.price2)} (${atrText(f.priceDiffAtr)} further), ${String(f.gapCandles)} candles apart`,
      },
    ],
    trigger: [
      {
        label: 'RSI divergence',
        value: `RSI ${fixedText(f.rsi1, 0)} at the first swing, ${fixedText(f.rsi2, 0)} at the second`,
      },
      {
        label: 'Stop',
        value: `beyond the second swing, ${fixedText(f.stopAtr, 1)} x ATR (${priceText(f.stopUsd)} USD) from the close`,
      },
    ],
  };
}

/** The strategy's own facts as explanation lines. Real prices, never mirrored. */
export function setupFacts(source: SetupSource): SetupFactLines {
  switch (source.strategyKey) {
    case 'trend_pullback':
      return pullbackLines(source.facts);
    case 'sweep_reversal':
      return sweepLines(source.facts);
    case 'squeeze_retest':
      return squeezeLines(source.facts);
    case 'trendline_retest':
      return trendlineLines(source.facts);
    case 'pattern_breakout':
      return patternLines(source.facts);
    case 'hourly_trend':
      return hourlyTrendLines(source.facts);
    case 'confluence':
      return confluenceLines(source.facts);
    case 'level_reaction':
      return levelReactionLines(source.facts);
    case 'trend_momentum':
      return trendMomentumLines(source.facts);
    case 'band_reversion':
      return bandReversionLines(source.facts);
    case 'session_breakout':
      return sessionBreakoutLines(source.facts);
    case 'donchian_breakout':
      return donchianBreakoutLines(source.facts);
    case 'ichimoku_cloud':
      return ichimokuCloudLines(source.facts);
    case 'heikin_sar':
      return heikinSarLines(source.facts);
    case 'fib_pullback':
      return fibPullbackLines(source.facts);
    case 'rsi_divergence':
      return rsiDivergenceLines(source.facts);
  }
}
