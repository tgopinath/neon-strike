import { h, btn, modal, toast } from '../dom';
import { t, LANGS, loadLang } from '../../core/i18n';
import { settings, type Quality, type Palette, type HapticLevel } from '../../core/settings';
import { PALETTES } from '../../core/palette';
import { haptic, hapticSupport } from '../../core/haptics';
import { audio } from '../../audio/audio';
import { segmented, toggle } from './play';
import type { Nav } from '../app';
import { tr } from '../../core/text';

function slider(label: string, value: number, onChange: (v: number) => void) {
  const out = h('output', null, `${Math.round(value * 100)}%`);
  const input = h('input', {
    type: 'range', min: '0', max: '1', step: '0.05', value: String(value), 'aria-label': label,
    oninput: () => { out.textContent = `${Math.round(Number(input.value) * 100)}%`; onChange(Number(input.value)); },
    onchange: () => audio.play('click'),
  }) as HTMLInputElement;
  return h('div', { class: 'field' }, h('label', null, label, ' ', out), input);
}

export function settingsScreen(nav: Nav) {
  const s = settings.value;
  const set = (patch: Partial<typeof s>) => settings.set(patch);
  const server = h('input', {
    class: 'input', placeholder: tr('auto (same host, :8787 in dev)'), value: s.serverUrl, 'aria-label': t('serverUrl'),
    onchange: () => { set({ serverUrl: server.value.trim() }); toast(tr('Server address saved'), 'good'); },
  }) as HTMLInputElement;

  return h('section', { class: 'settings' },
    h('h2', { class: 'section-h' }, tr('Audio')),
    h('div', { class: 'card stack' },
      toggle(t('sound'), s.sfx, (v) => set({ sfx: v })),
      toggle(t('music'), s.music, (v) => set({ music: v })),
      slider(t('volume'), s.master, (v) => set({ master: v })),
      slider(t('sfxVolume'), s.sfxVolume, (v) => set({ sfxVolume: v })),
      slider(t('musicVolume'), s.musicVolume, (v) => set({ musicVolume: v }))),
    h('h2', { class: 'section-h' }, tr('Gameplay')),
    h('div', { class: 'card stack' },
      toggle(t('haptics'), s.haptics, (v) => { set({ haptics: v }); if (v) haptic('hit', 0.8); }),
      h('div', { class: 'field' }, h('label', null, t('hapticLevel')),
        segmented<HapticLevel>([{ value: 'light', label: tr('Light') }, { value: 'strong', label: tr('Strong') }], s.hapticLevel, (v) => { set({ hapticLevel: v }); haptic('goal'); })),
      hapticSupport !== 'full' ? h('p', { class: 'muted small' }, hapticSupport === 'ios'
        ? tr('iPhone browsers allow only light taps (iOS 18+). Install the app version for full vibration.')
        : tr('This device or browser does not support vibration.')) : null,
      h('div', { class: 'field' }, h('label', null, t('graphics')),
        segmented<Quality>([{ value: 'low', label: t('low') }, { value: 'medium', label: t('medium') }, { value: 'high', label: t('high') }], s.quality, (v) => set({ quality: v }))),
      h('div', { class: 'field' }, h('label', null, t('language')),
        h('select', {
          class: 'input lang-select', 'aria-label': t('language'),
          onchange: async (e: Event) => {
            const v = (e.target as HTMLSelectElement).value as typeof s.lang;
            await loadLang(v);
            set({ lang: v });
            nav.refresh();
          },
        }, ...LANGS.map((l) => h('option', { value: l.id, selected: l.id === s.lang }, l.label))),
        s.lang !== 'en' ? h('small', { class: 'muted block mt-xs' }, t('machineTranslated')) : null)),
    h('h2', { class: 'section-h' }, t('accessibility')),
    h('div', { class: 'card stack' },
      h('div', { class: 'field' }, h('label', null, t('palette')),
        h('div', { class: 'palette-list', role: 'radiogroup' }, ...PALETTES.map((pl) => h('button', {
          class: `palette-opt ${s.palette === pl.id ? 'on' : ''}`, role: 'radio', 'aria-checked': String(s.palette === pl.id),
          onclick: (e: Event) => {
            audio.play('click'); set({ palette: pl.id as Palette });
            const btns = (e.currentTarget as HTMLElement).parentElement!.children;
            for (const b of Array.from(btns)) { b.classList.toggle('on', b === e.currentTarget); b.setAttribute('aria-checked', String(b === e.currentTarget)); }
          },
        }, h('span', { class: 'sw' }, h('i', { style: `background:${pl.p1}` }), h('i', { style: `background:${pl.p2}` })),
        h('span', null, h('strong', null, tr(pl.name)), h('small', { class: 'muted block' }, tr(pl.desc))))))),
      h('div', { class: 'field' }, h('label', null, t('handed')),
        segmented([{ value: 'right', label: t('right') }, { value: 'left', label: t('left') }], s.handed, (v) => set({ handed: v as 'left' | 'right' }))),
      h('p', { class: 'muted small' }, tr('Left-handed mode moves your score and the pause button to the left edge, away from your playing thumb.'))),
    h('h2', { class: 'section-h' }, tr('Multiplayer')),
    h('div', { class: 'card stack' },
      h('div', { class: 'field' }, h('label', null, t('serverUrl')), server),
      h('p', { class: 'muted small' }, tr('Example: https://neon-strike.example.com or http://192.168.1.20:8787'))),
    h('div', { class: 'card stack' },
      btn(t('privacy'), () => modal(h('div', { class: 'prose' },
        h('h2', null, t('privacy')),
        h('p', null, tr('NEON STRIKE stores your profile, settings, coins and unlocks on this device only (browser local storage).')),
        h('p', null, tr('When you play online, the game server receives your player ID (a random string), display name and avatar so opponents can see them, and stores ratings and match results for the leaderboard. No email, location, contacts or advertising identifiers are collected.')),
        h('p', null, tr('Clearing site data removes your local profile. Ask the server operator to remove your leaderboard entry.')))), { cls: 'ghost' }),
      btn(t('about'), () => modal(h('div', { class: 'prose' },
        h('h2', null, 'NEON STRIKE'),
        h('p', null, tr('A futuristic air hockey arcade game. Version 1.0.')),
        h('p', null, tr('Physics: custom fixed-timestep engine with continuous collision detection (120 Hz). Online: authoritative WebSocket server.')),
        h('p', null, tr('Art and audio were generated originally for this game (CC0). Fonts: Orbitron & Rajdhani, SIL Open Font License.')))), { cls: 'ghost' }),
      btn(tr('Reset progress'), () => {
        if (confirm(tr('Delete your local profile, coins and unlocks? This cannot be undone.'))) {
          Object.keys(localStorage).filter((k) => k.startsWith('neonstrike:')).forEach((k) => localStorage.removeItem(k));
          location.reload();
        }
      }, { cls: 'ghost danger' })),
  );
}
