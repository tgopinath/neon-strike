import './styles.css';
import { preloadImages, allImagePaths } from './game/assets';
import { audio, audioFileCount } from './audio/audio';
import { profile } from './progression/profile';
import { settings } from './core/settings';
import { mountApp } from './ui/app';
import { initBaniantree } from './progression/baniantree';
import { loadLang, applyLangAttrs } from './core/i18n';
import { tr } from './core/text';

const fill = document.getElementById('boot-fill')!;
const msg = document.getElementById('boot-msg')!;
const startBtn = document.getElementById('boot-start') as HTMLButtonElement;
const retryBtn = document.getElementById('boot-retry') as HTMLButtonElement;
const boot = document.getElementById('boot')!;

// Persist the generated player id on first launch.
profile.set({});
initBaniantree();
applyLangAttrs(settings.value.lang);

// Lock to portrait where the platform allows it (installed PWA / Android).
(screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> })?.lock?.('portrait').catch(() => {});

async function boot_() {
  retryBtn.hidden = true;
  msg.textContent = tr('Charging the table…');
  const total = allImagePaths().length + audioFileCount() + 1;
  let done = 0;
  const tick = () => { done++; fill.style.width = `${Math.round((done / total) * 100)}%`; };
  try {
    await Promise.all([
      preloadImages(tick),
      audio.preload(tick),
      document.fonts.load('900 32px Orbitron').then(tick, tick),
      loadLang(),
    ]);
  } catch (err) {
    console.error(err);
    msg.textContent = tr('Some game files failed to load. Check your connection.');
    retryBtn.hidden = false;
    return;
  }
  fill.style.width = '100%';
  msg.textContent = tr('Ready');
  startBtn.textContent = tr('TAP TO START');
  startBtn.hidden = false;
  startBtn.focus();
}

function start() {
  audio.unlock();
  audio.playMusic('menu');
  boot.classList.add('gone');
  setTimeout(() => boot.remove(), 500);
  mountApp(document.getElementById('app')!);
}

startBtn.addEventListener('click', start, { once: true });
retryBtn.addEventListener('click', boot_);
// Any first gesture unlocks audio on iOS even if started via keyboard.
window.addEventListener('pointerdown', () => audio.unlock(), { once: true });

boot_();

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
