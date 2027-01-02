import type { RealtimeChannel } from '@supabase/supabase-js';
import { useEffect, useRef, useState } from 'react';
import { hub } from './api';

/** What someone says about themselves while they are in a room. */
export interface Presence { typing?: boolean; air?: { screen: boolean; camera: boolean } | null }
type Listener = { event?: (name: string, payload: any) => void; ready?: () => void; here?: (people: Map<string, Presence>) => void };

interface Topic {
  channel: RealtimeChannel;
  listeners: Set<Listener>;
  mine: Presence;
  me: string;
  isReady: boolean;
  people: Map<string, Presence>;
  closing?: ReturnType<typeof setTimeout>;
}
const topics = new Map<string, Topic>();
const EVENTS = ['message', 'change', 'direct', 'signal', 'trades', 'rules'];
const RETRY_MS = 5000;

const open = (name: string, me: string): Topic => {
  const topic: Topic = { channel: null!, listeners: new Set(), mine: {}, me, isReady: false, people: new Map() };
  const connect = () => {
    const channel = hub().channel(name, { config: { private: true, presence: { key: me } } });
    topic.channel = channel;
    EVENTS.forEach(event => channel.on('broadcast', { event }, message => topic.listeners.forEach(l => l.event?.(event, message.payload))));
    const isRoom = name.startsWith('room:');
    if (isRoom) channel.on('presence', { event: 'sync' }, () => {
      topic.people = new Map(Object.entries(channel.presenceState<Presence>()).map(([id, states]) => [id, {
        typing: states.some(s => s.typing), air: states.find(s => s.air)?.air ?? null, // one person can have several tabs
      }]));
      topic.listeners.forEach(l => l.here?.(topic.people));
    });
    channel.subscribe(status => {
      if (topic.channel !== channel) return;
      topic.isReady = status === 'SUBSCRIBED';
      if (topic.isReady) {
        if (isRoom) void channel.track(topic.mine);
        topic.listeners.forEach(l => l.ready?.());
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        setTimeout(() => {
          if (topics.get(name) !== topic || topic.channel !== channel || topic.isReady) return;
          void hub().removeChannel(channel).then(() => { if (topics.get(name) === topic && topic.channel === channel) connect(); });
        }, RETRY_MS);
      }
    });
  };
  connect();
  return topic;
};

/** Follows a topic until the function it gives back is called. Everyone who follows the same one shares a connection. */
export const follow = (name: string, me: string, listener: Listener): (() => void) => {
  const topic = topics.get(name) ?? open(name, me);
  topics.set(name, topic);
  clearTimeout(topic.closing);
  topic.listeners.add(listener);
  if (topic.isReady) listener.ready?.();
  if (topic.people.size > 0) listener.here?.(topic.people);
  return () => {
    topic.listeners.delete(listener);
    // Going from one page to the next often needs the same topic again
    clearTimeout(topic.closing);
    topic.closing = setTimeout(() => {
      if (topic.listeners.size > 0 || topics.get(name) !== topic) return;
      topics.delete(name);
      void hub().removeChannel(topic.channel);
    }, 1000);
  };
};

/** Tells the others in a room something about oneself. */
export const say = (name: string, change: Presence) => {
  const topic = topics.get(name);
  if (!topic) return;
  topic.mine = { ...topic.mine, ...change };
  if (topic.isReady) void topic.channel.track(topic.mine);
};

const NOBODY = new Map<string, Presence>();
/** `listener` may change with every render. `ready` runs at the start and after each lost connection, to catch up. */
export const useTopic = (name: string | null, me: string, listener: Omit<Listener, 'here'>): Map<string, Presence> => {
  const latest = useRef(listener);
  latest.current = listener;
  const [here, setHere] = useState(NOBODY);
  useEffect(() => {
    setHere(NOBODY);
    if (!name) return;
    const stop = follow(name, me, { event: (event, payload) => latest.current.event?.(event, payload), ready: () => latest.current.ready?.(), here: setHere });
    // Phones cut connections of a page that is out of view, and it can take a while before that is noticed
    const onVisible = () => { if (document.visibilityState === 'visible') latest.current.ready?.(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { stop(); document.removeEventListener('visibilitychange', onVisible); };
  }, [name, me]);
  return here;
};
