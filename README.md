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
- `npm run build` produces `dist/`. Static hosting supports solo, practice and local course building. Multiplayer needs the WebSocket server at `/socket`. Rounds live in memory and there is no shared score database yet.

See [asset credits](public/golf/CREDITS.txt) and [license](LICENSE).
