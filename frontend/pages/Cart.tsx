import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CheckCircle, ShoppingBag, Trash } from '@phosphor-icons/react';
import { api, money, useStore } from '../api';
import type { Listing } from '../types';
import { CardArt } from '../components/CardTile';

export default function Cart() {
  const { cart, removeCart, clearCart, ready, me } = useStore();
  const [items, setItems] = useState<Listing[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!ready) return;
    const controller = new AbortController();
    setLoading(true); setError(''); setItems([]);
    Promise.all(cart.map(id => api<Listing>('/shop/listings/' + id, { signal: controller.signal })))
      .then(value => { if (!controller.signal.aborted) setItems(value); })
      .catch(reason => { if (!controller.signal.aborted) setError(reason.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [cart, ready]);
  const itemsCurrent = items.length === cart.length && items.every(item => cart.includes(item.id));
  async function checkout() {
    setBusy(true); setError('');
    try {
      await api('/wallet/demo-credit', { method: 'POST' });
      const order = await api<{ id: string }>('/orders', { method: 'POST', body: JSON.stringify({ listing_ids: cart, request_key: crypto.randomUUID() }) });
      await api('/orders/' + order.id + '/pay', { method: 'POST' });
      clearCart(); setDone(true);
    } catch (reason) { setError((reason as Error).message); } finally { setBusy(false); }
  }
  return <><div className="page-heading"><h1>Những lá thẻ sắp về nhà.</h1><p>Giỏ hàng của bạn · Giao dịch mô phỏng cho đồ án</p></div>{error && <div className="error-state" role="alert">{error}<button onClick={() => window.location.reload()}>Thử lại</button></div>}{done ? <div className="empty-state"><CheckCircle size={48} /><h2>Đã tạo đơn hàng mô phỏng.</h2><p>Không có tiền thật được chuyển. Giao dịch đã được lưu trong hệ thống demo.</p><Link className="button primary" to="/">Tiếp tục khám phá<ArrowRight /></Link></div> : !cart.length ? <div className="empty-state"><ShoppingBag size={46} /><h2>Chỗ trống cho một điều đặc biệt.</h2><p>Khám phá chợ thẻ và tìm lá thẻ tiếp theo của bạn.</p><Link className="button primary" to="/market">Ghé chợ thẻ<ArrowRight /></Link></div> : <div className="cart-layout"><div aria-busy={loading}>{loading ? <div className="cart-row panel cart-skeleton" role="status"><div /><span /><span className="sr-only">Đang tải giỏ hàng…</span></div> : items.map(item => <div className="cart-row panel" key={item.id}><div className="cart-art"><CardArt src={item.image} name={item.card.name} /></div><div><h2>{item.card.name}</h2><p>{item.card.set_name}</p><small>{item.seller}</small></div><strong>{money(item.asking_vnd)}</strong><button className="icon-button" aria-label={'Bỏ ' + item.card.name + ' khỏi giỏ'} onClick={() => removeCart(item.id)} disabled={busy}><Trash size={20} /></button></div>)}</div><aside className="panel checkout-summary" aria-busy={loading || busy}><h2>Đơn hàng của bạn</h2><div><span>{cart.length} lá thẻ</span><strong>{loading ? 'Đang tải giá…' : !itemsCurrent ? 'Chưa tải được giá' : money(items.reduce((sum, item) => sum + (item.asking_vnd || 0), 0))}</strong></div><p>Thanh toán bằng số dư demo. Hệ thống không thu tiền thật.</p>{me?.registered ? <button className="button primary full-width" onClick={checkout} disabled={busy || loading || !itemsCurrent}>{busy ? 'Đang xử lý…' : 'Đặt hàng mô phỏng'}<ArrowRight /></button> : <Link className="button primary full-width" to="/account">Đăng nhập để đặt hàng<ArrowRight /></Link>}</aside></div>}</>;
}
