interface LunaLogoProps {
  size?: number;
  showWordmark?: boolean;
  className?: string;
}

export function LunaLogo({ size = 28, showWordmark = true, className = '' }: LunaLogoProps) {
  return (
    <div className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <div
        style={{ width: size, height: size }}
        className="relative shrink-0 overflow-hidden rounded-[10px] bg-[#121215] ring-1 ring-[#14131A]/10 dark:ring-white/10 shadow-xs"
      >
        <img
          src="/assets/aistudio/image_a7b9ab2_ec3b84c0.jpg"
          alt="LUNA AI"
          className="w-full h-full object-cover object-center"
          style={{ transform: 'scale(1.95) translateY(9.5%)' }}
        />
      </div>
      {showWordmark && (
        <span className="font-display text-[15px] font-semibold tracking-tight text-[#14131A] dark:text-[#F2F2F6] whitespace-nowrap">
          LUNA AI
        </span>
      )}
    </div>
  );
}
