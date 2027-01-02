import { useSyncExternalStore } from 'react';
import { call, HubError } from './api';
import { follow, say } from './realtime';

/**
 * Live screens and cameras go straight from one browser to the other, so nothing is recorded or stored.
 * Each viewer asks the trader, who sends an offer. Both descriptions are sent once they are complete, as
 * each message goes through the database.
 */
const SERVERS: RTCConfiguration = { iceServers: [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }] };
const MOST_VIEWERS = 8; // each one costs the trader upload
const COMPLETE_WITHIN_MS = 2500;
const ANSWER_WITHIN_MS = 15_000;
const SCREEN_BITS = 1_500_000;
const CAMERA_BITS = 350_000;

type Signal =
  | { type: 'watch'; id: string }
  | { type: 'offer'; id: string; sdp: string; screen?: string }
  | { type: 'answer'; id: string; sdp: string }
  | { type: 'stop'; id: string; why?: string };

const complete = (peer: RTCPeerConnection) => new Promise<void>(done => {
  if (peer.iceGatheringState === 'complete') return done();
  setTimeout(done, COMPLETE_WITHIN_MS);
  peer.addEventListener('icegatheringstatechange', () => { if (peer.iceGatheringState === 'complete') done(); });
});

export const canShareScreen = () => !!navigator.mediaDevices?.getDisplayMedia;
export const canShareCamera = () => !!navigator.mediaDevices?.getUserMedia;

// ---- Being on air. Kept outside the page, because a trader goes to the chart while they share it.

export interface OnAir { competitionId: string; name: string; screen: MediaStream | null; camera: MediaStream | null; viewers: number }
let air: OnAir | null = null;
let stopAir: (() => void) | null = null;
const listeners = new Set<() => void>();
const publish = (next: OnAir | null) => { air = next; listeners.forEach(l => l()); };
export const useOnAir = () => useSyncExternalStore(l => { listeners.add(l); return () => { listeners.delete(l); }; }, () => air);

export const goOffAir = () => { stopAir?.(); stopAir = null; };

const ask = async (want: { screen: boolean; camera: boolean; sound: boolean }) => {
  const media = navigator.mediaDevices;
  let screen: MediaStream | null = null;
  try {
    if (want.screen) screen = await media.getDisplayMedia({ video: { frameRate: 12, width: { max: 1920 } }, audio: false });
    const camera = want.camera || want.sound
      ? await media.getUserMedia({ video: want.camera && { width: 480, height: 360, frameRate: 20, facingMode: 'user' }, audio: want.sound }) : null;
    return { screen, camera };
  } catch (e) {
    screen?.getTracks().forEach(t => t.stop());
    const name = (e as DOMException).name;
    if (name === 'NotAllowedError') throw new HubError('Your browser was not allowed to share. Choose again, and allow it when it asks.');
    if (name === 'NotFoundError') throw new HubError('No camera or microphone was found.');
    if (name === 'NotReadableError') throw new HubError('Your camera or screen is in use by another program.');
    throw e;
  }
};

export const goOnAir = async (me: string, competition: { id: string; name: string }, roomId: string, want: { screen: boolean; camera: boolean; sound: boolean }) => {
  const { screen, camera } = await ask(want);
  goOffAir();
  const peers = new Map<string, { id: string; peer: RTCPeerConnection }>();
  const count = () => { if (air) publish({ ...air, viewers: peers.size }); };
  const drop = (viewer: string) => { peers.get(viewer)?.peer.close(); if (peers.delete(viewer)) count(); };
  const send = (person: string, payload: Signal) => call('signal', { competition: competition.id, person, payload }).catch(e => console.error('Could not reach a viewer', e));

  const offer = async (viewer: string, id: string) => {
    drop(viewer);
    if (peers.size >= MOST_VIEWERS) return send(viewer, { type: 'stop', id, why: `Only ${MOST_VIEWERS} people can watch a trader at once.` });
    const peer = new RTCPeerConnection(SERVERS);
    peers.set(viewer, { id, peer });
    count();
    peer.addEventListener('connectionstatechange', () => { if (['failed', 'closed'].includes(peer.connectionState) && peers.get(viewer)?.peer === peer) drop(viewer); });
    setTimeout(() => { if (peer.connectionState !== 'connected' && peers.get(viewer)?.peer === peer) drop(viewer); }, ANSWER_WITHIN_MS + 5000);
    [screen, camera].forEach((stream, i) => stream?.getTracks().forEach(track => {
      const sender = peer.addTrack(track, stream);
      if (track.kind !== 'video') return;
      const settings = sender.getParameters();
      if (!settings.encodings?.length) return;
      settings.encodings[0].maxBitrate = i === 0 ? SCREEN_BITS : CAMERA_BITS;
      void sender.setParameters(settings).catch(() => undefined);
    }));
    await peer.setLocalDescription(await peer.createOffer());
    await complete(peer);
    if (peer.signalingState !== 'closed') await send(viewer, { type: 'offer', id, sdp: peer.localDescription!.sdp, screen: screen?.id });
  };

  const stopSignals = follow(`person:${me}`, me, {
    event: (name, message: { from: string; competition_id: string; payload: Signal }) => {
      if (name !== 'signal' || message.competition_id !== competition.id) return;
      const { from, payload } = message;
      const known = peers.get(from);
      if (payload.type === 'watch') void offer(from, payload.id).catch(e => { console.error('Could not show a viewer', e); drop(from); });
      else if (payload.type === 'answer' && known?.id === payload.id) known.peer.setRemoteDescription({ type: 'answer', sdp: payload.sdp }).catch(() => drop(from));
      else if (payload.type === 'stop' && known?.id === payload.id) drop(from);
    },
  });
  const stopRoom = follow(`room:${roomId}`, me, {});
  say(`room:${roomId}`, { air: { screen: !!screen, camera: want.camera } });

  stopAir = () => {
    say(`room:${roomId}`, { air: null });
    [...peers.keys()].forEach(drop);
    [screen, camera].forEach(stream => stream?.getTracks().forEach(t => t.stop()));
    stopSignals();
    stopRoom();
    publish(null);
  };
  const stopThis = stopAir;
  // The browser has its own button to stop sharing
  screen?.getVideoTracks()[0].addEventListener('ended', () => { if (stopAir === stopThis) goOffAir(); });
  publish({ competitionId: competition.id, name: competition.name, screen, camera, viewers: 0 });
};

// ---- Watching

export interface Watching { state: 'connecting' | 'live' | 'ended'; screen?: MediaStream; camera?: MediaStream; problem?: string }

export const watch = (me: string, competitionId: string, person: string, onChange: (now: Watching) => void): (() => void) => {
  const id = crypto.randomUUID();
  const peer = new RTCPeerConnection(SERVERS);
  const streams = new Map<string, MediaStream>();
  let screenId: string | undefined;
  let isDone = false;
  const send = (payload: Signal) => call('signal', { competition: competitionId, person, payload });
  const end = (problem?: string) => {
    if (isDone) return;
    isDone = true;
    clearTimeout(timer);
    peer.close();
    stopSignals();
    onChange({ state: 'ended', problem });
  };
  const show = () => {
    if (isDone || peer.connectionState !== 'connected') return;
    clearTimeout(timer);
    onChange({ state: 'live', screen: screenId ? streams.get(screenId) : undefined, camera: [...streams.values()].find(s => s.id !== screenId) });
  };
  const timer = setTimeout(() => {
    void send({ type: 'stop', id }).catch(() => undefined);
    end('Could not connect. One of your networks may block direct video. Try another network.');
  }, ANSWER_WITHIN_MS);
  peer.addEventListener('track', ({ streams: [stream] }) => { if (stream) { streams.set(stream.id, stream); show(); } });
  peer.addEventListener('connectionstatechange', () => {
    if (peer.connectionState === 'connected') show();
    else if (['failed', 'disconnected', 'closed'].includes(peer.connectionState)) end('The trader stopped sharing, or the connection was lost.');
  });
  const stopSignals = follow(`person:${me}`, me, {
    event: (name, message: { from: string; competition_id: string; payload: Signal }) => {
      if (name !== 'signal' || message.from !== person || message.competition_id !== competitionId || message.payload.id !== id) return;
      const { payload } = message;
      if (payload.type === 'stop') end(payload.why);
      if (payload.type !== 'offer') return;
      screenId = payload.screen;
      void (async () => {
        await peer.setRemoteDescription({ type: 'offer', sdp: payload.sdp });
        await peer.setLocalDescription(await peer.createAnswer());
        await complete(peer);
        if (!isDone) await send({ type: 'answer', id, sdp: peer.localDescription!.sdp });
      })().catch(e => { console.error('Could not watch', e); end('Could not connect. Try again.'); });
    },
  });
  onChange({ state: 'connecting' });
  send({ type: 'watch', id }).catch(() => end('Could not reach the hub. Check your connection.'));
  return () => {
    if (!isDone) void send({ type: 'stop', id }).catch(() => undefined);
    end();
  };
};
