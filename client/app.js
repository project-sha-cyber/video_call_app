// app.js – WebRTC + Socket.io client logic
// -------------------------------------------------
// This script handles:
//  • Room creation/join via URL param
//  • Socket.io signaling (join-room, signal, chat-message)
//  • WebRTC peer connection & media streams
//  • Screen‑share replacement of video track
//  • UI interactions (chat, mute, video toggle, leave)

const socket = io(); // connects to same origin (http://localhost:3000)

// ----- Helper: generate random UUID (v4) -----
function generateRoomId() {
  // simple crypto‑based UUID v4
  return ([1e7]+-1e3+-4e3+-8e3+-1e11).replace(/[018]/g, c =>
    (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16)
  );
}

// ----- Grab UI elements -----
const localVideo = document.getElementById('local-video');
const remoteVideo = document.getElementById('remote-video');
const roomDisplay = document.getElementById('room-id-display');
const copyBtn = document.getElementById('copy-room');
const chatForm = document.getElementById('chat-form');
const chatInput = document.getElementById('chat-input');
const chatMessages = document.getElementById('chat-messages');
const muteBtn = document.getElementById('toggle-audio');
const videoBtn = document.getElementById('toggle-video');
const screenBtn = document.getElementById('screen-share');
const leaveBtn = document.getElementById('leave-room');

let roomId = new URLSearchParams(window.location.search).get('room');
if (!roomId) {
  roomId = generateRoomId();
  window.location.replace(`${window.location.pathname}?room=${roomId}`);
}
roomDisplay.textContent = `Room: ${roomId}`;

copyBtn.addEventListener('click', () => {
  navigator.clipboard.writeText(window.location.href);
});

// ----- Media handling -----
let localStream = null;
let peerConnection = null;
let screenStream = null;
const iceConfig = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] };

async function initLocalMedia() {
  try {
    localStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
    localVideo.srcObject = localStream;
  } catch (e) {
    alert('❗ Unable to access camera/mic');
    console.error(e);
  }
}

function createPeerConnection() {
  peerConnection = new RTCPeerConnection(iceConfig);

  // Add local tracks
  localStream.getTracks().forEach(track => peerConnection.addTrack(track, localStream));

  // Remote track handling
  peerConnection.ontrack = e => {
    // The remote stream may have multiple tracks; we just set the first
    if (!remoteVideo.srcObject) {
      remoteVideo.srcObject = e.streams[0];
    }
  };

  // ICE candidate forwarding
  peerConnection.onicecandidate = event => {
    if (event.candidate) {
      socket.emit('signal', { roomId, data: { type: 'candidate', candidate: event.candidate } });
    }
  };
}

async function startCall(isInitiator) {
  createPeerConnection();
  if (isInitiator) {
    const offer = await peerConnection.createOffer();
    await peerConnection.setLocalDescription(offer);
    socket.emit('signal', { roomId, data: { type: 'offer', sdp: offer } });
  }
}

// ----- Socket.io events -----
socket.emit('join-room', roomId);

socket.on('user-joined', async (socketId) => {
  console.log('🟢 Peer joined:', socketId);
  // If we are the first in the room we act as initiator
  if (peerConnection === null) {
    await startCall(true);
  }
});

socket.on('signal', async ({ from, data }) => {
  if (!peerConnection) createPeerConnection();
  if (data.type === 'offer') {
    await peerConnection.setRemoteDescription(new RTCSessionDescription(data.sdp));
    const answer = await peerConnection.createAnswer();
    await peerConnection.setLocalDescription(answer);
    socket.emit('signal', { roomId, data: { type: 'answer', sdp: answer } });
  } else if (data.type === 'answer') {
    await peerConnection.setRemoteDescription(new RTCSessionDescription(data.sdp));
  } else if (data.type === 'candidate') {
    try {
      await peerConnection.addIceCandidate(data.candidate);
    } catch (e) { console.error('❗ ICE candidate error', e); }
  }
});

socket.on('chat-message', ({ message, sender, timestamp }) => {
  const div = document.createElement('div');
  div.className = 'msg';
  const time = new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  div.innerHTML = `<span class="sender">${sender}</span> <span class="time">[${time}]</span>: ${message}`;
  chatMessages.appendChild(div);
  chatMessages.scrollTop = chatMessages.scrollHeight;
});

// ----- Chat UI -----
chatForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const msg = chatInput.value.trim();
  if (!msg) return;
  socket.emit('chat-message', { roomId, message: msg, sender: socket.id });
  chatInput.value = '';
});

// ----- Media Controls -----
let audioEnabled = true;
let videoEnabled = true;

muteBtn.addEventListener('click', () => {
  audioEnabled = !audioEnabled;
  localStream.getAudioTracks().forEach(t => t.enabled = audioEnabled);
  muteBtn.textContent = audioEnabled ? '🎤 Mute' : '🎤 Unmute';
});

videoBtn.addEventListener('click', () => {
  videoEnabled = !videoEnabled;
  localStream.getVideoTracks().forEach(t => t.enabled = videoEnabled);
  videoBtn.textContent = videoEnabled ? '📹 Off' : '📹 On';
});

// ----- Screen Share -----
screenBtn.addEventListener('click', async () => {
  if (!screenStream) {
    try {
      screenStream = await navigator.mediaDevices.getDisplayMedia({ video: true });
      const screenTrack = screenStream.getVideoTracks()[0];
      // Replace the video track being sent
      const sender = peerConnection.getSenders().find(s => s.track.kind === 'video');
      await sender.replaceTrack(screenTrack);
      screenBtn.textContent = '🖥️ Stop Share';
      socket.emit('screen-share-start', roomId);
      // When user stops sharing, revert to camera
      screenTrack.onended = async () => {
        const camTrack = localStream.getVideoTracks()[0];
        await sender.replaceTrack(camTrack);
        screenStream = null;
        screenBtn.textContent = '🖥️ Share Screen';
      };
    } catch (e) {
      console.error('Screen share error', e);
    }
  } else {
    // Manual stop (rare, because onended handles it)
    screenStream.getTracks().forEach(t => t.stop());
    screenStream = null;
    const camTrack = localStream.getVideoTracks()[0];
    const sender = peerConnection.getSenders().find(s => s.track.kind === 'video');
    await sender.replaceTrack(camTrack);
    screenBtn.textContent = '🖥️ Share Screen';
  }
});

// ----- Leave Room -----
leaveBtn.addEventListener('click', () => {
  // Close connections gracefully
  socket.disconnect();
  if (peerConnection) peerConnection.close();
  // Stop all local tracks
  localStream.getTracks().forEach(t => t.stop());
  window.location.href = window.location.pathname; // back to clean URL
});

// Initialize everything
initLocalMedia();
