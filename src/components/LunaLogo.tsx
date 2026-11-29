interface LunaLogoProps {
  size?: number;
  showWordmark?: boolean;
  className?: string;
}

export function LunaLogo({ size = 32, showWordmark = true, className = '' }: LunaLogoProps) {
  return (
    <div className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <div
        style={{ width: size, height: size }}
        className="relative shrink-0 overflow-hidden rounded-lg bg-[#08121E] ring-1 ring-[#38BDF8]/25 shadow-xs"
      >
        <img
          src="/assets/aistudio/image_a7b9ab2_ec3b84c0.jpg"
          alt="LUNA Logo"
          className="w-full h-full object-cover object-center"
          style={{ transform: 'scale(1.95) translateY(9.5%)' }}
        />
      </div>
      {showWordmark && (
        <span className="font-display text-base font-bold tracking-tight text-[#17151F] dark:text-[#F7F6FA] whitespace-nowrap">
          LUNA AI
        </span>
      )}
    </div>
  );
}
