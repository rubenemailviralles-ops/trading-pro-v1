import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, Flag, ImagePlus, Loader2, MessageSquareQuote, MoreHorizontal, Pencil, Send, SmilePlus, Target, Trash2, X } from 'lucide-react';
import { ModalPortal } from '../components/ModalPortal';
import { call, hub, HubError, loadPicture, read, sendPicture, shrinkPicture } from './api';
import { useHub } from './context';
import { Badge, clock, Choice, Dialog, Empty, Field, Loading, Problem, StaffMark, useTask } from './parts';
import { usePeople } from './people';
import { say, useTopic } from './realtime';
import { SystemCard } from './Systems';
import { Idea, Message, Reaction, SharedSystem } from './types';

const PAGE = 50;
const REACTIONS: Record<Reaction, [string, string]> = {
  up: ['👍', 'Thumbs up'], fire: ['🔥', 'Fire'], bull: ['🐂', 'Bullish'], bear: ['🐻', 'Bearish'], laugh: ['😂', 'Laughing'], eyes: ['👀', 'Watching'],
};
const GROUP_MS = 5 * 60_000;
const NEAR_END = 120; // pixels

const dayOf = (at: string) => {
  const date = new Date(at);
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 86_400_000);
  return days === 0 ? 'Today' : days === 1 ? 'Yesterday' : date.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', year: days > 300 ? 'numeric' : undefined });
};

/** Text with its web addresses as links. */
const Text: React.FC<{ text: string }> = ({ text }) => (
  <>{text.split(/(https?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]'])/g).map((part, i) => (i % 2 ? <a key={i} href={part} target="_blank" rel="noopener noreferrer nofollow" className="hub-link">{part}</a> : part))}</>
);

const Picture: React.FC<{ path: string; by: string; onOpen: (address: string) => void; onSize: () => void }> = ({ path, by, onOpen, onSize }) => {
  const [address, setAddress] = useState('');
  const [isGone, setIsGone] = useState(false);
  useEffect(() => {
    let isCurrent = true;
    loadPicture(path).then(a => { if (isCurrent) setAddress(a); }, () => { if (isCurrent) setIsGone(true); });
    return () => { isCurrent = false; };
  }, [path]);
  return address
    ? <button type="button" className="hub-picture" aria-label={`Open the picture from ${by}`} onClick={() => onOpen(address)}><img src={address} alt={`Sent by ${by}`} onLoad={onSize} /></button>
    : <span className="hub-picture is-empty">{isGone ? 'This picture could not be loaded' : <Loader2 className="w-4 h-4 animate-spin" aria-label="Loading the picture" />}</span>;
};

const price = (value: number | undefined) => (value === undefined ? 'Open' : value.toLocaleString('en-US', { maximumFractionDigits: 8 }));

const IdeaCard: React.FC<{ idea: Idea }> = ({ idea }) => {
  const { entry, stop, target } = idea;
  const risk = entry !== undefined && stop !== undefined ? Math.abs(entry - stop) : 0;
  const reward = entry !== undefined && target !== undefined ? Math.abs(target - entry) : 0;
  return (
    <div className="hub-idea">
      <div><span>{idea.pair} <span className={idea.direction === 'long' ? 'is-up' : 'is-down'}>{idea.direction === 'long' ? 'long' : 'short'}</span></span>{risk > 0 && reward > 0 && <span>{(reward / risk).toFixed(1)}R</span>}</div>
      {risk > 0 && reward > 0 && <div className="hub-ratio" aria-hidden="true"><i style={{ flex: risk }} /><i style={{ flex: reward }} /></div>}
      <dl><div><dt>Entry</dt><dd>{price(entry)}</dd></div><div><dt>Stop</dt><dd>{price(stop)}</dd></div><div><dt>Target</dt><dd>{price(target)}</dd></div></dl>
    </div>
  );
};

const IdeaDialog: React.FC<{ onDone: (idea: Idea) => void; onClose: () => void }> = ({ onDone, onClose }) => {
  const [pair, setPair] = useState('');
  const [direction, setDirection] = useState<Idea['direction']>('long');
  const [levels, setLevels] = useState({ entry: '', stop: '', target: '' });
  const [problem, setProblem] = useState('');
  return (
    <Dialog title="Share a trade idea" onClose={onClose}>
      <form onSubmit={e => {
        e.preventDefault();
        const read = (text: string) => (text.trim() === '' ? undefined : Number(text.replace(',', '.')));
        const [entry, stop, target] = [read(levels.entry), read(levels.stop), read(levels.target)];
        if ([entry, stop, target].some(v => v !== undefined && !(v > 0))) return setProblem('Prices must be numbers above zero.');
        const way = direction === 'long' ? 1 : -1;
        if (entry !== undefined && stop !== undefined && (entry - stop) * way <= 0) return setProblem(`For a ${direction}, the stop goes ${way > 0 ? 'below' : 'above'} the entry.`);
        if (entry !== undefined && target !== undefined && (target - entry) * way <= 0) return setProblem(`For a ${direction}, the target goes ${way > 0 ? 'above' : 'below'} the entry.`);
        onDone({ pair: pair.trim().toUpperCase(), direction, entry, stop, target });
      }}>
        <div className="hub-fields is-two">
          <Field label="Market">{id => <input id={id} required maxLength={20} placeholder="BTC/USD" value={pair} onChange={e => setPair(e.target.value)} />}</Field>
          <div><p className="hub-field"><label>Direction</label></p><Choice label="Direction" value={direction} onChange={setDirection} options={[['long', 'Long'], ['short', 'Short']]} /></div>
        </div>
        <div className="grid grid-cols-3 gap-3">
          {(['entry', 'stop', 'target'] as const).map(name => (
            <Field key={name} label={name[0].toUpperCase() + name.slice(1)}>{id => <input id={id} inputMode="decimal" placeholder="Open" value={levels[name]} onChange={e => setLevels({ ...levels, [name]: e.target.value })} />}</Field>
          ))}
        </div>
        <Problem text={problem} />
        <footer><button type="submit" className="hub-button is-main">Add to message</button></footer>
      </form>
    </Dialog>
  );
};

const MessageView = React.memo<{
  message: Message; isFirst: boolean; person: ReturnType<ReturnType<typeof usePeople>>; quoted?: { name: string; text: string } | null; system?: SharedSystem | null;
  meId: string; canModerate: boolean; canWrite: boolean; isOpen: boolean;
  onOpen: (id: number | null) => void; onPerson: (id: string) => void; onReply: (m: Message) => void; onEdit: (m: Message) => void; onRemove: (m: Message) => void; onReport: (m: Message) => void; onReact: (m: Message, r: Reaction) => void; onPicture: (address: string) => void; onSize: () => void; onJump: (id: number) => void;
}>(({ message: m, isFirst, person, quoted, system, meId, canModerate, canWrite, isOpen, onOpen, onPerson, onReply, onEdit, onRemove, onReport, onReact, onPicture, onSize, onJump }) => {
  const isMine = m.author_id === meId;
  const [isPicking, setIsPicking] = useState(false);
  const icon = (label: string, shape: React.ReactNode, act: () => void) => <button type="button" className="hub-icon" title={label} aria-label={label} onClick={() => { act(); onOpen(null); setIsPicking(false); }}>{shape}</button>;
  return (
    <li id={`message-${m.id}`} className={`hub-message ${isFirst ? 'is-first' : ''} ${isOpen ? 'is-open' : ''}`} onMouseLeave={() => setIsPicking(false)}>
      {isFirst ? <button type="button" className="cursor-pointer self-start" tabIndex={-1} aria-hidden="true" onClick={() => onPerson(m.author_id)}><Badge name={person.name} hue={person.hue} /></button> : <time dateTime={m.created_at}>{clock(m.created_at)}</time>}
      <div className="min-w-0">
        {isFirst && <div className="hub-name"><button type="button" onClick={() => onPerson(m.author_id)}>{person.name}</button><StaffMark person={person} /><time dateTime={m.created_at}>{clock(m.created_at)}</time></div>}
        {m.is_removed ? <p className="hub-quiet">This message was removed.</p> : <>
          {quoted && <button type="button" className="hub-quote" onClick={() => onJump(m.reply_to!)}>{quoted.name}: {quoted.text}</button>}
          {m.body && <p><Text text={m.body} />{m.edited_at && <span className="hub-quiet"> edited</span>}</p>}
          {m.idea && <IdeaCard idea={m.idea} />}
          {m.picture && <Picture path={m.picture} by={person.name} onOpen={onPicture} onSize={onSize} />}
          {m.system_id && system && <div className="max-w-sm my-1.5"><SystemCard system={system} /></div>}
          {Object.keys(m.reactions).length > 0 && (
            <div className="hub-reactions">
              {(Object.entries(m.reactions) as [Reaction, string[]][]).map(([id, people]) => REACTIONS[id] && (
                <button key={id} type="button" aria-pressed={people.includes(meId)} aria-label={`${REACTIONS[id][1]}, ${people.length}`} onClick={() => onReact(m, id)}>{REACTIONS[id][0]}<span>{people.length}</span></button>
              ))}
            </div>
          )}
        </>}
      </div>
      {!m.is_removed && <>
        <button type="button" className="hub-icon absolute right-1 top-0 md:hidden! opacity-60" aria-label="Message options" aria-expanded={isOpen} onClick={() => onOpen(isOpen ? null : m.id)}><MoreHorizontal className="w-4 h-4" /></button>
        <div className="hub-acts">
          {isPicking ? (Object.entries(REACTIONS) as [Reaction, [string, string]][]).map(([id, [emoji, name]]) => <React.Fragment key={id}>{icon(name, emoji, () => onReact(m, id))}</React.Fragment>) : <>
            <button type="button" className="hub-icon" title="React" aria-label="React" onClick={() => setIsPicking(true)}><SmilePlus className="w-4 h-4" /></button>
            {canWrite && icon('Reply', <MessageSquareQuote className="w-4 h-4" />, () => onReply(m))}
            {isMine && m.body && icon('Edit', <Pencil className="w-4 h-4" />, () => onEdit(m))}
            {(isMine || canModerate) && icon('Remove', <Trash2 className="w-4 h-4" />, () => onRemove(m))}
            {!isMine && icon('Report', <Flag className="w-4 h-4" />, () => onReport(m))}
          </>}
        </div>
      </>}
    </li>
  );
});

/** Unfinished messages, kept while the trader looks at another room. */
const drafts = new Map<string, string>();

interface ChatProps {
  roomId: string;
  canModerate?: boolean;
  /** Why this trader cannot write here, with what to do about it */
  closed?: React.ReactNode;
  welcome?: string;
  onEvent?: (name: string) => void;
}

export const Chat: React.FC<ChatProps> = ({ roomId, canModerate = false, closed, welcome, onEvent }) => {
  const { me, blocked, go, report, markRead } = useHub();
  const [messages, setMessages] = useState<Map<number, Message>>(new Map());
  const [systems, setSystems] = useState<Map<string, SharedSystem | null>>(new Map());
  const [hasOlder, setHasOlder] = useState(false);
  const [isLoaded, setIsLoaded] = useState(false);
  const [problem, setProblem] = useState('');
  const [openId, setOpenId] = useState<number | null>(null);
  const [viewed, setViewed] = useState('');
  const [hasNew, setHasNew] = useState(false);
  const [text, setText] = useState(() => drafts.get(roomId) ?? '');
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [editing, setEditing] = useState<Message | null>(null);
  const [picture, setPicture] = useState<{ blob: Blob; address: string } | null>(null);
  const [idea, setIdea] = useState<Idea | null>(null);
  const [isAddingIdea, setIsAddingIdea] = useState(false);
  const task = useTask();
  const scroller = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const files = useRef<HTMLInputElement>(null);
  const isAtEnd = useRef(true);
  const keepFrom = useRef<number | null>(null); // distance to the end, to hold the place while older messages are added above
  const isLoadingOlder = useRef(false);

  const merge = useCallback((rows: Message[]) => setMessages(old => {
    const next = new Map(old);
    rows.forEach(row => next.set(row.id, row));
    return next;
  }), []);
  const fetchPage = async (before?: number) => {
    let query = hub().from('hub_messages').select('*').eq('room_id', roomId).order('id', { ascending: false }).limit(PAGE);
    if (before) query = query.lt('id', before);
    return read<Message[]>(query);
  };
  const catchUp = async () => {
    try {
      const rows = await fetchPage();
      // After a long time away there may be more in between than one page, so what was there before is dropped
      setMessages(old => {
        const isJoined = rows.length < PAGE || rows.some(r => old.has(r.id));
        const next = new Map(isJoined ? old : []);
        rows.forEach(row => next.set(row.id, row));
        return next;
      });
      setHasOlder(was => (isLoaded ? was || rows.length === PAGE : rows.length === PAGE));
      setIsLoaded(true);
      setProblem('');
    } catch (e) {
      setProblem(e instanceof HubError ? e.message : 'Could not load the messages.');
    }
  };
  useEffect(() => { void catchUp(); return () => { clearTimeout(typingTimer.current); say(`room:${roomId}`, { typing: false }); }; }, [roomId]);

  const here = useTopic(`room:${roomId}`, me.id, {
    ready: () => { void catchUp(); },
    event: (name, payload) => {
      if (name === 'message' || name === 'change') {
        // A change to a message far back that is not on the page has no place here
        if (name === 'message' || messages.has(payload.id)) merge([payload as Message]);
        if (name === 'message' && !isAtEnd.current && payload.author_id !== me.id) setHasNew(true);
      }
      onEvent?.(name);
    },
  });

  const list = useMemo(() => [...messages.values()].filter(m => !blocked.has(m.author_id)).sort((a, b) => a.id - b.id), [messages, blocked]);
  const typing = [...here].filter(([id, state]) => state.typing && id !== me.id && !blocked.has(id)).map(([id]) => id);
  const person = usePeople([...list.map(m => m.author_id), ...typing]);

  const wantedSystems = list.flatMap(m => (m.system_id && !systems.has(m.system_id) ? [m.system_id] : []));
  useEffect(() => {
    if (wantedSystems.length === 0) return;
    void read<SharedSystem[]>(hub().from('hub_systems').select('*').in('id', wantedSystems)).then(rows => setSystems(old => {
      const next = new Map(old);
      wantedSystems.forEach(id => next.set(id, rows.find(r => r.id === id) ?? null));
      return next;
    }), () => undefined);
  }, [wantedSystems.join()]);

  const toEnd = () => { const box = scroller.current; if (box) box.scrollTop = box.scrollHeight; };
  const newest = list[list.length - 1]?.id;
  useLayoutEffect(() => {
    const box = scroller.current;
    if (!box) return;
    if (keepFrom.current !== null) { box.scrollTop = box.scrollHeight - keepFrom.current; keepFrom.current = null; }
    else if (isAtEnd.current) toEnd();
  }, [messages, systems, isLoaded, typing.length > 0]);
  const onSize = useCallback(() => { if (isAtEnd.current) toEnd(); }, []);

  // Read is what was on the screen
  const lastRead = useRef(0);
  const tellRead = () => {
    if (!newest || newest <= lastRead.current || !isAtEnd.current || document.visibilityState !== 'visible') return;
    lastRead.current = newest;
    markRead(roomId);
    void call('mark_read', { room: roomId, message: newest }).catch(() => undefined);
  };
  useEffect(() => { tellRead(); document.addEventListener('visibilitychange', tellRead); return () => document.removeEventListener('visibilitychange', tellRead); });

  const onScroll = async () => {
    const box = scroller.current!;
    isAtEnd.current = box.scrollHeight - box.scrollTop - box.clientHeight < NEAR_END;
    if (isAtEnd.current) { setHasNew(false); tellRead(); }
    if (box.scrollTop > 200 || !hasOlder || isLoadingOlder.current || messages.size === 0) return;
    isLoadingOlder.current = true;
    try {
      const rows = await fetchPage(Math.min(...messages.keys()));
      keepFrom.current = box.scrollHeight - box.scrollTop;
      merge(rows);
      setHasOlder(rows.length === PAGE);
    } catch { /* a further scroll asks again */ }
    isLoadingOlder.current = false;
  };

  const typingTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const isTyping = useRef(false);
  const tellTyping = (on: boolean) => {
    clearTimeout(typingTimer.current);
    if (on) typingTimer.current = setTimeout(() => tellTyping(false), 4000);
    if (isTyping.current === on) return;
    isTyping.current = on;
    say(`room:${roomId}`, { typing: on });
  };

  const write = (value: string) => { setText(value); if (!editing) drafts.set(roomId, value); tellTyping(value.trim() !== '' && !editing); };
  useLayoutEffect(() => {
    const box = input.current;
    if (!box) return;
    box.style.height = 'auto';
    box.style.height = `${Math.min(box.scrollHeight, 160)}px`;
  }, [text]);

  const dropPicture = () => { if (picture) URL.revokeObjectURL(picture.address); setPicture(null); };
  const addPicture = (file: File | undefined | null) => file && void task.run(async () => {
    const blob = await shrinkPicture(file);
    setPicture({ blob, address: URL.createObjectURL(blob) });
    input.current?.focus();
  });
  const stopEditing = () => { setEditing(null); setText(drafts.get(roomId) ?? ''); };

  const send = () => {
    if (task.isBusy || (!text.trim() && !picture && !idea)) return;
    void task.run(async () => {
      if (editing) {
        await call('edit_message', { message: editing.id, body: text });
        merge([{ ...editing, body: text.trim(), edited_at: new Date().toISOString() }]);
        return stopEditing();
      }
      const path = picture ? await sendPicture(me.id, picture.blob) : null;
      const sent = await call<Message>('send', { room: roomId, body: text, reply_to: replyTo?.id ?? null, picture: path, idea });
      isAtEnd.current = true;
      merge([sent]);
      drafts.delete(roomId);
      setText('');
      setReplyTo(null);
      setIdea(null);
      dropPicture();
      tellTyping(false);
    }).then(() => input.current?.focus());
  };

  const act = (work: () => Promise<unknown>) => void task.run(work);
  const react = (m: Message, emoji: Reaction) => {
    const people = m.reactions[emoji] ?? [];
    const next = people.includes(me.id) ? people.filter(id => id !== me.id) : [...people, me.id];
    const { [emoji]: _, ...others } = m.reactions;
    merge([{ ...m, reactions: next.length ? { ...m.reactions, [emoji]: next } : others }]);
    act(() => call('react', { message: m.id, emoji }).catch(e => { merge([m]); throw e; }));
  };
  const jump = (id: number) => {
    const row = document.getElementById(`message-${id}`);
    row?.scrollIntoView({ block: 'center' });
    row?.animate([{ backgroundColor: 'color-mix(in oklab, var(--accent) 25%, transparent)' }, { backgroundColor: 'transparent' }], 1200);
  };
  const brief = (m: Message) => (m.is_removed ? 'Removed message' : m.body.slice(0, 120) || (m.idea ? `${m.idea.pair} ${m.idea.direction}` : m.picture ? 'Picture' : 'System'));

  return (
    <div className="hub-chat" onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); if (!closed) addPicture([...e.dataTransfer.files].find(f => f.type.startsWith('image/'))); }}>
      <div ref={scroller} className="hub-messages" onScroll={onScroll} tabIndex={0} role="log" aria-label="Messages">
        {!isLoaded ? <Loading problem={problem} onRetry={catchUp} /> : list.length === 0 ? <Empty title="Nothing here yet" text={welcome ?? 'Write the first message.'} /> : (
          <ol>
            {!hasOlder && <li className="h-2" />}
            {list.map((m, i) => {
              const before = list[i - 1];
              const isNewDay = !before || new Date(before.created_at).toDateString() !== new Date(m.created_at).toDateString();
              const isFirst = isNewDay || before.author_id !== m.author_id || Date.parse(m.created_at) - Date.parse(before.created_at) > GROUP_MS || !!m.reply_to;
              const original = m.reply_to ? messages.get(m.reply_to) : undefined;
              return (
                <React.Fragment key={m.id}>
                  {isNewDay && <li className="hub-day">{dayOf(m.created_at)}</li>}
                  <MessageView
                    message={m} isFirst={isFirst} person={person(m.author_id)} meId={me.id} canModerate={canModerate} canWrite={!closed} isOpen={openId === m.id}
                    quoted={m.reply_to ? (original && !blocked.has(original.author_id) ? { name: person(original.author_id).name, text: brief(original) } : { name: 'Reply', text: 'to an earlier message' }) : null}
                    system={m.system_id ? systems.get(m.system_id) : null}
                    onOpen={setOpenId} onPerson={id => go({ page: 'person', id })} onPicture={setViewed} onSize={onSize} onJump={jump} onReact={react}
                    onReply={target => { setReplyTo(target); setEditing(null); input.current?.focus(); }}
                    onEdit={target => { setEditing(target); setReplyTo(null); setText(target.body); input.current?.focus(); }}
                    onRemove={target => act(async () => { await call('remove_message', { message: target.id }); merge([{ ...target, is_removed: true }]); })}
                    onReport={target => report({ kind: 'message', id: target.id, name: `this message from ${person(target.author_id).name}` })}
                  />
                </React.Fragment>
              );
            })}
          </ol>
        )}
      </div>
      <div className="hub-writer">
        {hasNew && <button type="button" className="hub-button hub-newer" onClick={() => { toEnd(); setHasNew(false); }}><ArrowDown className="w-4 h-4" />New messages</button>}
        <p className="hub-typing" aria-live="polite">{typing.length > 0 && (typing.length > 2 ? 'Several people are typing…' : `${typing.map(id => person(id).name).join(' and ')} ${typing.length > 1 ? 'are' : 'is'} typing…`)}</p>
        {closed ? <div className="hub-bar"><span>{closed}</span></div> : (
          <form className="hub-write" onSubmit={e => { e.preventDefault(); send(); }}>
            {(replyTo || editing) && <div className="hub-attached"><span className="flex-1 truncate">{editing ? 'Changing your message' : `Replying to ${person(replyTo!.author_id).name}: ${brief(replyTo!)}`}</span><button type="button" className="hub-icon" aria-label="Cancel" onClick={() => (editing ? stopEditing() : setReplyTo(null))}><X className="w-4 h-4" /></button></div>}
            {picture && <div className="hub-attached"><img src={picture.address} alt="The picture to send" /><span className="flex-1">Picture</span><button type="button" className="hub-icon" aria-label="Remove the picture" onClick={dropPicture}><X className="w-4 h-4" /></button></div>}
            {idea && <div className="hub-attached"><span className="flex-1">Idea: {idea.pair} {idea.direction}</span><button type="button" className="hub-icon" aria-label="Remove the idea" onClick={() => setIdea(null)}><X className="w-4 h-4" /></button></div>}
            <div>
              {!editing && <>
                <button type="button" className="hub-icon" aria-label="Add a picture" title="Add a picture. You can also paste one." onClick={() => files.current?.click()}><ImagePlus className="w-4 h-4" /></button>
                <button type="button" className="hub-icon" aria-label="Share a trade idea" title="Share a trade idea" onClick={() => setIsAddingIdea(true)}><Target className="w-4 h-4" /></button>
              </>}
              <textarea
                ref={input} rows={1} maxLength={2000} value={text} placeholder="Write a message" aria-label="Message" onChange={e => write(e.target.value)}
                onPaste={e => { const file = [...e.clipboardData.files].find(f => f.type.startsWith('image/')); if (file) { e.preventDefault(); addPicture(file); } }}
                onKeyDown={e => {
                  // On a touch screen Enter makes a new line, as there is a button for sending
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && !window.matchMedia('(pointer: coarse)').matches) { e.preventDefault(); send(); }
                  if (e.key === 'Escape') { if (editing) stopEditing(); setReplyTo(null); }
                }}
              />
              <button type="submit" className="hub-icon is-send" aria-label="Send" disabled={task.isBusy || (!text.trim() && !picture && !idea)}>{task.isBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}</button>
            </div>
            <input ref={files} type="file" accept="image/*" hidden onChange={e => { addPicture(e.target.files?.[0]); e.target.value = ''; }} />
          </form>
        )}
        <Problem text={task.problem} />
      </div>
      {isAddingIdea && <IdeaDialog onClose={() => setIsAddingIdea(false)} onDone={made => { setIdea(made); setIsAddingIdea(false); }} />}
      {viewed && <ModalPortal><button type="button" className="hub-viewer fixed inset-0" aria-label="Close the picture" autoFocus onClick={() => setViewed('')} onKeyDown={e => { if (e.key === 'Escape') setViewed(''); }}><img src={viewed} alt="" /></button></ModalPortal>}
    </div>
  );
};
