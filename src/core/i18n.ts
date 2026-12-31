import { settings, type Lang } from './settings';

const en = {
  play: 'Play', multiplayer: 'Multiplayer', tournament: 'Tournament', practice: 'Practice',
  leaderboard: 'Ranks', profile: 'Profile', settings: 'Settings', locker: 'Locker', home: 'Home',
  daily: 'Daily reward', claim: 'Claim', claimed: 'Claimed', level: 'Level', wins: 'Wins',
  coins: 'Coins', vsAi: 'vs Computer', chooseDifficulty: 'Choose difficulty', winScore: 'First to',
  timer: 'Match timer', off: 'Off', suddenDeath: 'Sudden-death overtime', start: 'Start match',
  local: 'Local 2 players', localSub: 'Same device, split screen', online: 'Online',
  quickMatch: 'Quick match', createRoom: 'Create room', joinRoom: 'Join room', roomCode: 'Room code',
  join: 'Join', invite: 'Invite friend', waiting: 'Waiting for opponent…', searching: 'Finding an opponent…',
  cancel: 'Cancel', back: 'Back', resume: 'Resume', restart: 'Restart', quit: 'Quit match',
  paused: 'Paused', victory: 'Victory', defeat: 'Defeat', draw: 'Draw', playAgain: 'Play again',
  mainMenu: 'Main menu', rematch: 'Rematch', goal: 'GOAL', overtime: 'Overtime', nextGoalWins: 'Next goal wins',
  duration: 'Duration', rewards: 'Rewards', sound: 'Sound effects', music: 'Music', volume: 'Master volume',
  sfxVolume: 'Effects volume', musicVolume: 'Music volume', haptics: 'Haptic feedback', graphics: 'Graphics quality',
  handed: 'Controls hand', left: 'Left', right: 'Right', language: 'Language', privacy: 'Privacy policy',
  about: 'About the game', low: 'Low', medium: 'Medium', high: 'High', equip: 'Equip', equipped: 'Equipped',
  buy: 'Buy', locked: 'Locked', achievements: 'Achievements', stats: 'Stats', games: 'Games', losses: 'Losses',
  winRate: 'Win rate', bestStreak: 'Best streak', username: 'Username', global: 'Global', friends: 'Friends',
  weekly: 'Weekly', monthly: 'Monthly', byWinRate: 'Win rate', rating: 'Rating', rank: 'Rank',
  offline: 'Can’t reach the game server', retry: 'Retry', empty: 'No ranked matches yet — play online to get on the board.',
  practiceSub: 'No timer · unlimited play', puckSpeed: 'Puck speed', opponent: 'Opponent', stationary: 'Stationary',
  moving: 'Moving AI', none: 'Empty goal', resetPuck: 'Reset puck', round: 'Round', champion: 'Champion',
  enter: 'Enter tournament', nextRound: 'Next round', eliminated: 'Eliminated', connecting: 'Connecting…',
  reconnecting: 'Connection lost — reconnecting…', opponentLeft: 'Opponent disconnected — waiting', serverUrl: 'Game server',
  you: 'You', copy: 'Copy', copied: 'Copied', share: 'Share', go: 'GO',
  dailyShot: 'Daily Shot', arena: 'Arena', rivals: 'Rivals', beatStrike: 'Beat Strike', party: 'Party',
  tvTable: 'TV Table', controller: 'Controller', palette: 'Colour palette', hapticLevel: 'Haptic strength',
  accessibility: 'Accessibility',
};
export type Key = keyof typeof en;

const es: Partial<Record<Key, string>> = {
  play: 'Jugar', multiplayer: 'Multijugador', tournament: 'Torneo', practice: 'Práctica', leaderboard: 'Ranking',
  profile: 'Perfil', settings: 'Ajustes', locker: 'Taquilla', home: 'Inicio', daily: 'Premio diario', claim: 'Reclamar',
  claimed: 'Reclamado', level: 'Nivel', wins: 'Victorias', coins: 'Monedas', vsAi: 'contra la CPU',
  chooseDifficulty: 'Elige dificultad', winScore: 'Gana con', timer: 'Tiempo', off: 'No', suddenDeath: 'Muerte súbita',
  start: 'Empezar', local: 'Local 2 jugadores', localSub: 'Mismo dispositivo', online: 'En línea', quickMatch: 'Partida rápida',
  createRoom: 'Crear sala', joinRoom: 'Unirse', roomCode: 'Código', join: 'Unirse', invite: 'Invitar',
  waiting: 'Esperando rival…', searching: 'Buscando rival…', cancel: 'Cancelar', back: 'Atrás', resume: 'Seguir',
  restart: 'Reiniciar', quit: 'Salir', paused: 'Pausa', victory: 'Victoria', defeat: 'Derrota', draw: 'Empate',
  playAgain: 'Otra vez', mainMenu: 'Menú', rematch: 'Revancha', goal: 'GOL', sound: 'Efectos', music: 'Música',
  volume: 'Volumen', haptics: 'Vibración', graphics: 'Gráficos', language: 'Idioma', equip: 'Usar', buy: 'Comprar',
  achievements: 'Logros', stats: 'Estadísticas', rewards: 'Premios', you: 'Tú', go: 'YA',
};
const hi: Partial<Record<Key, string>> = {
  play: 'खेलें', multiplayer: 'मल्टीप्लेयर', tournament: 'टूर्नामेंट', practice: 'अभ्यास', leaderboard: 'रैंक',
  profile: 'प्रोफ़ाइल', settings: 'सेटिंग्स', locker: 'लॉकर', home: 'होम', daily: 'दैनिक इनाम', claim: 'लें',
  claimed: 'मिल गया', level: 'स्तर', wins: 'जीत', coins: 'सिक्के', vsAi: 'कंप्यूटर से', chooseDifficulty: 'कठिनाई चुनें',
  start: 'शुरू करें', local: 'एक डिवाइस पर 2 खिलाड़ी', online: 'ऑनलाइन', quickMatch: 'तुरंत मैच', createRoom: 'रूम बनाएं',
  joinRoom: 'रूम जॉइन', cancel: 'रद्द', back: 'वापस', resume: 'जारी रखें', restart: 'फिर से', quit: 'बाहर',
  paused: 'रुका', victory: 'जीत', defeat: 'हार', draw: 'बराबर', playAgain: 'फिर खेलें', mainMenu: 'मुख्य मेनू',
  goal: 'गोल', sound: 'ध्वनि', music: 'संगीत', language: 'भाषा', rewards: 'इनाम', you: 'आप', go: 'चलो',
};
const ta: Partial<Record<Key, string>> = {
  play: 'விளையாடு', multiplayer: 'பலர் ஆட்டம்', tournament: 'போட்டித் தொடர்', practice: 'பயிற்சி', leaderboard: 'தரவரிசை',
  profile: 'சுயவிவரம்', settings: 'அமைப்புகள்', locker: 'லாக்கர்', home: 'முகப்பு', daily: 'தினசரி பரிசு', claim: 'பெறு',
  claimed: 'பெற்றது', level: 'நிலை', wins: 'வெற்றிகள்', coins: 'நாணயங்கள்', vsAi: 'கணினியுடன்', chooseDifficulty: 'கடினத்தை தேர்வு செய்',
  start: 'தொடங்கு', local: 'ஒரே சாதனத்தில் 2 பேர்', online: 'ஆன்லைன்', quickMatch: 'விரைவு ஆட்டம்', createRoom: 'அறை உருவாக்கு',
  joinRoom: 'அறையில் சேர்', cancel: 'ரத்து', back: 'பின்', resume: 'தொடர்', restart: 'மீண்டும்', quit: 'வெளியேறு',
  paused: 'இடைநிறுத்தம்', victory: 'வெற்றி', defeat: 'தோல்வி', draw: 'சமநிலை', playAgain: 'மீண்டும் ஆடு', mainMenu: 'முதன்மை மெனு',
  goal: 'கோல்', sound: 'ஒலி', music: 'இசை', language: 'மொழி', rewards: 'பரிசுகள்', you: 'நீங்கள்', go: 'போ',
};

const dicts: Record<Lang, Partial<Record<Key, string>>> = { en, es, hi, ta };
export const LANGS: { id: Lang; label: string }[] = [
  { id: 'en', label: 'English' }, { id: 'es', label: 'Español' },
  { id: 'hi', label: 'हिन्दी' }, { id: 'ta', label: 'தமிழ்' },
];

export function t(key: Key): string {
  return dicts[settings.value.lang][key] ?? en[key];
}
