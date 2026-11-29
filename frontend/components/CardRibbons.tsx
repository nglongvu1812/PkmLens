import { useEffect, useState } from 'react';
import { Pause, Play } from '@phosphor-icons/react';
import { mediaUrl } from '../api';
import type { Card } from '../types';
import './cardRibbons.css';

export default function CardRibbons({ cards }: { cards: Card[] }) {
  const [paused, setPaused] = useState(false);
  const [hidden, setHidden] = useState(() => document.hidden);
  useEffect(() => {
    const visibility = () => setHidden(document.hidden);
    document.addEventListener('visibilitychange', visibility);
    return () => document.removeEventListener('visibilitychange', visibility);
  }, []);
  const artwork = cards.filter(card => card.image).slice(0, 12);
  if (!artwork.length) return null;

  return <div className={'card-ribbons' + (paused ? ' is-paused' : '') + (hidden ? ' is-hidden' : '')}>
    {['left', 'right'].map((side, sideIndex) => <div key={side} className={'card-ribbon card-ribbon-' + side} aria-hidden="true">
      <div className="card-ribbon-track">
        {[0, 1].map(copy => <div key={copy} className="card-ribbon-group">
          {Array.from({ length: 6 }, (_, index) => {
            const card = artwork[(sideIndex * 6 + index) % artwork.length];
            return <div key={card.id + '-' + index} className="card-ribbon-card"><img src={mediaUrl(card.image)} alt="" loading="lazy" decoding="async"
              onError={event => { event.currentTarget.style.visibility = 'hidden'; }} /></div>;
          })}
        </div>)}
      </div>
    </div>)}
    <button className="card-ribbon-toggle" type="button" aria-pressed={paused}
      aria-label={paused ? 'Chạy dải thẻ' : 'Tạm dừng dải thẻ'} onClick={() => setPaused(value => !value)}>
      {paused ? <Play size={15} aria-hidden="true" /> : <Pause size={15} aria-hidden="true" />}{paused ? 'Chạy tiếp' : 'Tạm dừng'}
    </button>
  </div>;
}
