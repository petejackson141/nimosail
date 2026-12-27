// ===== error-report.js =====
// CRASH / ERROR REPORTING (02.11.2026)
//
// Loaded first (right after the Supabase library) so it can catch problems in
// every other file. When something goes wrong it quietly saves a short
// technical report to the error_reports table (supabase/error-reports.sql):
//   * 'error'   — a JavaScript error nobody caught (a button that does nothing)
//   * 'promise' — the same, inside something that was waiting (a fetch, a save)
//   * 'logged'  — a failure the app DID catch and wrote to the console with
//                 console.error (e.g. "send sail failed"), so we see those too
// and, in the Android app (26.12.2026), what closed the whole app last time:
//   * 'crash'   — the app crashed
//   * 'freeze'  — the app stopped responding and was closed
//   * 'killed'  — Android closed it while a sail was being recorded
// A closing app can't send anything, so the Android side leaves a note on the
// phone (android/.../crash/CrashCatcher.java) and collectCrashNotes() below
// picks it up the next time the app opens.
// Each report: the message, where in the code, app version, Android/web,
// device type and which screen was open. Never sails, photos or positions.
//
// Rules so it never gets in the way:
//   * nothing is shown to the person, and this file can never break the app
//     (everything is wrapped in try/catch)
//   * the same problem is only sent once per session (a repeat count is kept)
//   * at most 20 reports per session
//   * no-signal failures ("Failed to fetch" etc.) are ignored, not reported
//     (09.12.2026), so being out of range never triggers an error email
//   * reports wait on the phone while offline or signed out, and are sent
//     when the app is next online and signed in (at most 30 kept waiting)
//   * Google Play also counts crashes itself (Play Console -> Android vitals),
//     but only for people who installed from Google Play and agreed to share.
//
// To read them: Supabase -> Table Editor -> error_reports, or the query at the
// top of supabase/error-reports.sql.

(function(){
  const QUEUE_KEY = 'errorReportQueue';
  const MAX_PER_SESSION = 20, MAX_QUEUED = 30;
  const seen = new Map();   // message+source -> the queued report (for repeat counts)
  let sentThisSession = 0, flushing = false;

  // Noise that isn't ours to fix: browser quirks, extensions, cross-origin "Script error."
  // Last entry (09.12.2026): a request that never reached the server because
  // there was no signal (e.g. out at sea) — not a bug, so it never goes in the
  // log or the daily error email, wherever in the app it happens. Same wording
  // as isNetworkError() in helpers.js: Chrome/Android "Failed to fetch",
  // Firefox "NetworkError", Safari/iOS "Load failed", "Network request failed".
  const IGNORE = [/ResizeObserver loop/i, /^Script error\.?$/i, /chrome-extension:|moz-extension:/i, /Non-Error promise rejection captured/i,
                  /Failed to fetch|NetworkError|Load failed|Network request failed/i,
                  // Closing Google's sign-in box (27.12.2026): Capacitor logs it itself in test builds.
                  /USER_CANCELLED/];

  const cut = (s, n)=> s==null ? null : String(s).slice(0, n);
  function platform(){
    try{ return (window.Capacitor && Capacitor.getPlatform && Capacitor.getPlatform()) || 'web'; }catch(e){ return 'web'; }
  }
  function screenName(){
    try{
      const open = [...document.querySelectorAll('.sheet')].find(s=>s.style.display==='block');
      const scr = document.querySelector('.screen.active');
      return cut([scr && scr.id, open && open.id].filter(Boolean).join(' > ') || null, 60);
    }catch(e){ return null; }
  }
  function appVersion(){ try{ return typeof APP_VERSION !== 'undefined' ? APP_VERSION : null; }catch(e){ return null; } }
  function readQueue(){ try{ return JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]'); }catch(e){ return []; } }
  function writeQueue(q){ try{ localStorage.setItem(QUEUE_KEY, JSON.stringify(q.slice(-MAX_QUEUED))); }catch(e){} }

  function describe(x){
    if(x == null) return '';
    if(x instanceof Error) return (x.name && x.name!=='Error' ? x.name+': ' : '') + x.message;
    if(typeof x === 'object'){
      if(x.message) return String(x.message) + (x.code ? ' ('+x.code+')' : '');
      try{ return JSON.stringify(x); }catch(e){ return String(x); }
    }
    return String(x);
  }

  function record(kind, message, source, stack){
    try{
      message = cut((message || '').trim(), 1000);
      if(!message || IGNORE.some(r=>r.test(message) || (source && r.test(source)))) return;
      const key = kind+'|'+message+'|'+(source||'');
      if(seen.has(key)){ const r = seen.get(key); if(r.repeats < 1000) r.repeats++; writeQueueFromSeen(); return; }
      if(seen.size >= MAX_PER_SESSION) return;
      const report = {
        kind, message, source: cut(source, 300), stack: cut(stack, 4000),
        screen: screenName(), app_version: appVersion(), platform: platform(),
        device: cut(navigator.userAgent, 200), happened_at: new Date().toISOString(), repeats: 1
      };
      seen.set(key, report);
      const q = readQueue(); q.push(report); writeQueue(q);
      setTimeout(flush, 2000); // a moment later, so a burst of errors goes in one send
    }catch(e){ /* never let reporting itself cause trouble */ }
  }
  // Keep the waiting copies' repeat counts in step (only matters if not yet sent).
  function writeQueueFromSeen(){
    try{
      const q = readQueue();
      q.forEach(r=>{ const s = seen.get(r.kind+'|'+r.message+'|'+(r.source||'')); if(s) r.repeats = s.repeats; });
      writeQueue(q);
    }catch(e){}
  }

  async function flush(){
    if(flushing) return;
    try{
      if(navigator.onLine === false) return;
      if(typeof state === 'undefined' || !state.user || typeof getSupabaseClient !== 'function') return; // signed out: wait
      const q = readQueue();
      if(!q.length || sentThisSession >= MAX_PER_SESSION) return;
      flushing = true;
      const batch = q.slice(0, MAX_PER_SESSION - sentThisSession);
      const { error } = await getSupabaseClient().from('error_reports').insert(batch);
      if(!error){
        sentThisSession += batch.length;
        writeQueue(readQueue().slice(batch.length));
      } else if(/error_reports|relation|permission|schema cache/i.test(error.message || '')){
        writeQueue([]); // table not set up yet: drop them rather than pile up
      }
    }catch(e){ /* offline / not ready — they stay waiting */ }
    finally{ flushing = false; }
  }

  // 1. errors nobody caught
  window.addEventListener('error', ev=>{
    if(ev.target && ev.target !== window && ev.target.tagName) return; // a missing image etc., not code
    const src = ev.filename ? `${ev.filename.replace(location.origin, '')}:${ev.lineno||0}:${ev.colno||0}` : null;
    record('error', describe(ev.error) || ev.message, src, ev.error && ev.error.stack);
  });
  window.addEventListener('unhandledrejection', ev=>{
    const r = ev.reason;
    record('promise', describe(r), null, r && r.stack);
  });

  // 2. failures the app caught and logged with console.error
  const origError = console.error.bind(console);
  console.error = function(...args){
    origError(...args);
    try{
      const err = args.find(a=>a instanceof Error);
      const text = args.map(describe).filter(Boolean).join(' ');
      record('logged', text, null, err && err.stack);
    }catch(e){}
  };

  // 3. crashes that closed the whole app (Android app only). The notes the
  // Android side left on the phone join the same queue as everything else.
  const TAKEN_KEY = 'crashNotesTaken';   // ids already queued, so none is sent twice
  function readTaken(){ try{ return JSON.parse(localStorage.getItem(TAKEN_KEY) || '[]'); }catch(e){ return []; } }

  async function collectCrashNotes(){
    try{
      const catcher = window.Capacitor && Capacitor.Plugins && Capacitor.Plugins.CrashCatcher;
      if(!catcher || platform() !== 'android') return; // web version, or iPhone (no catcher there yet)
      const { notes, testBuild } = await catcher.getNotes();
      if(testBuild) showCrashTests(catcher);
      if(!notes || !notes.length) return;

      const taken = readTaken();
      const fresh = notes.filter(n=>!taken.includes(n.id));
      if(fresh.length){
        const q = readQueue();
        fresh.forEach(n=> q.push({
          kind: n.kind, message: cut(n.message, 1000) || 'App closed unexpectedly',
          source: cut(n.source, 300), stack: cut(n.stack, 4000),
          screen: cut(n.busyWith, 60) || null,   // no screen to name, so: what it was busy with
          app_version: cut(n.appVersion, 40),    // the version that crashed, which may be older than this one
          platform: 'android', device: cut(n.device, 200),
          happened_at: new Date(n.happenedAt).toISOString(), repeats: 1
        }));
        writeQueue(q);
        localStorage.setItem(TAKEN_KEY, JSON.stringify(taken.concat(fresh.map(n=>n.id)).slice(-20)));
        setTimeout(flush, 2000);
      }
      // Android can take a few seconds to really save what we just stored. If
      // the app crashed again before then, both the queue and the note would be
      // gone, so the notes are only deleted a little later.
      const ids = notes.map(n=>n.id);
      setTimeout(()=>{ catcher.deleteNotes({ids}).catch(()=>{}); }, 15000);
    }catch(e){ /* the notes stay on the phone for next time */ }
  }

  // Test buttons at the bottom of Settings (index.html, #crashTests). Only in
  // builds run from Android Studio: the Android side decides, and refuses to
  // run the tests in a release build even if the buttons were made visible.
  function showCrashTests(catcher){
    const box = document.getElementById('crashTests');
    if(!box) return;
    const run = (id, test)=>{
      const b = document.getElementById(id);
      if(b) b.onclick = ()=> test().catch(()=>{ if(typeof showToast === 'function') showToast('Start a sail first, then try again'); });
    };
    run('crashTestApp', ()=>catcher.testCrash({}));
    run('crashTestGps', ()=>catcher.testCrash({thread: 'SailTrackerGps'})); // the thread's name in SailTrackerService.java
    run('crashTestFreeze', ()=>catcher.testFreeze());
    box.style.display = 'block';
  }
  window.addEventListener('load', ()=>setTimeout(collectCrashNotes, 1500));

  // 4. send what's waiting: on start-up, when back online, when the app comes
  // back on screen, and every minute while anything is waiting. (Android's
  // in-app browser doesn't always announce "back online", so the regular
  // check matters — it only reads the phone's own list, so it costs nothing.)
  window.addEventListener('online', ()=>setTimeout(flush, 3000));
  window.addEventListener('load', ()=>setTimeout(flush, 8000));
  document.addEventListener('visibilitychange', ()=>{ if(document.visibilityState === 'visible') setTimeout(flush, 3000); });
  setInterval(()=>{ if(readQueue().length) flush(); }, 60 * 1000);
  window.flushErrorReports = flush; // e.g. after signing in
})();
