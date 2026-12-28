/** What the group says about one stay. The comments load when someone opens them. */
import { MessageSquare } from 'lucide-react';
import { useCallback, useEffect, useId, useState } from 'react';
import type { TripState } from '../../../shared/api';
import { questionMessage } from '../../../shared/message';
import { MAX_TEXT, type Comment } from '../../../shared/talk';
import type { Stay } from '../../../shared/types';
import { count } from '../../../shared/words';
import { api, groupCode } from '../../lib/api';
import { when } from '../../lib/clock';
import { useSave } from '../../lib/hooks';
import { Avatar, Field, NewDot, Problem, Share } from '../../ui';

type Refresh = () => Promise<void>;

export function Comments({ stay, trip, refresh }: { stay: Stay; trip: TripState; refresh: Refresh }) {
  const [open, setOpen] = useState(false);
  const panel = useId();
  const me = trip.people.find((p) => p.id === trip.me);
  const talk = trip.talk.find((t) => t.stayId === stay.id);
  const total = talk?.count ?? 0;
  if (!me?.approved || (trip.archived && total === 0)) return null;
  return (
    <div className="talk">
      <button type="button" className="text-button" aria-expanded={open} aria-controls={open ? panel : undefined} onClick={() => setOpen(!open)}>
        <MessageSquare size={16} aria-hidden="true" />
        {total === 0 ? 'Ask or comment' : count(total, 'comment')}
        {talk && talk.open > 0 && ` · ${count(talk.open, 'open question')}`}
        {talk?.unread && !trip.archived && <NewDot label="new" />}
        <span className="sr-only"> about {stay.name}</span>
      </button>
      {open && (
        <div id={panel}>
          <Thread stay={stay} trip={trip} refresh={refresh} stamp={`${total}-${talk?.open ?? 0}`} unread={talk?.unread === true && !trip.archived} />
        </div>
      )}
    </div>
  );
}

function Thread({ stay, trip, refresh, stamp, unread }: { stay: Stay; trip: TripState; refresh: Refresh; /** Changes when there is something to load. */ stamp: string; unread: boolean }) {
  const [comments, setComments] = useState<Comment[] | null>(null);
  const reading = useSave(useCallback(async () => {}, []));
  const { save: read } = reading;
  const load = useCallback(async () => {
    const next = await api.comments.list(stay.id);
    setComments(next);
    return next;
  }, [stay.id]);
  useEffect(() => {
    void read(async () => {
      const last = (await load()).at(-1);
      if (!unread || !last) return;
      await api.seen(stay.id, last.id);
      await refresh();
    });
  }, [read, load, stamp, unread, stay.id, refresh]);

  const { saving, problem, clear, save } = useSave(useCallback(async () => void (await Promise.all([load(), refresh()])), [load, refresh]));
  const [text, setText] = useState('');
  const [question, setQuestion] = useState(false);
  const send = async () => {
    if (await save(() => api.comments.add(stay.id, text, question))) {
      setText('');
      setQuestion(false);
    }
  };
  return (
    <>
      {comments === null && !reading.problem && <p className="hint">Loading…</p>}
      <Problem problem={reading.problem} />
      {comments && comments.length > 0 && (
        <ul className="comments" aria-label={`Comments about ${stay.name}`}>
          {comments.map((c) => (
            <One key={c.id} comment={c} stay={stay} trip={trip} saving={saving} save={save} />
          ))}
        </ul>
      )}
      {!trip.archived && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <Field label="Your comment" error={problem?.fields['text']}>
            <textarea rows={2} maxLength={MAX_TEXT} value={text} onChange={(e) => { clear(); setText(e.target.value); }} />
          </Field>
          <div className="send-row">
            <label className="tick">
              <input type="checkbox" checked={question} onChange={(e) => setQuestion(e.target.checked)} />
              <span>This is a question</span>
            </label>
            <button className="button button-quiet" disabled={saving || text.trim() === ''}>
              {saving ? 'One moment…' : 'Send'}
            </button>
          </div>
        </form>
      )}
      <Problem problem={problem} />
    </>
  );
}

function One({ comment: c, stay, trip, saving, save }: { comment: Comment; stay: Stay; trip: TripState; saving: boolean; save: (action: () => Promise<unknown>) => Promise<boolean> }) {
  const [removing, setRemoving] = useState(false);
  const [asking, setAsking] = useState(false);
  const isMine = c.personId !== null && c.personId === trip.me;
  const name = isMine ? 'You' : (trip.people.find((p) => p.id === c.personId)?.name ?? 'Someone who left');
  const link = `${location.origin}/t/${trip.link ?? groupCode()}#stays/${stay.city}`;
  if (c.removed) {
    return (
      <li>
        <p className="hint">Removed by an admin</p>
      </li>
    );
  }
  return (
    <li>
      {c.personId !== null && <Avatar id={c.personId} size={30} />}
      <div>
        <p className="comment-top">
          <strong>{name}</strong> <small>{when(c.at)}</small>
          {c.question && <span className={c.answered ? 'new-tag is-done' : 'new-tag'}>{c.answered ? 'Answered' : 'Question'}</span>}
        </p>
        <p className="typed">{c.text}</p>
        {!trip.archived && (isMine || trip.admin) && (
          <div className="entry-actions">
            {removing ? (
              <>
                <button type="button" className="text-button" disabled={saving} onClick={() => void save(() => api.comments.remove(c.id))}>
                  Yes, delete
                </button>
                <button type="button" className="text-button" onClick={() => setRemoving(false)}>
                  Keep it
                </button>
              </>
            ) : (
              <>
                {c.question && (
                  <button type="button" className="text-button" disabled={saving} onClick={() => void save(() => api.comments.answered(c.id, !c.answered))}>
                    {c.answered ? 'Not answered yet' : 'Mark answered'}
                  </button>
                )}
                {c.question && !c.answered && isMine && (
                  <button type="button" className="text-button" aria-expanded={asking} onClick={() => setAsking(!asking)}>
                    Ask on WhatsApp
                  </button>
                )}
                <button type="button" className="text-button" onClick={() => setRemoving(true)}>
                  Delete
                </button>
              </>
            )}
          </div>
        )}
        {asking && !c.answered && (
          <div className="ask">
            <p className="hint">This has the group link in it, so only send it to people on the trip.</p>
            <Share message={questionMessage(trip.plan, stay.name, c.text, link)} />
          </div>
        )}
      </div>
    </li>
  );
}
