// YouTube Mixes ("Mix – <song>" lists, ids starting with RD).
//
// YouTube makes a Mix on the fly for each song, and its data service doesn't
// list Mixes, so a Mix's songs are read from YouTube's own embedded player:
// a tiny, silent, hidden player is given the Mix and asked for its list of
// videos (about 50). Neevora's server then fills in each video's title,
// channel, cover and length (one cheap request), and the Mix plays like any
// YouTube playlist in Neevora.
//
// Any song can start a Mix: the Mix for a video is simply "RD" + its id.
import { api } from './api.js';
import { loadYouTubeApi } from '../state/player.js';

export const isMixId = (id) => /^RD[\w-]{2,}$/.test(id || '');
export const mixIdFor = (videoId) => 'RD' + videoId;

// "https://youtu.be/abc123def45?si=…", "…watch?v=abc123def45", "/shorts/…", or the bare id
export function videoIdFrom(text) {
  const t = String(text || '').trim();
  const m =
    /[?&]v=([\w-]{11})/.exec(t) ||
    /youtu\.be\/([\w-]{11})/.exec(t) ||
    /youtube\.com\/(?:shorts|live|embed)\/([\w-]{11})/.exec(t) ||
    /^([\w-]{11})$/.exec(t);
  return m ? m[1] : null;
}

// The video ids in a Mix, read from a hidden YouTube player.
export async function mixVideoIds(listId, timeoutMs = 15000) {
  await loadYouTubeApi();
  const box = document.createElement('div');
  box.setAttribute('aria-hidden', 'true');
  box.style.cssText = 'position:fixed;left:-10px;top:-10px;width:2px;height:2px;opacity:0;pointer-events:none;overflow:hidden';
  const host = document.createElement('div');
  box.appendChild(host);
  document.body.appendChild(box);
  let probe = null;
  try {
    return await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("YouTube didn't send this Mix. Try again in a moment.")), timeoutMs);
      probe = new window.YT.Player(host, {
        width: 2,
        height: 2,
        playerVars: { listType: 'playlist', list: listId, autoplay: 0, mute: 1, playsinline: 1, origin: location.origin },
        events: {
          onReady: (e) => {
            let tries = 0;
            const look = () => {
              const ids = e.target.getPlaylist?.() || [];
              if (ids.length || ++tries > 24) {
                clearTimeout(timer);
                if (ids.length) resolve(ids);
                else reject(new Error("This Mix couldn't be opened. It may not be available outside YouTube."));
              } else setTimeout(look, 400);
            };
            look();
          },
          onError: () => {
            clearTimeout(timer);
            reject(new Error("This Mix couldn't be opened. It may not be available outside YouTube."));
          },
        },
      });
    });
  } finally {
    try {
      probe?.destroy?.();
    } catch {
      /* already gone */
    }
    box.remove();
  }
}

// The Mix's songs, ready to play. `seed`: the video the Mix was made from (it plays first).
export async function mixTracks(listId, seed = null) {
  let ids = await mixVideoIds(listId);
  if (seed) ids = [seed, ...ids.filter((v) => v !== seed)];
  const { tracks } = await api.ytVideos(ids.slice(0, 50));
  if (!tracks?.length) throw new Error("None of this Mix's songs can be played outside YouTube");
  return tracks.map((t) => ({ ...t, album: 'YouTube Mix' }));
}
