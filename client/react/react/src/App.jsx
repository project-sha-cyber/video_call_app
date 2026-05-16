import React, { useState, useEffect, useRef } from 'react';
// Connect to the signaling server (adjust host if deploying remotely)
const socketServerUrl = process.env.NODE_ENV === 'development' ? 'http://localhost:3000' : window.location.origin;
import { io } from 'socket.io-client';
import './index.css';

// Utility to generate a short UUID for room ids
function generateRoomId() {
  return ([1e7]+-1e3+-4e3+-8e3+-1e11).replace(/[018]/g, c =>
    (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16)
  );
}

const ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' }
];

function App() {
  const [roomId, setRoomId] = useState(() => {
    const param = new URLSearchParams(window.location.search).get('room');
    return param || generateRoomId();
  });
  const [socket, setSocket] = useState(null);
  const [messages, setMessages] = useState([]);
  const [audioEnabled, setAudioEnabled] = useState(true);
  const [videoEnabled, setVideoEnabled] = useState(true);
  const [isScreenSharing, setIsScreenSharing] = useState(false);

  const localVideoRef = useRef(null);
  const remoteVideoRef = useRef(null);
  const peerRef = useRef(null);
  const localStreamRef = useRef(null);
  const screenStreamRef = useRef(null);
  const candidatesQueue = useRef([]);

  // Update URL if we generated a new room
  useEffect(() => {
    if (!new URLSearchParams(window.location.search).get('room')) {
      const newUrl = `${window.location.pathname}?room=${roomId}`;
      window.history.replaceState(null, '', newUrl);
    }
  }, [roomId]);

  // Initialise media and socket
  useEffect(() => {
    let s;
    async function init() {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
        localStreamRef.current = stream;
        if (localVideoRef.current) {
          localVideoRef.current.srcObject = stream;
          localVideoRef.current.muted = true; // prevent echo
        }
        
        s = io(socketServerUrl, { transports: ['websocket'] });
        setSocket(s);
        
        s.on('connect', () => {
          s.emit('join-room', roomId);
        });
      } catch (e) {
        console.error('Media error', e);
        alert('Could not get camera/microphone. Please check permissions.');
      }
    }
    init();

    return () => {
      if (s) s.disconnect();
      if (localStreamRef.current) localStreamRef.current.getTracks().forEach(t => t.stop());
      if (screenStreamRef.current) screenStreamRef.current.getTracks().forEach(t => t.stop());
      if (peerRef.current) peerRef.current.close();
    };
  }, [roomId]);

  // Signalling handlers
  useEffect(() => {
    if (!socket) return;

    const handleUserJoined = async () => {
      if (peerRef.current) peerRef.current.close(); // Reset if already exists
      candidatesQueue.current = [];
      await startCall(true);
    };

    const handleSignal = async ({ from, data }) => {
      if (!peerRef.current) createPeer();

      try {
        if (data.type === 'offer') {
          await peerRef.current.setRemoteDescription(new RTCSessionDescription(data.sdp));
          const answer = await peerRef.current.createAnswer();
          await peerRef.current.setLocalDescription(answer);
          socket.emit('signal', { roomId, data: { type: 'answer', sdp: answer } });
          processQueuedCandidates();
        } else if (data.type === 'answer') {
          await peerRef.current.setRemoteDescription(new RTCSessionDescription(data.sdp));
          processQueuedCandidates();
        } else if (data.type === 'candidate') {
          if (peerRef.current.remoteDescription) {
            await peerRef.current.addIceCandidate(new RTCIceCandidate(data.candidate));
          } else {
            candidatesQueue.current.push(data.candidate);
          }
        }
      } catch (err) {
        console.error("Signal error", err);
      }
    };

    const handleChat = ({ message, sender, timestamp }) => {
      setMessages(prev => [...prev, { message, sender: 'Peer', timestamp }]);
    };

    socket.on('user-joined', handleUserJoined);
    socket.on('signal', handleSignal);
    socket.on('chat-message', handleChat);

    return () => {
      socket.off('user-joined', handleUserJoined);
      socket.off('signal', handleSignal);
      socket.off('chat-message', handleChat);
    };
  }, [socket, roomId]);

  const processQueuedCandidates = async () => {
    for (let c of candidatesQueue.current) {
      try {
        await peerRef.current.addIceCandidate(new RTCIceCandidate(c));
      } catch (e) {
        console.error(e);
      }
    }
    candidatesQueue.current = [];
  };

  const createPeer = () => {
    const pc = new RTCPeerConnection(ICE_SERVERS);
    pc.onicecandidate = e => {
      if (e.candidate && socket) {
        socket.emit('signal', { roomId, data: { type: 'candidate', candidate: e.candidate } });
      }
    };
    pc.ontrack = e => {
      if (remoteVideoRef.current) {
        remoteVideoRef.current.srcObject = e.streams[0];
      }
    };
    // add local tracks
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach(track => pc.addTrack(track, localStreamRef.current));
    }
    peerRef.current = pc;
    return pc;
  };

  const startCall = async (initiator) => {
    const pc = createPeer();
    if (initiator) {
      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        socket.emit('signal', { roomId, data: { type: 'offer', sdp: offer } });
      } catch (e) {
        console.error("Offer error", e);
      }
    }
  };

  const sendMessage = (msg) => {
    if (!socket) return;
    socket.emit('chat-message', { roomId, message: msg, sender: socket.id });
    setMessages(prev => [...prev, { message: msg, sender: 'You', timestamp: Date.now() }]);
  };

  const toggleAudio = () => {
    if (!localStreamRef.current) return;
    const enabled = !audioEnabled;
    setAudioEnabled(enabled);
    localStreamRef.current.getAudioTracks().forEach(t => t.enabled = enabled);
  };

  const toggleVideo = () => {
    if (!localStreamRef.current) return;
    const enabled = !videoEnabled;
    setVideoEnabled(enabled);
    localStreamRef.current.getVideoTracks().forEach(t => t.enabled = enabled);
  };

  const startScreenShare = async () => {
    if (isScreenSharing) return;
    try {
      const screen = await navigator.mediaDevices.getDisplayMedia({ video: true });
      screenStreamRef.current = screen;
      const screenTrack = screen.getVideoTracks()[0];
      
      if (peerRef.current) {
        const sender = peerRef.current.getSenders().find(s => s.track && s.track.kind === 'video');
        if (sender) await sender.replaceTrack(screenTrack);
      }
      
      if (localVideoRef.current) localVideoRef.current.srcObject = screen;
      setIsScreenSharing(true);

      screenTrack.onended = async () => {
        stopScreenShare();
      };
    } catch (e) { console.error('Screen share error', e); }
  };

  const stopScreenShare = async () => {
    if (!isScreenSharing) return;
    const camTrack = localStreamRef.current?.getVideoTracks()[0];
    
    if (peerRef.current && camTrack) {
      const sender = peerRef.current.getSenders().find(s => s.track && s.track.kind === 'video');
      if (sender) await sender.replaceTrack(camTrack);
    }
    
    if (localVideoRef.current && localStreamRef.current) {
      localVideoRef.current.srcObject = localStreamRef.current;
    }
    
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach(t => t.stop());
      screenStreamRef.current = null;
    }
    setIsScreenSharing(false);
  };

  const leaveRoom = () => {
    if (socket) socket.disconnect();
    if (peerRef.current) peerRef.current.close();
    if (localStreamRef.current) localStreamRef.current.getTracks().forEach(t => t.stop());
    if (screenStreamRef.current) screenStreamRef.current.getTracks().forEach(t => t.stop());
    window.location.href = window.location.pathname;
  };

  const copyLink = () => {
    navigator.clipboard.writeText(window.location.href);
    alert("Link copied to clipboard!");
  };

  return (
    <div className="app-container">
      <header className="app-header">
        <h1>🟢 Video Call</h1>
        <div className="room-info">
          <span id="room-id-display">Room: {roomId}</span>
          <button onClick={copyLink} className="btn small">Copy Link</button>
        </div>
      </header>

      <main className="main-content">
        <section className="video-section">
          <video ref={localVideoRef} autoPlay muted playsInline />
          <video ref={remoteVideoRef} autoPlay playsInline />
        </section>
        <aside className="chat-section">
          <div className="chat-messages">
            {messages.map((msg, i) => (
              <div key={i} className="msg">
                <span className="sender">{msg.sender}</span> <span className="time">[{new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}]</span>: {msg.message}
              </div>
            ))}
          </div>
          <ChatForm sendMessage={sendMessage} />
        </aside>
      </main>

      <footer className="app-footer">
        <button onClick={toggleAudio} className={`btn control ${!audioEnabled ? 'danger' : ''}`}>{audioEnabled ? '🎤 Mute' : '🎤 Unmute'}</button>
        <button onClick={toggleVideo} className={`btn control ${!videoEnabled ? 'danger' : ''}`}>{videoEnabled ? '📹 Off' : '📹 On'}</button>
        <button onClick={isScreenSharing ? stopScreenShare : startScreenShare} className={`btn control ${isScreenSharing ? 'active' : ''}`}>
            {isScreenSharing ? '🛑 Stop Share' : '🖥️ Share Screen'}
        </button>
        <button onClick={leaveRoom} className="btn control danger">🚪 Leave</button>
      </footer>
    </div>
  );
}

function ChatForm({ sendMessage }) {
  const [input, setInput] = useState('');
  const handleSubmit = (e) => {
    e.preventDefault();
    const val = input.trim();
    if (val) { sendMessage(val); setInput(''); }
  };
  return (
    <form className="chat-form" onSubmit={handleSubmit}>
      <input type="text" placeholder="Type a message..." value={input} onChange={e => setInput(e.target.value)} required />
      <button type="submit" className="btn">Send</button>
    </form>
  );
}

export default App;
