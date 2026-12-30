# Draw with three.js WebGLRenderer and GLSL

**Status:** Accepted, 30 December 2026

## Context

[Issue #24](https://github.com/mjspeck/open-seattle/issues/24) asked how to draw the city before we bring in drawing code from [Open DC](https://github.com/gregmiller00/open-dc). The options were: A, `WebGPURenderer` with TSL (the three.js shading language) and its WebGL 2 fallback; B, `WebGLRenderer` with GLSL, as Open DC does; C, B with drawing code behind a small boundary to ease a later move.

A spike drew one scene in A and B with three.js r188: Pike Place ground, 400 building boxes, 1,000 trees in the wind, a shadowed sun, one facade shader, and USGS terrain out to 148 km. It ran in Chrome 159 on an Apple M3.

## Decision

Open Seattle draws with three.js `WebGLRenderer`, and its shaders are GLSL. We add no boundary layer for a later move.

Matt chose this on 30 December 2026, before the timings were taken, because he wants a basic version live that day and Open DC's drawing code comes over with the least rewriting.

## What the spike found

| Result | A | B |
|---|---|---|
| JavaScript, brotli, without post effects | 260 KB | 165 KB |
| JavaScript, brotli, with ambient occlusion and bloom | 263 KB | 264 KB |
| Picture difference from B, mean of 255, four views | WebGPU 0.04 to 0.11; fallback 0.006 to 0.03 | — |
| Smallest depth gap at 140 km, reversed float depth | 8 mm | 8 mm |
| Draws with no GPU (software, headless Chrome) | fallback only; the WebGPU canvas stays blank | yes |

**Frame time, draw cost, time to the first picture and shader stutter were not measured.** Safari, phones and a GitHub runner were not tested.

Open DC at commit `1589017` has 207,000 characters of GLSL in 43 files. About 158,000, in 30 files, belong to features the MVP needs.

Results in favour of WebGPU:

- [r188](https://github.com/mrdoob/three.js/releases/tag/r188) (21 December 2026) removed three.js's WebGL ambient occlusion and reflection passes. The replacements are for `WebGPURenderer`. Open DC's [n8ao](https://github.com/N8python/n8ao) still works, but its `postprocessing` dependency does not yet accept r188.
- The [three.js manual](https://threejs.org/manual/pages/webgpurenderer.html) (read 30 December 2026) says `WebGLRenderer` will get no larger new features.
- TSL code passed strict typechecking, with types for vector sizes and properties. GLSL strings get no check before they run.
- Safari ships WebGPU [since version 26](https://webkit.org/blog/17333/webkit-features-in-safari-26-0/) (15 September 2025).

## Alternatives

- **A, WebGPU from the start.** Rejected for now: every shader in those 30 files, plus renderer setup, shadows and post effects, would be rewritten in TSL first. The manual still calls the renderer experimental, and by our count of the [migration guide](https://github.com/mrdoob/three.js/wiki/Migration-Guide), r184 to r188 broke it 17 times against 4 for WebGL. [caniuse](https://caniuse.com/webgpu) (November 2026) puts full WebGPU support at 87% and [WebGL 2](https://caniuse.com/webgl2) at 97%.
- **C, a boundary now.** Rejected: an interface cannot translate shader source, so a later move would still rewrite the same GLSL, and we could not test the boundary without a second renderer.

## Consequences

Open DC's shaders, materials and post effects come over with types added and the GLSL unchanged, apart from what Seattle needs. Node tests and headless screenshots work as they do there.

A later move costs a TSL rewrite of all GLSL, Open DC's and ours, which grows with every shader we add. It also replaces `onBeforeCompile`, `ShaderMaterial`, `EffectComposer` and n8ao, and turns large points into sprites.

Reopen this if measured frame times miss the targets and a WebGPU test shows a gain; if a feature needs compute shaders or an effect three.js offers only for WebGPU; or if a three.js upgrade we need drops or breaks what we use in `WebGLRenderer`.
