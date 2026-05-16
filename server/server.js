const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*', methods: ['GET', 'POST'] },
});

// Serve static client files
app.use(express.static(path.join(__dirname, '..', 'client')));

io.on('connection', (socket) => {
  console.log('🔌 New client connected:', socket.id);

  // Join a room (roomId is provided by client)
  socket.on('join-room', (roomId) => {
    socket.join(roomId);
    console.log(`👥 Socket ${socket.id} joined room ${roomId}`);
    // Notify others in the room about new participant
    socket.to(roomId).emit('user-joined', socket.id);
  });

  // Relay signaling data
  socket.on('signal', ({ roomId, data }) => {
    socket.to(roomId).emit('signal', { from: socket.id, data });
  });

  // Text chat messages
  socket.on('chat-message', ({ roomId, message, sender }) => {
    socket.to(roomId).emit('chat-message', { message, sender, timestamp: Date.now() });
  });

  // Screen‑share events (optional – just a flag to inform peers)
  socket.on('screen-share-start', (roomId) => {
    socket.to(roomId).emit('screen-share-start', socket.id);
  });

  socket.on('disconnect', () => {
    console.log('❌ Socket disconnected:', socket.id);
    // Broadcast leaving to all rooms the socket was in
    socket.rooms.forEach((room) => {
      if (room !== socket.id) {
        socket.to(room).emit('user-left', socket.id);
      }
    });
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`🚀 Server listening on http://localhost:${PORT}`));
