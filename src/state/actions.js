import { api } from '../lib/api.js';
import { go } from '../lib/router.js';
import { addToPlaylist, createPlaylist, library, removeFromPlaylist, toggleLike } from './library.js';
import { addToQueue, playList, playNext, youtubeIdsFor } from './player.js';
import { config, settings } from './settings.js';
import { canDownload, downloadSong, isDownloaded, removeDownload } from './downloads.js';
import { suggest, together } from './together.js';
import { askConfirm, askText, toast } from './ui.js';
import { removeUpload, renameUpload } from './uploads.js';
import { hideArtist, hideSong } from './signals.js';
import { addToPrivate, createPrivatePlaylist, vault } from './vault.js';

export async function playAlbum(id) {
  try {
    const { tracks } = await api.album(id);
    playList(tracks, 0, 'album:' + id);
  } catch (e) {
    toast(e.message);
  }
}

export async function playArtist(id) {
  try {
    const { songs } = await api.artist(id);
    playList(songs, 0, 'artist:' + id);
  } catch (e) {
    toast(e.message);
  }
}

// YouTube Mix: about 50 songs YouTube picks to follow this one (lib/ytmix.js).
// Songs on this phone, private songs and your own uploads have no YouTube video.
const canMix = (t) => config.get().youtube && !settings.get().dataSaver && !t.vault && !/^(loc|up):/.test(t.id || '');
let mixing = false;
export async function playYouTubeMix(track) {
  if (mixing) return;
  mixing = true;
  toast('Making a YouTube Mix…');
  try {
    const { ids } = await youtubeIdsFor(track);
    if (!ids?.length) throw new Error(`Couldn't find "${track.title}" on YouTube`);
    const { mixTracks, mixIdFor } = await import('../lib/ytmix.js');
    const tracks = await mixTracks(mixIdFor(ids[0]), ids[0]);
    // The song you picked keeps its own details (cover, title) at the top.
    if (tracks[0]?.videoId === ids[0] && !track.videoId) tracks[0] = { ...tracks[0], title: track.title, artist: track.artist, artwork: track.artwork || tracks[0].artwork };
    playList(tracks, 0, 'ytmix:' + ids[0]);
    toast(`YouTube Mix: ${tracks.length} songs`);
  } catch (e) {
    toast(e.message || "Couldn't make a Mix right now");
  } finally {
    mixing = false;
  }
}

// Items for the "⋯" menu on a song.
export function trackMenu(track, ctx = {}) {
  const lib = library.get();
  const liked = lib.liked.some((t) => t.id === track.id);
  return [
    { icon: 'queue', label: 'Play next', onClick: () => playNext(track) !== false && toast('Playing next') },
    { icon: 'plus', label: 'Add to queue', onClick: () => addToQueue(track) !== false && toast('Added to queue') },
    canMix(track) && { icon: 'wave', label: 'Play YouTube Mix', onClick: () => playYouTubeMix(track) },
    together.get().role === 'guest' && together.get().status === 'live' && together.get().perms.queue && { icon: 'users', label: 'Add to the room', onClick: () => suggest(track) },
    canDownload(track) &&
      (isDownloaded(track.id)
        ? { icon: 'trash', label: 'Remove download', onClick: () => removeDownload(track.id).then(() => toast('Removed from Downloads')) }
        : {
            icon: 'download',
            label: 'Download',
            onClick: () => {
              toast('Downloading…');
              downloadSong(track).then(
                () => toast(`Downloaded: “${track.title}” plays without internet`),
                (e) => toast(e.message),
              );
            },
          }),
    {
      icon: 'library',
      label: 'Add to playlist',
      sub: () => [
        {
          icon: 'plus',
          label: 'New playlist',
          onClick: () => {
            const id = createPlaylist();
            addToPlaylist(id, track);
            const name = library.get().playlists.find((p) => p.id === id)?.name;
            toast(`Added to ${name}`);
          },
        },
        ...library.get().playlists.map((p) => ({
          icon: 'music',
          label: p.name,
          onClick: () => {
            const r = addToPlaylist(p.id, track);
            toast(r === 'readonly' ? `${p.name} is shared with you to listen; its link doesn't let you add songs` : r ? `Added to ${p.name}` : `Already in ${p.name}`);
          },
        })),
      ],
    },
    {
      icon: liked ? 'heart-fill' : 'heart',
      label: liked ? 'Remove from Liked Songs' : 'Save to Liked Songs',
      onClick: () => toast(toggleLike(track) ? 'Added to Liked Songs' : 'Removed from Liked Songs'),
    },
    ctx.playlistId != null && {
      icon: 'trash',
      label: 'Remove from this playlist',
      onClick: () => removeFromPlaylist(ctx.playlistId, ctx.index),
    },
    !track.vault && {
      icon: 'star',
      label: 'Add to Private Vault',
      sub: () =>
        vault.get().open
          ? [
              {
                icon: 'plus',
                label: 'New private playlist',
                onClick: async () => {
                  const id = await createPrivatePlaylist('Private playlist');
                  await addToPrivate(id, track);
                  toast('Added to your Private Vault');
                },
              },
              ...vault.get().playlists.map((p) => ({
                icon: 'star',
                label: p.name,
                onClick: async () => toast((await addToPrivate(p.id, track)) ? `Added to ${p.name}` : `Already in ${p.name}`),
              })),
            ]
          : [{ icon: 'star', label: vault.get().exists ? 'Unlock the vault first…' : 'Set up your Private Vault…', onClick: () => go('/vault') }],
    },
    track.why?.length > 0 && { icon: 'star', label: 'Why this song?', onClick: () => import('../components/Smart.jsx').then((m) => m.openWhy(track)) },
    { divider: true },
    track.albumId && { icon: 'disc', label: 'Go to album', onClick: () => go('/album/' + track.albumId) },
    track.community && { icon: 'users', label: 'Go to library', onClick: () => go('/community/' + track.community) },
    ...(track.id?.startsWith('up:') ? uploadItems(track) : []),
    track.artistId && { icon: 'user', label: 'Go to artist', onClick: () => go('/artist/' + track.artistId) },
    { divider: true },
    // Skip unwanted songs and artists (Settings → Recommendations lists them, to undo).
    { icon: 'close', label: "Don't play this song", onClick: () => (hideSong(track), toast('Hidden: Neevora will skip this song. Undo in Settings → Recommendations')) },
    track.artist && {
      icon: 'close',
      label: `Don't play ${String(track.artist).split(/,|&| x | feat\.?/i)[0].trim()}`,
      onClick: () => toast(`Hidden: songs by ${hideArtist(track.artist)} will be skipped. Undo in Settings → Recommendations`),
    },
  ].filter(Boolean);
}

// "Your songs": rename, publish or delete a song file on this device.
function uploadItems(track) {
  const id = track.id.slice(3);
  return [
    {
      icon: 'edit',
      label: 'Rename',
      onClick: async () => {
        const title = await askText({ title: 'Rename song', label: 'Song name', value: track.title, confirm: 'Save' });
        if (title) await renameUpload(id, title);
      },
    },
    { icon: 'users', label: 'Publish to Community', onClick: () => go('/publish') },
    {
      icon: 'trash',
      label: 'Delete from this device',
      onClick: async () => {
        const ok = await askConfirm({
          title: `Delete “${track.title}”?`,
          message: 'It will be removed from this device. If you published it, it keeps playing in your community library.',
          confirm: 'Delete',
          danger: true,
        });
        if (!ok) return;
        await removeUpload(id);
        toast('Song deleted');
      },
    },
  ];
}
