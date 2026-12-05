// Moods and music languages, in English, Hindi and Gujarati (in Latin letters
// and in their own scripts), for mood mixes, typed or spoken mood commands and
// the Music DNA. Plain word lists: no AI service, nothing leaves the device.
// Shared by the app (src/state/recommend.js) and core/insights.js.

// search: catalog searches per language ("any" = whatever the listener's languages are)
// audius: a search for free full songs on Audius (they keep playing with the screen off)
// genres: catalog genres that suit the mood (for the listener's own songs and the Music DNA)
export const MOODS = {
  happy: {
    name: 'Happy',
    color: '#e8590c',
    words: [
      'happy', 'happiness', 'cheerful', 'joy', 'joyful', 'good mood', 'feel good', 'feelgood', 'upbeat', 'smile', 'fun',
      'khush', 'khushi', 'khushiyan', 'masti', 'mast', 'anand', 'aanand', 'maja', 'majja', 'maza', 'mazaa',
      'खुश', 'खुशी', 'खुशियां', 'मस्ती', 'मस्त', 'आनंद', 'मजा', 'मज़ा',
      'ખુશ', 'ખુશી', 'આનંદ', 'મજા', 'મસ્તી', 'મોજ',
    ],
    search: { hindi: ['happy hindi songs', 'feel good bollywood'], gujarati: ['gujarati happy songs', 'gujarati dance songs'], punjabi: ['punjabi happy songs'], english: ['happy songs', 'feel good pop'], any: ['happy songs'] },
    audius: { query: 'happy', mood: 'Upbeat' },
    genres: ['Pop', 'Dance', 'Indian Pop', 'K-Pop', 'Latin'],
  },
  sad: {
    name: 'Sad',
    color: '#364fc7',
    words: [
      'sad', 'sadness', 'heartbreak', 'heart break', 'heartbroken', 'broken heart', 'breakup', 'break up', 'cry', 'crying', 'lonely', 'alone', 'emotional', 'miss you', 'pain', 'hurt',
      'udaas', 'udas', 'udaasi', 'udasi', 'dukhi', 'dukh', 'gham', 'gam', 'dard', 'dardbhare', 'dard bhare', 'rona', 'tanha', 'tanhai', 'bewafa', 'bewafaai', 'judai', 'toota', 'tuta', 'yaadein',
      'उदास', 'उदासी', 'दुखी', 'दुख', 'गम', 'ग़म', 'दर्द', 'रोना', 'तन्हा', 'तन्हाई', 'बेवफा', 'बेवफ़ा', 'जुदाई', 'टूटा',
      'ઉદાસ', 'ઉદાસી', 'દુઃખ', 'દુખ', 'દુઃખી', 'દુખી', 'દર્દ', 'ગમ', 'રડવું', 'એકલું', 'એકલો', 'એકલી', 'બેવફા', 'જુદાઈ',
    ],
    search: { hindi: ['hindi sad songs', 'arijit singh sad'], gujarati: ['gujarati sad songs', 'gujarati bewafa'], punjabi: ['punjabi sad songs'], english: ['sad songs', 'heartbreak songs'], any: ['sad songs'] },
    audius: { query: 'sad', mood: 'Melancholy' },
    genres: ['Ghazals', 'Singer/Songwriter'],
    title: ['dard', 'bewafa', 'judai', 'tanha', 'tanhai', 'alvida', 'sad', 'cry', 'tears', 'lonely', 'broken', 'goodbye', 'khairiyat', 'tujhe bhula', 'channa mereya', 'ઉદાસ', 'દર્દ', 'उदास', 'दर्द'],
  },
  romantic: {
    name: 'Romantic',
    color: '#c2255c',
    words: [
      'romantic', 'romance', 'love', 'love songs', 'lovesongs', 'date', 'crush', 'valentine',
      'pyaar', 'pyar', 'ishq', 'mohabbat', 'muhabbat', 'prem', 'prema', 'sanam', 'premgeet',
      'प्यार', 'इश्क', 'इश्क़', 'मोहब्बत', 'मुहब्बत', 'प्रेम', 'सनम', 'रोमांटिक',
      'પ્રેમ', 'પ્યાર', 'ઇશ્ક', 'મોહબ્બત', 'પ્રીત', 'રોમેન્ટિક',
    ],
    search: { hindi: ['romantic hindi', 'bollywood love songs'], gujarati: ['gujarati love songs', 'gujarati prem geet'], punjabi: ['punjabi romantic songs'], english: ['love songs', 'romantic songs'], any: ['love songs'] },
    audius: { query: 'love', mood: 'Romantic' },
    genres: ['R&B/Soul', 'Sufi'],
    title: ['pyaar', 'pyar', 'ishq', 'mohabbat', 'dil', 'sanam', 'jaan', 'love', 'heart', 'tum hi ho', 'raabta', 'prem', 'પ્રેમ', 'प्यार', 'इश्क'],
  },
  party: {
    name: 'Party',
    color: '#e03131',
    words: [
      'party', 'dance', 'dancing', 'club', 'dj', 'celebration', 'celebrate', 'wedding', 'shaadi', 'shadi', 'baraat', 'sangeet',
      'naach', 'nach', 'nachna', 'nachle', 'dhamaal', 'dhamal', 'jashn', 'jalsa',
      'पार्टी', 'नाच', 'नाचना', 'डांस', 'धमाल', 'जश्न', 'शादी', 'बारात',
      'પાર્ટી', 'નાચ', 'ડાન્સ', 'ધમાલ', 'લગ્ન', 'જલસો',
    ],
    search: { hindi: ['party hindi', 'bollywood dance hits'], gujarati: ['gujarati dj songs', 'gujarati lagna geet'], punjabi: ['punjabi party songs'], english: ['party hits', 'dance hits'], any: ['party hits'] },
    audius: { query: 'party', genre: 'Electronic' },
    genres: ['Dance', 'Electronic', 'House', 'Hip-Hop/Rap', 'Punjabi Pop'],
    title: ['party', 'dance', 'nach', 'naach', 'dj', 'club', 'badshah'],
  },
  garba: {
    name: 'Garba & Dandiya',
    color: '#f08c00',
    lang: 'gujarati',
    words: ['garba', 'garbo', 'dandiya', 'raas', 'navratri', 'navaratri', 'nortu', 'गरबा', 'डांडिया', 'नवरात्रि', 'ગરબા', 'ગરબો', 'દાંડિયા', 'રાસ', 'નવરાત્રી', 'નવરાત્રિ', 'નોરતા'],
    search: { any: ['garba', 'dandiya raas', 'navratri garba'] },
    genres: ['Gujarati'],
    title: ['garba', 'raas', 'dandiya', 'ગરબા', 'રાસ'],
  },
  chill: {
    name: 'Chill',
    color: '#1098ad',
    words: [
      'chill', 'relax', 'relaxing', 'calm', 'peaceful', 'peace', 'soothing', 'soft', 'mellow', 'rain', 'rainy', 'monsoon', 'evening', 'sunday', 'lofi', 'lo fi', 'lo-fi',
      'sukoon', 'sukun', 'shanti', 'shaant', 'aaram', 'baarish', 'barish', 'shaam', 'varsad',
      'सुकून', 'शांति', 'शांत', 'आराम', 'बारिश', 'शाम',
      'શાંતિ', 'શાંત', 'આરામ', 'સુકૂન', 'વરસાદ', 'સાંજ',
    ],
    search: { hindi: ['lofi hindi', 'soft hindi songs'], gujarati: ['gujarati soft songs', 'gujarati unplugged'], punjabi: ['punjabi lofi'], english: ['chill acoustic', 'chill pop'], any: ['lofi chill'] },
    audius: { query: 'chill', genre: 'Lo-Fi' },
    genres: ['Lo-Fi', 'Ambient', 'Acoustic', 'Easy Listening', 'New Age', 'Instrumental', 'Jazz'],
    title: ['lofi', 'lo-fi', 'unplugged', 'acoustic', 'chill', 'baarish', 'rain'],
  },
  energetic: {
    name: 'Workout',
    color: '#2b8a3e',
    words: [
      'workout', 'gym', 'exercise', 'running', 'run', 'energy', 'energetic', 'power', 'pump', 'motivation', 'motivational', 'hype', 'beast mode', 'cardio',
      'josh', 'jazba', 'jazbaa', 'himmat', 'takat', 'taakat', 'junoon', 'kasrat',
      'जोश', 'जज़्बा', 'जज्बा', 'हिम्मत', 'ताकत', 'ताक़त', 'जुनून', 'कसरत',
      'જોશ', 'જુસ્સો', 'હિંમત', 'તાકાત', 'ઉત્સાહ', 'કસરત',
    ],
    search: { hindi: ['bollywood workout', 'motivational hindi songs'], gujarati: ['gujarati dj songs'], punjabi: ['punjabi gym songs'], english: ['workout', 'gym motivation songs'], any: ['workout'] },
    audius: { query: 'workout', mood: 'Energizing' },
    genres: ['Hip-Hop/Rap', 'Rock', 'Metal', 'Electronic', 'Dance', 'Punjabi'],
    title: ['workout', 'gym', 'power', 'beast', 'zinda', 'sultan', 'believer'],
  },
  focus: {
    name: 'Focus',
    color: '#5f3dc4',
    instrumental: true,
    words: [
      'focus', 'study', 'studying', 'concentrate', 'concentration', 'work', 'working', 'coding', 'reading', 'exam', 'exams', 'homework', 'pomodoro',
      'padhai', 'padhaai', 'padhna',
      'पढ़ाई', 'पढाई', 'पढ़ना', 'पढना', 'ध्यान',
      'અભ્યાસ', 'ભણવું', 'ભણતર', 'વાંચન', 'વાંચવું', 'ધ્યાન',
    ],
    search: { any: ['study music', 'lofi focus', 'piano focus'] },
    audius: { query: 'focus', genre: 'Lo-Fi' },
    genres: ['Instrumental', 'Classical', 'Ambient', 'Lo-Fi', 'New Age', 'Easy Listening', 'Piano'],
  },
  sleep: {
    name: 'Sleep',
    color: '#343a40',
    instrumental: true,
    words: [
      'sleep', 'sleepy', 'bedtime', 'lullaby', 'insomnia', 'goodnight', 'good night', 'night',
      'neend', 'nind', 'sona', 'lori', 'raat', 'shubh ratri',
      'नींद', 'नीन्द', 'सोना', 'लोरी', 'रात', 'शुभ रात्रि',
      'ઊંઘ', 'ઉંઘ', 'સૂવું', 'હાલરડું', 'હાલરડા', 'રાત', 'શુભ રાત્રિ',
    ],
    search: { any: ['sleep music', 'calm piano sleep'], hindi: ['hindi lori', 'sleep music'], gujarati: ['gujarati halardu', 'sleep music'] },
    audius: { query: 'sleep', genre: 'Ambient' },
    genres: ['Ambient', 'New Age', 'Healing', 'Meditation', 'Instrumental'],
  },
  devotional: {
    name: 'Devotional',
    color: '#f59f00',
    words: [
      'devotional', 'spiritual', 'prayer', 'worship', 'god', 'meditation',
      'bhakti', 'bhajan', 'bhajans', 'aarti', 'arti', 'mantra', 'kirtan', 'stuti', 'dhun', 'satsang', 'krishna', 'shiv', 'shiva', 'hanuman', 'ganesh', 'mataji', 'gurbani',
      'भक्ति', 'भजन', 'आरती', 'मंत्र', 'कीर्तन', 'स्तुति', 'धुन',
      'ભક્તિ', 'ભજન', 'આરતી', 'મંત્ર', 'કીર્તન', 'સ્તુતિ', 'ધૂન', 'માતાજી', 'થાળ',
    ],
    search: { hindi: ['bhajan', 'aarti'], gujarati: ['gujarati bhajan', 'mataji aarti gujarati'], punjabi: ['gurbani shabad'], english: ['meditation music'], any: ['bhajan'] },
    genres: ['Devotional & Spiritual', 'Devotional', 'Spiritual', 'Christian', 'Gospel', 'Praise & Worship', 'Meditation'],
    title: ['bhajan', 'aarti', 'mantra', 'chalisa', 'stuti', 'shiv', 'krishna', 'ram', 'hanuman', 'ganesh', 'mata', 'ભજન', 'આરતી', 'भजन', 'आरती'],
  },
  nostalgic: {
    name: 'Old is gold',
    color: '#8d6e63',
    words: [
      'old', 'old songs', 'retro', 'classic', 'classics', 'nostalgia', 'nostalgic', 'oldies', 'evergreen', '60s', '70s', '80s', '90s',
      'purane', 'purana', 'purani', 'puraane', 'sadabahar',
      'पुराने', 'पुराना', 'पुरानी', 'सदाबहार',
      'જૂના', 'જુના', 'જૂનું', 'જૂની', 'સદાબહાર',
    ],
    search: { hindi: ['90s hindi', 'old hindi songs'], gujarati: ['old gujarati songs', 'gujarati lok geet'], punjabi: ['old punjabi songs'], english: ['80s hits', 'classic hits'], any: ['90s hits'] },
    genres: ['Oldies', 'Ghazals', 'Classic Rock'],
  },
  travel: {
    name: 'Road trip',
    color: '#0c8599',
    words: [
      'travel', 'road trip', 'roadtrip', 'drive', 'driving', 'journey', 'long drive', 'car',
      'safar', 'musafir', 'yatra', 'gaadi', 'gadi', 'musafari', 'pravas',
      'सफ़र', 'सफर', 'मुसाफ़िर', 'मुसाफिर', 'यात्रा', 'गाड़ी',
      'સફર', 'મુસાફરી', 'યાત્રા', 'પ્રવાસ', 'ગાડી',
    ],
    search: { hindi: ['road trip hindi songs', 'long drive hindi'], gujarati: ['gujarati songs'], punjabi: ['punjabi road trip songs'], english: ['road trip songs'], any: ['road trip songs'] },
    audius: { query: 'drive', mood: 'Upbeat' },
    genres: ['Rock', 'Alternative', 'Indie Pop'],
    title: ['safar', 'musafir', 'road', 'drive', 'journey', 'safarnama', 'ilahi'],
  },
};

// Music languages. Genres are how Apple's catalog labels them.
export const LANGS = {
  hindi: { name: 'Hindi', native: 'हिन्दी', words: ['hindi', 'bollywood', 'हिंदी', 'हिन्दी', 'બોલીવુડ', 'હિન્દી', 'હિંદી'], genres: ['Bollywood', 'Indian Pop', 'Filmi', 'Ghazals', 'Sufi', 'Indian'], search: ['hindi songs', 'bollywood hits'] },
  gujarati: { name: 'Gujarati', native: 'ગુજરાતી', words: ['gujarati', 'gujrati', 'gujju', 'ગુજરાતી', 'गुजराती'], genres: ['Gujarati'], search: ['gujarati songs', 'garba', 'gujarati lok geet'] },
  english: { name: 'English', native: 'English', words: ['english', 'angrezi', 'western', 'अंग्रेज़ी', 'अंग्रेजी', 'અંગ્રેજી'], genres: ['Pop', 'Rock', 'Hip-Hop/Rap', 'Dance', 'R&B/Soul', 'Alternative', 'Electronic', 'Country', 'Singer/Songwriter'], search: ['top hits'] },
  punjabi: { name: 'Punjabi', native: 'ਪੰਜਾਬੀ', words: ['punjabi', 'panjabi', 'पंजाबी', 'પંજાબી'], genres: ['Punjabi', 'Punjabi Pop'], search: ['punjabi hits', 'punjabi songs'] },
  marathi: { name: 'Marathi', native: 'मराठी', words: ['marathi', 'मराठी', 'મરાઠી'], genres: ['Marathi'], search: ['marathi songs', 'marathi hits'] },
  tamil: { name: 'Tamil', native: 'தமிழ்', words: ['tamil', 'तमिल', 'તમિલ'], genres: ['Tamil'], search: ['tamil hits', 'tamil songs'] },
  telugu: { name: 'Telugu', native: 'తెలుగు', words: ['telugu', 'तेलुगु', 'તેલુગુ'], genres: ['Telugu'], search: ['telugu hits', 'telugu songs'] },
  bengali: { name: 'Bengali', native: 'বাংলা', words: ['bengali', 'bangla', 'बंगाली', 'બંગાળી'], genres: ['Bengali'], search: ['bengali songs', 'bangla songs'] },
  malayalam: { name: 'Malayalam', native: 'മലയാളം', words: ['malayalam', 'मलयालम'], genres: ['Malayalam'], search: ['malayalam hits'] },
  kannada: { name: 'Kannada', native: 'ಕನ್ನಡ', words: ['kannada', 'कन्नड़'], genres: ['Kannada'], search: ['kannada hits'] },
  bhojpuri: { name: 'Bhojpuri', native: 'भोजपुरी', words: ['bhojpuri', 'भोजपुरी', 'ભોજપુરી'], genres: ['Bhojpuri'], search: ['bhojpuri songs'] },
  rajasthani: { name: 'Rajasthani', native: 'राजस्थानी', words: ['rajasthani', 'राजस्थानी', 'રાજસ્થાની'], genres: ['Rajasthani'], search: ['rajasthani folk songs'] },
};

/* ---------- Reading words in any of the three languages ---------- */

// Lowercase, one spelling for each letter (nukta dots and the like dropped), no punctuation.
export function normText(s) {
  return String(s || '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[़઼​-‍]/g, '') // nukta (क़ → क, ગ઼ → ગ), zero-width joiners
    .replace(/[ँઁ]/g, 'ं') // chandrabindu → anusvara
    .replace(/ઃ/g, '') // visarga in દુઃખ
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const INDIC = /[ऀ-෿]/;
// A word from the lists is in the text: whole words, or the start of a word for
// longer words (उदासी, ઉદાસીના, romantics).
function has(text, tokens, word) {
  const w = normText(word);
  if (!w) return false;
  if (w.includes(' ')) return (' ' + text + ' ').includes(' ' + w + ' ');
  const prefix = INDIC.test(w) ? w.length >= 3 : w.length >= 5;
  return tokens.some((t) => t === w || (prefix && t.startsWith(w)));
}

// Words that only say "play something" (in English, Hindi and Gujarati).
const FILLER = new Set(
  [
    'play', 'playing', 'put', 'on', 'some', 'something', 'song', 'songs', 'music', 'track', 'tracks', 'mix', 'playlist', 'me', 'my', 'for', 'a', 'an', 'the', 'please', 'plz', 'pls', 'want', 'i', 'to', 'listen', 'hear', 'start', 'mood', 'feel', 'feeling', 'im', 'am', 'kind', 'of', 'type', 'vibes', 'vibe', 'and', 'with', 'by',
    'gaana', 'gana', 'gaane', 'gane', 'gaana', 'geet', 'geeton', 'gaano', 'chalao', 'chala', 'chalaao', 'bajao', 'baja', 'bajaao', 'sunao', 'suna', 'sunaao', 'lagao', 'laga', 'karo', 'kar', 'do', 'de', 'dena', 'mujhe', 'muje', 'kuch', 'koi', 'wala', 'wale', 'wali', 'vala', 'vale', 'ke', 'ki', 'ka', 'liye', 'hai', 'hain', 'ho', 'aur', 'sa', 'se', 'yaar',
    'geeto', 'gito', 'geet', 'vagado', 'vagaado', 'vagad', 'sambhdavo', 'sambhlavo', 'sambhalavo', 'sambhadavo', 'mane', 'kai', 'kaik', 'maate', 'mate', 'nu', 'na', 'ni', 'no', 'chhe', 'che', 'jevu', 'jeva',
    'गाना', 'गाने', 'गानें', 'गीत', 'चलाओ', 'बजाओ', 'सुनाओ', 'लगाओ', 'करो', 'दो', 'मुझे', 'कुछ', 'कोई', 'वाले', 'वाला', 'वाली', 'के', 'की', 'का', 'लिए', 'है', 'हैं', 'और', 'सा', 'संगीत', 'म्यूजिक',
    'ગીત', 'ગીતો', 'ગાયન', 'વગાડો', 'વગાડ', 'સંભળાવો', 'સંભળાવ', 'ચલાવો', 'મને', 'કંઈક', 'કંઈ', 'કોઈ', 'માટે', 'નું', 'ના', 'ની', 'નો', 'છે', 'જેવું', 'જેવા', 'સંગીત', 'મ્યુઝિક',
  ].map(normText),
);
const HINDI_HINT = /[ऀ-ॿ]/;
const GUJARATI_HINT = /[઀-૿]/;
const HINDI_WORDS = new Set(['gaana', 'gana', 'gaane', 'gane', 'chalao', 'bajao', 'sunao', 'lagao', 'mujhe', 'kuch', 'wale', 'wala', 'liye']);
const GUJARATI_WORDS = new Set(['geeto', 'gito', 'vagado', 'sambhdavo', 'sambhlavo', 'mane', 'kaik', 'maate', 'jevu']);

/**
 * A mood command, typed or spoken: "play sad songs", "udaas gaane bajao",
 * "ગરબા વગાડો", "arijit romantic", "मुझे खुश गाने सुनाओ".
 * Returns { mood, lang, extra } or null when it isn't about a mood.
 *   lang:  a language the listener asked for (or wrote in), else null
 *   extra: other words (usually an artist), searched together with the mood
 */
export function parseCommand(input) {
  const text = normText(input);
  if (!text || text.length > 120) return null;
  const tokens = text.split(' ');
  const used = new Set();
  const mark = (word) => {
    const w = normText(word);
    for (const t of tokens) if (t === w || (t.startsWith(w) && w.length >= 3)) used.add(t);
    if (w.includes(' ')) for (const p of w.split(' ')) used.add(p);
  };

  let mood = null;
  let best = 0;
  for (const [id, m] of Object.entries(MOODS)) {
    let hits = 0;
    for (const w of m.words) {
      if (has(text, tokens, w)) {
        hits += w.includes(' ') ? 2 : 1;
        mark(w);
      }
    }
    if (hits > best) {
      best = hits;
      mood = id;
    }
  }
  if (!mood) return null;

  let lang = null;
  for (const [id, l] of Object.entries(LANGS)) {
    if (l.words.some((w) => has(text, tokens, w))) {
      lang = id;
      l.words.forEach(mark);
      break;
    }
  }
  // Written in Hindi or Gujarati (script or words): music in that language.
  if (!lang && MOODS[mood].lang) lang = MOODS[mood].lang;
  if (!lang && (GUJARATI_HINT.test(text) || tokens.some((t) => GUJARATI_WORDS.has(t)))) lang = 'gujarati';
  if (!lang && (HINDI_HINT.test(text) || tokens.some((t) => HINDI_WORDS.has(t)))) lang = 'hindi';

  const extra = tokens.filter((t) => !used.has(t) && !FILLER.has(t) && t.length >= 2 && !/^\d+$/.test(t)).join(' ').slice(0, 60);
  return { mood, lang, extra };
}

// The moods a song seems to fit, from its genre and title words.
export function moodsOf(track) {
  const out = [];
  const genre = String(track?.genre || '');
  const title = normText(track?.title || '');
  const tokens = title.split(' ');
  for (const [id, m] of Object.entries(MOODS)) {
    if (m.genres?.some((g) => g.toLowerCase() === genre.toLowerCase())) out.push(id);
    else if (m.title?.some((w) => has(title, tokens, w))) out.push(id);
  }
  return out;
}

// The language of a song, from its genre or the script of its title.
export function langOf(track) {
  const genre = String(track?.genre || '').toLowerCase();
  for (const [id, l] of Object.entries(LANGS)) if (l.genres.some((g) => g.toLowerCase() === genre)) return id;
  const t = String(track?.title || '');
  if (/[઀-૿]/.test(t)) return 'gujarati';
  if (/[਀-੿]/.test(t)) return 'punjabi';
  if (/[஀-௿]/.test(t)) return 'tamil';
  if (/[ఀ-౿]/.test(t)) return 'telugu';
  if (/[ঀ-৿]/.test(t)) return 'bengali';
  if (/[ऀ-ॿ]/.test(t)) return 'hindi';
  return null;
}
