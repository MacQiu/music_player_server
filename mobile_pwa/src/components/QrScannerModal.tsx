import { useEffect, useRef, useState } from 'react';
import { IoClose } from 'react-icons/io5';
import jsQR from 'jsqr';
import { parsePairingData, type PairingPayload } from '../utils/pairing';

interface Props {
  onScanned: (payload: PairingPayload) => void;
  onClose: () => void;
}

export default function QrScannerModal({ onScanned, onClose }: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handlePhotoFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0);
        const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(data.data, data.width, data.height);
        const parsed = code?.data ? parsePairingData(code.data) : null;
        if (parsed) {
          onScanned(parsed);
        } else {
          setError('No valid Spectrum pairing QR found in that photo. Try again closer to the screen.');
        }
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      setError('Could not read the selected photo.');
    };
    img.src = url;
  };

  useEffect(() => {
    let active = true;
    let stream: MediaStream | null = null;
    let rafId = 0;

    const cleanup = () => {
      active = false;
      if (rafId) cancelAnimationFrame(rafId);
      if (stream) {
        stream.getTracks().forEach(t => t.stop());
        stream = null;
      }
    };

    const scanFrame = () => {
      if (!active) return;
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (video && canvas && video.readyState === video.HAVE_ENOUGH_DATA && video.videoWidth > 0) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (ctx) {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const code = jsQR(imageData.data, imageData.width, imageData.height, {
            inversionAttempts: 'dontInvert',
          });
          if (code?.data) {
            const parsed = parsePairingData(code.data);
            if (parsed) {
              cleanup();
              onScanned(parsed);
              return;
            }
          }
        }
      }
      rafId = requestAnimationFrame(scanFrame);
    };

    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('Camera access is not available in this browser.');
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
        if (!active) {
          stream.getTracks().forEach(t => t.stop());
          return;
        }
        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          await video.play().catch(() => {});
        }
        rafId = requestAnimationFrame(scanFrame);
      } catch (err: any) {
        setError(err?.message || 'Camera permission denied.');
      }
    })();

    return cleanup;
  }, [onScanned]);

  return (
    <div style={{
      position: 'fixed',
      inset: 0,
      zIndex: 1000,
      background: '#000',
      display: 'flex',
      flexDirection: 'column',
      paddingTop: 'var(--safe-top, 0px)',
      paddingBottom: 'var(--safe-bottom, 0px)',
    }}>
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '14px 16px',
        color: '#fff',
      }}>
        <span style={{ fontWeight: 700, fontSize: 16 }}>Scan Pairing QR</span>
        <button className="icon-btn" onClick={onClose} aria-label="Close scanner">
          <IoClose size={26} color="#fff" />
        </button>
      </div>

      <div style={{
        flex: 1,
        position: 'relative',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
      }}>
        {error ? (
          <div style={{ padding: 24, textAlign: 'center', color: '#ff7b7b', maxWidth: 300 }}>
            <div style={{ marginBottom: 12 }}>{error}</div>
            <button
              className="btn-primary lg"
              onClick={() => fileInputRef.current?.click()}
            >
              Take / Choose QR Photo
            </button>
          </div>
        ) : (
          <>
            <video
              ref={videoRef}
              playsInline
              muted
              style={{ width: '100%', height: '100%', objectFit: 'cover' }}
            />
            <div style={{
              position: 'absolute',
              width: 240,
              height: 240,
              border: '2px solid rgba(255,255,255,0.85)',
              borderRadius: 16,
              boxShadow: '0 0 0 9999px rgba(0,0,0,0.45)',
              pointerEvents: 'none',
            }} />
            <canvas ref={canvasRef} style={{ display: 'none' }} />
          </>
        )}
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        style={{ display: 'none' }}
        onChange={handlePhotoFile}
      />
    </div>
  );
}
