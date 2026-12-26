package com.nimosail.app.crash;

import android.os.Handler;
import android.os.HandlerThread;
import android.os.Looper;
import android.os.SystemClock;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONException;

import java.util.ArrayList;
import java.util.List;

/**
 * The bridge between CrashCatcher and error-report.js.
 * In JavaScript it appears as window.Capacitor.Plugins.CrashCatcher with:
 *   getNotes()          -> {notes:[...], testBuild} what's waiting, oldest first
 *   deleteNotes({ids})  remove notes that are safely in the error queue
 *
 * Reading and deleting are separate on purpose: if the app closes in between,
 * the note is still there next time.
 *
 * The test buttons in Settings use these. They refuse to run in a release build:
 *   testCrash({thread})  crash the app for real. With a thread name, crash on
 *                        that background thread (e.g. the GPS recorder's)
 *   testFreeze()         make the app stop responding for a minute
 */
@CapacitorPlugin(name = "CrashCatcher")
public class CrashCatcherPlugin extends Plugin {

    private final Handler mainThread = new Handler(Looper.getMainLooper());

    @PluginMethod
    public void getNotes(PluginCall call) {
        JSObject result = new JSObject();
        result.put("notes", CrashCatcher.readNotes());
        result.put("testBuild", CrashCatcher.isTestBuild(getContext()));
        call.resolve(result);
    }

    @PluginMethod
    public void deleteNotes(PluginCall call) {
        List<String> ids = new ArrayList<>();
        try {
            JSArray given = call.getArray("ids");
            if (given != null) for (Object id : given.toList()) ids.add(String.valueOf(id));
        } catch (JSONException ignored) {
            // Nothing readable to delete; the notes simply stay.
        }
        CrashCatcher.deleteNotes(ids);
        call.resolve();
    }

    // ---------- test buttons: Android Studio builds only ----------

    @PluginMethod
    public void testCrash(PluginCall call) {
        if (refusedInRelease(call)) return;
        String threadName = call.getString("thread");
        Handler handler = threadName == null ? mainThread : handlerFor(threadName);
        if (handler == null) {
            call.reject("Not running: " + threadName, "NOT_RUNNING");
            return;
        }
        call.resolve();
        handler.post(() -> {
            throw new IllegalStateException("Crash test (not a real crash)");
        });
    }

    @PluginMethod
    public void testFreeze(PluginCall call) {
        if (refusedInRelease(call)) return;
        call.resolve();
        // Long enough for Android to notice (about 5 seconds after a tap) and ask to close the app.
        mainThread.post(() -> SystemClock.sleep(60_000));
    }

    private boolean refusedInRelease(PluginCall call) {
        if (CrashCatcher.isTestBuild(getContext())) return false;
        call.reject("Only in test builds", "NOT_A_TEST_BUILD");
        return true;
    }

    /** A way to run something on a background thread that is already going, or null. */
    private static Handler handlerFor(String threadName) {
        for (Thread t : Thread.getAllStackTraces().keySet()) {
            if (t instanceof HandlerThread && threadName.equals(t.getName())) {
                Looper looper = ((HandlerThread) t).getLooper();
                if (looper != null) return new Handler(looper);
            }
        }
        return null;
    }
}
