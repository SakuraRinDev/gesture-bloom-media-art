# Gesture Bloom Performance Report

Date: 2026-04-28

Pages:
- Original: `index.html`
- Lite: `lite.html`
- Raw results: `benchmarks/results-2026-04-28.json`

## Measurement Method

The benchmark used Playwright with Chrome DevTools Protocol `Performance.getMetrics`.

Conditions:
- Served locally from `http://localhost:4173`
- Desktop viewport: `1512x810`
- Main p5 canvas was required before measurement started
- 2.2 second warm-up, then 10 seconds of simulated pointer movement
- Metrics collected after a forced GC pass before and after the run

Important limitation: this run does not represent a stable physical webcam feed. The measured numbers are primarily the rendering/UI path. MediaPipe inference savings are still meaningful, but they are derived from the changed runtime configuration rather than this local camera run.

## Result Summary

| Metric | Original | Lite | Reduction |
|---|---:|---:|---:|
| Main-thread task duration, 10s run | 2884 ms | 694 ms | 75.9% |
| Script duration, 10s run | 1740 ms | 398 ms | 77.1% |
| Layout duration, 10s run | 151.11 ms | 9.49 ms | 93.7% |
| Recalculate style duration, 10s run | 28.84 ms | 2.04 ms | 92.9% |
| JS heap used after GC | 5.77 MB | 4.56 MB | 21.0% |
| JS heap total after GC | 9.34 MB | 5.84 MB | 37.5% |
| Canvas elements | 5 | 2 | 60.0% |
| DOM elements | 132 | 60 | 54.5% |
| CDP node count | 376 | 179 | 52.4% |
| JS event listeners | 71 | 64 | 9.9% |

Interpreting CPU: CDP `TaskDuration` is main-thread active time. In this test, the original used about 2.88 seconds of main-thread work during a 10 second run, while Lite used 0.69 seconds. That is roughly 28.8% vs 6.9% of one main thread in this benchmark window.

## What Changed

### MediaPipe Path

Original:
- `maxNumHands: 2`
- `modelComplexity: 1`
- Camera target: `1280x720`
- Sends frames from the camera loop without an explicit app-level inference throttle

Lite:
- `maxNumHands: 1`
- `modelComplexity: 0`
- Camera target: `640x360`
- App-level inference throttle: at most once every `66ms`, about 15fps

If the original camera loop runs at 60fps, the raw camera pixel throughput drops from:

`1280 * 720 * 60 = 55.30M px/s`

to:

`640 * 360 * 15 = 3.46M px/s`

That is a 16x reduction, or 93.75% less pixel input to the hand model path. Even if the original browser camera loop is 30fps, the Lite path is still 8x less pixel input, or 87.5% less.

### Particle Memory

Original:
- Uses a grow/shrink `particles` object array.
- Emits many new JS objects per frame.
- Allows up to 2400 particles.
- Keeps additional dynamic arrays for rings, trails, and hand history.

Lite:
- Uses fixed-size TypedArray pools:
  - `Float32Array` for position, previous position, velocity, life, size, hue
  - `Uint8Array` for active flags
- Particle capacity is capped at 720.
- Ring capacity is capped at 18.
- Emission overwrites the next pool slot instead of allocating new objects.

This reduces GC pressure because the draw loop no longer creates and discards particle objects continuously. It also improves data locality: typed numeric arrays are denser and cheaper for the JS engine to scan than arrays of boxed object records.

### Rendering Loop

Original:
- Runs around 60fps.
- Uses p5 APIs heavily inside particle and ring loops.
- Re-draws grid lines every frame.
- Uses p5 noise in the particle field.
- Keeps a main canvas, landmark preview canvas, and three gallery still canvases.

Lite:
- Targets 30fps with `p.frameRate(30)`.
- Uses p5 for lifecycle/canvas integration, but uses the 2D canvas context for the hot path.
- Caches the grid into an offscreen canvas and blits it per frame.
- Uses a cheaper sin/cos vector field instead of p5 noise per particle.
- Keeps only the main canvas and preview canvas.
- Uses `pixelDensity(1)` to avoid high-DPI backing-store expansion.

The visual tradeoff is deliberate: Lite has less paint density and fewer secondary surfaces, but keeps the core gesture-driven particle ribbon behavior.

### DOM and UI

Original:
- Full control rail plus gallery strip and detail section.
- 131 DOM elements in the benchmark.
- 5 canvases.

Lite:
- Smaller control surface.
- 60 DOM elements in the benchmark.
- 2 canvases.

The reduction matters because DOM, style recalculation, and canvas management become background overhead in an app where the real budget should go to the live canvas.

## Why These Optimizations Work

Hand landmarks do not need to be sampled at display refresh rate. Human hand motion has enough continuity that 15fps landmark updates can still drive a 30fps visual interpolation. That lets the page reduce MediaPipe work without making the artwork feel broken.

The art style is also tolerant of approximation. The viewer perceives flowing trails, rings, and particle density, not individual physically accurate particles. That makes a fixed particle pool and cheaper vector field acceptable. The original version spends CPU on richer turbulence and more surfaces; the Lite version spends CPU only where it changes the primary perception.

The biggest structural improvement is allocation control. Realtime canvas sketches often look fine at first and then degrade because every frame emits short-lived objects. Fixed TypedArrays remove that churn. The browser does less allocation, less GC marking, and less cleanup, which shows up as lower script duration and lower JS heap totals.

The remaining memory reduction is smaller than the CPU reduction because both pages still load p5.js and MediaPipe from CDN. Library baseline cost dominates part of the heap. The Lite code optimizes the app's live state and hot loop, not the third-party library footprint.

## Verification Notes

- `node --check lite.js` passed.
- Lite loaded in Playwright with p5 and MediaPipe globals available.
- Lite interaction path checked: mode switch, density slider, color swatch, pointer-driven sketch.
- Lite mobile viewport `390x844` checked with no horizontal overflow.
- Desktop visual screenshot captured as `gesture-bloom-lite-desktop.png`.
- Mobile visual screenshot captured as `gesture-bloom-lite-mobile.png`.
