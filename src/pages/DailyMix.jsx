// Daily mixes (state/dailymix.js): the shelf on Home and each mix's page (#/daily/<n>).
import '../mixes.css';
import { useEffect } from 'react';
import Icon from '../components/Icon.jsx';
import TrackList from '../components/TrackList.jsx';
import { ActionRow, Hero } from '../components/Hero.jsx';
import { Card, Shelf } from '../components/Card.jsx';
import { Empty } from '../components/common.jsx';
import { useStore } from '../lib/store.js';
import { go } from '../lib/router.js';
import { dailyMixes, ensureDailyMixes } from '../state/dailymix.js';
import { addToPlaylist, createPlaylist } from '../state/library.js';
import { playList, playShuffled } from '../state/player.js';
import { toast } from '../state/ui.js';
import { isHidden, signals } from '../state/signals.js';

// Songs hidden after today's mix was made drop out straight away.
const useVisible = (tracks) => {
  useStore(signals, (s) => s.hidden);
  return (tracks || []).filter((t) => !t.vault && !isHidden(t));
};

// The mix's cover: its main artist's artwork with a coloured band and the mix's name.
export function DailyMixCover({ mix, big = false }) {
  return (
    <div className={'daily-cover' + (big ? ' daily-cover--big' : '')} style={{ '--mix': mix.color }}>
      {mix.art ? <img src={mix.art} alt="" loading="lazy" /> : <span className="daily-cover-empty" />}
      <span className="daily-cover-band">
        <img className="daily-cover-logo" src="/logo.png" alt="" />
        <b>{mix.forgotten ? 'Forgotten favourites' : `Daily Mix ${mix.n}`}</b>
      </span>
    </div>
  );
}

const subtitle = (m) => m.artists.slice(0, 3).join(', ');

export function DailyMixShelf() {
  const mixes = useStore(dailyMixes, (s) => s.mixes);
  useStore(signals, (s) => s.hidden);
  useEffect(() => {
    ensureDailyMixes();
  }, []);
  if (!mixes.length) return null;
  return (
    <Shelf title="Your daily mixes">
      {mixes.map((m) => (
        <Card key={m.n} to={'/daily/' + m.n} cover={<DailyMixCover mix={m} />} title={m.title} subtitle={subtitle(m)} onPlay={() => playList(m.tracks.filter((t) => !isHidden(t)), 0, 'daily:' + m.n)} />
      ))}
    </Shelf>
  );
}

export default function DailyMix({ n }) {
  const mix = useStore(dailyMixes, (s) => s.mixes.find((m) => m.n === Number(n)) || null);
  const tracks = useVisible(mix?.tracks);
  useEffect(() => {
    ensureDailyMixes();
  }, []);
  if (!mix) {
    return (
      <div className="page">
        <Empty icon="wave" title="This mix isn't here today">
          Daily mixes are made each morning from what you play. Listen to a few more songs and they'll appear on Home.
        </Empty>
      </div>
    );
  }
  const source = 'daily:' + mix.n;
  const save = () => {
    const name = `${mix.title} · ${new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`;
    const id = createPlaylist(name);
    for (const t of tracks) addToPlaylist(id, t);
    toast(`Saved "${name}" to Your Library`);
    go('/playlist/' + id);
  };
  return (
    <div className="page">
      <Hero
        art={<DailyMixCover mix={mix} big />}
        kind={mix.forgotten ? 'Made for you · songs you used to play' : 'Daily mix · made for you today'}
        title={mix.title}
        meta={
          <span>
            {subtitle(mix)}
            {mix.artists.length > 3 ? ' and more' : ''} · {tracks.length} songs{mix.fresh ? '' : mix.triedAt ? ' · new songs are added once you’re online' : ' · adding new songs…'}
          </span>
        }
      />
      <ActionRow source={source} onPlay={() => playList(tracks, 0, source)} onShuffle={() => playShuffled(tracks, source)}>
        <button className="btn" onClick={save}>
          <Icon name="plus" size={16} /> Save as playlist
        </button>
      </ActionRow>
      <p className="muted small daily-note">A new mix every day, from the songs you play and like, with new songs from the same artists and similar ones.</p>
      <TrackList tracks={tracks} source={source} />
    </div>
  );
}
