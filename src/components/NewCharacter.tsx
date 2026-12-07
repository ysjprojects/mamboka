import {type CSSProperties, type FC, memo, useMemo} from 'react';

import {Overlay} from './hud';

/** Shown the first time a merge makes a character: the character as the hero on rays of its own colour. */
export const NewCharacterCard: FC<{
  tier: number;
  count: number;
  name: string;
  src: string;
  accent: string;
  onClose: () => void;
}> = memo(({tier, count, name, src, accent, onClose}) => {
  const heroStyle = useMemo(() => ({'--mk-new-accent': accent} as CSSProperties), [accent]);
  return (
    <Overlay label="New character" onClose={onClose}>
      <div className="mk-card mk-pop flex max-h-full w-72 max-w-full flex-col overflow-hidden text-center">
        <div className="mk-banner py-2 text-2xl">New character!</div>
        <div className="flex min-h-0 flex-1 flex-col items-center gap-1 overflow-y-auto p-4">
          <div className="mk-new-hero h-44 w-full shrink-0" style={heroStyle}>
            <div aria-hidden="true" className="mk-new-rays" />
            <div aria-hidden="true" className="mk-new-glow" />
            <img alt={name} className="mk-new-sprite h-36 w-36 object-contain" draggable={false} src={src} />
          </div>
          <div className="mt-2 line-clamp-2 w-full text-xl font-bold leading-tight [overflow-wrap:anywhere]">
            {name}
          </div>
          <div className="mk-best text-xs">
            Character {tier + 1} of {count}
          </div>
        </div>
        <div className="flex flex-col px-4 pb-4">
          <button className="mk-pill mk-pill-primary py-2 text-lg" data-autofocus onClick={onClose} type="button">
            Continue
          </button>
        </div>
      </div>
    </Overlay>
  );
});
NewCharacterCard.displayName = 'NewCharacterCard';
