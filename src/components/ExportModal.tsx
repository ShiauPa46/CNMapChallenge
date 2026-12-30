import { useEffect, useRef, useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import type { ExportOptions, LoadedMapData, TierConfig } from '../types/map';
import type { MapStats } from '../state/useMapStore';
import { copyCanvasPng, downloadCanvasPng, renderPosterCanvas } from '../engine/posterExport';
import { ModalDialog } from './ModalDialog';

interface ExportModalProps {
  open: boolean;
  onClose: () => void;
  mapData: LoadedMapData;
  values: Uint8Array;
  tiers: TierConfig[];
  stats: MapStats;
  title: string;
  onTitleChange: (v: string) => void;
  signature: string;
  onSignatureChange: (v: string) => void;
  defaultDark: boolean;
  hasSanshaAchievement: boolean;
}

export function ExportModal({
  open,
  onClose,
  mapData,
  values,
  tiers,
  stats,
  title,
  onTitleChange,
  signature,
  onSignatureChange,
  defaultDark,
  hasSanshaAchievement,
}: ExportModalProps) {
  const [format, setFormat] = useState<ExportOptions['format']>('landscape');
  const [theme, setTheme] = useState<ExportOptions['theme']>(defaultDark ? 'dark' : 'light');
  const [showLabels, setShowLabels] = useState(true);
  const [showCountyBorders, setShowCountyBorders] = useState(true);
  const [status, setStatus] = useState<string>('');
  const [copied, setCopied] = useState(false);

  const previewRef = useRef<HTMLDivElement>(null);
  const posterCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (open) {
      setTheme(defaultDark ? 'dark' : 'light');
      setStatus('');
      setCopied(false);
    }
  }, [open, defaultDark]);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      const canvas = renderPosterCanvas(mapData, values, tiers, stats, {
        format,
        theme,
        title,
        signature,
        showLabels,
        showCountyBorders,
        hasSanshaAchievement,
      });
      posterCanvasRef.current = canvas;
      const host = previewRef.current;
      if (host) {
        host.innerHTML = '';
        canvas.className = 'max-h-[42vh] w-auto max-w-full rounded-xl border border-[var(--border)] shadow-md';
        host.appendChild(canvas);
      }
    }, 60);
    return () => window.clearTimeout(timer);
  }, [open, mapData, values, tiers, stats, format, theme, title, signature, showLabels, showCountyBorders, hasSanshaAchievement]);

  const handleDownload = async () => {
    const canvas = posterCanvasRef.current;
    if (!canvas) return;
    try {
      await downloadCanvasPng(canvas, `中国县级制霸-${stats.totalScore}分-${format}.png`);
      setStatus('已开始下载高清 PNG 海报');
    } catch (e) {
      setStatus(e instanceof Error ? e.message : '导出失败');
    }
  };

  const handleCopy = async () => {
    const canvas = posterCanvasRef.current;
    if (!canvas) return;
    try {
      await copyCanvasPng(canvas);
      setCopied(true);
      setStatus('图片已复制到剪贴板');
      setTimeout(() => setCopied(false), 2000);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : '复制失败，请使用下载按钮');
    }
  };

  return (
    <ModalDialog open={open} onClose={onClose} title="导出高清制霸海报" maxWidthClass="max-w-3xl">
      <div className="space-y-4">
        {/* Live Preview */}
        <div
          ref={previewRef}
          className="flex min-h-[220px] items-center justify-center rounded-xl bg-[var(--bg)] p-3"
        />

        {/* Controls */}
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-xs">
            <span className="font-medium text-[var(--fg-muted)]">海报版式</span>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'landscape', label: '横版 10:7' },
                  { id: 'portrait', label: '竖版 2:3' },
                  { id: 'pure', label: '纯净地图' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setFormat(opt.id)}
                  className={`rounded-xl border px-2 py-2 text-xs font-medium transition cursor-pointer ${
                    format === opt.id
                      ? 'border-[var(--accent)] bg-[var(--accent)]/10 text-[var(--accent)]'
                      : 'border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-hover)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </label>

          <label className="space-y-1 text-xs">
            <span className="font-medium text-[var(--fg-muted)]">海报配色</span>
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  { id: 'light', label: '浅色纸面' },
                  { id: 'dark', label: '深邃夜色' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setTheme(opt.id)}
                  className={`rounded-xl border px-2 py-2 text-xs font-medium transition cursor-pointer ${
                    theme === opt.id
                      ? 'border-[var(--accent)] bg-[var(--accent)]/10 text-[var(--accent)]'
                      : 'border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-hover)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </label>

          {format !== 'pure' && (
            <>
              <label className="space-y-1 text-xs">
                <span className="font-medium text-[var(--fg-muted)]">海报标题</span>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => onTitleChange(e.target.value)}
                  maxLength={24}
                  className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-xs focus:border-[var(--accent)] focus:outline-none"
                />
              </label>

              <label className="space-y-1 text-xs">
                <span className="font-medium text-[var(--fg-muted)]">署名 / 昵称（可选）</span>
                <input
                  type="text"
                  value={signature}
                  onChange={(e) => onSignatureChange(e.target.value)}
                  placeholder="例如：@你的昵称 · 2026"
                  maxLength={32}
                  className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-xs focus:border-[var(--accent)] focus:outline-none"
                />
              </label>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs">
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={showLabels}
              onChange={(e) => setShowLabels(e.target.checked)}
            />
            <span>显示省名标签</span>
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={showCountyBorders}
              onChange={(e) => setShowCountyBorders(e.target.checked)}
            />
            <span>显示县级边界线</span>
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-3">
          <span className="text-xs text-[var(--fg-muted)]">{status || '点击下载或复制高清 PNG 海报'}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-xs font-semibold hover:bg-[var(--surface-hover)] cursor-pointer"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? '已复制' : '复制图片'}
            </button>
            <button
              type="button"
              onClick={() => void handleDownload()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white transition hover:opacity-90 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              下载 PNG
            </button>
          </div>
        </div>
      </div>
    </ModalDialog>
  );
}
