// Lyrics Meaning: what language some lyrics are in, a plain-word look at their
// themes, and (where this device can do it for free) a translation.
//
// Honest limits, shown in the app:
//   - Language: from the writing system, plus common-word lists for Hindi
//     written in English letters; the Android app also asks Google's free
//     on-device language identifier (ML Kit).
//   - Themes: found by matching word lists (English, Hindi, Gujarati, Punjabi,
//     Marathi, Tamil, Telugu). The words that matched are shown, so each theme
//     can be checked. It's a guide, not an interpretation.
//   - Translation: on the Android app, Google's free on-device translator (ML
//     Kit; the language pack downloads once, then works offline). Punjabi isn't
//     offered by it. On the website, only in browsers with a built-in
//     translator (recent Chrome on computers). Otherwise: no translation, said plainly.
// Lyrics come only from the listener (typed or pasted) or from lyrics Neevora
// already shows for the song. Nothing is fetched from lyrics websites here.
import { Translate } from '../lib/nativeAudio.js';
import { settings } from './settings.js';

export const LANGS = {
  en: 'English',
  hi: 'Hindi',
  'hi-Latn': 'Hindi (in English letters)',
  gu: 'Gujarati',
  pa: 'Punjabi',
  mr: 'Marathi',
  ta: 'Tamil',
  te: 'Telugu',
};

const SCRIPTS = [
  [/[઀-૿]/g, 'gu'],
  [/[਀-੿]/g, 'pa'],
  [/[஀-௿]/g, 'ta'],
  [/[ఀ-౿]/g, 'te'],
  [/[ऀ-ॿ]/g, 'deva'],
];
// Words that tell Marathi from Hindi (both use Devanagari).
const MARATHI = /(आहे|नाही|आहेस|मला|तुला|माझ्या|माझा|माझी|तुझा|तुझी|तुझ्या|आणि|काय|होतं|झाले|ळ)/g;
const HINDI_DEVA = /(है|हैं|नहीं|मेरा|मेरी|तेरा|तेरी|और|क्या|था|थी|हूँ|हूं)/g;
// Common Hindi/Urdu words in English letters.
const HINGLISH = /\b(hai|hain|nahi|nahin|mera|meri|mere|tera|teri|tere|tum|tumhe|tujhe|mujhe|main|mai|hum|dil|pyaar|pyar|ishq|yaar|kya|kyun|jaana|jaan|saath|aankhen|raat|zindagi|sajna|sanam|mahi|ve|kuch|bhi|aur|ki|ka|ke|ko|se|na|tu)\b/gi;

// -> { lang, name, how }  how: 'script' | 'words' | 'device'
export async function detectLanguage(text) {
  const t = String(text || '');
  const counts = SCRIPTS.map(([re, id]) => [id, (t.match(re) || []).length]).sort((a, b) => b[1] - a[1]);
  if (counts[0][1] > 10) {
    let id = counts[0][0];
    if (id === 'deva') id = (t.match(MARATHI) || []).length > (t.match(HINDI_DEVA) || []).length ? 'mr' : 'hi';
    return { lang: id, name: LANGS[id], how: 'script' };
  }
  const words = t.split(/\s+/).filter(Boolean).length;
  const hinglish = (t.match(HINGLISH) || []).length;
  if (words >= 6 && hinglish / words > 0.18) return { lang: 'hi-Latn', name: LANGS['hi-Latn'], how: 'words' };
  if (Translate?.identify) {
    try {
      const r = await Translate.identify({ text: t.slice(0, 2000) });
      if (r.lang && r.lang !== 'und') return { lang: r.lang, name: LANGS[r.lang] || r.lang, how: 'device', confidence: r.confidence };
    } catch {
      /* fall through */
    }
  }
  if ('LanguageDetector' in self) {
    try {
      const d = await self.LanguageDetector.create();
      const [best] = await d.detect(t.slice(0, 2000));
      if (best && best.confidence > 0.5) return { lang: best.detectedLanguage, name: LANGS[best.detectedLanguage] || best.detectedLanguage, how: 'device', confidence: best.confidence };
    } catch {
      /* not available */
    }
  }
  return /[a-z]/i.test(t) ? { lang: 'en', name: 'English', how: 'script' } : { lang: 'und', name: 'Unknown', how: 'script' };
}

/* ---------- Themes (word lists; the matched words are shown) ---------- */

const THEMES = {
  love: { name: 'Love', words: ['love', 'lover', 'heart', 'kiss', 'darling', 'baby', 'pyaar', 'pyar', 'ishq', 'mohabbat', 'dil', 'sanam', 'jaan', 'sajna', 'mahi', 'prem', 'प्यार', 'इश्क', 'मोहब्बत', 'दिल', 'प्रेम', 'सनम', 'પ્રેમ', 'પ્યાર', 'દિલ', 'હૃદય', 'ਪਿਆਰ', 'ਦਿਲ', 'ਇਸ਼ਕ', 'प्रेम', 'काळीज', 'காதல்', 'இதயம்', 'ప్రేమ', 'హృదయం'] },
  longing: { name: 'Longing and heartbreak', words: ['miss', 'missing', 'gone', 'goodbye', 'tears', 'cry', 'alone', 'lonely', 'broken', 'yaad', 'judai', 'dard', 'tanha', 'tanhai', 'bewafa', 'alvida', 'aansu', 'याद', 'जुदाई', 'दर्द', 'तन्हा', 'आँसू', 'आंसू', 'अलविदा', 'યાદ', 'દર્દ', 'આંસુ', 'એકલું', 'ਯਾਦ', 'ਦਰਦ', 'ਹੰਝੂ', 'आठवण', 'अश्रू', 'கண்ணீர்', 'பிரிவு', 'కన్నీరు', 'విరహం'] },
  devotion: { name: 'Devotion and faith', words: ['god', 'lord', 'pray', 'prayer', 'faith', 'soul', 'bhagwan', 'prabhu', 'ram', 'krishna', 'shiv', 'shiva', 'mata', 'maa', 'rab', 'allah', 'waheguru', 'bhakti', 'भगवान', 'प्रभु', 'राम', 'कृष्ण', 'शिव', 'माता', 'भक्ति', 'ईश्वर', 'ભગવાન', 'પ્રભુ', 'કૃષ્ણ', 'માતાજી', 'ਵਾਹਿਗੁਰੂ', 'ਰੱਬ', 'देवा', 'विठ्ठल', 'கடவுள்', 'இறைவன்', 'దేవుడు', 'భక్తి'] },
  joy: { name: 'Joy and celebration', words: ['dance', 'party', 'happy', 'celebrate', 'tonight', 'fun', 'smile', 'naach', 'nach', 'khushi', 'masti', 'jashn', 'nachle', 'नाच', 'खुशी', 'मस्ती', 'जश्न', 'ગરબા', 'નાચ', 'ખુશી', 'મજા', 'ਨੱਚ', 'ਖੁਸ਼ੀ', 'ਭੰਗੜਾ', 'आनंद', 'नाच', 'மகிழ்ச்சி', 'ஆடு', 'ఆనందం', 'ఆట'] },
  hope: { name: 'Hope and strength', words: ['rise', 'dream', 'fight', 'strong', 'never give up', 'believe', 'fly', 'sapna', 'sapne', 'hausla', 'himmat', 'jeet', 'udaan', 'सपना', 'सपने', 'हौसला', 'हिम्मत', 'जीत', 'उड़ान', 'સપનું', 'હિંમત', 'જીત', 'ਸੁਪਨਾ', 'ਹੌਸਲਾ', 'स्वप्न', 'जिद्द', 'கனவு', 'நம்பிக்கை', 'కల', 'ఆశ'] },
  nature: { name: 'Nature and seasons', words: ['rain', 'sky', 'moon', 'sun', 'sea', 'river', 'wind', 'flower', 'baarish', 'barsaat', 'sawan', 'chand', 'chaand', 'aasman', 'hawa', 'phool', 'बारिश', 'सावन', 'चाँद', 'चांद', 'आसमान', 'हवा', 'फूल', 'વરસાદ', 'ચાંદ', 'આકાશ', 'ફૂલ', 'ਮੀਂਹ', 'ਚੰਨ', 'पाऊस', 'चंद्र', 'மழை', 'நிலா', 'வானம்', 'వర్షం', 'చంద్రుడు'] },
  home: { name: 'Home and nostalgia', words: ['home', 'mother', 'childhood', 'old days', 'memories', 'village', 'ghar', 'maa', 'bachpan', 'gaon', 'watan', 'desh', 'घर', 'माँ', 'बचपन', 'गाँव', 'वतन', 'देश', 'ઘર', 'મા', 'બાળપણ', 'ગામ', 'ਘਰ', 'ਮਾਂ', 'ਪਿੰਡ', 'आई', 'गाव', 'வீடு', 'அம்மா', 'ఇల్లు', 'అమ్మ'] },
  friendship: { name: 'Friendship', words: ['friend', 'friends', 'brother', 'together', 'yaar', 'yaari', 'dost', 'dosti', 'bhai', 'यार', 'यारी', 'दोस्त', 'दोस्ती', 'भाई', 'મિત્ર', 'દોસ્ત', 'ભાઈબંધ', 'ਯਾਰ', 'ਯਾਰੀ', 'मित्र', 'நண்பன்', 'நட்பு', 'స్నేహం', 'స్నేహితుడు'] },
  night: { name: 'Night and dreams', words: ['night', 'midnight', 'stars', 'sleep', 'dreams', 'raat', 'taare', 'neend', 'khwab', 'raatein', 'रात', 'तारे', 'नींद', 'ख्वाब', 'ख़्वाब', 'રાત', 'તારલા', 'ઊંઘ', 'ਰਾਤ', 'ਤਾਰੇ', 'रात्र', 'झोप', 'இரவு', 'தூக்கம்', 'రాత్రి', 'నిద్ర'] },
  travel: { name: 'Journeys and freedom', words: ['road', 'drive', 'journey', 'fly', 'free', 'freedom', 'safar', 'raasta', 'rasta', 'manzil', 'musafir', 'azaad', 'सफ़र', 'सफर', 'रास्ता', 'मंज़िल', 'मुसाफ़िर', 'आज़ाद', 'સફર', 'રસ્તો', 'મંજિલ', 'ਸਫ਼ਰ', 'ਰਾਹ', 'प्रवास', 'वाट', 'பயணம்', 'பாதை', 'ప్రయాణం', 'దారి'] },
};

const escape = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const isLatin = (w) => /^[a-z ]+$/i.test(w);
// Latin words: whole words. Other scripts: the word must start a word (so
// "प्रेम" finds "प्रेमात" but not the middle of another word); very short words
// must be whole words.
const START = '(?<![\\p{L}\\p{M}])';
const END = '(?![\\p{L}\\p{M}])';
const THEME_RE = Object.fromEntries(
  Object.entries(THEMES).map(([id, th]) => {
    const latin = th.words.filter(isLatin).map(escape);
    const other = th.words.filter((w) => !isLatin(w));
    const long = other.filter((w) => [...w].length > 2).map(escape);
    const short = other.filter((w) => [...w].length <= 2).map(escape);
    const parts = [latin.length && `\\b(?:${latin.join('|')})\\b`, long.length && `${START}(?:${long.join('|')})`, short.length && `${START}(?:${short.join('|')})${END}`].filter(Boolean);
    return [id, new RegExp(parts.join('|'), 'giu')];
  }),
);

// -> [{ id, name, count, words: [...] }] strongest first (short texts: 1 match is
// enough; longer ones need 2, so a passing word doesn't make a theme)
export function themesOf(...texts) {
  const text = texts.filter(Boolean).join('\n');
  const need = text.length > 400 ? 2 : 1;
  const out = [];
  for (const [id, re] of Object.entries(THEME_RE)) {
    const hits = (text.match(re) || []).map((w) => w.toLowerCase());
    if (hits.length < need) continue;
    out.push({ id, name: THEMES[id].name, count: hits.length, words: [...new Set(hits)].slice(0, 6) });
  }
  return out.sort((a, b) => b.count - a.count).slice(0, 4);
}

/* ---------- Translation (free, on this device) ---------- */

export const translator = () => (Translate?.translate ? 'device' : 'Translator' in self ? 'browser' : null);

// Google's on-device translator has no Punjabi; Hindi in English letters needs Hindi script first.
export const canTranslate = (lang) => Boolean(translator()) && ['hi', 'gu', 'mr', 'ta', 'te', 'en'].includes(lang);

export async function translate(text, from, to = 'en') {
  const t = String(text || '').slice(0, 6000);
  if (!t.trim() || from === to) return t;
  if (Translate?.translate) {
    try {
      return (await Translate.translate({ text: t, from, to, wifiOnly: Boolean(settings.get().wifiOnly) })).text;
    } catch (e) {
      const code = e?.code || e?.data?.code;
      if (code === 'unsupported') throw new Error(`${LANGS[from] || from} can't be translated on this device yet.`);
      throw new Error(settings.get().wifiOnly ? 'The translation pack downloads once over Wi-Fi (Wi-Fi only is on). Try again on Wi-Fi.' : "Couldn't translate right now. The first time, the language pack needs the internet to download.");
    }
  }
  if ('Translator' in self) {
    const ok = await self.Translator.availability({ sourceLanguage: from, targetLanguage: to }).catch(() => 'unavailable');
    if (ok === 'unavailable') throw new Error(`This browser can't translate ${LANGS[from] || from}.`);
    const tr = await self.Translator.create({ sourceLanguage: from, targetLanguage: to });
    return tr.translate(t);
  }
  throw new Error('Translation needs the Neevora Android app (or a browser with a built-in translator).');
}

// Original and translated text side by side, line by line.
export const pairLines = (a, b) => {
  const x = String(a || '').split('\n');
  const y = String(b || '').split('\n');
  return x.map((line, i) => ({ original: line, translated: y[i] ?? '' }));
};
