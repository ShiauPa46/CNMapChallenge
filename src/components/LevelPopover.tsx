import { useEffect, useRef } from 'react';
import type { TierConfig } from '../types/map';

interface LevelPopoverProps {
  x: number;
  y: number;
  regionName: string;
  provinceName: string;
  prefectureName: string;
  currentLevel: number;
  tiers: TierConfig[];
  prefectureCount: number;
  onSelect: (level: number) => void;
  onBatchPrefecture: (level: number) => void;
  onClose: () => void;
}

export function LevelPopover({
  x,
  y,
  regionName,
  provinceName,
  prefectureName,
  currentLevel,
  tiers,
  prefectureCount,
  onSelect,
  onBatchPrefecture,
  onClose,
}: LevelPopoverProps) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown, true);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onDown, true);
    };
  }, [onClose]);

  const isMobile = typeof window !== 'undefined' && window.innerWidth < 520;
  const popW = 248;
  const popH = prefectureCount > 1 ? 236 : 196;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  let left = x + 14;
  let top = y - 24;
  if (left + popW > vw - 12) left = Math.max(12, x - popW - 14);
  if (top + popH > vh - 12) top = Math.max(12, vh - popH - 12);
  if (top < 64) top = 64;

  const sortedTiers = [...tiers].sort((a, b) => b.level - a.level);

  return (
    <div
      ref={ref}
      style={isMobile ? undefined : { left, top, width: popW }}
      className={
        isMobile
          ? 'fixed inset-x-3 bottom-3 z-40 rounded-2xl glass-panel p-4 shadow-2xl text-[var(--fg)]'
          : 'fixed z-40 rounded-2xl glass-panel p-3 shadow-xl text-[var(--fg)]'
      }
    >
      <div className="mb-2.5 flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate text-sm font-bold leading-tight">{regionName}</div>
          <div className="mt-0.5 truncate text-xs text-[var(--fg-muted)]">
            {provinceName}
            {prefectureName && prefectureName !== provinceName ? ` · ${prefectureName}` : ''}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="shrink-0 rounded-md px-1.5 py-0.5 text-xs text-[var(--fg-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--fg)] cursor-pointer"
        >
          ESC
        </button>
      </div>

      <div className="grid grid-cols-3 gap-1.5">
        {sortedTiers.map((t) => {
          const active = currentLevel === t.level;
          return (
            <button
              key={t.level}
              type="button"
              onClick={() => onSelect(t.level)}
              className={`flex flex-col items-center justify-center rounded-xl border px-1.5 py-2 text-xs font-medium transition cursor-pointer ${
                active
                  ? 'border-[var(--fg)] bg-[var(--surface-hover)] ring-1 ring-[var(--fg)]'
                  : 'border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-hover)]'
              }`}
            >
              <span
                className="mb-1 h-3.5 w-3.5 rounded-full border border-black/15"
                style={{ backgroundColor: t.level === 0 ? 'transparent' : t.color }}
              />
              <span className="truncate max-w-full">{t.label}</span>
              <span className="text-[10px] text-[var(--fg-muted)]">{t.score}分</span>
            </button>
          );
        })}
      </div>

      {prefectureCount > 1 && (
        <div className="mt-2.5 flex items-center justify-between gap-1.5 border-t border-[var(--border)] pt-2">
          <span className="truncate text-[11px] text-[var(--fg-muted)]">
            整市({prefectureCount}区县)设为：
          </span>
          <div className="flex shrink-0 items-center gap-1">
            {sortedTiers
              .filter((t) => t.level > 0)
              .map((t) => (
                <button
                  key={t.level}
                  type="button"
                  title={`将整个${prefectureName}标记为「${t.label}」`}
                  onClick={() => onBatchPrefecture(t.level)}
                  className="h-5 w-5 rounded-full border border-black/15 transition-transform hover:scale-110 cursor-pointer"
                  style={{ backgroundColor: t.color }}
                />
              ))}
          </div>
        </div>
      )}
    </div>
  );
}
