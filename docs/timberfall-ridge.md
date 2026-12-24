# Timberfall Ridge · Canadian Rockies

Staging candidate. The nine-hole loops meet at the red tram. North is uphill in this schematic. The camera rotates with each hole.

```
                        Split summit
                 11 Needle → 12 snowfield
                ↗                ↓ meltwater
      10 Midstation ═══════ 13 overlook → 14 cloud shelf → 15 spine
            ║          9 Bridal Veil ↓                       ↓
            ║       8     Glacier Lake    ← view from 13     16 road
            ║       7 spillway    ~~~~~~~~~~~~~~~~~~~       ↓
            ║       6 fork     5 jam      ~~~~~~~     17 peninsula
            ║         ↖      ↙             inlet         ↙
            ║          4 trestle       1 tee • 18 green
            ║          ↑                      ↓
            ╚══ copper lodge ← sightline      2 moraine → 3 meadow
```

The cable frames the notch from 1 and crosses under 13. The first long view of the falls opens at 7. The lodge and first flag reappear across the inlet on the return.

## Local preview

[Bell Meadow sand save](http://127.0.0.1:4188/?practice=meadow&drill=sand) · [Bridal Veil](http://127.0.0.1:4188/?practice=veil) · [Stillwater](http://127.0.0.1:4188/?practice=stillwater) · [The Trestle](http://127.0.0.1:4188/?practice=trestle) · [Train drill](http://127.0.0.1:4188/?practice=trestle&drill=train)

[All 18](http://127.0.0.1:4188/?course=timberfull) · [Front 9](http://127.0.0.1:4188/?course=timberfall) · [Back 9](http://127.0.0.1:4188/?course=timberback)

Select Quick play, or follow a hole name below and select Practice solo. Press **V** or tap **Fly over hole** at the tee. The review Mac has a saved copy of the workstation build in `~/.local/share/AstraLinks/timberfall-preview/`. Run its `run-local.sh` if port 4188 is idle. That copy uses its own database. For a fresh build from the repository root with Node 24 and dependencies installed, run

```sh
npm run build
HOST=127.0.0.1 PORT=4188 ASTRALINKS_DATA="$PWD/data/timberfall-preview" node server/host.js
```

This keeps the server on this Mac and its database separate. The route IDs are `timberfall`, `timberback` and `timberfull`. Each has its own round board. The 18-hole route references each nine’s physical holes for individual records. Daily Hole still uses Tideline’s front nine.

## Staging handoff

Review `timberfall-ridge` against `main`. The first release goal is a full round that survives interruptions, with readable slopes and responsive controls on phones. Keep rankings and solo saves separate on staging, the laptop and production. GitHub Actions runs tests on pull requests and main. Promotion to the public Site is a separate decision after staging review.

### Layups and club changes

On Devil’s Fork and Homeward Bound the recommended iron can aim at a safe stretch of fairway. The meter labels that suggestion **layup**. Switching clubs measures power to the pin, capped at 100%. Switching back restores the layup. Automatic aim follows the target until you adjust it yourself. The map shows the selected club’s full range in still air. Wind and roll still affect the shot.

The [Devil’s Fork approach](http://127.0.0.1:4188/?practice=fork&drill=approach) plays a drive down the left bank in a 15 mph northwest wind. With 235 yards left, the 8 iron suggests an 84% layup. Switch to driver for 95% toward the flag. Try aiming before changing clubs to check that the angle holds. This drill runs in solo Practice only.

### The Trestle

The track spans 456 yards across the valley, 230 yards from the tee. A 120-yard opening leaves the river and fairway clear of piers. The train travels in both directions. The contact frame supplies the phase for the scored trajectory and replay. During flight the train follows the ball's simulated time, including the launch easing. A delayed reply cannot change which coach was there. The flyover has its own camera and train timing.

- In a normal round the driver suggests **17° on the HUD and 67% power**. The layup stayed on the fairway in 224 centered strikes across 5–18 mph and 16 headings. Each suggested second stroke cleared the bridge in this sweep. The river, bunkers and crosswind still matter.
- The [crossing drill](http://127.0.0.1:4188/?practice=trestle&drill=train) is solo Practice only. Select **Play the crossing** for a straight 18 mph tailwind and 6° aim. Hold the line and try the two powers below. Normal play keeps its own wind. Anyone using a shared challenge plays its recorded winds.
- Each ranked round gets server-issued winds for its holes. Daily uses the UTC date and Tideline's front nine. Two players in a friend match share the same wind for the hole. Wind stays constant during each hole.

| Driver aim on HUD | Power | Crossing | Finish | Left |
| --- | --- | --- | --- | --- |
| 6° | 90% | Under the occupied span | 269 yd · Fairway | 124 yd |
| 6° | 100% | Over the roof | 304 yd · Fairway | 92 yd |
| 10° | 96% | Coach side | 205 yd · Fairway | 195 yd |
| 10° | 96% | Clear track | 282 yd · Rough | 123 yd |
| 10° | 98% | Roof bounce | 348 yd · Rough | 106 yd |

These are centered strikes in the drill wind. The occupied and clear examples start at 2,500 and 8,200 milliseconds in the train cycle. [The simulation tests](../test/rail.test.js) cover both travel directions, deck and support contacts, a splash, ranked replay and the two-player server. [The phone tests](../scripts/lib/phone-checks.mjs) vary only the wait before the same swing.

### Turf and phone performance

The ball, stance and scoring use a continuous height field. The older rendered grid bridged hollows outside the green. On No. 11 the reproduced 181-yard shot finished in rough with 27 yards left and visible grass 1.47 yards above the lie. The revised mesh differs by 0.0011 yard at that point. The renderer keeps full-precision positions, packs normals and grass boundaries, and refines only near the roll and stance. It builds on the device using the existing survey and shot. No terrain tiles or new requests are needed. Resuming a round creates the local detail even when there is no shot animation.

On that shot, the position, normal, cut, bank and index buffers totaled 2,271,214 bytes after the roll, down from 2,923,776. This measures turf buffers only. A 50,473-shot sweep of 45 holes found no sampled midpoint or stop with an absolute error of a ball-center height (0.089 yard) or more. The largest error was 0.0516 yard at Cathedral Beach. These are stress cases, not player statistics.

The recovered build crashed WebKit while constructing rocks at Spillway, Bridal Veil, Midstation, The Needle, Snowmelt and Stillwater. Reusing the angular samples and ring profile retains the seeded formations. Include all 18 tee launches whenever changing landscape meshes or materials. On the review M1 Max, two complete Chrome practice passes after the fixes had median launches of 263 and 264 ms. Swing samples and phone checks use browser emulation. Test real Android and iPhone hardware before public release.

With two CPU cores and SwiftShader, a quick shot could queue more than 20 draws before the first one finished. A solo refresh took over 30 seconds even though the server replied in 4 ms. Recognized software renderers now start on the low tier and check for completion before submitting another frame. The swing meter runs independently. Hardware and unidentified renderers keep their usual high-quality start. Run `npm run test:stall` to check the swing, aiming and reloads in solo, ranked and Daily play.

## December 23 recovery history

The laptop and workstation share the `timberfall-ridge` branch. The recovered game code ends at `075a0c8`. At recovery, GitHub had the original 18-hole course at `790f67d` and the laptop had six additional commits. Use `git log --oneline 790f67d..HEAD` to list them. The following notes describe the recovered snapshot.

The goal is to make the Rockies scenery more distinctive, bring sand and turf feedback to every course, and let a ball on No. 4 bounce off the train the player sees.

- `c08f98a` rebuilds the alpine scenery and ground materials. Try **V** at Bridal Veil and Stillwater. The [texture credits](../public/golf/CREDITS.txt) include the source prompts.
- `2565342` updates all 18 Practice previews. Run `node scripts/timberfall-art.mjs` for all of them or append layout names to update individual holes.
- `4550f3d` adds the shared impact system, bunker camera, sand sound and practice link. A real 5 iron leaves a 23-yard bunker shot in an 8 mph crosswind. Try a wedge at about 30% power, six degrees left of the pin. Play again repeats the setup. Normal Practice starts on the tee.
- `896761d` records the first local review and play links.
- `db5ef9a` sends the five-car train to both ends of the bridge, with a cab at each end. Press **V** at [The Trestle](http://127.0.0.1:4188/?practice=trestle) to follow the crossing.
- `075a0c8` adds moving coach and bridge collisions to the scored flight path. The simulation can record the train's position in its cycle at launch and reproduce the result during ranked verification.

The surface effects use the recorded shot, slope and wind. Fresh marks sit on the rendered triangles, last for the current hole and are capped at 16. They don't change the lie, score or roll. Putts don't cut turf. Reduced motion skips the opening shot in the sand drill.

### Where the earlier build stopped

The timing gap below was resolved on the staging branch. At `075a0c8`, the old track ended west of the fairway and live swings omitted `trainMs`. During the original Mac check a full driver at −1° on the HUD with an 18 mph wind heading −10° scored a bridge bounce for 369 yards in both cases. The [occupied track](trestle-occupied.jpg) and [clear deck](trestle-clear.jpg) show the discrepancy at 3.200 and 8.116 seconds from the first tee frame. Use the new crossing drill above to test the current layout.

### Recovery checks

The old laptop build predated the collision commit. The workstation rebuilt the game from a clean export of `96852d2`, which adds only documentation to `075a0c8`. All 67 files served on the Mac matched the workstation output. Mac Chrome opened the three routes and four featured Practice links, completed the flyover and reached the 23-yard bunker setup. Both Node 22 and 24 passed all 130 tests. The workstation also passed the 8,974-shot sweep, all eight browser scripts, the standalone check and the Sites build. The earlier Mac touch failure remains intermittent.

## Original routing review

Started with 13, 6 and 9. Compared tee, approach, cup and sampled flyover frames for all 18 against Tideline 10–18 at desktop, portrait (390 × 844) and short landscape (780 × 360) sizes. Each still links to the in-engine frame used for Practice. Yardages are horizontal tee-to-pin distances rounded per hole. Elevation comes from the same terrain heights the ball uses.

The three scores under each heading are conservative, aggressive and miss with recovery, including penalties. The [shot list and replay tests](../test/timberfall.test.js) use an 8 mph left-to-right wind with centered strikes. Angles are relative to the pin. These are deliberately tuned inputs, including some hole-outs. Totals of **51 / 48 / 67** demonstrate reachable lines and repeatable server scoring. Human difficulty still needs playtesting.

## Front nine · Par 36 · 3,275 yd

### [01 · First Car](http://127.0.0.1:4188/?practice=firstcar) · Par 4 · 375 yd · ↓ 57 ft

[Flyover still](../public/golf/holes/firstcar.webp) · 3 / 3 / 3

Watch the red car leave the lodge. The left-center drive stopped 151 yards out. Carrying the sand added 51 yards of roll and left an 85-yard wedge. An underhit shortcut plugged in the crescent. A long escape left a 31-yard chip. Moved the porch off the tee sightline.

### [02 · The Moraine](http://127.0.0.1:4188/?practice=moraine) · Par 4 · 410 yd · 0 ft

[Flyover still](../public/golf/holes/moraine.webp) · 2 / 3 / 3

The quartz stripe marks the high side. A drive into the lower lane left 166 yards uphill and the right shoulder brought the approach 16 yards left. The high bench left a level 181 yards. From the right rough the second found the front trap, with a 34-yard wedge out.

### [03 · Bell Meadow](http://127.0.0.1:4188/?practice=meadow) · Par 3 · 160 yd · ↓ 18 ft

[Flyover still](../public/golf/holes/meadow.webp) · 2 / 2 / 2

On the flower side of the bowl the bounce carried 13 yards left but ran through to the collar, leaving a 15-yard chip. A direct 5 iron stopped 4.4 yards away. A pull landed in the pot bunker and a 30% wedge got out. Try taking more speed off the bank shot.

### [04 · The Trestle](http://127.0.0.1:4188/?practice=trestle) · Par 4 · 390 yd · ↓ 38 ft

[Flyover still](../public/golf/holes/trestle.webp) · 3 / 3 / 5

Use the trestle to read the turn. Stopping outside left 181 yards. Cutting the corner left 125, and the 8 iron rolled to a yard. The straight, shorter drive splashed. Re-teeing five degrees right of the flag cleared the bar.

### [05 · Logjam](http://127.0.0.1:4188/?practice=logjam) · Par 5 · 525 yd · ↓ 72 ft

[Flyover still](../public/golf/holes/logjam.webp) · 4 / 3 / 4

Follow the eddy to the pale wash. Laying up short left a 185-yard third, while a 96% driver across the center set up a 6.7-yard putt. A full wedge into the wash left a playable sand lie. A punch back to grass left 44 yards. The wash uses joined sand pockets.

### [06 · Devil’s Fork](http://127.0.0.1:4188/?practice=fork) · Par 5 · 515 yd · ↓ 66 ft

[Flyover still](../public/golf/holes/fork.webp) · 4 / 3 / 6

The log bridge marks the slow channel. After a driver and an 8 iron along the left bank the flag was 124 yards away. A full drive to the island and a 97% driver finished 2.3 yards away. The middle line splashed, then the left route worked from the tee. Softened the island kick and pulled the end of the channel back so the safe approach stays dry. An 8 iron aimed 33° left from the island also made the far fairway.

### [07 · The Spillway](http://127.0.0.1:4188/?practice=spillway) · Par 4 · 405 yd · ↑ 54 ft

[Flyover still](../public/golf/holes/spillway.webp) · 3 / 3 / 3

Look for the white falls above the slot. Right gave a visible 180-yard second. Over the left crest the drive ran 37 yards and left 172. A pull into rough needed a long recovery and a 34-yard chip. Cleared background trees out of the slot.

### [08 · The Boathouse](http://127.0.0.1:4188/?practice=boathouse) · Par 4 · 350 yd · ↓ 27 ft

[Flyover still](../public/golf/holes/boathouse.webp) · 3 / 3 / 5

The canoes mark the inside carry. The 5 iron stopped short of the pinch with 195 yards left, a 3 wood instead of the proposed wedge at this length. A full drive across left 92 yards. The same line at 80% found the bay. The second try at full power cleared the bay. For more margin, aim 22° left with a 95% 5 iron. All 25 small variations held the fairway. Extended the reflection past the visible shore.

### [09 · Bridal Veil](http://127.0.0.1:4188/?practice=veil) · Par 3 · 145 yd · ↓ 42 ft

[Flyover still](../public/golf/holes/veil.webp) · 2 / 2 / 4

Use the slab splitting the falls as a reference. A 75% 5 iron aimed 9° left bent 10.5 yards right after landing and left a 5.6-yard putt. A full 8 iron aimed 5° left stopped 2.8 yards away. At 82% it hit the outflow. A full 8 iron farther left recovered from the tee. Kept the spray behind the green.

## Back nine · Par 36 · 3,300 yd

### [10 · Midstation](http://127.0.0.1:4188/?practice=midstation) · Par 4 · 365 yd · ↑ 66 ft

[Flyover still](../public/golf/holes/midstation.webp) · 3 / 3 / 3

The tram flyover shows the station and the ninth flag even from a Back 9 start. A 3 wood outside left 191 yards. Clearing the inside bunker cut that to 134. A drive at 94% on that line caught sand and needed a recovery to 46 yards. The ride is a camera pass at the start of 10.

### [11 · The Needle](http://127.0.0.1:4188/?practice=needle) · Par 3 · 175 yd · ↓ 27 ft

[Flyover still](../public/golf/holes/needle.webp) · 2 / 2 / 2

The granite window sits left of the carry. A 90% 5 iron held the wide end with an 18.6-yard breaking putt. At 97% the back line left 3.8 yards. The right shelf held a miss in rough, recoverable with a 55% wedge. For extra clearance, a 94% 5 iron aimed 2° left kept all 25 small variations dry, with 21 on the green. Water below the spire marks the ravine penalty.

### [12 · Snowmelt](http://127.0.0.1:4188/?practice=snowmelt) · Par 5 · 495 yd · ↑ 70 ft

[Flyover still](../public/golf/holes/snowmelt.webp) · 3 / 3 / 5

Trace the stream from the snowfield. The 5 iron up the right side set up a 125-yard uphill third. The second driver on the left ramp gained 56 yards north after contact and left a 16-yard putt. A short 8 iron hit the upper crossing. Replaying a driver left a 65-yard pitch. The source and small cascades are separate scenic models.

### [13 · The Plunge](http://127.0.0.1:4188/?practice=plunge) · Par 3 · 185 yd · ↓ 250 ft

[Flyover still](../public/golf/holes/plunge.webp) · 2 / 2 / 2

Look below the cable for the short-left apron. A full 8 iron at 7° left fed to 2.9 yards. At 5° left it stopped 1.6 yards away. A straight shot in this crosswind hit the front trap and a 33% wedge got out. Raised the normal tee view over the lip. The far nine is a miniature and the HUD rounds the drop to 83 yards.

### [14 · Cloudbreak](http://127.0.0.1:4188/?practice=cloudbreak) · Par 4 · 425 yd · ↓ 54 ft

[Flyover still](../public/golf/holes/cloudbreak.webp) · 3 / 2 / 3

The moving cloud bank outlines the ridge. A high drive came eight yards right on the ground and left 179. The low line left 152 yards. A drive just three degrees farther right at 95% landed in sand. The escape left 49 yards. Layered haze and moving light suggest the cloud shadow.

### [15 · Eagle’s Spine](http://127.0.0.1:4188/?practice=spine) · Par 4 · 285 yd · ↓ 93 ft

[Flyover still](../public/golf/holes/spine.webp) · 2 / 2 / 4

Follow the eagle over the crown. The saddle held a 5 iron with 117 yards left for an 8 iron. A full drive rolled 52 yards north to the back, leaving a 16-yard putt. A wide right miss required a re-tee. A 90% drive got back onto the green. Both cliffs use the existing water penalty below the ridge.

### [16 · The Switchback](http://127.0.0.1:4188/?practice=switchback) · Par 4 · 435 yd · ↓ 180 ft

[Flyover still](../public/golf/holes/switchback.webp) · 3 / 3 / 3

The red truck traces the outside turn. The high road with a 3 wood left 254 yards, reachable downhill with a second 3 wood. Carrying the nose left 156 and the 5 iron finished within a yard. Cutting tighter ran into the sand fan. The bunker shot held the green for a 6.6-yard putt.

### [17 · Stillwater](http://127.0.0.1:4188/?practice=stillwater) · Par 4 · 390 yd · ↓ 27 ft

[Flyover still](../public/golf/holes/stillwater.webp) · 3 / 3 / 5

Watch the loon and look past the reeds for the overlook. Playing away from the water set up a 155-yard carry over sand. Hugging the left shore opened a 138-yard approach. Five degrees farther left hit the lake. The center drive on replay left 131. Extended the reflective plane here and at the boathouse.

### [18 · Homeward Bound](http://127.0.0.1:4188/?practice=homeward) · Par 5 · 545 yd · ↓ 138 ft

[Flyover still](../public/golf/holes/homeward.webp) · 4 / 3 / 5

Look for the copper roof and the first flag. A center drive and right-side 5 iron left a dry 94-yard approach. The left strip and a 96% driver flew the inlet in two but left a 13.7-yard putt. A short second splashed and a driver from the same lie finished 1.2 yards away. The solo pullback and bell share the skippable closing sequence.

## Targeted checks

- **Margin for error** — Varied aim and power in one-degree and one-percentage-point steps up to two either way, capping power at 100%. On 1, 6, 8, 11, 13, 15 and 18 all 175 tested tee shots stayed dry. For 8 and 11 use the extra clearance lines above. Wind and strike timing were fixed.
- **6 and 18** — Sampled all strokes on the conservative routes at 501 points apiece for potential water carries. On 6 the initial safe approach crossed about six yards of channel. The revised line stays over land. Both arms reset to the previous lie and charge a stroke. Automatic aim picks a layup from the left bank and points to the flag from the island.
- **9** — Compared the outflow margin against the lie and terrain at one-yard intervals around the shelf. Checked the green footprints on all holes at half-yard intervals for sand and water. Animated spray and foam are visual only. The map and mesh interpolate samples of the same bank used for penalties, so small edge differences are possible.
- **13** — All four 8 mph tests reached the green. Tailwind took a straight full 8 iron. The headwind needed an 87% 5 iron. Left-to-right and right-to-left winds took a full 8 iron at 7° left and 3° right respectively. Checked opposite bend directions and over 4.6 seconds of airborne time. Retained the existing wind playback from [the wind feedback](https://github.com/gnulnx/AstraLinks/issues/9).
- **15 and 16** — A straight 97% driver with an 8 mph following wind reached 15. Severe misses at 18° either way cost a stroke and returned to the tee. Projected the ball through 101 frames per shot on 13 and 16 in all three aspect ratios to check framing.
- **18** — Resumed a local solo save just before the last putt in Chrome. Verified the bell triggered once and Escape went to the scorecard. With reduced motion the scorecard appeared directly and the bell stayed silent. Click the course or use Space, Enter or Escape to skip the closing view.

## Verification

Run from the repository root. The desktop browser scripts use Playwright Chromium or the Chrome executable named by `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`. The phone suite also needs Playwright WebKit.

| Check | Local coverage |
| --- | --- |
| `npm test` | 54 hole finishes, deterministic replay of each route, practice links, wind challenges, saves, map and penalty checks, camera projection, local HTTP ranking submission, surface effects and train collisions |
| `npm run test:phones` | Built Sites client and Worker, all 18 tees in both engines, landscape and short screens, the crossing, recovery, putting, sand and lost responses |
| `npm run test:terrain` | 45-hole roll and stop checks against actual triangles. Add `-- --full` for the full stress sweep |
| `npm run test:browser` | All three launches, Plunge challenge, course list and scorecards, separate ranked starts, existing Daily Hole, save recovery, friend, highlights, putting and render-stall checks |
| `npm run test:static` | Standalone launch, keyboard and touch controls, same-wind Practice links without API calls |
| Local friend session | Two Chrome clients on Timberfall 18 with an invite, timed shot, reconnect, restart and leave |
| `node scripts/timberfall-check.mjs` | After `npm run build`, compare tee rendering and swing updates, then load every Practice scene three times in the same page |
| `SOFTWARE=1 PASSES=0 node scripts/timberfall-check.mjs` | Force SwiftShader for the same tee and swing comparison, skipping repeated loads |

## Rendering and open questions

One Apple M1 Max Mac running Chrome 159.0.8154.108, using Metal and separately SwiftShader. The performance viewport is 412 × 844 CSS pixels with touch and a device scale of 2. Times use the diagnostic next-animation-frame estimate, which includes browser scheduling. The meter measurement counts changing needle positions over 625 ms. The target spans 501–559 ms. Aim timing covers an in-page button click through the next frame after a new 3D render. These samples do not measure physical touch-to-display latency.

### Hardware acceleration

Metal, 700 × 1,329 drawing buffer. Each of the seven samples had 38 distinct meter updates. The two aim timings are right then left.

| Scene | Render p95, ms | Aim, ms | Updates in target | Largest needle gap, ms |
| --- | ---: | ---: | ---: | ---: |
| Tideline 14 · The Bellows | 16.8 | 30 / 37 | 3 | 19 |
| Timberfall 9 · Bridal Veil | 16.8 | 28 / 33 | 3 | 21 |
| Tideline 17 · The Looking Glass | 33.3 | 29 / 33 | 3 | 21 |
| Timberfall 17 · Stillwater | 33.4 | 31 / 37 | 3 | 22 |
| Tideline 15 · The Blowdown | 16.8 | 32 / 34 | 4 | 23 |
| Timberfall 10 · Midstation | 16.8 | 33 / 33 | 3 | 23 |
| Timberfall 13 · The Plunge | 16.7 | 33 / 33 | 3 | 22 |

The reflection pair rose from about 16.7 ms on an earlier pass to about 33 ms on this pass. Across three successive runs through all 18 Practice scenes, median time from tile selection to two animation callbacks was 247 ms each time. After forced collection the JavaScript heap measured 7.72, 7.99 and 8.37 MiB. The small upward trend merits a longer run. The test does not measure GPU memory.

### Software rendering

The [render-stall issue](https://github.com/gnulnx/AstraLinks/issues/6) concerns real Android and Windows Chrome incidents. SwiftShader exercises delayed frames on this Mac. The first stress probe began the swing immediately after two aim changes. On Tideline’s Looking Glass it recorded zero moving samples in the strike interval. The comparison below allows outstanding swaps to settle before measuring the downswing, as the existing render-stall test does. Immediate input after aiming remains a separate stress case.

| Scene | Buffer at sample | Render p95, ms | Aim, ms | Largest needle gap, ms |
| --- | --- | ---: | ---: | ---: |
| The Bellows | 473 × 899 | 1,567 | 191 / 211 | 18 |
| Bridal Veil | 473 × 899 | 2,067 | 261 / 148 | 17 |
| The Looking Glass | 309 × 586 | 900 | 232 / 300 | 18 |
| Stillwater | 473 × 899 | 433 | 315 / 250 | 18 |
| The Blowdown | 309 × 586 | 2,167 | 292 / 150 | 18 |
| Midstation | 473 × 899 | 1,800 | 267 / 193 | 18 |
| The Plunge | 473 × 899 | 2,083 | 115 / 259 | 18 |

All seven settled swings recorded 38 moving samples, three inside the target interval. Software rendering still stalled badly during scene startup. The p95 covers the initial sample including warmup, with automatic quality changes enabled. Allow for different drawing resolutions and very few rendered frames in that window.

## Remaining review

- The software-rendered touch test has intermittently reported Stroke 4 when expecting Stroke 3 at Stormbreak Cove and Home Sound. Replaying near-full tee putts in the simulation reproduced those positions and counts through a water penalty. The failing runs did not capture power or the last-shot message, so the cause remains unconfirmed. Kept the original assertions and input timing. The build also reports Vite’s large bundle warning.
- Compare real swing timing and aim responsiveness on Android and Windows Chrome, including immediately after an aim change. Phone layouts use Chromium and WebKit touch emulation on Linux and macOS. Longer thermal, memory and real-device testing is outstanding.
- Play the round with human timing, especially the layup on 8 and the downhill plays on 13–16. The simulation deliberately uses centered strikes and aims relative to the flag. The pictures sample camera paths and cannot rule out every obstructed recovery view.
- Each hole has a separate scene. The repeated landmarks, distant greens and valley around 13 are lightweight scenery. The tram ride and water connections are suggested by the flyovers. The solid detailed trees along the playing corridor are the collision trees. The deck and coaches at The Trestle can deflect shots. The distant forest, wildlife, waterfall and tram have no effect on shots or wind.
- The December 23 recovery checks used the laptop build and isolated local data. Staging and production are separate releases.
