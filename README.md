# Beam Loading & Deflection Explorer

Interactive course sim for intro statics / mechanics of materials. Students
place supports (pin, roller, fixed) and loads (point loads, uniformly
distributed loads) on a beam and watch the shear force diagram, bending
moment diagram, and deflected shape update together in real time.

## Learning outcome

Maps to the intro statics outcome: **relate beam support and loading
configuration to the resulting shear force, bending moment, and
deflection response.** The three built-in presets (load at midspan, load
near a support, and an overhang case) target specific misconceptions:
that peak moment always sits at midspan, that moving a load changes the
magnitude and location of peak moment, and that overhanging a support
flips the moment sign (hogging vs. sagging).

## Run locally

```bash
npm install
npm run dev
```

Opens a local dev server with hot reload.

## Build

```bash
npm run build
```

Outputs static assets to `dist/`.

## Brightspace embedding

`vite.config.ts` sets `base: './'`, so every built asset in `dist/`
references relative paths. This lets the build survive being uploaded
into a D2L Brightspace course and served from an unpredictable subpath,
or embedded in an iframe, without broken asset links. Upload the
contents of `dist/` (or host it and iframe the URL) — do not rewrite
asset paths to absolute.

## Assumptions and limitations

- Deflection is computed in **relative units** (EI = 1) and drawn
  **exaggerated** on the beam view so the shape is visible; the numeric
  deflection readout is a relative value, not a physical length.
- The tool is for **conceptual understanding** of how loading and support
  configuration shape the shear, moment, and deflection response — it is
  **not** a certified structural analysis tool and should not be used to
  size or validate real structural members.
