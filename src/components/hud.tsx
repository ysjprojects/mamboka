import classNames from 'classnames';
import {
  type FC,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
} from 'react';

export const BUBBLE_SIZES = {
  sm: 'h-16 w-16 shrink-0',
  lg: 'h-40 w-40 shrink-0 lg:h-44 lg:w-44 [@media(max-height:620px)]:h-32 [@media(max-height:620px)]:w-32',
} as const;

const ROUND_SIZES = {
  md: 'h-12 w-12',
  sm: 'h-10 w-10',
} as const;

/** Phone HUD score panel: the score with the best underneath, in one pill that grows with the row. */
export const ScorePill: FC<{score: number; best: number}> = memo(({score, best}) => (
  <div className="mk-bubble mk-bubble-wide h-16 min-w-[7rem] max-w-[13rem] flex-1 px-4">
    <span className="mk-caption leading-none">Score</span>
    <span className="mk-digits mt-1 text-2xl">{score}</span>
    <span className="mk-best mt-1.5 text-[10px] uppercase leading-none tracking-wider">Best {best}</span>
  </div>
));
ScorePill.displayName = 'ScorePill';

export const NextBubble: FC<{tier: number; src: string; name: string; size: keyof typeof BUBBLE_SIZES}> = memo(
  ({tier, src, name, size}) => {
    const large = size === 'lg';
    const style = useMemo(() => ({transform: `scale(${0.75 + 0.06 * tier})`}), [tier]);
    return (
      <div className={classNames('mk-bubble', BUBBLE_SIZES[size])}>
        <span className={large ? 'mk-label text-lg leading-none' : 'mk-caption leading-none'}>Next</span>
        {src && (
          <img
            alt={name}
            className={classNames('mt-1 object-contain', large ? 'h-24 max-w-[80%]' : 'h-9 max-w-[80%]')}
            draggable={false}
            src={src}
            style={style}
          />
        )}
      </div>
    );
  },
);

export const RoundButton: FC<{
  label: string;
  onClick: () => void;
  size?: keyof typeof ROUND_SIZES;
  children: ReactNode;
}> = memo(({label, onClick, size = 'md', children}) => (
  <button
    aria-label={label}
    className={classNames('mk-round shrink-0', ROUND_SIZES[size])}
    onClick={onClick}
    title={label}
    type="button">
    {children}
  </button>
));
RoundButton.displayName = 'RoundButton';

const FOCUSABLE =
  'a[href], button:not(:disabled), input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled), [tabindex]';

/**
 * Modal backdrop for every card. Takes focus while mounted (the `[data-autofocus]` element, else the dialog
 * itself), keeps Tab inside, and hands focus back on the way out. `onClose` makes a tap on the backdrop dismiss it.
 */
export const Overlay: FC<{children: ReactNode; label?: string; onClose?: () => void}> = memo(
  ({children, label, onClose}) => {
    const rootRef = useRef<HTMLDivElement>(null);
    // Whether the press in progress began on the backdrop itself, and has not left it since.
    const pressRef = useRef(false);

    useEffect(() => {
      const root = rootRef.current;
      if (!root) return;
      const previous = document.activeElement;
      // Never an arbitrary first control: a text input would open the phone keyboard.
      (root.querySelector<HTMLElement>('[data-autofocus]') ?? root).focus({preventScroll: true});

      // On the document, so Tab is also caught after focus fell back to <body> (its control unmounted).
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key !== 'Tab' || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
        // Two can be up at once (the group picker over "Could not load characters"); the later one in
        // the document is the one on top, and it alone keeps the focus.
        const overlays = document.querySelectorAll('.mk-overlay');
        if (overlays[overlays.length - 1] !== root) return;
        e.preventDefault();
        // What Tab can land on, in document order.
        const stops = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
          el => el.tabIndex >= 0 && el.getClientRects().length > 0,
        );
        if (stops.length === 0) {
          root.focus();
          return;
        }
        const active = document.activeElement;
        const last = stops.length - 1;
        let target: HTMLElement;
        if (!active || active === root || !root.contains(active)) {
          target = stops[e.shiftKey ? last : 0];
        } else {
          const at = stops.indexOf(active as HTMLElement);
          if (at >= 0) {
            target = stops[e.shiftKey ? (at === 0 ? last : at - 1) : at === last ? 0 : at + 1];
          } else {
            // Focus sits on something Tab skips (tabindex="-1"): continue from its place in the document.
            const after = stops.findIndex(
              el => (active.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
            );
            target = e.shiftKey ? stops[after <= 0 ? last : after - 1] : stops[after < 0 ? 0 : after];
          }
        }
        target.focus();
      };
      document.addEventListener('keydown', onKeyDown);
      return () => {
        document.removeEventListener('keydown', onKeyDown);
        if (previous instanceof HTMLElement && previous.isConnected) previous.focus({preventScroll: true});
      };
    }, []);

    const onPointerDown = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
      pressRef.current = e.target === e.currentTarget;
    }, []);
    // A press dragged from the backdrop onto the card still clicks on the backdrop (the common ancestor).
    const onPointerUp = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
      if (e.target !== e.currentTarget) pressRef.current = false;
    }, []);
    const onClick = useCallback(
      (e: ReactMouseEvent<HTMLDivElement>) => {
        const onBackdrop = pressRef.current && e.target === e.currentTarget;
        pressRef.current = false;
        if (onBackdrop) onClose?.();
      },
      [onClose],
    );

    return (
      <div
        aria-label={label}
        aria-modal="true"
        className="mk-overlay absolute inset-0 z-30 flex items-center justify-center bg-[rgba(70,40,10,0.35)] !outline-none backdrop-blur-[1.5px]"
        onClick={onClick}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        ref={rootRef}
        role="dialog"
        tabIndex={-1}>
        {children}
      </div>
    );
  },
);
Overlay.displayName = 'Overlay';

/** The "Circle of Evolution": all tiers around a ring, smallest at the top, growing clockwise. */
export const EvolutionRing: FC<{size: number; sources: readonly string[]; names: readonly string[]}> = memo(
  ({size, sources, names}) => {
    const style = useMemo(() => ({width: size, height: size}), [size]);
    const items = useMemo(
      () =>
        sources.map((src, i) => {
          const angle = -Math.PI / 2 + (i / sources.length) * Math.PI * 2;
          const radius = size * 0.4;
          return {
            src,
            name: names[i] ?? `#${i + 1}`,
            style: {
              left: size / 2 + Math.cos(angle) * radius,
              top: size / 2 + Math.sin(angle) * radius,
              height: size * (0.075 + i * 0.013),
              maxWidth: size * 0.16,
              transform: 'translate(-50%, -50%)',
            },
          };
        }),
      [size, sources, names],
    );
    return (
      <div className="relative" style={style}>
        <div className="mk-ring absolute inset-[18%]" />
        <span className="mk-caption absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 text-center leading-[1.3] text-[#4f6a28]">
          Circle of
          <br />
          Evolution
        </span>
        {items.map(({src, name, style: s}, i) => (
          <img
            alt={name}
            className="absolute object-contain"
            draggable={false}
            key={i}
            src={src}
            style={s}
            title={name}
          />
        ))}
      </div>
    );
  },
);
EvolutionRing.displayName = 'EvolutionRing';

/* ---------------------------------------------------------------- icons */

export const PauseIcon: FC = memo(() => (
  <svg aria-hidden="true" fill="currentColor" height="18" viewBox="0 0 24 24" width="18">
    <rect height="16" rx="2" width="5" x="5" y="4" />
    <rect height="16" rx="2" width="5" x="14" y="4" />
  </svg>
));
PauseIcon.displayName = 'PauseIcon';

export const PlayIcon: FC = memo(() => (
  <svg aria-hidden="true" fill="currentColor" height="18" viewBox="0 0 24 24" width="18">
    <path d="M7 4.5v15a1 1 0 0 0 1.53.85l12-7.5a1 1 0 0 0 0-1.7l-12-7.5A1 1 0 0 0 7 4.5z" />
  </svg>
));
PlayIcon.displayName = 'PlayIcon';

const STROKE = {
  'aria-hidden': true,
  fill: 'none',
  stroke: 'currentColor',
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  strokeWidth: 2.4,
  viewBox: '0 0 24 24',
} as const;

export const RestartIcon: FC = memo(() => (
  <svg {...STROKE} height="20" strokeWidth="2.6" width="20">
    <path d="M20 12a8 8 0 1 1-2.34-5.66" />
    <path d="M20 4v5h-5" />
  </svg>
));
RestartIcon.displayName = 'RestartIcon';

export const SoundIcon: FC = memo(() => (
  <svg {...STROKE} height="18" width="18">
    <path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor" />
    <path d="M16.5 8.5a5 5 0 0 1 0 7" />
    <path d="M19.5 5.5a9 9 0 0 1 0 13" />
  </svg>
));
SoundIcon.displayName = 'SoundIcon';

export const MutedIcon: FC = memo(() => (
  <svg {...STROKE} height="18" width="18">
    <path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor" />
    <path d="M16 9l5 6" />
    <path d="M21 9l-5 6" />
  </svg>
));
MutedIcon.displayName = 'MutedIcon';

export const TrophyIcon: FC = memo(() => (
  <svg {...STROKE} height="18" width="18">
    <path d="M8 4h8v5a4 4 0 0 1-8 0V4z" />
    <path d="M8 6H5a1 1 0 0 0-1 1 4 4 0 0 0 4 4" />
    <path d="M16 6h3a1 1 0 0 1 1 1 4 4 0 0 1-4 4" />
    <path d="M12 13v4" />
    <path d="M8 20h8" />
    <path d="M9 17h6l1 3H8l1-3z" fill="currentColor" />
  </svg>
));
TrophyIcon.displayName = 'TrophyIcon';

export const StatsIcon: FC = memo(() => (
  <svg {...STROKE} height="18" width="18">
    <path d="M4 20h16" />
    <path d="M7 16v-3" />
    <path d="M12 16V9" />
    <path d="M17 16v-5" />
    <path d="M5 9l5-4 4 3 5-4" />
  </svg>
));
StatsIcon.displayName = 'StatsIcon';

export const GroupsIcon: FC = memo(() => (
  <svg {...STROKE} height="18" width="18">
    <circle cx="8" cy="8" r="3" />
    <circle cx="16.5" cy="9.5" r="2.5" />
    <path d="M3 19a5 5 0 0 1 10 0" />
    <path d="M13.5 18.5a4 4 0 0 1 7.5-1" />
  </svg>
));
GroupsIcon.displayName = 'GroupsIcon';

export const UploadIcon: FC = memo(() => (
  <svg {...STROKE} height="18" width="18">
    <path d="M12 16V5" />
    <path d="M7 10l5-5 5 5" />
    <path d="M4 17v2a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-2" />
  </svg>
));
UploadIcon.displayName = 'UploadIcon';
