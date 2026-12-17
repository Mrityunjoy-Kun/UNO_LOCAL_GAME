# UNO Party

## Run locally
1. Install Node.js (LTS).
2. Open this folder in a terminal.
3. Run `npm install`.
4. Run `npm start`.
5. Open `http://localhost:3000`.

## Audio
Use the **SOUND** button in the top bar to open audio settings. Sound effects and background music can be enabled or disabled independently, and each has its own volume slider. Browser audio is initialized after the first user interaction; if audio does not start, click the page once and check that the browser tab is not muted.

Audio is synthesized in the browser using the Web Audio API, so no external audio files or additional packages are required.

## Multiplayer
The host creates a room and shares the room code. Friends open the same server address and join with that code. For friends outside the same local network, deploy the Node.js app to a host that supports WebSocket connections.
