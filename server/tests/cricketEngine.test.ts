import { describe, expect, it } from 'vitest';
import {
  applyDelivery,
  calculateRunRate,
  createInitialInningsState,
  formatOvers,
} from '../src/services/cricketEngine.js';
import type { DeliveryInput, InningsState } from '../src/types/cricket.js';

const BASE_CONTEXT = {
  matchId: 'test-match',
  matchCycle: 1,
  maxOversPerInnings: 5,
};

function makeState() {
  return createInitialInningsState({
    inningsNumber: 1,
    battingTeam: 'Mumbai Mavericks',
    bowlingTeam: 'Bengaluru Strikers',
  });
}

function play(state: InningsState, input: DeliveryInput, seq = 1, target?: number | null) {
  return applyDelivery(state, input, { ...BASE_CONTEXT, seq, target });
}

describe('Cricket Scoring Engine', () => {
  it('1. records a dot ball accurately', () => {
    const res = play(makeState(), { extrasType: 'none', batRuns: 0 });
    expect(res.nextState.totalRuns).toBe(0);
    expect(res.nextState.legalBalls).toBe(1);
    expect(res.nextState.overs).toBe('0.1');
    expect(res.ball.isLegalDelivery).toBe(true);
    expect(res.nextState.batters[0].ballsFaced).toBe(1);
  });

  it('2. records a single and rotates strike', () => {
    const initial = makeState();
    const res = play(initial, { extrasType: 'none', batRuns: 1 });
    expect(res.nextState.totalRuns).toBe(1);
    expect(res.nextState.striker).toBe(initial.nonStriker);
    expect(res.nextState.nonStriker).toBe(initial.striker);
    expect(res.nextState.batters[0].runs).toBe(1);
  });

  it('3. records a double and keeps strike', () => {
    const initial = makeState();
    const res = play(initial, { extrasType: 'none', batRuns: 2 });
    expect(res.nextState.totalRuns).toBe(2);
    expect(res.nextState.striker).toBe(initial.striker);
    expect(res.nextState.batters[0].runs).toBe(2);
  });

  it('4. records a four and increments batter fours', () => {
    const res = play(makeState(), { extrasType: 'none', batRuns: 4 });
    expect(res.nextState.totalRuns).toBe(4);
    expect(res.nextState.batters[0].fours).toBe(1);
    expect(res.nextState.batters[0].strikeRate).toBe(400);
  });

  it('5. records a six and increments batter sixes', () => {
    const res = play(makeState(), { extrasType: 'none', batRuns: 6 });
    expect(res.nextState.totalRuns).toBe(6);
    expect(res.nextState.batters[0].sixes).toBe(1);
    expect(res.nextState.batters[0].strikeRate).toBe(600);
  });

  it('6. records a wide without incrementing legal balls or batter balls faced', () => {
    const res = play(makeState(), { extrasType: 'wide', extraRuns: 1 });
    expect(res.nextState.totalRuns).toBe(1);
    expect(res.nextState.legalBalls).toBe(0);
    expect(res.nextState.extras.wides).toBe(1);
    expect(res.nextState.batters[0].ballsFaced).toBe(0);
    expect(res.nextState.bowlers[0].wides).toBe(1);
    expect(res.nextState.bowlers[0].runsConceded).toBe(1);
    expect(res.ball.isLegalDelivery).toBe(false);
  });

  it('7. records a no-ball with bat runs, counts ball faced, does not increment legal balls', () => {
    const res = play(makeState(), { extrasType: 'no_ball', extraRuns: 1, batRuns: 4 });
    expect(res.nextState.totalRuns).toBe(5);
    expect(res.nextState.legalBalls).toBe(0);
    expect(res.nextState.extras.noBalls).toBe(1);
    expect(res.nextState.batters[0].runs).toBe(4);
    expect(res.nextState.batters[0].ballsFaced).toBe(1);
    expect(res.nextState.batters[0].fours).toBe(1);
    expect(res.nextState.bowlers[0].noBalls).toBe(1);
    expect(res.nextState.bowlers[0].runsConceded).toBe(5);
    expect(res.ball.isLegalDelivery).toBe(false);
  });

  it('8. records a bye as legal ball and does not charge bowler', () => {
    const res = play(makeState(), { extrasType: 'bye', extraRuns: 2 });
    expect(res.nextState.totalRuns).toBe(2);
    expect(res.nextState.legalBalls).toBe(1);
    expect(res.nextState.extras.byes).toBe(2);
    expect(res.nextState.batters[0].runs).toBe(0);
    expect(res.nextState.bowlers[0].runsConceded).toBe(0);
  });

  it('9. records a leg-bye as legal ball and does not charge bowler', () => {
    const initial = makeState();
    const res = play(initial, { extrasType: 'leg_bye', extraRuns: 1 });
    expect(res.nextState.totalRuns).toBe(1);
    expect(res.nextState.legalBalls).toBe(1);
    expect(res.nextState.extras.legByes).toBe(1);
    expect(res.nextState.striker).toBe(initial.nonStriker);
    expect(res.nextState.bowlers[0].runsConceded).toBe(0);
  });

  it('10. records a bowled wicket and credits bowler', () => {
    const res = play(makeState(), { extrasType: 'none', wicket: true, wicketType: 'bowled' });
    expect(res.nextState.wickets).toBe(1);
    expect(res.nextState.bowlers[0].wickets).toBe(1);
    expect(res.nextState.batters[0].isOut).toBe(true);
    expect(res.nextState.batters[0].wicketType).toBe('bowled');
    expect(res.nextState.fallOfWickets).toHaveLength(1);
  });

  it('11. records a caught wicket and brings in next batter', () => {
    const initial = makeState();
    const res = play(initial, { extrasType: 'none', wicket: true, wicketType: 'caught' });
    expect(res.nextState.wickets).toBe(1);
    expect(res.nextState.bowlers[0].wickets).toBe(1);
    expect(res.nextState.striker).not.toBe(initial.striker);
    expect(res.nextState.batters).toHaveLength(3);
  });

  it('12. records run-out with completed runs and does NOT credit bowler', () => {
    const initial = makeState();
    const res = play(initial, {
      extrasType: 'none',
      batRuns: 1,
      wicket: true,
      wicketType: 'run_out',
      dismissedBatter: 'non_striker',
    });
    expect(res.nextState.totalRuns).toBe(1);
    expect(res.nextState.wickets).toBe(1);
    expect(res.nextState.bowlers[0].wickets).toBe(0);
    expect(res.ball.dismissedBatter).toBe(initial.nonStriker);
    expect(res.nextState.batters[0].runs).toBe(1);
    expect(res.nextState.batters[1].isOut).toBe(true);
  });

  it('prevents invalid dismissals on a no-ball', () => {
    expect(() =>
      play(makeState(), { extrasType: 'no_ball', wicket: true, wicketType: 'bowled' }),
    ).toThrow(/cannot be dismissed bowled off a no-ball/i);

    const allowedRunOut = play(makeState(), {
      extrasType: 'no_ball',
      extraRuns: 1,
      wicket: true,
      wicketType: 'run_out',
    });
    expect(allowedRunOut.nextState.wickets).toBe(1);
  });

  it('13. counts legal balls accurately across wides, no-balls, and legal deliveries', () => {
    let state = makeState();
    state = play(state, { extrasType: 'wide', extraRuns: 1 }, 1).nextState;
    state = play(state, { extrasType: 'none', batRuns: 1 }, 2).nextState;
    state = play(state, { extrasType: 'no_ball', extraRuns: 1, batRuns: 0 }, 3).nextState;
    state = play(state, { extrasType: 'bye', extraRuns: 1 }, 4).nextState;
    expect(state.legalBalls).toBe(2);
    expect(formatOvers(state.legalBalls)).toBe('0.2');
    expect(formatOvers(0)).toBe('0.0');
    expect(formatOvers(5)).toBe('0.5');
    expect(formatOvers(6)).toBe('1.0');
    expect(formatOvers(8)).toBe('1.2');
  });

  it('14 & 15. rotates strike on odd runs, swaps at end of over, and tracks maiden over', () => {
    let state = makeState();
    const openingBowler = state.currentBowler;
    const openingStriker = state.striker;
    const openingNonStriker = state.nonStriker;

    for (let i = 1; i <= 6; i++) {
      state = play(state, { extrasType: 'none', batRuns: 0 }, i).nextState;
    }

    expect(state.legalBalls).toBe(6);
    expect(state.overs).toBe('1.0');
    expect(state.striker).toBe(openingNonStriker);
    expect(state.nonStriker).toBe(openingStriker);
    expect(state.currentBowler).not.toBe(openingBowler);
    expect(state.bowlers[0].maidens).toBe(1);
  });

  it('16. completes innings after 10 wickets and never exceeds 10 wickets', () => {
    let state = makeState();
    for (let i = 1; i <= 10; i++) {
      state = play(state, { extrasType: 'none', wicket: true, wicketType: 'bowled' }, i).nextState;
    }

    expect(state.wickets).toBe(10);
    expect(state.isCompleted).toBe(true);
    expect(() =>
      play(state, { extrasType: 'none', batRuns: 1 }, 11),
    ).toThrow(/completed innings/i);
  });

  it('17. calculates run-rate accurately from legalBalls', () => {
    expect(calculateRunRate(10, 0)).toBe(0);
    expect(calculateRunRate(6, 6)).toBe(6);
    expect(calculateRunRate(12, 8)).toBe(9);
  });

  it('18. maintains accurate batter and bowler statistics across mixed deliveries', () => {
    let state = makeState();
    const opener = state.striker;
    state = play(state, { extrasType: 'none', batRuns: 4 }, 1).nextState;
    state = play(state, { extrasType: 'wide', extraRuns: 1 }, 2).nextState;
    state = play(state, { extrasType: 'bye', extraRuns: 2 }, 3).nextState;
    state = play(state, { extrasType: 'none', batRuns: 6 }, 4).nextState;

    const batter = state.batters.find((b) => b.name === opener)!;
    const bowler = state.bowlers[0];

    expect(state.totalRuns).toBe(13);
    expect(state.legalBalls).toBe(3);
    expect(batter.runs).toBe(10);
    expect(batter.ballsFaced).toBe(3);
    expect(batter.fours).toBe(1);
    expect(batter.sixes).toBe(1);
    expect(bowler.runsConceded).toBe(11); // 4 + 1 (wide) + 6; bye (2) excluded
    expect(bowler.legalBalls).toBe(3);
    expect(bowler.wides).toBe(1);
    expect(bowler.economyRate).toBe(22);
  });
});
