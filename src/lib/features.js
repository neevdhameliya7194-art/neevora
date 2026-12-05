// Everything Neevora can do, in one list: shown in Settings → Discover features
// and found by the search box at the top of Settings.
import { IS_ANDROID } from './server.js';

export const FEATURES = [
  { id: 'flow', title: 'Neevora Flow', desc: 'Endless music picked for the time of day', href: '#/', icon: 'wave', words: 'radio mix endless auto play recommend' },
  { id: 'mix', title: 'YouTube Mix', desc: 'Any song’s ··· menu → Play YouTube Mix', href: '#/library', icon: 'wave', words: 'youtube mix radio similar songs' },
  { id: 'import', title: 'Import a song list', desc: 'Bring playlists from Spotify, Apple Music or any app', href: '#/library', icon: 'queue', words: 'spotify apple import playlist csv transfer' },
  { id: 'ytimport', title: 'YouTube playlists', desc: 'Paste a YouTube playlist or Mix link in Library', href: '#/library', icon: 'video', words: 'youtube playlist link paste' },
  { id: 'podcasts', title: 'Podcasts & talks', desc: 'Stories, horror, spiritual talks, motivation, comedy and more', href: '#/podcasts', icon: 'mic', words: 'podcast podcasts talk talks episode story stories kahani horror spiritual osho sadhguru motivation motivational speech audiobook comedy kids crime business tech katha pravachan bhajan follow' },
  { id: 'together', title: 'Listen together', desc: 'Same song, same moment, with friends', href: '#/together', icon: 'users', words: 'party friends room share sync jam' },
  { id: 'recap', title: 'Neevora Wrapped', desc: 'Your year (and month) in music, as a story to share', href: '#/recap?p=wrapped', icon: 'star', words: 'wrapped recap year month top songs artists summary personality january december' },
  { id: 'stats', title: 'Stats & streaks', desc: 'Daily streaks, minutes, top songs and badges', href: '#/stats', icon: 'chart', words: 'stats streak badges minutes week achievements' },
  { id: 'leaderboard', title: 'Leaderboard', desc: 'Who listens most on Neevora this week', href: '#/leaderboard', icon: 'users', words: 'leaderboard rank top listeners compete friends' },
  { id: 'voice', title: 'Voice search', desc: 'Tap the mic in Search and say a song or mood', href: '#/search', icon: 'mic', words: 'voice speak mic microphone talk' },
  { id: 'daily', title: 'Daily mixes', desc: 'Fresh playlists made for you every day', href: '#/', icon: 'wave', words: 'daily mix made for you playlist fresh new every day' },
  { id: 'smart', title: 'Smart playlists', desc: 'Playlists that fill themselves: most played, forgotten favourites, by artist or year', href: '#/library', icon: 'queue', words: 'smart playlist rules most played forgotten auto artist year genre' },
  { id: 'releases', title: 'New release alerts', desc: 'Know when artists you love put out new music', href: '#/settings?at=recommend', icon: 'star', words: 'new release alert notification album single follow artist' },
  { id: 'game', title: 'Guess the song', desc: 'Hear a few seconds, pick the song, beat your best score', href: '#/game', icon: 'music', words: 'game quiz guess song play fun challenge friends score' },
  { id: 'karaoke', title: 'Karaoke mode', desc: 'Big lyrics full screen to sing along (Lyrics → Karaoke)', href: '#/', icon: 'mic', words: 'karaoke sing along lyrics big full screen' },
  { id: 'findlyrics', title: 'Find by lyrics', desc: 'Type a line you remember; Neevora finds the song', href: '#/search', icon: 'search', words: 'lyrics line remember which song identify find' },
  { id: 'downloads', title: 'Downloads', desc: 'Songs that play without internet', href: '#/downloads', icon: 'download', words: 'offline download save no internet' },
  ...(IS_ANDROID ? [{ id: 'alarm', title: 'Wake up to music', desc: 'An alarm that plays your songs', href: '#/alarm', icon: 'alarm', words: 'alarm wake morning clock' }] : []),
  { id: 'lyrics', title: 'Lyrics & meaning', desc: 'Timed lyrics, and what they mean, line by line', href: '#/meaning', icon: 'music', words: 'lyrics words meaning translate translation explain' },
  { id: 'cards', title: 'Lyrics cards', desc: 'Share favourite lines as a picture', href: '#/meaning', icon: 'image', words: 'share lyrics picture story instagram card' },
  { id: 'journeys', title: 'Music Journeys', desc: 'Playlists that move from one mood to another', href: '#/journeys', icon: 'wave', words: 'journey mood calm focus sleep' },
  { id: 'memory', title: 'Memory Lane', desc: 'Songs from your own past', href: '#/memory', icon: 'refresh', words: 'history old songs past throwback' },
  { id: 'capsules', title: 'Time Capsules', desc: 'Playlists and notes for the future', href: '#/capsules', icon: 'clock', words: 'capsule future letter note' },
  { id: 'vault', title: 'Private Vault', desc: 'Encrypted playlists, private listening', href: '#/vault', icon: 'star', words: 'private secret lock hidden vault' },
  { id: 'focus', title: 'Focus mode', desc: 'Timer with music for studying or work', href: '#/focus', icon: 'clock', words: 'focus study pomodoro work timer' },
  { id: 'radio', title: 'Radio', desc: 'Stations for every artist and mood', href: '#/radio', icon: 'wave', words: 'radio station artist' },
  { id: 'community', title: 'Community', desc: 'Music shared by Neevora listeners', href: '#/community', icon: 'users', words: 'community upload share library' },
  { id: 'phone', title: 'Songs on this phone', desc: 'Play your own MP3 and FLAC files', href: '#/phone', icon: 'music', words: 'local files mp3 flac phone storage' },
  { id: 'shared', title: 'Shared playlists', desc: 'A playlist friends can add to (QR code or link)', href: '#/library', icon: 'link', words: 'share playlist friends collaborate qr' },
  ...(IS_ANDROID ? [{ id: 'cast', title: 'Cast to TV', desc: 'In the player, tap the Cast button', href: '#/', icon: 'cast', words: 'cast tv chromecast speaker' }] : []),
  ...(IS_ANDROID ? [{ id: 'widget', title: 'Home-screen widget', desc: 'Long-press your home screen → Widgets → Neevora', href: '#/settings', icon: 'image', words: 'widget home screen' }] : []),
  ...(IS_ANDROID ? [{ id: 'auto', title: 'Android Auto', desc: 'Neevora appears in your car', href: '#/settings', icon: 'music', words: 'car android auto drive' }] : []),
  { id: 'background', title: 'Backgrounds', desc: 'The song’s cover, a scene, or your photo', href: '#/settings?at=background', icon: 'image', words: 'background wallpaper theme cover photo' },
  { id: 'eq', title: 'Equalizer', desc: 'Bass boost and sound presets', href: '#/settings?at=sound', icon: 'settings', words: 'equalizer bass eq sound' },
  { id: 'sleep', title: 'Sleep timer', desc: 'Stop the music after a while', href: '#/settings?at=playback', icon: 'moon', words: 'sleep timer stop night' },
  { id: 'data', title: 'Data saver', desc: 'Use less mobile data', href: '#/data', icon: 'download', words: 'data saver mobile wifi budget' },
];

// "lyric meaning", "offline", "car" -> matching features
export function findFeatures(q) {
  const words = String(q || '')
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  if (!words.length) return FEATURES;
  return FEATURES.filter((f) => {
    const hay = `${f.title} ${f.desc} ${f.words}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}
