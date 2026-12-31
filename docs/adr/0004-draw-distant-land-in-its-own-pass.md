# Draw distant land in its own pass, with its own camera

**Status:** Proposed, 31 December 2026

## Context

[Issue #25](https://github.com/mjspeck/open-seattle/issues/25) asks for the land out to the Olympics and Mount Rainier, 45 to 140 km away. The near scene draws from 0.15 m. With one 24-bit depth buffer from 0.15 m, two surfaces 95 km away must be kilometres apart to draw in the right order, so they flicker. The near scene must also look as it did.

## Decision

The sky and everything past the ground's outer grid are in a second scene, `stage.distant`, drawn first by a camera that reaches from 200 m to 250 km. The depth buffer is then cleared and the near scene is drawn over it. This is correct because all distant land lies outside a 2.4 km square that holds the whole near scene and every place the camera can go.

Distant things have their own haze. Up to 1.5 km it equals the near scene's fog, so the two meet without a step.

## Alternatives

- **One camera with a logarithmic depth buffer.** Rejected: it changes every shader in the near scene, hand-written ones included, and turns off early depth tests.
- **One camera with a reversed depth buffer.** Rejected for now: it needs a float depth texture on a render target and a browser extension, and the shadows and post effects we may take from Open DC assume ordinary depth.
- **Nothing farther than the camera can resolve.** Rejected: the mountains would have to be moved closer and shrunk, or painted on the sky, and would then be wrong from a drone.

## Consequences

The near scene is unchanged. Depth at 95 km resolves about 3 m. A new far thing, such as a ferry across the bay, goes in `stage.distant` and needs a custom haze, not the scene's fog. Nothing inside the outer grid may go there, and if the playable area grows past about 1 km from the origin, the grid and the far camera's near plane must be looked at again. Post effects, if added, must take both passes into one target.
