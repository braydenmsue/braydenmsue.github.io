# braydenmsue.github.io

Personal website for Brayden Sue, built with [Astro](https://astro.build) and Tailwind CSS.

## Development

Node is pinned via [Volta](https://volta.sh) (see `package.json`).

```sh
npm install
npm run dev       # http://localhost:4321
npm run build     # static output in dist/
npm run check     # type-check .astro/.ts files
```

## Layout

- `src/site.ts`: name, headline, bio, about, socials, experience, education, skills
- `content/posts/*.md`: blog posts (`title`, `date`, `summary`)
- `content/projects/*.md`: projects (see `sample-project.md`); frontmatter is validated by `src/content.config.ts`
- `src/pages/`: routes (home, `/interests/`, `/blog/`, `/projects/<id>/`)
- `src/layouts/Base.astro`: page shell (top bar, footer, theme toggle, homepage scroll effects)
- `src/components/`: shared UI
- `src/styles/global.css`: palette (light and dark), fonts, prose and hero styles
- `public/`: served as-is. Drop a `resume.pdf` here and resume links appear.

## Homepage hero

The dithered hero is drawn on a canvas by `src/lib/hero.ts` (see the comment at the top
of that file), with `dither.ts`, `labels.ts` (handwritten labels) and `music.ts` (the
disco ball's loop, `public/audio/strudeltech.wav`).

The portrait maps in `public/images/` are built from photos by the scripts in
`scripts/portrait/`; `face.py` explains the steps.

## Spotify

The Interests page's "currently listening" albums are fetched at build time (`src/lib/spotify.ts`).
Copy `.env.example` to `.env`, fill in your client ID/secret, then run `npm run spotify-token`
once to get a refresh token. Add all three values as GitHub Actions secrets.

## Deploy

`.github/workflows/deploy.yml` builds on every push to `main` and daily (to refresh Spotify data),
then publishes `dist/` to the `gh-pages` branch.
