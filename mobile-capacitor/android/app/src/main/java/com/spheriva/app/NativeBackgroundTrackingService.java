package com.spheriva.app;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;

import com.getcapacitor.JSObject;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

public class NativeBackgroundTrackingService extends Service {
    private static final String PREFERENCES_NAME = "spheriva_native_tracking";
    private static final String KEY_OWNER_ID = "ownerId";
    private static final String KEY_SESSION_ID = "sessionId";
    private static final String KEY_LIFECYCLE_STATE = "lifecycleState";
    private static final String KEY_CANCELLED_START_SESSION_ID = "cancelledStartSessionId";
    private static final String KEY_LOCATION_REMOVAL_STATUS = "locationRemovalStatus";
    private static final String STATE_STARTING = "starting";
    private static final String STATE_START_CANCELLED = "start_cancelled";
    private static final String STATE_RUNNING = "running";
    private static final String STATE_STOPPING = "stopping";
    private static final String STATE_STOPPED = "stopped";
    private static final String STATE_PERMISSION_LOST = "permission_lost";
    private static final String STATE_LOCATION_UNAVAILABLE = "location_unavailable";
    private static final String STATE_START_FAILED = "start_failed";
    private static final String LOCATION_REMOVAL_CONFIRMED = "confirmed";
    private static final String LOCATION_REMOVAL_FAILED = "failed";
    private static final String LOCATION_REMOVAL_UNKNOWN = "unknown";

    private static final String ACTION_START =
        "com.spheriva.app.action.START_NATIVE_TRACKING";
    private static final String EXTRA_OWNER_ID = "ownerId";
    private static final String EXTRA_SESSION_ID = "sessionId";
    private static final String EXTRA_START_TOKEN = "startToken";
    private static final String NOTIFICATION_CHANNEL_ID = "spheriva_background_tracking";
    private static final int NOTIFICATION_ID = 4817;
    private static final long LOCATION_INTERVAL_MILLIS = 5000L;
    private static final long PERMISSION_CHECK_INTERVAL_MILLIS = 10000L;
    private static final Object STATE_LOCK = new Object();
    private static volatile boolean lastPersistenceResultKnown;
    private static volatile boolean lastPersistenceSucceeded;
    private static volatile String lastPersistenceError;
    private static volatile String cancelledStartSessionId;
    private static volatile String pendingStartToken;
    private static volatile String pendingStartOwnerId;
    private static volatile String pendingStartSessionId;

    private static volatile NativeBackgroundTrackingService activeService;

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final List<String> requestedProviders = new ArrayList<>();
    private LocationManager locationManager;
    private LocationListener locationListener;
    private String ownerId;
    private String sessionId;
    private String lifecycleState = STATE_STARTING;
    private boolean tracking;
    private boolean hasLocationFix;
    private boolean locationRequestsRemoved;
    private String locationRemovalStatus = LOCATION_REMOVAL_UNKNOWN;
    private String lastPersistedLocationRemovalStatus = LOCATION_REMOVAL_UNKNOWN;
    private boolean locationRemovalStatusPersisted;
    private boolean statePersistenceSucceeded = true;
    private String statePersistenceError;
    private long lastLocationAt;

    private final Runnable permissionCheck = new Runnable() {
        @Override
        public void run() {
            if (!tracking) {
                return;
            }
            if (!hasRequiredLocationPermissions()) {
                stopForPermissionLoss();
                return;
            }
            mainHandler.postDelayed(this, PERMISSION_CHECK_INTERVAL_MILLIS);
        }
    };

    @Override
    public void onCreate() {
        super.onCreate();
        locationManager = (LocationManager) getSystemService(LOCATION_SERVICE);
        activeService = this;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String requestedOwnerId = intent == null ? null : intent.getStringExtra(EXTRA_OWNER_ID);
        String requestedSessionId = intent == null ? null : intent.getStringExtra(EXTRA_SESSION_ID);
        String requestedStartToken = intent == null ? null : intent.getStringExtra(EXTRA_START_TOKEN);
        boolean restoringPersistedSession = false;

        synchronized (STATE_LOCK) {
            if (requestedSessionId != null &&
                isStartCancelled(this, requestedSessionId)) {
                stopSelf(startId);
                return START_NOT_STICKY;
            }

            if (requestedOwnerId == null || requestedSessionId == null) {
                SharedPreferences preferences = getPreferences(this);
                String savedState = preferences.getString(KEY_LIFECYCLE_STATE, STATE_STOPPED);
                if (!STATE_RUNNING.equals(savedState)) {
                    stopSelf(startId);
                    return START_NOT_STICKY;
                }
                requestedOwnerId = preferences.getString(KEY_OWNER_ID, null);
                requestedSessionId = preferences.getString(KEY_SESSION_ID, null);
                restoringPersistedSession = true;
            } else {
                if (tracking && requestedSessionId.equals(sessionId) &&
                    requestedOwnerId.equals(ownerId)) {
                    return START_STICKY;
                }

                SharedPreferences preferences = getPreferences(this);
                String storedState = preferences.getString(KEY_LIFECYCLE_STATE, STATE_STOPPED);
                String storedOwnerId = preferences.getString(KEY_OWNER_ID, null);
                String storedSessionId = preferences.getString(KEY_SESSION_ID, null);
                boolean requestMatchesPending =
                    requestedStartToken != null &&
                    requestedStartToken.equals(pendingStartToken) &&
                    requestedOwnerId.equals(pendingStartOwnerId) &&
                    requestedSessionId.equals(pendingStartSessionId);
                if (!requestMatchesPending ||
                    !STATE_STARTING.equals(storedState) ||
                    !requestedOwnerId.equals(storedOwnerId) ||
                    !requestedSessionId.equals(storedSessionId)) {
                    if (pendingStartToken == null &&
                        STATE_STARTING.equals(storedState) &&
                        requestedOwnerId.equals(storedOwnerId) &&
                        requestedSessionId.equals(storedSessionId)) {
                        transitionTo(STATE_START_FAILED, requestedOwnerId, requestedSessionId);
                    }
                    stopSelf(startId);
                    return START_NOT_STICKY;
                }
                pendingStartToken = null;
                pendingStartOwnerId = null;
                pendingStartSessionId = null;
            }
        }

        synchronized (STATE_LOCK) {
            if (requestedOwnerId == null || requestedSessionId == null ||
                isStartCancelled(this, requestedSessionId)) {
                stopSelf(startId);
                return START_NOT_STICKY;
            }
            SharedPreferences preferences = getPreferences(this);
            String expectedState = restoringPersistedSession ? STATE_RUNNING : STATE_STARTING;
            if (!requestedOwnerId.equals(preferences.getString(KEY_OWNER_ID, null)) ||
                !requestedSessionId.equals(preferences.getString(KEY_SESSION_ID, null)) ||
                !expectedState.equals(
                    preferences.getString(KEY_LIFECYCLE_STATE, STATE_STOPPED)
                )) {
                stopSelf(startId);
                return START_NOT_STICKY;
            }
            if (tracking && requestedSessionId.equals(sessionId) &&
                requestedOwnerId.equals(ownerId)) {
                return START_STICKY;
            }
            startTrackingInternal(requestedOwnerId, requestedSessionId);
            return tracking ? START_STICKY : START_NOT_STICKY;
        }
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onDestroy() {
        stopLocationRequests();
        mainHandler.removeCallbacks(permissionCheck);
        tracking = false;
        if (activeService == this) {
            activeService = null;
        }
        super.onDestroy();
    }

    static JSObject requestStart(Context context, String ownerId, String sessionId) {
        synchronized (STATE_LOCK) {
            SharedPreferences preferences = getPreferences(context);
            String storedSessionId = preferences.getString(KEY_SESSION_ID, null);
            String storedOwnerId = preferences.getString(KEY_OWNER_ID, null);
            String storedState = preferences.getString(KEY_LIFECYCLE_STATE, STATE_STOPPED);

            if (storedSessionId != null &&
                (!storedSessionId.equals(sessionId) || !ownerId.equals(storedOwnerId)) &&
                !STATE_STOPPED.equals(storedState) &&
                !STATE_START_CANCELLED.equals(storedState)) {
                throw new IllegalStateException(
                    "Another native tracking session must be stopped before starting this one"
                );
            }

            NativeBackgroundTrackingService service = activeService;
            if (service != null && service.tracking &&
                sessionId.equals(service.sessionId) && ownerId.equals(service.ownerId)) {
                JSObject result = getStatus(context);
                result.put("alreadyRunning", true);
                result.put("accepted", true);
                result.put("startFailed", false);
                return result;
            }

            if (STATE_STARTING.equals(storedState) &&
                sessionId.equals(storedSessionId) &&
                ownerId.equals(storedOwnerId) &&
                pendingStartToken != null) {
                JSObject result = getStatus(context);
                result.put("alreadyStarting", true);
                result.put("accepted", true);
                result.put("startFailed", false);
                return result;
            }

            if (!markState(context, STATE_STARTING, ownerId, sessionId)) {
                throw new IllegalStateException(
                    "Could not persist native tracking start state"
                );
            }
            cancelledStartSessionId = null;
            String startToken = UUID.randomUUID().toString();
            pendingStartToken = startToken;
            pendingStartOwnerId = ownerId;
            pendingStartSessionId = sessionId;
            Intent intent = new Intent(context, NativeBackgroundTrackingService.class);
            intent.setAction(ACTION_START);
            intent.putExtra(EXTRA_OWNER_ID, ownerId);
            intent.putExtra(EXTRA_SESSION_ID, sessionId);
            intent.putExtra(EXTRA_START_TOKEN, startToken);
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    context.startForegroundService(intent);
                } else {
                    context.startService(intent);
                }
            } catch (RuntimeException error) {
                pendingStartToken = null;
                pendingStartOwnerId = null;
                pendingStartSessionId = null;
                markState(context, STATE_START_FAILED, ownerId, sessionId);
                throw error;
            }

            JSObject result = getStatus(context);
            result.put("accepted", true);
            result.put("startFailed", false);
            return result;
        }
    }

    static JSObject requestStop(Context context, String sessionId) {
        synchronized (STATE_LOCK) {
            SharedPreferences preferences = getPreferences(context);
            String storedSessionId = preferences.getString(KEY_SESSION_ID, null);
            if (storedSessionId == null) {
                JSObject result = getStatus(context);
                result.put("alreadyStopped", true);
                return result;
            }
            if (!storedSessionId.equals(sessionId)) {
                throw new IllegalStateException(
                    "The requested session does not match the active native tracking session"
                );
            }

            String storedOwnerId = preferences.getString(KEY_OWNER_ID, null);
            boolean startPending = STATE_STARTING.equals(
                preferences.getString(KEY_LIFECYCLE_STATE, STATE_STOPPED)
            );
            if (startPending) {
                cancelledStartSessionId = sessionId;
                pendingStartToken = null;
                pendingStartOwnerId = null;
                pendingStartSessionId = null;
            }

            NativeBackgroundTrackingService service = activeService;
            if (service != null) {
                boolean cleanupPersisted = service.stopTrackingInternal();
                boolean cancellationPersisted = false;
                if (startPending) {
                    cancellationPersisted =
                        service.transitionTo(STATE_START_CANCELLED, storedOwnerId, sessionId);
                    cleanupPersisted &= cancellationPersisted;
                }
                JSObject result = getStatus(context);
                result.put("stopped", true);
                result.put("cleanupPersisted", cleanupPersisted);
                result.put("locationRequestsRemoved", service.locationRequestsRemoved);
                result.put("locationRemovalStatus", service.locationRemovalStatus);
                if (startPending) {
                    result.put("cancellationPersisted", cancellationPersisted);
                }
                return result;
            } else {
                boolean cleanupPersisted = startPending
                    ? markState(context, STATE_START_CANCELLED, storedOwnerId, sessionId)
                    : markState(context, STATE_STOPPED, null, null);
                if (!startPending) {
                    cancelledStartSessionId = null;
                }
                JSObject result = getStatus(context);
                result.put("stopped", true);
                result.put("cleanupPersisted", cleanupPersisted);
                if (startPending) {
                    result.put("cancellationPersisted", cleanupPersisted);
                }
                String removalStatus = getPreferences(context).getString(
                    KEY_LOCATION_REMOVAL_STATUS,
                    LOCATION_REMOVAL_UNKNOWN
                );
                result.put("locationRemovalStatus", removalStatus);
                result.put(
                    "locationRequestsRemoved",
                    LOCATION_REMOVAL_CONFIRMED.equals(removalStatus)
                );
                return result;
            }
        }
    }

    static JSObject getStatus(Context context) {
        synchronized (STATE_LOCK) {
            SharedPreferences preferences = getPreferences(context);
            NativeBackgroundTrackingService service = activeService;
            boolean running = service != null && service.tracking;
            String persistedState = preferences.getString(KEY_LIFECYCLE_STATE, STATE_STOPPED);
            String statusOwnerId = service != null
                ? service.ownerId
                : preferences.getString(KEY_OWNER_ID, null);
            String statusSessionId = service != null
                ? service.sessionId
                : preferences.getString(KEY_SESSION_ID, null);
            boolean startCancelled = statusSessionId != null &&
                isStartCancelled(context, statusSessionId);
            String persistedRemovalStatus = preferences.getString(
                KEY_LOCATION_REMOVAL_STATUS,
                LOCATION_REMOVAL_UNKNOWN
            );
            JSObject result = new JSObject();
            result.put("running", running);
            result.put("servicePresent", service != null);
            result.put(
                "lifecycleState",
                service == null
                    ? startCancelled ? STATE_START_CANCELLED : "not_running"
                    : service.lifecycleState
            );
            result.put("persistedLifecycleState", persistedState);
            result.put("statePersistenceResultKnown",
                service != null || lastPersistenceResultKnown);
            boolean persistedStoppedState =
    STATE_STOPPED.equals(persistedState) &&
    !preferences.contains(KEY_OWNER_ID) &&
    !preferences.contains(KEY_SESSION_ID) &&
    LOCATION_REMOVAL_CONFIRMED.equals(persistedRemovalStatus);

boolean persistenceSucceeded;

if (service != null) {
    persistenceSucceeded = service.statePersistenceSucceeded;
} else if (lastPersistenceResultKnown) {
    persistenceSucceeded = lastPersistenceSucceeded;
} else {
    // After process restart, verify the durable stopped state.
    persistenceSucceeded = persistedStoppedState;
}

result.put("statePersistenceSucceeded", persistenceSucceeded);

            String persistenceError = service != null
                ? service.statePersistenceError
                : lastPersistenceError;
            if (persistenceError != null) {
                result.put("statePersistenceError", persistenceError);
            }
            result.put("ownerId", statusOwnerId);
            result.put("sessionId", statusSessionId);
            result.put("startCancelled", startCancelled);
            result.put("permissionGranted", hasRequiredLocationPermissions(context));
            result.put("hasLocationFix", running && service.hasLocationFix);
            result.put("lastLocationAt", running ? service.lastLocationAt : 0L);
            String removalStatus = service == null
                ? persistedRemovalStatus
                : service.locationRemovalStatus;
            result.put("locationRemovalStatus", removalStatus);
            result.put(
                "lastPersistedLocationRemovalStatus",
                service == null
                    ? persistedRemovalStatus
                    : service.lastPersistedLocationRemovalStatus
            );
            result.put(
                "locationRemovalStatusSource",
                service == null ? "persisted" : "runtime"
            );
            result.put(
                "locationRemovalStatusPersisted",
                service == null
                    ? preferences.contains(KEY_LOCATION_REMOVAL_STATUS)
                    : service.locationRemovalStatusPersisted
            );
            result.put(
                "locationRequestsRemoved",
                LOCATION_REMOVAL_CONFIRMED.equals(removalStatus) &&
                    (service == null || service.locationRequestsRemoved)
            );
            result.put("startFailed",
                !running && (startCancelled || isStartFailureState(
                    service == null ? persistedState : service.lifecycleState
                )));
            return result;
        }
    }

    private void startTrackingInternal(String requestedOwnerId, String requestedSessionId) {
        ownerId = requestedOwnerId;
        sessionId = requestedSessionId;

        try {
            createNotificationChannel();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(
                    NOTIFICATION_ID,
                    createNotification(),
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION
                );
            } else {
                startForeground(NOTIFICATION_ID, createNotification());
            }
        } catch (RuntimeException error) {
            transitionTo(STATE_START_FAILED, ownerId, sessionId);
            stopLocationRequests();
            tracking = false;
            shutdownForegroundService();
            return;
        }

        if (!hasRequiredLocationPermissions()) {
            stopForPermissionLoss();
            return;
        }

        try {
            if (!persistLocationRemovalStatus(LOCATION_REMOVAL_UNKNOWN)) {
                throw new IllegalStateException(
                    "Could not persist the pending location-removal status"
                );
            }
            requestLocationUpdates();
            tracking = true;
            transitionTo(STATE_RUNNING, ownerId, sessionId);
            mainHandler.removeCallbacks(permissionCheck);
            mainHandler.postDelayed(permissionCheck, PERMISSION_CHECK_INTERVAL_MILLIS);
        } catch (SecurityException error) {
            stopForPermissionLoss();
        } catch (IllegalStateException | IllegalArgumentException error) {
            stopLocationRequests();
            tracking = false;
            transitionTo(STATE_LOCATION_UNAVAILABLE, ownerId, sessionId);
            shutdownForegroundService();
        }
    }

    private void requestLocationUpdates() {
        if (locationManager == null) {
            throw new IllegalStateException("Android location service is unavailable");
        }

        boolean hasFineLocation = hasPermission(Manifest.permission.ACCESS_FINE_LOCATION);
        List<String> providers = new ArrayList<>();
        if (hasFineLocation && isProviderEnabled(LocationManager.GPS_PROVIDER)) {
            providers.add(LocationManager.GPS_PROVIDER);
        }
        if (isProviderEnabled(LocationManager.NETWORK_PROVIDER)) {
            providers.add(LocationManager.NETWORK_PROVIDER);
        }
        if (providers.isEmpty()) {
            throw new IllegalStateException("No enabled location provider is available");
        }

        final String callbackOwnerId = ownerId;
        final String callbackSessionId = sessionId;
        locationListener = new LocationListener() {
            @Override
            public void onLocationChanged(Location location) {
                if (location == null) {
                    return;
                }
                synchronized (STATE_LOCK) {
                    if (!isActiveTrackingSession(callbackOwnerId, callbackSessionId)) {
                        return;
                    }
                }
                if (!hasRequiredLocationPermissions()) {
                    stopForPermissionLoss();
                    return;
                }
                synchronized (STATE_LOCK) {
                    if (!isActiveTrackingSession(callbackOwnerId, callbackSessionId)) {
                        return;
                    }
                    hasLocationFix = true;
                    lastLocationAt = location.getTime();
                }
                publishLocationUpdate(location, callbackOwnerId, callbackSessionId);
            }

            @Override
            public void onStatusChanged(String provider, int status, Bundle extras) {
            }

            @Override
            public void onProviderEnabled(String provider) {
            }

            @Override
            public void onProviderDisabled(String provider) {
            }
        };

        requestedProviders.clear();
        for (String provider : providers) {
            if (!hasRequiredLocationPermissions()) {
                throw new SecurityException("Location permission was revoked before registration");
            }
            locationManager.requestLocationUpdates(
                provider,
                LOCATION_INTERVAL_MILLIS,
                0f,
                locationListener,
                Looper.getMainLooper()
            );
            requestedProviders.add(provider);
        }
    }

    private void publishLocationUpdate(
        Location location,
        String callbackOwnerId,
        String callbackSessionId
    ) {
        Location locationFix = new Location(location);
        Runnable publish = () -> {
            synchronized (STATE_LOCK) {
                if (!isActiveTrackingSession(callbackOwnerId, callbackSessionId)) {
                    return;
                }

                JSObject payload = new JSObject();
                payload.put("ownerId", callbackOwnerId);
                payload.put("sessionId", callbackSessionId);
                payload.put("latitude", locationFix.getLatitude());
                payload.put("longitude", locationFix.getLongitude());
                payload.put("accuracy", locationFix.getAccuracy());
                if (locationFix.hasAltitude()) {
                    payload.put("altitude", locationFix.getAltitude());
                }
                if (locationFix.hasSpeed()) {
                    payload.put("speed", locationFix.getSpeed());
                }
                if (locationFix.hasBearing()) {
                    payload.put("bearing", locationFix.getBearing());
                }
                payload.put("timestamp", locationFix.getTime());
                NativeTrackingPlugin.notifyLocationUpdate(payload);
            }
        };

        if (Looper.myLooper() == Looper.getMainLooper()) {
            publish.run();
        } else {
            mainHandler.post(publish);
        }
    }

    private boolean isActiveTrackingSession(
        String expectedOwnerId,
        String expectedSessionId
    ) {
        return activeService == this &&
            tracking &&
            STATE_RUNNING.equals(lifecycleState) &&
            expectedOwnerId != null &&
            !expectedOwnerId.isEmpty() &&
            expectedOwnerId.equals(ownerId) &&
            expectedSessionId != null &&
            !expectedSessionId.isEmpty() &&
            expectedSessionId.equals(sessionId);
    }

    private void stopForPermissionLoss() {
        try {
            locationRequestsRemoved = stopLocationRequests();
        } finally {
            mainHandler.removeCallbacks(permissionCheck);
            tracking = false;
            transitionTo(STATE_PERMISSION_LOST, ownerId, sessionId);
            shutdownForegroundService();
        }
    }

    private boolean stopTrackingInternal() {
        boolean cleanupPersisted = transitionTo(STATE_STOPPING, ownerId, sessionId);
        String persistenceFailure = statePersistenceError;
        boolean locationRequestsRemoved = false;
        try {
            locationRequestsRemoved = stopLocationRequests();
            this.locationRequestsRemoved = locationRequestsRemoved;
        } finally {
            mainHandler.removeCallbacks(permissionCheck);
            tracking = false;
            hasLocationFix = false;
            lastLocationAt = 0L;
            ownerId = null;
            sessionId = null;
            boolean stoppedStatePersisted = transitionTo(STATE_STOPPED, null, null);
            cleanupPersisted &= stoppedStatePersisted;
            if (!stoppedStatePersisted && persistenceFailure == null) {
                persistenceFailure = statePersistenceError;
            }
            if (!cleanupPersisted) {
                statePersistenceSucceeded = false;
                statePersistenceError = persistenceFailure;
            }
            shutdownForegroundService();
        }
        return cleanupPersisted &&
            locationRequestsRemoved &&
            locationRemovalStatusPersisted;
    }

    private boolean stopLocationRequests() {
        boolean hasRegisteredRequests =
            locationListener != null || !requestedProviders.isEmpty();
        boolean removed = !hasRegisteredRequests;
        persistLocationRemovalStatus(LOCATION_REMOVAL_UNKNOWN);
        if (hasRegisteredRequests && locationManager != null && locationListener != null) {
            try {
                locationManager.removeUpdates(locationListener);
                removed = true;
            } catch (RuntimeException error) {
                removed = false;
            }
        }
        this.locationRequestsRemoved = removed;
        if (removed) {
            requestedProviders.clear();
            locationListener = null;
        }
        String removalStatus = removed
            ? LOCATION_REMOVAL_CONFIRMED
            : LOCATION_REMOVAL_FAILED;
        boolean statusPersisted = persistLocationRemovalStatus(removalStatus);
        locationRemovalStatusPersisted = statusPersisted;
        return removed;
    }

    private boolean persistLocationRemovalStatus(String status) {
        locationRemovalStatus = status;
        try {
            boolean persisted = getPreferences(this).edit()
                .putString(KEY_LOCATION_REMOVAL_STATUS, status)
                .commit();
            locationRemovalStatusPersisted = persisted;
            if (!persisted) {
                statePersistenceSucceeded = false;
                statePersistenceError = "Could not persist location-removal status";
                recordPersistenceResult(false, statePersistenceError);
            } else {
                lastPersistedLocationRemovalStatus = status;
            }
            return persisted;
        } catch (RuntimeException error) {
            locationRemovalStatusPersisted = false;
            statePersistenceSucceeded = false;
            statePersistenceError = error.getMessage();
            recordPersistenceResult(false, error.getMessage());
            return false;
        }
    }

    private static boolean isStartCancelled(Context context, String sessionId) {
        if (sessionId.equals(cancelledStartSessionId)) {
            return true;
        }
        SharedPreferences preferences = getPreferences(context);
        return sessionId.equals(preferences.getString(KEY_CANCELLED_START_SESSION_ID, null));
    }

    private void shutdownForegroundService() {
        try {
            stopForeground(true);
        } catch (RuntimeException ignored) {
        } finally {
            stopSelf();
        }
    }

    private boolean transitionTo(String state, String nextOwnerId, String nextSessionId) {
        lifecycleState = state;
        ownerId = nextOwnerId;
        sessionId = nextSessionId;
        statePersistenceSucceeded = markState(
            this,
            state,
            nextOwnerId,
            nextSessionId
        );
        statePersistenceError = statePersistenceSucceeded
            ? null
            : lastPersistenceError;
        return statePersistenceSucceeded;
    }

    private boolean isProviderEnabled(String provider) {
        try {
            return locationManager.isProviderEnabled(provider);
        } catch (IllegalArgumentException | SecurityException error) {
            return false;
        }
    }

    private boolean hasRequiredLocationPermissions() {
        return hasRequiredLocationPermissions(this);
    }

    private boolean hasPermission(String permission) {
        return hasPermission(this, permission);
    }

    private Notification createNotification() {
        Intent launchIntent = getPackageManager().getLaunchIntentForPackage(getPackageName());
        PendingIntent contentIntent = null;
        if (launchIntent != null) {
            int pendingIntentFlags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                pendingIntentFlags |= PendingIntent.FLAG_IMMUTABLE;
            }
            contentIntent = PendingIntent.getActivity(this, 0, launchIntent, pendingIntentFlags);
        }

        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? new Notification.Builder(this, NOTIFICATION_CHANNEL_ID)
            : new Notification.Builder(this);
        builder
            .setSmallIcon(android.R.drawable.ic_menu_mylocation)
            .setContentTitle("Spheriva safety session active")
            .setContentText("Location tracking is running")
            .setOngoing(true)
            .setCategory(Notification.CATEGORY_SERVICE)
            .setPriority(Notification.PRIORITY_LOW);
        if (contentIntent != null) {
            builder.setContentIntent(contentIntent);
        }
        return builder.build();
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            return;
        }
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager == null) {
            throw new IllegalStateException("Notification manager is unavailable");
        }
        NotificationChannel channel = new NotificationChannel(
            NOTIFICATION_CHANNEL_ID,
            "Safety session tracking",
            NotificationManager.IMPORTANCE_LOW
        );
        channel.setDescription("Shows when Spheriva is tracking an active safety session");
        manager.createNotificationChannel(channel);
    }

    private static boolean hasRequiredLocationPermissions(Context context) {
        boolean hasForegroundLocation =
            hasPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) ||
            hasPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION);
        boolean hasBackgroundLocation = Build.VERSION.SDK_INT < Build.VERSION_CODES.Q ||
            hasPermission(context, Manifest.permission.ACCESS_BACKGROUND_LOCATION);
        return hasForegroundLocation && hasBackgroundLocation;
    }

    private static boolean hasPermission(Context context, String permission) {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.M ||
            context.getPackageManager().checkPermission(
                permission,
                context.getPackageName()
            ) == PackageManager.PERMISSION_GRANTED;
    }

    private static SharedPreferences getPreferences(Context context) {
        return context.getApplicationContext().getSharedPreferences(
            PREFERENCES_NAME,
            Context.MODE_PRIVATE
        );
    }

    private static boolean markState(
        Context context,
        String state,
        String ownerId,
        String sessionId
    ) {
        if (context == null) {
            recordPersistenceResult(false, "Application context is unavailable");
            return false;
        }
        try {
            SharedPreferences.Editor editor = getPreferences(context).edit()
                .putString(KEY_LIFECYCLE_STATE, state);
            if (ownerId == null) {
                editor.remove(KEY_OWNER_ID);
            } else {
                editor.putString(KEY_OWNER_ID, ownerId);
            }
            if (sessionId == null) {
                editor.remove(KEY_SESSION_ID);
            } else {
                editor.putString(KEY_SESSION_ID, sessionId);
            }
            if (STATE_STARTING.equals(state)) {
                editor.remove(KEY_CANCELLED_START_SESSION_ID);
                editor.putString(KEY_LOCATION_REMOVAL_STATUS, LOCATION_REMOVAL_UNKNOWN);
            } else if (STATE_START_CANCELLED.equals(state)) {
                if (sessionId == null) {
                    editor.remove(KEY_CANCELLED_START_SESSION_ID);
                } else {
                    editor.putString(KEY_CANCELLED_START_SESSION_ID, sessionId);
                }
            }
            boolean persisted = editor.commit();
            recordPersistenceResult(
                persisted,
                persisted ? null : "SharedPreferences.commit() returned false"
            );
            return persisted;
        } catch (RuntimeException error) {
            recordPersistenceResult(false, error.getMessage());
            return false;
        }
    }

    private static void recordPersistenceResult(boolean succeeded, String error) {
        lastPersistenceResultKnown = true;
        lastPersistenceSucceeded = succeeded;
        lastPersistenceError = error;
    }

    private static boolean isStartFailureState(String state) {
        return STATE_START_FAILED.equals(state) ||
            STATE_START_CANCELLED.equals(state) ||
            STATE_PERMISSION_LOST.equals(state) ||
            STATE_LOCATION_UNAVAILABLE.equals(state);
    }
}
