// Opening a shared playlist link or QR code: add it to Your Library.
import { useEffect, useState } from 'react';
import { ErrorState, Spinner } from '../components/common.jsx';
import { redirect } from '../lib/router.js';
import { hasShared, joinPlaylist } from '../state/shared.js';
import { toast } from '../state/ui.js';

export default function Join({ id, joinKey }) {
  const [error, setError] = useState(null);
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!hasShared()) return setError('Shared playlists need the Neevora cloud.');
    if (!/^[a-f0-9]{10}$/.test(id || '')) return setError("That link isn't a Neevora shared playlist.");
    joinPlaylist(id, /^[a-f0-9]{32}$/.test(joinKey || '') ? joinKey : null).then(
      (localId) => {
        toast('Shared playlist added to Your Library');
        redirect('/playlist/' + localId);
      },
      (e) => setError(e.message),
    );
  }, [id, joinKey, n]);
  if (error) return <ErrorState message={error} retry={() => (setError(null), setN(n + 1))} />;
  return (
    <div className="page center-note">
      <Spinner size={22} /> Opening the shared playlist…
    </div>
  );
}
