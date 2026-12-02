import type { Nav } from '../nav';
import type { Player } from '../player';
import './touch.css';

const RADIUS = 44;
const DEAD_ZONE = 8;
const TAP_MS = 320;
type Contact = { id: number; x: number; y: number; dragged: boolean; began: number };

export function installTouch(
  player: Player,
  canvas: HTMLCanvasElement,
  nav: Nav,
  inspect: (x: number, y: number) => void,
) {
  function button(label: string, cls: string, action?: () => void) {
    const control = document.createElement('button');
    control.type = 'button';
    control.className = cls;
    control.textContent = label;
    if (action) control.addEventListener('click', action);
    return control;
  }

  const root = document.createElement('div');
  root.className = 'touch-controls';
  const tools = document.createElement('div');
  tools.className = 'touch-tools';
  tools.append(
    button('Places', 'touch-places', () => nav.setOpen(!nav.open, false)),
    button('Map', 'touch-map', () => nav.minimap.toggle()),
  );
  const run = button('Run', 'touch-run', () => {
    player.touchRun = !player.touchRun;
    run.setAttribute('aria-pressed', String(player.touchRun));
  });
  run.setAttribute('aria-pressed', 'false');

  const camera = button('View', 'touch-camera', () => {
    player.toggleCamera();
    camera.setAttribute('aria-pressed', String(player.preferredCamera === 'tp'));
  });
  camera.setAttribute('aria-label', 'Third-person camera');
  camera.setAttribute('aria-pressed', String(player.preferredCamera === 'tp'));

  let verticalPointer: number | undefined;
  function clearAltitude() {
    verticalPointer = undefined;
    player.touchUp = 0;
  }
  function altitudeButton(label: string, name: string, direction: -1 | 1) {
    const control = button(label, 'touch-altitude-button');
    control.setAttribute('aria-label', name);
    control.addEventListener('pointerdown', event => {
      if (event.button !== 0 || !player.fly || verticalPointer !== undefined) return;
      control.setPointerCapture(event.pointerId);
      verticalPointer = event.pointerId;
      player.touchUp = direction;
    });
    function release(event: PointerEvent) {
      if (verticalPointer === event.pointerId) clearAltitude();
    }
    control.addEventListener('pointerup', release);
    control.addEventListener('pointercancel', release);
    control.addEventListener('lostpointercapture', release);
    return control;
  }

  const fly = button('Fly', 'touch-fly', () => nav.toggleFly());
  const altitude = document.createElement('div');
  altitude.className = 'touch-altitude';
  altitude.append(altitudeButton('↑', 'Fly up', 1), altitudeButton('↓', 'Fly down', -1));
  function syncFly() {
    fly.setAttribute('aria-pressed', String(player.fly));
    altitude.hidden = !player.fly;
    if (!player.fly) clearAltitude();
  }
  nav.addEventListener('flychange', syncFly);
  syncFly();

  const movement = document.createElement('div');
  movement.className = 'touch-movement';
  movement.append(altitude, fly, camera, run);
  const stick = document.createElement('div');
  stick.className = 'touch-stick';
  stick.setAttribute('aria-hidden', 'true');
  const knob = document.createElement('div');
  stick.append(knob);
  root.append(tools, movement, stick);
  document.body.append(root);

  let move: Contact | undefined;
  let look: Contact | undefined;
  let sharedGesture = false;

  function reset() {
    move = look = undefined;
    stick.removeAttribute('data-active');
    player.touchFwd = player.touchStrafe = 0;
    clearAltitude();
  }
  addEventListener('resize', reset);
  addEventListener('blur', reset);
  document.addEventListener('visibilitychange', () => { if (document.hidden) reset(); });

  // The canvas owns touch gestures, including the browser's compatibility mouse events.
  canvas.addEventListener('touchstart', event => event.preventDefault(), { passive: false });
  canvas.addEventListener('pointerdown', event => {
    if (event.pointerType === 'mouse' || nav.open) return;
    if (!move && !look) sharedGesture = false;
    else sharedGesture = true;
    const { pointerId: id, clientX: x, clientY: y } = event;
    const contact = { id, x, y, dragged: false, began: event.timeStamp };

    if (x < innerWidth / 2) {
      if (move) return;
      move = contact;
      stick.style.left = `${x}px`;
      stick.style.top = `${y}px`;
      knob.style.transform = '';
      stick.dataset.active = '';
    } else {
      if (look) return;
      look = contact;
    }
    canvas.setPointerCapture(id);
  });

  canvas.addEventListener('pointermove', ({ pointerId, clientX, clientY }) => {
    const contact = move?.id === pointerId ? move : look?.id === pointerId ? look : undefined;
    if (!contact) return;
    const dx = clientX - contact.x;
    const dy = clientY - contact.y;
    const distance = Math.hypot(dx, dy);
    if (!contact.dragged && distance < DEAD_ZONE) return;
    contact.dragged = true;

    if (contact === move) {
      const travel = Math.min(RADIUS, distance);
      const scale = distance ? travel / distance : 0;
      knob.style.transform = `translate(${dx * scale}px, ${dy * scale}px)`;
      const strength = travel ? Math.max(0, travel - DEAD_ZONE) / ((RADIUS - DEAD_ZONE) * travel) : 0;
      player.touchFwd = -dy * scale * strength;
      player.touchStrafe = dx * scale * strength;
    } else {
      player.look(-dx * 0.0045, -dy * 0.0045);
      contact.x = clientX;
      contact.y = clientY;
    }
  });

  function end(event: PointerEvent) {
    const id = event.pointerId;
    const contact = move?.id === id ? move : look?.id === id ? look : undefined;
    if (!contact) return;
    if (contact === move) {
      move = undefined;
      stick.removeAttribute('data-active');
      player.touchFwd = player.touchStrafe = 0;
    } else {
      look = undefined;
    }
    // Use input timestamps so render scheduling cannot turn a quick tap into a long press.
    if (event.type === 'pointerup' && !nav.open && !sharedGesture && !contact.dragged &&
        event.timeStamp - contact.began <= TAP_MS &&
        Math.hypot(event.clientX - contact.x, event.clientY - contact.y) < DEAD_ZONE) {
      inspect(event.clientX, event.clientY);
    }
  }
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('lostpointercapture', end);
}
