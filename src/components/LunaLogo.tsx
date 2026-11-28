interface LunaLogoProps {
  size?: number;
  showWordmark?: boolean;
  className?: string;
}

export function LunaLogo({ size = 32, showWordmark = true, className = '' }: LunaLogoProps) {
  return (
    <div className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect
          width="64"
          height="64"
          rx="16"
          className="fill-[#17151F] dark:fill-[#191922]"
        />
        <path
          d="M37.5 14C26.7304 14 18 22.7304 18 33.5C18 44.2696 26.7304 53 37.5 53C41.89 53 45.94 51.547 49.198 49.097C46.512 49.946 43.652 50.4 40.685 50.4C29.476 50.4 20.39 41.314 20.39 30.105C20.39 22.97 24.072 16.697 29.639 13.076C32.111 13.68 34.765 14 37.5 14Z"
          className="fill-[#8057DC] dark:fill-[#9670F5]"
        />
        <path
          d="M29 21V42H44"
          stroke="#F7F6FA"
          strokeWidth="4.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      {showWordmark && (
        <span className="font-display text-base font-bold tracking-tight text-[#17151F] dark:text-[#F7F6FA] whitespace-nowrap">
          LUNA AI
        </span>
      )}
    </div>
  );
}
