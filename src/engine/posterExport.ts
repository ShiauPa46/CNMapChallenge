import type { ExportOptions, LoadedMapData, TierConfig } from '../types/map';
import type { MapStats } from '../state/useMapStore';
import { computeInsetRect } from './hitTest';
import { fitBoundsTransform, getMapPalette, renderMapScene } from './renderer';

const DIMENSIONS = {
  landscape: { width: 2000, height: 1400 },
  portrait: { width: 1440, height: 2160 },
  pure: { width: 2000, height: 1500 },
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
  const cardBg = isDark ? 'rgba(22, 32, 51, 0.88)' : 'rgba(255, 255, 255, 0.90)';
  const cardBorder = isDark ? 'rgba(148, 163, 184, 0.30)' : 'rgba(148, 163, 184, 0.45)';
  const pct = ((stats.visitedRegions / stats.totalRegions) * 100).toFixed(1);
  const sortedTiers = [...tiers].sort((a, b) => b.level - a.level);

  if (options.format === 'pure') {
    const viewport = fitBoundsTransform(mapData.meta.mainBounds, width, height, {
      top: 32,
      right: 32,
      bottom: 36,
      left: 32,
    });
    const insetRect = computeInsetRect(width, height, mapData.meta.insetBounds, {
      marginRight: 36,
      marginBottom: 40,
      maxHeightRatio: 0.19,
      minWidth: 150,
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

    ctx.font = `500 18px ${fontFamily}`;
    ctx.fillStyle = subColor;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText('CNMapChallenge · 天地图', 36, height - 22);
    return canvas;
  }

  if (options.format === 'landscape') {
    // Tight full-canvas map; text tucked into natural left negative spaces
    const viewport = fitBoundsTransform(mapData.meta.mainBounds, width, height, {
      top: 32,
      right: 32,
      bottom: 32,
      left: 32,
    });
    const insetRect = computeInsetRect(width, height, mapData.meta.insetBounds, {
      marginRight: 36,
      marginBottom: 42,
      maxHeightRatio: 0.20,
      minWidth: 146,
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

    // Top-left blank area: Title + optional signature
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = `800 58px ${fontFamily}`;
    ctx.fillStyle = titleColor;
    ctx.fillText(options.title || '中国县级制霸地图', 52, 48);

    if (options.signature.trim()) {
      ctx.font = `500 24px ${fontFamily}`;
      ctx.fillStyle = subColor;
      ctx.fillText(options.signature.trim(), 54, 122);
    }

    // Bottom-left blank area: Compact stats + 3x2 legend card (+ rare achievement badge)
    const cardW = 540;
    const hasAch = Boolean(options.hasSanshaAchievement);
    const cardH = hasAch ? 276 : 226;
    const cardX = 52;
    const cardY = height - 48 - cardH;

    drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 22);
    ctx.fillStyle = cardBg;
    ctx.fill();
    ctx.strokeStyle = cardBorder;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Score row
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.font = `900 52px ${fontFamily}`;
    ctx.fillStyle = '#ef4444';
    const scoreStr = String(stats.totalScore);
    ctx.fillText(scoreStr, cardX + 28, cardY + 66);
    const scoreW = ctx.measureText(scoreStr).width;

    ctx.font = `600 20px ${fontFamily}`;
    ctx.fillStyle = subColor;
    ctx.fillText('分', cardX + 28 + scoreW + 6, cardY + 62);

    ctx.textAlign = 'right';
    ctx.font = `700 22px ${fontFamily}`;
    ctx.fillStyle = titleColor;
    ctx.fillText(`${stats.visitedRegions}/${stats.totalRegions} 县 (${pct}%)`, cardX + cardW - 28, cardY + 46);
    ctx.font = `500 18px ${fontFamily}`;
    ctx.fillStyle = subColor;
    ctx.fillText(`足迹省份 ${stats.visitedProvinces}/${stats.totalProvinces}`, cardX + cardW - 28, cardY + 72);

    // Divider
    ctx.fillStyle = cardBorder;
    ctx.fillRect(cardX + 28, cardY + 88, cardW - 56, 1);

    // 3x2 Legend grid
    const cellW = (cardW - 56) / 3;
    sortedTiers.forEach((t, idx) => {
      const col = idx % 3;
      const row = Math.floor(idx / 3);
      const x = cardX + 28 + col * cellW;
      const y = cardY + 110 + row * 52;

      drawRoundedRect(ctx, x, y + 2, 24, 24, 6);
      ctx.fillStyle = t.level === 0 ? palette.land : t.color;
      ctx.fill();
      if (t.level === 0) {
        ctx.strokeStyle = cardBorder;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.font = `600 20px ${fontFamily}`;
      ctx.fillStyle = titleColor;
      ctx.fillText(t.label, x + 32, y);
      ctx.font = `500 15px ${fontFamily}`;
      ctx.fillStyle = subColor;
      ctx.fillText(`${stats.tierCounts[t.level]} 县`, x + 32, y + 24);
    });

    if (hasAch) {
      const pillY = cardY + cardH - 46;
      drawRoundedRect(ctx, cardX + 28, pillY, cardW - 56, 32, 16);
      ctx.fillStyle = isDark ? 'rgba(245, 158, 11, 0.2)' : 'rgba(254, 243, 199, 0.95)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.55)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `600 16px ${fontFamily}`;
      ctx.fillStyle = isDark ? '#fcd34d' : '#b45309';
      ctx.fillText('🏆 隐藏成就：你居然去过三沙市？！', cardX + cardW / 2, pillY + 16);
    }

    // Minimal credit
    ctx.font = `500 16px ${fontFamily}`;
    ctx.fillStyle = subColor;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText('CNMapChallenge · 天地图', width - 36, height - 16);
    return canvas;
  }

  // Compact Portrait (2:3 — 1440 x 2160)
  const headerH = 200;
  const hasAch = Boolean(options.hasSanshaAchievement);
  const footerH = hasAch ? 310 : 256;
  const padX = 36;

  const viewport = fitBoundsTransform(mapData.meta.mainBounds, width, height, {
    top: headerH + 8,
    right: padX,
    bottom: footerH + 16,
    left: padX,
  });

  const insetRect = computeInsetRect(width, height, mapData.meta.insetBounds, {
    marginRight: padX,
    marginBottom: footerH + 24,
    maxHeightRatio: 0.15,
    minWidth: 132,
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

  // Compact Header
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.font = `800 62px ${fontFamily}`;
  ctx.fillStyle = titleColor;
  ctx.fillText(options.title || '中国县级制霸地图', width / 2, 42);

  // Inline stats strip
  const pillW = width - padX * 2;
  const pillY = 122;
  const pillH = 64;
  drawRoundedRect(ctx, padX, pillY, pillW, pillH, 18);
  ctx.fillStyle = cardBg;
  ctx.fill();
  ctx.strokeStyle = cardBorder;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const cols = [
    { label: '总分', value: String(stats.totalScore), accent: true },
    { label: '区县', value: `${stats.visitedRegions}/${stats.totalRegions}` },
    { label: '覆盖率', value: `${pct}%` },
    { label: '省份', value: `${stats.visitedProvinces}/${stats.totalProvinces}` },
  ];
  cols.forEach((col, i) => {
    const cx = padX + (pillW / cols.length) * (i + 0.5);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `800 28px ${fontFamily}`;
    ctx.fillStyle = col.accent ? '#ef4444' : titleColor;
    ctx.fillText(`${col.label} ${col.value}`, cx, pillY + pillH / 2);
  });

  // Compact Bottom Legend Card
  const legH = hasAch ? 236 : 182;
  const legY = height - legH - 58;
  drawRoundedRect(ctx, padX, legY, pillW, legH, 22);
  ctx.fillStyle = cardBg;
  ctx.fill();
  ctx.strokeStyle = cardBorder;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const cellW = pillW / 3;
  sortedTiers.forEach((t, idx) => {
    const col = idx % 3;
    const row = Math.floor(idx / 3);
    const x = padX + col * cellW + 52;
    const y = legY + 26 + row * 74;

    drawRoundedRect(ctx, x, y + 4, 34, 34, 8);
    ctx.fillStyle = t.level === 0 ? palette.land : t.color;
    ctx.fill();
    if (t.level === 0) {
      ctx.strokeStyle = cardBorder;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = `700 26px ${fontFamily}`;
    ctx.fillStyle = titleColor;
    ctx.fillText(t.label, x + 48, y);
    ctx.font = `500 20px ${fontFamily}`;
    ctx.fillStyle = subColor;
    ctx.fillText(`${stats.tierCounts[t.level]} 县 · ${t.score}分`, x + 48, y + 32);
  });

  if (hasAch) {
    const achY = legY + legH - 54;
    drawRoundedRect(ctx, padX + 44, achY, pillW - 88, 38, 19);
    ctx.fillStyle = isDark ? 'rgba(245, 158, 11, 0.2)' : 'rgba(254, 243, 199, 0.95)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.55)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `600 20px ${fontFamily}`;
    ctx.fillStyle = isDark ? '#fcd34d' : '#b45309';
    ctx.fillText('🏆 隐藏成就：你居然去过三沙市？！', width / 2, achY + 19);
  }

  ctx.textBaseline = 'bottom';
  if (options.signature.trim()) {
    ctx.textAlign = 'left';
    ctx.font = `600 24px ${fontFamily}`;
    ctx.fillStyle = titleColor;
    ctx.fillText(options.signature.trim(), padX + 4, height - 18);
  }
  ctx.textAlign = options.signature.trim() ? 'right' : 'center';
  ctx.font = `500 18px ${fontFamily}`;
  ctx.fillStyle = subColor;
  ctx.fillText(
    'CNMapChallenge · 天地图',
    options.signature.trim() ? width - padX - 4 : width / 2,
    height - 20,
  );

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
