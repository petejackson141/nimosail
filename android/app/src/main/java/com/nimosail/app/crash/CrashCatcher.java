package com.nimosail.app.crash;

import android.app.ActivityManager;
import android.app.ApplicationExitInfo;
import android.content.Context;
import android.content.pm.ApplicationInfo;
import android.os.Build;
import android.os.Process;

import androidx.annotation.RequiresApi;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.regex.Pattern;

/**
 * Our own crash catcher (26.12.2026).
 *
 * error-report.js already reports problems inside the web part of the app.
 * This catches the ones it can't: when the whole app closes. A closing app
 * can't be trusted to use the internet, so it only leaves a NOTE on the phone.
 * The next time the app opens, error-report.js collects the notes (through
 * CrashCatcherPlugin) and sends them the same way as its own reports.
 *
 * Notes come from two places:
 *   1. The crash itself. Android tells us about a crash in our Java code just
 *      before it closes the app, and we write the note there and then.
 *   2. Android's own record of why the app last closed (Android 11 and newer),
 *      read when the app next opens. This finds what (1) can't see: freezes,
 *      crashes deep inside Android or the built-in browser, and Android
 *      closing the app while it was busy (e.g. recording).
 * Closing the app yourself (swiping it away, Force stop, an update) is never
 * reported.
 *
 * Two rules:
 *   - It must never make things worse. Every step gives up quietly, and Android
 *     then closes the app exactly as it would have without us.
 *   - No private details. clean() removes emails, positions, web address
 *     details and sign-in codes before anything is written down.
 *
 * Nothing in this folder (crash/) is about sailing, so another Android app can
 * use it by copying the folder and changing the package name.
 * To switch it off: remove the install() line in NimoSailApplication and the
 * registerPlugin(CrashCatcherPlugin.class) line in MainActivity.
 */
public final class CrashCatcher {

    private static final String FOLDER = "crash-notes";
    private static final String LAST_CHECK_FILE = "last-exit-check.txt";
    private static final String RUNS_FILE = "runs.txt";
    private static final int MAX_RUNS = 20;
    private static final int MAX_NOTES = 5;
    // The same limits as the error_reports table (supabase/error-reports.sql).
    private static final int MAX_MESSAGE = 1000, MAX_STACK = 4000;
    private static final int MAX_BUSY = 60;

    private static final Object LOCK = new Object();
    private static volatile Context context;
    private static volatile String busyWith = "";   // "" = nothing special
    private static volatile boolean noteWritten = false;
    private static long startedAt;                 // when this run of the app began

    private CrashCatcher() {}

    // ------------------------------------------------------------------
    // Starting up
    // ------------------------------------------------------------------

    /** Call once, as early as possible (NimoSailApplication). */
    public static void install(Context base) {
        try {
            if (context != null) return;
            context = base;
            startedAt = System.currentTimeMillis();
            // First time ever: only report what happens from now on, not
            // closures from before the catcher existed.
            if (!lastCheckFile().exists()) writeLastCheck(System.currentTimeMillis());

            final Thread.UncaughtExceptionHandler android = Thread.getDefaultUncaughtExceptionHandler();
            Thread.setDefaultUncaughtExceptionHandler((thread, error) -> {
                try {
                    onCrash(error);
                } catch (Throwable ignored) {
                    // Never let the catcher get in the way of the closing app.
                } finally {
                    // Hand over to Android: it shows its usual message, tells
                    // Google Play (Android vitals) and closes the app.
                    if (android != null) android.uncaughtException(thread, error);
                    else System.exit(10);
                }
            });
            rememberThisRun();
        } catch (Throwable ignored) {
            // The app must start even if the catcher can't.
        }
    }

    /**
     * Say what the app is busy with, in a few plain words ("recording a sail"),
     * or null when it's finished. It goes in the report, and it decides whether
     * Android closing the app is worth reporting at all.
     */
    public static void setBusyWith(String what) {
        try {
            busyWith = what == null ? "" : cut(what.replace('|', ' ').replace('\n', ' '), MAX_BUSY);
            rememberThisRun();
        } catch (Throwable ignored) {
        }
    }

    /**
     * Android's record of a closure doesn't say which version was running, what
     * the app was busy with, or whether we already wrote a note. So each run of
     * the app keeps one line about itself in a small file of ours:
     *     process number|started at|version|busy with|noted
     * and the next run looks the closed one up by its process number.
     * (Android can store such a text for us, but on 26.12.2026 a test crash in
     * the GPS recorder came back without it and was reported twice.)
     */
    private static void rememberThisRun() throws IOException {
        if (context == null) return;
        synchronized (LOCK) {
            String me = Process.myPid() + "|" + startedAt + "|";
            List<String> runs = readRuns();
            for (int i = runs.size() - 1; i >= 0; i--) {
                if (runs.get(i).startsWith(me)) runs.remove(i);   // replaced by the new line below
            }
            runs.add(me + cut(appVersion(), 40).replace('|', ' ') + "|" + busyWith + "|" + (noteWritten ? "noted" : ""));
            while (runs.size() > MAX_RUNS) runs.remove(0);
            // Temporary name first, so closing halfway can't damage the file.
            File temp = new File(notesDir(), "runs.tmp");
            writeFile(temp, join(runs));
            if (!temp.renameTo(new File(notesDir(), RUNS_FILE))) throw new IOException("Could not save the run");
        }
    }

    private static List<String> readRuns() {
        List<String> runs = new ArrayList<>();
        try {
            for (String line : readFile(new File(notesDir(), RUNS_FILE)).split("\n")) {
                if (line.split("\\|", -1).length == 5) runs.add(line);   // skip anything damaged
            }
        } catch (IOException ignored) {
            // No file yet.
        }
        return runs;
    }

    /** The line of the run Android says has closed: {number, started, version, busy, noted}, or null. */
    private static String[] findRun(int processNumber, long closedAt) {
        String[] found = null;
        for (String line : readRuns()) {   // oldest first, so the latest match wins
            String[] run = line.split("\\|", -1);
            try {
                // Android reuses process numbers, so it must also have started before the closure.
                if (Integer.parseInt(run[0]) == processNumber && Long.parseLong(run[1]) <= closedAt) found = run;
            } catch (NumberFormatException ignored) {
            }
        }
        return found;
    }

    // ------------------------------------------------------------------
    // 1. The app is crashing right now
    // ------------------------------------------------------------------

    private static void onCrash(Throwable error) throws JSONException, IOException {
        synchronized (LOCK) {
            if (noteWritten) return;   // a second crash while closing: keep the first
            // The deepest cause is the real problem; the rest is what wrapped it.
            List<Throwable> chain = new ArrayList<>();
            for (Throwable t = error; t != null && chain.size() < 10 && !chain.contains(t); t = t.getCause()) {
                chain.add(0, t);
            }
            Throwable cause = chain.get(0);
            StringBuilder stack = new StringBuilder();
            for (Throwable t : chain) {
                stack.append(stack.length() == 0 ? "" : "Which caused: ").append(title(t)).append('\n');
                StackTraceElement[] frames = t.getStackTrace();
                for (int i = 0; i < frames.length && i < 25; i++) {
                    stack.append("  at ").append(frames[i]).append('\n');
                }
            }
            writeNote("crash", title(cause), placeInCode(cause.getStackTrace()), stack.toString(),
                    appVersion(), busyWith, System.currentTimeMillis());
            noteWritten = true;
        }
        rememberThisRun();
    }

    private static String title(Throwable t) {
        String text = t.getMessage();
        return t.getClass().getSimpleName() + (text == null ? "" : ": " + text);
    }

    /** The first line that is our own code, or else simply the first line. */
    private static String placeInCode(StackTraceElement[] frames) {
        if (frames == null || frames.length == 0) return null;
        for (StackTraceElement f : frames) {
            if (f.getClassName().startsWith(context.getPackageName())) return f.toString();
        }
        return frames[0].toString();
    }

    // ------------------------------------------------------------------
    // 2. The app has just opened: ask Android why it closed last time
    // ------------------------------------------------------------------

    @RequiresApi(Build.VERSION_CODES.R)
    private static void noteRecentExits() throws IOException {
        ActivityManager am = context.getSystemService(ActivityManager.class);
        if (am == null) return;
        long lastCheck = readLastCheck(), newest = lastCheck;
        List<ApplicationExitInfo> exits = am.getHistoricalProcessExitReasons(null, 0, 0);
        int written = 0;
        for (ApplicationExitInfo exit : exits) {   // newest first
            if (exit.getTimestamp() <= lastCheck) continue;
            newest = Math.max(newest, exit.getTimestamp());
            // Only the app itself, not helper processes started beside it.
            if (!context.getPackageName().equals(exit.getProcessName())) continue;
            if (written >= MAX_NOTES) continue;
            try {
                if (noteExit(exit)) written++;
            } catch (Exception ignored) {
                // One unreadable record shouldn't hide the others.
            }
        }
        // Remember where we got to, so nothing is reported twice.
        if (newest > lastCheck) writeLastCheck(newest);
    }

    @RequiresApi(Build.VERSION_CODES.R)
    private static boolean noteExit(ApplicationExitInfo exit) throws JSONException, IOException {
        String[] run = findRun(exit.getPid(), exit.getTimestamp());
        String version = run == null || run[2].isEmpty() ? null : run[2];
        String busy = run == null ? "" : run[3];
        boolean alreadyNoted = run != null && run[4].equals("noted");
        String details = exit.getDescription() == null ? "" : exit.getDescription();
        long when = exit.getTimestamp();

        switch (exit.getReason()) {
            case ApplicationExitInfo.REASON_CRASH:
                if (alreadyNoted) return false;   // we caught this one ourselves
                writeNote("crash", "App crashed: " + details, null, details, version, busy, when);
                return true;
            case ApplicationExitInfo.REASON_CRASH_NATIVE:
                writeNote("crash", "Crash inside Android or the built-in browser: " + details,
                        null, details, version, busy, when);
                return true;
            case ApplicationExitInfo.REASON_INITIALIZATION_FAILURE:
                writeNote("crash", "App could not start: " + details, null, details, version, busy, when);
                return true;
            case ApplicationExitInfo.REASON_ANR:
                // "Application Not Responding": the user chose Close app, or Android did.
                // The message stays the same every time so the email can group freezes;
                // where it was stuck goes in source.
                List<String> stuckAt = readMainThread(exit);
                writeNote("freeze", "App froze and was closed", placeInTrace(stuckAt),
                        details + "\n" + join(stuckAt), version, busy, when);
                return true;
            case ApplicationExitInfo.REASON_LOW_MEMORY:
                return noteKilled("to free memory", details, version, busy, when);
            case ApplicationExitInfo.REASON_EXCESSIVE_RESOURCE_USAGE:
                return noteKilled("for using too much battery or memory", details, version, busy, when);
            case ApplicationExitInfo.REASON_SIGNALED:
                // Some phones record "closed to free memory" only as signal 9 (kill).
                return exit.getStatus() == 9
                        && noteKilled("without giving a reason", details, version, busy, when);
            default:
                return false;   // swiped away, Force stop, updated, closed normally...
        }
    }

    /** Android closing an idle app in the background is normal: only note it if it was busy. */
    private static boolean noteKilled(String why, String details, String version, String busy, long when)
            throws JSONException, IOException {
        if (busy.isEmpty()) return false;
        writeNote("killed", "Android closed the app " + why + " while " + busy, null, details, version, busy, when);
        return true;
    }

    /** Android's freeze record lists every thread. We only want "main", the one that was stuck. */
    @RequiresApi(Build.VERSION_CODES.R)
    private static List<String> readMainThread(ApplicationExitInfo exit) {
        List<String> lines = new ArrayList<>();
        try (InputStream in = exit.getTraceInputStream()) {
            if (in == null) return lines;
            BufferedReader reader = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8));
            boolean inMain = false;
            String line;
            for (int i = 0; i < 20000 && lines.size() < 40 && (line = reader.readLine()) != null; i++) {
                if (!inMain) {
                    inMain = line.startsWith("\"main\"");
                } else if (line.trim().isEmpty()) {
                    break;
                } else if (line.trim().startsWith("at ") || line.trim().startsWith("native:")) {
                    lines.add("  " + line.trim());
                }
            }
        } catch (Exception ignored) {
            // No details, but the freeze itself is still worth reporting.
        }
        return lines;
    }

    private static String placeInTrace(List<String> lines) {
        String first = null;
        for (String line : lines) {
            String t = line.trim();
            if (!t.startsWith("at ")) continue;
            if (t.startsWith("at " + context.getPackageName())) return t.substring(3);
            if (first == null) first = t.substring(3);
        }
        return first;
    }

    // ------------------------------------------------------------------
    // The notes: one small file each, in the app's private storage
    // ------------------------------------------------------------------

    /** Every note waiting on the phone, oldest first. Reading doesn't remove them. */
    static JSONArray readNotes() {
        JSONArray notes = new JSONArray();
        synchronized (LOCK) {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) noteRecentExits();
            } catch (Exception ignored) {
            }
            for (File file : noteFiles()) {
                try {
                    notes.put(new JSONObject(readFile(file)).put("id", file.getName()));
                } catch (Exception e) {
                    // Damaged (e.g. the phone died while writing): no use to anyone.
                    //noinspection ResultOfMethodCallIgnored
                    file.delete();
                }
            }
        }
        return notes;
    }

    /** Removes the notes error-report.js has safely taken over. */
    static void deleteNotes(List<String> ids) {
        synchronized (LOCK) {
            for (File file : noteFiles()) {
                //noinspection ResultOfMethodCallIgnored
                if (ids.contains(file.getName())) file.delete();
            }
        }
    }

    private static void writeNote(String kind, String message, String source, String stack,
                                  String version, String busy, long when) throws JSONException, IOException {
        JSONObject note = new JSONObject();
        note.put("kind", kind);
        note.put("message", cut(clean(message), MAX_MESSAGE));
        note.put("source", source == null ? JSONObject.NULL : cut(clean(source), 300));
        note.put("stack", cut(clean(stack), MAX_STACK));
        note.put("appVersion", version == null ? JSONObject.NULL : version);
        note.put("device", Build.MANUFACTURER + " " + Build.MODEL + ", Android " + Build.VERSION.RELEASE);
        note.put("busyWith", busy);
        note.put("happenedAt", when);

        File dir = notesDir();
        // Write under a temporary name first, so a half-written note never counts.
        File temp = new File(dir, "writing.tmp");
        writeFile(temp, note.toString());
        // The kind keeps two notes from the same moment apart.
        File done = new File(dir, String.format(java.util.Locale.ROOT, "%015d-%s.json", when, kind));
        if (!temp.renameTo(done)) throw new IOException("Could not save the note");

        // Keep the newest few: an app crashing over and over mustn't fill the phone.
        File[] all = noteFiles();
        for (int i = 0; i < all.length - MAX_NOTES; i++) {
            //noinspection ResultOfMethodCallIgnored
            all[i].delete();
        }
    }

    private static File notesDir() throws IOException {
        // "No backup": notes belong to this phone, so they aren't copied to a new one.
        File dir = new File(context.getNoBackupFilesDir(), FOLDER);
        if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("No folder for crash notes");
        return dir;
    }

    private static File[] noteFiles() {
        File[] files = null;
        try {
            files = notesDir().listFiles((dir, name) -> name.endsWith(".json"));
        } catch (IOException ignored) {
        }
        if (files == null) return new File[0];
        Arrays.sort(files);   // names start with the time, so this is oldest first
        return files;
    }

    private static File lastCheckFile() throws IOException { return new File(notesDir(), LAST_CHECK_FILE); }

    private static void writeLastCheck(long time) throws IOException {
        writeFile(lastCheckFile(), Long.toString(time));
    }

    private static long readLastCheck() throws IOException {
        try {
            return Long.parseLong(readFile(lastCheckFile()).trim());
        } catch (NumberFormatException e) {
            // Damaged: start again from now rather than re-report old closures.
            long now = System.currentTimeMillis();
            writeLastCheck(now);
            return now;
        }
    }

    private static void writeFile(File file, String text) throws IOException {
        try (FileOutputStream out = new FileOutputStream(file)) {
            out.write(text.getBytes(StandardCharsets.UTF_8));
            out.getFD().sync();   // really on the phone, not just on its way: we're about to be closed
        }
    }

    private static String readFile(File file) throws IOException {
        StringBuilder text = new StringBuilder();
        try (BufferedReader in = new BufferedReader(
                new InputStreamReader(new FileInputStream(file), StandardCharsets.UTF_8))) {
            String line;
            while ((line = in.readLine()) != null) text.append(line).append('\n');
        }
        return text.toString();
    }

    // ------------------------------------------------------------------
    // Small helpers
    // ------------------------------------------------------------------

    private static final Pattern EMAIL = Pattern.compile("[\\w.+%-]+@[\\w-]+(\\.[\\w-]+)+");
    // Everything after the "?" or "#" in a web address can hold sign-in codes.
    private static final Pattern URL_DETAILS = Pattern.compile("(\\w+://[^\\s?#\"']+)[?#][^\\s\"']*");
    private static final Pattern SIGN_IN_CODE = Pattern.compile("(?i)bearer\\s+\\S+|\\beyJ[\\w-]{10,}[\\w.-]*");
    // "lat": 32.1 / longitude=34.7
    private static final Pattern NAMED_POSITION = Pattern.compile(
            "(?i)\\b(lat|lng|lon|latitude|longitude)\\b([\"']?\\s*[=:]\\s*)[\"']?-?\\d+([.,]\\d+)?");
    // 32.08, 34.78 (two decimal numbers next to each other)
    private static final Pattern POSITION_PAIR = Pattern.compile(
            "(?<![\\d.])-?\\d{1,3}\\.\\d{2,}\\s*[,;/ ]\\s*-?\\d{1,3}\\.\\d{2,}(?![\\d.])");
    // 32.0853 on its own: four decimals or more is precise enough to be a position
    private static final Pattern PRECISE_NUMBER = Pattern.compile("(?<![\\d.])-?\\d{1,3}[.,]\\d{4,}(?![\\d.])");

    static String clean(String text) {
        if (text == null) return "";
        text = URL_DETAILS.matcher(text).replaceAll("$1?[removed]");
        text = SIGN_IN_CODE.matcher(text).replaceAll("[sign-in code removed]");
        text = EMAIL.matcher(text).replaceAll("[email removed]");
        text = NAMED_POSITION.matcher(text).replaceAll("$1$2[removed]");
        text = POSITION_PAIR.matcher(text).replaceAll("[position removed]");
        text = PRECISE_NUMBER.matcher(text).replaceAll("[number removed]");
        return text.trim();
    }

    private static String cut(String text, int max) {
        return text.length() <= max ? text : text.substring(0, max);
    }

    private static String join(List<String> lines) {
        StringBuilder all = new StringBuilder();
        for (String line : lines) all.append(line).append('\n');
        return all.toString();
    }

    private static String appVersion() {
        try {
            String v = context.getPackageManager().getPackageInfo(context.getPackageName(), 0).versionName;
            return v == null ? "" : v;
        } catch (Exception e) {
            return "";
        }
    }

    /** True only for builds run from Android Studio, never for a release build. */
    static boolean isTestBuild(Context ctx) {
        return (ctx.getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
    }
}
