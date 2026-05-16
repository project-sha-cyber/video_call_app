# Video Call App

A lightweight video‑calling web application built with **Node.js + Socket.io** for signaling and **WebRTC** for peer‑to‑peer media.

## Features
- Create or join a room via a generated URL (`?room=<id>`)
- Real‑time video/audio with optional screen‑share
- Text chat alongside video streams
- Premium dark‑mode UI with smooth gradients and micro‑animations
- Simple local development (`npm start`) and ready for production deployment

## Project Structure
```
video_call_app/
├─ server/                # Signaling server (Node + Express + Socket.io)
│   ├─ package.json
│   └─ server.js
├─ client/                # Front‑end (HTML, CSS, vanilla JS)
│   ├─ index.html
│   ├─ style.css
│   └─ app.js
└─ README.md              # This file
```

## Prerequisites
- **Node.js** v18 or newer (https://nodejs.org/)
- A modern browser with WebRTC support (Chrome, Firefox, Edge, Safari)

## Setup & Run Locally
```bash
# Navigate to the project folder
cd d:/Antigravity/Project001/video_call_app/server

# Install dependencies
npm install

# Start the signaling server
npm start
```
The server will listen on **http://localhost:3000** and serve the client files automatically.

Open two browser windows (or two devices on the same network) and navigate to:
```
http://localhost:3000
```
A new room will be created automatically. Copy the generated link (top‑right) and open it in the second window to join the same call.

## Development Tips
- **Screen‑share** works only over HTTPS or `localhost` due to browser security.
- To test across devices on your LAN, replace `localhost` with your machine’s local IP address (e.g., `http://192.168.1.23:3000`).
- When you are ready to deploy, you can host the `server` folder on any Node‑compatible platform (Railway, Render, Fly.io, etc.) – the client is served as static assets.

## Future Enhancements (optional)
- Add a TURN server (coturn) for better NAT traversal.
- Persist chat history in a lightweight DB (SQLite, lowdb).
- Introduce authentication or password‑protected rooms.
- Deploy as a serverless function (e.g., Vercel Edge) with a separate signaling service.

---
*Built with love for a premium, modern experience.*
