// Haptics. Android (and other Vibration API browsers) get patterns scaled by
// impact strength. iOS Safari has no Vibration API; on iOS 18+ toggling a
// native `switch` checkbox produces a light system tick, which we use as a
// best-effort fallback (rate limited so it never stutters).
import { settings } from './settings';

export type HapticKind = 'hit' | 'wall' | 'goal' | 'concede' | 'beat' | 'style' | 'ui' | 'win';

const canVibrate = typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

let iosLabel: HTMLLabelElement | null = null;
let lastIos = 0;
function iosTick() {
  const now = performance.now();
  if (now - lastIos < 70) return;
  lastIos = now;
  if (!iosLabel) {
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.setAttribute('switch', '');
    input.id = 'ns-haptic';
    input.tabIndex = -1;
    input.setAttribute('aria-hidden', 'true');
    iosLabel = document.createElement('label');
    iosLabel.htmlFor = 'ns-haptic';
    iosLabel.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px;overflow:hidden;';
    iosLabel.append(input);
    document.body.append(iosLabel);
  }
  iosLabel.click();
}

/** Fire a haptic for a game event. `intensity` is 0..1. */
export function haptic(kind: HapticKind, intensity = 1) {
  const s = settings.value;
  if (!s.haptics) return;
  const k = s.hapticLevel === 'light' ? 0.5 : 1;
  const i = Math.max(0, Math.min(1, intensity));
  let pattern: number | number[];
  switch (kind) {
    case 'hit': pattern = Math.round((10 + i * 38) * k); break;
    case 'wall': if (i < 0.25) return; pattern = Math.round((6 + i * 14) * k); break;
    case 'goal': pattern = [Math.round(70 * k), 50, Math.round(150 * k)]; break;
    case 'concede': pattern = [Math.round(160 * k)]; break;
    case 'beat': pattern = Math.round(14 * k); break;
    case 'style': pattern = [Math.round(18 * k), 40, Math.round(28 * k)]; break;
    case 'win': pattern = [60, 60, 60, 60, Math.round(220 * k)]; break;
    default: pattern = Math.round(8 * k);
  }
  if (canVibrate) {
    try { navigator.vibrate(pattern); } catch { /* blocked until first gesture */ }
  } else if (isIOS && (kind !== 'wall' || i > 0.5)) {
    iosTick();
  }
}

/** Raw pattern (legacy API). */
export function vibrate(pattern: number | number[]) {
  if (!settings.value.haptics) return;
  if (canVibrate) { try { navigator.vibrate(pattern); } catch { /* ignore */ } }
  else if (isIOS) iosTick();
}

export const hapticSupport = canVibrate ? 'full' : isIOS ? 'ios' : 'none';
