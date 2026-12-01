import type { Player } from '../player';
import { cleanName } from './transport';
import './hud.css';

const KEY = 'umd-campus-player-name';

export function makePresence(player: Player) {
  const fallback = `Terp-${1000 + Math.floor(Math.random() * 9000)}`;
  let name = fallback;
  try { name = cleanName(localStorage.getItem(KEY) ?? '') || fallback; } catch { /* storage disabled */ }
  function save() {
    try { localStorage.setItem(KEY, name); } catch { /* storage disabled */ }
  }
  save();

  const root = document.createElement('div');
  root.className = 'mp-hud';
  const chip = document.createElement('button');
  chip.type = 'button';
  chip.title = 'Edit player name';
  chip.textContent = name;
  const count = document.createElement('span');
  count.dataset.mpCount = '';
  const input = document.createElement('input');
  input.setAttribute('aria-label', 'Player name');
  input.maxLength = 24;
  input.autocomplete = 'off';
  input.hidden = true;

  let cancelled = false;
  chip.addEventListener('click', () => {
    cancelled = false;
    player.clearKeys();
    input.value = name;
    input.hidden = false;
    chip.hidden = true;
    input.focus();
    input.select();
  });
  input.addEventListener('keydown', event => {
    if (event.key === 'Escape' || event.key === 'Enter') {
      event.preventDefault();
      cancelled = event.key === 'Escape';
      input.blur();
    }
  });
  input.addEventListener('blur', () => {
    if (!cancelled) {
      name = cleanName(input.value) || name;
      save();
    }
    chip.textContent = name;
    chip.hidden = false;
    input.hidden = true;
  });
  root.append(chip, input, count);
  document.body.append(root);
  return {
    name: () => name,
    count(value: number) {
      const text = `${value} online`;
      if (count.textContent !== text) count.textContent = text;
    },
  };
}
