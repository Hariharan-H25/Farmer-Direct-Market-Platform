import { useState, useRef, useEffect, useCallback } from 'react';
import { Camera, RefreshCw, CheckCircle2, X, Upload, AlertCircle, SwitchCamera } from 'lucide-react';

const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5MB
const ALLOWED_MIME_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];

const CameraCapture = ({
  isOpen,
  onClose,
  onCapture,
  title = 'Capture Photo',
  subtitle = 'Use your device camera or select a valid image file (max 5MB).',
  defaultFacingMode = 'environment'
}) => {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);

  const [facingMode, setFacingMode] = useState(defaultFacingMode);
  const [cameraError, setCameraError] = useState('');
  const [starting, setStarting] = useState(false);
  const [capturedUrl, setCapturedUrl] = useState('');
  const [capturedFile, setCapturedFile] = useState(null);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // ignore
        }
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const startCamera = useCallback(async (mode) => {
    stopStream();
    setCameraError('');
    setStarting(true);

    if (typeof navigator === 'undefined' || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setStarting(false);
      setCameraError('Camera API is unavailable in this browser or requires an HTTPS connection. You can upload an image file below.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: mode },
          width: { ideal: 1280 },
          height: { ideal: 720 }
        },
        audio: false
      });

      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
    } catch (err) {
      if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
        setCameraError('Camera permission was denied. Please enable camera access in your browser settings or upload an image file.');
      } else if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
        setCameraError('No camera device was detected. You can upload a photo from your device instead.');
      } else if (err.name === 'NotReadableError') {
        setCameraError('Camera is currently in use by another application. Close the other app or upload an image.');
      } else {
        setCameraError(`Unable to start camera: ${err.message || 'Unknown device error'}`);
      }
    } finally {
      setStarting(false);
    }
  }, [stopStream]);

  useEffect(() => {
    if (!isOpen || capturedUrl) {
      return () => {
        stopStream();
      };
    }
    const timer = setTimeout(() => {
      startCamera(facingMode);
    }, 0);
    return () => {
      clearTimeout(timer);
      stopStream();
    };
  }, [isOpen, facingMode, capturedUrl, startCamera, stopStream]);

  useEffect(() => {
    return () => {
      if (capturedUrl && capturedUrl.startsWith('blob:')) {
        URL.revokeObjectURL(capturedUrl);
      }
    };
  }, [capturedUrl]);

  const handleClose = () => {
    stopStream();
    setCapturedUrl('');
    setCapturedFile(null);
    setCameraError('');
    onClose();
  };

  const handleCaptureFrame = () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || !video.videoWidth) return;

    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    canvas.toBlob(
      (blob) => {
        if (!blob) {
          setCameraError('Failed to capture image from video feed.');
          return;
        }
        if (blob.size > MAX_FILE_SIZE) {
          setCameraError('Captured image exceeds 5MB limit.');
          return;
        }
        const file = new File([blob], `camera_${Date.now()}.jpg`, { type: 'image/jpeg' });
        const previewUrl = URL.createObjectURL(blob);
        stopStream();
        setCapturedFile(file);
        setCapturedUrl(previewUrl);
      },
      'image/jpeg',
      0.88
    );
  };

  const handleRetake = () => {
    if (capturedUrl && capturedUrl.startsWith('blob:')) {
      URL.revokeObjectURL(capturedUrl);
    }
    setCapturedUrl('');
    setCapturedFile(null);
    setCameraError('');
  };

  const handleFileFallback = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCameraError('');

    if (!ALLOWED_MIME_TYPES.includes(file.type.toLowerCase())) {
      setCameraError('Unsupported image format. Only JPG, JPEG, PNG, and WEBP files are allowed.');
      return;
    }
    if (file.size > MAX_FILE_SIZE) {
      setCameraError('Image exceeds the maximum 5MB size limit.');
      return;
    }

    stopStream();
    const previewUrl = URL.createObjectURL(file);
    setCapturedFile(file);
    setCapturedUrl(previewUrl);
  };

  const handleConfirm = () => {
    if (!capturedFile) return;
    stopStream();
    onCapture(capturedFile, capturedUrl);
    setCapturedUrl('');
    setCapturedFile(null);
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 bg-black/75 backdrop-blur-xs z-[60] flex items-center justify-center p-4">
      <div className="bg-white dark:bg-gray-900 rounded-3xl max-w-lg w-full p-5 sm:p-6 shadow-2xl border border-gray-200 dark:border-gray-800 space-y-4">
        <div className="flex items-center justify-between border-b border-gray-100 dark:border-gray-800 pb-3">
          <div>
            <h3 className="font-black text-base text-gray-900 dark:text-white flex items-center gap-2">
              <Camera size={18} className="text-primary dark:text-emerald-400" /> {title}
            </h3>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">{subtitle}</p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-white cursor-pointer"
            aria-label="Close camera"
          >
            <X size={20} />
          </button>
        </div>

        {cameraError && (
          <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 p-3 rounded-xl text-xs flex items-start gap-2">
            <AlertCircle size={16} className="shrink-0 mt-0.5 text-amber-600" />
            <span>{cameraError}</span>
          </div>
        )}

        {/* Live Video Stream OR Captured Image Preview */}
        <div className="relative rounded-2xl overflow-hidden bg-slate-950 aspect-video flex items-center justify-center border border-gray-200 dark:border-gray-800">
          {capturedUrl ? (
            <img src={capturedUrl} alt="Captured preview" className="w-full h-full object-contain" />
          ) : (
            <>
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="w-full h-full object-cover"
              />
              {starting && (
                <div className="absolute inset-0 bg-black/60 flex items-center justify-center text-white text-xs font-bold">
                  Starting camera stream...
                </div>
              )}
              {!cameraError && !starting && (
                <button
                  type="button"
                  onClick={() => setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))}
                  className="absolute top-3 right-3 bg-black/60 hover:bg-black/80 text-white p-2 rounded-full text-xs flex items-center gap-1 cursor-pointer"
                  title="Switch Camera"
                >
                  <SwitchCamera size={16} />
                </button>
              )}
            </>
          )}
          <canvas ref={canvasRef} className="hidden" />
        </div>

        {/* Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          {!capturedUrl ? (
            <>
              <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-gray-200 dark:border-gray-700 text-xs font-bold text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 cursor-pointer">
                <Upload size={14} />
                <span>Upload File Instead</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleFileFallback}
                  className="hidden"
                />
              </label>

              <div className="flex items-center gap-2 ml-auto">
                <button
                  type="button"
                  onClick={handleClose}
                  className="px-4 py-2 rounded-xl border border-gray-200 dark:border-gray-700 text-xs font-bold text-gray-600 dark:text-gray-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleCaptureFrame}
                  disabled={Boolean(cameraError) || starting}
                  className="px-4 py-2 rounded-xl bg-primary hover:bg-[#0c4a29] text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
                >
                  <Camera size={14} /> Capture Photo
                </button>
              </div>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={handleRetake}
                className="px-4 py-2 rounded-xl border border-gray-200 dark:border-gray-700 text-xs font-bold text-gray-700 dark:text-gray-200 flex items-center gap-1.5 hover:bg-gray-100 dark:hover:bg-gray-800 cursor-pointer"
              >
                <RefreshCw size={14} /> Retake
              </button>
              <button
                type="button"
                onClick={handleConfirm}
                className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-md cursor-pointer ml-auto"
              >
                <CheckCircle2 size={14} /> Confirm &amp; Use Photo
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default CameraCapture;
