package com.nimosail.app;

import android.os.Bundle;
import android.webkit.WebSettings;
import com.getcapacitor.BridgeActivity;
import com.nimosail.app.crash.CrashCatcherPlugin;
import com.nimosail.app.tracking.SailTrackerPlugin;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Our own plugins. Must be registered BEFORE super.onCreate().
        registerPlugin(SailTrackerPlugin.class);
        // Hands crash notes to error-report.js (crash/CrashCatcher.java).
        registerPlugin(CrashCatcherPlugin.class);
        super.onCreate(savedInstanceState);
        WebSettings settings = getBridge().getWebView().getSettings();
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        getBridge().getWebView().clearCache(true);
    }
} 