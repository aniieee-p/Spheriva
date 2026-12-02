
/**
 * Home Screen — Safety Control Center
 *
 * Module 1: Safety session lifecycle and tracking.
 * Emergency SOS: Sends alert with optional current location.
 */

import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { Geolocation } from '@capacitor/geolocation';
import apiService from '../services/api.service';

import {
  startSafetySession,
  stopSafetySession,
  getSafetySessionStatus,
} from '../services/trackingService';

import {
  ShieldCheck,
  Siren,
  AlertTriangle,
  CheckCircle2,
  Users,
  UserRound,
  RefreshCw,
  Activity,
} from 'lucide-react';

const HomeScreen = () => {
  const navigate = useNavigate();
  const { user, logout } = useAuth();

  // ── Session state ────────────────────────────────────────────────────────
  const [sessionActive, setSessionActive] = useState(false);
  const [cleanupPending, setCleanupPending] = useState(false);
  const [locationSyncPending, setLocationSyncPending] = useState(false);
  const [sessionId, setSessionId] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [permissionWarning, setPermissionWarning] = useState(null);
  const [successMessage, setSuccessMessage] = useState(null);
  const [sosLoading, setSosLoading] = useState(false);

  // ── Emergency SOS ────────────────────────────────────────────────────────
  const sendEmergencyAlert = async () => {
    if (sosLoading) return;

    if (
      !window.confirm(
        'Send an emergency SOS alert to your trusted contacts?'
      )
    ) {
      return;
    }

    setSosLoading(true);
    setError(null);
    setSuccessMessage(null);

    let currentLocation;

    try {
      // Location is optional. Never block SOS because of location permission.
      try {
        const permission = await Geolocation.checkPermissions();

        if (
          permission.location === 'granted' ||
          permission.coarseLocation === 'granted'
        ) {
          const position = await Geolocation.getCurrentPosition({
            enableHighAccuracy: false,
            timeout: 5000,
            maximumAge: 30000,
          });

          currentLocation = {
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
          };
        }
      } catch (locationError) {
        console.warn('SOS location unavailable:', locationError);
      }

      const alertData = {
        sessionId: sessionId || undefined,
        location: currentLocation,
      };

      const response = await apiService.sendEmergencyAlert(alertData);

      if (!response?.success) {
        throw new Error(
          response?.message || 'Unable to send emergency alert.'
        );
      }

      setSuccessMessage(
        currentLocation
          ? 'SOS alert sent successfully with your location.'
          : 'SOS alert sent, but current location could not be attached.'
      );
    } catch (err) {
      console.error('Error sending emergency alert:', err);
      setError(err.message || 'Unable to send emergency alert.');
    } finally {
      setSosLoading(false);
    }
  };

  // ── Check session status on mount and visibility change ──────────────────
  useEffect(() => {
    const checkSessionStatus = () => {
      const status = getSafetySessionStatus();
      const isActive = status.sessionState === 'active';

      setLocationSyncPending(status.locationSyncPending);

      const needsCleanup =
        status.backendCleanupPending ||
        status.watcherCleanupPending ||
        status.sessionState === 'backend_end_pending' ||
        status.sessionState === 'failed_watcher_stuck' ||
        status.sessionState === 'backend_create_unknown' ||
        status.sessionState === 'watcher_reconciliation_pending';

      setSessionActive(isActive);
      setCleanupPending(needsCleanup);

      if (status.recoveryReason === 'backend_session_id_unknown') {
        setError(
          'A previous create request may have made a server session, but its ID is unavailable. The backend currently cannot look up that session.'
        );
      } else if (
        status.recoveryReason === 'active_session_already_exists'
      ) {
        setError(
          'An active safety session already exists for this account, possibly on another device. This device will not adopt or end it.'
        );
      } else if (status.recoveryReason === 'watcher_id_unavailable') {
        setError(
          'A previous native watcher may still exist, but the plugin cannot discover its ID. New sessions are blocked.'
        );
      } else if (status.recoveryReason === 'watcher_removal_failed') {
        setError(
          'Removing the previous native watcher failed. Retry cleanup before starting another session.'
        );
      } else if (status.recoveryReason === 'tracking_state_read_failed') {
        setError(
          'Saved tracking state could not be read. A new session is blocked until recovery succeeds.'
        );
      } else if (!needsCleanup) {
        setError(null);
      }

      if (isActive) {
        setSessionId(status.activeSessionId);
      } else if (needsCleanup) {
        setSessionId(status.activeSessionId);
      } else {
        setSessionId(null);
      }
    };

    checkSessionStatus();

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        checkSessionStatus();
      }
    };

    const handleLocationSyncState = (event) => {
      setLocationSyncPending(event.detail?.pending === true);
    };

    const handleBackgroundPermissionReturn = (event) => {
      const { readyToStart, note } = event.detail || {};

      if (readyToStart) {
        setError(null);
        setPermissionWarning(note);
      } else {
        setPermissionWarning(null);
        setError(
          note ||
            'Background location is still required. Enable it in Android settings, then try again.'
        );
      }
    };

    document.addEventListener(
      'visibilitychange',
      handleVisibilityChange
    );

    window.addEventListener(
      'spheriva:location-sync-state',
      handleLocationSyncState
    );

    window.addEventListener(
      'spheriva:background-permission-return',
      handleBackgroundPermissionReturn
    );

    return () => {
      document.removeEventListener(
        'visibilitychange',
        handleVisibilityChange
      );

      window.removeEventListener(
        'spheriva:location-sync-state',
        handleLocationSyncState
      );

      window.removeEventListener(
        'spheriva:background-permission-return',
        handleBackgroundPermissionReturn
      );
    };
  }, []);

  // ── Logout ───────────────────────────────────────────────────────────────
  const handleLogout = async () => {
    const result = await logout();

    if (!result?.success) {
      setError(
        result?.message ||
          'Tracking cleanup failed. Please retry before logging out.'
      );
      return;
    }

    navigate('/login');
  };

  // ── Start safety session ─────────────────────────────────────────────────
  const handleStartSession = async () => {
    setLoading(true);
    setError(null);
    setPermissionWarning(null);
    setSuccessMessage(null);

    try {
      const result = await startSafetySession({
        userId: user?.id || user?._id,
        backgroundMessage: `${
          user?.name || 'User'
        } is being tracked for safety`,
        backgroundTitle: 'Spheriva Safety Session Active',
        distanceFilter: 10,
      });

      if (result.success) {
        setSessionActive(true);
        setCleanupPending(false);
        setSessionId(result.sessionId);
        setPermissionWarning(result.notificationWarning || null);
        setSuccessMessage('Safety session started successfully!');

        setTimeout(() => setSuccessMessage(null), 3000);
      } else {
        setSessionActive(false);

        const needsCleanup =
          result.cleanupPending === true ||
          result.backendCleanupPending === true ||
          result.watcherCleanupPending === true;

        setCleanupPending(needsCleanup);
        setSessionId(result.sessionId || null);

        let errorMsg = 'Failed to start safety session';

        if (result.reason === 'invalid_options') {
          errorMsg =
            'Invalid session options: ' + result.errors.join(', ');
        } else if (
          result.reason === 'location_permission_denied'
        ) {
          errorMsg =
            'Location permission is required. Please enable it in Settings.';
        } else if (
          result.reason === 'background_location_permission_required'
        ) {
          errorMsg =
            result.note ||
            'Allow location access all the time in Android settings, then return and try again.';
        } else if (
          result.reason === 'background_permission_check_failed'
        ) {
          errorMsg =
            result.note ||
            'Could not verify background location permission. Please try again.';
        } else if (result.reason === 'stuck_watcher_exists') {
          errorMsg =
            result.note ||
            'Previous session cleanup required. Please retry cleanup.';
        } else if (result.reason === 'invalid_state') {
          errorMsg =
            result.note ||
            `Cannot start session in current state: ${result.currentState}`;
        } else if (
          result.reason === 'backend_create_result_unknown' ||
          result.reason === 'backend_session_id_unknown'
        ) {
          errorMsg =
            'The server may have created a session but its ID was not received. Another session is blocked until the backend can look it up.';
        } else if (
          result.reason === 'watcher_id_unavailable'
        ) {
          errorMsg =
            'A previous watcher may still be running, but its ID was not saved and the plugin cannot list watchers. Do not start another session.';
        } else if (result.watcherCleanupPending) {
          errorMsg =
            'Native watcher cleanup is pending. Retry cleanup before starting or logging out.';
        } else if (result.backendCleanupPending) {
          errorMsg =
            'The session could not start and backend cleanup is pending. Retry cleanup before starting again.';
        } else {
          errorMsg = result.note || result.reason || errorMsg;
        }

        setError(errorMsg);
      }
    } catch (err) {
      console.error('Error starting session:', err);

      const status = getSafetySessionStatus();

      const needsCleanup =
        status.backendCleanupPending ||
        status.watcherCleanupPending ||
        status.sessionState === 'backend_create_unknown' ||
        status.sessionState === 'watcher_reconciliation_pending' ||
        status.sessionState === 'failed_watcher_stuck';

      setSessionActive(status.sessionState === 'active');
      setCleanupPending(needsCleanup);
      setSessionId(needsCleanup ? status.activeSessionId : null);
      setError('Unexpected error: ' + err.message);
    } finally {
      setLoading(false);
    }
  };

  // ── Stop safety session ──────────────────────────────────────────────────
  const handleStopSession = async () => {
    setLoading(true);
    setError(null);
    setSuccessMessage(null);

    try {
      const result = await stopSafetySession();

      if (result.success) {
        setSessionActive(false);
        setCleanupPending(false);
        setSessionId(null);
        setLocationSyncPending(
          result.locationSyncPending === true
        );

        setSuccessMessage(
          result.locationSyncPending
            ? 'Safety session ended, but the latest location could not be synced.'
            : 'Safety session stopped successfully!'
        );

        setTimeout(() => setSuccessMessage(null), 3000);
      } else {
        setSessionActive(false);

        const needsCleanup =
          result.cleanupPending === true ||
          result.backendCleanupPending === true ||
          result.watcherCleanupPending === true ||
          result.reason === 'watcher_removal_failed';

        setCleanupPending(needsCleanup);

        setSessionId(
          needsCleanup
            ? result.sessionId ||
                result.stoppedSessionId ||
                sessionId
            : null
        );

        if (result.locationSyncPending !== undefined) {
          setLocationSyncPending(result.locationSyncPending);
        }

        let errorMsg = 'Failed to stop safety session';

        if (result.reason === 'invalid_state') {
          errorMsg = `Cannot stop session in current state: ${result.currentState}`;
        } else if (
          result.reason === 'watcher_removal_failed'
        ) {
          errorMsg =
            'Tracking is still running because the watcher could not be removed. Retry cleanup before logging out.';
        } else if (
          result.reason === 'watcher_id_unavailable'
        ) {
          errorMsg =
            'A previous native watcher may remain, but the plugin cannot discover its ID. New sessions remain blocked.';
        } else if (
          result.reason === 'backend_session_id_unknown'
        ) {
          errorMsg =
            'The server may have created a session but the client did not receive its ID. Backend recovery is required before another session can start.';
        } else if (result.watcherCleanupPending) {
          errorMsg =
            'Native watcher cleanup is still pending. Retry cleanup before starting another session.';
        } else if (result.backendCleanupPending) {
          errorMsg =
            'Tracking stopped, but backend session cleanup is pending. Retry to confirm the session has ended.';
        } else {
          errorMsg = result.note || result.reason || errorMsg;
        }

        setError(errorMsg);
      }
    } catch (err) {
      console.error('Error stopping session:', err);

      const status = getSafetySessionStatus();

      const needsCleanup =
        status.backendCleanupPending ||
        status.watcherCleanupPending ||
        status.sessionState === 'backend_create_unknown' ||
        status.sessionState === 'watcher_reconciliation_pending' ||
        status.sessionState === 'failed_watcher_stuck';

      setSessionActive(status.sessionState === 'active');
      setCleanupPending(needsCleanup);
      setSessionId(needsCleanup ? status.activeSessionId : null);
      setError('Unexpected error: ' + err.message);
    } finally {
      setLoading(false);
    }
  };

  // ── Derived display values ───────────────────────────────────────────────
  const sessionStatusLabel = cleanupPending
    ? 'Cleanup Pending'
    : sessionActive
      ? 'Tracking Active'
      : 'Session Inactive';

  const sessionStatusClass = cleanupPending
    ? 'bg-amber-100 text-amber-800'
    : sessionActive
      ? 'bg-teal-100 text-teal-800'
      : 'bg-slate-100 text-slate-600';

  // ── Safety Control Center UI ─────────────────────────────────────────────
  return (
    <div className="min-h-screen bg-[#F5F7FA] text-slate-900">

      {/* Header */}
      <header className="bg-[#0B1423] text-white">
        <div className="max-w-6xl mx-auto px-5 sm:px-8 py-5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => navigate('/home')}
              className="inline-flex items-center gap-1.5 text-sm text-slate-300 hover:text-white transition"
            >
              <svg
                className="w-4 h-4"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M15 19l-7-7 7-7"
                />
              </svg>
              Dashboard
            </button>

            <div className="hidden sm:flex items-center gap-2">
              <ShieldCheck size={22} className="text-teal-400" />
              <span className="font-extrabold tracking-widest text-base">
                SPHERIVA
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={handleLogout}
            className="text-sm text-slate-300 hover:text-white font-medium transition"
          >
            Logout
          </button>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-5 sm:px-8 py-8 space-y-6">

        {/* Page intro */}
        <section>
          <p className="flex items-center gap-2 text-teal-700 font-bold text-xs uppercase tracking-[0.18em]">
            <ShieldCheck size={15} />
            Personal Safety
          </p>

          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight mt-2">
            Safety Control Center
          </h1>

          <p className="text-slate-500 text-sm sm:text-base mt-2 max-w-2xl">
            Welcome back,{' '}
            <span className="font-semibold text-slate-700">
              {user?.name || 'User'}
            </span>.
            Manage your safety session and emergency contacts below.
          </p>
        </section>

        {/* Error feedback */}
        {error && (
          <div
            role="alert"
            className="rounded-2xl bg-red-50 border border-red-200 p-5 flex items-start gap-3 text-red-900"
          >
            <AlertTriangle size={21} className="shrink-0 mt-0.5" />
            <div>
              <p className="font-bold text-sm">
                Action Needs Attention
              </p>
              <p className="text-sm mt-1 leading-relaxed">
                {error}
              </p>
            </div>
          </div>
        )}

        {/* Success feedback */}
        {successMessage && (
          <div
            role="status"
            className="rounded-2xl bg-teal-50 border border-teal-200 p-5 flex items-start gap-3 text-teal-900"
          >
            <CheckCircle2 size={21} className="shrink-0 mt-0.5" />
            <p className="text-sm font-medium leading-relaxed">
              {successMessage}
            </p>
          </div>
        )}

        {/* Permission warning */}
        {permissionWarning && (
          <div
            role="status"
            className="rounded-2xl bg-amber-50 border border-amber-200 p-5 flex items-start gap-3 text-amber-900"
          >
            <AlertTriangle size={21} className="shrink-0 mt-0.5" />
            <p className="text-sm leading-relaxed">
              {permissionWarning}
            </p>
          </div>
        )}

        {/* Main cards */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">

          {/* Safety Session card */}
          <section className="bg-white border border-slate-200 rounded-3xl shadow-sm overflow-hidden">
            <div className="p-6 sm:p-8">

              <div className="flex items-start justify-between gap-3 mb-6">
                <div className="w-14 h-14 bg-teal-50 rounded-2xl text-teal-700 flex items-center justify-center">
                  <Activity size={28} />
                </div>

                <span
                  className={`text-xs font-bold px-3 py-2 rounded-full ${sessionStatusClass}`}
                >
                  {sessionStatusLabel}
                </span>
              </div>

              <h2 className="text-xl font-extrabold text-slate-900">
                Safety Session
              </h2>

              <p className="text-sm text-slate-500 mt-1 mb-6">
                Start a session to begin location tracking and enable emergency features.
              </p>

              {/* Session ID */}
              {sessionId && (sessionActive || cleanupPending) && (
                <div className="mb-5 flex items-center gap-2 rounded-xl bg-slate-50 border border-slate-200 px-4 py-3">
                  <div
                    className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                      sessionActive
                        ? 'bg-teal-500 animate-pulse'
                        : 'bg-amber-500'
                    }`}
                  />

                  <p className="text-xs text-slate-600 font-mono truncate">
                    {sessionId.substring(0, 24)}…
                  </p>
                </div>
              )}

              {/* Location sync notice */}
              {locationSyncPending && (
                <div
                  role="status"
                  className="mb-5 rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 text-amber-800 text-sm"
                >
                  {sessionActive
                    ? 'A location update could not sync. Tracking will continue and retry with a newer update.'
                    : 'The latest location could not sync before tracking stopped.'}
                </div>
              )}

              {/* Start / Stop / Retry */}
              {!sessionActive && !cleanupPending ? (
                <button
                  type="button"
                  onClick={handleStartSession}
                  disabled={loading}
                  className="w-full rounded-2xl bg-teal-700 hover:bg-teal-800 disabled:bg-slate-400 disabled:cursor-not-allowed text-white py-4 font-bold text-sm transition flex items-center justify-center gap-2 shadow-sm"
                >
                  {loading ? (
                    <>
                      <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      Starting Session…
                    </>
                  ) : (
                    <>
                      <Activity size={19} />
                      Start Safety Session
                    </>
                  )}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleStopSession}
                  disabled={loading}
                  className="w-full rounded-2xl bg-red-600 hover:bg-red-700 disabled:bg-slate-400 disabled:cursor-not-allowed text-white py-4 font-bold text-sm transition flex items-center justify-center gap-2 shadow-sm"
                >
                  {loading ? (
                    <>
                      <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      {cleanupPending
                        ? 'Retrying Cleanup…'
                        : 'Stopping Session…'}
                    </>
                  ) : (
                    <>
                      <RefreshCw size={19} />
                      {cleanupPending
                        ? 'Retry Session Cleanup'
                        : 'Stop Safety Session'}
                    </>
                  )}
                </button>
              )}
            </div>
          </section>

          {/* Right column */}
          <div className="space-y-6">

            {/* Emergency SOS card */}
            <section className="bg-white border border-slate-200 rounded-3xl shadow-sm p-6 sm:p-8">
              <div className="w-14 h-14 bg-red-50 rounded-2xl text-red-600 flex items-center justify-center mb-5">
                <Siren size={28} />
              </div>

              <h2 className="text-xl font-extrabold text-slate-900">
                Emergency SOS
              </h2>

              <p className="text-sm text-slate-500 mt-1 mb-6">
                Send an emergency alert to your trusted contacts.
              </p>

              <button
                type="button"
                onClick={sendEmergencyAlert}
                disabled={sosLoading}
                className="w-full rounded-2xl bg-red-600 hover:bg-red-700 disabled:bg-red-400 disabled:cursor-not-allowed text-white py-4 font-bold text-sm transition flex items-center justify-center gap-2 shadow-sm"
              >
                <Siren size={19} />
                {sosLoading ? 'Sending SOS...' : 'Emergency SOS'}
              </button>
            </section>

            {/* Quick actions */}
            <section className="bg-white border border-slate-200 rounded-3xl shadow-sm p-6 sm:p-8">
              <h2 className="text-lg font-extrabold text-slate-900 mb-5">
                Quick Actions
              </h2>

              <div className="space-y-3">
                <button
                  type="button"
                  onClick={() => navigate('/contacts')}
                  className="w-full flex items-center gap-4 rounded-2xl border border-slate-200 bg-slate-50 hover:border-teal-300 hover:bg-teal-50/40 px-5 py-4 transition"
                >
                  <div className="w-10 h-10 rounded-xl bg-teal-100 text-teal-700 flex items-center justify-center shrink-0">
                    <Users size={20} />
                  </div>

                  <div className="text-left">
                    <p className="text-sm font-bold text-slate-800">
                      Trusted Contacts
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Manage your safety network
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => navigate('/profile')}
                  className="w-full flex items-center gap-4 rounded-2xl border border-slate-200 bg-slate-50 hover:border-teal-300 hover:bg-teal-50/40 px-5 py-4 transition"
                >
                  <div className="w-10 h-10 rounded-xl bg-sky-100 text-sky-700 flex items-center justify-center shrink-0">
                    <UserRound size={20} />
                  </div>

                  <div className="text-left">
                    <p className="text-sm font-bold text-slate-800">
                      My Profile
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      View and update your account
                    </p>
                  </div>
                </button>
              </div>
            </section>

          </div>
        </div>
      </main>
    </div>
  );
};

export default HomeScreen;
