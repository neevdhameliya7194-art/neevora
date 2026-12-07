# Contributing to Neevora

Thanks for helping. Bug reports, ideas and pull requests are all welcome.

## Report a bug or suggest an idea

Open an [issue](https://github.com/neevdhameliya7194-art/neevora/issues). For a bug, say:

- where it happened (Android app or website, and which version: Settings shows it);
- what you did, what you expected, and what happened instead;
- a screenshot, if you have one.

You can also send feedback from inside the app: **Settings → Feedback**.

## Set it up

You need [Node.js](https://nodejs.org) 22.9 or newer and git.

```bash
git clone https://github.com/neevdhameliya7194-art/neevora.git
cd neevora
npm install
npm run dev
```

Open http://localhost:5173. Songs play as 30-second previews until you add a free YouTube key to `.env` (see the README).

To work on the cloud helper (the Cloudflare Worker) on your computer:

```bash
cd worker
npm install
npm run dev
```

This runs the cloud helper at http://127.0.0.1:8799 (run `npm run site` first to serve the website there too). It runs with `--local`, which keeps everything on your computer: it never touches the live database.

## Where things are

| Folder | What's in it |
| --- | --- |
| `src/` | The app and website (React): `pages/`, `components/`, `state/` (player, library, stats) |
| `core/` | Code shared by the app, the PC server and the Worker: catalog, lyrics, moods, podcasts |
| `worker/` | The cloud helper: Cloudflare Worker, D1 schema (`schema.sql`), tests |
| `server/` | The local Node server behind `npm run dev` |
| `android/` | The Android app (Capacitor), including background playback and reminders |
| `scripts/` | Build, release and helper scripts |

## Before you open a pull request

1. Keep it focused: one fix or feature per pull request.
2. Check that it builds: `npm run build`.
3. Run the Worker tests: `node worker/test/sync.test.mjs`.
4. Try your change in the browser, on a phone-sized window and a wide one.
5. Say in the description what changed and how you tested it. Add a screenshot for anything visible.

## Ground rules

- **Free only.** Neevora runs on free plans. Don't add anything that needs a paid service or a paid API.
- **No secrets in the code.** API keys go in `.env` (never committed) or in Worker secrets. The Android app must not contain any key.
- **Play music only through official sources:** Apple previews, Audius, and YouTube's official embedded player. No downloading or ripping audio, no ways around YouTube's rules, and no scraped lyrics.
- **Respect listeners' privacy.** Don't add tracking, and don't send personal data anywhere new.
- **Keep it light.** Neevora runs on low-end phones; check that new effects respect the **Light** visual-effects mode.

## License

By contributing, you agree that your contribution is released under the [MIT license](LICENSE).
