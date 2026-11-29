import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Check, MagnifyingGlass, Plus, Scan } from '@phosphor-icons/react';
import { api, money } from '../api';
import type { Candidate, Card, Price, SessionCard, CenteringMeasurement, CaptureEvidence, CameraFeedback } from '../types';
import CenteringResult from './Centering';
import CaptureReview from './CaptureReview';
import { CardArt } from './CardTile';

export type ScanTrack = {
  track_id: string;
  generation: string;
  priority?: boolean;
  box: number[];
  capture?: CaptureEvidence;
  evidence_sequence?: number | null;
  guidance?: CameraFeedback;
  centering?: CenteringMeasurement;
  quadrilateral?: number[][] | null;
  corner_sources?: ('detected' | 'interpolated' | 'predicted' | 'fallback_estimated')[];
  corner_confidences?: number[];
  quadrilateral_confidence?: number;
  corners_uncertain?: boolean;
  confidence: number;
  status: string;
  candidates: Candidate[];
  ocr?: { number?: string; name?: string; text?: string[] };
  quality: { usable: boolean; reasons: string[] };
  votes: number;
  consensus_required?: number;
};
const statuses: Record<string, string> = {
  reading: 'Đang tìm bản in', stabilizing: 'Đang đối chiếu',
  uncertain: 'Chưa đủ bằng chứng', reject: 'Không đủ điều kiện nhận diện', ineligible: 'Không đủ điều kiện nhận diện',
  confirmed: 'Đã chốt thẻ', needs_confirmation: 'Chờ bạn xác nhận', unknown: 'Chưa xác định', quality: 'Cần ảnh rõ hơn',
};

export default function RecognitionPanel({ tracks, selected, onSelect, onSave, onPriceResolved, priceRevision = 0, retained = false, stillImage = false, savedCard: liveSavedCard, reviewCard, onCloseReview, singleScan = false }: {
  tracks: ScanTrack[];
  selected?: ScanTrack;
  retained?: boolean;
  onSelect: (id: string) => void;
  onSave: (card: SessionCard) => void;
  onPriceResolved?: (key: string, cardId: string, variant: string, quote: Price, revision: number) => void;
  priceRevision?: number;
  stillImage?: boolean;
  savedCard?: SessionCard;
  reviewCard?: SessionCard;
  onCloseReview?: () => void;
  singleScan?: boolean;
}) {
  // Session review reuses catalog correction without restarting camera inference.
  if (reviewCard) selected = {
    track_id: reviewCard.trackKey || 'saved', generation: 'session-review',
    box: [], confidence: 0, status: 'needs_confirmation', candidates: [reviewCard],
    quality: { usable: true, reasons: [] }, votes: 0, capture: reviewCard.capture, centering: reviewCard.centering,
    ocr: { name: reviewCard.ocrName, number: reviewCard.ocrNumber },
  };
  const savedCard = reviewCard || liveSavedCard;
  const trackKey = selected ? selected.track_id + ':' + selected.generation : '';
  const [correction, setCorrection] = useState<{ trackKey: string; candidate: Candidate } | null>(null);
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState<Card[]>([]);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState('');
  const [variantChoice, setVariantChoice] = useState<{ trackKey: string; cardId: string; id: string } | null>(null);
  const [price, setPrice] = useState<{ cardId: string; quote: Price | null; revision: number } | null>(null);
  const [priceLoading, setPriceLoading] = useState(false);
  const manual = reviewCard || (correction?.trackKey === trackKey ? correction.candidate : savedCard?.autoAdded === false ? savedCard : null);
  const ineligible = !!selected && (!selected.quality.usable || ['reject', 'ineligible', 'quality'].includes(selected.status));
  const best = manual || (ineligible || selected?.status === 'unknown' ? undefined : selected?.candidates[0]);
  const required = selected?.consensus_required;
  const consensusRequired = required && Number.isInteger(required) && required > 0 ? required : 2;
  const printingReady = !!manual || (!ineligible && ['confirmed', 'needs_confirmation'].includes(selected?.status || ''));
  const cardId = best?.card_id;
  const savedVariant = savedCard?.card_id === cardId && (reviewCard || savedCard?.variantSource === 'user_selected') ? savedCard?.variant : '';
  const variantId = variantChoice?.trackKey === trackKey && variantChoice.cardId === cardId
    ? variantChoice.id : savedVariant || '';
  const selectedVariant = variantId ? best?.card?.variants.find(value => value.id === variantId) : undefined;
  const referenceVariant = best?.card?.variants.find(value => value.id === best.card?.reference_price?.variant) || best?.card?.variants[0];
  const priceVariant = printingReady ? selectedVariant?.id || (singleScan ? referenceVariant?.id : undefined) : undefined;
  const fetchedQuote = price && price.cardId === cardId && price.revision === priceRevision ? price.quote
    : savedCard?.card_id === cardId && savedCard?.variant === priceVariant ? savedCard?.priceQuote : null;
  const quote = priceVariant && fetchedQuote?.variant === priceVariant && fetchedQuote.condition === 'NM' ? fetchedQuote
    : singleScan && printingReady && !selectedVariant && best?.card?.reference_price?.variant === priceVariant ? best?.card?.reference_price : null;

  useEffect(() => { setCorrection(null); setQuery(''); setMatches([]); setError(''); }, [trackKey]);
  useEffect(() => { setVariantChoice(null); }, [trackKey]);
  useEffect(() => {
    setPrice(null); setPriceLoading(false);
    if (!cardId || !priceVariant) return;
    const controller = new AbortController();
    setPriceLoading(true);
    api<Price[]>('/prices/batch', { signal: controller.signal, method: 'POST', body: JSON.stringify({
      items: [{ card_id: cardId, variant: priceVariant, condition: 'NM' }],
    }) }).then(result => { if (!controller.signal.aborted) setPrice({ cardId, quote: result[0] ?? null, revision: priceRevision }); })
      .catch(() => { if (!controller.signal.aborted) setPrice(null); })
      .finally(() => { if (!controller.signal.aborted) setPriceLoading(false); });
    return () => controller.abort();
  }, [cardId, priceVariant, priceRevision]);
  useEffect(() => {
    if (!singleScan && printingReady && quote && cardId && priceVariant && savedCard?.trackKey
        && savedCard.card_id === cardId && savedCard.variant === priceVariant) {
      onPriceResolved?.(savedCard.trackKey, cardId, priceVariant, quote, priceRevision);
    }
  }, [singleScan, printingReady, quote, cardId, priceVariant, savedCard?.trackKey, savedCard?.card_id, savedCard?.variant, priceRevision, onPriceResolved]);
  useEffect(() => {
    if (query.trim().length < 2) { setMatches([]); setSearching(false); return; }
    const controller = new AbortController();
    setSearching(true); setError('');
    api<{ items: Card[] }>('/shop/catalog?limit=6&q=' + encodeURIComponent(query.trim()), { signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) setMatches(result.items); })
      .catch(reason => { if (!controller.signal.aborted) setError(reason.message); })
      .finally(() => { if (!controller.signal.aborted) setSearching(false); });
    return () => controller.abort();
  }, [query]);

  function choose(candidate: Candidate) {
    setCorrection({ trackKey, candidate }); setVariantChoice(null); setQuery(''); setMatches([]);
    if (!singleScan) onSave({ ...candidate, variant: null, variantLabel: 'Chưa xác minh' });
  }
  function saveSelection() {
    if (!selected || !best?.card || !printingReady) return;
    onSave({
      centering: selected.centering, card_id: best.card_id, card: best.card, similarity: best.similarity, evidence: best.evidence,
      variant: selectedVariant?.id ?? null, variantLabel: selectedVariant?.label || 'Chưa xác minh',
      variantSource: selectedVariant ? 'user_selected' : undefined,
      priceVnd: quote?.amount_vnd, priceSource: quote?.source, priceQuote: quote,
    });
  }
  const panel = <aside className="recognition-panel panel">
    <div className="recognition-title"><h2>{reviewCard ? 'Sửa thẻ trong phiên' : 'Kết quả nhận diện'}</h2>{reviewCard ? <button className="text-button" onClick={onCloseReview}>Xong</button> : <span>{retained ? 'Thẻ gần nhất' : tracks.length + ' thẻ'}</span>}</div>
    {selected ? <>
      {retained && !reviewCard && <p className="recognition-measure-note" role="status">Kết quả gần nhất · chờ nhận diện thẻ mới.</p>}
      <div className="recognized-art">{best?.card ? <CardArt src={best.card.image} name={best.card.name} /> : <Scan size={50} />}</div>
      <span className={'recognition-status ' + (manual ? 'needs_confirmation' : selected.status)}>
        {reviewCard ? 'Thẻ đã lưu trong phiên' : manual ? 'Bản in do bạn chọn' : statuses[selected.status] || selected.status}
      </span>
      <h3>{best?.card?.name || selected.ocr?.name || 'Chưa xác định lá thẻ'}</h3>
      <p className="recognized-set">{best?.card ? `${best.card.set_name} · #${best.card.number}` : 'Văn bản OCR chưa xác minh với catalog'}</p>
      {!reviewCard && !singleScan && <div className="recognition-evidence">
        <div><span>Độ tương đồng ảnh</span><strong>{manual ? 'Chọn thủ công' : best ? best.similarity.toFixed(3) : 'Chưa xác định'}</strong></div>
        <div><span>Số thẻ OCR</span><strong>{selected.ocr?.number || 'Chưa đọc được'}</strong></div>
        <div><span>Đối chiếu khung hình</span><strong>{selected.votes}/{consensusRequired}</strong></div>
      </div>}
      {!singleScan && <><CaptureReview capture={selected.capture || savedCard?.capture} expanded />
      <CenteringResult value={selected.centering} /></>}
      {best?.card && <>
        <label>Biến thể bản in<select aria-label="Biến thể bản in" value={selectedVariant?.id ?? ''} onChange={event => {
          const id = event.currentTarget.value;
          setVariantChoice({ trackKey, cardId: best.card_id, id });
        }}>
          <option value="">Chọn biến thể / chưa xác minh</option>
          {best.card.variants.map(value => <option key={value.id} value={value.id}>{value.label}</option>)}
        </select></label>
        <div className="recognition-price"><small>Giá tham khảo · tình trạng NM giả định</small>
          <strong>{!printingReady ? 'Cần xác nhận bản in' : singleScan && priceLoading && !quote ? 'Đang lấy giá…' : singleScan || best.card.variants.length === 0 || selectedVariant ? money(quote?.amount_vnd) : 'Chọn biến thể để xem giá'}</strong>
          {singleScan && !selectedVariant && <small>{quote?.variant ? 'Giá bản ' + (best.card.variants.find(value => value.id === quote.variant)?.label || quote.variant) + ' · ' : ''}Biến thể thẻ chưa xác minh</small>}
          {quote?.source && <small>{quote.source} · {quote.source_at ? new Date(quote.source_at).toLocaleDateString('vi-VN') : 'Chưa có ngày'}
            {quote.price_stale || quote.fx_stale ? ' · Giá/tỷ giá bản lưu' : ''}</small>}
        </div>
        {!singleScan && <button className="button primary full-width" disabled={!printingReady} onClick={saveSelection}>
          <Plus size={19} />{savedCard ? 'Cập nhật thẻ trong phiên' : 'Xác nhận và lưu vào phiên'}</button>}
        {!singleScan && <><Link className="button secondary full-width" to={'/cards/' + encodeURIComponent(best.card_id)}>Xem & đối chiếu bản in<ArrowRight size={18} /></Link>
        <Link className="text-button scanner-sell" to={'/sell?card=' + encodeURIComponent(best.card_id)}>Đăng bán lá thẻ này<ArrowRight size={15} /></Link></>}
      </>}
      {!best && (selected.ocr?.name || selected.ocr?.number) && <button className="button secondary full-width"
        onClick={() => onSave({ card_id: '', similarity: 0, ocrName: selected.ocr?.name, ocrNumber: selected.ocr?.number })}>
        <Plus size={18} />Lưu OCR chưa định danh
      </button>}
      <p className="recognition-measure-note">Điểm tương đồng và điểm detector không phải xác suất nhận diện đúng.</p>
      {!reviewCard && stillImage && <p className="recognition-measure-note">Consensus từ cùng một ảnh tĩnh gửi lặp; không phải kiểm chứng camera thật độc lập.</p>}
      {ineligible && <p className="recognition-measure-note">Khung này chưa đủ điều kiện cho định danh AI. Cải thiện ảnh hoặc tự đối chiếu bản in trong catalog.</p>}
      <details className="printing-correction" key={trackKey}>
        <summary>Đổi bản in khác</summary>
      {!!selected.candidates.length && <fieldset className="candidate-options">
        <legend>Đổi bản in khác nếu cần</legend>
        {selected.candidates.filter(candidate => candidate.card).map(candidate => <button type="button"
          key={candidate.card_id} aria-pressed={best?.card_id === candidate.card_id}
          onClick={() => choose(candidate)}>
          <span><b>{candidate.card!.name}</b><small>{candidate.card!.set_name} · #{candidate.card!.number} · sim {candidate.similarity.toFixed(2)}</small></span>
          {best?.card_id === candidate.card_id && <Check size={17} />}
        </button>)}
      </fieldset>}
      <div className="manual-identification">
        <label htmlFor="scanner-catalog-search">Tìm bản in khác trong catalog</label>
        <div className="manual-search"><MagnifyingGlass size={18} /><input id="scanner-catalog-search"
          value={query} onChange={event => setQuery(event.target.value)} placeholder="Tên hoặc số thẻ…" /></div>
        {searching && <p role="status">Đang tìm thẻ…</p>}
        {error && <p role="alert">{error}</p>}
        {!searching && query.trim().length >= 2 && !matches.length && <p>Chưa có trong catalog. Bạn có thể lưu văn bản OCR ở dạng chưa định danh.</p>}
        {matches.length > 0 && <ul className="manual-matches">{matches.map(card => <li key={card.id}>
          <button type="button" onClick={() => choose({ card_id: card.id, card, similarity: 0 })}>
            <b>{card.name}</b><small>{card.set_name} · #{card.number}</small>
          </button>
        </li>)}</ul>}
      </div>
      </details>
    </> : <div className="recognition-empty"><Scan size={58} weight="light" />
      <h3>Lá thẻ nào đang chờ được khám phá?</h3>
      <p>Khi nguồn quét tìm thấy thẻ, tên, bộ thẻ và các bằng chứng nhận diện sẽ xuất hiện ở đây.</p>
      <span><i />Đang chờ khung hình</span>
    </div>}
    {!reviewCard && tracks.length > 1 && <div className="track-selector" aria-label="Chọn thẻ trong khung">{tracks.map(track =>
      <button key={track.track_id} className={(track.track_id === selected?.track_id ? 'selected ' : '') + (track.status === 'confirmed' ? 'recognized' : '')}
        onClick={() => onSelect(track.track_id)}>#{track.track_id} {track.candidates[0]?.card?.name || 'Đang đọc'}{track.priority && ' · Ưu tiên nhận diện'}</button>)}</div>}
  </aside>;
  return singleScan ? <form id="single-scan-confirm" onSubmit={event => { event.preventDefault(); saveSelection(); }}
    onKeyDown={event => { if (event.key === 'Enter' && event.target instanceof HTMLInputElement) event.preventDefault(); }}>{panel}</form> : panel;
}
