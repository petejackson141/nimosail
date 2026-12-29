/* ============================================================
   HELP & ABOUT — About page, Contact us form, and the small info
   pages (What's new, Licence & copyright, Credits).

   Screens (index.html): #screen-about, #screen-contact, #screen-info.
   Settings has a "Help & About" group that links in here.

   ---- Fill these in when you have them ----
   Leaving any of them '' is safe: the matching row shows a
   "Coming soon" tag (manual / privacy / terms) or is hidden (email).

   17.11.2026: the "Download for Android" row (GitHub APK) and the in-app
   "Update available" check were removed. Android now comes from Google Play,
   which handles installs and updates.

   28.12.2026: a "Get it on Google Play" row was added to the web version's About
   page. It stays hidden until launch: see PLAY_STORE_LIVE below.
   ============================================================ */
const COPYRIGHT_HOLDER = 'Pete Jackson';
const COPYRIGHT_YEAR   = '2026–2027'; // first year to this year: update every January
const SUPPORT_EMAIL    = 'support@nimosail.app'; // 17.11.2026: was sailapp141@gmail.com; support@ forwards there (Cloudflare Email Routing)
// Always the live copy on GitHub Pages. To update the guide, replace
// docs/NimoSail-User-Guide.pdf with the new file (same name) and push.
// The button adds ?v=<app version> so phones fetch a fresh copy after each
// release instead of showing one they saved earlier (GitHub Pages lets them
// keep it for 10 minutes).
const USER_MANUAL_URL  = 'https://petejackson141.github.io/nimosail/NimoSail-User-Guide.pdf';
// 29.12.2026: the Hebrew guide, opened when the app is in Hebrew. Update it the same
// way: replace docs/NimoSail-User-Guide-Hebrew.pdf (same name) and go live.
const USER_MANUAL_URL_HE = 'https://petejackson141.github.io/nimosail/NimoSail-User-Guide-Hebrew.pdf';
const HOW_TO_URL       = 'https://nimosail.app/how-to'; // forwards to YouTube; change the target on the website, not here
const PRIVACY_URL      = 'https://petejackson141.github.io/nimosail/privacy.html';
const TERMS_URL        = 'https://petejackson141.github.io/nimosail/terms.html';
// The Google Play row. On launch day (planned 20 January 2027) change false to true and
// publish the web version. No new Android release is needed: the app itself never shows it.
const PLAY_STORE_LIVE  = false;
const PLAY_STORE_URL   = 'https://play.google.com/store/apps/details?id=com.nimosail.app';
/* ---------- What's new: the list, and the pop-up after an update ----------
   Newest first. For a release worth telling people about, copy this template to
   the TOP of the list and fill it in:

  { version: 'DD.MM.YYYY',
    items: [
      'First thing that is new.',
      'Second thing.'
    ] },

   - The pop-up shows the first four lines of the newest entry; Settings > About >
     What's new shows every line of every entry. Keep lines short, best news first.
   - version is also how a phone remembers what it has shown, so each release needs
     its own. Changing it later makes the pop-up appear again.
   - No entry for a release (small fixes only) = no pop-up.
   - Every item is written twice: items (English) and itemsHe (Hebrew), in the same
     order. Decided 29.12.2026. An entry without itemsHe shows in English.
   The entries from before the launch are kept in the App Bible. */
const WHATS_NEW = [
  { version: '28.12.2026',
    items: [
      'NimoSail now comes in Hebrew as well as English. Choose yours in Settings.',
      'On Android, you can now sign in with your Google account.',
      'Easier to read and use: clearer text, bigger buttons, and better support for large text and screen readers.',
      'Top speed is more accurate: a GPS wobble no longer makes it too high.',
      'Once you\'re signed in, the app opens with no signal, however long you\'ve been at sea.',
      'When you share a sail\'s PDF, your crew message is copied too, ready to paste into WhatsApp.'
    ],
    itemsHe: [
      'NimoSail זמינה עכשיו גם בעברית. אפשר לבחור שפה בהגדרות.',
      'ב־Android אפשר עכשיו להיכנס עם חשבון Google.',
      'קל יותר לקרוא ולהשתמש: טקסט ברור יותר, כפתורים גדולים יותר ותמיכה טובה יותר בטקסט מוגדל ובקוראי מסך.',
      'מהירות השיא מדויקת יותר: קפיצות בקליטת ה־GPS כבר לא מנפחות אותה.',
      'אחרי שנכנסתם לחשבון, האפליקציה נפתחת גם בלי קליטה, לא משנה כמה זמן אתם בים.',
      'כשמשתפים PDF של הפלגה, גם ההודעה לצוות מועתקת, מוכנה להדבקה ב־WhatsApp.'
    ] }
];
const WHATS_NEW_POPUP_MAX = 4;
const WHATS_NEW_SEEN_KEY = 'whats-new-seen'; // the version of the last entry this phone has shown

// One entry as a bullet list, in the app's language. lang and dir are set on the list so
// that an English list reads left to right and a screen reader uses the right voice.
function whatsNewListHtml(entry, max){
  const he = currentLang === 'he' && !!entry.itemsHe;
  const all = he ? entry.itemsHe : entry.items;
  const items = max ? all.slice(0, max) : all;
  return `<ul lang="${he ? 'he' : 'en'}" dir="${he ? 'rtl' : 'ltr'}">${items.map(i => `<li>${_esc(i)}</li>`).join('')}</ul>`;
}

// boot() calls this before the pop-up can appear. Someone who has only just installed
// NimoSail hasn't had an update, so the newest entry counts as already seen.
async function skipWhatsNewOnNewInstall(isNewInstall){
  if(!isNewInstall || !WHATS_NEW.length) return;
  if(await storeGet(WHATS_NEW_SEEN_KEY)) return; // signed out or reset, not a new install
  await storeSet(WHATS_NEW_SEEN_KEY, WHATS_NEW[0].version);
}

// Called once each time the app opens, after the start-up screen has gone (units.js).
async function showWhatsNewAfterUpdate(){
  const entry = WHATS_NEW[0];
  if(!entry || storageTier === 'memory') return; // nothing can be remembered: it would show every time
  if(await storeGet(WHATS_NEW_SEEN_KEY) === entry.version) return;
  // Never get in the way of a sail being recorded or edited, signing in, or anything
  // already open. It isn't marked as seen, so it waits for the next time the app opens.
  const busy = currentTrip
    || !document.getElementById('screen-home').classList.contains('active')
    || document.querySelector('.overlay.active, .welcome-gate.show, .cc-overlay');
  if(busy) return;
  document.getElementById('whatsNewList').innerHTML = whatsNewListHtml(entry, WHATS_NEW_POPUP_MAX);
  // Only offer "See all changes" when the full list has something the pop-up doesn't
  const hasMore = WHATS_NEW.length > 1 || entry.items.length > WHATS_NEW_POPUP_MAX;
  document.getElementById('whatsNewAllBtn').style.display = hasMore ? '' : 'none';
  openSheet('sheetWhatsNew');
  document.getElementById('whatsNewTitle').focus(); // screen readers start at the title
  await storeSet(WHATS_NEW_SEEN_KEY, entry.version); // seen, however it gets closed
}
function seeAllWhatsNew(){
  closeSheets();
  setTimeout(() => showInfoPage('whatsnew'), 60); // let closeSheets() finish stepping back first
}

/* ---------- small helpers ---------- */
function _esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function _soonTag(){ return '<span class="soon-tag">' + _esc(t('about.soon')) + '</span>'; }
function openExternalUrl(url){
  // In the Capacitor app, a _blank link opens in the phone's browser; on the web, a new tab.
  try{ window.open(url, '_blank', 'noopener'); }catch(e){ location.href = url; }
}

// Only where NimoSail can be installed from Google Play, or someone may be reading about it
// on a computer. Not inside the Android app (they already have it), and not on iPhone or iPad,
// which can't install it. An iPad calls itself a Mac, but a real Mac has no touch screen.
function showPlayStoreRow(){
  if(!PLAY_STORE_LIVE || isNativeApp()) return false;
  const ua = navigator.userAgent || '';
  const isIphoneOrIpad = /iPhone|iPad|iPod/.test(ua) || (/Mac OS X/.test(ua) && navigator.maxTouchPoints > 0);
  return !isIphoneOrIpad;
}

/* ---------- static bits filled in once at startup ---------- */
function initAboutPage(){
  document.querySelectorAll('.app-version-text').forEach(el => { el.textContent = t('about.version', {version: APP_VERSION}); });
  document.querySelectorAll('.support-email-text').forEach(el => { el.textContent = SUPPORT_EMAIL; });
  document.querySelectorAll('.manual-soon').forEach(el => { el.innerHTML = USER_MANUAL_URL ? '' : _soonTag(); });
  document.querySelectorAll('.privacy-soon').forEach(el => { el.innerHTML = PRIVACY_URL ? '' : _soonTag(); });
  document.querySelectorAll('.terms-soon').forEach(el => { el.innerHTML = TERMS_URL ? '' : _soonTag(); });
  document.getElementById('aboutPlayRow').style.display = showPlayStoreRow() ? '' : 'none';
  const emailRow = document.getElementById('aboutEmailRow');
  if(emailRow) emailRow.style.display = SUPPORT_EMAIL ? '' : 'none';
  const emailAlt = document.getElementById('contactEmailAlt');
  if(emailAlt) emailAlt.style.display = SUPPORT_EMAIL ? '' : 'none';
  const copy = document.getElementById('aboutCopyright');
  if(copy) copy.innerHTML = _esc(t('about.copyright', {year: isolateLtr(COPYRIGHT_YEAR), holder: COPYRIGHT_HOLDER})) + '<br>' + _esc(t('about.copyrightOwns', {holder: COPYRIGHT_HOLDER}));
}

/* ---------- Help links ---------- */
function openUserManual(){
  const url = currentLang === 'he' ? USER_MANUAL_URL_HE : USER_MANUAL_URL;
  if(!url){ showToast(t('about.manualSoon')); return; }
  openExternalUrl(url + '?v=' + encodeURIComponent(APP_VERSION));
}
function openHowToVideos(){
  openExternalUrl(HOW_TO_URL);
}
function openLegalLink(kind){
  const url = kind === 'privacy' ? PRIVACY_URL : TERMS_URL;
  if(!url){ showToast(kind === 'privacy' ? t('about.privacyLater') : t('about.termsLater')); return; }
  openExternalUrl(url);
}
// Opens the person's own email app: from the About page, "Prefer email?" on Contact us, or
// "Can't sign in?" on the welcome screen (Contact us can't be opened when signed out). The version, phone and language go under the message
// (26.12.2026), where they can be seen and deleted before sending. If the Contact us box is
// unticked, none of it is added, the version in the subject included.
function emailSupport(message){
  if(!SUPPORT_EMAIL) return;
  const includeDevice = document.getElementById('contactIncludeDevice').checked;
  const subject = includeDevice ? 'NimoSail ' + APP_VERSION : 'NimoSail';
  let body = message || '';
  if(includeDevice) body += `\n\n\n---\nNimoSail ${APP_VERSION} · ${deviceSummary()}`;
  body = body.replace(/\r?\n/g, '\r\n'); // email links need this kind of line break
  location.href = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}` + (body ? '&body=' + encodeURIComponent(body) : '');
}

/* ---------- info pages ---------- */
function showInfoPage(kind){
  const titleEl = document.getElementById('infoTitle');
  const bodyEl = document.getElementById('infoBody');
  let title = '', html = '';
  if(kind === 'whatsnew'){
    title = t('about.whatsNew');
    html = WHATS_NEW.map(r => `<h3>${_esc(r.version)}</h3>${whatsNewListHtml(r)}`).join('');
  } else if(kind === 'licence'){
    title = t('about.licence');
    html = `
      <h3>Copyright</h3>
      <p>© ${COPYRIGHT_YEAR} ${_esc(COPYRIGHT_HOLDER)}. All rights reserved.</p>
      <p>The NimoSail app, including its source code, design, graphics, text and the NimoSail name and logo, belongs to ${_esc(COPYRIGHT_HOLDER)}.</p>
      <h3>What you may do</h3>
      <p>You may install and use the app for your own sailing logbook.</p>
      <h3>What you may not do</h3>
      <p>Without written permission, you may not copy, modify, redistribute, resell or publish the app or its code, or reuse its design, graphics or name.</p>
      <h3>Your content</h3>
      <p>Your sails, photos, notes and profile remain yours.</p>
      <p class="muted">The app uses third-party open-source components, which keep their own licences. See Credits &amp; open-source licences.</p>`;
  } else if(kind === 'credits'){
    title = t('about.creditsTitle');
    html = `
      <h3>Maps</h3>
      <ul>
        <li>Maps © Mapbox</li>
        <li>Map data and place names © OpenStreetMap contributors (ODbL)</li>
        <li>Sea marks © OpenSeaMap</li>
      </ul>
      <h3>Weather</h3>
      <ul><li>Weather, marine and place data by <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo.com</a> (<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>). Some values are rounded or shown as words.</li></ul>
      <h3>Software</h3>
      <ul>
        <li>Mapbox GL JS (Mapbox Terms of Service)</li>
        <li>Capacitor (MIT)</li>
        <li>Capgo Social Login (<a href="https://www.mozilla.org/MPL/2.0/" target="_blank" rel="noopener">MPL 2.0</a>), <a href="https://github.com/Cap-go/capacitor-social-login" target="_blank" rel="noopener">source code</a></li>
        <li>mp4-muxer (MIT)</li>
        <li>Supabase JavaScript client (MIT)</li>
        <li>jsPDF (MIT)</li>
        <li>html2canvas (MIT)</li>
      </ul>
      <h3>Fonts</h3>
      <ul><li>Inter, Space Grotesk, Playfair Display, Libre Baskerville and Alex Brush, via Google Fonts (SIL Open Font Licence)</li>
        <li>Google Sans © 2025 The Google Sans Project Authors (SIL Open Font Licence)</li></ul>`;
  }
  titleEl.textContent = title;
  bodyEl.innerHTML = html;
  nav('info');
}

/* ---------- Contact us ---------- */
const CONTACT_PLACEHOLDERS = {   // translation keys — looked up with t() when shown
  feedback: 'contact.phFeedback',
  problem:  'contact.phProblem',
  idea:     'contact.phIdea',
  other:    'contact.phOther'
};
let contactState = { topic: 'feedback', screenshot: null, sending: false };

// What gets sent with a message, e.g. "Android 16 · SM-A155F · app · Hebrew". Always in
// English, because it is for whoever reads the message. iPhones don't reveal their model.
function deviceSummary(){
  const ua = navigator.userAgent || '';
  const isNative = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
  let os = 'Unknown device';
  const android = ua.match(/Android\s([\d.]+)/);
  const ios = ua.match(/(?:iPhone|iPad|iPod).*?OS\s([\d_]+)/);
  if(android) os = 'Android ' + android[1];
  else if(ios) os = 'iOS ' + ios[1].replace(/_/g, '.');
  else if(/Windows/.test(ua)) os = 'Windows';
  else if(/Mac OS X/.test(ua)) os = 'Mac';
  let model = '';
  const m = ua.match(/Android\s[\d.]+;\s([^;)]+)/);
  if(m) model = m[1].replace(/\s*Build\/.*$/, '').trim(); // "SM-A155F Build/BP4A…" -> "SM-A155F"
  if(model === 'K') model = ''; // Chrome's stand-in when it hides the model
  const language = currentLang === 'he' ? 'Hebrew' : 'English';
  return [os, model, isNative ? 'app' : 'web', language].filter(Boolean).join(' · ');
}

function openContact(topic){
  setContactTopic(topic || 'feedback');
  document.getElementById('contactDeviceLine').textContent = t('contact.deviceLine', {version: APP_VERSION, device: isolateLtr(deviceSummary())});
  nav('contact');
}
function setContactTopic(topic){
  contactState.topic = topic;
  document.querySelectorAll('#contactTopicChips .chip').forEach(c => c.classList.toggle('active', c.dataset.topic === topic));
  document.getElementById('contactMessage').placeholder = CONTACT_PLACEHOLDERS[topic] ? t(CONTACT_PLACEHOLDERS[topic]) : '';
}
async function onContactShotPicked(event){
  const file = event.target.files && event.target.files[0];
  event.target.value = ''; // so picking the same file again still fires
  if(!file) return;
  try{
    contactState.screenshot = await resizeImage(file, 1280, 0.7);
    document.getElementById('contactShotImg').src = contactState.screenshot;
    document.getElementById('contactShot').classList.add('show');
    document.getElementById('contactAttachBtn').style.display = 'none';
  }catch(e){
    showToast(t('contact.cantRead'));
  }
}
function removeContactShot(){
  contactState.screenshot = null;
  document.getElementById('contactShotImg').removeAttribute('src');
  document.getElementById('contactShot').classList.remove('show');
  document.getElementById('contactAttachBtn').style.display = '';
}
function resetContactForm(){
  document.getElementById('contactMessage').value = '';
  document.getElementById('contactIncludeDevice').checked = true;
  removeContactShot();
  setContactTopic('feedback');
}

async function sendContactMessage(){
  if(contactState.sending) return;
  const message = document.getElementById('contactMessage').value.trim();
  if(!message){ showToast(t('contact.writeFirst')); return; }
  const includeDevice = document.getElementById('contactIncludeDevice').checked;

  // Not signed in: fall back to email if there is one, otherwise ask them to sign in.
  if(!state.user){
    if(SUPPORT_EMAIL){ emailSupport(message); return; }
    showToast(t('contact.signInFirst'));
    return;
  }
  if(navigator.onLine === false){ showToast(t('contact.offline')); return; }

  const btn = document.getElementById('contactSendBtn');
  contactState.sending = true;
  btn.disabled = true; btn.textContent = t('contact.sending');
  try{
    const row = {
      user_id: state.user.id,
      email: state.user.email || null,
      topic: contactState.topic,
      message,
      app_version: includeDevice ? APP_VERSION : null,
      device: includeDevice ? deviceSummary() : null,
      screenshot: contactState.screenshot || null
    };
    const { error } = await getSupabaseClient().from('feedback').insert(row);
    if(error) throw error;
    resetContactForm();
    showToast(t('contact.sent'));
    nav('about');
  }catch(e){
    console.warn('feedback send failed', e);
    showToast(t('contact.failed'));
  }finally{
    contactState.sending = false;
    btn.disabled = false; btn.textContent = t('contact.send');
  }
}

initAboutPage();
setContactTopic('feedback');
