/**
 * SPHERIVA
 * Safety Control Center
 *
 * Existing SOS and safety tracking functionality
 * with redesigned professional UI.
 */

import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

import {
  startSafetySession,
  stopSafetySession,
  getSafetySessionStatus,
} from '../services/trackingService';

import { Geolocation } from '@capacitor/geolocation';
import apiService from '../services/api.service';

import {
  ShieldCheck,
  Siren,
  Navigation,
  MapPin,
  ArrowLeft,
  Clock3,
  CheckCircle2,
  AlertTriangle,
  Users,
  Phone,
  ChevronRight,
  RefreshCw,
  Activity,
  LockKeyhole,
} from 'lucide-react';


const HomeScreen = () => {
  const navigate = useNavigate();
  const { user } = useAuth();

  const [isSafetyActive, setIsSafetyActive] = useState(false);
  const [sessionId, setSessionId] = useState(null);
  const [sessionStartedAt, setSessionStartedAt] = useState(null);
  const [location, setLocation] = useState(null);

  const [loading, setLoading] = useState(false);
  const [locationLoading, setLocationLoading] = useState(false);

  const [error, setError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  const [showSOSConfirm, setShowSOSConfirm] = useState(false);
  const [sosLoading, setSosLoading] = useState(false);

  const [trustedContacts, setTrustedContacts] = useState([]);

  const locationWatchId = useRef(null);
  const mountedRef = useRef(true);


  useEffect(() => {
    mountedRef.current = true;

    loadSafetyStatus();
    loadTrustedContacts();

    return () => {
      mountedRef.current = false;

      if (locationWatchId.current !== null) {
        Geolocation.clearWatch({
          id: locationWatchId.current,
        }).catch(() => {});
      }
    };
  }, []);


  const loadSafetyStatus = async () => {
    try {
      setLoading(true);
      setError('');

      const response = await getSafetySessionStatus();

      if (!mountedRef.current) return;

      if (response?.success && response?.session) {
        setIsSafetyActive(true);
        setSessionId(response.session._id);
        setSessionStartedAt(response.session.startedAt);
      } else {
        setIsSafetyActive(false);
        setSessionId(null);
        setSessionStartedAt(null);
      }
    } catch (err) {
      console.error('Error loading safety status:', err);

      if (mountedRef.current) {
        setError('Unable to load safety session status.');
      }
    } finally {
      if (mountedRef.current) {
        setLoading(false);
      }
    }
  };


  const loadTrustedContacts = async () => {
    try {
      const response = await apiService.getEmergencyContacts();

      if (!mountedRef.current) return;

      if (response?.success) {
        setTrustedContacts(response.contacts || []);
      }
    } catch (err) {
      console.error('Error loading trusted contacts:', err);
    }
  };


  const getCurrentLocation = async () => {
    try {
      setLocationLoading(true);
      setError('');

      const permission = await Geolocation.checkPermissions();

      if (permission.location !== 'granted') {
        const requested = await Geolocation.requestPermissions();

        if (requested.location !== 'granted') {
          throw new Error('Location permission is required.');
        }
      }

      const position = await Geolocation.getCurrentPosition({
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 0,
      });

      const currentLocation = {
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
      };

      if (mountedRef.current) {
        setLocation(currentLocation);
      }

      return currentLocation;
    } catch (err) {
      console.error('Error getting current location:', err);

      if (mountedRef.current) {
        setError(err.message || 'Unable to get your current location.');
      }

      return null;
    } finally {
      if (mountedRef.current) {
        setLocationLoading(false);
      }
    }
  };


  const startSession = async () => {
    try {
      setLoading(true);
      setError('');
      setSuccessMessage('');

      const currentLocation = await getCurrentLocation();

      if (!currentLocation) {
        throw new Error('Current location could not be obtained.');
      }

      const response = await startSafetySession();

      if (!response?.success) {
        throw new Error(
          response?.message || 'Unable to start safety session.'
        );
      }

      if (!mountedRef.current) return;

      setIsSafetyActive(true);
      setSessionId(response.session?._id || response.sessionId);
      setSessionStartedAt(
        response.session?.startedAt || new Date().toISOString()
      );

      setLocation(currentLocation);

      setSuccessMessage(
        'Safety session started successfully.'
      );
    } catch (err) {
      console.error('Error starting safety session:', err);

      if (mountedRef.current) {
        setError(
          err.message || 'Unable to start safety session.'
        );
      }
    } finally {
      if (mountedRef.current) {
        setLoading(false);
      }
    }
  };


  const stopSession = async () => {
    try {
      setLoading(true);
      setError('');
      setSuccessMessage('');

      await stopSafetySession();

      if (!mountedRef.current) return;

      setIsSafetyActive(false);
      setSessionId(null);
      setSessionStartedAt(null);

      setSuccessMessage(
        'Safety session ended successfully.'
      );
    } catch (err) {
      console.error('Error stopping safety session:', err);

      if (mountedRef.current) {
        setError(
          err.message || 'Unable to stop safety session.'
        );
      }
    } finally {
      if (mountedRef.current) {
        setLoading(false);
      }
    }
  };


  const handleSafetyToggle = async () => {
    if (isSafetyActive) {
      await stopSession();
    } else {
      await startSession();
    }
  };
    const sendEmergencyAlert = async () => {
    try {
      setSosLoading(true);
      setError('');
      setSuccessMessage('');

      let currentLocation = location;

      if (!currentLocation) {
        currentLocation = await getCurrentLocation();
      }

      const alertData = {
        sessionId: sessionId || undefined,
        location: currentLocation
          ? {
              latitude: currentLocation.latitude,
              longitude: currentLocation.longitude,
            }
          : undefined,
      };

      const response = await apiService.sendEmergencyAlert(alertData);

      if (!response?.success) {
        throw new Error(
          response?.message || 'Unable to send emergency alert.'
        );
      }

      if (mountedRef.current) {
        setShowSOSConfirm(false);
        setSuccessMessage(
          'SOS alert sent successfully to your emergency contacts.'
        );
      }
    } catch (err) {
      console.error('Error sending emergency alert:', err);

      if (mountedRef.current) {
        setError(
          err.message || 'Unable to send emergency alert.'
        );
      }
    } finally {
      if (mountedRef.current) {
        setSosLoading(false);
      }
    }
  };


  const handleSOSClick = () => {
    setError('');
    setSuccessMessage('');
    setShowSOSConfirm(true);
  };


  const cancelSOS = () => {
    if (!sosLoading) {
      setShowSOSConfirm(false);
    }
  };


  const handleBack = () => {
    navigate(-1);
  };


  const formatTime = (dateValue) => {
    if (!dateValue) {
      return '--:--';
    }

    try {
      return new Date(dateValue).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return '--:--';
    }
  };


  const formatDate = (dateValue) => {
    if (!dateValue) {
      return '';
    }

    try {
      return new Date(dateValue).toLocaleDateString([], {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      });
    } catch {
      return '';
    }
  };


  const getSessionDuration = () => {
    if (!sessionStartedAt) {
      return '00:00';
    }

    const startTime = new Date(sessionStartedAt).getTime();
    const currentTime = Date.now();

    const difference = Math.max(
      0,
      currentTime - startTime
    );

    const totalSeconds = Math.floor(
      difference / 1000
    );

    const hours = Math.floor(
      totalSeconds / 3600
    );

    const minutes = Math.floor(
      (totalSeconds % 3600) / 60
    );

    const seconds = totalSeconds % 60;

    return [
      hours > 0 ? String(hours).padStart(2, '0') : '00',
      String(minutes).padStart(2, '0'),
      String(seconds).padStart(2, '0'),
    ].join(':');
  };


  useEffect(() => {
    let timer;

    if (isSafetyActive && sessionStartedAt) {
      timer = setInterval(() => {
        if (mountedRef.current) {
          setSessionStartedAt((previous) => {
            return previous;
          });
        }
      }, 1000);
    }

    return () => {
      if (timer) {
        clearInterval(timer);
      }
    };
  }, [isSafetyActive, sessionStartedAt]);


  const openTrustedContacts = () => {
    navigate('/trusted-contacts');
  };


  const openProfile = () => {
    navigate('/profile');
  };


  const openSessionHistory = () => {
    navigate('/session-history');
  };


  const openDashboard = () => {
    navigate('/dashboard');
  };


  const retryStatus = async () => {
    setError('');
    setSuccessMessage('');
    await loadSafetyStatus();
  };


  return (
    <div className="min-h-screen bg-slate-950 text-white">

      {/* Header */}

      <header className="sticky top-0 z-40 border-b border-white/10 bg-slate-950/90 backdrop-blur-xl">

        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-4 sm:px-6 lg:px-8">

          <div className="flex items-center gap-3">

            <button
              type="button"
              onClick={handleBack}
              className="rounded-xl border border-white/10 bg-white/5 p-2 transition hover:bg-white/10"
            >
              <ArrowLeft size={20} />
            </button>

            <div>
              <h1 className="text-lg font-bold tracking-tight sm:text-xl">
                Spheriva
              </h1>

              <p className="text-xs text-slate-400">
                Safety Control Center
              </p>
            </div>

          </div>


          <div className="flex items-center gap-2">

            <button
              type="button"
              onClick={openTrustedContacts}
              className="hidden rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm font-medium transition hover:bg-white/10 sm:flex sm:items-center sm:gap-2"
            >
              <Users size={17} />
              Trusted Contacts
            </button>

            <button
              type="button"
              onClick={openProfile}
              className="flex h-10 w-10 items-center justify-center rounded-full border border-white/10 bg-white/5 text-sm font-bold"
            >
              {user?.name?.charAt(0)?.toUpperCase() || 'U'}
            </button>

          </div>

        </div>

      </header>


      {/* Main */}

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">

        {/* Error message */}

        {error && (
          <div className="mb-5 flex items-start gap-3 rounded-2xl border border-red-500/20 bg-red-500/10 p-4">

            <AlertTriangle
              size={20}
              className="mt-0.5 shrink-0"
            />

            <div className="flex-1">
              <p className="text-sm font-medium text-red-200">
                {error}
              </p>

              <button
                type="button"
                onClick={retryStatus}
                className="mt-2 inline-flex items-center gap-2 text-xs font-semibold text-red-300 hover:text-red-200"
              >
                <RefreshCw size={14} />
                Try again
              </button>
            </div>

          </div>
        )}


        {/* Success message */}

        {successMessage && (
          <div className="mb-5 flex items-start gap-3 rounded-2xl border border-emerald-500/20 bg-emerald-500/10 p-4">

            <CheckCircle2
              size={20}
              className="mt-0.5 shrink-0"
            />

            <p className="text-sm font-medium text-emerald-200">
              {successMessage}
            </p>

          </div>
        )}


        {/* Welcome section */}

        <section className="mb-6">

          <div className="rounded-3xl border border-white/10 bg-gradient-to-br from-slate-900 via-slate-900 to-slate-800 p-5 shadow-xl sm:p-7">

            <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">

              <div>

                <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-medium text-slate-300">
                  <Activity size={14} />
                  Personal Safety System
                </div>

                <h2 className="text-2xl font-bold sm:text-3xl">
                  Stay safe,{' '}
                  <span className="text-slate-300">
                    {user?.name?.split(' ')[0] || 'User'}
                  </span>
                </h2>

                <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-400">
                  Keep your safety session active to share your
                  location with your trusted contacts when needed.
                </p>

              </div>


              <div
                className={`flex w-fit items-center gap-3 rounded-2xl border px-4 py-3 ${
                  isSafetyActive
                    ? 'border-emerald-500/30 bg-emerald-500/10'
                    : 'border-white/10 bg-white/5'
                }`}
              >

                <div
                  className={`h-3 w-3 rounded-full ${
                    isSafetyActive
                      ? 'bg-emerald-400'
                      : 'bg-slate-500'
                  }`}
                />

                <div>

                  <p className="text-xs text-slate-400">
                    Safety Status
                  </p>

                  <p className="text-sm font-semibold">
                    {isSafetyActive
                      ? 'Session Active'
                      : 'Session Inactive'}
                  </p>

                </div>

              </div>

            </div>

          </div>

        </section>
                {/* Safety Session Control */}

        <section className="mb-6">

          <div className="grid gap-5 lg:grid-cols-3">

            {/* Main Safety Card */}

            <div className="lg:col-span-2">

              <div className="h-full rounded-3xl border border-white/10 bg-slate-900 p-5 shadow-xl sm:p-6">

                <div className="flex items-start justify-between gap-4">

                  <div className="flex items-start gap-4">

                    <div
                      className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl ${
                        isSafetyActive
                          ? 'bg-emerald-500/15 text-emerald-400'
                          : 'bg-slate-800 text-slate-300'
                      }`}
                    >
                      <ShieldCheck size={28} />
                    </div>

                    <div>

                      <p className="text-sm font-semibold text-slate-200">
                        Safety Session
                      </p>

                      <p className="mt-1 text-xs leading-5 text-slate-400">
                        {isSafetyActive
                          ? 'Your safety session is currently active.'
                          : 'Start a session when you want your safety tracking to begin.'}
                      </p>

                    </div>

                  </div>


                  <div
                    className={`rounded-full px-3 py-1 text-xs font-semibold ${
                      isSafetyActive
                        ? 'bg-emerald-500/10 text-emerald-300'
                        : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {isSafetyActive ? 'ACTIVE' : 'INACTIVE'}
                  </div>

                </div>


                {/* Session information */}

                {isSafetyActive && (
                  <div className="mt-6 grid gap-3 sm:grid-cols-3">

                    <div className="rounded-2xl border border-white/5 bg-slate-800/60 p-4">

                      <div className="mb-2 flex items-center gap-2 text-slate-400">
                        <Clock3 size={15} />
                        <span className="text-xs">
                          Started
                        </span>
                      </div>

                      <p className="text-sm font-semibold text-white">
                        {formatTime(sessionStartedAt)}
                      </p>

                      <p className="mt-1 text-xs text-slate-500">
                        {formatDate(sessionStartedAt)}
                      </p>

                    </div>


                    <div className="rounded-2xl border border-white/5 bg-slate-800/60 p-4">

                      <div className="mb-2 flex items-center gap-2 text-slate-400">
                        <Activity size={15} />
                        <span className="text-xs">
                          Duration
                        </span>
                      </div>

                      <p className="text-sm font-semibold text-white">
                        {getSessionDuration()}
                      </p>

                      <p className="mt-1 text-xs text-slate-500">
                        Session time
                      </p>

                    </div>


                    <div className="rounded-2xl border border-white/5 bg-slate-800/60 p-4">

                      <div className="mb-2 flex items-center gap-2 text-slate-400">
                        <MapPin size={15} />
                        <span className="text-xs">
                          Location
                        </span>
                      </div>

                      <p className="text-sm font-semibold text-white">
                        {location ? 'Available' : 'Waiting'}
                      </p>

                      <p className="mt-1 text-xs text-slate-500">
                        {location
                          ? `${location.latitude.toFixed(4)}, ${location.longitude.toFixed(4)}`
                          : 'Location not available'}
                      </p>

                    </div>

                  </div>
                )}


                {/* Safety button */}

                <div className="mt-6">

                  <button
                    type="button"
                    onClick={handleSafetyToggle}
                    disabled={loading}
                    className={`flex w-full items-center justify-center gap-3 rounded-2xl px-5 py-4 text-sm font-bold transition disabled:cursor-not-allowed disabled:opacity-60 ${
                      isSafetyActive
                        ? 'border border-red-500/30 bg-red-500/10 text-red-300 hover:bg-red-500/20'
                        : 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                    }`}
                  >

                    {loading ? (
                      <>
                        <RefreshCw
                          size={18}
                          className="animate-spin"
                        />

                        Processing...
                      </>
                    ) : isSafetyActive ? (
                      <>
                        <ShieldCheck size={19} />

                        End Safety Session
                      </>
                    ) : (
                      <>
                        <ShieldCheck size={19} />

                        Start Safety Session
                      </>
                    )}

                  </button>

                </div>


                {/* Session note */}

                <div className="mt-4 flex items-start gap-3 rounded-2xl border border-white/5 bg-slate-800/40 p-4">

                  <LockKeyhole
                    size={17}
                    className="mt-0.5 shrink-0 text-slate-400"
                  />

                  <p className="text-xs leading-5 text-slate-400">
                    Your location is used only for safety features
                    during an active session. You can stop the session
                    at any time.
                  </p>

                </div>

              </div>

            </div>


            {/* SOS Card */}

            <div>

              <div className="h-full rounded-3xl border border-red-500/20 bg-gradient-to-br from-red-950/50 to-slate-900 p-5 shadow-xl sm:p-6">

                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-red-500/10 text-red-400">
                  <Siren size={25} />
                </div>

                <h3 className="mt-5 text-lg font-bold">
                  Emergency SOS
                </h3>

                <p className="mt-2 text-xs leading-5 text-slate-400">
                  Send an emergency alert to your trusted contacts
                  with your current location.
                </p>


                <button
                  type="button"
                  onClick={handleSOSClick}
                  disabled={sosLoading}
                  className="mt-6 flex w-full items-center justify-center gap-2 rounded-2xl bg-red-500 px-5 py-4 text-sm font-bold text-white transition hover:bg-red-400 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <Siren size={18} />
                  Send SOS Alert
                </button>


                <div className="mt-4 flex items-center gap-2 text-xs text-slate-500">
                  <LockKeyhole size={13} />
                  Emergency contacts will be notified
                </div>

              </div>

            </div>

          </div>

        </section>


        {/* Quick Actions */}

        <section className="mb-6">

          <div className="mb-4 flex items-center justify-between">

            <div>
              <h2 className="text-lg font-bold">
                Quick Actions
              </h2>

              <p className="mt-1 text-xs text-slate-500">
                Access important safety features quickly.
              </p>
            </div>

          </div>


          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">

            <button
              type="button"
              onClick={openTrustedContacts}
              className="group rounded-2xl border border-white/10 bg-slate-900 p-4 text-left transition hover:-translate-y-0.5 hover:border-white/20 hover:bg-slate-800"
            >

              <div className="flex items-center justify-between">

                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-500/10 text-blue-400">
                  <Users size={19} />
                </div>

                <ChevronRight
                  size={17}
                  className="text-slate-600 transition group-hover:translate-x-1 group-hover:text-slate-300"
                />

              </div>

              <p className="mt-4 text-sm font-semibold">
                Trusted Contacts
              </p>

              <p className="mt-1 text-xs text-slate-500">
                Manage your emergency circle
              </p>

            </button>


            <button
              type="button"
              onClick={openSessionHistory}
              className="group rounded-2xl border border-white/10 bg-slate-900 p-4 text-left transition hover:-translate-y-0.5 hover:border-white/20 hover:bg-slate-800"
            >

              <div className="flex items-center justify-between">

                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-purple-500/10 text-purple-400">
                  <Clock3 size={19} />
                </div>

                <ChevronRight
                  size={17}
                  className="text-slate-600 transition group-hover:translate-x-1 group-hover:text-slate-300"
                />

              </div>

              <p className="mt-4 text-sm font-semibold">
                Session History
              </p>

              <p className="mt-1 text-xs text-slate-500">
                View previous safety sessions
              </p>

            </button>


            <button
              type="button"
              onClick={openDashboard}
              className="group rounded-2xl border border-white/10 bg-slate-900 p-4 text-left transition hover:-translate-y-0.5 hover:border-white/20 hover:bg-slate-800"
            >

              <div className="flex items-center justify-between">

                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-500/10 text-cyan-400">
                  <Navigation size={19} />
                </div>

                <ChevronRight
                  size={17}
                  className="text-slate-600 transition group-hover:translate-x-1 group-hover:text-slate-300"
                />

              </div>

              <p className="mt-4 text-sm font-semibold">
                Safety Dashboard
              </p>

              <p className="mt-1 text-xs text-slate-500">
                Open your safety dashboard
              </p>

            </button>


            <button
              type="button"
              onClick={openProfile}
              className="group rounded-2xl border border-white/10 bg-slate-900 p-4 text-left transition hover:-translate-y-0.5 hover:border-white/20 hover:bg-slate-800"
            >

              <div className="flex items-center justify-between">

                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/10 text-amber-400">
                  <Phone size={19} />
                </div>

                <ChevronRight
                  size={17}
                  className="text-slate-600 transition group-hover:translate-x-1 group-hover:text-slate-300"
                />

              </div>

              <p className="mt-4 text-sm font-semibold">
                Profile
              </p>

              <p className="mt-1 text-xs text-slate-500">
                Manage your account
              </p>

            </button>

          </div>

        </section>
                {/* Location Status */}

        <section className="mb-6">

          <div className="rounded-3xl border border-white/10 bg-slate-900 p-5 sm:p-6">

            <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">

              <div className="flex items-start gap-4">

                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-cyan-500/10 text-cyan-400">
                  <MapPin size={23} />
                </div>

                <div>

                  <h3 className="text-sm font-bold">
                    Current Location
                  </h3>

                  <p className="mt-1 text-xs leading-5 text-slate-500">
                    Your latest available location for safety tracking.
                  </p>

                </div>

              </div>


              <button
                type="button"
                onClick={getCurrentLocation}
                disabled={locationLoading}
                className="flex items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/5 px-4 py-2.5 text-xs font-semibold text-slate-200 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-50"
              >

                {locationLoading ? (
                  <>
                    <RefreshCw
                      size={15}
                      className="animate-spin"
                    />

                    Getting location...
                  </>
                ) : (
                  <>
                    <Navigation size={15} />

                    Refresh Location
                  </>
                )}

              </button>

            </div>


            {location ? (

              <div className="mt-5 grid gap-3 sm:grid-cols-2">

                <div className="rounded-2xl border border-white/5 bg-slate-800/50 p-4">

                  <p className="text-xs text-slate-500">
                    Latitude
                  </p>

                  <p className="mt-1 font-mono text-sm text-slate-200">
                    {location.latitude.toFixed(6)}
                  </p>

                </div>


                <div className="rounded-2xl border border-white/5 bg-slate-800/50 p-4">

                  <p className="text-xs text-slate-500">
                    Longitude
                  </p>

                  <p className="mt-1 font-mono text-sm text-slate-200">
                    {location.longitude.toFixed(6)}
                  </p>

                </div>

              </div>

            ) : (

              <div className="mt-5 rounded-2xl border border-dashed border-white/10 bg-slate-800/30 p-5 text-center">

                <MapPin
                  size={22}
                  className="mx-auto text-slate-600"
                />

                <p className="mt-2 text-xs text-slate-500">
                  Current location is not available.
                </p>

              </div>

            )}

          </div>

        </section>


        {/* Trusted Contacts */}

        <section className="mb-6">

          <div className="rounded-3xl border border-white/10 bg-slate-900 p-5 sm:p-6">

            <div className="flex items-center justify-between gap-4">

              <div>

                <div className="flex items-center gap-2">

                  <Users
                    size={18}
                    className="text-blue-400"
                  />

                  <h3 className="text-sm font-bold">
                    Trusted Contacts
                  </h3>

                </div>

                <p className="mt-1 text-xs text-slate-500">
                  People who can receive your emergency alerts.
                </p>

              </div>


              <button
                type="button"
                onClick={openTrustedContacts}
                className="text-xs font-semibold text-blue-400 transition hover:text-blue-300"
              >
                Manage
              </button>

            </div>


            {trustedContacts.length > 0 ? (

              <div className="mt-5 grid gap-3 sm:grid-cols-2">

                {trustedContacts.slice(0, 4).map((contact) => (

                  <div
                    key={contact._id || contact.id}
                    className="flex items-center gap-3 rounded-2xl border border-white/5 bg-slate-800/50 p-4"
                  >

                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-blue-500/10 text-sm font-bold text-blue-300">

                      {(
                        contact.name ||
                        contact.contactName ||
                        'C'
                      )
                        .charAt(0)
                        .toUpperCase()}

                    </div>


                    <div className="min-w-0 flex-1">

                      <p className="truncate text-sm font-semibold text-slate-200">
                        {contact.name ||
                          contact.contactName ||
                          'Trusted Contact'}
                      </p>

                      <p className="mt-1 truncate text-xs text-slate-500">
                        {contact.phone ||
                          contact.phoneNumber ||
                          contact.email ||
                          'Contact information available'}
                      </p>

                    </div>


                    <CheckCircle2
                      size={17}
                      className="shrink-0 text-emerald-400"
                    />

                  </div>

                ))}

              </div>

            ) : (

              <div className="mt-5 rounded-2xl border border-dashed border-white/10 bg-slate-800/30 p-6 text-center">

                <Users
                  size={24}
                  className="mx-auto text-slate-600"
                />

                <p className="mt-2 text-xs font-medium text-slate-400">
                  No trusted contacts added yet.
                </p>

                <button
                  type="button"
                  onClick={openTrustedContacts}
                  className="mt-3 text-xs font-semibold text-blue-400 hover:text-blue-300"
                >
                  Add Trusted Contact
                </button>

              </div>

            )}

          </div>

        </section>


        {/* Safety Information */}

        <section className="mb-6">

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">

            <div className="rounded-2xl border border-white/10 bg-slate-900 p-5">

              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-400">
                <ShieldCheck size={19} />
              </div>

              <h4 className="mt-4 text-sm font-semibold">
                Safety Tracking
              </h4>

              <p className="mt-1 text-xs leading-5 text-slate-500">
                Keep your safety session active while travelling
                or during situations where you need extra security.
              </p>

            </div>


            <div className="rounded-2xl border border-white/10 bg-slate-900 p-5">

              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-red-500/10 text-red-400">
                <Siren size={19} />
              </div>

              <h4 className="mt-4 text-sm font-semibold">
                Emergency SOS
              </h4>

              <p className="mt-1 text-xs leading-5 text-slate-500">
                Send an emergency alert quickly when you are
                in a situation that requires immediate help.
              </p>

            </div>


            <div className="rounded-2xl border border-white/10 bg-slate-900 p-5">

              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-500/10 text-blue-400">
                <Users size={19} />
              </div>

              <h4 className="mt-4 text-sm font-semibold">
                Trusted Circle
              </h4>

              <p className="mt-1 text-xs leading-5 text-slate-500">
                Your selected contacts can be notified when
                an emergency alert is triggered.
              </p>

            </div>

          </div>

        </section>


        {/* SOS Confirmation Modal */}

        {showSOSConfirm && (

          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">

            <div className="w-full max-w-md rounded-3xl border border-red-500/20 bg-slate-900 p-6 shadow-2xl">

              <div className="flex items-start gap-4">

                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-red-500/10 text-red-400">
                  <Siren size={24} />
                </div>

                <div>

                  <h3 className="text-lg font-bold">
                    Send Emergency SOS?
                  </h3>

                  <p className="mt-2 text-xs leading-5 text-slate-400">
                    This will send an emergency alert to your
                    trusted contacts. Your available location
                    will also be included.
                  </p>

                </div>

              </div>


              <div className="mt-6 rounded-2xl border border-red-500/10 bg-red-500/5 p-4">

                <div className="flex items-start gap-3">

                  <AlertTriangle
                    size={17}
                    className="mt-0.5 shrink-0 text-red-400"
                  />

                  <p className="text-xs leading-5 text-red-200/80">
                    Only confirm this if you genuinely need
                    emergency assistance.
                  </p>

                </div>

              </div>


              <div className="mt-6 grid grid-cols-2 gap-3">

                <button
                  type="button"
                  onClick={cancelSOS}
                  disabled={sosLoading}
                  className="rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm font-semibold text-slate-300 transition hover:bg-white/10 disabled:opacity-50"
                >
                  Cancel
                </button>


                <button
                  type="button"
                  onClick={sendEmergencyAlert}
                  disabled={sosLoading}
                  className="flex items-center justify-center gap-2 rounded-2xl bg-red-500 px-4 py-3 text-sm font-bold text-white transition hover:bg-red-400 disabled:cursor-not-allowed disabled:opacity-60"
                >

                  {sosLoading ? (
                    <>
                      <RefreshCw
                        size={16}
                        className="animate-spin"
                      />

                      Sending...
                    </>
                  ) : (
                    <>
                      <Siren size={16} />

                      Confirm SOS
                    </>
                  )}

                </button>

              </div>

            </div>

          </div>

        )}
                {/* Footer */}

        <footer className="border-t border-white/10 py-6 text-center">

          <div className="flex items-center justify-center gap-2 text-xs text-slate-500">

            <ShieldCheck size={14} />

            <span>
              Spheriva — Your Safety, Your Control.
            </span>

          </div>

          <p className="mt-2 text-[11px] text-slate-600">
            Stay connected. Stay protected.
          </p>

        </footer>

      </main>

    </div>
  );
};

export default HomeScreen;