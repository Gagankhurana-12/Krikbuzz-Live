import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../hooks';
import { ApiClientError } from '../../services/api';
import { getMatchBallSocket } from '../../services/ballSocket.service';
import { fetchChatHistoryApi, sendChatMessageApi } from '../../services/chat.service';
import type { ChatMessageView } from '../../types/chat';

interface ChatPanelProps {
  matchId: string;
}

type SendFeedbackState =
  | { kind: 'idle' }
  | { kind: 'sending' }
  | { kind: 'sent'; message: string }
  | { kind: 'rejected'; message: string }
  | { kind: 'unavailable'; message: string }
  | { kind: 'rate_limited'; message: string }
  | { kind: 'error'; message: string };

const MAX_CHAT_LENGTH = 500;
const CHAT_PAGE_SIZE = 30;

function mergeMessages(
  existing: ChatMessageView[],
  incoming: ChatMessageView[],
): ChatMessageView[] {
  const byId = new Map<string, ChatMessageView>();
  for (const msg of existing) byId.set(msg.id, msg);
  for (const msg of incoming) byId.set(msg.id, msg);
  // Display oldest -> newest chronologically for natural reading.
  return Array.from(byId.values()).sort(
    (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.id.localeCompare(b.id),
  );
}

export function ChatPanel({ matchId }: ChatPanelProps) {
  const { isAuthenticated, token } = useAuth();
  const [messages, setMessages] = useState<ChatMessageView[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingOlder, setIsLoadingOlder] = useState(false);
  const [draft, setDraft] = useState('');
  const [feedback, setFeedback] = useState<SendFeedbackState>({ kind: 'idle' });
  const isSubmittingRef = useRef(false);

  const loadInitialHistory = useCallback(async () => {
    setIsLoading(true);
    setMessages([]);
    setHasMore(false);
    setNextCursor(null);

    try {
      const res = await fetchChatHistoryApi(matchId, { limit: CHAT_PAGE_SIZE });
      setMessages(mergeMessages([], res.messages));
      setHasMore(res.hasMore);
      setNextCursor(res.nextCursor);
    } catch {
      // Non-fatal: chat history can be retried.
    } finally {
      setIsLoading(false);
    }
  }, [matchId]);

  useEffect(() => {
    let active = true;
    void loadInitialHistory();

    const socketClient = getMatchBallSocket(matchId);
    const unsubscribe = socketClient.subscribeChat((event) => {
      if (!active) return;
      setMessages((prev) => mergeMessages(prev, [event.message]));
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [matchId, loadInitialHistory]);

  const handleLoadOlder = async () => {
    if (isLoadingOlder || !nextCursor) return;

    setIsLoadingOlder(true);
    try {
      const res = await fetchChatHistoryApi(matchId, {
        cursor: nextCursor,
        limit: CHAT_PAGE_SIZE,
      });
      setMessages((prev) => mergeMessages(prev, res.messages));
      setHasMore(res.hasMore);
      setNextCursor(res.nextCursor);
    } catch {
      // Ignore transient pagination error.
    } finally {
      setIsLoadingOlder(false);
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = draft.trim();
    if (!token || !trimmed || isSubmittingRef.current) return;

    isSubmittingRef.current = true;
    setFeedback({ kind: 'sending' });

    try {
      const res = await sendChatMessageApi(matchId, trimmed, token);
      // Confirm message ONLY after backend moderation & persistence succeed.
      setMessages((prev) => mergeMessages(prev, [res.message]));
      setDraft('');
      setFeedback({ kind: 'sent', message: 'Message sent.' });
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.status === 422) {
          setFeedback({
            kind: 'rejected',
            message: `Message not published: ${err.message}`,
          });
        } else if (err.status === 429) {
          setFeedback({
            kind: 'rate_limited',
            message: err.message,
          });
        } else if (err.status === 503) {
          setFeedback({
            kind: 'unavailable',
            message: 'Moderation is temporarily unavailable. Please retry in a moment.',
          });
        } else {
          setFeedback({ kind: 'error', message: err.message });
        }
      } else {
        setFeedback({
          kind: 'unavailable',
          message: 'Unable to send message right now. Please try again.',
        });
      }
    } finally {
      isSubmittingRef.current = false;
    }
  };

  const isSending = feedback.kind === 'sending';

  return (
    <section
      aria-label="Live fan chat"
      className="flex h-full flex-col rounded-2xl border border-slate-800/90 bg-slate-900/80 shadow-lg"
    >
      <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
        <div>
          <h2 className="text-base font-semibold text-white">Fan Chat</h2>
          <p className="text-xs text-slate-400">AI-moderated &middot; Max 5 msgs / 10s</p>
        </div>
        <span className="rounded-full border border-slate-700 bg-slate-800/80 px-2.5 py-0.5 text-[11px] text-slate-300">
          {messages.length} msgs
        </span>
      </div>

      {hasMore && (
        <div className="border-b border-slate-800/70 px-5 py-2 text-center">
          <button
            type="button"
            disabled={isLoadingOlder}
            onClick={() => void handleLoadOlder()}
            className="text-xs font-medium text-emerald-400 transition hover:text-emerald-300 disabled:opacity-60"
          >
            {isLoadingOlder ? 'Loading older messages...' : 'Load older messages'}
          </button>
        </div>
      )}

      <div className="max-h-72 min-h-[160px] flex-1 space-y-3 overflow-y-auto px-5 py-4">
        {isLoading ? (
          <p className="py-8 text-center text-xs text-slate-400">Loading chat history...</p>
        ) : messages.length === 0 ? (
          <p className="py-8 text-center text-xs text-slate-400">
            No messages yet. Be the first fan to cheer!
          </p>
        ) : (
          messages.map((msg) => (
            <article key={msg.id} className="rounded-xl border border-slate-800/70 bg-slate-950/60 px-3.5 py-2.5">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs font-semibold text-emerald-300">{msg.displayName}</span>
                <time className="text-[10px] text-slate-500">
                  {new Date(msg.createdAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </time>
              </div>
              <p className="mt-1 break-words text-xs leading-relaxed text-slate-200">{msg.text}</p>
            </article>
          ))
        )}
      </div>

      <div className="border-t border-slate-800 p-4">
        {!isAuthenticated ? (
          <div className="text-center">
            <p className="text-xs text-slate-400">Sign in to join the live fan chat.</p>
            <Link
              to="/login"
              className="mt-2.5 inline-block rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400"
            >
              Sign in to chat
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-2.5">
            <div className="flex gap-2">
              <input
                type="text"
                value={draft}
                maxLength={MAX_CHAT_LENGTH}
                disabled={isSending}
                onChange={(e) => {
                  setDraft(e.target.value);
                  if (feedback.kind !== 'idle' && feedback.kind !== 'sending') {
                    setFeedback({ kind: 'idle' });
                  }
                }}
                placeholder="Share your thoughts on the match..."
                aria-label="Chat message"
                className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500 disabled:opacity-60"
              />
              <button
                type="submit"
                disabled={isSending || draft.trim().length === 0}
                className="shrink-0 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isSending ? 'Sending...' : 'Send'}
              </button>
            </div>

            <div className="flex items-center justify-between text-[11px] text-slate-500">
              <span>
                {draft.length}/{MAX_CHAT_LENGTH}
              </span>
              {feedback.kind === 'sending' && <span className="text-sky-300">Checking &amp; sending...</span>}
              {feedback.kind === 'sent' && <span className="text-emerald-400">{feedback.message}</span>}
            </div>

            {feedback.kind === 'rejected' && (
              <div
                role="alert"
                className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300"
              >
                {feedback.message}
              </div>
            )}

            {feedback.kind === 'rate_limited' && (
              <div
                role="alert"
                className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-300"
              >
                {feedback.message}
              </div>
            )}

            {(feedback.kind === 'unavailable' || feedback.kind === 'error') && (
              <div
                role="alert"
                className="rounded-lg border border-slate-600 bg-slate-800 px-3 py-2 text-xs text-slate-200"
              >
                {feedback.message}
              </div>
            )}
          </form>
        )}
      </div>
    </section>
  );
}
