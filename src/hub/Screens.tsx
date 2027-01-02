import React, { useEffect, useRef, useState } from 'react';
import { Maximize2, Mic, Minimize2, MonitorUp, Video, X } from 'lucide-react';
import { useHub } from './context';
import { Check, Dialog, Problem, useTask } from './parts';
import { usePeople } from './people';
import { Presence } from './realtime';
import { Competition } from './types';
import { canShareCamera, canShareScreen, goOnAir, useOnAir, watch, Watching } from './video';

const Play: React.FC<{ stream: MediaStream; className: string; isMuted: boolean }> = ({ stream, className, isMuted }) => {
  const box = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (!box.current) return;
    box.current.srcObject = stream;
    void box.current.play().catch(() => undefined);
  }, [stream]);
  return <video ref={box} className={className} autoPlay playsInline muted={isMuted} />;
};

const Screen: React.FC<{ id: string; competitionId: string; air: NonNullable<Presence['air']>; isLarge: boolean; onSize: () => void }> = ({ id, competitionId, air, isLarge, onSize }) => {
  const { me } = useHub();
  const mine = useOnAir();
  const isMe = id === me.id;
  const person = usePeople([id])(id);
  const [isWatching, setIsWatching] = useState(false);
  const [now, setNow] = useState<Watching | null>(null);
  useEffect(() => (isWatching ? watch(me.id, competitionId, id, state => { setNow(state); if (state.state === 'ended') setIsWatching(false); }) : undefined), [isWatching]);
  const shown = isMe ? { screen: mine?.screen ?? undefined, camera: mine?.camera ?? undefined } : now?.state === 'live' ? now : undefined;
  const camera = shown?.camera?.getVideoTracks().length ? shown.camera : undefined;
  const main = shown?.screen ?? camera;
  return (
    <div className="hub-screen">
      {main && <Play stream={main} className="is-main" isMuted />}
      {shown?.screen && camera && <Play stream={camera} className="is-face" isMuted />}
      {shown?.camera?.getAudioTracks().length && !isMe ? <Play stream={shown.camera} className="sr-only" isMuted={false} /> : null}
      {!main && (isWatching ? <div role="status">Connecting to {person.name}…</div> : isMe ? <div>You are sharing in another tab.</div> : (
        <div>
          {now?.problem ? <span role="alert">{now.problem}</span> : <span>{air.screen && air.camera ? 'Screen and camera' : air.screen ? 'Screen' : 'Camera'}</span>}
          <button type="button" className="hub-button" onClick={() => setIsWatching(true)}>{now ? 'Watch again' : 'Watch live'}</button>
        </div>
      ))}
      <footer>
        <strong>{person.name}{isMe && ' (you)'}</strong><span className="hub-tag is-live">Live</span>
        {main && <button type="button" className="hub-icon" aria-label={isLarge ? 'Smaller' : 'Larger'} onClick={onSize}>{isLarge ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}</button>}
        {main && !isMe && <button type="button" className="hub-icon" aria-label={`Stop watching ${person.name}`} onClick={() => { setIsWatching(false); setNow(null); }}><X className="w-4 h-4" /></button>}
      </footer>
    </div>
  );
};

export const Screens: React.FC<{ competition: Competition; here: Map<string, Presence>; allowed: Set<string> }> = ({ competition, here, allowed }) => {
  const { blocked } = useHub();
  const [large, setLarge] = useState<string | null>(null);
  const live = [...here].filter(([id, state]) => state.air && allowed.has(id) && !blocked.has(id));
  const isSingle = live.some(([id]) => id === large);
  if (live.length === 0) return null;
  return (
    <div className={`hub-screens ${isSingle ? 'is-single' : ''}`}>
      {live.map(([id, state]) => <div key={id} hidden={isSingle && id !== large}><Screen id={id} competitionId={competition.id} air={state.air!} isLarge={large === id} onSize={() => setLarge(large === id ? null : id)} /></div>)}
    </div>
  );
};

/** Says what others will see before anything is shared. */
export const ShareScreen: React.FC<{ competition: Competition; roomId: string; onClose: () => void }> = ({ competition, roomId, onClose }) => {
  const { me } = useHub();
  const [want, setWant] = useState({ screen: canShareScreen(), camera: canShareCamera(), sound: false });
  const task = useTask();
  return (
    <Dialog title="Go live" onClose={onClose}>
      {canShareScreen() ? <Check label="My screen" hint="Your browser asks which window or tab." isOn={want.screen} onChange={screen => setWant({ ...want, screen })} /> : <p className="hub-quiet">This device cannot share its screen. Use a computer for that.</p>}
      {canShareCamera() ? <><Check label="My camera" isOn={want.camera} onChange={camera => setWant({ ...want, camera })} /><Check label="My microphone" isOn={want.sound} onChange={sound => setWant({ ...want, sound })} /></> : <p className="hub-quiet">This device does not let the app use a camera.</p>}
      <ul className="hub-rules">
        <li>{competition.community_id ? 'Everyone who can open this competition' : 'Everyone in the hub'} can watch, up to 8 at a time. Share one window instead of your whole screen.</li>
        <li>Hide account numbers, balances and passwords first.</li>
        <li>Video goes straight to each viewer, so their device can see your internet address. The hub does not record it, but a viewer could.</li>
      </ul>
      <Problem text={task.problem} />
      <footer>
        <button type="button" className="hub-button is-main" disabled={task.isBusy || !want.screen && !want.camera && !want.sound} onClick={async () => { if (await task.run(() => goOnAir(me.id, competition, roomId, want))) onClose(); }}>
          {want.screen ? <MonitorUp className="w-4 h-4" /> : want.camera ? <Video className="w-4 h-4" /> : <Mic className="w-4 h-4" />}Go live
        </button>
      </footer>
    </Dialog>
  );
};
