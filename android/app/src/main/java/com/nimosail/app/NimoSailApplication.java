package com.nimosail.app;

import android.app.Application;
import android.content.Context;

import com.nimosail.app.crash.CrashCatcher;

/**
 * The very first piece of NimoSail that runs, before any screen (26.12.2026).
 * Named in AndroidManifest.xml.
 *
 * It only starts the crash catcher. Doing it here rather than in MainActivity
 * means the GPS recorder is covered too, even when Android restarts the
 * recorder on its own without opening the app.
 */
public class NimoSailApplication extends Application {
    @Override
    protected void attachBaseContext(Context base) {
        super.attachBaseContext(base);
        CrashCatcher.install(base);
    }
}
