import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../hooks';
import { ApiClientError } from '../../services/api';
import {
  fetchMyPredictionsApi,
  submitPredictionApi,
} from '../../services/prediction.service';
import type { MatchSummary } from '../../types/matchCenter';
import type { OverPredictionBucket, OverPredictionView } from '../../types/prediction';

interface PredictionPanelProps {
  match: MatchSummary;
}

const BUCKET_OPTIONS: { value: OverPredictionBucket; label: string; hint: string }[] = [
  { value: '0-5', label: '0–5 runs', hint: 'Tight over' },
  { value: '6-10', label: '6–10 runs', hint: 'Balanced over' },
  { value: '11+', label: '11+ runs', hint: 'Big over' },
];

const STATUS_BADGE_CLASS: Record<OverPredictionView['status'], string> = {
  pending: 'border-sky-500/40 bg-sky-500/15 text-sky-300',
  locked: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
  scored: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
};

export function PredictionPanel({ match }: PredictionPanelProps) {
  const { isAuthenticated, token } = useAuth();
  const [predictions, setPredictions] = useState<OverPredictionView[]>([]);
  const [selectedBucket, setSelectedBucket] = useState<OverPredictionBucket>('6-10');
  const [isLoading, setIsLoading] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Predict the next unstarted over strictly from persisted match progress.
  const activeOverNumber = Math.floor(match.legalBalls / 6) + 1;
  const currentOverInProgress = match.currentBall > 0;
  const upcomingOver = currentOverInProgress ? activeOverNumber + 1 : activeOverNumber;
  const canPredictUpcomingOver =
    match.status === 'live' && upcomingOver >= 1 && upcomingOver <= match.maxOversPerInnings;

  const existingForUpcoming = predictions.find(
    (p) =>
      p.matchCycle === match.matchCycle &&
      p.innings === match.innings &&
      p.over === upcomingOver,
  );

  const loadPredictions = useCallback(async () => {
    if (!isAuthenticated || !token) {
      setPredictions([]);
      return;
    }

    setIsLoading(true);
    try {
      const res = await fetchMyPredictionsApi(match.matchId, token);
      setPredictions(res.predictions);
    } catch {
      // Leave existing list intact on transient errors.
    } finally {
      setIsLoading(false);
    }
  }, [isAuthenticated, token, match.matchId]);

  useEffect(() => {
    void loadPredictions();
  }, [loadPredictions, match.matchCycle, match.innings, match.currentOver, match.status]);

  const handleSubmit = async () => {
    if (!token || !canPredictUpcomingOver || existingForUpcoming || isSubmitting) {
      return;
    }

    setError(null);
    setSuccessMessage(null);
    setIsSubmitting(true);

    try {
      const res = await submitPredictionApi(
        match.matchId,
        {
          innings: match.innings,
          over: upcomingOver,
          bucket: selectedBucket,
        },
        token,
      );
      setPredictions((prev) => [res.prediction, ...prev]);
      setSuccessMessage(`Prediction saved for Over ${upcomingOver} (${selectedBucket}).`);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError(err.message);
      } else {
        setError('Unable to submit prediction. Please try again.');
      }
      // Refresh list in case the over locked or a prediction already exists.
      void loadPredictions();
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <section
      aria-label="Over predictions"
      className="flex h-full flex-col rounded-2xl border border-slate-800/90 bg-slate-900/80 shadow-lg"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-5 py-3.5">
        <div>
          <h2 className="text-base font-semibold text-white">Over Predictions</h2>
          <p className="text-xs text-slate-400">
            Exact bucket: 10 pts &middot; Adjacent: 3 pts &middot; Locks on first delivery
          </p>
        </div>
        {canPredictUpcomingOver && (
          <span className="rounded-full border border-slate-700 bg-slate-800/80 px-2.5 py-0.5 text-xs text-slate-300">
            Inn {match.innings} &middot; Over {upcomingOver}
          </span>
        )}
      </div>

      <div className="space-y-4 p-5">
        {!isAuthenticated ? (
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 text-center">
            <p className="text-sm text-slate-300">
              Sign in to predict runs in upcoming overs and earn points.
            </p>
            <Link
              to="/login"
              className="mt-3 inline-block rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400"
            >
              Sign in to predict
            </Link>
          </div>
        ) : (
          <>
            {canPredictUpcomingOver ? (
              <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-medium text-white">
                    Predict runs for <span className="text-emerald-400">Over {upcomingOver}</span>
                  </p>
                  {existingForUpcoming && (
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium uppercase ${STATUS_BADGE_CLASS[existingForUpcoming.status]}`}
                    >
                      {existingForUpcoming.status}
                    </span>
                  )}
                </div>

                {existingForUpcoming ? (
                  <p className="text-xs text-slate-300">
                    Your prediction:{' '}
                    <strong className="text-white">{existingForUpcoming.bucket}</strong> runs
                    {existingForUpcoming.status === 'locked' && ' (locked for this over)'}
                    {existingForUpcoming.status === 'pending' && ' (locks on first delivery)'}
                  </p>
                ) : (
                  <>
                    <div
                      role="radiogroup"
                      aria-label="Prediction run bucket"
                      className="grid grid-cols-3 gap-2"
                    >
                      {BUCKET_OPTIONS.map((option) => {
                        const isSelected = selectedBucket === option.value;
                        return (
                          <button
                            key={option.value}
                            type="button"
                            role="radio"
                            aria-checked={isSelected}
                            disabled={isSubmitting}
                            onClick={() => setSelectedBucket(option.value)}
                            className={`rounded-xl border px-3 py-2.5 text-center transition focus:outline-none focus:ring-2 focus:ring-emerald-500 disabled:opacity-60 ${
                              isSelected
                                ? 'border-emerald-500 bg-emerald-500/15 text-emerald-200'
                                : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-600 hover:text-white'
                            }`}
                          >
                            <div className="text-xs font-semibold">{option.label}</div>
                            <div className="mt-0.5 text-[10px] text-slate-400">{option.hint}</div>
                          </button>
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={() => void handleSubmit()}
                      className="w-full rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {isSubmitting ? 'Submitting...' : `Submit prediction (${selectedBucket})`}
                    </button>
                  </>
                )}

                {error && (
                  <div
                    role="alert"
                    className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300"
                  >
                    {error}
                  </div>
                )}

                {successMessage && (
                  <div
                    role="status"
                    className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300"
                  >
                    {successMessage}
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 text-xs text-slate-400">
                No upcoming overs available to predict right now. Waiting for the next innings or
                match cycle.
              </div>
            )}

            {/* User prediction history */}
            <div>
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Your Predictions
                </h3>
                {isLoading && <span className="text-[11px] text-slate-500">Refreshing...</span>}
              </div>

              {predictions.length === 0 ? (
                <p className="text-xs text-slate-500">You have not made any predictions yet.</p>
              ) : (
                <div className="max-h-56 divide-y divide-slate-800/70 overflow-y-auto rounded-xl border border-slate-800">
                  {predictions.map((pred) => (
                    <div
                      key={pred.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                    >
                      <div>
                        <span className="font-medium text-white">
                          Cycle #{pred.matchCycle} &middot; Inn {pred.innings} &middot; Over{' '}
                          {pred.over}
                        </span>
                        <span className="ml-2 text-slate-300">({pred.bucket})</span>
                      </div>

                      <div className="flex items-center gap-2 tabular-nums">
                        {pred.status === 'scored' && (
                          <span className="text-slate-300">
                            {pred.actualRuns !== null ? `${pred.actualRuns} runs` : 'No over'}
                            {' · '}
                            <strong
                              className={
                                (pred.pointsAwarded ?? 0) === 10
                                  ? 'text-emerald-400'
                                  : (pred.pointsAwarded ?? 0) === 3
                                    ? 'text-amber-300'
                                    : 'text-slate-400'
                              }
                            >
                              +{pred.pointsAwarded ?? 0} pts
                            </strong>
                          </span>
                        )}
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-medium uppercase ${STATUS_BADGE_CLASS[pred.status]}`}
                        >
                          {pred.status}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </section>
  );
}
