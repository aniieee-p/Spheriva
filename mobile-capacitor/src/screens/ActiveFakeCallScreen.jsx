
import '../styles/secondary-ui.css';
import React, { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

export default function ActiveFakeCallScreen() {
  const navigate = useNavigate();
  const location = useLocation();

  const callerName = location.state?.callerName || 'Mom';
  const callType = location.state?.callType === 'video' ? 'video' : 'voice';

  const [seconds, setSeconds] = useState(0);
  const [muted, setMuted] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [playbackError, setPlaybackError] = useState('');

  const audioRef = useRef(null);
  const videoRef = useRef(null);
  const selfVideoRef = useRef(null);
  const cameraStreamRef = useRef(null);

  // Fake Voice Call: existing recorded audio
  useEffect(() => {
    if (callType !== 'voice') return;

    const audio = new Audio('/audio/friend_call_01.m4a');
    audioRef.current = audio;
    audio.preload = 'auto';
    audio.loop = false;
    audio.muted = muted;

    audio.addEventListener('playing', () => {
      setPlaybackError('');
    });

    audio.play().catch((error) => {
      if (error.name === 'AbortError') return;

      console.warn('Fake voice playback:', error);

      if (audio.paused) {
        setPlaybackError('Tap to play recorded audio.');
      }
    });

    return () => {
      audio.pause();
      audio.currentTime = 0;
      audioRef.current = null;
    };
  }, [callType]);

  // Fake Video Call: prerecorded video + its own audio
  useEffect(() => {
    if (callType !== 'video') return;

    const video = videoRef.current;
    if (!video) return;

    video.currentTime = 0;
    video.muted = muted;

    video.play().catch((error) => {
      if (error.name === 'AbortError') return;

      console.warn('Fake video playback:', error);

      if (video.paused) {
        setPlaybackError('Tap the video to start playback.');
      }
    });

    return () => {
      video.pause();
      video.currentTime = 0;
    };
  }, [callType]);

  // Sound button controls prerecorded media audio
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.muted = muted;
    }

    if (videoRef.current) {
      videoRef.current.muted = muted;
    }
  }, [muted]);

  // Start or stop self-camera preview
  useEffect(() => {
    if (callType !== 'video' || !cameraOn) {
      if (cameraStreamRef.current) {
        cameraStreamRef.current
          .getTracks()
          .forEach((track) => track.stop());

        cameraStreamRef.current = null;
      }

      if (selfVideoRef.current) {
        selfVideoRef.current.srcObject = null;
      }

      return;
    }

    let cancelled = false;
    let currentStream = null;

    const startCamera = async () => {
      setCameraError('');

      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('Camera API is not available');
        }

        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user' },
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }

        currentStream = stream;
        cameraStreamRef.current = stream;

        if (selfVideoRef.current) {
          selfVideoRef.current.srcObject = stream;

          await selfVideoRef.current.play().catch(() => {});
        }
      } catch (error) {
        if (!cancelled) {
          console.error('Camera access failed:', error);
          setCameraError('Camera unavailable or permission denied');
        }
      }
    };

    startCamera();

    return () => {
      cancelled = true;

      if (currentStream) {
        currentStream.getTracks().forEach((track) => track.stop());
      }

      if (cameraStreamRef.current === currentStream) {
        cameraStreamRef.current = null;
      }

      if (selfVideoRef.current) {
        selfVideoRef.current.srcObject = null;
      }
    };
  }, [callType, cameraOn]);

  // Call timer
  useEffect(() => {
    const timer = setInterval(() => {
      setSeconds((prev) => prev + 1);
    }, 1000);

    return () => clearInterval(timer);
  }, []);

  const formatTime = (value) => {
    const minutes = Math.floor(value / 60);
    const remainingSeconds = value % 60;

    return (
      `${String(minutes).padStart(2, '0')}:` +
      `${String(remainingSeconds).padStart(2, '0')}`
    );
  };

  const handleEndCall = () => {
    if (audioRef.current) {
      audioRef.current.pause();
    }

    if (videoRef.current) {
      videoRef.current.pause();
    }

    if (cameraStreamRef.current) {
      cameraStreamRef.current
        .getTracks()
        .forEach((track) => track.stop());

      cameraStreamRef.current = null;
    }

    navigate('/fake-call', { replace: true });
  };

  return (
    <div className="sph-fake-active min-h-screen bg-gradient-to-b from-gray-900 to-purple-950 text-white flex flex-col justify-between items-center px-4 py-8">

      <div className="text-center w-full max-w-md">
        <p className="text-sm text-purple-200 mb-3">
          Simulated {callType === 'video' ? 'Video' : 'Voice'} Call
        </p>

        <h1 className="text-2xl font-bold">{callerName}</h1>

        <p className="mt-2 text-lg text-gray-300">
          {formatTime(seconds)}
        </p>

        {callType === 'voice' && (
          <div className="w-32 h-32 bg-purple-600 rounded-full mx-auto flex items-center justify-center text-6xl mt-10 mb-6">
            ≡ƒæñ
          </div>
        )}

        {callType === 'video' && (
          <div className="relative mt-6 w-full aspect-[9/16] max-h-[60vh] rounded-2xl overflow-hidden bg-gray-900 border border-white/10">

            {/* Recorded friend's video */}
            <video
              ref={videoRef}
              src="/video/friend_video_01.mp4"
              autoPlay
              playsInline
              preload="auto"
              loop
              className="absolute inset-0 w-full h-full object-cover"
              onClick={() => {
                videoRef.current?.play().then(() => {
                  setPlaybackError('');
                }).catch(console.error);
              }}
              onPlaying={() => setPlaybackError('')}
              onError={() => {
                setPlaybackError('Recorded video could not be loaded.');
              }}
            />

            {/* Live self-camera preview */}
            <div className="absolute top-3 right-3 w-28 h-40 bg-black rounded-xl overflow-hidden border-2 border-white/40 shadow-lg">
              {cameraOn && (
                <video
                  ref={selfVideoRef}
                  autoPlay
                  muted
                  playsInline
                  className="w-full h-full object-cover"
                  style={{ transform: 'scaleX(-1)' }}
                />
              )}

              {(!cameraOn || cameraError) && (
                <div className="absolute inset-0 flex items-center justify-center text-xs text-center px-2 bg-gray-900">
                  {cameraOn ? cameraError : 'Camera Off'}
                </div>
              )}
            </div>

            <div className="absolute bottom-3 left-3 bg-black/50 px-3 py-1 rounded-lg text-sm">
              {callerName}
            </div>
          </div>
        )}

        {playbackError && (
          <p className="mt-3 text-sm text-yellow-300">
            {playbackError}
          </p>
        )}
      </div>

      {/* Call controls */}
      <div className="w-full max-w-sm flex justify-evenly items-center gap-3 mt-6">

        {/* Recorded media sound toggle */}
        <div className="flex flex-col items-center gap-2">
          <button
            type="button"
            onClick={() => setMuted((prev) => !prev)}
            className={`w-16 h-16 rounded-full flex items-center justify-center ${
              muted
                ? 'bg-white text-gray-900'
                : 'bg-gray-700 text-white'
            }`}
            aria-label={muted ? 'Enable sound' : 'Mute sound'}
          >
            <span className="text-2xl">
              {muted ? '≡ƒöç' : '≡ƒöè'}
            </span>
          </button>

          <span className="text-xs">
            {muted ? 'Sound Off' : 'Sound'}
          </span>
        </div>

        {/* Self-camera toggle */}
        {callType === 'video' && (
          <div className="flex flex-col items-center gap-2">
            <button
              type="button"
              onClick={() => setCameraOn((prev) => !prev)}
              className={`w-16 h-16 rounded-full flex items-center justify-center ${
                cameraOn
                  ? 'bg-gray-700 text-white'
                  : 'bg-white text-gray-900'
              }`}
              aria-label={cameraOn ? 'Turn camera off' : 'Turn camera on'}
            >
              <span className="text-2xl">
                {cameraOn ? '≡ƒô╖' : '≡ƒÜ½'}
              </span>
            </button>

            <span className="text-xs">
              {cameraOn ? 'Camera' : 'Camera Off'}
            </span>
          </div>
        )}

        {/* End call */}
        <div className="flex flex-col items-center gap-2">
          <button
            type="button"
            onClick={handleEndCall}
            className="w-16 h-16 rounded-full bg-red-600 hover:bg-red-700 text-white flex items-center justify-center"
            aria-label="End fake call"
          >
            <svg
              className="w-8 h-8"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              viewBox="0 0 24 24"
            >
              <path d="M3 15.5c5-5 13-5 18 0l-2.5 4-4-2-.5-3a13 13 0 00-4 0l-.5 3-4 2z" />
            </svg>
          </button>

          <span className="text-xs">End Call</span>
        </div>
      </div>
    </div>
  );
}
