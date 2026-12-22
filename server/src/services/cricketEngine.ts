import { getSquadByTeamName } from '../config/demoSquads.js';
import type {
  BallRecordData,
  BatterStats,
  BowlerStats,
  DeliveryExtrasType,
  DeliveryInput,
  DismissalType,
  InningsState,
  TeamSquad,
} from '../types/cricket.js';

export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Formats overs strictly from integer legal ball count (no floating-point math).
 * Example: 0 -> "0.0", 5 -> "0.5", 6 -> "1.0", 8 -> "1.2"
 */
export function formatOvers(legalBalls: number): string {
  const safeBalls = Math.max(0, Math.floor(legalBalls));
  const completedOvers = Math.floor(safeBalls / 6);
  const ballsInOver = safeBalls % 6;
  return `${completedOvers}.${ballsInOver}`;
}

export function calculateRunRate(totalRuns: number, legalBalls: number): number {
  if (legalBalls <= 0) {
    return 0;
  }
  return round2(totalRuns / (legalBalls / 6));
}

export function calculateStrikeRate(runs: number, ballsFaced: number): number {
  if (ballsFaced <= 0) {
    return 0;
  }
  return round2((runs / ballsFaced) * 100);
}

export function calculateEconomyRate(runsConceded: number, legalBalls: number): number {
  if (legalBalls <= 0) {
    return 0;
  }
  return round2(runsConceded / (legalBalls / 6));
}

function createBatterEntry(name: string): BatterStats {
  return {
    name,
    runs: 0,
    ballsFaced: 0,
    fours: 0,
    sixes: 0,
    strikeRate: 0,
    isOut: false,
    wicketType: null,
    dismissalText: null,
    dismissedBy: null,
  };
}

function createBowlerEntry(name: string): BowlerStats {
  return {
    name,
    legalBalls: 0,
    overs: '0.0',
    runsConceded: 0,
    wickets: 0,
    maidens: 0,
    economyRate: 0,
    wides: 0,
    noBalls: 0,
  };
}

function getOrCreateBatter(batters: BatterStats[], name: string): BatterStats {
  let batter = batters.find((entry) => entry.name === name);
  if (!batter) {
    batter = createBatterEntry(name);
    batters.push(batter);
  }
  return batter;
}

function getOrCreateBowler(bowlers: BowlerStats[], name: string): BowlerStats {
  let bowler = bowlers.find((entry) => entry.name === name);
  if (!bowler) {
    bowler = createBowlerEntry(name);
    bowlers.push(bowler);
  }
  return bowler;
}

function formatDismissalText(wicketType: DismissalType, bowler: string): string {
  switch (wicketType) {
    case 'bowled':
      return `b ${bowler}`;
    case 'caught':
      return `c field b ${bowler}`;
    case 'lbw':
      return `lbw b ${bowler}`;
    case 'run_out':
      return 'run out';
    case 'stumped':
      return `st wk b ${bowler}`;
    case 'hit_wicket':
      return `hit wicket b ${bowler}`;
  }
}

export function createInitialInningsState(params: {
  inningsNumber: 1 | 2;
  battingTeam: string;
  bowlingTeam: string;
  battingSquad?: TeamSquad;
  bowlingSquad?: TeamSquad;
}): InningsState {
  const battingSquad = params.battingSquad ?? getSquadByTeamName(params.battingTeam);
  const bowlingSquad = params.bowlingSquad ?? getSquadByTeamName(params.bowlingTeam);

  const striker = battingSquad.batters[0];
  const nonStriker = battingSquad.batters[1];
  const currentBowler = bowlingSquad.bowlers[0];

  return {
    inningsNumber: params.inningsNumber,
    battingTeam: params.battingTeam,
    bowlingTeam: params.bowlingTeam,
    totalRuns: 0,
    wickets: 0,
    legalBalls: 0,
    currentOver: 0,
    currentBall: 0,
    overs: '0.0',
    currentRunRate: 0,
    extras: {
      wides: 0,
      noBalls: 0,
      byes: 0,
      legByes: 0,
      total: 0,
    },
    batters: [createBatterEntry(striker), createBatterEntry(nonStriker)],
    bowlers: [createBowlerEntry(currentBowler)],
    fallOfWickets: [],
    striker,
    nonStriker,
    currentBowler,
    nextBatterIndex: 2,
    currentBowlerIndex: 0,
    currentOverBowlerRuns: 0,
    currentOverLegalBalls: 0,
    isCompleted: false,
  };
}

function cloneInningsState(state: InningsState): InningsState {
  return {
    ...state,
    extras: { ...state.extras },
    batters: state.batters.map((batter) => ({ ...batter })),
    bowlers: state.bowlers.map((bowler) => ({ ...bowler })),
    fallOfWickets: state.fallOfWickets.map((fow) => ({ ...fow })),
  };
}

function buildDefaultCommentary(
  batsman: string,
  bowler: string,
  extrasType: DeliveryExtrasType,
  batRuns: number,
  extraRuns: number,
  wicket: boolean,
  wicketType: DismissalType | null,
  dismissedBatter: string | null,
): string {
  if (wicket && wicketType) {
    const outName = dismissedBatter ?? batsman;
    if (wicketType === 'run_out') {
      return `WICKET! ${outName} is run out (${batRuns + extraRuns} run${batRuns + extraRuns === 1 ? '' : 's'} taken).`;
    }
    return `WICKET! ${outName} is ${wicketType.replace('_', ' ')} off ${bowler}.`;
  }

  switch (extrasType) {
    case 'wide':
      return `${bowler} bowls a wide (${extraRuns} extra${extraRuns === 1 ? '' : 's'}).`;
    case 'no_ball':
      return `No-ball by ${bowler}! ${batRuns > 0 ? `${batsman} scores ${batRuns} run${batRuns === 1 ? '' : 's'}.` : 'Free hit coming up.'}`;
    case 'bye':
      return `${extraRuns} bye${extraRuns === 1 ? '' : 's'} taken.`;
    case 'leg_bye':
      return `${extraRuns} leg-bye${extraRuns === 1 ? '' : 's'} taken.`;
    case 'none':
      if (batRuns === 0) return `${bowler} to ${batsman}, no run.`;
      if (batRuns === 4) return `FOUR! ${batsman} drives ${bowler} to the boundary.`;
      if (batRuns === 6) return `SIX! ${batsman} launches ${bowler} over the ropes!`;
      return `${bowler} to ${batsman}, ${batRuns} run${batRuns === 1 ? '' : 's'}.`;
  }
}

export interface ApplyDeliveryContext {
  matchId: string;
  matchCycle: number;
  seq: number;
  maxOversPerInnings: number;
  target?: number | null;
  battingSquad?: TeamSquad;
  bowlingSquad?: TeamSquad;
  timestamp?: Date;
}

export interface ApplyDeliveryResult {
  nextState: InningsState;
  ball: BallRecordData;
  inningsCompleted: boolean;
  targetReached: boolean;
}

export function applyDelivery(
  currentState: InningsState,
  input: DeliveryInput,
  context: ApplyDeliveryContext,
): ApplyDeliveryResult {
  if (currentState.isCompleted || currentState.wickets >= 10) {
    throw new Error('Cannot apply delivery to a completed innings');
  }

  const state = cloneInningsState(currentState);
  const battingSquad = context.battingSquad ?? getSquadByTeamName(state.battingTeam);
  const bowlingSquad = context.bowlingSquad ?? getSquadByTeamName(state.bowlingTeam);

  const extrasType: DeliveryExtrasType = input.extrasType ?? 'none';
  const rawBatRuns = input.batRuns ?? 0;
  const rawExtraRuns = input.extraRuns ?? 0;
  const isWicket = Boolean(input.wicket);
  const wicketType: DismissalType | null = isWicket ? (input.wicketType ?? null) : null;

  if (!Number.isInteger(rawBatRuns) || rawBatRuns < 0 || rawBatRuns > 6) {
    throw new Error('batRuns must be an integer between 0 and 6');
  }
  if (!Number.isInteger(rawExtraRuns) || rawExtraRuns < 0) {
    throw new Error('extraRuns must be a non-negative integer');
  }
  if (isWicket && !wicketType) {
    throw new Error('wicketType is required when wicket is true');
  }

  // Enforce Laws of Cricket dismissal rules on extras.
  if (isWicket && wicketType) {
    if (extrasType === 'no_ball' && wicketType !== 'run_out') {
      throw new Error(`Batter cannot be dismissed ${wicketType} off a no-ball`);
    }
    if (extrasType === 'wide' && wicketType !== 'run_out' && wicketType !== 'stumped') {
      throw new Error(`Batter cannot be dismissed ${wicketType} off a wide`);
    }
  }

  // Normalize runs and delivery legality.
  let batRuns = rawBatRuns;
  let extraRuns = rawExtraRuns;
  let isLegalDelivery = true;
  let completedRunsForStrike = 0;
  let bowlerRunsThisBall = 0;
  let countsAsBallFaced = true;

  switch (extrasType) {
    case 'none':
      extraRuns = 0;
      isLegalDelivery = true;
      completedRunsForStrike = batRuns;
      bowlerRunsThisBall = batRuns;
      countsAsBallFaced = true;
      break;
    case 'wide':
      batRuns = 0;
      extraRuns = extraRuns > 0 ? extraRuns : 1;
      isLegalDelivery = false;
      completedRunsForStrike = Math.max(0, extraRuns - 1);
      bowlerRunsThisBall = extraRuns;
      countsAsBallFaced = false;
      state.extras.wides += extraRuns;
      break;
    case 'no_ball':
      extraRuns = extraRuns > 0 ? extraRuns : 1;
      isLegalDelivery = false;
      completedRunsForStrike = batRuns;
      bowlerRunsThisBall = extraRuns + batRuns;
      countsAsBallFaced = true;
      state.extras.noBalls += extraRuns;
      break;
    case 'bye':
      batRuns = 0;
      extraRuns = extraRuns > 0 ? extraRuns : 1;
      isLegalDelivery = true;
      completedRunsForStrike = extraRuns;
      bowlerRunsThisBall = 0; // Byes are not charged to the bowler.
      countsAsBallFaced = true;
      state.extras.byes += extraRuns;
      break;
    case 'leg_bye':
      batRuns = 0;
      extraRuns = extraRuns > 0 ? extraRuns : 1;
      isLegalDelivery = true;
      completedRunsForStrike = extraRuns;
      bowlerRunsThisBall = 0; // Leg-byes are not charged to the bowler.
      countsAsBallFaced = true;
      state.extras.legByes += extraRuns;
      break;
  }

  state.extras.total += extraRuns;
  const totalBallRuns = batRuns + extraRuns;
  const strikerAtDelivery = state.striker;
  const nonStrikerAtDelivery = state.nonStriker;
  const bowlerAtDelivery = state.currentBowler;

  // Update team totals and legal ball count.
  state.totalRuns += totalBallRuns;
  if (isLegalDelivery) {
    state.legalBalls += 1;
    state.currentOverLegalBalls += 1;
  }

  // Update batter statistics.
  const strikerStats = getOrCreateBatter(state.batters, strikerAtDelivery);
  if (countsAsBallFaced) {
    strikerStats.ballsFaced += 1;
  }
  strikerStats.runs += batRuns;
  if (batRuns === 4) strikerStats.fours += 1;
  if (batRuns === 6) strikerStats.sixes += 1;
  strikerStats.strikeRate = calculateStrikeRate(strikerStats.runs, strikerStats.ballsFaced);

  // Update bowler statistics.
  const bowlerStats = getOrCreateBowler(state.bowlers, bowlerAtDelivery);
  if (isLegalDelivery) {
    bowlerStats.legalBalls += 1;
  }
  bowlerStats.runsConceded += bowlerRunsThisBall;
  state.currentOverBowlerRuns += bowlerRunsThisBall;
  if (extrasType === 'wide') bowlerStats.wides += 1;
  if (extrasType === 'no_ball') bowlerStats.noBalls += 1;
  bowlerStats.overs = formatOvers(bowlerStats.legalBalls);
  bowlerStats.economyRate = calculateEconomyRate(bowlerStats.runsConceded, bowlerStats.legalBalls);

  // Handle strike rotation for completed runs first (matters for run-outs and end-of-over).
  if (completedRunsForStrike % 2 === 1) {
    const temp = state.striker;
    state.striker = state.nonStriker;
    state.nonStriker = temp;
  }

  // Handle dismissal if wicket fell.
  let dismissedBatterName: string | null = null;
  if (isWicket && wicketType) {
    const dismissedSide =
      wicketType === 'run_out' && input.dismissedBatter === 'non_striker'
        ? 'non_striker'
        : 'striker';

    dismissedBatterName =
      dismissedSide === 'non_striker' ? nonStrikerAtDelivery : strikerAtDelivery;

    const dismissedStats = getOrCreateBatter(state.batters, dismissedBatterName);
    dismissedStats.isOut = true;
    dismissedStats.wicketType = wicketType;
    dismissedStats.dismissalText = formatDismissalText(wicketType, bowlerAtDelivery);
    dismissedStats.dismissedBy = wicketType === 'run_out' ? null : bowlerAtDelivery;

    state.wickets += 1;
    // Run-outs are NOT credited to the bowler.
    if (wicketType !== 'run_out') {
      bowlerStats.wickets += 1;
    }

    state.fallOfWickets.push({
      wicketNumber: state.wickets,
      runs: state.totalRuns,
      legalBalls: state.legalBalls,
      overs: formatOvers(state.legalBalls),
      batter: dismissedBatterName,
      wicketType,
      seq: context.seq,
    });

    // Replace dismissed batter if innings is not all out.
    if (state.wickets < 10) {
      const incomingBatter =
        battingSquad.batters[state.nextBatterIndex] ??
        `Batter ${state.nextBatterIndex + 1}`;
      state.nextBatterIndex += 1;
      getOrCreateBatter(state.batters, incomingBatter);

      if (state.striker === dismissedBatterName) {
        state.striker = incomingBatter;
      } else {
        state.nonStriker = incomingBatter;
      }
    }
  }

  // Snapshot over/ball position for this delivery record.
  const ballOver = Math.floor(state.legalBalls / 6);
  const ballInOver = state.legalBalls % 6;

  // Handle over completion (maiden check, end-of-over strike swap, bowler rotation).
  if (isLegalDelivery && state.currentOverLegalBalls === 6) {
    if (state.currentOverBowlerRuns === 0) {
      bowlerStats.maidens += 1;
    }
    state.currentOverBowlerRuns = 0;
    state.currentOverLegalBalls = 0;

    // Swap strike at end of over.
    const temp = state.striker;
    state.striker = state.nonStriker;
    state.nonStriker = temp;

    // Rotate bowler for next over.
    if (bowlingSquad.bowlers.length > 0) {
      state.currentBowlerIndex = (state.currentBowlerIndex + 1) % bowlingSquad.bowlers.length;
      state.currentBowler = bowlingSquad.bowlers[state.currentBowlerIndex];
      getOrCreateBowler(state.bowlers, state.currentBowler);
    }
  }

  state.currentOver = ballOver;
  state.currentBall = ballInOver;
  state.overs = formatOvers(state.legalBalls);
  state.currentRunRate = calculateRunRate(state.totalRuns, state.legalBalls);

  const maxLegalBalls = context.maxOversPerInnings * 6;
  const targetReached =
    state.inningsNumber === 2 &&
    typeof context.target === 'number' &&
    state.totalRuns >= context.target;

  const inningsCompleted =
    state.wickets >= 10 || state.legalBalls >= maxLegalBalls || targetReached;

  state.isCompleted = inningsCompleted;

  const ball: BallRecordData = {
    matchId: context.matchId,
    matchCycle: context.matchCycle,
    innings: state.inningsNumber,
    seq: context.seq,
    over: ballOver,
    ball: ballInOver,
    batsman: strikerAtDelivery,
    nonStriker: nonStrikerAtDelivery,
    bowler: bowlerAtDelivery,
    runs: totalBallRuns,
    batRuns,
    extraRuns,
    extrasType,
    isLegalDelivery,
    wicket: isWicket,
    wicketType,
    dismissedBatter: dismissedBatterName,
    commentary:
      input.commentary ??
      buildDefaultCommentary(
        strikerAtDelivery,
        bowlerAtDelivery,
        extrasType,
        batRuns,
        extraRuns,
        isWicket,
        wicketType,
        dismissedBatterName,
      ),
    timestamp: context.timestamp ?? new Date(),
  };

  return {
    nextState: state,
    ball,
    inningsCompleted,
    targetReached,
  };
}

/**
 * Reconstructs an innings state strictly by replaying persisted Ball documents in seq order.
 */
export function reconstructInningsFromBalls(params: {
  inningsNumber: 1 | 2;
  battingTeam: string;
  bowlingTeam: string;
  balls: BallRecordData[];
  maxOversPerInnings: number;
  target?: number | null;
  battingSquad?: TeamSquad;
  bowlingSquad?: TeamSquad;
}): InningsState {
  let state = createInitialInningsState({
    inningsNumber: params.inningsNumber,
    battingTeam: params.battingTeam,
    bowlingTeam: params.bowlingTeam,
    battingSquad: params.battingSquad,
    bowlingSquad: params.bowlingSquad,
  });

  const sortedBalls = [...params.balls].sort((a, b) => a.seq - b.seq);

  for (const ball of sortedBalls) {
    const dismissedBatter: 'striker' | 'non_striker' | undefined =
      ball.wicket && ball.dismissedBatter === ball.nonStriker ? 'non_striker' : 'striker';

    const result = applyDelivery(
      state,
      {
        batRuns: ball.batRuns,
        extraRuns: ball.extraRuns,
        extrasType: ball.extrasType,
        wicket: ball.wicket,
        wicketType: ball.wicketType,
        dismissedBatter,
        commentary: ball.commentary,
      },
      {
        matchId: ball.matchId,
        matchCycle: ball.matchCycle,
        seq: ball.seq,
        maxOversPerInnings: params.maxOversPerInnings,
        target: params.target,
        battingSquad: params.battingSquad,
        bowlingSquad: params.bowlingSquad,
        timestamp: ball.timestamp,
      },
    );

    state = result.nextState;
  }

  return state;
}
