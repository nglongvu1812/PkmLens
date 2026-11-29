// React adaptation of Poke-Holo Card.svelte, Simon Goellner (GPL-3.0).
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties } from 'react';
import { ImageBroken } from '@phosphor-icons/react';
import { mediaUrl } from '../api';
import type { Card } from '../types';
import { automaticHoloPreset, clamp, createSpring, pointerTargets, targetSpring, tickSpring } from './pokeHoloMath';
import './pokeHolo.css';

const rest = { rotate: [0, 0], glare: [50, 50, 0], background: [50, 50] };
const initialStyle = {
  '--pointer-x': '50%', '--pointer-y': '50%', '--pointer-from-center': 0,
  '--pointer-from-top': .5, '--pointer-from-left': .5, '--card-opacity': 0,
  '--rotate-x': '0deg', '--rotate-y': '0deg', '--background-x': '50%', '--background-y': '50%',
  '--card-scale': 1, '--translate-x': '0px', '--translate-y': '0px',
} as CSSProperties;

export default function PokeHolo({ card, variant }: { card: Card; variant: string }) {
  const surface = useRef<HTMLDivElement>(null);
  const rotator = useRef<HTMLButtonElement>(null);
  const [failedImage, setFailedImage] = useState('');
  const id = useId();
  const preset = automaticHoloPreset(card, variant);
  const broken = !card.image || failedImage === card.image;
  const seed = useMemo(() => ({ x: Math.random(), y: Math.random() }), [card.id]);
  const frontStyle = { '--seedx': seed.x, '--seedy': seed.y,
    '--cosmosbg': `${Math.floor(seed.x * 734)}px ${Math.floor(seed.y * 1280)}px` } as CSSProperties;

  useEffect(() => {
    const link = document.createElement('link');
    link.rel = 'stylesheet'; link.href = '/vendor/poke-holo/poke-holo.css';
    link.dataset.pokeHolo = '';
    document.head.appendChild(link);
    return () => link.remove();
  }, []);

  useEffect(() => {
    const element = surface.current, button = rotator.current;
    if (!element || !button || broken) return;
    const springs = { rotate: createSpring(rest.rotate), glare: createSpring(rest.glare), background: createSpring(rest.background) };
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    let raf = 0, timer: ReturnType<typeof setTimeout> | undefined;
    let pending: ReturnType<typeof pointerTargets> | null = null;
    let touch: { id: number; x: number; y: number } | null = null;
    let keyboard = { x: 50, y: 50 };
    const paint = () => {
      const [x, y, opacity] = springs.glare.value;
      const properties: Record<string, string | number> = {
        '--pointer-x': `${x}%`, '--pointer-y': `${y}%`,
        '--pointer-from-center': clamp(Math.sqrt((y - 50) ** 2 + (x - 50) ** 2) / 50, 0, 1),
        '--pointer-from-top': y / 100, '--pointer-from-left': x / 100, '--card-opacity': opacity,
        '--rotate-x': `${springs.rotate.value[0]}deg`, '--rotate-y': `${springs.rotate.value[1]}deg`,
        '--background-x': `${springs.background.value[0]}%`, '--background-y': `${springs.background.value[1]}%`,
      };
      for (const [property, value] of Object.entries(properties)) element.style.setProperty(property, String(value));
    };
    const frame = (now: number) => {
      raf = 0;
      if (pending) {
        for (const key of ['rotate', 'glare', 'background'] as const) targetSpring(springs[key], pending[key], now);
        pending = null;
      }
      for (const spring of Object.values(springs)) tickSpring(spring, now);
      paint();
      if (Object.values(springs).some(spring => spring.active)) raf = requestAnimationFrame(frame);
    };
    const requestPaint = () => { if (!raf) raf = requestAnimationFrame(frame); };
    const reset = () => {
      clearTimeout(timer); cancelAnimationFrame(raf); raf = 0; pending = null; touch = null;
      for (const key of ['rotate', 'glare', 'background'] as const) springs[key] = createSpring(rest[key]);
      element.classList.remove('interacting'); paint();
    };
    const finish = (delay = 500) => {
      clearTimeout(timer); pending = null;
      timer = setTimeout(() => {
        element.classList.remove('interacting');
        const now = performance.now();
        for (const key of ['rotate', 'glare', 'background'] as const) targetSpring(springs[key], rest[key], now, true);
        requestPaint();
      }, delay);
    };
    const interact = (x: number, y: number) => {
      if (reduced.matches || document.hidden) return;
      clearTimeout(timer); element.classList.add('interacting');
      pending = pointerTargets(x, y); requestPaint();
    };
    const pointer = (event: PointerEvent) => {
      if (event.pointerType === 'touch') {
        if (!touch || touch.id !== event.pointerId) return;
        const dx = Math.abs(event.clientX - touch.x), dy = Math.abs(event.clientY - touch.y);
        if (dy > dx && dy > 8) { touch = null; finish(0); return; }
        if (dx < 8) return;
      }
      const box = button.getBoundingClientRect();
      if (box.width && box.height) interact((event.clientX - box.left) * 100 / box.width, (event.clientY - box.top) * 100 / box.height);
    };
    const down = (event: PointerEvent) => {
      if (event.pointerType === 'touch') touch = { id: event.pointerId, x: event.clientX, y: event.clientY };
      else pointer(event);
    };
    const leave = () => { touch = null; finish(); };
    const cancel = () => { touch = null; finish(0); };
    const focus = () => { keyboard = { x: 50, y: 50 }; interact(50, 50); };
    const keydown = (event: KeyboardEvent) => {
      if (reduced.matches) return;
      const deltas: Record<string, number[]> = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10] };
      if (event.key === 'Escape' || event.key === 'Home') { event.preventDefault(); keyboard = { x: 50, y: 50 }; finish(0); }
      else if (deltas[event.key]) {
        event.preventDefault();
        keyboard = { x: clamp(keyboard.x + deltas[event.key][0]), y: clamp(keyboard.y + deltas[event.key][1]) };
        interact(keyboard.x, keyboard.y);
      }
    };
    const preference = () => { reset(); element.classList.toggle('reduced-motion', reduced.matches); };
    const visibility = () => { if (document.hidden) reset(); };
    preference();
    button.addEventListener('pointerenter', pointer);
    button.addEventListener('pointermove', pointer);
    button.addEventListener('pointerdown', down);
    button.addEventListener('pointerleave', leave);
    button.addEventListener('pointerup', leave);
    button.addEventListener('pointercancel', cancel);
    button.addEventListener('focus', focus);
    button.addEventListener('blur', cancel);
    button.addEventListener('keydown', keydown);
    reduced.addEventListener('change', preference);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      reset();
      button.removeEventListener('pointerenter', pointer);
      button.removeEventListener('pointermove', pointer);
      button.removeEventListener('pointerdown', down);
      button.removeEventListener('pointerleave', leave);
      button.removeEventListener('pointerup', leave);
      button.removeEventListener('pointercancel', cancel);
      button.removeEventListener('focus', focus);
      button.removeEventListener('blur', cancel);
      button.removeEventListener('keydown', keydown);
      reduced.removeEventListener('change', preference);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [card.id, broken, preset.id]);

  return <figure className="poke-holo-preview">
    {broken ? <div className="missing-art"><ImageBroken size={32} /><span>Chưa tải được ảnh</span></div>
      : <div ref={surface} className="poke-holo interactive" style={initialStyle}
        data-rarity={preset.rarity} data-subtypes={preset.subtypes || ''} data-supertype={preset.supertype || ''}
        data-set={preset.set || card.set_id.toLowerCase()} data-number={preset.number || card.number.toLowerCase()}
        data-trainer-gallery={!!preset.trainerGallery} data-preview-preset={preset.id}>
        <div className="card__translater"><button ref={rotator} type="button" className="card__rotator"
          aria-label={'Xem hiệu ứng ánh sáng của ' + card.name} aria-describedby={id + '-help'}>
          <div className="card__front" style={frontStyle}>
            <img src={mediaUrl(card.image)} alt={card.name} width={660} height={921} loading="eager" draggable={false}
              onError={() => setFailedImage(card.image)} />
            <div className="card__shine" aria-hidden="true" /><div className="card__glare" aria-hidden="true" />
          </div>
        </button></div>
      </div>}
    <p className="sr-only" id={id + '-help'}>Di chuột hoặc vuốt ngang trên thẻ. Dùng phím mũi tên khi thẻ có tiêu điểm; Esc để trả về.</p>
  </figure>;
}
