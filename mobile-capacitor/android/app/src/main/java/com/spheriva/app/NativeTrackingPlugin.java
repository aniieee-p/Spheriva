package com.spheriva.app;

import android.Manifest;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.lang.ref.WeakReference;
import java.util.concurrent.atomic.AtomicBoolean;

@CapacitorPlugin(name = "NativeTracking")
public class NativeTrackingPlugin extends Plugin {
    private static final long START_CONFIRMATION_TIMEOUT_MILLIS = 15000L;
    private static final long START_CONFIRMATION_POLL_MILLIS = 100L;
    private static final Object LOCATION_EVENT_PLUGIN_LOCK = new Object();
    private static WeakReference<NativeTrackingPlugin> locationEventPlugin =
        new WeakReference<>(null);
    private volatile boolean destroyed;

    @Override
    public void load() {
        super.load();
        synchronized (LOCATION_EVENT_PLUGIN_LOCK) {
            destroyed = false;
            locationEventPlugin = new WeakReference<>(this);
        }
    }

    @Override
    protected void handleOnDestroy() {
        synchronized (LOCATION_EVENT_PLUGIN_LOCK) {
            destroyed = true;
            if (locationEventPlugin.get() == this) {
                locationEventPlugin = new WeakReference<>(null);
            }
        }
        super.handleOnDestroy();
    }

    static void notifyLocationUpdate(JSObject payload) {
        synchronized (LOCATION_EVENT_PLUGIN_LOCK) {
            NativeTrackingPlugin plugin = locationEventPlugin.get();
            if (plugin != null && !plugin.destroyed) {
                plugin.notifyListeners("locationUpdate", payload);
            }
        }
    }

    @PluginMethod
    public void startTracking(PluginCall call) {
        String ownerId = call.getString("ownerId");
        String sessionId = call.getString("sessionId");
        if (!isValidIdentifier(ownerId) || !isValidIdentifier(sessionId)) {
            call.reject("ownerId and sessionId must be non-empty strings");
            return;
        }

        if (!hasRequiredLocationPermissions()) {
            JSObject result = NativeBackgroundTrackingService.getStatus(getContext());
            result.put("requestedOwnerId", ownerId.trim());
            result.put("requestedSessionId", sessionId.trim());
            result.put("sessionMatches",
                ownerId.trim().equals(result.optString("ownerId")) &&
                sessionId.trim().equals(result.optString("sessionId")));
            result.put("serviceRunning", result.optBoolean("running", false));
            result.put("accepted", false);
            result.put("running", false);
            result.put("startFailed", true);
            result.put("outcome", "failed");
            result.put("error", "Foreground and background location permissions are required");
            call.resolve(result);
            return;
        }

        JSObject request;
        try {
            request = NativeBackgroundTrackingService.requestStart(
                getContext(),
                ownerId.trim(),
                sessionId.trim()
            );
        } catch (Exception error) {
            JSObject result = NativeBackgroundTrackingService.getStatus(getContext());
            result.put("requestedOwnerId", ownerId.trim());
            result.put("requestedSessionId", sessionId.trim());
            result.put("sessionMatches", false);
            result.put("serviceRunning", result.optBoolean("running", false));
            result.put("accepted", false);
            result.put("running", false);
            result.put("startFailed", true);
            result.put("outcome", "failed");
            result.put("error", error.getMessage());
            call.resolve(result);
            return;
        }

        if (request.optBoolean("alreadyRunning", false)) {
            request.put("outcome", "running");
            request.put("requestedOwnerId", ownerId.trim());
            request.put("requestedSessionId", sessionId.trim());
            request.put("sessionMatches", true);
            request.put("serviceRunning", true);
            call.resolve(request);
            return;
        }

        call.setKeepAlive(true);
        long deadline = SystemClock.elapsedRealtime() + START_CONFIRMATION_TIMEOUT_MILLIS;
        pollStartStatus(call, ownerId.trim(), sessionId.trim(), deadline);
    }

    @PluginMethod
    public void stopTracking(PluginCall call) {
        String sessionId = call.getString("sessionId");
        if (!isValidIdentifier(sessionId)) {
            call.reject("sessionId must be a non-empty string");
            return;
        }

        try {
            JSObject result = NativeBackgroundTrackingService.requestStop(
                getContext(),
                sessionId.trim()
            );
            call.resolve(result);
        } catch (IllegalStateException error) {
            call.reject(error.getMessage(), error);
        } catch (Exception error) {
            call.reject("Could not stop native background tracking", error);
        }
    }

    @PluginMethod
    public void getTrackingStatus(PluginCall call) {
        call.resolve(NativeBackgroundTrackingService.getStatus(getContext()));
    }

    private void pollStartStatus(
        PluginCall call,
        String ownerId,
        String sessionId,
        long deadline
    ) {
        Handler handler = new Handler(Looper.getMainLooper());
        AtomicBoolean completed = new AtomicBoolean(false);
        Runnable poll = new Runnable() {
            @Override
            public void run() {
                if (completed.get()) {
                    return;
                }

                try {
                    JSObject status = NativeBackgroundTrackingService.getStatus(getContext());
                    boolean matchingSession =
                        ownerId.equals(status.optString("ownerId")) &&
                        sessionId.equals(status.optString("sessionId"));
                    boolean serviceRunning = status.optBoolean("running", false);
                    status.put("requestedOwnerId", ownerId);
                    status.put("requestedSessionId", sessionId);
                    status.put("sessionMatches", matchingSession);
                    status.put("serviceRunning", serviceRunning);

                    if (matchingSession && serviceRunning) {
                        status.put("accepted", true);
                        status.put("running", true);
                        status.put("startFailed", false);
                        status.put("outcome", "running");
                        completeStartCall(call, status, handler, this, completed);
                        return;
                    }

                    if (matchingSession && status.optBoolean("startFailed", false)) {
                        status.put("accepted", true);
                        status.put("running", false);
                        status.put("startFailed", true);
                        status.put(
                            "outcome",
                            status.optBoolean("startCancelled", false)
                                ? "cancelled"
                                : "failed"
                        );
                        completeStartCall(call, status, handler, this, completed);
                        return;
                    }

                    if (SystemClock.elapsedRealtime() >= deadline) {
                        status.put("accepted", true);
                        status.put("running", false);
                        status.put("startFailed", false);
                        status.put("pending", true);
                        status.put("outcome", "accepted");
                        status.put(
                            "message",
                            "The start request was accepted, but the matching service has not confirmed tracking"
                        );
                        completeStartCall(call, status, handler, this, completed);
                        return;
                    }

                    handler.postDelayed(this, START_CONFIRMATION_POLL_MILLIS);
                } catch (RuntimeException error) {
                    JSObject failure = new JSObject();
                    failure.put("requestedOwnerId", ownerId);
                    failure.put("requestedSessionId", sessionId);
                    failure.put("sessionMatches", false);
                    failure.put("serviceRunning", false);
                    failure.put("accepted", true);
                    failure.put("running", false);
                    failure.put("startFailed", true);
                    failure.put("outcome", "failed");
                    failure.put("error", error.getMessage() == null
                        ? "Could not retrieve native tracking status"
                        : error.getMessage());
                    completeStartCall(call, failure, handler, this, completed);
                }
            }
        };
        handler.post(poll);
    }

    private void completeStartCall(
        PluginCall call,
        JSObject result,
        Handler handler,
        Runnable poll,
        AtomicBoolean completed
    ) {
        if (!completed.compareAndSet(false, true)) {
            return;
        }
        handler.removeCallbacks(poll);
        call.setKeepAlive(false);
        call.resolve(result);
    }

    private boolean hasRequiredLocationPermissions() {
        boolean hasForegroundLocation =
            hasGrantedPermission(Manifest.permission.ACCESS_FINE_LOCATION) ||
            hasGrantedPermission(Manifest.permission.ACCESS_COARSE_LOCATION);

        boolean hasBackgroundLocation = Build.VERSION.SDK_INT < Build.VERSION_CODES.Q ||
            hasGrantedPermission(Manifest.permission.ACCESS_BACKGROUND_LOCATION);

        return hasForegroundLocation && hasBackgroundLocation;
    }

    private boolean hasGrantedPermission(String permission) {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.M ||
            getContext().getPackageManager().checkPermission(
                permission,
                getContext().getPackageName()
            ) == PackageManager.PERMISSION_GRANTED;
    }

    private boolean isValidIdentifier(String value) {
        return value != null && !value.trim().isEmpty() && value.length() <= 256;
    }
}
