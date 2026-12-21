# Online multiplayer setup

The game now has private online 1v1 rooms. The web app stays on Vercel; the room and match relay runs as a separate long lived Node service because it needs persistent WebSocket connections.

## Try it on one computer

1. Install dependencies with `npm install`.
2. In one terminal, run `npm run start:multiplayer`.
3. In another terminal, run `npm run dev`.
4. Open the game in two browser windows. Create a room in one and join its code in the other.

## Make it reachable by friends

Deploy this repository as a Node web service on a host that supports persistent WebSockets. Set its start command to `npm run start:multiplayer`. The service listens on `PORT` (default `3100`) and exposes `GET /health` plus WebSockets at `/multiplayer`.

Set `GAME_ORIGINS` on the service to the exact web app origins allowed to connect, comma separated. Example: `https://your-project.vercel.app,https://your-custom-domain.com`.

In Vercel, add `VITE_MULTIPLAYER_SERVER_URL` with the service's public HTTPS origin, for example `https://your-game-server.example.com`, then redeploy the web app. The browser client changes that to secure WebSockets automatically.

Room state currently lives in server memory. A server restart closes active rooms. This first version supports private 1v1 play; doubles, a shared multi-court plaza, voice chat, and room recovery after a server restart are not implemented yet.
