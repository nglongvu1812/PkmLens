import { useEffect, useState } from 'react';
import { Check } from '@phosphor-icons/react';
import { api, money } from '../api';
import type { Candidate, Price, SessionCard } from '../types';
import { CardArt } from './CardTile';

function useNoticePhase(key: string, duration: number, held = false) {
  const [phase, setPhase] = useState('hidden');
  useEffect(() => {
    if (!key) { setPhase('hidden'); return; }
    setPhase('visible');
    if (held) return;
    const fade = setTimeout(() => setPhase('fading'), duration);
    const hide = setTimeout(() => setPhase('hidden'), duration + 500);
    return () => { clearTimeout(fade); clearTimeout(hide); };
  }, [key, duration, held]);
  return phase;
}

export default function ScanFeedback({ active, target, pricedEntry, added, canUndo, onUndo, onCopy }: {
  active: boolean; target: Candidate | null; pricedEntry?: SessionCard; added?: SessionCard;
  canUndo: boolean; onUndo: () => void; onCopy: (entry: SessionCard) => void;
}) {
  const card = target?.card;
  const quote = pricedEntry?.priceQuote ?? card?.reference_price;
  const variant = card?.variants[0]?.id;
  const fetchPrice = !!card && !pricedEntry?.priceState && quote?.amount_vnd == null && !!variant;
  const [lookup, setLookup] = useState<{ cardId: string; quote?: Price; failed?: boolean } | null>(null);
  useEffect(() => {
    setLookup(null);
    if (!fetchPrice || !card) return;
    const controller = new AbortController();
    api<Price[]>('/prices/batch', { method: 'POST', signal: controller.signal,
      body: JSON.stringify({ items: [{ card_id: card.id, variant, condition: 'NM' }] }),
    }).then(result => { if (!controller.signal.aborted) setLookup({ cardId: card.id, quote: result[0] }); })
      .catch(() => { if (!controller.signal.aborted) setLookup({ cardId: card.id, failed: true }); });
    return () => controller.abort();
  }, [card?.id, variant, fetchPrice]);
  const fetched = lookup?.cardId === card?.id ? lookup : null;
  const currentQuote = quote?.amount_vnd != null ? quote : fetched?.quote ?? quote;
  const amount = currentQuote?.amount_vnd ?? pricedEntry?.priceVnd;
  const state = amount != null ? 'ready' : pricedEntry?.priceState
    ?? (fetchPrice && !fetched ? 'loading' : fetched?.failed ? 'error' : 'missing');
  const priceKey = card ? `${card.id}:${state}:${amount ?? ''}:${currentQuote?.source_at ?? ''}` : '';
  const pricePhase = useNoticePhase(priceKey, state === 'loading' ? 8000 : 4000);
  const [held, setHeld] = useState(false);
  useEffect(() => { setHeld(false); }, [added?.trackKey]);
  useEffect(() => { if (!active) setHeld(false); }, [active]);
  const addedPhase = useNoticePhase(added?.trackKey || '', 4000, held);
  if (!active) return null;
  return <div className="scan-feedback-layer">
    {card && pricePhase !== 'hidden' && <div className={'scan-price-pill is-' + pricePhase} role="status">
      <small>{card.name} · {card.language?.toUpperCase()} · Giá tham khảo · NM</small>
      <strong>{amount != null ? money(amount) : state === 'loading' ? 'Đang lấy giá…' : state === 'error' ? 'Chưa tải được giá' : 'Chưa có giá'}</strong>
      {amount != null && currentQuote?.variant && <small>Biến thể tham khảo: {currentQuote.variant}</small>}
      <small>{currentQuote?.price_stale ? 'Giá lưu · ' : ''}{currentQuote?.source || pricedEntry?.priceSource
        || (state === 'loading' ? 'Đang tra nguồn giá' : state === 'error' ? 'Kiểm tra kết nối, xem lại trong phiên' : 'Chưa có dữ liệu giá phù hợp')}
        {currentQuote?.source_at && ` · ${currentQuote.source_at.slice(0,10)}`}</small>
    </div>}
    {added && addedPhase !== 'hidden' && <div className={'scan-added-toast is-' + addedPhase}
      onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)}
      onFocusCapture={() => setHeld(true)} onBlurCapture={event => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setHeld(false);
      }}>
      {added.card && <CardArt src={added.card.image} name={added.card.name} />}
      <div><strong><Check size={13} />{added.card?.name || added.ocrName}</strong><small>Đã thêm vào phiên</small></div>
      <button onClick={onUndo} disabled={!canUndo}>Hoàn tác</button>
      {added.card_id && <button onClick={() => onCopy(added)}>Thêm bản nữa</button>}
    </div>}
  </div>;
}
