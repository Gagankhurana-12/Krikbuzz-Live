import { useEffect, useState } from 'react';
import { fetchCommentaryApi } from '../../services/ai.service';
import { getMatchBallSocket } from '../../services/ballSocket.service';
import type { CommentaryView } from '../../types/ai';

interface CommentaryPanelProps {
  matchId: string;
  currentMatchCycle: number;
}

function mergeCommentary(
  existing: CommentaryView[],
  incoming: CommentaryView[],
): CommentaryView[] {
  const bySeq = new Map<number, CommentaryView>();
  for (const item of existing) bySeq.set(item.seq, item);
  for (const item of incoming) bySeq.set(item.seq, item);
  return Array.from(bySeq.values()).sort((a, b) => b.seq - a.seq);
}

export function CommentaryPanel({ matchId, currentMatchCycle }: CommentaryPanelProps) {
  const [items, setItems] = useState<CommentaryView[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setIsLoading(true);
    setLoadError(null);
    setItems([]);

    fetchCommentaryApi(matchId, 0, 100)
      .then((res) => {
        if (!active) return;
        setItems(mergeCommentary([], res.commentary));
      })
      .catch(() => {
        if (!active) return;
        setLoadError('Unable to load AI commentary right now.');
      })
      .finally(() => {
        if (!active) return;
        setIsLoading(false);
      });

    const socketClient = getMatchBallSocket(matchId);
    const unsubscribe = socketClient.subscribeCommentary((event) => {
      if (!active) return;
      setItems((prev) => mergeCommentary(prev, [event.commentary]));
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [matchId]);

  const visibleItems = items.filter((item) => item.matchCycle === currentMatchCycle);

  return (
    <section
      aria-label="AI generated match commentary"
      className="rounded-2xl border border-slate-800 bg-slate-900/70 shadow-lg"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-5 py-3.5">
        <div>
          <h2 className="text-base font-semibold text-white">AI Commentary</h2>
          <p className="text-xs text-slate-400">
            Generated narrative grounded in persisted deliveries
          </p>
        </div>
        <span className="rounded-full border border-violet-500/40 bg-violet-500/15 px-2.5 py-0.5 text-[11px] font-medium text-violet-300">
          AI Generated
        </span>
      </div>

      <div className="max-h-72 divide-y divide-slate-800/70 overflow-y-auto px-5 py-2">
        {isLoading ? (
          <p className="py-8 text-center text-xs text-slate-400">Loading AI commentary...</p>
        ) : loadError ? (
          <p className="py-8 text-center text-xs text-rose-300">{loadError}</p>
        ) : visibleItems.length === 0 ? (
          <p className="py-8 text-center text-xs text-slate-400">
            No AI commentary generated yet. Configure an AI provider key on the server to enable
            live AI commentary.
          </p>
        ) : (
          visibleItems.map((item) => (
            <article key={item.id} className="py-3">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="font-semibold text-violet-300 tabular-nums">
                  Inn {item.innings} &middot; {item.over}.{item.ball}
                </span>
                <span className="text-slate-500 tabular-nums">
                  seq #{item.seq} &middot; {item.provider}
                </span>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-slate-200">{item.text}</p>
            </article>
          ))
        )}
      </div>
    </section>
  );
}
