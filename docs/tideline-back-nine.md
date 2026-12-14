# Tideline Links working log

[Play the back nine](http://127.0.0.1:4188/?course=back) · [Play all 18](http://127.0.0.1:4188/?course=full) · Local previews only · December 14, 2026

The original design follows the log. The entries here track what is playable, visual changes and remaining differences from the design. Each build includes all previous holes. Choose Practice to replay an individual hole.

## Build history

- Started with The Bellows. Shared wave motion applies to exposed ocean surfaces across both courses. The ball and water penalties stay independent of the waves.
- [14 · The Bellows](http://127.0.0.1:4188/?practice=bellows) · First local build. A swell hits the granite slot every nine seconds. Gravity, wind and the launch angle shape the spray. Shared ocean crests and shoreline foam now reach Coastal Nine and the exposed front nine. [Flyover still](../public/golf/holes/bellows.webp)
- [10 · Lobsterman’s Landing](http://127.0.0.1:4188/?practice=landing) · Downhill dogleg around the inlet with a working pier, fishing boat and a distant view of the plume. The local practice view opens at 360 yards. [Flyover still](../public/golf/holes/landing.webp)
- [11 · The Ebb](http://127.0.0.1:4188/?practice=ebb) · Wind through the tidal creeks toward the trestle. The same meandering channel boundaries drive the water hazards and yardage map. The tide stays low throughout play. [Flyover still](../public/golf/holes/ebb.webp)
- [12 · Cathedral Beach](http://127.0.0.1:4188/?practice=cathedral) · A continuous playable beach sits below fractured cliffs. Press V to pass through the sea arch and look back at the green. The caves are shallow recesses. [Flyover still](../public/golf/holes/cathedral.webp)
- [13 · Whale’s Back](http://127.0.0.1:4188/?practice=whale) · Both edges of the narrow ridge drop into the Atlantic. A drive can ride the final steep downslope. Watch the water on the left for a surfacing whale. [Flyover still](../public/golf/holes/whale.webp)
- [15 · The Blowdown](http://127.0.0.1:4188/?practice=blowdown) · A shaded left dogleg leads into a clearing beside a stream. The fallen trunks, roots and boulders frame the hole as scenery. Standing course trees remain shot obstacles. [Flyover still](../public/golf/holes/blowdown.webp)
- [16 · The Giant’s Staircase](http://127.0.0.1:4188/?practice=staircase) · Three terraces descend 72 yards from tee to cup. A second view of 14 below the bluff uses a small scenic model and the same animated breaker. [Flyover still](../public/golf/holes/staircase.webp)
- [17 · The Looking Glass](http://127.0.0.1:4188/?practice=glass) · A live reflection of the birches, waterfall and flag fills the pond. A shallow crosswise swale separates the front and back of the green. Press V for the water-level pass. [Flyover still](../public/golf/holes/glass.webp)
- [18 · Last Light](http://127.0.0.1:4188/?practice=lastlight) · The final approach returns to the illuminated clubhouse across the bay. The solo finish pans up above the two greens before the card opens. Click the view or press Space to skip it. [Flyover still](../public/golf/holes/lastlight.webp)

## Last Light review

The first sunset had a straight orange edge where the sky met the sea. The revised sky uses a wider section of the cloud painting. Both the sea and sky now draw the same haze and sun glow, and the distant rocks and trees take on the warm evening light. The disc and its reflection shift together on narrow screens. The landscape tee camera leaves room for the swing controls.

[Wide tee view](last-light-tee.jpg) · [Portrait tee view](last-light-portrait.jpg)

## Putting map

With the putter selected, open **HUD options** below the map. **Cup up** starts on. The cup sits at the top and the ball at the bottom. The downhill arrows turn with the green. As you adjust aim, only the gold line moves. The map holds its direction through the roll and lines up again for the next putt. The browser remembers your choices across the putting lab, practice and regular rounds on this site.

[Last Light with Cup up and six degrees of right aim](cup-up.jpg)

## Local verification

- The back nine plays to par 36 over 3,260 yards. The combined route plays to par 72 over 6,500 yards. The original front nine keeps its own scores and daily rotation.
- All 53 Node tests passed under Node 24, including a nine-hole simulation that finished every hole with the same 8 mph crosswind.
- Cup up passed checks from 16 directions at three distances. Local Chrome checks covered a putt on Last Light, the next putt, touch input, switching courses and short landscape screens.
- Local Chrome checks covered routing, mobile practice, scorecards, challenges, private matches, daily play and saving a round. The final sunset passed desktop and mobile viewport checks at 1632 × 900 and 390 × 844.
- This loopback preview runs the standalone build. It supports solo play and practice. Network features and rankings were checked separately on local test servers. Nothing was published.
- Each hole has its own scene. Returning landmarks use scenic models. The waves and spray are animated independently of the ball and never change a penalty. The solo ending respects reduced motion.

## Original proposal

# Tideline Links — The Wild Atlantic Nine
**Holes 10–18 · Par 36 · 3,260 yards · Coastal Maine**

I want the back nine to feel like you've discovered the other side of the island.

The front nine is beautiful Maine. The picturesque coves, striped lighthouse, cranberry bogs, fishing boats, golden grass and the clubhouse overlooking the sound.

**The back nine is untamed Maine.** The side of the island that takes the full force of the Atlantic. Enormous waves, fractured granite, sea caves, windswept spruce, secluded beaches and towering cliffs.

And eventually, a spectacular return home as the sun begins to set.

I'd preserve the existing AstraLinks art direction, including its rich colors, stylized geometry and beautifully exaggerated landscapes. Your reference image captures exactly the kind of *energy* I want to introduce.

## What makes the back nine unique?

Three things would define it.

- **A living ocean.** Waves that build offshore, crash against specific rock formations, explode into spray and drain back down the granite.
- **A changing atmosphere.** Bright afternoon sunshine gradually gives way to an offshore storm, followed by a spectacular golden hour.
- **A connected landscape.** Landmarks appear from multiple holes. Something you see miles away on 10 becomes your immediate surroundings on 14.

I want players to feel like they're exploring a real place.

---

# 10 — Lobsterman's Landing
### Par 4 · 360 yards

*The departure.*

You begin behind the clubhouse, looking downhill toward a small working fishing village.

Weathered red lobster shacks sit on wooden pilings. Colorful lobster buoys dot the harbor. A fishing boat slowly makes its way out to sea, leaving a white wake behind it. Stacks of lobster traps and an old wooden pier complete the scene.

The fairway winds down toward the waterfront before turning sharply right around a rocky inlet.

**The golf**

- A generous downhill opening drive.
- A long bunker shaped like the crescent shoreline.
- Aggressive players can cut across the inlet for a short wedge.
- The green sits immediately above the fishing docks.

**The visual signature:** In the distance, beyond the protective harbor, an enormous white plume occasionally rises above a dark headland.

You have no idea yet what caused it.

---

# 11 — The Ebb
### Par 5 · 535 yards

*The disappearing ocean.*

This is an expansive tidal estuary at low tide. Silver channels of water snake through golden marsh grass, exposed sandbars, dark mudflats and scattered granite islands.

An abandoned wooden fishing boat rests crookedly on the exposed seabed. An old timber railway trestle crosses the distant marsh.

The scale should feel enormous.

**The golf**

The fairway follows an S-shaped route through the estuary.

- A conservative drive finds a broad landing area on the left.
- A more ambitious drive challenges a diagonal tidal channel.
- The second shot offers a chance to cross two winding channels and reach the green in two under favorable conditions.
- The safer route follows the natural curve of the marsh.

The green occupies a raised island of grass connected to the mainland by a narrow neck.

**The visual signature:** The overhead flyover reveals an intricate network of waterways reflecting the sky like liquid silver.

---

# 12 — Cathedral Beach
### Par 4 · 415 yards

*The hidden beach.*

I want this to be one of the most beautiful holes in the entire game.

The tee sits high above a secluded crescent beach, surrounded by enormous vertical granite walls. Below, turquoise water rolls onto pale sand. Dark sea caves puncture the cliffs, and a massive natural stone arch stands at the far end of the beach.

The fairway descends along the base of the cliffs, almost reaching sea level.

**The golf**

- A dramatic elevated tee shot.
- The fairway slopes gently toward the beach.
- Players must decide how aggressively to challenge the sandy shoreline.
- The approach plays slightly uphill toward a green tucked beside the natural arch.

The beach is playable sand in its upper reaches, with ocean beyond it.

**The visual signature:** During the flyover, the camera descends through the natural stone arch before turning back toward the green, revealing the entire beach.

This could be a postcard for AstraLinks.

---

# 13 — Whale's Back
### Par 4 · 282 yards

*The temptation.*

A short, potentially drivable par four played along the spine of a massive rounded granite peninsula.

Imagine a whale surfacing from the Atlantic, with a strip of brilliant green grass growing along its back.

Ocean on both sides. Almost no trees. Long golden grass blowing sideways. A handful of ancient, twisted pines clinging to the rocks.

Out at sea, the occasional whale surfaces and disappears beneath the water.

**The golf**

The green is tantalizingly close, especially from an elevated tee with a following wind.

- A controlled iron leaves a straightforward wedge.
- A full driver can catch a steep downslope and run toward the green.
- The fairway narrows considerably near the putting surface.
- Both sides fall away toward the Atlantic.

A small, deep bunker protects the direct line to the flag.

**The visual signature:** From the tee, the entire hole appears to float between two oceans.

This is the hole where multiplayer friendships start to deteriorate.

---

# 14 — The Bellows
### Par 3 · 138 yards

## The signature hole of the back nine.

This is where your reference image comes to life.

Two enormous blades of dark, jagged granite extend into the Atlantic, forming a narrow, funnel-shaped chasm. Incoming swells are forced into the opening and explode upward against the rocks.

The green sits across the chasm on a small elevated piece of land, surrounded by black granite and windswept spruce.

Behind it, a dark, approaching storm fills the horizon. A break in the clouds illuminates the green.

### The wave

I want this to be an actual event that players stop to watch.

1. The water retreats between the rocks, exposing wet, dark granite.
2. A large swell builds just offshore.
3. The swell enters the narrowing channel.
4. **An enormous wall of white water erupts 60–80 feet into the air.**
5. Fine mist blows across the cliff face.
6. Sheets of water cascade down the rocks, leaving streams of white foam.

Occasionally, a particularly large wave erupts above the height of the green.

There should be a deep, distant rumble before the impact, followed by the enormous crash and the softer sound of retreating water.

### The golf

A relatively short iron across the chasm, with a diagonally oriented green.

- The left side offers a generous landing area.
- The flag sits toward the exposed right edge.
- A small rear bank can feed an overhit shot back toward the hole.
- Anything short disappears into the boiling Atlantic.

The wave would be positioned slightly to the side of the primary shot line so players can enjoy the spectacle without losing sight of their ball.

I would keep the wave cosmetic. Nobody should lose a good shot because of a randomly timed animation.

**The visual signature:** Watching your ball travel toward the illuminated green as a colossal wave explodes against the rocks beside it.

This is the hole I'd use in the game's trailer.

---

# 15 — The Blowdown
### Par 4 · 395 yards

*The silence after the storm.*

After the violence of The Bellows, we disappear into an ancient coastal spruce forest.

The ocean vanishes from sight. The sky becomes partially obscured by towering evergreens. Shafts of sunlight penetrate the canopy. Moss-covered boulders, ferns, exposed roots and fallen trees cover the forest floor.

A recent storm has carved a path through the forest, leaving enormous uprooted trees lying alongside the fairway.

A narrow woodland stream tumbles over rocks beside the green.

**The golf**

- A demanding dogleg left through tall trees.
- A large uprooted spruce marks the inside corner.
- A well-positioned drive opens a clear approach.
- An overly ambitious drive risks being blocked by the remaining trees.
- The green sits in a sheltered clearing surrounded by mossy rock formations.

**The visual signature:** Sunlight filtering through the trees and illuminating airborne mist above the stream.

You can still hear the occasional muffled crash of The Bellows through the forest.

This hole gives the player a chance to breathe.

---

# 16 — The Giant's Staircase
### Par 5 · 505 yards

*The roof of the course.*

You emerge from the forest onto the highest point on the island.

The entire Atlantic opens up beneath you.

The fairway descends across three enormous natural terraces of granite, each supporting its own section of playable grass. The terraces are connected by steep slopes, with fractured rock faces and deep ravines along their edges.

Far below, you can recognize the green at The Bellows and watch waves erupt against the rocks from above.

The storm is moving offshore. Sunlight breaks through the clouds in enormous shafts across the ocean.

**The golf**

This is a true strategic par five.

- The first terrace provides a wide, safe landing area.
- A perfectly struck drive can catch the descending slope toward the second terrace.
- The second shot presents a choice between following the staircase or attempting a spectacular diagonal carry across a rocky ravine.
- The final green sits on the lowest terrace, with a steep backstop and a dangerous front edge.

A perfectly played hole offers a genuine eagle opportunity.

**The visual signature:** A ball hanging in the air for what feels like forever, with hundreds of feet of exposed cliff and open ocean underneath it.

I'd give this hole the most dramatic elevation change in AstraLinks.

---

# 17 — The Looking Glass
### Par 3 · 190 yards

*Perfect stillness.*

This hole would be deliberately different from every other hole on the course.

An enclosed glacial pond sits just inland from the cliffs, protected from the Atlantic by a natural wall of granite. The surface is almost perfectly still.

Copper-colored birches, deep green spruce, exposed granite and the warm evening sky reflect in the water.

A small waterfall spills into the far side of the pond from a higher rock shelf.

The green extends into the pond like a peninsula.

**The golf**

A demanding long iron into a deep green with two raised sections separated by a shallow central depression.

- The front section offers a safe landing.
- The flag is positioned on the back section.
- A carefully judged running shot can cross the depression and climb toward the flag.
- A shot with too much backspin risks returning to the lower section.
- The left side provides a small bailout for players facing a strong headwind.

**The visual signature:** The reflection of the autumn trees, flag and pink evening sky is disturbed only by the waterfall and occasional concentric ripples.

After all that turbulent ocean water, the stillness should feel almost surreal.

---

# 18 — Last Light
### Par 4 · 440 yards

## The grand finale.

The sun is low on the horizon. The sky has turned amber, peach and violet. The Atlantic is covered in a shimmering path of reflected sunlight.

The tee sits on a high, exposed bluff overlooking the entire sound.

In the distance, familiar landmarks come into view.

- The striped lighthouse from Keeper's Back.
- The fishing village from the 10th.
- The schooner returning to harbor.
- The original clubhouse, now with warmly illuminated windows.
- The distant headland where The Bellows is still erupting.

The lighthouse beam begins sweeping across the water.

### The golf

A long, sweeping finishing hole that follows the coastline back toward the clubhouse.

The fairway bends around a final rocky bay.

A safe drive inland leaves a demanding long approach. A bold drive hugging the cliff edge earns a substantially shorter second shot.

The final approach plays toward a slightly elevated green protected by two deep bunkers and a steep ocean-facing slope.

I'd position the 18th green on the opposite side of the clubhouse from the ninth, with the two finishing greens visible from the same veranda.

Players completing a full 18 would return to the very place they passed halfway through their round.

### The final moment

When the last putt drops, the camera slowly rises behind the clubhouse.

The entire coastline comes into view. The lighthouse flashes. The schooner glides into the harbor. The sun disappears behind the distant headlands.

Then the final scorecard appears.

**I want finishing Tideline Links to feel like finishing a journey.**

---

## The complete back-nine scorecard

| Hole | Name | Par | Yards | Defining feature |
|---:|---|---:|---:|---|
| 10 | Lobsterman's Landing | 4 | 360 | Working fishing village |
| 11 | The Ebb | 5 | 535 | Exposed tidal estuary |
| 12 | Cathedral Beach | 4 | 415 | Natural sea arch and caves |
| 13 | Whale's Back | 4 | 282 | Drivable ocean peninsula |
| **14** | **The Bellows** | **3** | **138** | **Massive crashing wave** |
| 15 | The Blowdown | 4 | 395 | Ancient storm-damaged forest |
| 16 | The Giant's Staircase | 5 | 505 | Three descending cliff terraces |
| 17 | The Looking Glass | 3 | 190 | Reflective glacial pond |
| 18 | Last Light | 4 | 440 | Sunset clubhouse return |
| | **Back nine** | **36** | **3,260** | |
| | Front nine | 36 | 3,240 | |
| | **Tideline Links** | **72** | **6,500** | |

## The visual progression

| Holes | Atmosphere | Dominant colors |
|---|---|---|
| 10–11 | Warm afternoon | Turquoise, gold, weathered reds |
| 12–13 | Exposed Atlantic | Deep blue, ivory, emerald |
| 14 | Offshore storm | Steel gray, black granite, brilliant white |
| 15 | Sheltered forest | Moss, pine, filtered sunlight |
| 16 | Clearing storm | Silver, deep blue, sunbeams |
| 17 | Golden hour | Copper, amber, rose |
| 18 | Sunset | Peach, violet, molten gold |

The lighting would be authored individually for each hole so every player experiences the same progression, regardless of how quickly they play.

---

## Where I would invest the most effort

Having reviewed the existing course, I'd prioritize four visual improvements that could elevate the entire experience.

1. **Ocean physics and wave animation.** Build upon the existing animated foam and spray system with substantial three-dimensional breaking waves, cascading water and drifting mist.
2. **More varied rock formations.** Introduce tilted granite slabs, fractured ledges, overhangs, caves and natural arches alongside the existing columnar cliffs.
3. **Atmospheric lighting.** Give individual holes distinct skies, cloud formations, sunlight direction, shadows and water reflections.
4. **Cinematic flyovers.** Design a unique opening camera sequence for every hole, with carefully choreographed reveals of its defining feature.

My personal favorites would be **12, 14, 16 and 18**. Those are the four holes I'd expect people to screenshot and share.

And I would build **The Bellows first**. It's the most technically ambitious piece of the proposal, and establishing its visual quality would set the standard for everything that follows.
