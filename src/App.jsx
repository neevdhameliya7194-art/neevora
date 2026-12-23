import { Suspense, lazy, useEffect, useRef } from 'react';
import Icon from './components/Icon.jsx';
import { Logo } from './components/common.jsx';
import { MobileNav, Sidebar } from './components/Sidebar.jsx';
import PlayerBar from './components/PlayerBar.jsx';
import NowPlaying from './components/NowPlaying.jsx';
import Ambient from './components/Ambient.jsx';
import { ContextMenu, Toasts } from './components/Overlays.jsx';
import Home from './pages/Home.jsx';
import Search from './pages/Search.jsx';
import Album from './pages/Album.jsx';
import Artist from './pages/Artist.jsx';
import Settings from './pages/Settings.jsx';
import { Library, Liked, Playlist } from './pages/Library.jsx';
import { Community, CommunityLibrary, Publish } from './pages/Community.jsx';
import Dialog from './components/Dialog.jsx';
import { useHash, parseHash } from './lib/router.js';
import { useStore } from './lib/store.js';
import { api } from './lib/api.js';
import { config } from './state/settings.js';
import { player, togglePlay, warmUpYouTube } from './state/player.js';
import { closeSheet, exitFullscreen, toggleFullscreen, ui } from './state/ui.js';
import { settings } from './state/settings.js';
import SongPopup from './components/SongPopup.jsx';
import Welcome from './components/Welcome.jsx';
import Intro from './components/Intro.jsx';
import WhatsNew from './components/WhatsNew.jsx';
import { askForAppNotifications } from './state/updates.js';
import UpdateBanner from './components/UpdateBanner.jsx';
import Profile from './pages/Profile.jsx';
import { Mix, Radio, Radios } from './pages/Radio.jsx';
import { YouTubePlaylist, YouTubePlaylists } from './pages/YouTube.jsx';
import { MoodPage, RegionalPage } from './pages/Moods.jsx';
import Focus from './pages/Focus.jsx';
import PhoneMusic from './pages/PhoneMusic.jsx';
import Join from './pages/Join.jsx';
import OfflineBanner from './components/OfflineBanner.jsx';
import { forgetIfMissing, profile } from './state/profile.js';
import { viewersApi } from './lib/api.js';
import { Avatar, PageSkeleton } from './components/common.jsx';
import { Journeys, JourneyPage, MemoryLane } from './pages/Discover.jsx';
const Recap = lazy(() => import('./pages/Recap.jsx'));
const Stats = lazy(() => import('./pages/Stats.jsx'));
const Game = lazy(() => import('./pages/Game.jsx'));
const DailyMix = lazy(() => import('./pages/DailyMix.jsx'));
const SmartPlaylist = lazy(() => import('./pages/SmartPlaylist.jsx'));
const WrappedPrompt = lazy(() => import('./components/WrappedPrompt.jsx'));
const extras = () => import('./pages/Extras.jsx');
const Downloads = lazy(() => extras().then((m) => ({ default: m.Downloads })));
const Alarm = lazy(() => extras().then((m) => ({ default: m.Alarm })));
const Together = lazy(() => import('./pages/Together.jsx'));
// Podcasts & talks: the browse page and one show (pages/Podcasts.jsx).
const podcastPages = () => import('./pages/Podcasts.jsx');
const Podcasts = lazy(() => podcastPages().then((m) => ({ default: m.Podcasts })));
const PodcastPage = lazy(() => podcastPages().then((m) => ({ default: m.PodcastPage })));
// Opened now and then: loaded on first use, so Neevora starts faster.
const personal = () => import('./pages/Personal.jsx');
const Capsules = lazy(() => personal().then((m) => ({ default: m.Capsules })));
const CapsulePage = lazy(() => personal().then((m) => ({ default: m.CapsulePage })));
const NewCapsule = lazy(() => personal().then((m) => ({ default: m.NewCapsule })));
const Vault = lazy(() => personal().then((m) => ({ default: m.Vault })));
const VaultPlaylist = lazy(() => personal().then((m) => ({ default: m.VaultPlaylist })));
const Meaning = lazy(() => personal().then((m) => ({ default: m.Meaning })));
import { DataSaver, WhySheet } from './components/Smart.jsx';
import { seedFrom } from './state/history.js';
import { scheduleAll } from './state/capsules.js';
import './state/flow.js'; // Neevora Flow keeps its queue going
import './state/queueDoctor.js'; // tidies queues Neevora makes (when on)
import './neevora2.css';

function Page({ parts, query }) {
  const [section, id] = parts;
  switch (section) {
    case undefined:
      return <Home />;
    case 'search':
      return <Search routeQ={query.get('q') || ''} />;
    case 'album':
      return <Album key={id} id={id} />;
    case 'artist':
      return <Artist key={id} id={id} />;
    case 'library':
      return <Library />;
    case 'liked':
      return <Liked />;
    case 'playlist':
      return <Playlist key={id} id={id} />;
    case 'settings':
      return <Settings />;
    case 'profile':
      return <Profile />;
    case 'radios':
      return <Radios />;
    case 'radio':
      return <Radio key={id} name={id} artistId={query.get('artist')} />;
    case 'mix':
      return <Mix key={id} mixKey={id} />;
    case 'community':
      return id ? <CommunityLibrary key={id} id={id} /> : <Community />;
    case 'publish':
      return <Publish />;
    case 'playlists':
      return <YouTubePlaylists />;
    case 'ytplaylist':
      return <YouTubePlaylist key={id} id={id} />;
    case 'mood':
      return <MoodPage key={id + location.hash} moodId={id} query={query} />;
    case 'regional':
      return <RegionalPage key={id} lang={id} />;
    case 'focus':
      return <Focus />;
    case 'phone':
      return <PhoneMusic />;
    case 'join':
      return <Join key={id} id={id} joinKey={parts[2]} />;
    case 'journeys':
      return <Journeys />;
    case 'journey':
      return <JourneyPage key={id} id={id} />;
    case 'memory':
      return <MemoryLane />;
    case 'capsules':
      return id === 'new' ? <NewCapsule /> : <Capsules />;
    case 'capsule':
      return <CapsulePage key={id} id={id} />;
    case 'vault':
      return id ? <VaultPlaylist key={id} id={id} /> : <Vault />;
    case 'meaning':
      return <Meaning />;
    case 'recap':
      return <Recap />;
    case 'stats':
      return <Stats tab="me" />;
    case 'leaderboard':
      return <Stats tab="board" />;
    case 'game':
      return <Game />;
    case 'daily':
      return <DailyMix key={id || ''} n={id} />;
    case 'smart':
      return <SmartPlaylist key={id || ''} id={id} />;
    case 'downloads':
      return <Downloads />;
    case 'alarm':
      return <Alarm />;
    case 'podcasts':
      return <Podcasts q={query.get('q') || ''} />;
    case 'podcast':
      return <PodcastPage key={id} id={id} feed={query.get('feed') || ''} />;
    case 'together':
      return <Together key={id || ''} code={id} />;
    case 'data':
      return <DataSaver />;
    default:
      return <Home />;
  }
}

function TopBar() {
  const youtube = useStore(config, (s) => s.youtube);
  const loaded = useStore(config, (s) => s.loaded);
  const dataSaver = useStore(settings, (s) => s.dataSaver);
  const full = youtube && !dataSaver;
  return (
    <div className="topbar">
      <div className="topbar-nav">
        <button className="round-btn" aria-label="Go back" onClick={() => history.back()}>
          <Icon name="chevron-left" size={20} />
        </button>
        <button className="round-btn" aria-label="Go forward" onClick={() => history.forward()}>
          <Icon name="chevron-right" size={20} />
        </button>
      </div>
      <div className="topbar-logo">
        <Logo />
      </div>
      {loaded && (
        <a className={'mode-pill' + (full ? ' on' : '')} href="#/settings" title="Playback mode">
          <span className="dot" />
          {full ? 'Full songs' : dataSaver ? 'Data saver' : 'Preview mode'}
        </a>
      )}
      <a className="round-btn" href="#/settings" aria-label="Change background" title="Change background">
        <Icon name="image" size={18} />
      </a>
      <a className="round-btn topbar-settings" href="#/settings" aria-label="Settings">
        <Icon name="settings" size={18} />
      </a>
      <ProfileButton />
    </div>
  );
}

function ProfileButton() {
  const name = useStore(profile, (p) => p.name);
  if (!name) return null;
  return (
    <a className="profile-btn" href="#/profile" aria-label={`Your profile, ${name}`} title="Your profile">
      <Avatar name={name} size={34} />
    </a>
  );
}

export default function App() {
  const hash = useHash();
  const { parts, query } = parseHash(hash);
  const main = useRef(null);
  const section = parts[0] || '';
  const npCollapsed = useStore(ui, (s) => s.npCollapsed);
  const npFull = useStore(ui, (s) => s.npFull);

  useEffect(() => {
    api
      .config()
      .then((c) => {
        config.set({ ...c, loaded: true });
        warmUpYouTube();
      })
      .catch(() => config.set({ loaded: true }));
  }, []);

  // New page: scroll to top and close the full-screen player on phones.
  useEffect(() => {
    main.current?.scrollTo(0, 0);
    if (ui.get().npFull) exitFullscreen(); // e.g. tapped an artist name in full screen
    else closeSheet();
  }, [hash.split('?')[0]]); // eslint-disable-line react-hooks/exhaustive-deps

  // Scrolled down: the top bar gets a solid header, so page text can't show through it.
  useEffect(() => {
    const el = main.current;
    const look = () => el.toggleAttribute('data-scrolled', el.scrollTop > 12);
    el.addEventListener('scroll', look, { passive: true });
    return () => el.removeEventListener('scroll', look);
  }, []);

  // Keyboard: Space = play/pause, F = full screen on/off, Esc = leave full screen.
  useEffect(() => {
    const onKey = (e) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = e.target.tagName;
      const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(tag) || e.target.isContentEditable;
      if (e.key === 'Escape' && ui.get().npFull) return exitFullscreen();
      if (typing) return;
      if (e.code === 'KeyF' && player.get().index >= 0) {
        e.preventDefault();
        return toggleFullscreen();
      }
      if (e.code !== 'Space' || tag === 'BUTTON') return;
      e.preventDefault();
      togglePlay();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Returning viewer: say hello to the server (updates "last seen" on the
  // sheet) and ask again if their profile no longer exists there.
  // Everyone signs in (Google or email); the account brings its profile.
  const viewerId = useStore(profile, (p) => (p.account ? p.id : null));
  useEffect(() => {
    // Plays already saved with the profile seed Memory Lane once (real history only).
    if (viewerId) viewersApi.get(viewerId).then((p) => seedFrom(p?.history)).catch(forgetIfMissing);
    if (viewerId) import('./state/account.js').then((a) => a.refreshAccount());
    // Neevora Anywhere: bring this device in step with the listener's others.
    if (viewerId) import('./state/sync.js').then((s) => s.startSync());
    if (viewerId) scheduleAll();
    // New release alerts: checks now and then for new music from artists you love.
    if (viewerId) import('./state/releases.js').then((m) => m.startReleaseWatch?.());
    // Android: once there's a profile, ask (once) to allow update notifications.
    if (viewerId) setTimeout(askForAppNotifications, 2500);
  }, [viewerId]);

  return (
    <>
    <Ambient />
    <div
      className={'app' + (npCollapsed && !npFull ? ' np-collapsed' : '') + (npFull ? ' is-fullscreen' : '')}
      inert={!viewerId}
      aria-hidden={!viewerId || undefined}
    >
      <Sidebar section={section} routeId={parts[1]} />
      <main className="main" ref={main}>
        <TopBar />
        <OfflineBanner />
        <div className="route" key={hash.split('?')[0]}>
          <Suspense fallback={<PageSkeleton />}>
            <Page parts={parts} query={query} />
          </Suspense>
        </div>
      </main>
      <NowPlaying />
      <PlayerBar />
      <MobileNav section={section} />
      <ContextMenu />
      <Toasts />
      <SongPopup />
    </div>
    <Dialog />
    <WhySheet />
    {!viewerId && <Welcome />}
    <UpdateBanner />
    <WhatsNew />
    <Suspense fallback={null}>
      <WrappedPrompt ready={Boolean(viewerId)} />
    </Suspense>
    <Intro />
    </>
  );
}
