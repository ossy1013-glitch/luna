interface LunaLogoProps {
  size?: number;
  showWordmark?: boolean;
  className?: string;
  variant?: 'square' | 'circle';
  isAnswering?: boolean;
  animateOpening?: boolean;
}

export function LunaLogo({
  size = 28,
  showWordmark = true,
  className = '',
  variant = 'square',
  isAnswering = false,
  animateOpening = false,
}: LunaLogoProps) {
  const isCircle = variant === 'circle';
  const showOpeningMotion = isCircle && animateOpening && !isAnswering;
  const outerSize = isCircle && (isAnswering || animateOpening) ? size + 8 : size;

  return (
    <div className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <div
        style={{ width: outerSize, height: outerSize }}
        className={`relative shrink-0 flex items-center justify-center ${
          isCircle ? 'rounded-full' : 'rounded-[10px]'
        }`}
      >
        {showOpeningMotion && (
          <>
            <span
              aria-hidden="true"
              className="luna-opening-aura absolute -inset-1.5 rounded-full blur-md pointer-events-none"
              style={{
                background:
                  'radial-gradient(circle, rgba(124, 82, 220, 0.42) 0%, rgba(164, 131, 248, 0.14) 55%, transparent 75%)',
              }}
            />
            <span
              aria-hidden="true"
              className="luna-opening-ring absolute inset-0 rounded-full pointer-events-none"
              style={{
                background:
                  'conic-gradient(from 0deg, transparent 0deg, rgba(124, 82, 220, 0.55) 90deg, rgba(164, 131, 248, 0.25) 190deg, transparent 300deg)',
              }}
            />
          </>
        )}
        {isCircle && isAnswering && (
          <span
            aria-hidden="true"
            className="luna-answering-ring absolute inset-0 rounded-full pointer-events-none"
            style={{
              background:
                'conic-gradient(from 0deg, transparent 0deg, rgba(124, 82, 220, 0.95) 115deg, rgba(164, 131, 248, 0.45) 215deg, transparent 325deg)',
            }}
          />
        )}
        <div
          style={{ width: size, height: size }}
          className={`relative z-10 shrink-0 overflow-hidden bg-[#070812] ring-1 ring-[#14131A]/10 dark:ring-white/15 shadow-xs ${
            isCircle ? 'rounded-full' : 'rounded-[10px]'
          } ${
            isAnswering
              ? 'luna-answering-emblem'
              : showOpeningMotion
                ? 'luna-opening-emblem'
                : ''
          }`}
        >
          <img
            src="/assets/aistudio/image_dd082bb5.png"
            alt="LUNA AI"
            className="w-full h-full object-cover object-center"
            style={{ transform: 'scale(1.08)' }}
          />
        </div>
      </div>
      {showWordmark && (
        <span className="font-display text-[15px] font-semibold tracking-tight text-[#14131A] dark:text-[#F2F2F6] whitespace-nowrap">
          LUNA AI
        </span>
      )}
    </div>
  );
}
