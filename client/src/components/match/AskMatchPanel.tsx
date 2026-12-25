import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../hooks';
import { askMatchApi } from '../../services/ai.service';
import { ApiClientError } from '../../services/api';
import type { AskMatchResponse } from '../../types/ai';

interface AskMatchPanelProps {
  matchId: string;
}

const MAX_QUESTION_LENGTH = 400;

const SAMPLE_QUESTIONS = [
  'Who is the top scorer?',
  'Who is the top wicket-taker?',
  'What is the current run rate?',
  'How many wickets fell in this innings?',
];

export function AskMatchPanel({ matchId }: AskMatchPanelProps) {
  const { isAuthenticated, token } = useAuth();
  const [question, setQuestion] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [result, setResult] = useState<AskMatchResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isRateLimited, setIsRateLimited] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = question.trim();
    if (!token || trimmed.length < 3 || isLoading) return;

    setIsLoading(true);
    setError(null);
    setIsRateLimited(false);
    setResult(null);

    try {
      const response = await askMatchApi(matchId, trimmed, token);
      setResult(response);
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.status === 429) {
          setIsRateLimited(true);
        }
        setError(err.message);
      } else {
        setError('Unable to reach Ask the Match right now. Please try again.');
      }
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <section
      aria-label="Ask the Match AI Q&A"
      className="flex h-full flex-col rounded-2xl border border-slate-800/90 bg-slate-900/80 shadow-lg"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-5 py-3.5">
        <div>
          <h2 className="text-base font-semibold text-white">Ask the Match</h2>
          <p className="text-xs text-slate-400">
            Grounded Q&amp;A using persisted match &amp; delivery data &middot; 5 q / 60s
          </p>
        </div>
        <span className="rounded-full border border-sky-500/40 bg-sky-500/15 px-2.5 py-0.5 text-[11px] font-medium text-sky-300">
          AI Analyst
        </span>
      </div>

      <div className="flex flex-1 flex-col">
        <div className="flex flex-1 flex-col justify-center gap-3 px-5 py-4">
          {!isAuthenticated ? (
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 text-center">
              <p className="text-xs text-slate-300">
                Sign in to ask grounded questions about the current match.
              </p>
              <Link
                to="/login"
                className="mt-2.5 inline-block rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400"
              >
                Sign in to ask
              </Link>
            </div>
          ) : (
            <>
              {error && (
                <div
                  role="alert"
                  className={`rounded-lg border px-3 py-2 text-xs ${
                    isRateLimited
                      ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                      : 'border-rose-500/40 bg-rose-500/10 text-rose-300'
                  }`}
                >
                  {error}
                </div>
              )}

              {result ? (
                <div className="space-y-2.5 rounded-xl border border-slate-800 bg-slate-950/70 p-4">
                  {result.insufficientEvidence && (
                    <span className="inline-block rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-0.5 text-[10px] font-medium uppercase text-amber-300">
                      Insufficient match data
                    </span>
                  )}
                  <p className="text-xs leading-relaxed text-slate-200">{result.answer}</p>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-2 text-[11px]">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-slate-500">Sources:</span>
                      {result.citedSeqs.length === 0 ? (
                        <span className="text-slate-500">Scorecard summary</span>
                      ) : (
                        result.citedSeqs.map((seq) => (
                          <span
                            key={seq}
                            className="rounded border border-slate-700 bg-slate-800/80 px-1.5 py-0.5 text-slate-300 tabular-nums"
                          >
                            seq #{seq}
                          </span>
                        ))
                      )}
                    </div>
                    <span className="text-slate-500">
                      {result.provider} / {result.model}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="space-y-3 text-center">
                  <p className="text-xs text-slate-400">
                    Answers come strictly from stored match &amp; delivery records.
                  </p>
                  <div className="flex flex-wrap justify-center gap-2">
                    {SAMPLE_QUESTIONS.map((sample) => (
                      <button
                        key={sample}
                        type="button"
                        disabled={isLoading}
                        onClick={() => setQuestion(sample)}
                        className="rounded-full border border-slate-700/80 bg-slate-950/70 px-3 py-1.5 text-[11px] text-slate-300 transition hover:border-sky-500/50 hover:text-sky-200 disabled:opacity-60"
                      >
                        {sample}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {isAuthenticated && (
          <div className="border-t border-slate-800 p-4">
            <form onSubmit={handleSubmit} className="space-y-2.5">
              <div className="flex gap-2">
                <input
                  type="text"
                  value={question}
                  maxLength={MAX_QUESTION_LENGTH}
                  disabled={isLoading}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="e.g. Who is the top wicket-taker so far?"
                  aria-label="Ask a question about this match"
                  className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500 disabled:opacity-60"
                />
                <button
                  type="submit"
                  disabled={isLoading || question.trim().length < 3}
                  className="shrink-0 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isLoading ? 'Thinking...' : 'Ask'}
                </button>
              </div>
              <div className="text-[11px] text-slate-500">
                {question.length}/{MAX_QUESTION_LENGTH}
              </div>
            </form>
          </div>
        )}
      </div>
    </section>
  );
}
