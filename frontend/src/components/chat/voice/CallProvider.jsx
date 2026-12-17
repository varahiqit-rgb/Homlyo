import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Mic, MicOff, Phone, PhoneIncoming, PhoneOff } from "lucide-react";

import {
  answerCall,
  declineCall,
  endCall,
  getCall,
  getIncomingCalls,
  notifyChatChanged,
  startCall,
} from "../../../api/chatApi";
import usePolling from "../../../hooks/usePolling";
import { errorMessageFrom } from "../../../utils/apiErrors";
import { CallContext } from "./callContext";
import {
  acceptAnswer,
  callSupportProblem,
  closePeer,
  createPeer,
  makeAnswer,
  makeOffer,
  micErrorText,
  openMicrophone,
  startRing,
} from "./webrtc";
import "./voice.css";

const INCOMING_POLL_MS = 4000;
const CALL_POLL_MS = 2000;
const ENDED_NOTE_MS = 3500;

const ENDED_TEXT = {
  declined: "Call declined",
  missed: "No answer",
  cancelled: "Call cancelled",
  ended: "Call ended",
};

const clock = (seconds) => {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/**
 * Voice calls for every signed-in page (member site, dashboard, admin).
 * Watches for incoming calls, runs one call at a time, and shows the call
 * card (ringing / connecting / in call / ended). See ./webrtc.js.
 *
 * `call` state: { id, role: "caller"|"callee", peer, subject, phase, note,
 *                 startedAt, muted }
 *   phase: "incoming" | "starting" | "ringing" | "connecting" | "active" | "ended"
 */
export default function CallProvider({ children, enabled = true }) {
  const [call, setCall] = useState(null);
  const [incoming, setIncoming] = useState(null); // call from the API (has .offer)
  const [now, setNow] = useState(() => Date.now());
  const peer = useRef(null);
  const mic = useRef(null);
  const audio = useRef(null);
  const ignored = useRef(new Set()); // incoming calls declined/handled here
  const stopRing = useRef(() => {});
  const problem = useMemo(() => callSupportProblem(), []);

  const ring = useCallback((kind) => {
    stopRing.current();
    stopRing.current = kind ? startRing({ incoming: kind === "incoming" }) : () => {};
  }, []);

  const teardown = useCallback(() => {
    ring(null);
    closePeer(peer.current, mic.current);
    peer.current = null;
    mic.current = null;
    if (audio.current) audio.current.srcObject = null;
  }, [ring]);

  const finish = useCallback((note) => {
    teardown();
    setCall((c) => (c ? { ...c, phase: "ended", note } : c));
    notifyChatChanged();
    setTimeout(() => setCall((c) => (c?.phase === "ended" ? null : c)), ENDED_NOTE_MS);
  }, [teardown]);

  useEffect(() => () => teardown(), [teardown]);

  // A ticking clock for the call timer.
  useEffect(() => {
    if (call?.phase !== "active") return undefined;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [call?.phase]);

  const onState = useCallback((state) => {
    if (state === "connected") {
      setCall((c) => (c && c.phase !== "ended" ? { ...c, phase: "active", startedAt: c.startedAt || Date.now() } : c));
    } else if (state === "failed") {
      setCall((c) => {
        if (c?.id) endCall(c.id).catch(() => {});
        return c;
      });
      finish("Couldn't connect the audio. One of you may be on a network that blocks calls.");
    }
  }, [finish]);

  const prepare = useCallback(async () => {
    const stream = await openMicrophone();
    mic.current = stream;
    peer.current = await createPeer(stream, {
      onRemote: (remote) => {
        if (audio.current) {
          audio.current.srcObject = remote;
          audio.current.play?.().catch(() => {});
        }
      },
      onState,
    });
    return peer.current;
  }, [onState]);

  // ---------------------------------------------------------------- outgoing
  const placeCall = useCallback(async (conversation) => {
    if (problem || call || !conversation?.id) return;
    const peerName = conversation.peer?.name || "HOMLYO Support";
    setCall({ id: null, role: "caller", peer: peerName, subject: conversation.subject, phase: "starting", muted: false });
    try {
      const pc = await prepare();
      const offer = await makeOffer(pc);
      const created = await startCall(conversation.id, offer);
      setCall((c) => (c ? { ...c, id: created.id, phase: "ringing" } : c));
      ring("outgoing");
    } catch (err) {
      const text = err?.name ? micErrorText(err) : errorMessageFrom(err, "Couldn't start the call.");
      finish(text);
    }
  }, [problem, call, prepare, ring, finish]);

  // ---------------------------------------------------------------- incoming
  const pollIncoming = useCallback(async () => {
    const data = await getIncomingCalls();
    const next = (data?.results || []).find((c) => !ignored.current.has(c.id)) || null;
    setIncoming((cur) => (cur?.id === next?.id ? cur : next));
  }, []);

  usePolling(pollIncoming, INCOMING_POLL_MS, enabled && !problem && !call);

  useEffect(() => {
    if (incoming && !call) {
      ring("incoming");
      return () => ring(null);
    }
    return undefined;
  }, [incoming, call, ring]);

  const accept = useCallback(async () => {
    const c = incoming;
    if (!c) return;
    ignored.current.add(c.id);
    setIncoming(null);
    ring(null);
    setCall({ id: c.id, role: "callee", peer: c.peer_name, subject: c.conversation?.subject, phase: "connecting", muted: false });
    try {
      const pc = await prepare();
      const answer = await makeAnswer(pc, c.offer);
      await answerCall(c.id, answer);
    } catch (err) {
      if (err?.name) {
        declineCall(c.id).catch(() => {});
        finish(micErrorText(err));
      } else {
        finish(errorMessageFrom(err, "Couldn't answer the call. It may have ended."));
      }
    }
  }, [incoming, prepare, ring, finish]);

  const decline = useCallback(async () => {
    const c = incoming;
    if (!c) return;
    ignored.current.add(c.id);
    setIncoming(null);
    ring(null);
    try {
      await declineCall(c.id);
    } catch {
      /* it may already have ended */
    }
  }, [incoming, ring]);

  // ---------------------------------------------------------------- in call
  const pollCall = useCallback(async () => {
    if (!call?.id) return;
    const data = await getCall(call.id);
    if (data.status === "active" && call.role === "caller" && data.answer && peer.current) {
      ring(null);
      if (peer.current.signalingState === "have-local-offer") {
        setCall((c) => (c ? { ...c, phase: c.phase === "active" ? "active" : "connecting" } : c));
        await acceptAnswer(peer.current, data.answer);
      }
    } else if (!["ringing", "active"].includes(data.status)) {
      finish(ENDED_TEXT[data.status] || "Call ended");
    }
  }, [call?.id, call?.role, ring, finish]);

  const live = Boolean(call?.id) && ["ringing", "connecting", "active"].includes(call?.phase);
  usePolling(pollCall, CALL_POLL_MS, live, [call?.id]);

  const hangUp = useCallback(async () => {
    const id = call?.id;
    finish(call?.phase === "ringing" ? "Call cancelled" : "Call ended");
    if (id) {
      try {
        await endCall(id);
      } catch {
        /* already over */
      }
    }
  }, [call, finish]);

  const toggleMute = useCallback(() => {
    const track = mic.current?.getAudioTracks?.()[0];
    if (!track) return;
    track.enabled = !track.enabled;
    setCall((c) => (c ? { ...c, muted: !track.enabled } : c));
  }, []);

  // A tab closed mid-call stops checking in; the server ends the call after
  // 30 s (chat/models.py STALE_CALL_SECONDS) and the other side sees it end.

  const value = useMemo(
    () => ({ call: placeCall, busy: Boolean(call), problem }),
    [placeCall, call, problem],
  );

  const elapsed = call?.phase === "active" && call.startedAt ? (now - call.startedAt) / 1000 : 0;
  const phaseText = {
    starting: "Starting microphone…",
    // An in-app (WebRTC) call: it rings only where HOMLYO is open.
    ringing: "Ringing in HOMLYO…",
    connecting: "Connecting…",
    active: clock(elapsed),
  }[call?.phase];

  return (
    <CallContext.Provider value={enabled ? value : null}>
      {children}
      <audio ref={audio} autoPlay playsInline hidden />

      {incoming && !call && (
        <div className="vc vc--incoming" role="alertdialog" aria-labelledby="vc-in-title" aria-describedby="vc-in-sub">
          <span className="vc__avatar vc__avatar--pulse" aria-hidden="true"><PhoneIncoming size={22} /></span>
          <div className="vc__text">
            <strong id="vc-in-title">{incoming.peer_name} is calling</strong>
            <span id="vc-in-sub">{incoming.conversation?.property_title || incoming.conversation?.subject || "Voice call"}</span>
          </div>
          <div className="vc__actions">
            <button type="button" className="vc__btn vc__btn--decline" onClick={decline} aria-label="Decline call">
              <PhoneOff size={18} aria-hidden="true" />
            </button>
            <button type="button" className="vc__btn vc__btn--accept" onClick={accept} aria-label="Answer call">
              <Phone size={18} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {call && (
        <div className={`vc vc--${call.phase}`} role="status" aria-live="polite">
          <span className={`vc__avatar${call.phase === "ringing" ? " vc__avatar--pulse" : ""}`} aria-hidden="true">
            {(call.peer || "?").trim().charAt(0).toUpperCase()}
          </span>
          <div className="vc__text">
            <strong>{call.peer}</strong>
            <span>{call.phase === "ended" ? call.note : phaseText}</span>
          </div>
          {call.phase !== "ended" && (
            <div className="vc__actions">
              {call.phase === "active" && (
                <button type="button" className={`vc__btn vc__btn--mute${call.muted ? " is-on" : ""}`}
                  onClick={toggleMute} aria-pressed={call.muted} aria-label={call.muted ? "Unmute" : "Mute"}>
                  {call.muted ? <MicOff size={18} aria-hidden="true" /> : <Mic size={18} aria-hidden="true" />}
                </button>
              )}
              <button type="button" className="vc__btn vc__btn--decline" onClick={hangUp}
                aria-label={call.phase === "ringing" ? "Cancel call" : "End call"}>
                <PhoneOff size={18} aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      )}
    </CallContext.Provider>
  );
}
