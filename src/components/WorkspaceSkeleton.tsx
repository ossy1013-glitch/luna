import { LunaLogo } from './LunaLogo';

export function AppShellSkeleton() {
  return (
    <div className="h-screen w-full overflow-hidden flex bg-[#FFFFFF] dark:bg-[#121215]">
      {/* Minimal Sidebar Skeleton */}
      <aside className="hidden lg:flex w-[256px] shrink-0 flex-col border-e border-[#E6E5EE] dark:border-[#22222B] bg-[#F7F7F9] dark:bg-[#0C0C0F] p-3 gap-3">
        <div className="flex items-center justify-between py-1 px-0.5">
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 rounded-lg bg-[#E6E5EE] dark:bg-[#202027] luna-skeleton" />
            <div className="w-16 h-4 rounded-md bg-[#E6E5EE] dark:bg-[#202027] luna-skeleton" />
          </div>
          <div className="w-6 h-6 rounded-lg bg-[#E6E5EE] dark:bg-[#202027] luna-skeleton" />
        </div>
        <div className="h-9 rounded-[10px] bg-[#E6E5EE] dark:bg-[#202027] luna-skeleton" />
        <div className="h-8 rounded-[10px] bg-[#E6E5EE]/70 dark:bg-[#202027]/70 luna-skeleton" />
        <div className="h-8 rounded-[10px] bg-[#E6E5EE]/60 dark:bg-[#202027]/60 luna-skeleton" />
        <div className="space-y-1.5 pt-3">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-7 rounded-lg bg-[#E6E5EE]/50 dark:bg-[#202027]/50 luna-skeleton"
            />
          ))}
        </div>
        <div className="mt-auto space-y-1.5 pt-2.5 border-t border-[#E6E5EE] dark:border-[#22222B]">
          <div className="h-8 rounded-[10px] bg-[#E6E5EE]/60 dark:bg-[#202027]/60 luna-skeleton" />
          <div className="h-8 rounded-[10px] bg-[#E6E5EE]/60 dark:bg-[#202027]/60 luna-skeleton" />
          <div className="h-9 rounded-[10px] bg-[#E6E5EE]/70 dark:bg-[#202027]/70 luna-skeleton" />
        </div>
      </aside>

      {/* Centered Home Screen Skeleton */}
      <div className="flex-1 flex flex-col items-center justify-center px-4 sm:px-6 pb-10 min-w-0">
        <div className="w-full max-w-[700px] flex flex-col items-center space-y-5">
          <LunaLogo size={48} showWordmark={false} variant="circle" animateOpening={true} />
          <div className="w-64 h-8 rounded-xl bg-[#F1F0F6] dark:bg-[#202027] luna-skeleton" />
          <div className="w-full h-28 rounded-2xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-[#F7F7F9]/60 dark:bg-[#18181D] luna-skeleton" />
          <div className="flex flex-wrap justify-center gap-2">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="w-36 h-8 rounded-xl bg-[#F1F0F6] dark:bg-[#202027] luna-skeleton"
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export function WorkspaceSkeleton() {
  return (
    <div className="h-full overflow-y-auto px-4 sm:px-6 py-6">
      <div className="max-w-5xl mx-auto space-y-5">
        <div className="space-y-2">
          <div className="w-52 h-7 rounded-xl bg-[#F1F0F6] dark:bg-[#202027] luna-skeleton" />
          <div className="w-80 h-4 rounded-lg bg-[#F1F0F6]/70 dark:bg-[#202027]/70 luna-skeleton" />
        </div>
        <div className="rounded-2xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#18181D] p-5 space-y-4">
          <div className="w-72 h-9 rounded-xl bg-[#F1F0F6] dark:bg-[#202027] luna-skeleton" />
          <div className="w-full h-28 rounded-xl bg-[#F7F7F9] dark:bg-[#202027]/70 luna-skeleton" />
          <div className="flex justify-end">
            <div className="w-40 h-10 rounded-xl bg-[#7C52DC]/20 dark:bg-[#9670F5]/20 luna-skeleton" />
          </div>
        </div>
      </div>
    </div>
  );
}
