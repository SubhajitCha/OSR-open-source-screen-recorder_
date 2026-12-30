import { AnnotationItem, AppearanceSettings, CaptionSegment, CompositionLayout, CropRect, PipConfig, Project, RecordingMetadata, ZoomSegment } from '../types';
import { computeZoomTransformAtTime, applyVirtualCameraTransform } from './zoomEngine';
import { drawClickEffects, drawSyntheticCursor, interpolateCursorPosition } from './cursorEngine';
import { renderBackgroundToCanvas, DEFAULT_BACKGROUND_VALUE } from './backgroundPresets';
import { calculatePipMetrics } from './pipCoordinates';
import { extractAnnotationItems, extractCaptionSegments } from './editorEngine';

export interface DrawSceneOptions {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  screenVideo: HTMLVideoElement;
  camVideo?: HTMLVideoElement | null;
  currentTime: number;
  project: Project;
  zoomSegments: ZoomSegment[];
  metadata: RecordingMetadata;
  selectedZoomId?: string | null;
  selectedAnnotationId?: string | null;
}

function drawScreenFrame(
  ctx: CanvasRenderingContext2D,
  screenVideo: HTMLVideoElement,
  crop: CropRect | undefined,
  dx: number,
  dy: number,
  dw: number,
  dh: number
): void {
  const vw = screenVideo.videoWidth || 1920;
  const vh = screenVideo.videoHeight || 1080;
  if (crop && (crop.x > 0 || crop.y > 0 || crop.width < 1 || crop.height < 1)) {
    const sx = Math.max(0, Math.min(vw - 2, crop.x * vw));
    const sy = Math.max(0, Math.min(vh - 2, crop.y * vh));
    const sw = Math.max(2, Math.min(vw - sx, crop.width * vw));
    const sh = Math.max(2, Math.min(vh - sy, crop.height * vh));
    ctx.drawImage(screenVideo, sx, sy, sw, sh, dx, dy, dw, dh);
  } else {
    ctx.drawImage(screenVideo, dx, dy, dw, dh);
  }
}

function drawCaptionsOnCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  captions: CaptionSegment[],
  currentTime: number,
  appearance: AppearanceSettings,
  scaleFactor: number
): void {
  if (appearance.captionsEnabled === false || captions.length === 0) return;

  const active = captions.find((c) => currentTime >= c.start && currentTime <= c.end);
  if (!active || !active.text.trim()) return;

  const style = appearance.captionStyle || 'pill';
  const position = appearance.captionPosition || 'bottom';
  const fontPx = Math.round((appearance.captionFontSize || 24) * scaleFactor);
  const lineHeight = Math.round(fontPx * 1.32);

  ctx.save();
  ctx.font = `700 ${fontPx}px Outfit, system-ui, -apple-system, sans-serif`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';

  const maxTextWidth = width * 0.72;
  const words = active.text.trim().split(/\s+/);
  const lines: string[] = [];
  let currentLine = '';

  for (const w of words) {
    const testLine = currentLine ? `${currentLine} ${w}` : w;
    if (ctx.measureText(testLine).width > maxTextWidth && currentLine) {
      lines.push(currentLine);
      currentLine = w;
    } else {
      currentLine = testLine;
    }
  }
  if (currentLine) lines.push(currentLine);

  const longestWidth = Math.max(...lines.map((l) => ctx.measureText(l).width), 40);
  const padX = Math.round(fontPx * 0.75);
  const padY = Math.round(fontPx * 0.42);
  const boxW = longestWidth + padX * 2;
  const boxH = lines.length * lineHeight + padY * 2;

  const centerX = width / 2;
  const centerY =
    position === 'top'
      ? Math.max(boxH / 2 + 24 * scaleFactor, height * 0.11)
      : position === 'center'
      ? height * 0.5
      : Math.min(height - boxH / 2 - 24 * scaleFactor, height * 0.88);

  if (style === 'pill' || style === 'highlight') {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
    ctx.shadowBlur = 16 * scaleFactor;
    ctx.beginPath();
    drawRoundedRectPath(
      ctx,
      centerX - boxW / 2,
      centerY - boxH / 2,
      boxW,
      boxH,
      Math.min(18 * scaleFactor, boxH / 2)
    );
    ctx.fill();
    ctx.shadowBlur = 0;
  }

  let activeWordIdx = -1;
  if (style === 'highlight' && active.words && active.words.length > 0) {
    activeWordIdx = active.words.findIndex(
      (w) => currentTime >= w.start && currentTime <= w.end
    );
  }

  let runningWordIdx = 0;
  const startY = centerY - ((lines.length - 1) * lineHeight) / 2;

  lines.forEach((line, lineIdx) => {
    const lineY = startY + lineIdx * lineHeight;
    if (style === 'outline') {
      ctx.lineWidth = Math.max(3, Math.round(fontPx * 0.18));
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.9)';
      ctx.lineJoin = 'round';
      ctx.strokeText(line, centerX, lineY);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(line, centerX, lineY);
    } else if (style === 'highlight' && activeWordIdx >= 0) {
      const lineWords = line.split(' ');
      const spaceW = ctx.measureText(' ').width;
      const totalW = ctx.measureText(line).width;
      let cursorX = centerX - totalW / 2;
      ctx.textAlign = 'left';

      for (let wi = 0; wi < lineWords.length; wi++) {
        const wStr = lineWords[wi];
        const isSpoken = runningWordIdx === activeWordIdx;
        ctx.fillStyle = isSpoken ? '#A3E635' : '#FFFFFF';
        ctx.fillText(wStr, cursorX, lineY);
        cursorX += ctx.measureText(wStr).width + spaceW;
        runningWordIdx++;
      }
      ctx.textAlign = 'center';
    } else {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(line, centerX, lineY);
    }
  });

  ctx.restore();
}

let blurOffscreenCanvas: HTMLCanvasElement | null = null;
function getBlurOffscreenCanvas(w: number, h: number): HTMLCanvasElement {
  if (!blurOffscreenCanvas) {
    blurOffscreenCanvas = document.createElement('canvas');
  }
  const targetW = Math.max(2, Math.ceil(w));
  const targetH = Math.max(2, Math.ceil(h));
  if (blurOffscreenCanvas.width !== targetW) blurOffscreenCanvas.width = targetW;
  if (blurOffscreenCanvas.height !== targetH) blurOffscreenCanvas.height = targetH;
  return blurOffscreenCanvas;
}

/**
 * Renders screen-relative privacy blur / pixelate regions inside the active
 * virtual camera transform so blurs stay locked to the screen content during zoom & pan.
 */
function drawScreenBlursOnCanvas(
  ctx: CanvasRenderingContext2D,
  screenVideo: HTMLVideoElement,
  crop: CropRect | undefined,
  scrX: number,
  scrY: number,
  scrW: number,
  scrH: number,
  annotations: AnnotationItem[],
  currentTime: number,
  scaleFactor: number,
  selectedAnnotationId?: string | null
): void {
  if (!annotations || annotations.length === 0) return;

  const vw = screenVideo.videoWidth || 1920;
  const vh = screenVideo.videoHeight || 1080;
  const cropX = (crop?.x ?? 0) * vw;
  const cropY = (crop?.y ?? 0) * vh;
  const cropW = (crop?.width ?? 1) * vw;
  const cropH = (crop?.height ?? 1) * vh;

  for (const ann of annotations) {
    if (ann.kind !== 'blur') continue;
    if (currentTime < ann.start || currentTime > ann.end) continue;

    const dx = scrX + ann.x * scrW;
    const dy = scrY + ann.y * scrH;
    const dw = Math.max(24 * scaleFactor, ann.width * scrW);
    const dh = Math.max(18 * scaleFactor, ann.height * scrH);
    const radius = Math.min((ann.borderRadius ?? 10) * scaleFactor, dw / 2, dh / 2);

    const regSrcX = Math.max(0, Math.min(vw - 2, cropX + ann.x * cropW));
    const regSrcY = Math.max(0, Math.min(vh - 2, cropY + ann.y * cropH));
    const regSrcW = Math.max(2, Math.min(vw - regSrcX, ann.width * cropW));
    const regSrcH = Math.max(2, Math.min(vh - regSrcY, ann.height * cropH));

    const strength = Math.max(4, ann.blurAmount ?? 18);

    ctx.save();
    ctx.beginPath();
    drawRoundedRectPath(ctx, dx, dy, dw, dh, radius);
    ctx.clip();

    try {
      if (ann.blurStyle === 'pixelate') {
        const blockPx = Math.max(4, Math.round(strength * 0.75 * scaleFactor));
        const tinyW = Math.max(2, Math.round(dw / blockPx));
        const tinyH = Math.max(2, Math.round(dh / blockPx));
        const off = getBlurOffscreenCanvas(tinyW, tinyH);
        const offCtx = off.getContext('2d');
        if (offCtx) {
          offCtx.clearRect(0, 0, tinyW, tinyH);
          offCtx.drawImage(screenVideo, regSrcX, regSrcY, regSrcW, regSrcH, 0, 0, tinyW, tinyH);
          const prevSmooth = ctx.imageSmoothingEnabled;
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(off, 0, 0, tinyW, tinyH, dx, dy, dw, dh);
          ctx.imageSmoothingEnabled = prevSmooth;
        }
      } else {
        // Offscreen Gaussian blur with edge padding to avoid dark border bleed
        const downsample = 0.5;
        const offW = Math.max(16, Math.round(dw * downsample));
        const offH = Math.max(16, Math.round(dh * downsample));
        const blurPx = Math.max(3, Math.round(strength * scaleFactor * downsample));
        const pad = Math.min(48, blurPx * 2);

        const padSrcX = Math.max(0, regSrcX - (pad / Math.max(1, offW)) * regSrcW);
        const padSrcY = Math.max(0, regSrcY - (pad / Math.max(1, offH)) * regSrcH);
        const padSrcW = Math.min(vw - padSrcX, regSrcW + (2 * pad / Math.max(1, offW)) * regSrcW);
        const padSrcH = Math.min(vh - padSrcY, regSrcH + (2 * pad / Math.max(1, offH)) * regSrcH);

        const off = getBlurOffscreenCanvas(offW + pad * 2, offH + pad * 2);
        const offCtx = off.getContext('2d');
        if (offCtx) {
          offCtx.clearRect(0, 0, off.width, off.height);
          offCtx.filter = `blur(${blurPx}px)`;
          offCtx.drawImage(screenVideo, padSrcX, padSrcY, padSrcW, padSrcH, 0, 0, off.width, off.height);
          offCtx.filter = 'none';
          ctx.drawImage(off, pad, pad, offW, offH, dx, dy, dw, dh);
        }
      }
    } catch {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.75)';
      ctx.fillRect(dx, dy, dw, dh);
    }

    ctx.fillStyle = 'rgba(15, 23, 42, 0.08)';
    ctx.fillRect(dx, dy, dw, dh);
    ctx.restore();

    if (selectedAnnotationId === ann.id) {
      ctx.save();
      ctx.strokeStyle = '#D90000';
      ctx.lineWidth = Math.max(2, 2.5 * scaleFactor);
      ctx.setLineDash([6 * scaleFactor, 4 * scaleFactor]);
      ctx.beginPath();
      drawRoundedRectPath(ctx, dx, dy, dw, dh, radius);
      ctx.stroke();
      ctx.setLineDash([]);

      // Draw 4 corner resize handles
      const handleSize = Math.max(8, 10 * scaleFactor);
      const corners = [
        [dx, dy],
        [dx + dw, dy],
        [dx, dy + dh],
        [dx + dw, dy + dh],
      ];
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#D90000';
      ctx.lineWidth = Math.max(1.5, 2 * scaleFactor);
      for (const [cx, cy] of corners) {
        ctx.fillRect(cx - handleSize / 2, cy - handleSize / 2, handleSize, handleSize);
        ctx.strokeRect(cx - handleSize / 2, cy - handleSize / 2, handleSize, handleSize);
      }
      ctx.restore();
    }
  }
}

export function mapCanvasPointToScreenNorm(
  project: Project,
  width: number,
  height: number,
  canvasX: number,
  canvasY: number,
  currentTime: number,
  zoomSegments: ZoomSegment[],
  hasCam: boolean
): { normX: number; normY: number } {
  const scaleFactor = width / 1920;
  const { layout, padding = 32, cameraSize = 24 } = project.appearance;
  const srcW = project.source.width || 1920;
  const srcH = project.source.height || 1080;
  const crop = project.appearance.crop;
  const cW = crop ? Math.max(64, Math.round(crop.width * srcW)) : srcW;
  const cH = crop ? Math.max(64, Math.round(crop.height * srcH)) : srcH;

  let scr = { x: 0, y: 0, w: width, h: height };
  if (layout === 'split') {
    if (hasCam) {
      const spGap = 24 * scaleFactor;
      const spPad = 48 * scaleFactor;
      const availW = width - spPad * 2 - spGap;
      const camPanelW = Math.round(availW * (0.28 + (cameraSize / 100) * 0.14));
      const scrPanelW = availW - camPanelW;
      scr = fitRectToAspect(cW, cH, spPad, spPad, scrPanelW, height - spPad * 2);
    } else {
      scr = fitRectToAspect(cW, cH, width * 0.07, height * 0.07, width * 0.86, height * 0.86);
    }
  } else if (layout === 'framed' || layout === 'spaced-far' || layout === 'bottom-center') {
    const padPx = Math.max(0, Math.round(padding * scaleFactor));
    const fitted = fitRectToAspect(cW, cH, padPx, padPx, Math.max(120, width - padPx * 2), Math.max(120, height - padPx * 2));
    scr = fitted;
  } else {
    const padPx = padding > 0 ? Math.max(0, Math.round(padding * scaleFactor)) : 0;
    scr = fitRectToAspect(cW, cH, padPx, padPx, Math.max(120, width - padPx * 2), Math.max(120, height - padPx * 2));
  }

  const zoom = computeZoomTransformAtTime(currentTime, zoomSegments);
  const s = zoom.scale > 1.001 ? zoom.scale : 1;
  const normX = zoom.safeNormX + (canvasX - (scr.x + scr.w / 2)) / (s * scr.w);
  const normY = zoom.safeNormY + (canvasY - (scr.y + scr.h / 2)) / (s * scr.h);

  return {
    normX: Math.max(0, Math.min(1, normX)),
    normY: Math.max(0, Math.min(1, normY)),
  };
}

function drawAnnotationsOnCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  annotations: AnnotationItem[],
  currentTime: number,
  scaleFactor: number,
  selectedAnnotationId?: string | null
): void {
  if (!annotations || annotations.length === 0) return;

  for (const ann of annotations) {
    if (ann.kind === 'blur') continue;
    if (currentTime < ann.start || currentTime > ann.end) continue;

    const x = ann.x * width;
    const y = ann.y * height;
    const w = Math.max(40 * scaleFactor, ann.width * width);
    const h = Math.max(28 * scaleFactor, ann.height * height);
    const isSelected = selectedAnnotationId === ann.id;

    if (ann.kind === 'arrow') {
      const strokeColor = ann.bgColor || '#D90000';
      const startX = x;
      const startY = y + h / 2;
      const endX = x + w;
      const endY = y + h / 2;
      const headLen = Math.min(26 * scaleFactor, w * 0.3);

      ctx.save();
      ctx.strokeStyle = strokeColor;
      ctx.fillStyle = strokeColor;
      ctx.lineWidth = Math.max(4, 6 * scaleFactor);
      ctx.lineCap = 'round';
      ctx.shadowColor = 'rgba(0,0,0,0.35)';
      ctx.shadowBlur = 8 * scaleFactor;

      ctx.beginPath();
      ctx.moveTo(startX, startY);
      ctx.lineTo(endX - headLen * 0.6, endY);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(endX, endY);
      ctx.lineTo(endX - headLen, endY - headLen * 0.55);
      ctx.lineTo(endX - headLen, endY + headLen * 0.55);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    } else {
      const radius = 12 * scaleFactor;
      const fontSize = Math.round((ann.fontSize ?? 28) * scaleFactor);
      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
      ctx.shadowBlur = 16 * scaleFactor;
      ctx.shadowOffsetY = 4 * scaleFactor;
      ctx.fillStyle = ann.bgColor || '#D90000';
      ctx.beginPath();
      drawRoundedRectPath(ctx, x, y, w, h, radius);
      ctx.fill();
      ctx.restore();

      ctx.save();
      ctx.fillStyle = ann.color || '#ffffff';
      ctx.font = `700 ${fontSize}px Outfit, Inter, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(ann.text || 'Callout', x + w / 2, y + h / 2, Math.max(20, w - 20 * scaleFactor));
      ctx.restore();
    }

    if (isSelected) {
      ctx.save();
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = Math.max(2, 2.5 * scaleFactor);
      ctx.setLineDash([6 * scaleFactor, 4 * scaleFactor]);
      ctx.strokeRect(x - 3 * scaleFactor, y - 3 * scaleFactor, w + 6 * scaleFactor, h + 6 * scaleFactor);
      ctx.restore();
    }
  }
}

/**
 * Computes an aspect-ratio-preserved rectangle centered within (slotX, slotY, slotW, slotH).
 */
function fitRectToAspect(
  srcW: number,
  srcH: number,
  slotX: number,
  slotY: number,
  slotW: number,
  slotH: number
): { x: number; y: number; w: number; h: number } {
  const safeSrcW = srcW > 0 ? srcW : slotW;
  const safeSrcH = srcH > 0 ? srcH : slotH;
  const srcAspect = safeSrcW / (safeSrcH || 1);
  const slotAspect = slotW / (slotH || 1);

  let w = slotW;
  let h = slotH;
  if (srcAspect > slotAspect) {
    w = slotW;
    h = slotW / srcAspect;
  } else {
    h = slotH;
    w = slotH * srcAspect;
  }

  return {
    x: slotX + (slotW - w) / 2,
    y: slotY + (slotH - h) / 2,
    w,
    h,
  };
}

/**
 * Universal rounded rectangle path helper ensuring identical rendering on all browsers
 */
function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number
): void {
  if (radius <= 0) {
    ctx.rect(x, y, w, h);
    return;
  }
  const r = Math.min(radius, w / 2, h / 2);
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
}

/**
 * Draws a crisp border around the recorded screen frame across all layouts.
 */
function drawScreenBorder(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
  borderWidth: number,
  borderColor: string
): void {
  if (borderWidth <= 0) return;
  const half = borderWidth / 2;
  ctx.save();
  ctx.strokeStyle = borderColor;
  ctx.lineWidth = borderWidth;
  ctx.beginPath();
  if (radius > 0) {
    drawRoundedRectPath(
      ctx,
      x + half,
      y + half,
      Math.max(1, w - borderWidth),
      Math.max(1, h - borderWidth),
      Math.max(0, radius - half)
    );
  } else {
    ctx.rect(x + half, y + half, Math.max(1, w - borderWidth), Math.max(1, h - borderWidth));
  }
  ctx.stroke();
  ctx.restore();
}

/**
 * Traces a unified camera shape path (used identically for shadow fill, video clip, and border)
 */
function traceCameraShapePath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
  shape: string
): void {
  if (shape === 'circle') {
    const r = Math.min(w, h) / 2;
    ctx.arc(x + w / 2, y + h / 2, Math.max(1, r), 0, Math.PI * 2);
  } else if (shape === 'squircle') {
    const r = Math.min(w, h) * 0.28;
    drawRoundedRectPath(ctx, x, y, w, h, r);
  } else if (radius > 0) {
    drawRoundedRectPath(ctx, x, y, w, h, radius);
  } else {
    ctx.rect(x, y, w, h);
  }
}

/**
 * Draw camera video onto canvas with aspect-fill, mirror, shape clipping, and border.
 */
function drawCameraOnCanvas(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement | null,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
  shape: string,
  mirror: boolean,
  borderWidth: number,
  borderColor: string
): void {
  ctx.save();
  ctx.beginPath();
  traceCameraShapePath(ctx, x, y, w, h, radius, shape);
  ctx.closePath();
  ctx.clip();

  if (video && video.readyState >= 1 && video.videoWidth > 0) {
    const rawW = video.videoWidth || w;
    const rawH = video.videoHeight || h;
    const targetAspect = w / (h || 1);
    const videoAspect = rawW / (rawH || 1);

    let srcW = rawW;
    let srcH = rawH;
    let srcX = 0;
    let srcY = 0;

    if (videoAspect > targetAspect) {
      srcW = rawH * targetAspect;
      srcX = (rawW - srcW) / 2;
    } else {
      srcH = rawW / targetAspect;
      srcY = (rawH - srcH) / 2;
    }

    if (mirror) {
      ctx.translate(x + w, y);
      ctx.scale(-1, 1);
      ctx.drawImage(video, srcX, srcY, srcW, srcH, 0, 0, w, h);
    } else {
      ctx.drawImage(video, srcX, srcY, srcW, srcH, x, y, w, h);
    }
  } else {
    // Styled presenter placeholder
    ctx.fillStyle = '#18181b';
    ctx.fillRect(x, y, w, h);

    // Presenter Icon
    ctx.fillStyle = '#bef264';
    const iconSize = Math.max(16, Math.min(36, w * 0.22));
    ctx.font = `${iconSize}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('👤', x + w / 2, y + h / 2 - 8);

    ctx.fillStyle = '#a1a1aa';
    ctx.font = `600 ${Math.max(9, Math.round(11 * (w / 200)))}px sans-serif`;
    ctx.fillText('Presenter', x + w / 2, y + h / 2 + 14);
  }
  ctx.restore();

  if (borderWidth > 0) {
    ctx.save();
    ctx.lineWidth = borderWidth;
    ctx.strokeStyle = borderColor;
    ctx.beginPath();
    const half = borderWidth / 2;
    if (shape === 'circle') {
      const r = Math.min(w, h) / 2;
      ctx.arc(x + w / 2, y + h / 2, Math.max(1, r - half), 0, Math.PI * 2);
    } else if (shape === 'squircle') {
      const r = Math.min(w, h) * 0.28;
      drawRoundedRectPath(
        ctx,
        x + half,
        y + half,
        Math.max(1, w - borderWidth),
        Math.max(1, h - borderWidth),
        Math.max(0, r - half)
      );
    } else if (radius > 0) {
      drawRoundedRectPath(
        ctx,
        x + half,
        y + half,
        Math.max(1, w - borderWidth),
        Math.max(1, h - borderWidth),
        Math.max(0, radius - half)
      );
    } else {
      ctx.strokeRect(x + half, y + half, Math.max(1, w - borderWidth), Math.max(1, h - borderWidth));
    }
    ctx.stroke();
    ctx.restore();
  }
}

/**
 * Universal Stage Layout Renderer
 * Ensures exact 1:1 mathematical, sizing, and placement synchronization
 * with streamCompositor (Recording Screen).
 */
export function drawCompositionScene(options: DrawSceneOptions): void {
  const {
    ctx,
    width,
    height,
    screenVideo,
    camVideo,
    currentTime,
    project,
    zoomSegments,
    metadata,
    selectedZoomId,
    selectedAnnotationId,
  } = options;
  const { appearance } = project;
  const {
    background,
    padding,
    borderRadius,
    showCursor = false,
    cursorScale = 1.0,
    cursorStyle = 'macos',
    clickEffect = 'ripple',
    layout = 'framed',
    cameraPosition = 'bottom-right',
    cameraSize = 25,
    cameraShape = 'rounded',
    cameraHidden = false,
    cameraCustomX,
    cameraCustomY,
    cameraCustomWidth,
    cameraCustomHeight,
    cameraMirror,
    cameraBorderWidth,
    cameraBorderColor,
    screenBorderWidth,
    screenBorderColor,
    crop,
  } = appearance;

  const scaleFactor = Math.min(width, height) / 1080;
  const userPadPx = Math.max(0, (padding ?? 0) * 2.2 * scaleFactor);
  const userRadiusPx = Math.max(0, (borderRadius ?? 0) * scaleFactor);
  const effectiveScreenBorderWidth =
    screenBorderWidth !== undefined ? screenBorderWidth * scaleFactor : 2 * scaleFactor;
  const effectiveScreenBorderColor = screenBorderColor || 'rgba(255, 255, 255, 0.2)';
  const explicitScreenBorderWidth =
    screenBorderWidth !== undefined && screenBorderWidth > 0 ? screenBorderWidth * scaleFactor : 0;
  const bgValue =
    typeof background === 'string' && background.length > 0
      ? background
      : DEFAULT_BACKGROUND_VALUE;
  const rawScreenW = screenVideo.videoWidth || project.source.width || 1920;
  const rawScreenH = screenVideo.videoHeight || project.source.height || 1080;
  const srcScreenW = crop ? Math.max(2, rawScreenW * crop.width) : rawScreenW;
  const srcScreenH = crop ? Math.max(2, rawScreenH * crop.height) : rawScreenH;
  const annotations = extractAnnotationItems(project.timeline);

  // Compute Active Zoom Transform
  const zoom = computeZoomTransformAtTime(currentTime, zoomSegments, 0.45, appearance);

  // Setup Unified PiP Config matching streamCompositor
  const pipConfig: PipConfig = {
    enabled: !cameraHidden,
    position: cameraPosition || (layout === 'framed' ? 'bottom-left' : 'bottom-right'),
    shape: cameraShape || (layout === 'corner-cam' ? 'rounded' : 'rectangle'),
    size: cameraSize ? (cameraSize <= 18 ? 'small' : cameraSize >= 32 ? 'large' : 'medium') : 'medium',
    sizePct: cameraSize,
    mirror: cameraMirror ?? true,
    borderWidth: cameraBorderWidth !== undefined ? Math.round(cameraBorderWidth * scaleFactor) : Math.max(2, Math.round(3 * scaleFactor)),
    borderColor: cameraBorderColor || (layout === 'corner-cam' ? 'rgba(255, 255, 255, 0.35)' : '#38bdf8'),
    customX: cameraCustomX,
    customY: cameraCustomY,
    customWidth: cameraCustomWidth,
    customHeight: cameraCustomHeight,
  };

  const isCameraPresent = !cameraHidden && (Boolean(camVideo) || layout === 'split' || layout === 'corner-cam');

  // -------------------------------------------------------------
  // LAYOUT 1: BESIDE ('split')
  // Camera sits beside the screen with visible background & true screen aspect ratio
  // -------------------------------------------------------------
  if (layout === 'split') {
    ctx.clearRect(0, 0, width, height);
    renderBackgroundToCanvas(ctx, width, height, bgValue);

    if (isCameraPresent) {
      // Right Column Screen Slot (66% width, max 82% height, 30% left offset), fitted cleanly to screen aspect
      const slotX = width * 0.30;
      const slotW = width * 0.66;
      const slotH = height * 0.82;
      const slotY = (height - slotH) / 2;
      const fittedScr = fitRectToAspect(srcScreenW, srcScreenH, slotX, slotY, slotW, slotH);
      const scrX = fittedScr.x;
      const scrY = fittedScr.y;
      const scrW = fittedScr.w;
      const scrH = fittedScr.h;
      const scrRadius = borderRadius !== undefined ? userRadiusPx : 20 * scaleFactor;

      // Left Column: Camera Presenter Card (24% width, top/bottom aligned with screen card)
      const camW = width * 0.24;
      const camH = Math.min(height * 0.82, Math.max(camW * 1.15, scrH));
      const camX = width * 0.04;
      const camY = (height - camH) / 2;
      const camRadius = 20 * scaleFactor;

      // Soft Drop Shadow
      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
      ctx.shadowBlur = 24 * scaleFactor;
      ctx.shadowOffsetY = 6 * scaleFactor;
      ctx.fillStyle = '#090a0f';
      ctx.beginPath();
      drawRoundedRectPath(ctx, camX, camY, camW, camH, camRadius);
      ctx.fill();
      ctx.restore();

      // Camera Drawing
      drawCameraOnCanvas(
        ctx,
        camVideo || null,
        camX,
        camY,
        camW,
        camH,
        camRadius,
        'rounded',
        true,
        2 * scaleFactor,
        'rgba(255, 255, 255, 0.25)'
      );

      // Screen Shadow
      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
      ctx.shadowBlur = 28 * scaleFactor;
      ctx.shadowOffsetY = 8 * scaleFactor;
      ctx.fillStyle = '#090a0f';
      ctx.beginPath();
      drawRoundedRectPath(ctx, scrX, scrY, scrW, scrH, scrRadius);
      ctx.fill();
      ctx.restore();

      // Clip & Draw Screen with Virtual Camera
      ctx.save();
      ctx.beginPath();
      drawRoundedRectPath(ctx, scrX, scrY, scrW, scrH, scrRadius);
      ctx.clip();

      ctx.save();
      applyVirtualCameraTransform(ctx, scrX, scrY, scrW, scrH, zoom);

      try {
        if (zoom.isTransitioning && zoom.motionBlurEnabled && zoom.motionBlurPx > 0.2) {
          const blurAmount = Math.min(18, Math.max(0.6, zoom.motionBlurPx * scaleFactor)).toFixed(1);
          ctx.save();
          ctx.filter = `blur(${blurAmount}px)`;
          ctx.globalAlpha = 0.58;
          drawScreenFrame(ctx, screenVideo, crop, scrX, scrY, scrW, scrH);
          ctx.restore();

          ctx.save();
          ctx.globalAlpha = 0.9;
          drawScreenFrame(ctx, screenVideo, crop, scrX, scrY, scrW, scrH);
          ctx.restore();
        } else {
          drawScreenFrame(ctx, screenVideo, crop, scrX, scrY, scrW, scrH);
        }
      } catch (_) {}

      drawScreenBlursOnCanvas(ctx, screenVideo, crop, scrX, scrY, scrW, scrH, annotations, currentTime, scaleFactor, selectedAnnotationId);

      // Clicks & Cursor
      if (metadata.clicks && metadata.clicks.length > 0) {
        drawClickEffects(ctx, metadata.clicks, currentTime, scrW, scrH, clickEffect, 0.6, scrX, scrY);
      }
      if (showCursor && metadata.cursor && metadata.cursor.length > 0) {
        const cur = interpolateCursorPosition(metadata.cursor, currentTime, appearance.cursorOffsetMs || 0);
        if (cur.visible) {
          const curScreenX = scrX + cur.x * scrW;
          const curScreenY = scrY + cur.y * scrH;
          const cursorZoomScale = Math.max(0.75, (cursorScale * scaleFactor) / Math.pow(zoom.scale, 0.3));
          drawSyntheticCursor(ctx, curScreenX, curScreenY, cursorZoomScale, cursorStyle);
        }
      }

      if (selectedZoomId) {
        drawZoomCrosshair(ctx, selectedZoomId, zoomSegments, scrX, scrY, scrW, scrH);
      }

      ctx.restore(); // virtual camera
      ctx.restore(); // screen clip

      // Screen Border
      drawScreenBorder(
        ctx,
        scrX,
        scrY,
        scrW,
        scrH,
        scrRadius,
        effectiveScreenBorderWidth,
        effectiveScreenBorderColor
      );
    } else {
      // Clean fallback if camera is inactive: Center screen cleanly retaining aspect ratio
      const fittedScr = fitRectToAspect(
        srcScreenW,
        srcScreenH,
        width * 0.07,
        height * 0.07,
        width * 0.86,
        height * 0.86
      );
      const scrX = fittedScr.x;
      const scrY = fittedScr.y;
      const scrW = fittedScr.w;
      const scrH = fittedScr.h;
      const scrRadius = borderRadius !== undefined ? userRadiusPx : 20 * scaleFactor;

      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
      ctx.shadowBlur = 28 * scaleFactor;
      ctx.shadowOffsetY = 8 * scaleFactor;
      ctx.fillStyle = '#090a0f';
      ctx.beginPath();
      drawRoundedRectPath(ctx, scrX, scrY, scrW, scrH, scrRadius);
      ctx.fill();
      ctx.restore();

      ctx.save();
      ctx.beginPath();
      drawRoundedRectPath(ctx, scrX, scrY, scrW, scrH, scrRadius);
      ctx.clip();

      ctx.save();
      applyVirtualCameraTransform(ctx, scrX, scrY, scrW, scrH, zoom);
      try {
        drawScreenFrame(ctx, screenVideo, crop, scrX, scrY, scrW, scrH);
      } catch (_) {}

      drawScreenBlursOnCanvas(ctx, screenVideo, crop, scrX, scrY, scrW, scrH, annotations, currentTime, scaleFactor, selectedAnnotationId);

      if (metadata.clicks && metadata.clicks.length > 0) {
        drawClickEffects(ctx, metadata.clicks, currentTime, scrW, scrH, clickEffect, 0.6, scrX, scrY);
      }
      if (showCursor && metadata.cursor && metadata.cursor.length > 0) {
        const cur = interpolateCursorPosition(metadata.cursor, currentTime, appearance.cursorOffsetMs || 0);
        if (cur.visible) {
          const curScreenX = scrX + cur.x * scrW;
          const curScreenY = scrY + cur.y * scrH;
          const cursorZoomScale = Math.max(0.75, (cursorScale * scaleFactor) / Math.pow(zoom.scale, 0.3));
          drawSyntheticCursor(ctx, curScreenX, curScreenY, cursorZoomScale, cursorStyle);
        }
      }
      ctx.restore();
      ctx.restore();
      drawScreenBorder(
        ctx,
        scrX,
        scrY,
        scrW,
        scrH,
        scrRadius,
        effectiveScreenBorderWidth,
        effectiveScreenBorderColor
      );
    }
    drawAnnotationsOnCanvas(ctx, width, height, annotations, currentTime, scaleFactor, selectedAnnotationId);
    drawCaptionsOnCanvas(
      ctx,
      width,
      height,
      extractCaptionSegments(project.timeline),
      currentTime,
      appearance,
      scaleFactor
    );
    return;
  }

  // -------------------------------------------------------------
  // LAYOUT 2: SPACING AROUND ('framed' / 'spaced-far')
  // Screen is framed with space around it, visible background, corner camera
  // -------------------------------------------------------------
  if (layout === 'framed' || layout === 'spaced-far' || layout === 'bottom-center') {
    ctx.clearRect(0, 0, width, height);
    renderBackgroundToCanvas(ctx, width, height, bgValue);

    const defaultMargin = layout === 'spaced-far' ? width * 0.15 : width * 0.07;
    const padXOuter = padding !== undefined ? userPadPx : defaultMargin;
    const padYOuter = padding !== undefined ? userPadPx : (layout === 'spaced-far' ? height * 0.15 : height * 0.07);
    const fittedScr = fitRectToAspect(
      srcScreenW,
      srcScreenH,
      padXOuter,
      padYOuter,
      Math.max(40, width - padXOuter * 2),
      Math.max(40, height - padYOuter * 2)
    );
    const padX = fittedScr.x;
    const padY = fittedScr.y;
    const scrW = fittedScr.w;
    const scrH = fittedScr.h;
    const scrRadius = borderRadius !== undefined ? userRadiusPx : (layout === 'spaced-far' ? 22 : 18) * scaleFactor;

    // Soft drop shadow behind screen
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
    ctx.shadowBlur = (layout === 'spaced-far' ? 36 : 32) * scaleFactor;
    ctx.shadowOffsetY = 8 * scaleFactor;
    ctx.fillStyle = '#090a0f';
    ctx.beginPath();
    drawRoundedRectPath(ctx, padX, padY, scrW, scrH, scrRadius);
    ctx.fill();
    ctx.restore();

    // Clip & Draw Screen
    ctx.save();
    ctx.beginPath();
    drawRoundedRectPath(ctx, padX, padY, scrW, scrH, scrRadius);
    ctx.clip();

    ctx.save();
    applyVirtualCameraTransform(ctx, padX, padY, scrW, scrH, zoom);

    try {
      if (zoom.isTransitioning && zoom.motionBlurEnabled && zoom.motionBlurPx > 0.2) {
        const blurAmount = Math.min(18, Math.max(0.6, zoom.motionBlurPx * scaleFactor)).toFixed(1);
        ctx.save();
        ctx.filter = `blur(${blurAmount}px)`;
        ctx.globalAlpha = 0.58;
        drawScreenFrame(ctx, screenVideo, crop, padX, padY, scrW, scrH);
        ctx.restore();

        ctx.save();
        ctx.globalAlpha = 0.9;
        drawScreenFrame(ctx, screenVideo, crop, padX, padY, scrW, scrH);
        ctx.restore();
      } else {
        drawScreenFrame(ctx, screenVideo, crop, padX, padY, scrW, scrH);
      }
    } catch (_) {}

    drawScreenBlursOnCanvas(ctx, screenVideo, crop, padX, padY, scrW, scrH, annotations, currentTime, scaleFactor, selectedAnnotationId);

    if (metadata.clicks && metadata.clicks.length > 0) {
      drawClickEffects(ctx, metadata.clicks, currentTime, scrW, scrH, clickEffect, 0.6, padX, padY);
    }
    if (showCursor && metadata.cursor && metadata.cursor.length > 0) {
      const cur = interpolateCursorPosition(metadata.cursor, currentTime, appearance.cursorOffsetMs || 0);
      if (cur.visible) {
        const curScreenX = padX + cur.x * scrW;
        const curScreenY = padY + cur.y * scrH;
        const cursorZoomScale = Math.max(0.75, (cursorScale * scaleFactor) / Math.pow(zoom.scale, 0.3));
        drawSyntheticCursor(ctx, curScreenX, curScreenY, cursorZoomScale, cursorStyle);
      }
    }

    if (selectedZoomId) {
      drawZoomCrosshair(ctx, selectedZoomId, zoomSegments, padX, padY, scrW, scrH);
    }

    ctx.restore(); // virtual camera
    ctx.restore(); // screen clip

    // Screen Border
    drawScreenBorder(
      ctx,
      padX,
      padY,
      scrW,
      scrH,
      scrRadius,
      effectiveScreenBorderWidth,
      effectiveScreenBorderColor
    );

    // Corner Camera Bubble (3.5% margin matching recorder)
    if (!cameraHidden && (camVideo || project.source.camBlob)) {
      const pipMetrics = calculatePipMetrics(
        pipConfig,
        width,
        height,
        layout === 'bottom-center' ? 'bottom-center' : 'framed'
      );

      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
      ctx.shadowBlur = 24 * scaleFactor;
      ctx.shadowOffsetY = 6 * scaleFactor;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.01)';
      ctx.beginPath();
      traceCameraShapePath(ctx, pipMetrics.x, pipMetrics.y, pipMetrics.width, pipMetrics.height, pipMetrics.radiusPx, pipMetrics.shape);
      ctx.fill();
      ctx.restore();

      drawCameraOnCanvas(
        ctx,
        camVideo || null,
        pipMetrics.x,
        pipMetrics.y,
        pipMetrics.width,
        pipMetrics.height,
        pipMetrics.radiusPx,
        pipMetrics.shape,
        pipConfig.mirror,
        pipMetrics.borderWidth,
        pipMetrics.borderColor
      );
    }
    drawAnnotationsOnCanvas(ctx, width, height, annotations, currentTime, scaleFactor, selectedAnnotationId);
    drawCaptionsOnCanvas(
      ctx,
      width,
      height,
      extractCaptionSegments(project.timeline),
      currentTime,
      appearance,
      scaleFactor
    );
    return;
  }

  // -------------------------------------------------------------
  // LAYOUT 3: FLOATING CORNER ('corner-cam')
  // Full screen capture (aspect-safe) with floating camera (2.5% margin)
  // -------------------------------------------------------------
  if (layout === 'corner-cam') {
    const scr = fitRectToAspect(
      srcScreenW,
      srcScreenH,
      userPadPx,
      userPadPx,
      Math.max(40, width - userPadPx * 2),
      Math.max(40, height - userPadPx * 2)
    );
    const hasFrame = userPadPx > 0 || userRadiusPx > 0 || scr.x > 1 || scr.y > 1;
    ctx.clearRect(0, 0, width, height);
    if (hasFrame) {
      renderBackgroundToCanvas(ctx, width, height, bgValue);
    }

    // Screen capture (clipped to rounded frame)
    ctx.save();
    if (hasFrame) {
      ctx.beginPath();
      drawRoundedRectPath(ctx, scr.x, scr.y, scr.w, scr.h, userRadiusPx);
      ctx.clip();
    }
    applyVirtualCameraTransform(ctx, scr.x, scr.y, scr.w, scr.h, zoom);

    try {
      if (zoom.isTransitioning && zoom.motionBlurEnabled && zoom.motionBlurPx > 0.2) {
        const blurAmount = Math.min(18, Math.max(0.6, zoom.motionBlurPx * scaleFactor)).toFixed(1);
        ctx.save();
        ctx.filter = `blur(${blurAmount}px)`;
        ctx.globalAlpha = 0.58;
        drawScreenFrame(ctx, screenVideo, crop, scr.x, scr.y, scr.w, scr.h);
        ctx.restore();

        ctx.save();
        ctx.globalAlpha = 0.9;
        drawScreenFrame(ctx, screenVideo, crop, scr.x, scr.y, scr.w, scr.h);
        ctx.restore();
      } else {
        drawScreenFrame(ctx, screenVideo, crop, scr.x, scr.y, scr.w, scr.h);
      }
    } catch (_) {}

    drawScreenBlursOnCanvas(ctx, screenVideo, crop, scr.x, scr.y, scr.w, scr.h, annotations, currentTime, scaleFactor, selectedAnnotationId);

    if (metadata.clicks && metadata.clicks.length > 0) {
      drawClickEffects(ctx, metadata.clicks, currentTime, scr.w, scr.h, clickEffect, 0.6, scr.x, scr.y);
    }
    if (showCursor && metadata.cursor && metadata.cursor.length > 0) {
      const cur = interpolateCursorPosition(metadata.cursor, currentTime, appearance.cursorOffsetMs || 0);
      if (cur.visible) {
        const curScreenX = scr.x + cur.x * scr.w;
        const curScreenY = scr.y + cur.y * scr.h;
        const cursorZoomScale = Math.max(0.75, (cursorScale * scaleFactor) / Math.pow(zoom.scale, 0.3));
        drawSyntheticCursor(ctx, curScreenX, curScreenY, cursorZoomScale, cursorStyle);
      }
    }

    if (selectedZoomId) {
      drawZoomCrosshair(ctx, selectedZoomId, zoomSegments, scr.x, scr.y, scr.w, scr.h);
    }

    ctx.restore(); // virtual camera

    if (explicitScreenBorderWidth > 0) {
      drawScreenBorder(
        ctx,
        scr.x,
        scr.y,
        scr.w,
        scr.h,
        userRadiusPx,
        explicitScreenBorderWidth,
        screenBorderColor || '#ffffff'
      );
    }

    // Floating Camera Card
    if (!cameraHidden && (camVideo || project.source.camBlob || layout === 'corner-cam')) {
      const pipMetrics = calculatePipMetrics(pipConfig, width, height, 'corner-cam');

      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
      ctx.shadowBlur = 24 * scaleFactor;
      ctx.shadowOffsetY = 6 * scaleFactor;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.01)';
      ctx.beginPath();
      traceCameraShapePath(ctx, pipMetrics.x, pipMetrics.y, pipMetrics.width, pipMetrics.height, pipMetrics.radiusPx, pipMetrics.shape);
      ctx.fill();
      ctx.restore();

      drawCameraOnCanvas(
        ctx,
        camVideo || null,
        pipMetrics.x,
        pipMetrics.y,
        pipMetrics.width,
        pipMetrics.height,
        pipMetrics.radiusPx,
        pipConfig.shape || 'rounded',
        pipConfig.mirror,
        pipMetrics.borderWidth,
        pipMetrics.borderColor
      );
    }
    drawAnnotationsOnCanvas(ctx, width, height, annotations, currentTime, scaleFactor, selectedAnnotationId);
    drawCaptionsOnCanvas(
      ctx,
      width,
      height,
      extractCaptionSegments(project.timeline),
      currentTime,
      appearance,
      scaleFactor
    );
    return;
  }

  // -------------------------------------------------------------
  // LAYOUT 4: END TO END ('overlay')
  // Full screen capture (aspect-safe) with corner camera flush on edge (0 margin)
  // -------------------------------------------------------------
  const scr = fitRectToAspect(
    srcScreenW,
    srcScreenH,
    userPadPx,
    userPadPx,
    Math.max(40, width - userPadPx * 2),
    Math.max(40, height - userPadPx * 2)
  );
  const hasFrame = userPadPx > 0 || userRadiusPx > 0;
  ctx.clearRect(0, 0, width, height);
  if (hasFrame) {
    renderBackgroundToCanvas(ctx, width, height, bgValue);
  } else {
    ctx.fillStyle = '#090a0f';
    ctx.fillRect(0, 0, width, height);
  }

  ctx.save();
  if (hasFrame) {
    ctx.beginPath();
    drawRoundedRectPath(ctx, scr.x, scr.y, scr.w, scr.h, userRadiusPx);
    ctx.clip();
  }
  applyVirtualCameraTransform(ctx, scr.x, scr.y, scr.w, scr.h, zoom);

  try {
    if (zoom.isTransitioning && zoom.motionBlurEnabled && zoom.motionBlurPx > 0.2) {
      const blurAmount = Math.min(18, Math.max(0.6, zoom.motionBlurPx * scaleFactor)).toFixed(1);
      ctx.save();
      ctx.filter = `blur(${blurAmount}px)`;
      ctx.globalAlpha = 0.58;
      drawScreenFrame(ctx, screenVideo, crop, scr.x, scr.y, scr.w, scr.h);
      ctx.restore();

      ctx.save();
      ctx.globalAlpha = 0.9;
      drawScreenFrame(ctx, screenVideo, crop, scr.x, scr.y, scr.w, scr.h);
      ctx.restore();
    } else {
      drawScreenFrame(ctx, screenVideo, crop, scr.x, scr.y, scr.w, scr.h);
    }
  } catch (_) {}

  drawScreenBlursOnCanvas(ctx, screenVideo, crop, scr.x, scr.y, scr.w, scr.h, annotations, currentTime, scaleFactor, selectedAnnotationId);

  if (metadata.clicks && metadata.clicks.length > 0) {
    drawClickEffects(ctx, metadata.clicks, currentTime, scr.w, scr.h, clickEffect, 0.6, scr.x, scr.y);
  }
  if (showCursor && metadata.cursor && metadata.cursor.length > 0) {
    const cur = interpolateCursorPosition(metadata.cursor, currentTime, appearance.cursorOffsetMs || 0);
    if (cur.visible) {
      const curScreenX = scr.x + cur.x * scr.w;
      const curScreenY = scr.y + cur.y * scr.h;
      const cursorZoomScale = Math.max(0.75, (cursorScale * scaleFactor) / Math.pow(zoom.scale, 0.3));
      drawSyntheticCursor(ctx, curScreenX, curScreenY, cursorZoomScale, cursorStyle);
    }
  }

  if (selectedZoomId) {
    drawZoomCrosshair(ctx, selectedZoomId, zoomSegments, scr.x, scr.y, scr.w, scr.h);
  }

  ctx.restore(); // virtual camera

  if (explicitScreenBorderWidth > 0) {
    drawScreenBorder(
      ctx,
      scr.x,
      scr.y,
      scr.w,
      scr.h,
      userRadiusPx,
      explicitScreenBorderWidth,
      screenBorderColor || '#ffffff'
    );
  }

  // Camera Box Flush on Corner Edge
  if (!cameraHidden && (camVideo || project.source.camBlob)) {
    const pipMetrics = calculatePipMetrics(pipConfig, width, height, 'overlay');

    drawCameraOnCanvas(
      ctx,
      camVideo || null,
      pipMetrics.x,
      pipMetrics.y,
      pipMetrics.width,
      pipMetrics.height,
      pipMetrics.radiusPx,
      pipConfig.shape || 'rectangle',
      pipConfig.mirror,
      pipMetrics.borderWidth,
      pipMetrics.borderColor
    );
  }
  drawAnnotationsOnCanvas(ctx, width, height, annotations, currentTime, scaleFactor, selectedAnnotationId);
  drawCaptionsOnCanvas(
    ctx,
    width,
    height,
    extractCaptionSegments(project.timeline),
    currentTime,
    appearance,
    scaleFactor
  );
}

function drawZoomCrosshair(
  ctx: CanvasRenderingContext2D,
  selectedZoomId: string,
  zoomSegments: ZoomSegment[],
  drawX: number,
  drawY: number,
  drawW: number,
  drawH: number
): void {
  const selectedSeg = zoomSegments.find((s) => s.id === selectedZoomId);
  if (!selectedSeg) return;

  const targetScreenX = drawX + selectedSeg.targetX * drawW;
  const targetScreenY = drawY + selectedSeg.targetY * drawH;

  ctx.save();
  ctx.strokeStyle = '#1d4ed8';
  ctx.lineWidth = 2.5;
  ctx.setLineDash([4, 4]);

  // Crosshair circle
  ctx.beginPath();
  ctx.arc(targetScreenX, targetScreenY, 18, 0, Math.PI * 2);
  ctx.stroke();

  // Cross lines
  ctx.beginPath();
  ctx.moveTo(targetScreenX - 26, targetScreenY);
  ctx.lineTo(targetScreenX + 26, targetScreenY);
  ctx.moveTo(targetScreenX, targetScreenY - 26);
  ctx.lineTo(targetScreenX, targetScreenY + 26);
  ctx.stroke();

  ctx.fillStyle = '#1d4ed8';
  ctx.font = 'bold 12px sans-serif';
  ctx.fillText(
    `Zoom Target (${Math.round(selectedSeg.targetX * 100)}%, ${Math.round(selectedSeg.targetY * 100)}%)`,
    targetScreenX + 22,
    targetScreenY + 4
  );
  ctx.restore();
}
