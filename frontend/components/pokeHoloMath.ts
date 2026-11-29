// Pointer math and preset metadata adapted from Poke-Holo (GPL-3.0), Simon Goellner.
import type { Card } from '../types';

export const round = (value: number, precision = 3) => parseFloat(value.toFixed(precision));
export const clamp = (value: number, min = 0, max = 100) => Math.min(Math.max(value, min), max);
export const adjust = (value: number, fromMin: number, fromMax: number, toMin: number, toMax: number) =>
  round(toMin + (toMax - toMin) * (value - fromMin) / (fromMax - fromMin));

export function pointerTargets(x: number, y: number) {
  const px = clamp(round(x)), py = clamp(round(y));
  return {
    rotate: [round(-(px - 50) / 3.5), round((py - 50) / 3.5)],
    glare: [round(px), round(py), 1],
    background: [adjust(px, 0, 100, 37, 63), adjust(py, 0, 100, 33, 67)],
  };
}

export type HoloPreset = { id: string; label: string; rarity: string; subtypes?: string;
  supertype?: string; trainerGallery?: boolean; set?: string; number?: string };
export const HOLO_PRESETS: HoloPreset[] = [
  { id: 'neutral', label: 'Mặc định / không xác định foil', rarity: 'common' },
  { id: 'holo', label: 'Holo', rarity: 'rare holo' },
  { id: 'cosmos', label: 'Cosmos Holo', rarity: 'rare holo cosmos' },
  { id: 'reverse', label: 'Reverse Holo', rarity: 'common reverse holo' },
  { id: 'amazing', label: 'Amazing Rare', rarity: 'amazing rare' },
  { id: 'radiant', label: 'Radiant Rare', rarity: 'radiant rare' },
  { id: 'v', label: 'Pokémon V', rarity: 'rare holo v', subtypes: 'v', supertype: 'pokémon' },
  { id: 'vmax', label: 'VMAX', rarity: 'rare holo vmax', subtypes: 'vmax', supertype: 'pokémon' },
  { id: 'vstar', label: 'VSTAR', rarity: 'rare holo vstar', subtypes: 'vstar', supertype: 'pokémon' },
  { id: 'full-art', label: 'Full Art Pokémon', rarity: 'rare ultra', supertype: 'pokémon' },
  { id: 'trainer', label: 'Full Art Supporter', rarity: 'rare ultra', subtypes: 'supporter', supertype: 'trainer' },
  { id: 'gold', label: 'Secret Rare / Gold', rarity: 'rare secret' },
  { id: 'rainbow', label: 'Rainbow Rare', rarity: 'rare rainbow' },
  { id: 'rainbow-alt', label: 'Rainbow Alternate', rarity: 'rare rainbow alt' },
  { id: 'shiny', label: 'Shiny Rare', rarity: 'rare shiny' },
  { id: 'shiny-v', label: 'Shiny V', rarity: 'rare shiny v', subtypes: 'v', supertype: 'pokémon' },
  { id: 'shiny-vmax', label: 'Shiny VMAX', rarity: 'rare shiny vmax', subtypes: 'vmax', supertype: 'pokémon' },
  { id: 'gallery-holo', label: 'Trainer Gallery Holo', rarity: 'trainer gallery rare holo', trainerGallery: true },
  { id: 'gallery-v', label: 'Trainer Gallery V', rarity: 'rare holo v', subtypes: 'v', supertype: 'pokémon', trainerGallery: true },
  { id: 'gallery-vmax', label: 'Trainer Gallery VMAX', rarity: 'rare holo vmax', subtypes: 'vmax', supertype: 'pokémon', trainerGallery: true },
  { id: 'gallery-gold', label: 'Trainer Gallery Secret Rare', rarity: 'rare secret', trainerGallery: true },
  { id: 'v-union', label: 'V-UNION', rarity: 'common', subtypes: 'v-union', supertype: 'pokémon' },
  { id: 'pikachu', label: 'Pikachu SWSH #160', rarity: 'rare secret', set: 'swsh12pt5', number: '160' },
];

const normalize = (value: string) => value.trim().toLowerCase().replace(/\s+/g, ' ');
export function automaticHoloPreset(card: Pick<Card, 'name' | 'rarity' | 'variants' | 'number' | 'category'>, variant: string): HoloPreset {
  const choice = card.variants.find(item => item.id === variant);
  const variants = [variant, choice?.label || ''].map(normalize);
  const exact = (...values: string[]) => variants.some(value => values.includes(value));
  const rarity = normalize(card.rarity);
  const illustration = ['illustration rare', 'art rare (ar)', 'character rare (chr)'].includes(rarity);
  let id = 'neutral';
  if (exact('normal', 'non-holo', 'non holo', 'non-holofoil')) return HOLO_PRESETS[0];
  if (exact('reverse-holo', 'reverse holo', 'reverse holofoil', 'reverseholo')) id = 'reverse';
  else if (exact('cosmos-holo', 'cosmos holo', 'cosmos holofoil')) id = 'cosmos';
  else if (exact('gold', 'gold-holo', 'gold holo', 'gold holofoil')) id = 'gold';
  else if (/\bfull[- ]art\b/.test(rarity) || ['special illustration rare', 'special art rare (sar)'].includes(rarity))
    id = normalize(card.category || '') === 'trainer' ? 'trainer' : 'full-art';
  else if (illustration) id = 'gallery-holo';
  else if (rarity === 'holo rare') id = 'holo';
  else {
    const matching = HOLO_PRESETS.find(item => item.rarity === rarity
      && !['neutral', 'gold', 'full-art', 'trainer', 'gallery-v', 'gallery-vmax', 'gallery-gold', 'v-union', 'pikachu'].includes(item.id));
    if (matching) id = matching.id;
    else if (/\bv-union$/i.test(card.name)) id = 'v-union';
    else if (/\bvmax$/i.test(card.name)) id = 'vmax';
    else if (/\bvstar$/i.test(card.name)) id = 'vstar';
    else if (/\bv$/i.test(card.name)) id = 'v';
    else if (/^radiant\s/i.test(card.name)) id = 'radiant';
  }
  if (/^[tg]g/i.test(card.number)) id = ({ holo: 'gallery-holo', v: 'gallery-v', vmax: 'gallery-vmax' } as Record<string, string>)[id] || id;
  const preset = HOLO_PRESETS.find(item => item.id === id)!;
  return illustration && id === 'gallery-holo' ? { ...preset, label: 'Illustration Holo · toàn thẻ' } : preset;
}

/*! @license MIT
 * Numeric spring integration adapted from Svelte 3.52.0 src/runtime/motion/spring.ts.
 * Copyright (c) 2016-22 these people: https://github.com/sveltejs/svelte/graphs/contributors
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 * The above copyright notice and this permission notice shall be included in
 * all copies or substantial portions of the Software.
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
 * THE SOFTWARE.
 */
export type HoloSpring = { value: number[]; previous: number[]; target: number[]; stiffness: number;
  damping: number; mass: number; recovery: number; time: number; active: boolean };
export const createSpring = (value: number[]): HoloSpring => ({ value: [...value], previous: [...value],
  target: [...value], stiffness: .066, damping: .25, mass: 1, recovery: 0, time: 0, active: false });
export function targetSpring(spring: HoloSpring, target: number[], now: number, soft = false) {
  spring.target = target;
  spring.stiffness = soft ? .01 : .066;
  spring.damping = soft ? .06 : .25;
  if (soft) { spring.mass = 0; spring.recovery = 1 / 60; }
  if (!spring.active) spring.time = now;
  spring.active = true;
}
export function tickSpring(spring: HoloSpring, now: number) {
  if (!spring.active) return;
  spring.mass = Math.min(spring.mass + spring.recovery, 1);
  const dt = Math.min((now - spring.time) * 60 / 1000, 4);
  let settled = true;
  const next = spring.value.map((value, index) => {
    const delta = spring.target[index] - value;
    const velocity = (value - spring.previous[index]) / (dt || 1 / 60);
    const acceleration = (spring.stiffness * delta - spring.damping * velocity) * spring.mass;
    const change = (velocity + acceleration) * dt;
    if (Math.abs(change) < .01 && Math.abs(delta) < .01) return spring.target[index];
    settled = false;
    return value + change;
  });
  spring.previous = spring.value;
  spring.value = next;
  spring.time = now;
  spring.active = !settled;
}
