// The Android app's download (/app/Neevora.apk). Cloudflare's free plan serves
// files up to 25 MB, so a bigger APK is stored as parts (public/app/
// Neevora.apk.part0, .part1 … listed in Neevora.apk.parts.json, written by
// `npm run release`) and sent here as one file, part after part.
export async function apkDownload(req, env) {
  const base = new URL(req.url);
  const at = (path) => env.ASSETS.fetch(new Request(new URL(path, base)));
  const listRes = await at('/app/Neevora.apk.parts.json');
  if (!listRes.ok) return new Response('Not found', { status: 404 });
  const { parts, size } = await listRes.json();
  const headers = {
    'Content-Type': 'application/vnd.android.package-archive',
    'Content-Length': String(size),
    'Content-Disposition': 'attachment; filename="Neevora.apk"',
    'Cache-Control': 'public, max-age=300',
  };
  if (req.method === 'HEAD') return new Response(null, { headers });
  const { readable, writable } = new FixedLengthStream(size);
  (async () => {
    try {
      for (const name of parts) {
        const r = await at('/app/' + name);
        if (!r.ok || !r.body) throw new Error('Missing part ' + name);
        await r.body.pipeTo(writable, { preventClose: true });
      }
      await writable.close();
    } catch (e) {
      await writable.abort(e).catch(() => {});
    }
  })();
  return new Response(readable, { headers });
}
