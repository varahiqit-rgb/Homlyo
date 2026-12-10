// ============================================================
// WebRTC helpers for Live Chat voice calls (audio only).
//
// Signalling is "non-trickle": each side gathers its network candidates
// first and then sends one complete session description through the REST
// API, so no WebSocket is needed. Audio flows browser to browser (through
// a TURN relay only if the server configures one); it never passes through
// HOMLYO's servers and is never recorded.
// ============================================================

import { getIceServers } from "../../../api/chatApi";

const FALLBACK_ICE = [{ urls: ["stun:stun.l.google.com:19302"] }];
const GATHER_TIMEOUT_MS = 3500;

let iceCache = null;

/** STUN / TURN servers from the API (cached for the session). */
export async function iceServers() {
  if (iceCache) return iceCache;
  try {
    const data = await getIceServers();
    iceCache = Array.isArray(data?.ice_servers) && data.ice_servers.length ? data.ice_servers : FALLBACK_ICE;
  } catch {
    iceCache = FALLBACK_ICE;
  }
  return iceCache;
}

/** Why calling can't work in this browser, or "" when it can. */
export function callSupportProblem() {
  if (typeof window === "undefined" || typeof window.RTCPeerConnection === "undefined") {
    return "This browser doesn't support voice calls. Try the latest Chrome, Edge, Firefox or Safari.";
  }
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    return "Voice calls need a secure (https) connection.";
  }
  return "";
}

/** Friendly text for a getUserMedia failure. */
export function micErrorText(err) {
  const name = err?.name || "";
  if (name === "NotAllowedError" || name === "SecurityError") {
    return "Microphone access is blocked. Allow the microphone for this site in your browser, then try again.";
  }
  if (name === "NotFoundError" || name === "OverconstrainedError") {
    return "No microphone was found. Connect one and try again.";
  }
  if (name === "NotReadableError") {
    return "Your microphone is being used by another app. Close it and try again.";
  }
  return "Couldn't start the microphone.";
}

export async function openMicrophone() {
  return navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    video: false,
  });
}

/** Resolve once ICE gathering is complete (or after a short timeout). */
function gathered(pc) {
  if (pc.iceGatheringState === "complete") return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      pc.removeEventListener("icegatheringstatechange", check);
      clearTimeout(timer);
      resolve();
    };
    const check = () => {
      if (pc.iceGatheringState === "complete") done();
    };
    const timer = setTimeout(done, GATHER_TIMEOUT_MS);
    pc.addEventListener("icegatheringstatechange", check);
  });
}

/**
 * A peer connection carrying the local microphone. `onRemote(stream)` gets
 * the other side's audio; `onState(state)` its connection state.
 */
export async function createPeer(stream, { onRemote, onState }) {
  const pc = new RTCPeerConnection({ iceServers: await iceServers() });
  stream.getTracks().forEach((track) => pc.addTrack(track, stream));
  pc.addEventListener("track", (e) => onRemote?.(e.streams[0] || new MediaStream([e.track])));
  pc.addEventListener("connectionstatechange", () => onState?.(pc.connectionState));
  return pc;
}

/** Caller: the complete offer SDP. */
export async function makeOffer(pc) {
  const offer = await pc.createOffer({ offerToReceiveAudio: true });
  await pc.setLocalDescription(offer);
  await gathered(pc);
  return pc.localDescription.sdp;
}

/** Callee: apply the offer, return the complete answer SDP. */
export async function makeAnswer(pc, offerSdp) {
  await pc.setRemoteDescription({ type: "offer", sdp: offerSdp });
  const answer = await pc.createAnswer();
  await pc.setLocalDescription(answer);
  await gathered(pc);
  return pc.localDescription.sdp;
}

export async function acceptAnswer(pc, answerSdp) {
  if (pc.signalingState === "have-local-offer") {
    await pc.setRemoteDescription({ type: "answer", sdp: answerSdp });
  }
}

export function closePeer(pc, stream) {
  try {
    stream?.getTracks().forEach((t) => t.stop());
  } catch {
    /* already stopped */
  }
  try {
    pc?.close();
  } catch {
    /* already closed */
  }
}

/**
 * A soft repeating two-tone ring (Web Audio, no audio file). Returns a stop
 * function. Silently does nothing where audio can't start yet.
 */
export function startRing({ incoming = true } = {}) {
  let ctx;
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return () => {};
    ctx = new Ctx();
  } catch {
    return () => {};
  }
  const beep = () => {
    if (!ctx || ctx.state === "closed") return;
    const freqs = incoming ? [880, 660] : [440, 440];
    freqs.forEach((f, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = f;
      gain.gain.value = 0.0001;
      osc.connect(gain).connect(ctx.destination);
      const t = ctx.currentTime + i * 0.22;
      gain.gain.exponentialRampToValueAtTime(incoming ? 0.12 : 0.05, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
      osc.start(t);
      osc.stop(t + 0.21);
    });
  };
  beep();
  const timer = setInterval(beep, incoming ? 2000 : 3000);
  return () => {
    clearInterval(timer);
    try {
      ctx.close();
    } catch {
      /* closed */
    }
  };
}
