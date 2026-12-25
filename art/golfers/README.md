# Golfer art

The four original athletes share a 15-bone swing rig. Each GLB is a single vertex-painted skinned mesh. The browser downloads the selected model on demand and keeps a procedural golfer available if the file cannot load.

## Open the lineup

Open `AstraLinks-Golfers.blend` in Blender. The first view shows the four golfers in neutral poses. Drag the middle mouse button to orbit and scroll to zoom. Press Numpad 0 for the lineup camera or F12 for a lit render. The Outliner has a collection for each athlete. Use the overlapping circles icon to see the armature controls. The model stores its colours in the **Color** vertex attribute. The source has no linked texture files.

## Rebuild from the repository root

The generator was tested with Blender 5.2.5 LTS. The first step downloads the CC0 data files listed in `targets.py` at a pinned MPFB2 revision. No Blender add-ons are required. The portrait step uses the project's Playwright Chromium browser.

```sh
cache="$(mktemp -d)"
python3 art/golfers/targets.py "$cache"
blender -t 3 -b --factory-startup --python-exit-code 1 --python art/golfers/build.py -- \
  "$cache" "$PWD/public/golf/players" "$cache/AstraLinks-Golfers.blend"
node art/golfers/portraits.mjs
```

`roster.py` sets the palettes and face blends. `face.py` adapts the head geometry. `style.py` and `tailor.py` build hair, accessories and clothes. `rig.py` joins the parts, paints weights and bakes contact shading. The camera, lights and relaxed lineup pose are added **after** the game meshes export. Save manual edits separately before regenerating.

## Runtime contract

Keep the mesh named `Athlete` and preserve each bone name, rest pivot and orientation. The Blender source measures in yards. Exporting to glTF rotates the character to face +X with Y up. The in-game rig fits the existing world-space joints from `src/golf/pose.js`. The portrait pose lives separately in `src/golf/player-preview.js`. The roster IDs in `src/golf/roster.js` are shared by the client, API and stored profiles.

After changes, inspect the rotating preview, address, backswing, follow-through, putting and celebrations. Run `npm test`, `npm run test:phones` and `npm run test:browser`. Art credit and license links are in [CREDITS.txt](../../public/golf/CREDITS.txt).
