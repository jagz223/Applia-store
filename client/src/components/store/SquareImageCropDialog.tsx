import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FlipHorizontal2, Loader2, RotateCcw, RotateCw, ZoomIn, ZoomOut } from "lucide-react";
import type { StoreImageTransform } from "@shared/store-image-asset";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  computeFrameCropFromViewport,
  cropFrameImageToFile,
  loadImageElement,
  normalizeCropTransform,
  orientedImageSize,
} from "@/lib/square-image-crop";
import {
  storeAdminDialogBodyClass,
  storeAdminDialogContentClass,
  storeAdminDialogFooterClass,
  storeAdminDialogHeaderClass,
  storeAdminDialogShellClass,
  storeTransparentImageSurfaceStyle,
} from "@/components/store/store-admin-ui";

const VIEWPORT_MAX = 320;
const ZOOM_MIN = 0.2;
const ZOOM_MAX = 4;
const ZOOM_STEP = 0.1;
const ZOOM_FIT = 1;

function clampZoom(value: number): number {
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(value * 100) / 100));
}

export type SquareImageCropConfirmResult = {
  file: File;
  transform: StoreImageTransform;
};

type SquareImageCropDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  imageSrc: string | null;
  /** Si `imageSrc` (foto original) no carga, se usa esta (foto ya editada guardada). */
  fallbackImageSrc?: string | null;
  fileName?: string;
  fileMimeType?: string;
  aspectRatio?: number;
  initialTransform?: StoreImageTransform | null;
  onConfirm: (result: SquareImageCropConfirmResult) => void | Promise<void>;
};

export function SquareImageCropDialog({
  open,
  onOpenChange,
  imageSrc: requestedSrc,
  fallbackImageSrc = null,
  fileName = "producto.png",
  fileMimeType,
  aspectRatio = 1,
  initialTransform = null,
  onConfirm,
}: SquareImageCropDialogProps) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ x: number; y: number; offsetX: number; offsetY: number } | null>(null);
  const pointersRef = useRef(new Map<number, { x: number; y: number }>());
  const pinchRef = useRef<{ distance: number; zoom: number } | null>(null);
  const zoomRef = useRef(1);
  const [imgSize, setImgSize] = useState<{ w: number; h: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [rotation, setRotation] = useState(0);
  const [flipX, setFlipX] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [usingFallback, setUsingFallback] = useState(false);
  const imageSrc = usingFallback && fallbackImageSrc ? fallbackImageSrc : requestedSrc;

  zoomRef.current = zoom;

  const safeAspect = aspectRatio > 0 ? aspectRatio : 1;
  const viewport = useMemo(() => {
    if (safeAspect >= 1) {
      return { width: VIEWPORT_MAX, height: Math.max(80, Math.round(VIEWPORT_MAX / safeAspect)) };
    }
    return { width: Math.max(80, Math.round(VIEWPORT_MAX * safeAspect)), height: VIEWPORT_MAX };
  }, [safeAspect]);

  const applyZoom = useCallback((next: number) => {
    setZoom(clampZoom(next));
  }, []);

  useEffect(() => {
    setUsingFallback(false);
  }, [open, requestedSrc]);

  useEffect(() => {
    if (!open || !imageSrc) {
      setImgSize(null);
      setZoom(ZOOM_FIT);
      setOffset({ x: 0, y: 0 });
      setRotation(0);
      setFlipX(false);
      setError(null);
      return;
    }
    // El encuadre guardado es relativo a la original; sobre la foto ya editada se parte de cero.
    const seed = normalizeCropTransform(usingFallback ? null : initialTransform);
    setZoom(clampZoom(seed.zoom));
    setOffset({ x: seed.offsetX, y: seed.offsetY });
    setRotation(seed.rotation);
    setFlipX(seed.flipX);
    setError(null);
    setImgSize(null);
    let cancelled = false;
    void loadImageElement(imageSrc)
      .then((img) => {
        if (cancelled) return;
        setImgSize({ w: img.naturalWidth, h: img.naturalHeight });
      })
      .catch((e) => {
        if (cancelled) return;
        if (!usingFallback && fallbackImageSrc && fallbackImageSrc !== requestedSrc) {
          setUsingFallback(true);
          return;
        }
        setError(e instanceof Error ? e.message : "No se pudo cargar la imagen.");
      });
    return () => {
      cancelled = true;
    };
  }, [open, imageSrc, initialTransform, usingFallback, fallbackImageSrc, requestedSrc]);

  useEffect(() => {
    const el = viewportRef.current;
    if (!el || !open) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const direction = e.deltaY > 0 ? -ZOOM_STEP : ZOOM_STEP;
      applyZoom(zoomRef.current + direction);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [open, applyZoom]);

  const oriented = imgSize ? orientedImageSize(imgSize.w, imgSize.h, rotation) : null;
  const baseScale =
    oriented != null
      ? Math.max(viewport.width / oriented.w, viewport.height / oriented.h)
      : 1;
  const scale = baseScale * zoom;
  const dispW = oriented ? oriented.w * scale : viewport.width;
  const dispH = oriented ? oriented.h * scale : viewport.height;
  const imgLeft = (viewport.width - dispW) / 2 + offset.x;
  const imgTop = (viewport.height - dispH) / 2 + offset.y;

  function pointerDistance(): number {
    const pts = [...pointersRef.current.values()];
    if (pts.length < 2) return 0;
    return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
  }

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (!imgSize) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointersRef.current.size >= 2) {
      dragRef.current = null;
      pinchRef.current = { distance: pointerDistance() || 1, zoom: zoomRef.current };
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { x: e.clientX, y: e.clientY, offsetX: offset.x, offsetY: offset.y };
  }

  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (pointersRef.current.has(e.pointerId)) {
      pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }
    if (pointersRef.current.size >= 2 && pinchRef.current) {
      const dist = pointerDistance();
      if (dist > 0 && pinchRef.current.distance > 0) {
        applyZoom(pinchRef.current.zoom * (dist / pinchRef.current.distance));
      }
      return;
    }
    const drag = dragRef.current;
    if (!drag) return;
    setOffset({
      x: drag.offsetX + (e.clientX - drag.x),
      y: drag.offsetY + (e.clientY - drag.y),
    });
  }

  function onPointerUp(e: React.PointerEvent<HTMLDivElement>) {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) pinchRef.current = null;
    if (pointersRef.current.size === 0) dragRef.current = null;
  }

  async function handleApply() {
    if (!imageSrc || !imgSize) return;
    setLoading(true);
    setError(null);
    try {
      const transform: StoreImageTransform = {
        zoom: clampZoom(zoom),
        offsetX: offset.x,
        offsetY: offset.y,
        rotation,
        flipX,
      };
      const { w: orientedW, h: orientedH } = orientedImageSize(imgSize.w, imgSize.h, rotation);
      const crop = computeFrameCropFromViewport(
        orientedW,
        orientedH,
        viewport.width,
        viewport.height,
        transform.zoom,
        transform.offsetX,
        transform.offsetY,
      );
      const file = await cropFrameImageToFile(imageSrc, crop, fileName, {
        mimeType: fileMimeType,
        rotation,
        flipX,
      });
      await onConfirm({ file, transform });
      onOpenChange(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo recortar la imagen.");
    } finally {
      setLoading(false);
    }
  }

  const zoomDisabled = !imgSize || loading;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        layer="elevated"
        shellClassName={storeAdminDialogShellClass}
        className={storeAdminDialogContentClass("max-w-md")}
      >
        <DialogHeader className={storeAdminDialogHeaderClass}>
          <DialogTitle>Recortar foto</DialogTitle>
          <DialogDescription>
            Ajusta, gira o refleja la imagen dentro del marco. El archivo original se conserva; solo
            se guarda el encuadre para mostrarlo.
          </DialogDescription>
        </DialogHeader>

        <div className={storeAdminDialogBodyClass}>
          <div
            ref={viewportRef}
            className="relative mx-auto overflow-hidden rounded-xl border border-border touch-none"
            style={{
              width: viewport.width,
              height: viewport.height,
              touchAction: "none",
              ...storeTransparentImageSurfaceStyle,
            }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
          >
            {imageSrc && imgSize ? (
              <div
                className="absolute"
                style={{ left: imgLeft, top: imgTop, width: dispW, height: dispH }}
              >
                <img
                  src={imageSrc}
                  alt=""
                  draggable={false}
                  className="absolute left-1/2 top-1/2 max-w-none select-none"
                  style={{
                    width: imgSize.w * scale,
                    height: imgSize.h * scale,
                    transform: `translate(-50%, -50%) rotate(${rotation}deg) scaleX(${flipX ? -1 : 1})`,
                  }}
                />
              </div>
            ) : (
              <div className="flex h-full items-center justify-center">
                <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
              </div>
            )}
            <div className="pointer-events-none absolute inset-0 ring-2 ring-inset ring-primary/80" />
            <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">
              {Array.from({ length: 9 }).map((_, i) => (
                <div key={i} className="border border-white/20" />
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="crop-zoom" className="text-sm">
                Zoom
              </Label>
              <span className="text-xs tabular-nums text-muted-foreground">
                {Math.round(zoom * 100)}%
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-9 w-9 shrink-0 rounded-full"
                disabled={zoomDisabled || zoom <= ZOOM_MIN}
                aria-label="Alejar"
                onClick={() => applyZoom(zoom - ZOOM_STEP)}
              >
                <ZoomOut className="h-4 w-4" />
              </Button>
              <input
                id="crop-zoom"
                type="range"
                min={ZOOM_MIN}
                max={ZOOM_MAX}
                step={0.05}
                value={zoom}
                disabled={zoomDisabled}
                onChange={(e) => applyZoom(Number(e.target.value))}
                className="w-full accent-primary"
              />
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-9 w-9 shrink-0 rounded-full"
                disabled={zoomDisabled || zoom >= ZOOM_MAX}
                aria-label="Acercar"
                onClick={() => applyZoom(zoom + ZOOM_STEP)}
              >
                <ZoomIn className="h-4 w-4" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-9 w-9 shrink-0 rounded-full"
                disabled={
                  zoomDisabled ||
                  (zoom === ZOOM_FIT && offset.x === 0 && offset.y === 0 && rotation === 0 && !flipX)
                }
                aria-label="Restablecer encuadre"
                title="Restablecer encuadre"
                onClick={() => {
                  applyZoom(ZOOM_FIT);
                  setOffset({ x: 0, y: 0 });
                  setRotation(0);
                  setFlipX(false);
                }}
              >
                <RotateCcw className="h-4 w-4" />
              </Button>
            </div>
          </div>

          <div className="flex items-center justify-center gap-2">
            <Button
              type="button"
              variant="outline"
              className="h-9 rounded-full"
              disabled={zoomDisabled}
              onClick={() => {
                setRotation((r) => (r + 90) % 360);
                // El desplazamiento se mide sobre la foto girada; se recentra para no perderla del marco.
                setOffset({ x: 0, y: 0 });
              }}
            >
              <RotateCw className="mr-2 h-4 w-4" />
              Girar
            </Button>
            <Button
              type="button"
              variant={flipX ? "secondary" : "outline"}
              className="h-9 rounded-full"
              disabled={zoomDisabled}
              aria-pressed={flipX}
              onClick={() => {
                setFlipX((f) => !f);
                setOffset((o) => ({ x: -o.x, y: o.y }));
              }}
            >
              <FlipHorizontal2 className="mr-2 h-4 w-4" />
              Espejo
            </Button>
          </div>

          {error ? <p className="text-sm text-destructive">{error}</p> : null}
        </div>

        <DialogFooter className={storeAdminDialogFooterClass}>
          <Button
            type="button"
            variant="outline"
            className="h-11 rounded-full"
            disabled={loading}
            onClick={() => onOpenChange(false)}
          >
            Cancelar
          </Button>
          <Button
            type="button"
            className="h-11 rounded-full font-semibold"
            disabled={loading || !imgSize}
            onClick={() => void handleApply()}
          >
            {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            Usar recorte
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
