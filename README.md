# AstraLinks

Browser golf on the Maine coast. Play Tideline Links or Coastal Nine, practice individual holes, build your own courses, or share a two-player round over a local network.

![AstraLinks clubhouse](docs/clubhouse.jpg)

## Run locally

Use Node.js 22.12+ and a WebGL 2 browser with hardware acceleration enabled.

```sh
npm ci
npm start
```

Open http://127.0.0.1:3002/ for the clubhouse. For two players on a trusted LAN, select **Two-player LAN** and open the invite on the second device. The host supports one shared two-player room. Use `HOST=127.0.0.1 npm start` for local-only access or set `PORT` to change the port.

## Play

Choose **Courses** to switch courses, or **Practice** to start at any hole. Press V to fly over the hole. Use the on-screen controls or Space to time a swing. Course Builder saves to the current browser and origin.

## Development

- `npm run dev` starts Vite. Run the Node host alongside it for LAN play.
- `npm test` runs game simulation, camera, animation and multiplayer tests.
- `npx playwright install chromium` then `npm run test:browser` checks the built game.
- `npm run build` produces `dist/`. Static hosting supports solo, practice and local course building. Multiplayer needs the WebSocket server at `/socket`. World Rankings requires the Node host.

See [asset credits](public/golf/CREDITS.txt) and [license](LICENSE).


## World Rankings (local preview)

Choose **World Rankings**, pick Tideline Links or Coastal Nine, then claim a public username and play all nine. Select **Finish round** to post. Each leaderboard shows the top 50 personal bests, plus your own rank. Tied scores share a place. Solo, practice, custom courses and LAN games stay unranked.

This prototype remembers one player per browser origin with a local access token. There is no recovery or cross-device login yet. Clearing site data loses access. The host keeps names, token hashes and best scores in `data/players.json` outside the public build. Use a persistent directory via `ASTRALINKS_DATA` for a single server process. Restarting the host or starting a new ranked game invalidates an unfinished round.

The server replays shots against the original course and issued winds before posting scores. It cannot distinguish a human from scripted inputs. Keep this preview on a trusted network while account recovery, abuse controls and hosted storage are pending.
