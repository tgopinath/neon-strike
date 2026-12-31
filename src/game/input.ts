// Multitouch pointer input. Each finger is bound to a side when it lands
// (by which half of the table it touched in local 2P; always side 0 otherwise),
// so two players can play on one device without stealing each other's mallet.
import { CENTER_Y } from '../../shared/constants';
import type { Side } from '../../shared/types';
import type { Renderer } from './renderer';

export type TargetFn = (side: Side, x: number, y: number) => void;

export class Input {
  private bound = new Map<number, Side>();
  private owner: [number | null, number | null] = [null, null];
  enabled = true;

  constructor(
    private el: HTMLElement,
    private renderer: Renderer,
    private twoPlayer: boolean,
    private onTarget: TargetFn,
  ) {
    el.addEventListener('pointerdown', this.down, { passive: false });
    el.addEventListener('pointermove', this.move, { passive: false });
    el.addEventListener('pointerup', this.up);
    el.addEventListener('pointercancel', this.up);
    el.addEventListener('lostpointercapture', this.up);
  }

  destroy() {
    this.el.removeEventListener('pointerdown', this.down);
    this.el.removeEventListener('pointermove', this.move);
    this.el.removeEventListener('pointerup', this.up);
    this.el.removeEventListener('pointercancel', this.up);
    this.el.removeEventListener('lostpointercapture', this.up);
  }

  private pos(e: PointerEvent) {
    const r = this.el.getBoundingClientRect();
    return this.renderer.toTable(e.clientX - r.left, e.clientY - r.top);
  }

  private down = (e: PointerEvent) => {
    if (!this.enabled) return;
    if ((e.target as HTMLElement).closest('button, a, input, .no-steer')) return;
    e.preventDefault();
    const p = this.pos(e);
    const side: Side = this.twoPlayer && p.y < CENTER_Y ? 1 : 0;
    const prev = this.owner[side];
    if (prev !== null) this.bound.delete(prev);
    this.owner[side] = e.pointerId;
    this.bound.set(e.pointerId, side);
    try { this.el.setPointerCapture(e.pointerId); } catch { /* synthetic */ }
    this.onTarget(side, p.x, p.y);
  };

  private move = (e: PointerEvent) => {
    if (!this.enabled) return;
    let side = this.bound.get(e.pointerId);
    // Desktop: the mouse steers the bottom mallet without holding a button.
    if (side === undefined && e.pointerType === 'mouse') side = 0;
    if (side === undefined) return;
    e.preventDefault();
    // Use the freshest coalesced sample for minimal latency.
    const evs = e.getCoalescedEvents?.() ?? [];
    const last = evs.length ? evs[evs.length - 1] : e;
    const p = this.pos(last);
    this.onTarget(side, p.x, p.y);
  };

  private up = (e: PointerEvent) => {
    const side = this.bound.get(e.pointerId);
    if (side === undefined) return;
    this.bound.delete(e.pointerId);
    if (this.owner[side] === e.pointerId) this.owner[side] = null;
  };
}
