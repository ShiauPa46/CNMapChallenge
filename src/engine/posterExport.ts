import type { ExportOptions, LoadedMapData, TierConfig } from '../types/map';
import type { MapStats } from '../state/useMapStore';
import { computeInsetRect } from './hitTest';
import { fitBoundsTransform, getMapPalette, renderMapScene } from './renderer';

const DIMENSIONS = {
  landscape: { width: 2400, height: 1600 },
  portrait: { width: 1620, height: 2880 },
  pure: { width: 2400, height: 1800 },
} as const;

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export function renderPosterCanvas(
  mapData: LoadedMapData,
  values: Uint8Array,
  tiers: TierConfig[],
  stats: MapStats,
  options: ExportOptions,
): HTMLCanvasElement {
  const { width, height } = DIMENSIONS[options.format];
  const isDark = options.theme === 'dark';
  const palette = getMapPalette(isDark);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  const fontFamily = '-apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';
  const titleColor = isDark ? '#f8fafc' : '#0f172a';
  const subColor = isDark ? '#94a3b8' : '#475569';
  const cardBg = isDark ? 'rgba(30, 41, 59, 0.85)' : 'rgba(255, 255, 255, 0.88)';
  const cardBorder = isDark ? 'rgba(148, 163, 184, 0.28)' : 'rgba(148, 163, 184, 0.45)';

  if (options.format === 'pure') {
    const viewport = fitBoundsTransform(mapData.meta.mainBounds, width, height, {
      top: 56,
      right: 56,
      bottom: 84,
      left: 56,
    });
    const insetRect = computeInsetRect(width, height, mapData.meta.insetBounds, {
      marginRight: 52,
      marginBottom: 72,
      maxHeightRatio: 0.28,
      minWidth: 220,
    });
    renderMapScene(ctx, width, height, viewport, mapData, values, tiers, {
      isDark,
      showInset: true,
      showLabels: options.showLabels,
      showCountyBorders: options.showCountyBorders,
      insetRect,
      hoveredIndex: -1,
      selectedIndex: -1,
      flashIndex: -1,
      flashAlpha: 0,
    });

    // Subtle attribution footer
    ctx.font = `500 22px ${fontFamily}`;
    ctx.fillStyle = subColor;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText('底图来源：天地图标准行政区划数据（港澳台区划经整理） · CNMapChallenge', 48, height - 28);
    return canvas;
  }

  const isPortrait = options.format === 'portrait';
  const headerH = isPortrait ? 380 : 190;
  const footerH = isPortrait ? 500 : 170;
  const padX = isPortrait ? 64 : 72;

  const viewport = fitBoundsTransform(mapData.meta.mainBounds, width, height, {
    top: headerH + 20,
    right: padX,
    bottom: footerH + 20,
    left: padX,
  });

  const insetRect = computeInsetRect(width, height, mapData.meta.insetBounds, {
    marginRight: padX,
    marginBottom: footerH + 28,
    maxHeightRatio: isPortrait ? 0.18 : 0.25,
    minWidth: isPortrait ? 200 : 210,
  });

  renderMapScene(ctx, width, height, viewport, mapData, values, tiers, {
    isDark,
    showInset: true,
    showLabels: options.showLabels,
    showCountyBorders: options.showCountyBorders,
    insetRect,
    hoveredIndex: -1,
    selectedIndex: -1,
    flashIndex: -1,
    flashAlpha: 0,
  });

  // Header panel
  const pct = ((stats.visitedRegions / stats.totalRegions) * 100).toFixed(1);
  if (isPortrait) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font = `800 84px ${fontFamily}`;
    ctx.fillStyle = titleColor;
    ctx.fillText(options.title || '中国县级制霸地图', width / 2, 76);

    ctx.font = `500 32px ${fontFamily}`;
    ctx.fillStyle = subColor;
    ctx.fillText('未简化县级行政边界 · 含台澎金马与港澳细分 · 南海十段线', width / 2, 182);

    // Stats pill bar
    const pillW = width - padX * 2;
    const pillY = 246;
    const pillH = 112;
    drawRoundedRect(ctx, padX, pillY, pillW, pillH, 28);
    ctx.fillStyle = cardBg;
    ctx.fill();
    ctx.strokeStyle = cardBorder;
    ctx.lineWidth = 2;
    ctx.stroke();

    const cols = [
      { label: '制霸总分', value: String(stats.totalScore) },
      { label: '已解锁区县', value: `${stats.visitedRegions} / ${stats.totalRegions}` },
      { label: '覆盖率', value: `${pct}%` },
      { label: '足迹省份', value: `${stats.visitedProvinces} / ${stats.totalProvinces}` },
    ];
    cols.forEach((col, i) => {
      const cx = padX + (pillW / cols.length) * (i + 0.5);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.font = `800 40px ${fontFamily}`;
      ctx.fillStyle = i === 0 ? '#ef4444' : titleColor;
      ctx.fillText(col.value, cx, pillY + 20);
      ctx.font = `500 22px ${fontFamily}`;
      ctx.fillStyle = subColor;
      ctx.fillText(col.label, cx, pillY + 72);
    });
  } else {
    // Landscape header
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = `800 66px ${fontFamily}`;
    ctx.fillStyle = titleColor;
    ctx.fillText(options.title || '中国县级制霸地图', padX, 52);

    ctx.font = `500 26px ${fontFamily}`;
    ctx.fillStyle = subColor;
    ctx.fillText('未简化县级行政边界 · 含台澎金马与港澳细分 · 南海十段线', padX, 134);

    // Right stats card
    const cardW = 740;
    const cardH = 112;
    const cardX = width - padX - cardW;
    const cardY = 52;
    drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 24);
    ctx.fillStyle = cardBg;
    ctx.fill();
    ctx.strokeStyle = cardBorder;
    ctx.lineWidth = 2;
    ctx.stroke();

    const cols = [
      { label: '制霸总分', value: String(stats.totalScore) },
      { label: '区县', value: `${stats.visitedRegions}/${stats.totalRegions}` },
      { label: '覆盖率', value: `${pct}%` },
      { label: '省份', value: `${stats.visitedProvinces}/${stats.totalProvinces}` },
    ];
    cols.forEach((col, i) => {
      const cx = cardX + (cardW / cols.length) * (i + 0.5);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.font = `800 36px ${fontFamily}`;
      ctx.fillStyle = i === 0 ? '#ef4444' : titleColor;
      ctx.fillText(col.value, cx, cardY + 20);
      ctx.font = `500 20px ${fontFamily}`;
      ctx.fillStyle = subColor;
      ctx.fillText(col.label, cx, cardY + 68);
    });
  }

  // Footer legend
  const sortedTiers = [...tiers].sort((a, b) => b.level - a.level);
  if (isPortrait) {
    const legY = height - footerH + 30;
    const cardW = width - padX * 2;
    const cardH = 310;
    drawRoundedRect(ctx, padX, legY, cardW, cardH, 28);
    ctx.fillStyle = cardBg;
    ctx.fill();
    ctx.strokeStyle = cardBorder;
    ctx.lineWidth = 2;
    ctx.stroke();

    const cellW = cardW / 3;
    const cellH = cardH / 2;
    sortedTiers.forEach((t, idx) => {
      const col = idx % 3;
      const row = Math.floor(idx / 3);
      const x = padX + col * cellW + 44;
      const y = legY + row * cellH + 46;

      drawRoundedRect(ctx, x, y, 42, 42, 10);
      ctx.fillStyle = t.level === 0 ? palette.land : t.color;
      ctx.fill();
      if (t.level === 0) {
        ctx.strokeStyle = cardBorder;
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.font = `700 30px ${fontFamily}`;
      ctx.fillStyle = titleColor;
      ctx.fillText(t.label, x + 58, y - 2);
      ctx.font = `500 24px ${fontFamily}`;
      ctx.fillStyle = subColor;
      ctx.fillText(`${stats.tierCounts[t.level]} 县 · ${t.score}分`, x + 58, y + 36);
    });

    // Signature & source
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    if (options.signature.trim()) {
      ctx.font = `600 32px ${fontFamily}`;
      ctx.fillStyle = titleColor;
      ctx.fillText(options.signature.trim(), width / 2, height - 92);
    }
    ctx.font = `500 22px ${fontFamily}`;
    ctx.fillStyle = subColor;
    ctx.fillText('底图来源：天地图标准行政区划数据（港澳台区划经整理） · CNMapChallenge', width / 2, height - 46);
  } else {
    const legY = height - footerH + 22;
    const legW = 1480;
    const legH = 82;
    drawRoundedRect(ctx, padX, legY, legW, legH, 20);
    ctx.fillStyle = cardBg;
    ctx.fill();
    ctx.strokeStyle = cardBorder;
    ctx.lineWidth = 2;
    ctx.stroke();

    const step = legW / sortedTiers.length;
    sortedTiers.forEach((t, idx) => {
      const x = padX + idx * step + 28;
      const y = legY + 23;
      drawRoundedRect(ctx, x, y, 36, 36, 9);
      ctx.fillStyle = t.level === 0 ? palette.land : t.color;
      ctx.fill();
      if (t.level === 0) {
        ctx.strokeStyle = cardBorder;
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.font = `700 25px ${fontFamily}`;
      ctx.fillStyle = titleColor;
      ctx.fillText(`${t.label}`, x + 48, legY + legH / 2 - 1);

      ctx.font = `500 21px ${fontFamily}`;
      ctx.fillStyle = subColor;
      ctx.fillText(`${stats.tierCounts[t.level]}`, x + 124, legY + legH / 2);
    });

    if (options.signature.trim()) {
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.font = `600 28px ${fontFamily}`;
      ctx.fillStyle = titleColor;
      ctx.fillText(options.signature.trim(), width - padX, legY + legH / 2);
    }

    ctx.font = `500 21px ${fontFamily}`;
    ctx.fillStyle = subColor;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText('底图来源：天地图标准行政区划数据（港澳台区划经整理） · 含十段线插图', padX, height - 26);

    ctx.textAlign = 'right';
    ctx.fillText('CNMapChallenge', width - padX, height - 26);
  }

  return canvas;
}

export function downloadCanvasPng(canvas: HTMLCanvasElement, filename: string): Promise<void> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('无法生成 PNG 图片'));
        return;
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      resolve();
    }, 'image/png');
  });
}

export function copyCanvasPng(canvas: HTMLCanvasElement): Promise<void> {
  return new Promise((resolve, reject) => {
    if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
      reject(new Error('当前浏览器不支持直接复制图片，请点击下载保存'));
      return;
    }
    canvas.toBlob(async (blob) => {
      if (!blob) {
        reject(new Error('无法生成 PNG 图片'));
        return;
      }
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        resolve();
      } catch (err) {
        reject(err);
      }
    }, 'image/png');
  });
}
