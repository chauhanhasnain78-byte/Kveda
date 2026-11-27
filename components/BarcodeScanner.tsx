"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, CameraOff, Keyboard, ScanLine, X } from "lucide-react";
import { beep, haptic } from "@/lib/client";
import { Banner, Spinner } from "./ui";

interface DetectedBarcode {
  rawValue: string;
}
interface BarcodeDetectorLike {
  detect: (source: HTMLVideoElement) => Promise<DetectedBarcode[]>;
}
type BarcodeDetectorCtor = new (options?: { formats?: string[] }) => BarcodeDetectorLike;

export default function BarcodeScanner({
  open,
  onClose,
  onDetect,
  title = "Scan product barcode",
  hint,
}: {
  open: boolean;
  onClose: () => void;
  onDetect: (code: string) => void;
  title?: string;
  hint?: string;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [manual, setManual] = useState("");
  const [supported, setSupported] = useState(true);

  const stop = useCallback(() => {
    if (rafRef.current !== null) {
      window.clearTimeout(rafRef.current);
      rafRef.current = null;
    }
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  const accept = useCallback(
    (code: string) => {
      const trimmed = code.trim();
      if (!trimmed) return;
      beep();
      haptic([30, 40, 30]);
      onDetect(trimmed);
    },
    [onDetect]
  );

  useEffect(() => {
    if (!open) {
      stop();
      setError(null);
      setManual("");
      return;
    }
    const Ctor = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
    const detector = Ctor ? new Ctor({ formats: ["ean_13", "ean_8", "code_128", "upc_a", "upc_e", "qr_code"] }) : null;
    if (!detector) {
      setSupported(false);
      return;
    }
    setSupported(true);
    let cancelled = false;
    setStarting(true);

    const tick = async () => {
      if (cancelled || !videoRef.current) return;
      try {
        if (videoRef.current.readyState >= 2) {
          const found = await detector.detect(videoRef.current);
          if (found.length > 0 && found[0]?.rawValue) {
            accept(found[0].rawValue);
            return;
          }
        }
      } catch {
        /* transient detector failures are expected between frames */
      }
      rafRef.current = window.setTimeout(tick, 260);
    };

    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error("Camera API unavailable. Use the manual barcode field.");
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }
        setStarting(false);
        void tick();
      } catch (err) {
        setStarting(false);
        setError(
          err instanceof Error
            ? `${err.message} Allow camera access in the browser, or type the barcode below.`
            : "Camera unavailable. Type the barcode below."
        );
      }
    })();

    return () => {
      cancelled = true;
      stop();
    };
  }, [open, accept, stop]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-slate-950 text-white">
      <div className="safe-top flex items-center justify-between px-4 py-3">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-sm font-semibold">
            <ScanLine className="h-4 w-4 text-emerald-400" /> {title}
          </p>
          <p className="mt-0.5 truncate text-[11px] text-slate-400">
            {hint || "Point the camera at the barcode — it verifies automatically."}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close scanner"
          className="flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-white transition hover:bg-white/20"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <div className="relative flex-1 overflow-hidden">
        <video
          ref={videoRef}
          playsInline
          muted
          className="h-full w-full object-cover"
        />
        {!error && supported && (
          <>
            <div className="pointer-events-none absolute inset-0 bg-black/25" />
            <div className="pointer-events-none absolute left-1/2 top-1/2 h-40 w-[86%] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-2xl border-2 border-emerald-400/90 shadow-[0_0_0_9999px_rgba(2,6,23,0.55)]">
              <div className="absolute inset-x-3 h-0.5 animate-scan-line bg-emerald-400/90" />
            </div>
            <p className="absolute inset-x-0 bottom-8 text-center text-xs text-white/80">
              Align the barcode inside the frame
            </p>
          </>
        )}
        {starting && (
          <div className="absolute inset-0 flex items-center justify-center gap-2 bg-slate-950/70 text-sm">
            <Spinner /> Starting camera…
          </div>
        )}
        {(!supported || error) && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-slate-950/80 px-6 text-center">
            <div className="rounded-full bg-white/10 p-3">
              {supported ? <CameraOff className="h-6 w-6" /> : <Camera className="h-6 w-6" />}
            </div>
            <p className="max-w-sm text-sm leading-relaxed text-slate-300">
              {error ||
                "This browser has no built-in BarcodeDetector. Use the manual field below — tap-to-pack remains available on every line."}
            </p>
          </div>
        )}
      </div>

      <div className="safe-bottom space-y-2 border-t border-white/10 bg-slate-900 px-4 py-4">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            accept(manual);
            setManual("");
          }}
          className="flex gap-2"
        >
          <div className="relative flex-1">
            <Keyboard className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={manual}
              onChange={(event) => setManual(event.target.value)}
              inputMode="numeric"
              autoComplete="off"
              placeholder="Enter barcode manually"
              className="h-12 w-full rounded-lg border border-white/15 bg-white/10 pl-9 pr-3 text-sm text-white outline-none placeholder:text-slate-400 focus:border-emerald-400"
            />
          </div>
          <button type="submit" className="btn-primary h-12 px-4">
            Verify
          </button>
        </form>
        <Banner tone="slate" className="bg-white/5 text-slate-300 ring-white/10">
          Barcodes are pending the official Excel upload — tap-to-pack is the primary verified
          fallback for all 162 SKUs.
        </Banner>
      </div>
    </div>
  );
}
