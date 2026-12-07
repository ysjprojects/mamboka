import classNames from 'classnames';
import {
  type FC,
  type PointerEvent as ReactPointerEvent,
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import {Sfx} from '@/game/audio';
import {type Phase, type RunState, MambokaEngine} from '@/game/engine';
import {
  type ActiveGroup,
  type GroupMeta,
  DEFAULT_GROUP_ID,
  defaultGroup,
  deleteGroup,
  listGroups,
  readSelectedGroupId,
  resolveGroup,
  saveGroup,
  saveSelectedGroupId,
} from '@/game/groups';
import {
  type ScoreEntry,
  readLeaderboard,
  readPlayerName,
  recordScore,
  renameEntry,
  savePlayerName,
} from '@/game/leaderboard';
import {Renderer} from '@/game/renderer';
import {DROPPABLE_TIERS, MAMBO_CANCEL_POINTS, TIERS} from '@/game/roster';
import {type SavedRun, readRun, saveRun} from '@/game/run';
import {type TierShape, loadShapes} from '@/game/shapes';
import {type RunStats, runStats} from '@/game/stats';
import {forgetUnlocked, readUnlocked, saveUnlocked} from '@/game/unlocks';

import {GroupsModal} from './Groups';
import {
  EvolutionRing,
  GroupsIcon,
  MutedIcon,
  NextBubble,
  Overlay,
  PauseIcon,
  PlayIcon,
  RestartIcon,
  RoundButton,
  ScorePill,
  SoundIcon,
  StatsIcon,
  TrophyIcon,
} from './hud';
import {LeaderboardCard, LeaderboardModal, NameField} from './Leaderboard';
import {NewCharacterCard} from './NewCharacter';
import {StatsModal, StatsTiles} from './Stats';

const BEST_KEY = 'mamboka.best';
/** Keyboard aiming speed, world units per ms. */
const KEY_SPEED = 0.55;
/** A tap or key press already on its way when the "New character!" card pops up cannot close it for this long. */
const UNLOCK_GUARD_MS = 400;

const readBest = (): number => {
  const raw = Number(localStorage.getItem(BEST_KEY));
  return Number.isFinite(raw) && raw > 0 ? raw : 0;
};

/** A character group together with its traced silhouettes, ready for the engine. */
interface Active {
  group: ActiveGroup;
  shapes: TierShape[];
  /** A saved run to pick up (paused), or null to start a new one. */
  run: RunState | null;
}

type Modal = 'help' | 'groups' | 'leaderboard' | 'stats' | 'restart' | 'unlock' | null;

interface MambokaGameProps {
  /** CSS font-family of the display font (also used for canvas text). */
  fontFamily: string;
}

const MambokaGame: FC<MambokaGameProps> = memo(({fontFamily}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<MambokaEngine | null>(null);
  const rendererRef = useRef<Renderer | null>(null);
  const sfxRef = useRef<Sfx | null>(null);
  const keysRef = useRef({left: false, right: false});
  const pointerRef = useRef<{id: number} | null>(null);
  const hudRefs = useRef<{header: HTMLElement | null; left: HTMLElement | null; right: HTMLElement | null}>({
    header: null,
    left: null,
    right: null,
  });
  const setHeaderRef = useCallback((el: HTMLElement | null) => void (hudRefs.current.header = el), []);
  const setLeftRef = useCallback((el: HTMLElement | null) => void (hudRefs.current.left = el), []);
  const setRightRef = useCallback((el: HTMLElement | null) => void (hudRefs.current.right = el), []);

  const [active, setActive] = useState<Active | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [customGroups, setCustomGroups] = useState<GroupMeta[]>([]);
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(0);
  const [next, setNext] = useState(0);
  const [phase, setPhase] = useState<Phase>('ready');
  const [muted, setMuted] = useState(false);
  const [modal, setModal] = useState<Modal>(null);
  const [overCard, setOverCard] = useState(false);
  const [board, setBoard] = useState<ScoreEntry[]>([]);
  const [playerName, setPlayerName] = useState('');
  const [lastEntryId, setLastEntryId] = useState<string | null>(null);
  const [debug, setDebug] = useState(false);
  /** Stats of the run, taken when the Stats modal opens and at game over. */
  const [stats, setStats] = useState<RunStats | null>(null);
  /** The character the "New character!" card introduces (shown while `modal` is 'unlock'). */
  const [newcomer, setNewcomer] = useState({tier: 0, accent: ''});

  // The 'over' handler is bound once per engine; it reads the current name and group from refs.
  const playerNameRef = useRef('');
  const activeRef = useRef<Active | null>(null);
  activeRef.current = active;

  // A modal pauses a running game and resumes it on close; a game the player paused stays paused.
  const modalPausedRef = useRef(false);
  /** When the "New character!" card popped up (`performance.now()`); UNLOCK_GUARD_MS counts from here. */
  const unlockAtRef = useRef(-Infinity);

  /* ------------------------------------------------------------ character groups */

  const activationRef = useRef(0);
  /**
   * Loads a group (falling back to the original cast) and traces its silhouettes; a new engine
   * follows. It picks up `saved` when that run was played with the group that ends up active.
   */
  const activate = useCallback(async (id: string, saved: SavedRun | null = null) => {
    const token = ++activationRef.current;
    setLoading(true);
    setLoadError(null);
    let group: ActiveGroup | null = null;
    try {
      if (id !== DEFAULT_GROUP_ID) {
        const meta = (await listGroups()).find(g => g.id === id);
        group = meta ? await resolveGroup(meta) : null;
      }
      group ??= defaultGroup();
      const shapes = await loadShapes(group.sources);
      if (token !== activationRef.current) {
        group.release();
        return;
      }
      activeRef.current?.group.release();
      saveSelectedGroupId(group.id);
      setLastEntryId(null);
      setOverCard(false);
      setActive({group, shapes, run: saved?.group === group.id ? saved.state : null});
    } catch (err) {
      group?.release();
      if (token === activationRef.current) setLoadError(err instanceof Error ? err.message : String(err));
    } finally {
      if (token === activationRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const name = readPlayerName();
    setPlayerName(name);
    playerNameRef.current = name;
    setBoard(readLeaderboard());
    listGroups()
      .then(setCustomGroups)
      .catch((err: unknown) => console.warn('Mamboka: custom groups unavailable', err));
    // A launch picks up the saved run, and iOS relaunches a home-screen app it threw away in the background.
    void activate(readSelectedGroupId(), readRun());
  }, [activate]);

  const refreshGroups = useCallback(async () => setCustomGroups(await listGroups()), []);

  const playDefault = useCallback(() => void activate(DEFAULT_GROUP_ID), [activate]);

  /* ------------------------------------------------------------ engine lifecycle */

  useEffect(() => {
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!active || !canvas || !stage) return;
    const {group, shapes, run} = active;

    // Only the original cast has voice lines; uploads keep the synthesised pops and jingles.
    const sfx = new Sfx(group.voices);
    sfxRef.current = sfx;
    setMuted(sfx.muted);

    const engine = new MambokaEngine(shapes, readBest(), run);
    const colors = group.isDefault ? TIERS.map(t => t.color) : shapes.map(s => s.tint);
    const renderer = new Renderer(canvas, shapes, engine, fontFamily, colors);
    engineRef.current = engine;
    rendererRef.current = renderer;
    if (process.env.NODE_ENV !== 'production') {
      (window as unknown as {__mamboka?: MambokaEngine}).__mamboka = engine;
    }
    setScore(engine.score);
    setBest(engine.best);
    setNext(engine.next);
    setPhase(engine.phase);

    // The first merge ever to make a character with this group introduces it with a card. What a
    // run picked up from storage already holds is not new, whatever the record says.
    let unlocked = readUnlocked(group.id);
    const unlock = (tier: number): boolean => {
      if (tier <= unlocked) return false;
      unlocked = tier;
      saveUnlocked(group.id, tier);
      return true;
    };
    for (const piece of engine.pieces.values()) unlock(piece.tier);

    // iOS throws a backgrounded home-screen app away and starts it afresh on the next launch, so the
    // run is saved whenever the page is hidden and each time a new character appears: a page killed
    // without warning loses one drop at most. A new or finished run removes the saved one.
    const save = () => saveRun(group.id, engine.snapshot());
    save();
    // Hidden: pause so the physics does not run away, and save, as this page may never be shown again.
    const onVisibility = () => {
      if (!document.hidden) return;
      engine.pause();
      save();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', save);

    const offs = [
      engine.on('score', e => {
        setScore(e.score);
        setBest(e.best);
        localStorage.setItem(BEST_KEY, String(e.best));
      }),
      engine.on('hold', e => {
        setNext(e.next);
        if (e.held !== null) save();
      }),
      engine.on('phase', e => setPhase(e.phase)),
      engine.on('drop', () => sfx.drop()),
      engine.on('land', e => sfx.land(e.tier)),
      engine.on('merge', e => {
        const now = performance.now();
        renderer.burst(e.x, e.y, e.tier, now);
        renderer.popup(e.x, e.y - 30, `+${e.points}`, now);
        if (e.piece) {
          renderer.markSpawn(e.piece.id, now);
          sfx.merge(e.tier);
          if (unlock(e.tier)) {
            // "New character!": the game waits behind the card, as it does behind any other modal.
            engine.pause();
            modalPausedRef.current = true;
            unlockAtRef.current = now;
            setNewcomer({tier: e.tier, accent: colors[e.tier]});
            setModal('unlock');
          }
        } else {
          sfx.cancel();
        }
      }),
      engine.on('over', e => {
        save(); // removes it: a finished run is not picked up again
        setStats(runStats(engine.mergeTimes, engine.drops, engine.simTime));
        sfx.gameOver();
        if (e.score > 0) {
          const entry = recordScore(playerNameRef.current, e.score, group.title);
          setBoard(readLeaderboard());
          setLastEntryId(entry.id);
        }
        // A quick Restart beats the card to it; the card is for a run that is still over.
        window.setTimeout(() => {
          if (engine.phase === 'over') setOverCard(true);
        }, 900);
      }),
    ];

    // The canvas spans the whole page (so the wood/gingham backdrop is continuous under the HUD);
    // the world itself is fitted into the area the HUD overlays leave free. Only one of the two
    // HUDs is displayed at a time, so the hidden one measures 0.
    const fit = () => {
      const insets = {
        top: hudRefs.current.header?.offsetHeight ?? 0,
        bottom: 0,
        left: hudRefs.current.left?.offsetWidth ?? 0,
        right: hudRefs.current.right?.offsetWidth ?? 0,
      };
      renderer.resize(stage.clientWidth, stage.clientHeight, window.devicePixelRatio || 1, insets);
    };
    const observer = new ResizeObserver(fit);
    observer.observe(stage);
    fit();

    let raf = 0;
    let last = performance.now();
    const frame = () => {
      // Effects are stamped with performance.now(), so the loop uses the same clock rather than the
      // rAF timestamp (which can trail it by a frame or more after a long task).
      const now = performance.now();
      const dt = Math.min(now - last, 100);
      last = now;
      const keys = keysRef.current;
      if (keys.left !== keys.right) engine.nudge((keys.right ? 1 : -1) * KEY_SPEED * dt);
      engine.update(dt);
      renderer.render(now, dt);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', save);
      offs.forEach(off => off());
      sfx.stopVoices();
      engine.destroy();
      engineRef.current = null;
      rendererRef.current = null;
      sfxRef.current = null;
    };
  }, [active, fontFamily]);

  /* ------------------------------------------------------------ controls */

  const restart = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    sfxRef.current?.unlock();
    sfxRef.current?.stopVoices();
    sfxRef.current?.click();
    engine.reset();
    rendererRef.current?.clearEffects();
    // The confirmation may have paused the run this one replaces.
    modalPausedRef.current = false;
    setOverCard(false);
    setModal(null);
    setLastEntryId(null);
  }, []);

  const togglePause = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    sfxRef.current?.unlock();
    sfxRef.current?.click();
    if (engine.phase === 'paused') engine.resume();
    else engine.pause();
  }, []);

  const resume = useCallback(() => {
    // After a launch that picked up a saved run, this is the first tap: unlock like the other buttons.
    sfxRef.current?.unlock();
    sfxRef.current?.click();
    engineRef.current?.resume();
    setModal(null);
  }, []);

  const openModal = useCallback((kind: Exclude<Modal, null>) => {
    sfxRef.current?.unlock();
    sfxRef.current?.click();
    const engine = engineRef.current;
    if (engine?.phase === 'ready') modalPausedRef.current = true;
    engine?.pause();
    setModal(kind);
  }, []);
  const openHelp = useCallback(() => openModal('help'), [openModal]);
  const openGroups = useCallback(() => openModal('groups'), [openModal]);
  const openLeaderboard = useCallback(() => openModal('leaderboard'), [openModal]);
  const openStats = useCallback(() => {
    const engine = engineRef.current;
    if (engine) setStats(runStats(engine.mergeTimes, engine.drops, engine.simTime));
    openModal('stats');
  }, [openModal]);

  // Restart from the HUD, the pause menu or R: a run under way is only thrown away after a second yes.
  const askRestart = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    if (engine.phase === 'over' || engine.drops === 0) restart();
    else openModal('restart');
  }, [openModal, restart]);

  const closeModal = useCallback(() => {
    // Closing "New character!" with a tap or key press that was meant for the game would hide it unseen.
    if (performance.now() - unlockAtRef.current < UNLOCK_GUARD_MS) return;
    sfxRef.current?.click();
    setModal(null);
    if (modalPausedRef.current) engineRef.current?.resume();
    modalPausedRef.current = false;
  }, []);

  const toggleMute = useCallback(() => {
    const sfx = sfxRef.current;
    if (!sfx) return;
    sfx.unlock();
    sfx.setMuted(!sfx.muted);
    setMuted(sfx.muted);
    if (!sfx.muted) sfx.click();
  }, []);

  const changeName = useCallback(
    (name: string) => {
      setPlayerName(name);
      playerNameRef.current = name;
      savePlayerName(name);
      if (lastEntryId) setBoard(renameEntry(lastEntryId, name));
    },
    [lastEntryId],
  );

  const selectGroup = useCallback(
    (id: string) => {
      sfxRef.current?.click();
      setModal(null);
      modalPausedRef.current = false;
      void activate(id);
    },
    [activate],
  );

  const saveCustomGroup = useCallback(
    async (meta: GroupMeta, images: Blob[]) => {
      await saveGroup(meta, images);
      // Its characters may have changed, so they are new again.
      forgetUnlocked(meta.id);
      await refreshGroups();
      // A new group is played right away; edits to the current group reload it.
      const isNew = !customGroups.some(g => g.id === meta.id);
      if (isNew || activeRef.current?.group.id === meta.id) selectGroup(meta.id);
    },
    [customGroups, refreshGroups, selectGroup],
  );

  const removeCustomGroup = useCallback(
    async (id: string) => {
      await deleteGroup(id);
      forgetUnlocked(id);
      await refreshGroups();
      if (activeRef.current?.group.id === id) selectGroup(DEFAULT_GROUP_ID);
    },
    [refreshGroups, selectGroup],
  );

  // Pointer aiming: hover/drag moves Poppy, release (or a tap) drops at that x.
  const aim = useCallback((e: ReactPointerEvent<HTMLCanvasElement>) => {
    const engine = engineRef.current;
    const renderer = rendererRef.current;
    if (!engine || !renderer) return;
    const rect = e.currentTarget.getBoundingClientRect();
    engine.moveTo(renderer.toWorldX(e.clientX - rect.left));
  }, []);

  const onPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLCanvasElement>) => {
      if (!e.isPrimary) return;
      // Only a mouse pointerdown grants user activation; a touch one does not, so unlocking
      // there would leave the AudioContext suspended (see onPointerUp).
      if (e.pointerType === 'mouse') sfxRef.current?.unlock();
      pointerRef.current = {id: e.pointerId};
      e.currentTarget.setPointerCapture(e.pointerId);
      aim(e);
    },
    [aim],
  );

  const onPointerMove = useCallback(
    (e: ReactPointerEvent<HTMLCanvasElement>) => {
      if (pointerRef.current ? pointerRef.current.id === e.pointerId : e.pointerType === 'mouse') aim(e);
    },
    [aim],
  );

  const onPointerUp = useCallback(
    (e: ReactPointerEvent<HTMLCanvasElement>) => {
      if (pointerRef.current?.id !== e.pointerId) return;
      pointerRef.current = null;
      // pointerup/touchend is the first activation-triggering event of a tap or drag on phones.
      sfxRef.current?.unlock();
      aim(e);
      engineRef.current?.drop();
    },
    [aim],
  );

  const onPointerCancel = useCallback(() => {
    pointerRef.current = null;
  }, []);

  // A card is up (a modal, the pause menu or the game-over card): the keys that drop belong to it.
  const cardOpen = modal !== null || phase === 'paused' || (phase === 'over' && overCard);

  // Keyboard: arrows aim, space/down drops, P pauses, R restarts, D shows silhouettes.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const engine = engineRef.current;
      if (!engine || e.metaKey || e.ctrlKey || e.altKey) return;
      // Typing a name or a group title must not drop characters or restart the game.
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      switch (e.key) {
        case 'ArrowLeft':
          keysRef.current.left = true;
          e.preventDefault();
          break;
        case 'ArrowRight':
          keysRef.current.right = true;
          e.preventDefault();
          break;
        case ' ':
        case 'ArrowDown':
        case 'Enter':
          if (cardOpen) {
            // They work the card's focused button, but only as a new press: a key still held from
            // dropping must not answer a card that has just appeared.
            if (e.repeat && e.key !== 'ArrowDown') e.preventDefault();
            break;
          }
          e.preventDefault();
          sfxRef.current?.unlock();
          engine.drop();
          break;
        case 'p':
        case 'P':
        case 'Escape':
          if (modal) closeModal();
          else if (engine.phase !== 'over') togglePause();
          break;
        case 'r':
        case 'R':
          // A held key must not answer the question it has just asked; a second press is the yes.
          if (e.repeat) break;
          if (modal === 'restart') restart();
          else if (!modal) askRestart();
          break;
        case 'd':
        case 'D':
          setDebug(d => !d);
          break;
        default:
          break;
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') keysRef.current.left = false;
      if (e.key === 'ArrowRight') keysRef.current.right = false;
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [askRestart, cardOpen, closeModal, modal, restart, togglePause]);

  useEffect(() => {
    if (rendererRef.current) rendererRef.current.debug = debug;
  }, [debug, active]);

  /* ------------------------------------------------------------ render */

  const rootStyle = useMemo(() => ({fontFamily}), [fontFamily]);
  const group = active?.group ?? null;
  const sources = group?.sources ?? EMPTY;
  const names = group?.names ?? EMPTY;
  const showPause = phase === 'paused' && modal === null;

  return (
    <div className="mamboka relative h-dvh w-full overflow-hidden bg-[#c9884a]" ref={stageRef} style={rootStyle}>
      <canvas
        aria-label="Mamboka play field"
        className={classNames(
          'absolute inset-0 h-full w-full',
          phase === 'ready' ? 'cursor-crosshair' : 'cursor-default',
        )}
        onPointerCancel={onPointerCancel}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        ref={canvasRef}
        role="application"
      />
      {loading && (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center text-[#fff5e2]">
          <span className="mk-banner animate-pulse rounded-full px-4 py-1 text-sm">tracing silhouettes…</span>
        </div>
      )}
      {loadError && (
        <Overlay label="Could not load characters">
          <div className="mk-card mk-pop w-full max-w-sm overflow-hidden text-center">
            <div className="mk-banner py-2 text-xl">Could not load characters</div>
            <div className="flex flex-col gap-3 p-5 text-sm">
              <p>{loadError}</p>
              <button className="mk-pill mk-pill-primary py-2 text-base" onClick={playDefault} type="button">
                Use the original characters
              </button>
              <button className="mk-pill mk-pill-secondary py-2 text-base" onClick={openGroups} type="button">
                Manage groups
              </button>
            </div>
          </div>
        </Overlay>
      )}

      {/* Portrait HUD (phones, portrait tablets): one row across the top, like the Aladdin X mobile
          version. Restart, characters, leaderboard and help live in the pause menu and on the
          game-over card, so a stray tap cannot end a run. */}
      <header
        className="mk-hud wide:hidden absolute inset-x-0 top-0 z-10 flex items-center justify-center gap-2 px-3 pb-1 pt-[max(0.5rem,env(safe-area-inset-top))]"
        ref={setHeaderRef}>
        <ScorePill best={best} score={score} />
        <NextBubble name={names[next] ?? ''} size="sm" src={sources[next] ?? ''} tier={next} />
        <RoundButton label={muted ? 'Unmute' : 'Mute'} onClick={toggleMute}>
          {muted ? <MutedIcon /> : <SoundIcon />}
        </RoundButton>
        <RoundButton label={phase === 'paused' ? 'Resume' : 'Pause'} onClick={togglePause}>
          {phase === 'paused' ? <PlayIcon /> : <PauseIcon />}
        </RoundButton>
      </header>

      {/* Landscape HUD (desktop): score + leaderboard on the left, Next + evolution ring on the right, like the Switch layout. */}
      <aside
        className="mk-hud wide:flex absolute inset-y-0 left-0 z-10 hidden w-56 flex-col items-center justify-center gap-6 pl-[max(1rem,env(safe-area-inset-left))] pr-4 lg:w-64 [@media(max-height:620px)]:gap-3"
        ref={setLeftRef}>
        <div className="mk-bubble h-44 w-44 shrink-0 lg:h-52 lg:w-52 [@media(max-height:620px)]:h-36 [@media(max-height:620px)]:w-36">
          <span className="mk-label text-lg">Score</span>
          <span className="mk-digits text-4xl lg:text-5xl">{score}</span>
          <span className="mk-best mt-3 rounded-full bg-white/50 px-2.5 py-1 text-[10px] uppercase leading-none tracking-wider">
            Best {best}
          </span>
        </div>
        <div className="w-full [@media(max-height:620px)]:hidden">
          <LeaderboardCard entries={board} highlightId={lastEntryId} onOpen={openLeaderboard} score={score} />
        </div>
      </aside>

      <aside
        className="mk-hud wide:flex absolute inset-y-0 right-0 z-10 hidden w-56 flex-col items-center justify-center gap-5 pl-4 pr-[max(1rem,env(safe-area-inset-right))] lg:w-64 [@media(max-height:620px)]:gap-3"
        ref={setRightRef}>
        <NextBubble name={names[next] ?? ''} size="lg" src={sources[next] ?? ''} tier={next} />
        <div className="[@media(max-height:620px)]:hidden">
          <EvolutionRing names={names} size={200} sources={sources} />
        </div>
        {/* The group in play; opens the Characters picker. */}
        <button
          aria-label={`Change characters (playing ${group?.title ?? '…'})`}
          className="mk-chip max-w-full [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:shrink-0"
          onClick={openGroups}
          title="Change characters"
          type="button">
          <GroupsIcon />
          <span className="truncate">{group?.title ?? '…'}</span>
        </button>
        <div className="flex flex-col items-center gap-3">
          <div className="flex gap-3">
            <RoundButton label={phase === 'paused' ? 'Resume' : 'Pause'} onClick={togglePause}>
              {phase === 'paused' ? <PlayIcon /> : <PauseIcon />}
            </RoundButton>
            <RoundButton label="Restart" onClick={askRestart}>
              <RestartIcon />
            </RoundButton>
            <RoundButton label={muted ? 'Unmute' : 'Mute'} onClick={toggleMute}>
              {muted ? <MutedIcon /> : <SoundIcon />}
            </RoundButton>
          </div>
          <div className="flex gap-3">
            <RoundButton label="Leaderboard" onClick={openLeaderboard} size="sm">
              <TrophyIcon />
            </RoundButton>
            <RoundButton label="Stats" onClick={openStats} size="sm">
              <StatsIcon />
            </RoundButton>
            <RoundButton label="How to play" onClick={openHelp} size="sm">
              <span className="text-lg font-bold leading-none">?</span>
            </RoundButton>
          </div>
        </div>
        {/* Landscape phones and tablets have no keys to hint at. */}
        <p className="flex flex-col items-center gap-1.5 rounded-2xl bg-[rgba(255,246,228,0.4)] px-3 py-2 text-[11px] leading-none [@media(hover:none)]:hidden">
          <span className="flex items-center gap-1">
            <kbd className="mk-kbd">←</kbd>
            <kbd className="mk-kbd">→</kbd> aim
            <span className="mx-0.5 opacity-50">·</span>
            <kbd className="mk-kbd">Space</kbd> drop
          </span>
          <span className="flex items-center gap-1">
            <kbd className="mk-kbd">P</kbd> pause
            <span className="mx-0.5 opacity-50">·</span>
            <kbd className="mk-kbd">R</kbd> restart
          </span>
        </p>
      </aside>

      {showPause && (
        <Overlay label="Paused">
          <div className="mk-card mk-pop w-72 overflow-hidden text-center">
            <div className="mk-banner py-2 text-2xl">Paused</div>
            <div className="flex flex-col gap-2.5 p-5">
              <button className="mk-pill mk-pill-primary py-2 text-lg" data-autofocus onClick={resume} type="button">
                Resume
              </button>
              <button className="mk-pill mk-pill-secondary py-2 text-lg" onClick={openGroups} type="button">
                Characters
              </button>
              <button className="mk-pill mk-pill-secondary py-2 text-lg" onClick={openLeaderboard} type="button">
                Leaderboard
              </button>
              <button className="mk-pill mk-pill-secondary py-2 text-lg" onClick={openStats} type="button">
                Stats
              </button>
              <button className="mk-pill mk-pill-secondary py-2 text-lg" onClick={openHelp} type="button">
                How to play
              </button>
              {/* Restart throws the run away; a rule keeps it apart from the harmless entries. */}
              <hr className="border-[#f1d5a4]" />
              <button className="mk-pill mk-pill-secondary py-2 text-lg" onClick={askRestart} type="button">
                Restart
              </button>
            </div>
          </div>
        </Overlay>
      )}
      {modal === 'help' && <HelpCard names={names} onClose={closeModal} sources={sources} />}
      {modal === 'leaderboard' && <LeaderboardModal entries={board} highlightId={lastEntryId} onClose={closeModal} />}
      {modal === 'stats' && stats && <StatsModal onClose={closeModal} stats={stats} />}
      {modal === 'restart' && <RestartCard onCancel={closeModal} onRestart={restart} score={score} />}
      {modal === 'unlock' && (
        <NewCharacterCard
          accent={newcomer.accent}
          count={sources.length}
          name={names[newcomer.tier] ?? ''}
          onClose={closeModal}
          src={sources[newcomer.tier] ?? ''}
          tier={newcomer.tier}
        />
      )}
      {modal === 'groups' && (
        <GroupsModal
          activeId={group?.id ?? DEFAULT_GROUP_ID}
          defaultThumbs={DEFAULT_THUMBS}
          groups={customGroups}
          onClose={closeModal}
          onDelete={removeCustomGroup}
          onSave={saveCustomGroup}
          onSelect={selectGroup}
        />
      )}
      {phase === 'over' && overCard && modal === null && (
        <GameOverCard
          best={best}
          board={board}
          lastEntryId={lastEntryId}
          names={names}
          onGroups={openGroups}
          onHelp={openHelp}
          onLeaderboard={openLeaderboard}
          onName={changeName}
          onRestart={restart}
          onStats={openStats}
          playerName={playerName}
          score={score}
          sources={sources}
          stats={stats}
        />
      )}
    </div>
  );
});
MambokaGame.displayName = 'MambokaGame';

export default MambokaGame;

const EMPTY: readonly string[] = [];
const DEFAULT_THUMBS: string[] = [];
for (const t of TIERS) DEFAULT_THUMBS.push(t.src);

/* ---------------------------------------------------------------- cards */

/** True when launched from a home-screen icon (iOS exposes `navigator.standalone`; others the display-mode query). */
const isStandalone = () =>
  (navigator as Navigator & {standalone?: boolean}).standalone === true ||
  window.matchMedia('(display-mode: standalone)').matches;

const HelpCard: FC<{sources: readonly string[]; names: readonly string[]; onClose: () => void}> = memo(
  ({sources, names, onClose}) => {
    const last = names[names.length - 1] ?? 'Mambo';
    const standalone = useMemo(isStandalone, []);
    return (
      <Overlay label="How to play" onClose={onClose}>
        <div className="mk-card mk-pop flex max-h-full w-full max-w-2xl flex-col overflow-hidden">
          <div className="mk-banner py-2 text-center text-2xl">How to play</div>
          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-5 text-sm leading-relaxed md:text-base">
            <p>
              There are {TIERS.length} characters in total. Drop them into the box; when two of the same kind touch,
              they evolve into the next one. Evolve all the way to <b>{last}</b> so you can fit more in the box.
            </p>
            <div className="self-center">
              <EvolutionRing names={names} size={200} sources={sources} />
            </div>
            <ul className="list-disc space-y-1 pl-5">
              <li>
                Only the {DROPPABLE_TIERS} smallest characters fall from Poppy the cloud; the Next bubble shows what
                comes after.
              </li>
              <li>
                Points per evolution:{' '}
                {TIERS.slice(1)
                  .map(t => t.points)
                  .join(', ')}
                . Two of the biggest cancel out for {MAMBO_CANCEL_POINTS}.
              </li>
              <li>The characters stack by their real silhouettes, not boxes, so they nestle into each other.</li>
              <li>If a character settles above the rim of the box, it is game over.</li>
              <li>Leave in the middle of a run and it comes back paused, right where it was, next time.</li>
              <li>
                Touch: drag Poppy and release, or tap where you want to drop. Keyboard: ← → aim, space drops, P pauses,
                R restarts.
              </li>
              <li>
                <b>Characters</b> lets you upload your own eleven (smallest → biggest) and save them as a group;
                <b> Leaderboard</b> keeps named scores on this device; <b>Stats</b> charts this run's merges per minute
                and its momentum. On phones all three are in the pause menu.
              </li>
              {!standalone && (
                <li>
                  On a phone, add Mamboka to the home screen (Share → <b>Add to Home Screen</b>) to play full-screen
                  without the browser bars.
                </li>
              )}
            </ul>
            <p className="mk-best text-xs">A parody of Suika Game (Aladdin X). {last} is the watermelon.</p>
          </div>
          <div className="flex justify-center border-t border-[#f1d5a4] p-3">
            <button
              className="mk-pill mk-pill-primary px-10 py-2 text-lg"
              data-autofocus
              onClick={onClose}
              type="button">
              Back
            </button>
          </div>
        </div>
      </Overlay>
    );
  },
);
HelpCard.displayName = 'HelpCard';

/** Asked before a run under way is thrown away. The safe answer has the focus, so a stray Space keeps the run. */
const RestartCard: FC<{score: number; onCancel: () => void; onRestart: () => void}> = memo(
  ({score, onCancel, onRestart}) => (
    <Overlay label="Restart?" onClose={onCancel}>
      <div className="mk-card mk-pop w-72 overflow-hidden text-center">
        <div className="mk-banner py-2 text-2xl">Restart?</div>
        <div className="flex flex-col gap-2.5 p-5">
          <p className="text-sm leading-relaxed">
            This run and its score of <b>{score}</b> will be thrown away.
          </p>
          <button className="mk-pill mk-pill-primary py-2 text-lg" data-autofocus onClick={onCancel} type="button">
            Keep this run
          </button>
          <button className="mk-pill mk-pill-secondary py-2 text-lg" onClick={onRestart} type="button">
            Restart
          </button>
          {/* Like the key hints of the landscape HUD: nothing to hint at without keys. */}
          <p className="mk-best text-[11px] leading-none [@media(hover:none)]:hidden">
            <kbd className="mk-kbd">R</kbd> again restarts
            <span className="mx-1 opacity-50">·</span>
            <kbd className="mk-kbd">Esc</kbd> keeps the run
          </p>
        </div>
      </div>
    </Overlay>
  ),
);
RestartCard.displayName = 'RestartCard';

const GameOverCard: FC<{
  score: number;
  best: number;
  board: ScoreEntry[];
  lastEntryId: string | null;
  playerName: string;
  sources: readonly string[];
  names: readonly string[];
  onName: (name: string) => void;
  onRestart: () => void;
  onHelp: () => void;
  onGroups: () => void;
  onLeaderboard: () => void;
  stats: RunStats | null;
  onStats: () => void;
}> = memo(
  ({
    score,
    best,
    board,
    lastEntryId,
    playerName,
    sources,
    names,
    onName,
    onRestart,
    onHelp,
    onGroups,
    onLeaderboard,
    stats,
    onStats,
  }) => {
    const rank = lastEntryId ? board.findIndex(e => e.id === lastEntryId) + 1 : 0;
    const isBest = score > 0 && score >= best;
    return (
      <Overlay label="Game over">
        <div className="mk-card mk-pop flex max-h-full w-full max-w-md flex-col overflow-hidden">
          <div className="mk-banner py-2 text-center text-3xl">Game over</div>
          <div className="flex min-h-0 flex-1 flex-col items-center gap-3 overflow-y-auto p-4 sm:p-5">
            <div className="mk-bubble h-36 w-36 shrink-0">
              <span className="mk-label text-base">Score</span>
              <span className="mk-digits text-4xl">{score}</span>
              <span className="mk-best mt-2.5 rounded-full bg-white/50 px-2.5 py-1 text-[10px] uppercase leading-none tracking-wider">
                Best {best}
              </span>
            </div>
            {isBest && <div className="mk-banner rounded-full px-4 py-1 text-sm">\ New best score! /</div>}
            {lastEntryId && (
              <>
                <NameField onChange={onName} value={playerName} />
                <button className="mk-best text-sm hover:underline" onClick={onLeaderboard} type="button">
                  Ranked <b>#{rank}</b> on this device — see the leaderboard
                </button>
              </>
            )}
            {stats && (
              <>
                <StatsTiles dense stats={stats} />
                <button className="mk-best text-sm hover:underline" onClick={onStats} type="button">
                  Merges per minute and momentum — see the run stats
                </button>
              </>
            )}
            <div className="[@media(max-height:700px)]:hidden">
              <EvolutionRing names={names} size={160} sources={sources} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 border-t border-[#f1d5a4] p-3">
            <button className="mk-pill mk-pill-secondary py-2 text-base" onClick={onHelp} type="button">
              How to play
            </button>
            <button className="mk-pill mk-pill-secondary py-2 text-base" onClick={onGroups} type="button">
              Characters
            </button>
            <button className="mk-pill mk-pill-primary col-span-2 py-2 text-lg" onClick={onRestart} type="button">
              Restart
            </button>
          </div>
        </div>
      </Overlay>
    );
  },
);
GameOverCard.displayName = 'GameOverCard';
