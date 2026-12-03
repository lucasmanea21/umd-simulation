// Minimal UI for the fun pack: one tag HUD line (desktop + touch), and on touch layouts a 🙂 button
// (next to 💬) that opens a tray of 4 emotes + colour cycle, plus a ❄ throw button beside the movement row.
import { EMOTES, EMOTE_EMOJI } from './rules';
import './fun.css';

interface Actions {
  emote(index: number): boolean;
  throwBall(): boolean;
  cycleColour(): number;
}

const hex = (value: number) => `#${value.toString(16).padStart(6, '0')}`;

export function installFunControls(actions: Actions, colour: number) {
  const tag = document.createElement('div');
  tag.className = 'fun-tag';
  tag.dataset.funTag = '';
  tag.hidden = true;
  tag.setAttribute('aria-live', 'polite');

  function button(label: string, name: string, cls: string) {
    const control = document.createElement('button');
    control.type = 'button';
    control.className = cls;
    control.textContent = label;
    control.setAttribute('aria-label', name);
    control.addEventListener('pointerdown', event => event.stopPropagation());
    return control;
  }

  const open = button('🙂', 'Emotes', 'fun-emote-button');
  open.setAttribute('aria-pressed', 'false');
  const tray = document.createElement('div');
  tray.className = 'fun-tray';
  tray.hidden = true;
  tray.setAttribute('role', 'toolbar');
  tray.setAttribute('aria-label', 'Emotes and colour');
  EMOTES.forEach((name, i) => {
    const pick = button(EMOTE_EMOJI[i], name[0].toUpperCase() + name.slice(1), 'fun-tray-button');
    pick.addEventListener('click', () => { actions.emote(i); setTray(false); });
    tray.append(pick);
  });
  const swatch = button('', 'Change colour', 'fun-tray-button fun-swatch');
  swatch.addEventListener('click', () => actions.cycleColour());
  tray.append(swatch);

  const snow = button('❄', 'Throw snowball', 'fun-snow-button');
  snow.addEventListener('click', () => actions.throwBall());

  function setTray(show: boolean) {
    tray.hidden = !show;
    open.setAttribute('aria-pressed', String(show));
  }
  open.addEventListener('click', () => setTray(tray.hidden));
  // A tap anywhere else closes the tray.
  addEventListener('pointerdown', event => {
    if (!tray.hidden && !tray.contains(event.target as Node) && event.target !== open) setTray(false);
  }, true);

  /** Sit just left of the touch movement row (Jet / View / Run), bottom-aligned, whatever its width. */
  function place() {
    const row = document.querySelector('.touch-movement');
    const box = row?.getBoundingClientRect();
    if (!box?.width) return;
    snow.style.right = `${Math.round(innerWidth - box.left + 8)}px`;
    snow.style.bottom = `${Math.round(innerHeight - box.bottom)}px`;
  }
  addEventListener('resize', () => requestAnimationFrame(place));
  const row = document.querySelector('.touch-movement');
  if (row && 'ResizeObserver' in window) new ResizeObserver(place).observe(row);
  requestAnimationFrame(place);

  document.body.append(tag, open, tray, snow);
  const setColour = (value: number) => { swatch.style.background = hex(value); };
  setColour(colour);

  return {
    setColour,
    setTagLine(text: string) {
      if (tag.textContent !== text) tag.textContent = text;
      tag.hidden = !text;
    },
    line: () => (tag.hidden ? '' : tag.textContent ?? ''),
  };
}
