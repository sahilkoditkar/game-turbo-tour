// Pieces of HTML the menu screens share. Labels are escaped here; `attrs` is trusted markup.
import { esc } from './dom.js';

export const hex = (c) => '#' + c.toString(16).padStart(6, '0');
export const money = (n) => `${Math.round(n).toLocaleString()} cr`;

/** One of a set of choices, or a switch. */
export const chip = (label, on, attrs, { title = '', badge = '', locked = false } = {}) =>
  `<button type="button" class="chip ${on ? 'active' : ''}" ${attrs} aria-pressed="${!!on}"${title ? ` title="${esc(title)}"` : ''}>${esc(label)}${badge ? ` <span class="badge ${locked ? 'locked' : 'done'}">${esc(badge)}</span>` : ''}</button>`;

/** A tab strip: items [[id, name]], `attr` is the data attribute the clicked tab carries. */
export const tabs = (label, items, current, attr) =>
  `<div class="tabs" role="tablist" aria-label="${esc(label)}">${items.map(([id, name]) => `<button type="button" role="tab" class="tab" data-${attr}="${id}" aria-selected="${id === current}">${esc(name)}</button>`).join('')}</div>`;

/** A dot in a car's colour. */
export const dot = (color) => `<i class="dot" style="background:${hex(color)}"></i>`;
