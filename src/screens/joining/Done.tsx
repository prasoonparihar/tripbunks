/** The moment someone finishes. */
import { ArrowRight } from 'lucide-react';
import { useEffect, useRef } from 'react';
import type { PersonView, TripState } from '../../../shared/api';
import { isFinished } from '../../../shared/api';
import { approvedOnly } from '../../../shared/beds';
import { openVotes } from '../../../shared/trip';
import { TINTS } from '../../lib/look';
import { useCalm } from '../../lib/hooks';
import { Avatar, CityPhoto } from '../../ui';

export function Done({ me, trip, onClose }: { me: PersonView; trip: TripState; onClose: (tab: 'stays' | 'trip') => void }) {
  const group = approvedOnly(trip.people);
  const ready = group.filter(isFinished).length;
  const canVote = openVotes(trip.plan, me, trip).length > 0;
  return (
    <main className="done">
      <CityPhoto picture={trip.plan.stops[trip.plan.stops.length - 1]!.picture} className="cover-photo is-on" eager />
      <div className="cover-shade" />
      <Confetti />
      <div className="done-text">
        <Avatar id={me.id} size={88} ready />
        <h1>You're in, {me.name}</h1>
        <p>
          {me.approved ? `${ready} of ${group.length} ready.` : 'An admin still has to approve you.'}{canVote && ' Last thing: help choose where we stay.'}
        </p>
        <button type="button" className="button button-light" onClick={() => onClose('stays')}>
          {canVote ? 'Vote on stays' : "See where we're staying"} <ArrowRight size={20} />
        </button>
        <button type="button" className="text-button" onClick={() => onClose('trip')}>
          See my trip
        </button>
      </div>
    </main>
  );
}

function Confetti() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const calm = useCalm();
  useEffect(() => {
    const c = canvas.current;
    const paint = c?.getContext('2d');
    if (!c || !paint || calm) return;
    const [w, h] = [(c.width = innerWidth), (c.height = innerHeight)];
    const bits = Array.from({ length: 130 }, () => ({
      x: w / 2, y: h * 0.42, vx: (Math.random() - 0.5) * 15, vy: -Math.random() * 15 - 4, turn: Math.random() * 6, spin: (Math.random() - 0.5) * 0.3, size: 6 + Math.random() * 7,
      tint: ['#ffffff', '#ffd166', '#ff7a59', '#4fd8cb', ...TINTS.slice(0, 3)][Math.floor(Math.random() * 7)]!,
    }));
    let frame = 0;
    let ticks = 0;
    const draw = () => {
      paint.clearRect(0, 0, w, h);
      for (const b of bits) {
        b.vy += 0.32; b.vx *= 0.99; b.x += b.vx; b.y += b.vy; b.turn += b.spin;
        paint.save();
        paint.translate(b.x, b.y);
        paint.rotate(b.turn);
        paint.scale(1, Math.cos(b.turn * 2));
        paint.fillStyle = b.tint;
        paint.fillRect(-b.size / 2, -b.size / 4, b.size, b.size / 2);
        paint.restore();
      }
      if (++ticks < 220) frame = requestAnimationFrame(draw);
      else paint.clearRect(0, 0, w, h);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [calm]);
  return <canvas ref={canvas} className="confetti" aria-hidden="true" />;
}
