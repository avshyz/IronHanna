# IronHanna

Mobile-first workout companion for the Fundamentals Hypertrophy Program (Full Body, Upper/Lower, Body Part Split — 8 weeks each). Data lives in `localStorage` on the device.

```bash
npm install
npm run dev          # app on http://localhost:5173
npm run storybook    # components, charts and full screens on http://localhost:6006
npm run build        # production build to dist/
```

## Deploy to GitHub Pages

1. Push this folder to a GitHub repo (branch `main`).
2. Repo → Settings → Pages → Source: **GitHub Actions**.
3. `.github/workflows/deploy.yml` builds and publishes on every push. The Vite `base` is relative, so any repo name works.

On iPhone, open the site in Safari → Share → **Add to Home Screen** for the full-screen app feel (swipe-from-edge back works there).

## Where things are

- `src/data/program.json` — all 96 workouts parsed from the PDF (sets, reps, RPE, rest)
- `src/data/index.ts` — exercise metadata: equipment icon, muscles, form cue
- `src/store.ts` — persisted state, session flow, PR detection, deletes
- `src/lib/motion.ts` — easing/spring tokens used across the app
- `src/stories/` — Storybook stories
