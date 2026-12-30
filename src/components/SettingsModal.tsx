import { useRef, useState } from 'react';
import { Download, RotateCcw, Trash2, Upload } from 'lucide-react';
import type { SavePayloadV1, ThemeMode, TierConfig } from '../types/map';
import { ModalDialog } from './ModalDialog';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  tiers: TierConfig[];
  onTiersChange: (tiers: TierConfig[]) => void;
  onResetTiers: () => void;
  theme: ThemeMode;
  onThemeChange: (theme: ThemeMode) => void;
  onExportJson: () => SavePayloadV1 | null;
  onImportJson: (payload: unknown) => { ok: boolean; error?: string; count?: number };
  onClearAll: () => void;
}

export function SettingsModal({
  open,
  onClose,
  tiers,
  onTiersChange,
  onResetTiers,
  theme,
  onThemeChange,
  onExportJson,
  onImportJson,
  onClearAll,
}: SettingsModalProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);

  const sortedTiers = [...tiers].sort((a, b) => b.level - a.level);

  const updateTier = (level: number, patch: Partial<TierConfig>) => {
    onTiersChange(tiers.map((t) => (t.level === level ? { ...t, ...patch } : t)));
  };

  const handleExport = () => {
    const payload = onExportJson();
    if (!payload) return;
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cn-map-challenge-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setMessage('已导出 JSON 备份文件');
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const json = JSON.parse(text) as unknown;
      const res = onImportJson(json);
      if (res.ok) {
        setMessage(`成功导入 ${res.count ?? 0} 条区县足迹记录`);
      } else {
        setMessage(`导入失败：${res.error}`);
      }
    } catch {
      setMessage('导入失败：无法解析 JSON 文件');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <ModalDialog open={open} onClose={onClose} title="设置与数据管理" maxWidthClass="max-w-xl">
      <div className="space-y-5 text-xs">
        {/* Theme */}
        <section>
          <h2 className="mb-2 font-semibold text-[var(--fg-muted)]">界面外观</h2>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: 'system', label: '跟随系统' },
                { id: 'light', label: '浅色模式' },
                { id: 'dark', label: '深色模式' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onThemeChange(opt.id)}
                className={`rounded-xl border px-3 py-2 font-medium transition cursor-pointer ${
                  theme === opt.id
                    ? 'border-[var(--accent)] bg-[var(--accent)]/10 text-[var(--accent)]'
                    : 'border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-hover)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </section>

        {/* Custom Tiers */}
        <section>
          <div className="mb-2 flex items-center justify-between">
            <h2 className="font-semibold text-[var(--fg-muted)]">自定义等级名称、颜色与分值</h2>
            <button
              type="button"
              onClick={() => {
                onResetTiers();
                setMessage('已恢复默认等级配置');
              }}
              className="inline-flex items-center gap-1 text-[11px] text-[var(--fg-muted)] hover:text-[var(--fg)] cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" />
              恢复默认
            </button>
          </div>
          <div className="space-y-2">
            {sortedTiers.map((t) => (
              <div
                key={t.level}
                className="flex items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-2.5 py-2"
              >
                <span className="w-8 text-[11px] font-bold text-[var(--fg-muted)]">L{t.level}</span>
                <input
                  type="color"
                  aria-label={`${t.label}颜色`}
                  value={t.color}
                  disabled={t.level === 0}
                  onChange={(e) => updateTier(t.level, { color: e.target.value })}
                  className="h-7 w-9 cursor-pointer rounded border border-[var(--border)] bg-transparent disabled:opacity-40"
                />
                <input
                  type="text"
                  value={t.label}
                  maxLength={8}
                  onChange={(e) => updateTier(t.level, { label: e.target.value })}
                  className="min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1 focus:border-[var(--accent)] focus:outline-none"
                />
                <label className="flex items-center gap-1 text-[var(--fg-muted)]">
                  <span>分值</span>
                  <input
                    type="number"
                    min={0}
                    max={999}
                    value={t.score}
                    onChange={(e) =>
                      updateTier(t.level, { score: Math.max(0, Math.min(999, Number(e.target.value) || 0)) })
                    }
                    className="w-14 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-center tabular-nums text-[var(--fg)] focus:border-[var(--accent)] focus:outline-none"
                  />
                </label>
              </div>
            ))}
          </div>
        </section>

        {/* Backup / Restore / Clear */}
        <section>
          <h2 className="mb-2 font-semibold text-[var(--fg-muted)]">存档导入与导出</h2>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExport}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 font-medium hover:bg-[var(--surface-hover)] cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              导出 JSON 备份
            </button>
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 font-medium hover:bg-[var(--surface-hover)] cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" />
              导入 JSON 备份
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              onChange={(e) => void handleImportFile(e)}
              className="hidden"
            />

            {!confirmClear ? (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="ml-auto inline-flex items-center gap-1.5 rounded-xl border border-red-500/30 px-3.5 py-2 font-medium text-red-600 hover:bg-red-500/10 dark:text-red-400 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                清空全部标记
              </button>
            ) : (
              <div className="ml-auto flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    onClearAll();
                    setConfirmClear(false);
                    setMessage('已清空全部标记（可点撤销恢复）');
                  }}
                  className="rounded-xl bg-red-600 px-3 py-2 font-semibold text-white hover:bg-red-700 cursor-pointer"
                >
                  确认清空
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="rounded-xl border border-[var(--border)] px-3 py-2 hover:bg-[var(--surface-hover)] cursor-pointer"
                >
                  取消
                </button>
              </div>
            )}
          </div>
          {message && <p className="mt-2 text-[var(--accent)]">{message}</p>}
        </section>

        <section className="border-t border-[var(--border)] pt-3 text-[11px] leading-relaxed text-[var(--fg-muted)]">
          <p>
            <strong>数据说明：</strong>基于天地图标准行政区划县级 GeoJSON 制作，未做任何几何折点抽稀简化，含南海诸岛及十段线插图。按约定：台湾现行 22 县市中金门县与连江县（马祖）归入福建省分组展示，香港十八区合并为港岛、九龙、新界，澳门为完整一块。
          </p>
          <p className="mt-1">
            所有足迹数据仅保存在你的浏览器本地（localStorage），或通过压缩后的 URL Hash 分享，不上传任何服务器。
          </p>
        </section>
      </div>
    </ModalDialog>
  );
}
