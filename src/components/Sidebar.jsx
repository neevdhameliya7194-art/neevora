import Icon from './Icon.jsx';
import { Avatar, Cover, Logo } from './common.jsx';
import { useStore } from '../lib/store.js';
import GlidePill from './GlidePill.jsx';
import { go } from '../lib/router.js';
import { createPlaylist, library } from '../state/library.js';
import { profile } from '../state/profile.js';

const NAV = [
  ['', 'home', 'Home'],
  ['search', 'search', 'Search'],
  ['stats', 'chart', 'Stats'],
  ['leaderboard', 'trophy', 'Leaderboard'],
  ['radios', 'wave', 'Radio'],
  ['community', 'users', 'Community'],
  ['playlists', 'video', 'YouTube playlists'],
  ['library', 'library', 'Your Library'],
];
// Phones have room for five tabs: Stats (with the leaderboard) takes Radio's
// place, since Home already has the radios.
const MOBILE_NAV = NAV.filter(([path]) => !['playlists', 'leaderboard', 'radios'].includes(path));
// The leaderboard is a tab of the Stats page.
const tabOf = (section) => (section === 'leaderboard' ? 'stats' : section);

export function Sidebar({ section, routeId }) {
  const playlists = useStore(library, (s) => s.playlists);
  const likedCount = useStore(library, (s) => s.liked.length);
  const viewerName = useStore(profile, (p) => p.name);

  return (
    <nav className="sidebar" aria-label="Main">
      <div className="side-block side-main">
        <GlidePill sel=".side-link.active" />
        <Logo />
        {NAV.map(([path, icon, label]) => (
          <a key={label} href={'#/' + path} className={'side-link' + (section === path ? ' active' : '')}>
            <Icon name={icon} size={22} />
            {label}
          </a>
        ))}
        {viewerName && (
          <a href="#/profile" className={'side-link side-profile' + (section === 'profile' ? ' active' : '')}>
            <Avatar name={viewerName} size={22} />
            {viewerName.split(' ')[0]}
          </a>
        )}
      </div>

      <div className="side-block side-library">
        <div className="side-head">
          <span>Playlists</span>
          <button className="icon-btn" title="Create playlist" aria-label="Create playlist" onClick={() => go('/playlist/' + createPlaylist())}>
            <Icon name="plus" size={18} />
          </button>
        </div>
        <div className="side-list">
          <a href="#/liked" className={'side-item' + (section === 'liked' ? ' active' : '')}>
            <Cover gradient="linear-gradient(135deg,#8a3ffc,#ff4fbf)" icon="heart-fill" />
            <span>
              <b>Liked Songs</b>
              <small>
                {likedCount} song{likedCount === 1 ? '' : 's'}
              </small>
            </span>
          </a>
          {playlists.map((p) => (
            <a
              key={p.id}
              href={'#/playlist/' + p.id}
              className={'side-item' + (section === 'playlist' && routeId === p.id ? ' active' : '')}
            >
              <Cover tracks={p.tracks} />
              <span>
                <b>{p.name}</b>
                <small>Playlist · {p.tracks.length} songs</small>
              </span>
            </a>
          ))}
        </div>
        <a href="#/settings" className={'side-link side-settings' + (section === 'settings' ? ' active' : '')}>
          <Icon name="settings" size={20} />
          Settings
        </a>
      </div>
    </nav>
  );
}

export function MobileNav({ section }) {
  // A soft pill slides behind the active tab (see motion-pro.css).
  const at = MOBILE_NAV.findIndex(([path]) => path === tabOf(section));
  return (
    <nav className={'mobile-nav' + (at < 0 ? ' mobile-nav--none' : '')} aria-label="Main" style={{ '--i': Math.max(0, at), '--n': MOBILE_NAV.length }}>
      {MOBILE_NAV.map(([path, icon, label]) => (
        <a key={label} href={'#/' + path} className={tabOf(section) === path ? 'active' : ''}>
          <Icon name={icon} size={22} />
          <span>{label === 'Your Library' ? 'Library' : label}</span>
        </a>
      ))}
    </nav>
  );
}
