# Beam Loading & Deflection Explorer

- Sim teaches: relating beam support/loading configuration to shear force,
  bending moment, and deflection response (intro statics learning outcome).
  Presets target specific misconceptions — see README.md "Learning outcome".
- Physics lives in `src/BeamLoadingDeflectionExplorer.jsx` — Euler-Bernoulli,
  EI = 1 (relative units). Don't "fix" the deflection numbers to be
  physical lengths; that's intentional, see README "Assumptions and limitations".
- Keep `vite.config.ts` `base: './'` — required so the built assets in
  `dist/` resolve when uploaded into a D2L Brightspace course at an
  unknown subpath or embedded in an iframe. Do not switch to an absolute
  base path.
- Component file is `.jsx`, not `.tsx`, on purpose: it's a straight port of
  a claude.ai Artifact prototype with no type annotations. Renaming it to
  `.tsx` reintroduces strict-mode implicit-any errors across the file
  (state setters typed from initial `null`, untyped helper params, etc.).
  `tsconfig.app.json` sets `allowJs: true` so `tsc -b` can still resolve
  the import from `App.tsx` without a declaration file. If this ever gets
  converted to real TypeScript, do it as a deliberate pass, not incidentally.
- No backend, no API calls, no external services — pure client-side SVG/React.
  Nothing to configure for secrets/env vars.
