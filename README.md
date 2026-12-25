# AstraLinks

Play either nine or the full 18 at Tideline Links on the Maine coast or [Timberfall Ridge](docs/timberfall-ridge.md) in the Canadian Rockies. Tee off at Stormbreak Cove, take on the Daily Hole, or try to beat a friend's score in the same wind. The local edition also includes Course Builder and two-player LAN matches.

![AstraLinks at Stormbreak Cove](public/art/astralinks.jpg)

## Run locally

Install [Node.js 24 LTS](https://nodejs.org/) with npm and [Git](https://git-scm.com/). Node 22.13+ also works. Use a browser with WebGL 2 and hardware acceleration enabled. No API key, cloud account or separate database setup is required.

```sh
git clone https://github.com/gnulnx/AstraLinks.git
cd AstraLinks
npm ci
npm start
```

If you downloaded a ZIP, extract it and run the last two commands in the folder containing `package.json`.

Open [the clubhouse](http://127.0.0.1:3002/) or [practice Stormbreak Cove](http://127.0.0.1:3002/?practice=stormbreak). Select **Quick Play**. Press **Space** three times to start your swing, set power and strike the ball. Keep the terminal open while playing. **Ctrl+C** stops the server. Run `npm start` to play again.

### Local options

The local server listens on all network interfaces by default. Use it on a trusted network. Set these variables before starting the game. Restart with `npm start` after changing them so the menu and server agree.

| Variable | Default | What to change |
| --- | --- | --- |
| `HOST` | `0.0.0.0` | Use `127.0.0.1` to limit access to this computer. |
| `PORT` | `3002` | If you see `EADDRINUSE`, choose another port such as `3003` and open the printed address. |
| `ASTRALINKS_LAN` | `1` | Set to `0` to disable **Play a friend**, shared rooms and the WebSocket endpoint. |
| `ASTRALINKS_BUILDER` | `1` | Set to `0` to hide Course Builder and custom courses. |

For example, to play on one computer with both local extras off, use this command on macOS or Linux.

```sh
HOST=127.0.0.1 ASTRALINKS_LAN=0 ASTRALINKS_BUILDER=0 npm start
```

In Windows PowerShell, set the same options in the current terminal.

```powershell
$env:HOST = '127.0.0.1'
$env:ASTRALINKS_LAN = '0'
$env:ASTRALINKS_BUILDER = '0'
npm start
```

For **two players**, leave LAN enabled and connect both devices to the same network. Select **Play a friend** and open the invite on the second device. If it cannot connect, check that the invite uses the host computer’s LAN address, the firewall allows Node on your private network and the Wi-Fi allows devices to talk to each other.

If startup fails on `node:sqlite`, check `node --version`, install Node 24 and run `npm ci` again. If the clubhouse loads but the course is blank, enable graphics acceleration and restart the browser.

## Play

- **Swing** with Space or the swing button. Tap to start, again near the gold tick for power and once more at the green line for accuracy. Aim with left and right, change clubs with up and down, and enter full screen with F.
- **Fly over the hole** with V or the flyover button. The camera lifts from your current shot and follows the remaining hole to the green. Tap again or press Escape to return to the same aim and club.
- **Courses** shows one card per course. Choose Front 9, Back 9, All 18 or Play course for Quick Play. Change the mode above the card for ranked or friend play. Practice shows one nine at a time.
- **Quick Play** saves one round on this device. Resume or discard it from the clubhouse. If you already have a round with strokes, starting a new one offers **Resume round**, **Replace round** or **Cancel**. After you choose Replace, your first stroke replaces the old save. You can still back out at the tee.
- **Practice** starts the hole you select immediately. Return to the clubhouse to replay that hole or start Quick Play or Play Ranked. Practice leaves your saved round intact. After a round, copy or share your result, or save an illustrated scorecard. Links for Tideline practice and all built-in rounds include the wind conditions and a score to beat. Challenges are unranked. Custom courses are local to this browser and origin. Use the builder’s JSON export to transfer one.
- **Putting lab** in Practice lets you repeat six putts at Cranberry Bog. Open **HUD options** in the lab or below the map with the putter selected. **Cup up** starts on. **Low view** looks down the ball-to-cup line on the green. To read the ground alone, press H to hide or restore the controls. The browser saves your choices and last lab start for this site. Players sharing a browser profile share these settings. With storage blocked, changes last until the page closes or reloads.
- **Play a friend** (local only) uses the current course or practice hole. Create a link and send it privately. The second player must select Join match. An unused link lasts 30 minutes. Both players see the same shots. Refresh in the same tab to reclaim your seat within two minutes of disconnecting. Leaving ends the match for both players. Private matches expire after 12 hours.
- **Daily Hole** rotates through the front nine of Tideline at midnight UTC. Everyone faces the same wind. Choose a public nickname for one official attempt per day. Each accepted swing is saved on the server, so reopening the daily board resumes play. Practice is unlimited. A link to a previous day opens unranked practice.
- **Play Ranked** lets you preview a course and choose a format before you select **Tee off**. Pick a public nickname the first time. Resume within seven days from the clubhouse or leaderboard. The server verifies completed holes. You need the same browser and storage to recover mid-hole shots. To find a round with no strokes, select its course and format in Play Ranked.
- **Discard** beside a saved round asks for confirmation. Discarding a ranked round ends it across devices without starting another one. Posted scores stay on the leaderboard. You can also choose **Discard round** on the leaderboard. If the server can’t confirm a discard, **Hide on this device** removes just that clubhouse prompt. Daily Hole attempts are separate.
- **Leaderboard** groups standings by course, then format. Each board shows the top 50 personal bests and your own rank. Tied scores share a place. The server replays your shots using the original course and wind, then posts your total automatically. If the connection drops at the finish, use **Retry** on the card or **Confirm score** after reloading.
- **All 18** on Tideline Links or Timberfall Ridge counts on three boards. Your verified Front 9 posts at the turn and stays if you discard the round. Select the Front 9 result to peek at the leaders. Finish hole 18 to post the Back 9 and full total. Tap any result on the final card to visit its standings. Each best is independent. Two separate nines never combine into an 18-hole score. Previously completed rounds keep their original records.
- **Hole standings** are available from the leaderboard’s hole selector and between holes on the scorecard. Each verified hole posts independently. All formats, including Daily Hole, share records for the same physical hole. Quick Play, practice and friend rounds show a comparison without submitting a score.
- **Top Shots** plays a continuous reel with pause, next and exit controls. The public reel features one server-verified highlight per hole. The browser also keeps the last eight unranked highlights on built-in holes for this device. Two labelled exhibition aces play if both lists are empty. Press Escape to leave the reel or skip an instant replay. Reduced-motion mode skips automatic replays.

### Profiles and saves

Open **Profile** from the clubhouse, or tap the golfer portrait on a phone. Choose Grant, Maya, Kai or Liv. Drag the preview to turn, or focus it and use the arrow keys. Select **Use** to confirm. The choice changes your appearance only. Every golfer uses the same swing, clubs, physics and camera.

Guests keep their choice in this browser. **Create ranked profile** claims a public nickname without starting a round. Ranked players keep their golfer when restoring their account on another device. Under **Personal bests**, tap a score to open its leaderboard. The number next to # is the current rank. An empty cell with a dash means no score has been posted yet.

The hole leaderboard stores one best score per player and physical hole. A better score replaces the old one. Older round totals cannot be split into per-hole scores, so the new boards start empty. Public replays store the timed ball path, wind and shot metadata, up to 32 KiB of shot data per hole. The game draws every frame locally. For the current 45 holes this caps public shot data at 1,440 KiB before database overhead. The existing hosted Daily Hole records are keyed by date and player and have no automatic expiry. Monitor those separately as participation grows.

Each server has its own rankings and player profiles. Local scores stay on your own server. Use the same browser and address when returning to a save. Switching between `localhost` and `127.0.0.1` gives you separate browser storage.

Choose **Get recovery code** in Profile or on the leaderboard after choosing a nickname. Store the code privately before clearing browser data. On another device, open **Profile**, select **Restore player** and enter the code. This signs out the old browser and consumes the code. Generate a fresh code after restoring. Names and scores are public. A browser stores the player token, solo save and custom courses locally.

Keep `ASTRALINKS_DATA` (default `data/`) private, writable and persistent. Back up this directory with the server stopped. The Node host uses `clubhouse.sqlite` for profiles, best scores and active tickets. On first startup it imports existing `players.json` names, token hashes and scores once, leaving the file intact. Private match snapshots live in `matches/`. Use a separate temporary data directory when testing.

## Builds and hosting

| Build | Solo, practice, challenges and PNG cards | Daily Hole and rankings | LAN and Course Builder |
| --- | --- | --- | --- |
| `npm start` (local Node host) | Yes | Local SQLite | On by default |
| `npm run build:site` (OpenAI Sites) | Yes | Hosted D1 | Disabled |
| `npm run build:static` (static hosting) | Yes | Disabled | Disabled |

The hosted and static builds exclude the local controls even if their flags are set. Friends on different networks can share a score challenge or compete on the Daily Hole. A link works only for people who can access the host that created it.

- **Local** — `npm run build` writes `dist/`. Run `node server/host.js` to serve the built game. Use `npm start` to build and serve in one step.
- **OpenAI Sites** — `npm run build:site` writes browser assets and the Worker to `dist-site/`. In a Sites checkout use `ASTRALINKS_SITE_BUILD=1` to write `dist/client` and `dist/server`. Bind D1 as `DB` and apply the migrations in `drizzle/`. The Worker serves the clubhouse and rankings API. It stores player names, hashed credentials, round state, scores and highlight trajectories. Course files and solo saves stay in the browser. Never upload a local `data/` directory.
- **Static** — serve `dist-static/` from the web root. Set `ASTRALINKS_PUBLIC_ORIGIN` to the destination HTTPS origin when building for absolute social preview links.

## Development

The [golfer art pipeline](art/golfers/README.md) uses Blender offline. The playable models and their portraits are checked in, so normal builds only need the usual JavaScript dependencies.

`npm run dev` starts Vite. Run the Node host alongside it for online features. `npm test` runs simulation, camera, rankings and multiplayer tests. Run `npx playwright install chromium` then `npm run test:browser` for browser flows. Run `npm run test:static` for the standalone game. Set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` to use an installed Chrome. After a production build, `node scripts/social-card.mjs` regenerates the preview image from the clubhouse. Rebuild afterwards.

### Phone checks and staging

Run the checks against a fresh Sites build with a temporary in-memory rankings database.

```sh
npx playwright install --with-deps chromium webkit
npm run test:phones
```

Use `npm run test:phones -- webkit` or `npm run test:phones -- chromium` for a single engine. The [browser workflow](.github/workflows/course-launch.yml) runs both on pull requests and pushes to `main`. It keeps the screenshots for 14 days. Local images go to `test-results/phones/`.

Playwright emulates Pixel and iPhone touch input at eight viewport sizes, including short screens with browser bars and landscape. Both engines open every Timberfall tee. The checks also cover the clubhouse, leaderboard, routes, ball clearance, rotation, a saved downhill recovery, two timed drives at The Trestle, putting and a three-tap bunker shot.

The preview serves the compiled Worker and client on loopback. Only the temporary in-memory database receives writes. The phone suite drops a panorama request, disconnects mid-swing and restores a solo round. It also checks recovery after lost replies for a Daily swing, a ranked hole, a discard and an 18-hole finish. A loaded solo round can continue during an outage. A cold start still needs the site, and server progress needs a connection. Run `node scripts/ranked-picker-check.mjs` after the Sites build to check all seven routes, browsing without a start, keyboard controls, reduced motion and the fallback for unavailable WebGL.

Run `npm run test:terrain` for the same 45-hole mesh check as CI. Add `-- --full` for the larger sweep. [The course handoff](docs/timberfall-ridge.md) has the shot recipes and performance notes.

Before merging a release, review the same build on the restricted staging Site. Check touch timing, rotation, audio, safe areas and sustained play on Android Chrome and iPhone Safari, plus mouse and keyboard on macOS and Windows. Review the stage separately from the public Site. These GitHub workflows run checks only. Keep the Sites project identities, audiences and databases separate.

See [asset credits](public/golf/CREDITS.txt) and [license](LICENSE). All builds include LICENSES.txt with the game, Three.js and font notices.
