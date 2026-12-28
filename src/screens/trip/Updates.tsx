/** News from the admins: what everyone reads on the Trip tab, and where admins write it. */
import { Megaphone, MessageCircle, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { TripState } from '../../../shared/api';
import { drafts, updateMessage } from '../../../shared/message';
import { MAX_TEXT, tidyText, type Update } from '../../../shared/talk';
import { api, groupCode } from '../../lib/api';
import { today, when } from '../../lib/clock';
import { useSave } from '../../lib/hooks';
import { Field, Problem, Share } from '../../ui';

type Refresh = () => Promise<void>;

const groupLink = (trip: TripState): string => `${location.origin}/t/${trip.link ?? groupCode()}`;

/** The latest update, for everyone. */
export function Updates({ trip, refresh }: { trip: TripState; refresh: Refresh }) {
  const [latest, ...earlier] = trip.updates;
  const latestId = latest?.id;
  // Stays "New" while this screen is open, although the server is told straight away.
  const [fresh, setFresh] = useState<number | null>(null);
  const isNew = trip.newUpdate && !trip.archived;
  if (isNew && latestId !== undefined && fresh !== latestId) setFresh(latestId);
  useEffect(() => {
    if (!isNew || latestId === undefined) return;
    // If this doesn't get through, the update stays marked as new and the next visit tries again.
    api.seen('updates', latestId).then(refresh, (error: unknown) => console.warn('Could not mark the update as read', error));
  }, [isNew, latestId, refresh]);

  if (!latest && !trip.chat) return null;
  return (
    <section className="card updates" aria-labelledby="updates-title">
      <h2 id="updates-title">
        <Megaphone size={19} aria-hidden="true" /> {latest ? 'Latest update' : 'Group chat'} {latest && fresh === latest.id && <span className="new-tag">New</span>}
      </h2>
      {latest && <Note update={latest} />}
      {earlier.length > 0 && (
        <details>
          <summary>Earlier updates</summary>
          {earlier.map((u) => (
            <Note key={u.id} update={u} />
          ))}
        </details>
      )}
      {trip.chat && (
        <a className="button button-quiet" href={trip.chat} target="_blank" rel="noreferrer">
          <MessageCircle size={18} aria-hidden="true" /> Open the WhatsApp group
        </a>
      )}
    </section>
  );
}

function Note({ update }: { update: Update }) {
  return (
    <div className="update">
      <p className="typed">{update.text}</p>
      <small>
        {update.who}, {when(update.at)}
      </small>
    </div>
  );
}

/** For admins: write an update, then pass it on to the group chat. */
export function PostUpdate({ trip, refresh }: { trip: TripState; refresh: Refresh }) {
  const { saving, problem, clear, save } = useSave(refresh);
  const [text, setText] = useState('');
  /** The update whose message for the chat is open. */
  const [sharing, setSharing] = useState<string | null>(null);
  const post = async () => {
    const tidy = tidyText(text);
    if (tidy !== null && (await save(() => api.organise.postUpdate(tidy)))) {
      setSharing(tidy);
      setText('');
    }
  };
  const latest = trip.updates[0];
  return (
    <section className="card post-update" aria-labelledby="post-title">
      <h2 id="post-title">Post an update</h2>
      <p className="hint">Everyone on the trip sees it on the Trip tab. The site doesn't send messages itself, so pass it on to your group chat too.</p>
      <ul className="places" aria-label="Start from a ready-made update">
        {drafts(trip.plan, trip.stops, trip.stays, trip.replyBy, today()).map((d) => (
          <li key={d.label}>
            <button type="button" className="chip-button" onClick={() => { clear(); setText(d.text); }}>
              {d.label}
            </button>
          </li>
        ))}
      </ul>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void post();
        }}
      >
        <Field label="Your update" error={problem?.fields['text']}>
          <textarea rows={3} maxLength={MAX_TEXT} value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
        <button className="button" disabled={saving || text.trim() === ''}>
          {saving ? 'One moment…' : 'Post it'}
        </button>
        <Problem problem={problem} />
      </form>
      {sharing !== null && (
        <div role="group" aria-label="For your group chat">
          <p role="status">
            <strong>{sharing === latest?.text ? 'It’s on the site.' : 'For your group chat.'}</strong> Now send it to your group. This message has the group link in it, so only send it to people on the trip.
          </p>
          <Share key={sharing} message={updateMessage(trip.plan, sharing, groupLink(trip))} />
        </div>
      )}
      {trip.updates.length > 0 && (
        <details>
          <summary>Posted updates</summary>
          {trip.updates.map((u) => (
            <div key={u.id}>
              <Note update={u} />
              <div className="entry-actions">
                <button type="button" className="text-button" onClick={() => setSharing(u.text)}>
                  <MessageCircle size={15} aria-hidden="true" /> Send to the chat
                </button>
                <button type="button" className="text-button" disabled={saving} onClick={() => void save(() => api.organise.removeUpdate(u.id))}>
                  <Trash2 size={15} aria-hidden="true" /> Delete
                </button>
              </div>
            </div>
          ))}
        </details>
      )}
    </section>
  );
}

/** For admins: the WhatsApp group's own invite link. */
export function GroupChat({ chat, refresh }: { chat: string | null; refresh: Refresh }) {
  const { saving, problem, clear, save } = useSave(refresh);
  const [link, setLink] = useState(chat ?? '');
  return (
    <section className="card" aria-labelledby="chat-title">
      <h2 id="chat-title">WhatsApp group</h2>
      <p className="hint">Puts a button to your group on the Trip tab, for people you have approved. In WhatsApp, open the group's info and choose the option to invite by link, then copy it here.</p>
      <form
        className="quote"
        onSubmit={(e) => {
          e.preventDefault();
          void save(() => api.organise.chat(link));
        }}
      >
        <Field label="Invite link" error={problem?.fields['link'] ?? problem?.message}>
          <input type="url" inputMode="url" autoComplete="off" placeholder="https://chat.whatsapp.com/…" maxLength={300} value={link} onChange={(e) => { clear(); setLink(e.target.value); }} />
        </Field>
        <button className="button button-quiet" disabled={saving || link.trim() === (chat ?? '')}>
          {saving ? 'Saving…' : 'Save'}
        </button>
      </form>
    </section>
  );
}
