// ===== journey.js =====
// Everything about recording and logging a sail, from Home to the saved entry.
//
// One screen (#screen-active) is used three ways: a live GPS journey
// (beginJourney), logging a past sail by hand (beginManualJourney) and editing
// a saved sail (editTrip). currentTrip (state-core.js) holds whichever is open.
//
// What's in here, top to bottom:
//   * Home: the stats tiles and the "Last Sail" card (renderHomeStats)
//   * the log form: weather fields and their auto-fill at Cast Off (Open-Meteo),
//     the auto place name (OpenStreetMap's Nominatim), the per-entry unit switch,
//     the crew and skipper pickers, the date/time picker (dtOpen) and photos
//   * GPS recording:
//       - Android app: our own SailTracker plugin (android/.../tracking/) records
//         with the screen off and stores every fix; drainSailTrackerFixes()
//         collects them in batches
//       - web / iPhone: the browser's watchPosition, only while the screen is on
//     Every fix, from either source, goes through onFix -> acceptFix -> commitFix:
//     accuracy check, jump filter (the speed limit set by the boat icon,
//     track-icons.js), then distance with the haversine formula.
//   * ending a journey (endJourney; the last waiting SailTracker fixes are
//     collected first, 05.11.2026) and saving (finalizeSaveTrip), which also
//     queues the "Weather on the water" report (sail-weather.js) and cloud sync.
// How the Code Works walks through the GPS and saving parts line by line.

// "Last Sail" card under the Home buttons: the most recent sail by sail date
// (same ordering as History — not by when the entry was saved), tapping it opens
// that sail's detail screen. Called from renderHomeStats(), which already runs
// everywhere the trip list changes (save, delete, edit, sync, language switch).
function renderLastSail(){
  const wrap = document.getElementById('lastSailWrap');
  if(!wrap) return;
  if(!state.tripIndex.length){ wrap.innerHTML = ''; return; }
  const last = state.tripIndex.slice().sort((a,b)=>new Date(b.date)-new Date(a.date))[0];
  const dateStr = new Date(last.date).toLocaleDateString(currentLocale(), {day:'numeric', month:'short', year:'numeric'});
  // <bdi> keeps each part whole: in Hebrew, "14.6 NM" and "3ש 0ד" side by side got mixed together
  const meta = [fmtDistance(last.distanceNm||0), last.elapsedSeconds ? fmtDuration(last.elapsedSeconds) : '', dateStr, last.place ? escapeHtml(last.place) : '']
    .filter(Boolean).map(bdi).join(' · ');
  wrap.innerHTML = `<div class="nt-last-sail" role="button" tabindex="0" onclick="openTripDetail('${safeId(last.id)}','home')">
    <span class="nt-ls-pin" aria-hidden="true">📍</span>
    <div class="nt-ls-text">
      <div class="nt-ls-label">${t('home.lastSail')}</div>
      <div class="nt-ls-title">${escapeHtml(tripName(last.title) || t('detail.tripFallback'))}</div>
      <div class="nt-ls-meta">${meta}</div>
    </div>
    ${last.coverPhoto ? `<img class="nt-ls-thumb" src="${safeSrc(last.coverPhoto)}" alt="">` : ''}
    <svg class="nt-ls-chev" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>
  </div>`;
}
function renderHomeStats(){
  refreshProfileIfVisible(); // Profile stats + posts follow the trip list too
  renderLastSail();
  const el = document.getElementById('homeStatsStrip');
  if(!state.tripIndex.length){ el.innerHTML=''; return; }
  const nm = state.tripIndex.reduce((s,t)=>s+(t.distanceNm||0),0);
  const secs = state.tripIndex.reduce((s,t)=>s+(t.elapsedSeconds||0),0);
  // Two separate cards, not one merged box — see the Home mockup work this followed.
  el.innerHTML = `<div class="nt-stats">
    <div class="nt-stat-cell"><div class="nt-stat-label">${t('resume.totalSails')}</div><div class="nt-stat-value">${state.tripIndex.length}</div></div>
    <div class="nt-stat-cell"><div class="nt-stat-label">${t('home.distanceLogged')}</div><div class="nt-stat-value">${nm.toFixed(1)}<span class="nt-stat-unit"> ${t('unit.nm')}</span></div></div>
  </div>`;
}

/* ============================================================
   START / ACTIVE JOURNEY
   The "screen-active" HTML section does triple duty: a live GPS-tracked
   journey, a manually-entered past sail, and editing an existing trip all
   share this one screen and form — see beginJourney/beginManualJourney/editTrip
   below for how each mode sets it up differently.
   ============================================================ */
function populateBoatSelects(){
  const opts = state.boats.length
    ? `<option value="" disabled selected>${t('sheet.chooseBoatOpt')}</option>` + state.boats.map(b=>`<option value="${b.id}">${escapeHtml(b.name)}</option>`).join('')
    : `<option value="">${t('sheet.noBoatsOpt')}</option>`;
  document.getElementById('startBoatSelect').innerHTML = opts;
  document.getElementById('activeBoatSelect').innerHTML = opts;
}
async function openStartJourneySheet(){
  if(currentTrip){
    if(await confirmDialog('journeyInProgress', {icon:'pin'})){
      nav('active');
      return;
    }
    return;
  }
  populateBoatSelects();
  openSheet('sheetStartJourney');
}
/* ---- weather slider labels & the per-entry unit toggle ----
   Sliders (windSpeed, gusts) always STORE kts internally regardless of what's
   displayed — activeUnitSystem only changes the label text via fmtSpeed(). This
   keeps the data model simple: one canonical unit, converted for display only. */
function updateWindSpeedLabel(){
  const kts = parseFloat(document.getElementById('windSpeed').value)||0;
  document.getElementById('windSpeedVal').textContent = kts===0 ? `0 ${speedUnitLabel(activeUnitSystem)} (${t('sea.calm')})` : fmtSpeed(kts, activeUnitSystem);
}
function updateWaveHeightLabel(){
  const v = parseFloat(document.getElementById('waveHeight').value).toFixed(1);
  document.getElementById('waveHeightVal').textContent = v+' m';
}
function updateTempLabel(){
  const v = document.getElementById('temp').value;
  document.getElementById('tempVal').textContent = v+'°C';
}
// The ± button next to the temperature box (09.12.2026). Number keyboards on
// Samsung and iPhone have no minus key, so: type 5, tap ±, and it becomes −5
// (tap again for 5). Kept inside the box's own range (−20 to 50 °C).
function toggleTempSign(){
  const el = document.getElementById('temp');
  const v = parseFloat(el.value);
  if(!v) return;                       // empty or 0: nothing to flip
  const min = parseFloat(el.min), max = parseFloat(el.max);
  el.value = Math.max(min, Math.min(max, -v));
  updateTempLabel();
}
function updateGustsLabel(){
  const kts = parseFloat(document.getElementById('gusts').value)||0;
  document.getElementById('gustsVal').textContent = fmtSpeed(kts, activeUnitSystem);
}
/* ---- auto-fill weather at Cast Off ----
   Pre-fills the wind/wave/sky fields above from live conditions at the
   boat's current position, using Open-Meteo (free, no API key —
   https://open-meteo.com) — one call to their general forecast API for
   wind/temp/sky, one to their marine API for wave height/direction. This is
   a ONE-TIME snapshot taken at the moment of Cast Off, not a live feed: the
   fields stay ordinary editable sliders/dropdowns afterward, exactly as if
   the sailor had set them by hand, so anything here can still be corrected
   before or after the sail.
   Note: gusts don't get their own direction field, here or in the weather
   data itself — a gust is a brief spike in speed within the SAME prevailing
   wind, not an independently measured direction, so gust speed is shown
   alongside the one wind direction rather than a fabricated second value.
   Best-effort: if there's no connectivity yet at the dock, or geolocation
   fails, this silently leaves the fields at their normal defaults — it
   never blocks or interrupts Cast Off. */
function degToCompass8(deg){
  if(deg==null || isNaN(deg)) return null;
  const dirs = ['N','NE','E','SE','S','SW','W','NW'];
  return dirs[Math.round((((deg%360)+360)%360)/45)%8];
}
function weatherCodeToSky(code){
  if(code==null) return null;
  if(code===0) return 'Clear / Sunny';
  if(code===1 || code===2) return 'Partly Cloudy';
  if(code===3) return 'Cloudy';
  if(code===45 || code===48) return 'Fog';
  if(code>=51 && code<=67) return 'Rain';
  if(code>=71 && code<=77 || code===85 || code===86) return 'Snow';
  if(code>=80 && code<=82) return 'Rain';
  if(code>=95) return 'Thunderstorm';
  return null;
}
function waveHeightToSeaState(m){
  if(m==null || isNaN(m)) return null;
  if(m<0.5) return 'Calm';
  if(m<1.25) return 'Slight';
  if(m<2.5) return 'Moderate';
  if(m<4) return 'Rough';
  return 'Very Rough';
}
/* ---------- auto place name (30.10.2026) ----------
   Fills the "Place" field from where the sail started, e.g. "Tel Aviv Marina".
   Uses OpenStreetMap's free place lookup (Nominatim). Chosen over Mapbox's
   lookup because Mapbox's free lookups may not be saved, and we save the place
   with the sail; OpenStreetMap's may, with credit (shown on the About page).
   Their rules: no more than one lookup a second and identify the app — we do
   one lookup per sail, and send the app's contact email.
   It never overwrites anything the sailor typed: it only fills an EMPTY field,
   and only if it's still empty when the answer comes back.
   Called on a live sail's first GPS fix, after a GPX import, and when editing
   an older tracked sail that has no place yet. */
const PLACE_LOOKUP_EMAIL = 'sailapp141@gmail.com';
let placeLookupBusy = false;
async function lookupPlaceName(lat, lng){
  const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}`
    + `&zoom=17&addressdetails=1&accept-language=${encodeURIComponent(currentLang||'en')}&email=${encodeURIComponent(PLACE_LOOKUP_EMAIL)}`;
  const ctrl = new AbortController();
  const timer = setTimeout(()=>ctrl.abort(), 8000);
  try{
    const res = await fetch(url, { signal: ctrl.signal });
    if(!res.ok) return null;
    return placeNameFromLookup(await res.json());
  } catch(e){ return null; } // offline / slow signal at the dock — just leave the field empty
  finally { clearTimeout(timer); }
}
// Turns the lookup's answer into a short name: the named spot (marina, club,
// beach…) plus the town, e.g. "Herzliya Marina" or "Sdot Yam Beach, Caesarea".
// If the spot's name already contains the town, the town isn't repeated.
// No named spot nearby → just the town.
function placeNameFromLookup(j){
  if(!j || j.error) return null;
  const a = j.address || {};
  const town = a.city || a.town || a.village || a.suburb || a.municipality || a.county || '';
  // Road and house names aren't useful as a sailing place.
  const roadish = ['highway','building','place'].includes(j.category) || /^(road|house|residential|yes)$/.test(j.type||'');
  const spot = (!roadish && j.name) ? j.name.trim() : '';
  let name;
  // "Tel Aviv-Yafo" → "tel aviv", so "Tel Aviv Marina" counts as already naming the town.
  const townCore = town.split(/[-–,(]/)[0].trim().toLowerCase();
  if(spot && town && !spot.toLowerCase().includes(townCore)) name = `${spot}, ${town}`;
  else name = spot || town;
  return name ? name.slice(0, 80) : null;
}
async function autoFillPlaceFrom(lat, lng){
  const field = document.getElementById('tripPlace');
  if(!field || field.value.trim() || placeLookupBusy || lat==null || lng==null) return;
  placeLookupBusy = true;
  try{
    const name = await lookupPlaceName(lat, lng);
    // Still empty and still the same sail? Then fill it in.
    if(name && currentTrip && !field.value.trim()){
      field.value = name;
      currentTrip.place = name;
      if(typeof saveActiveTripCheckpoint === 'function') saveActiveTripCheckpoint();
    }
  } finally { placeLookupBusy = false; }
}

function autoFillWeatherAtCastOff(){
  if(!('geolocation' in navigator)) return;
  navigator.geolocation.getCurrentPosition(
    (pos)=> applyAutoWeather(pos.coords.latitude, pos.coords.longitude),
    ()=>{}, // no position yet (no signal at the dock) — fields just keep their defaults
    {enableHighAccuracy:true, timeout:15000, maximumAge:60000}
  );
}
async function applyAutoWeather(lat, lng){
  try{
    const [wxRes, marineRes] = await Promise.all([
      fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=temperature_2m,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m&wind_speed_unit=kn`),
      fetch(`https://marine-api.open-meteo.com/v1/marine?latitude=${lat}&longitude=${lng}&current=wave_height,wave_direction`)
    ]);
    // currentTrip may have been discarded/ended while these requests were in
    // flight — bail out rather than filling in a form that's no longer live.
    if(!currentTrip || currentTrip.isManual) return;
    const wx = wxRes.ok ? (await wxRes.json()).current : null;
    const marine = marineRes.ok ? (await marineRes.json()).current : null;
    let filledAny = false;
    if(wx){
      const dir = degToCompass8(wx.wind_direction_10m);
      if(dir){ document.getElementById('windDir').value = dir; filledAny = true; }
      if(wx.wind_speed_10m!=null){ document.getElementById('windSpeed').value = Math.max(0,Math.min(19,Math.round(wx.wind_speed_10m))); updateWindSpeedLabel(); filledAny = true; }
      if(wx.wind_gusts_10m!=null){ document.getElementById('gusts').value = Math.max(0,Math.min(40,Math.round(wx.wind_gusts_10m))); updateGustsLabel(); filledAny = true; }
      if(wx.temperature_2m!=null){ document.getElementById('temp').value = Math.max(-20,Math.min(50,Math.round(wx.temperature_2m))); updateTempLabel(); filledAny = true; }
      const sky = weatherCodeToSky(wx.weather_code);
      if(sky){ document.getElementById('sky').value = sky; filledAny = true; }
    }
    if(marine){
      const dir = degToCompass8(marine.wave_direction);
      if(dir){ document.getElementById('waveDir').value = dir; filledAny = true; }
      if(marine.wave_height!=null){
        document.getElementById('waveHeight').value = Math.max(0,Math.min(5,marine.wave_height)).toFixed(1);
        updateWaveHeightLabel();
        const seaState = waveHeightToSeaState(marine.wave_height);
        if(seaState){ document.getElementById('seaState').value = seaState; }
        filledAny = true;
      }
    }
    if(filledAny){
      const bits = [];
      const skyVal = document.getElementById('sky').value;
      if(skyVal) bits.push(`${skyIcon(skyVal)} ${skyLabel(skyVal)}`);
      if(wx && wx.wind_direction_10m!=null) bits.push(`💨 ${compassLabel(document.getElementById('windDir').value)} ${fmtSpeed(parseFloat(document.getElementById('windSpeed').value)||0, activeUnitSystem)}`);
      if(marine && marine.wave_height!=null) bits.push(`🌊 ${document.getElementById('waveHeight').value}m`);
      if(wx && wx.temperature_2m!=null) bits.push(`🌡 ${document.getElementById('temp').value}°C`);
      showWeatherAutoFillBanner(bits.join(' · '));
    }
  }catch(e){ /* no connectivity or the request failed — fields just keep their defaults */ }
}
function showWeatherAutoFillBanner(summary){
  const banner = document.getElementById('weatherAutoFillBanner');
  if(!banner) return;
  document.getElementById('weatherAutoFillText').textContent = t('active.weatherAutoFillBanner', {summary});
  banner.style.display = 'flex';
}
function dismissWeatherAutoFillBanner(){
  const banner = document.getElementById('weatherAutoFillBanner');
  if(banner) banner.style.display = 'none';
}
// Tapping the banner (not its ✕) jumps straight to the weather fields it's
// describing, since they sit well below the fold on this screen.
function scrollToLogEntryWeather(event){
  if(event && event.target.closest('.dismiss')) return;
  const el = document.getElementById('sky');
  if(el) el.scrollIntoView({behavior:'smooth', block:'center'});
}
// The little ⚓/🌍 switch on the log screen. Unlike wind speed/gusts (which
// stay in kts and only relabel), the distance fields hold whatever unit is
// currently selected — so flipping here has to actually convert their typed
// values, not just relabel them.
function toggleLogUnitSystem(){
  const from = activeUnitSystem;
  const to = from==='metric' ? 'nautical' : 'metric';
  // NM<->km and kts<->km/h share the same 1.852 factor, so distance and speed
  // fields can all run through the same conversion loop.
  ['manualDistance','pastDistance','pastAvgSpeed','pastMaxSpeed'].forEach(id=>{
    const el = document.getElementById(id);
    const v = parseFloat(el.value);
    if(!isNaN(v)){
      const canonical = from==='metric' ? v/NM_TO_KM : v;
      el.value = (to==='metric' ? canonical*NM_TO_KM : canonical).toFixed(1);
    }
  });
  activeUnitSystem = to;
  refreshLogUnitsUI();
}
// Refreshes the avg/max speed + distance stat cards on the active screen to
// match activeUnitSystem. Called after every GPS fix and whenever units flip.
// BUG FIX (see notes): fmtSpeed/fmtDistance default to the app-wide Settings unit
// when no 'sys' argument is passed. On the log screen specifically we must pass
// activeUnitSystem explicitly, or the local ⚓/🌍 toggle silently does nothing.
function updateLiveStatDisplays(){
  if(!currentTrip) return;
  document.getElementById('avgSpeedDisplay').innerHTML = fmtSpeed(currentTrip.avgSpeed||0, activeUnitSystem).replace(' ', '<span class="stat-unit"> ')+'</span>';
  document.getElementById('maxSpeedDisplay').innerHTML = fmtSpeed(currentTrip.maxSpeed||0, activeUnitSystem).replace(' ', '<span class="stat-unit"> ')+'</span>';
  document.getElementById('distDisplay').innerHTML = fmtDistance(currentTrip.distanceNm||0, activeUnitSystem).replace(' ', '<span class="stat-unit"> ')+'</span>';
}
// Re-renders every unit-dependent label on the log screen at once — call this
// after seeding activeUnitSystem at the start of a journey/entry/edit.
function refreshLogUnitsUI(){
  const sys = activeUnitSystem;
  const label = sys==='metric' ? t('unit.metric') : t('unit.nautical');
  const knob = sys==='metric' ? '🌍' : '⚓';
  // Two visible instances of the same toggle — one under the live stat-grid, one
  // under the manual/edit distance field — both drive the same activeUnitSystem.
  document.getElementById('logUnitsKnobLive').textContent = knob;
  document.getElementById('logUnitsLabelLive').textContent = label;
  document.getElementById('logUnitsKnobPast').textContent = knob;
  ['logUnitsKnobLive','logUnitsKnobPast'].forEach(id=> document.getElementById(id).parentElement.setAttribute('aria-checked', String(sys==='metric')));
  document.getElementById('logUnitsLabelPast').textContent = label;
  document.getElementById('manualDistanceLabel').textContent = t('active.manualDistanceLabel', {unit: distUnitLabel(sys)});
  document.getElementById('pastDistanceLabel').textContent = t('active.distanceUnitLabel', {unit: distUnitLabel(sys)});
  document.getElementById('pastAvgSpeedLabel').textContent = t('active.avgSpeedUnitLabel', {unit: speedUnitLabel(sys)});
  document.getElementById('pastMaxSpeedLabel').textContent = t('active.maxSpeedUnitLabel', {unit: speedUnitLabel(sys)});
  updateWindSpeedLabel();
  updateGustsLabel();
  updateLiveStatDisplays();
}
/* ---- crew picker: only crew explicitly added to THIS trip show on the log
   screen (not the whole roster) — see renderAddedCrewChips vs renderCrewPickList ---- */
const SKIPPER_SELF_ID = 'self'; // sentinel id for "me" (state.profile), distinct from any crew uid()
// Resolves a crewIds/skipperId entry to a displayable {name,photo}. Handles
// the SKIPPER_SELF_ID sentinel (the profile owner, offered as a locked pick
// in both the crew and skipper pickers) as well as real saved crew members.
function crewMemberById(id){
  if(!id) return null;
  if(id===SKIPPER_SELF_ID) return { name: state.profile.name||t('default.sailorName'), photo: state.profile.avatar||'' };
  return state.crew.find(c=>c.id===id) || null;
}
function renderAddedCrewChips(){
  const row = document.getElementById('addedCrewRow');
  const added = (currentTrip?.crewIds||[]).map(id=>{ const m = crewMemberById(id); return m ? {...m, id} : null; }).filter(Boolean);
  if(!added.length){ row.innerHTML = `<p style="font-size:12.5px;">${escapeHtml(t('active.noCrewYet'))}</p>`; return; }
  row.innerHTML = added.map(c=>`
    <div class="crew-chip active">
      <img src="${safeSrc(c.photo||placeholderAvatar())}" alt=""><span>${escapeHtml(c.name)}</span>
      <button type="button" class="rm" onclick="removeAddedCrew('${c.id}')" aria-label="${t('a11y.remove', {name: escapeHtml(c.name)})}">✕</button>
    </div>`).join('');
}
function removeAddedCrew(id){
  currentTrip.crewIds = (currentTrip.crewIds||[]).filter(cid=>cid!==id);
  renderAddedCrewChips();
}
let crewPickTempIds = [];   // draft selection while the "Add Crew" sheet is open — only committed to currentTrip.crewIds on Done
let crewPickerActive = false; // true while "+ Add New Crew Member" is open from inside the picker, so saveCrewForm() knows to return here instead of the Crew tab
function openSelectCrewSheet(){
  crewPickTempIds = [...(currentTrip.crewIds||[])];
  renderCrewPickList();
  openSheet('sheetSelectCrew');
}
function renderCrewPickList(){
  const el = document.getElementById('crewPickList');
  // The profile owner is always offered here — even before any crew has been
  // added — as a locked, non-editable row, so they can mark themselves as
  // aboard without it looking like they weren't on the sail. It only ever
  // appears in this picker, never in the managed Crew roster (renderCrew),
  // and there's no way to edit or delete it from here.
  const selfRow = `
    <div class="crew-pick-row${crewPickTempIds.includes(SKIPPER_SELF_ID)?' selected':''}" data-id="${SKIPPER_SELF_ID}" role="button" tabindex="0" onclick="toggleCrewPick('${SKIPPER_SELF_ID}')">
      <img src="${safeSrc(state.profile.avatar||placeholderAvatar())}" alt="">
      <div class="name">${escapeHtml(state.profile.name||t('default.sailorName'))} ${t('active.youSuffix')}</div>
      <div class="crew-pick-check"></div>
    </div>`;
  const crewRows = [...state.crew].sort((a,b)=>a.name.localeCompare(b.name)).map(c=>`
    <div class="crew-pick-row${crewPickTempIds.includes(c.id)?' selected':''}" data-id="${c.id}" role="button" tabindex="0" onclick="toggleCrewPick('${c.id}')">
      <img src="${safeSrc(c.photo||placeholderAvatar())}" alt="">
      <div class="name">${escapeHtml(c.name)}</div>
      <div class="crew-pick-check"></div>
    </div>`).join('');
  el.innerHTML = selfRow + crewRows;
}
function toggleCrewPick(id){
  if(crewPickTempIds.includes(id)) crewPickTempIds = crewPickTempIds.filter(x=>x!==id);
  else crewPickTempIds.push(id);
  renderCrewPickList();
}
function confirmCrewPick(){
  currentTrip.crewIds = [...crewPickTempIds];
  closeSheets();
  renderAddedCrewChips();
}
function startAddCrewFromPicker(){
  crewPickerActive = true;
  openCrewSheet();
}

/* ---- skipper picker: single-select from the crew roster (plus the app's
   own profile, since the person logging the sail is often the skipper too),
   shown on this same shared screen for both live and manual/edit entries ---- */
function skipperById(id){ return crewMemberById(id); }
function renderSkipperChip(){
  const row = document.getElementById('skipperChipRow');
  const skipper = currentTrip?.skipperId ? skipperById(currentTrip.skipperId) : null;
  if(!skipper){ row.innerHTML = `<p style="font-size:12.5px;">${escapeHtml(t('active.noSkipperYet'))}</p>`; return; }
  row.innerHTML = `
    <div class="crew-chip active">
      <img src="${safeSrc(skipper.photo||placeholderAvatar())}" alt=""><span>${escapeHtml(skipper.name)}</span>
      <button type="button" class="rm" onclick="clearSkipper()" aria-label="${t('a11y.remove', {name: escapeHtml(skipper.name)})}">✕</button>
    </div>`;
}
function clearSkipper(){
  currentTrip.skipperId = null;
  renderSkipperChip();
}
function openSelectSkipperSheet(){
  renderSkipperPickList();
  openSheet('sheetSelectSkipper');
}
function renderSkipperPickList(){
  const el = document.getElementById('skipperPickList');
  const selfRow = `
    <div class="crew-pick-row${currentTrip.skipperId===SKIPPER_SELF_ID?' selected':''}" data-id="${SKIPPER_SELF_ID}" role="button" tabindex="0" onclick="selectSkipper('${SKIPPER_SELF_ID}')">
      <img src="${safeSrc(state.profile.avatar||placeholderAvatar())}" alt="">
      <div class="name">${escapeHtml(state.profile.name||t('default.sailorName'))} ${t('active.youSuffix')}</div>
      <div class="crew-pick-check"></div>
    </div>`;
  const crewRows = [...state.crew].sort((a,b)=>a.name.localeCompare(b.name)).map(c=>`
    <div class="crew-pick-row${currentTrip.skipperId===c.id?' selected':''}" data-id="${c.id}" role="button" tabindex="0" onclick="selectSkipper('${c.id}')">
      <img src="${safeSrc(c.photo||placeholderAvatar())}" alt="">
      <div class="name">${escapeHtml(c.name)}</div>
      <div class="crew-pick-check"></div>
    </div>`).join('');
  el.innerHTML = selfRow + crewRows;
}
function selectSkipper(id){
  currentTrip.skipperId = id;
  closeSheets();
  renderSkipperChip();
}
function clearSkipperPick(){
  currentTrip.skipperId = null;
  closeSheets();
  renderSkipperChip();
}

// Shared field-reset used by both a fresh live journey and a fresh manual entry
// (NOT used by editTrip, which pre-fills from the existing trip instead).
function resetActiveFormFields(){
  dismissWeatherAutoFillBanner();
  document.getElementById('tripTitle').value = '';
  document.getElementById('tripPlace').value = '';
  document.getElementById('windSpeed').value = 8; updateWindSpeedLabel();
  document.getElementById('waveHeight').value = 0.5; updateWaveHeightLabel();
  document.getElementById('temp').value = 20; updateTempLabel();
  document.getElementById('gusts').value = 10; updateGustsLabel();
  document.getElementById('waveDir').value = 'N';
  document.getElementById('sky').value = 'Clear / Sunny';
  document.getElementById('activePhotoStrip').querySelectorAll('.photo-thumb').forEach(n=>n.remove());
  document.getElementById('tripNotes').value = '';
  document.getElementById('mapImagePreviewWrap').style.display = 'none';
  document.getElementById('mapImagePreview').src = '';
  renderSkipperChip();
  renderAddedCrewChips();
}
// MODE 1: live GPS journey. Creates a fresh currentTrip, starts the timer and
// GPS watch immediately. See beginManualJourney() and editTrip() for the other
// two ways this same screen gets used.
let checkingLocation = false; // stops a double tap on Cast Off starting two checks
async function beginJourney(){
  if(checkingLocation) return;
  checkingLocation = true;
  let ready;
  try{ ready = await ensureLocationReady(); } finally { checkingLocation = false; }
  if(!ready) return; // no permission or Location off: no sail
  const boatId = document.getElementById('startBoatSelect').value;
  currentTrip = {
    id: uid(),
    isManual: false,
    boatId: boatId || null,
    date: new Date().toISOString(),
    elapsedSeconds: 0,
    distanceNm: 0,
    avgSpeed: 0,
    maxSpeed: 0,
    path: [],
    weather: {}, place:'', notes:'', skipperId: null, crewIds: [], photos: [], coverPhoto: null, mapImage: null
  };
  activeUnitSystem = appUnitSystem();
  closeSheets();
  nav('active');
  document.getElementById('liveStatsBlock').style.display = 'block';
  document.getElementById('pastStatsBlock').style.display = 'none';
  document.getElementById('endJourneyBtnLabel').textContent = t('active.endJourney');
  refreshEditModeButtons();
  resetActiveFormFields();
  // BUG FIX: the boat chosen in the Start Journey sheet never used to carry
  // over to the log form's own boat select — it silently sat on whatever the
  // browser auto-selected. Sync it explicitly now that there's a real value to sync.
  document.getElementById('activeBoatSelect').value = boatId || '';
  refreshLogUnitsUI();
  startedAt = Date.now();
  document.getElementById('elapsedDisplay').textContent = '00:00:00';
  updateLiveStatDisplays();
  timerId = setInterval(tickTimer, 1000);
  startGPS();
  startLiveConnCheck();
  requestWakeLock();
  autoFillWeatherAtCastOff();
  // Awaited deliberately, unlike the per-tick/per-fix checkpoints below: this is the
  // one-time "a journey now exists" write, and it's the only thing standing between
  // an instant crash right after tapping Cast Off and losing the journey entirely.
  await saveActiveTripCheckpoint();
}
/* ---- GPS lock (29.10.2026) ----
   A sail recorded by the app's GPS tracking has its numbers locked: date and
   start time, duration, distance and speeds can't be changed when editing (the
   title, place, boat, crew, weather, notes and photos still can). This is what
   lets the strict "GPS Sea Time" certificate trust them. The locked values are
   kept in trip.gpsLock; if a recording ended with a typed-in distance (the GPS
   track was missing), gpsLock.overridden is set and the sail no longer counts
   as GPS-verified. */
// (a track imported from a GPX file — gpx-import.js — is never "recorded by GPS" here)
function tripIsGpsRecorded(trip){ return !!trip && !trip.importedTrack && (trip.gpsRecorded===true || (!!trip.path && trip.path.length>1)); }
// A sail a friend sent you (share.js) was recorded on THEIR phone, so it never counts as yours here.
function tripGpsVerified(trip){ return tripIsGpsRecorded(trip) && !trip.receivedFrom && !(trip.gpsLock && trip.gpsLock.overridden); }
function gpsLockFrom(trip, overridden){
  return { distanceNm: trip.distanceNm, elapsedSeconds: trip.elapsedSeconds, avgSpeed: trip.avgSpeed, maxSpeed: trip.maxSpeed,
           date: trip.date, points: (trip.path||[]).length, lockedAt: new Date().toISOString(), overridden: !!overridden };
}
// Greys out (and blocks) the date/time, duration, distance and speed fields on the edit screen.
function setGpsFieldsLocked(locked){
  ['pastHours','pastMinutes','pastDistance','pastAvgSpeed','pastMaxSpeed'].forEach(id=>{
    const el = document.getElementById(id); if(!el) return;
    el.readOnly = locked; el.classList.toggle('gps-locked', locked);
  });
  document.querySelectorAll('#pastStatsBlock .when-pill').forEach(b=>{ b.disabled = locked; b.classList.toggle('gps-locked', locked); });
  const note = document.getElementById('gpsLockNote'); if(note) note.style.display = locked ? 'block' : 'none';
  if(typeof showGpxImportCard === 'function') showGpxImportCard(!locked); // GPX import only on manual logs
}
// MODE 3: editing an existing trip. Deep-clones it into currentTrip (so
// discarding never touches the saved copy) and pre-fills every field, reusing
// the same "past sail" UI as manual entry. finalizeSaveTrip() checks
// currentTrip.isEditing to overwrite the original instead of creating a new trip.
function editTrip(){
  const trip = window._detailTrip;
  if(!trip){ showToast(t('toast.openTripFirst')); return; }
  if(window._friendDetail) return; // a friend's sail is read-only
  if(currentTrip){
    showToast(t('toast.finishOrDiscardFirst'));
    return;
  }
  currentTrip = JSON.parse(JSON.stringify(trip)); // deep clone so cancel never touches the saved version
  currentTrip.isManual = true;   // editing reuses the manual-entry screen…
  currentTrip.isEditing = true;
  currentTrip._gpsLocked = tripIsGpsRecorded(trip); // …but a GPS sail keeps its numbers (see GPS lock above)
  if(currentTrip._gpsLocked && !currentTrip.gpsLock) currentTrip.gpsLock = gpsLockFrom(trip, false); // older sails: lock what they have now
  activeUnitSystem = appUnitSystem();
  populateBoatSelects();
  nav('active');
  document.getElementById('liveStatsBlock').style.display = 'none';
  document.getElementById('pastStatsBlock').style.display = 'block';
  document.getElementById('endJourneyBtnLabel').textContent = t('active.saveChanges');
  refreshEditModeButtons();

  document.getElementById('tripTitle').value = trip._customTitle ? trip.title : '';
  document.getElementById('tripPlace').value = trip.place || '';
  // An older tracked sail with no place yet: suggest one from where it started
  // (only saved if the sailor taps Save changes).
  if(!trip.place && trip.path && trip.path.length) autoFillPlaceFrom(trip.path[0].lat, trip.path[0].lng);
  document.getElementById('activeBoatSelect').value = trip.boatId || '';
  document.getElementById('windDir').value = trip.weather?.windDir || 'N';
  // windSpeed may be a plain kts number (current format) or older saved text like "8.0 kts" — handle both
  const wsRaw = trip.weather?.windSpeed;
  const wsNum = typeof wsRaw === 'number' ? wsRaw : parseFloat(String(wsRaw||'').match(/[\d.]+/)?.[0]) || 8;
  document.getElementById('windSpeed').value = wsNum;
  const gustsRaw = trip.weather?.gusts;
  const gustsNum = typeof gustsRaw === 'number' ? gustsRaw : parseFloat(String(gustsRaw||'').match(/[\d.]+/)?.[0]) || 10;
  document.getElementById('gusts').value = gustsNum;
  document.getElementById('waveDir').value = trip.weather?.waveDir || 'N';
  document.getElementById('seaState').value = trip.weather?.seaState || 'Moderate';
  document.getElementById('sky').value = trip.weather?.sky || 'Clear / Sunny';
  document.getElementById('waveHeight').value = trip.weather?.waveHeight || 0.5;
  document.getElementById('temp').value = trip.weather?.temp || 20;
  document.getElementById('tripNotes').value = trip.notes || '';
  refreshLogUnitsUI();
  updateWindSpeedLabel();
  updateGustsLabel();
  updateWaveHeightLabel();
  updateTempLabel();

  const d = new Date(trip.date);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  document.getElementById('pastDate').value = d.toISOString().slice(0,16);
  refreshPastDateDisplay();
  const totalMin = Math.round((trip.elapsedSeconds||0)/60);
  document.getElementById('pastHours').value = Math.floor(totalMin/60);
  document.getElementById('pastMinutes').value = totalMin%60;
  const distNm = trip.distanceNm || 0;
  document.getElementById('pastDistance').value = (activeUnitSystem==='metric' ? distNm*NM_TO_KM : distNm).toFixed(1);
  document.getElementById('pastAvgSpeed').value = fmtSpeed(trip.avgSpeed||0, activeUnitSystem).split(' ')[0];
  document.getElementById('pastMaxSpeed').value = tripMaxSpeed(trip)!=null ? fmtSpeed(tripMaxSpeed(trip), activeUnitSystem).split(' ')[0] : '';
  if(trip.mapImage){
    document.getElementById('mapImagePreview').src = photoImgSrc(trip.mapImage);
    document.getElementById('mapImagePreviewWrap').style.display = 'block';
  }
  setGpsFieldsLocked(!!currentTrip._gpsLocked);

  renderSkipperChip();
  renderAddedCrewChips();
  renderActivePhotoStrip();
}
// Runs once on boot, before the home screen shows. If a journey/manual-entry/edit
// was still active when the tab last closed (screen-lock kill, browser reclaiming
// memory, accidental tab close, etc.), this restores it from the checkpoint saved by
// saveActiveTripCheckpoint() instead of silently losing it. For a live GPS journey,
// elapsed time is recomputed from the original startedAt (real wall-clock time), and
// the GPS watch + timer are restarted so tracking picks straight back up.
async function resumeActiveTripIfAny(){
  let ckpt;
  try{ ckpt = await storeGet(KEYS.ACTIVE_TRIP); }catch(e){ ckpt = null; }
  if(!ckpt || !ckpt.trip) return false;
  currentTrip = ckpt.trip;
  startedAt = ckpt.startedAt || Date.now();
  activeUnitSystem = appUnitSystem();
  populateBoatSelects();
  nav('active');
  const isLive = !currentTrip.isManual;
  document.getElementById('liveStatsBlock').style.display = isLive ? 'block' : 'none';
  document.getElementById('pastStatsBlock').style.display = isLive ? 'none' : 'block';
  document.getElementById('endJourneyBtnLabel').textContent = currentTrip.isEditing ? t('active.saveChanges') : currentTrip.isManual ? t('active.saveLogEntry') : t('active.endJourney');
  refreshEditModeButtons();

  document.getElementById('tripTitle').value = currentTrip._customTitle ? currentTrip.title : '';
  document.getElementById('tripPlace').value = currentTrip.place || '';
  document.getElementById('activeBoatSelect').value = currentTrip.boatId || '';
  englishWeather(currentTrip.weather); // a journey or draft saved by an older version
  document.getElementById('windDir').value = currentTrip.weather?.windDir || 'N';
  document.getElementById('windSpeed').value = currentTrip.weather?.windSpeed ?? 8;
  document.getElementById('gusts').value = currentTrip.weather?.gusts ?? 10;
  document.getElementById('waveDir').value = currentTrip.weather?.waveDir || 'N';
  document.getElementById('seaState').value = currentTrip.weather?.seaState || 'Moderate';
  document.getElementById('waveHeight').value = currentTrip.weather?.waveHeight || 0.5;
  document.getElementById('temp').value = currentTrip.weather?.temp || 20;
  document.getElementById('sky').value = currentTrip.weather?.sky || 'Clear / Sunny';
  document.getElementById('tripNotes').value = currentTrip.notes || '';
  refreshLogUnitsUI();
  updateWindSpeedLabel(); updateGustsLabel(); updateWaveHeightLabel(); updateTempLabel();
  if(currentTrip.mapImage){
    document.getElementById('mapImagePreview').src = photoImgSrc(currentTrip.mapImage);
    document.getElementById('mapImagePreviewWrap').style.display = 'block';
  }
  setGpsFieldsLocked(!!currentTrip._gpsLocked);
  renderSkipperChip();
  renderAddedCrewChips();
  renderActivePhotoStrip();

  if(isLive){
    updateLiveStatDisplays();
    timerId = setInterval(tickTimer, 1000);
    startGPS();
    startLiveConnCheck();
    requestWakeLock();
  } else {
    // Not a live journey (manual entry or edit draft): the duration/distance/speed
    // inputs on this screen aren't bound to currentTrip until Save is pressed, so
    // repopulate them the same way editTrip() does, from whatever was on currentTrip.
    const d = new Date(currentTrip.date);
    d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
    document.getElementById('pastDate').value = d.toISOString().slice(0,16);
    refreshPastDateDisplay();
    const totalMin = Math.round((currentTrip.elapsedSeconds||0)/60);
    document.getElementById('pastHours').value = Math.floor(totalMin/60);
    document.getElementById('pastMinutes').value = totalMin%60;
    const distNm = currentTrip.distanceNm || 0;
    document.getElementById('pastDistance').value = (activeUnitSystem==='metric' ? distNm*NM_TO_KM : distNm).toFixed(1);
    document.getElementById('pastAvgSpeed').value = fmtSpeed(currentTrip.avgSpeed||0, activeUnitSystem).split(' ')[0];
    document.getElementById('pastMaxSpeed').value = tripMaxSpeed(currentTrip)!=null ? fmtSpeed(tripMaxSpeed(currentTrip), activeUnitSystem).split(' ')[0] : '';
  }
  showToast(t('toast.tripResumed'));
  return true;
}
// MODE 2: manually logging a sail that already happened. No GPS/timer — the
// person fills in date, duration, and distance by hand instead.
async function beginManualJourney(){
  if(currentTrip){
    if(await confirmDialog('journeyInProgress', {icon:'pin'})){
      nav('active');
    }
    return;
  }
  populateBoatSelects();
  currentTrip = {
    id: uid(),
    isManual: true,
    boatId: null,
    date: new Date().toISOString(),
    elapsedSeconds: 0,
    distanceNm: 0,
    avgSpeed: 0,
    maxSpeed: 0,
    path: [],
    weather: {}, place:'', notes:'', skipperId: null, crewIds: [], photos: [], coverPhoto: null, mapImage: null
  };
  activeUnitSystem = appUnitSystem();
  nav('active');
  document.getElementById('liveStatsBlock').style.display = 'none';
  document.getElementById('pastStatsBlock').style.display = 'block';
  document.getElementById('endJourneyBtnLabel').textContent = t('active.saveLogEntry');
  refreshEditModeButtons();
  resetActiveFormFields();
  refreshLogUnitsUI();
  // default the date/time picker to now, in local time, formatted for datetime-local
  const now = new Date();
  now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
  document.getElementById('pastDate').value = now.toISOString().slice(0,16);
  refreshPastDateDisplay();
  document.getElementById('pastHours').value = '';
  document.getElementById('pastMinutes').value = '';
  document.getElementById('pastDistance').value = '';
  document.getElementById('pastAvgSpeed').value = '';
  document.getElementById('pastMaxSpeed').value = '';
  setGpsFieldsLocked(false);
}
/* ---- live GPS: runs every second (timer) / on every position fix (GPS watch) ---- */
function tickTimer(){
  const secs = Math.floor((Date.now()-startedAt)/1000);
  currentTrip.elapsedSeconds = secs;
  updateGpsWarning();
  const h = String(Math.floor(secs/3600)).padStart(2,'0');
  const m = String(Math.floor((secs%3600)/60)).padStart(2,'0');
  const s = String(secs%60).padStart(2,'0');
  document.getElementById('elapsedDisplay').textContent = `${h}:${m}:${s}`;
  const bannerTime = document.getElementById('recordingBannerTime');
  if(bannerTime) bannerTime.textContent = `${h}:${m}:${s}`;
  // Checkpoint every ~10s even without a GPS fix (e.g. anchored, weak signal) so
  // elapsed time is never more than ~10s stale if the tab gets killed.
  if(secs % 10 === 0) saveActiveTripCheckpoint();
}
// Great-circle distance between two lat/lng points, in nautical miles.
function haversineNm(a,b){
  const R=3440.065; // Earth's radius in nautical miles
  const toRad = d=>d*Math.PI/180;
  const dLat = toRad(b.lat-a.lat), dLon = toRad(b.lng-a.lng);
  const la1=toRad(a.lat), la2=toRad(b.lat);
  const h = Math.sin(dLat/2)**2 + Math.cos(la1)*Math.cos(la2)*Math.sin(dLon/2)**2;
  return R * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1-h));
}
// A fix worse than this radius (meters) is almost certainly the browser falling
// back to coarse network/cell positioning rather than a real GPS lock — common
// offshore with a weak cell signal. These used to get plotted straight onto the
// track, snapping the line miles off course. Tune this up if legit fixes at sea
// are getting rejected too often (weak-signal status will show if so); tune it
// down if occasional jumps still slip through.
// Lowered from 60 to 35 on 30.12.2026: fixes of 35-60 m zig-zagged the track.
const GPS_ACCURACY_LIMIT_M = 35;
// Wobble filter (30.12.2026): once a fix is rougher than GPS_WOBBLE_ACC_M, a move
// smaller than this share of its accuracy radius can't be told apart from GPS
// noise. We wait: a real move adds up against the last kept point and gets in.
const GPS_WOBBLE_ACC_M = 15;
const GPS_WOBBLE_SHARE = 0.75;
// How long to go without ANY fix (good or bad) before we treat GPS as silently
// dead rather than just between fixes. watchPosition can stop delivering
// callbacks on mobile (especially iOS Safari/PWAs) without ever firing an
// error — nothing previously caught this, so the elapsed timer (which runs on
// its own independent setInterval) just kept counting while nothing recorded.
const GPS_STALE_MS = 45000;
// A longer hole than this in the track is a gap: its distance isn't counted.
const GPS_GAP_MS = 10000;

// True when running inside the Capacitor native app (Android/iOS), false in
// the browser/PWA. The web version uses the plain browser geolocation API;
// the native app uses our own SailTracker recorder, which keeps recording
// with the screen locked (navigator.geolocation.watchPosition() cannot).
function isNativeApp(){
  return !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
}

// ---- Native tracker ----
// 'sail' = our own free recorder (android/app/src/main/java/com/nimosail/app/tracking/).
// The paid Transistorsoft plugin was removed on 01.10.2026 and its leftover code
// on 19.10.2026. If SailTracker were ever missing, the app falls back to plain
// browser GPS (works while the screen is on).
const NATIVE_TRACKER = 'sail';
function getSailTracker(){
  return (isNativeApp() && window.Capacitor.Plugins && window.Capacitor.Plugins.SailTracker) || null;
}
function useSailTracker(){ return NATIVE_TRACKER === 'sail' && !!getSailTracker(); }

// SailTracker records every fix to phone storage first (so nothing is lost while
// the screen is off or the app is closed) and fires "fixesAvailable". We then
// take the whole queue and feed it through the SAME onFix() path as always —
// real GPS timestamps and all — so none of the tested filtering logic changes.
let sailTrackerListenerAdded = false;
let drainingSailFixes = false;
// True while replaying a batch: commitFix() then skips the per-fix redraw and
// checkpoint save, and we do both once at the end instead. After 30 minutes of
// screen-off that's one redraw instead of ~1,800.
let batchingFixes = false;
async function drainSailTrackerFixes(){
  const tracker = getSailTracker();
  if(!tracker || drainingSailFixes || !currentTrip || currentTrip.isManual) return;
  drainingSailFixes = true;
  try{
    const { fixes } = await tracker.takeFixes();
    if(fixes && fixes.length && currentTrip){
      // Ignore anything from before this journey started, or already on the
      // track (e.g. fixes replayed after the app was reopened).
      const lastT = currentTrip.path.length ? currentTrip.path[currentTrip.path.length-1].t : 0;
      const floorT = Math.max(lastT, startedAt || 0);
      batchingFixes = fixes.length > 1;
      for(const f of fixes){
        if(!currentTrip) break;
        if(!(f.timestamp > floorT)) continue;
        onFix({
          coords: { latitude: f.lat, longitude: f.lng, accuracy: f.accuracy, speed: f.speed, heading: f.heading, altitude: f.altitude },
          timestamp: f.timestamp
        });
      }
      if(batchingFixes && currentTrip){
        batchingFixes = false;
        renderLiveTrack();
        updateLiveStatDisplays();
        saveActiveTripCheckpoint();
      }
    }
  }catch(e){
    // Not fatal: anything left in the queue is picked up on the next event.
  }finally{
    batchingFixes = false;
    drainingSailFixes = false;
  }
}
// End Journey: collect any GPS points still waiting in the recorder BEFORE it
// stops, so the last seconds of the track aren't lost (05.11.2026). If a
// collection is already running, wait for it (up to 2 s) and then collect once
// more, to pick up anything that arrived in the meantime.
async function drainSailTrackerBeforeStop(){
  if(!(nativeGpsActive && useSailTracker())) return;
  for(let i=0; i<20 && drainingSailFixes; i++) await new Promise(r=>setTimeout(r,100));
  try{ await drainSailTrackerFixes(); }catch(e){ /* not fatal: save what we have */ }
}
async function startSailTracker(){
  const tracker = getSailTracker();
  try{
    if(!sailTrackerListenerAdded){
      await tracker.addListener('fixesAvailable', () => { drainSailTrackerFixes(); });
      sailTrackerListenerAdded = true;
    }
    // Safe to call when it's already running (e.g. the app was reopened
    // mid-journey): it just carries on recording.
    await tracker.start({ title: t('notification.recordingTitle'), text: t('notification.recordingBody'), channelName: t('notification.channelName'), channelDesc: t('notification.channelDesc'), intervalMs: 1000 });
    // Pick up anything recorded while the app was closed.
    drainSailTrackerFixes();
  }catch(e){
    nativeGpsActive = false;
    recorderBlocked = true;
    onGpsError();
    updateGpsWarning();
    ensureLocationReady(); // says what's wrong, with a button to the settings
  }
}
// ---- Is the phone able to record? (31.12.2026) ----
// Asks for location permission if needed. If it's refused, or the phone's
// Location switch is off, says so and offers the settings screen.
async function ensureLocationReady(){
  const tracker = getSailTracker();
  if(!tracker) return true; // web version: the browser asks for itself
  let r;
  try{ r = await tracker.prepare(); }catch(e){ return true; } // never block a sail because the check itself failed
  if(r.precise && r.locationOn) return true;
  const name = r.precise ? 'locationOff' : 'noLocationPerm';
  if(await confirmDialog(name, {icon:'pin'})){
    tracker.openSettings({ target: r.precise ? 'location' : 'app' }).catch(()=>{});
  }
  return false;
}
// Back from the settings screen: start the recorder for the sail already running.
async function retryBlockedRecorder(){
  if(!recorderBlocked || !currentTrip || currentTrip.isManual) return;
  try{
    const r = await getSailTracker().prepare();
    if(!r.precise || !r.locationOn) return;
  }catch(e){ return; }
  if(!recorderBlocked) return;
  recorderBlocked = false;
  startGPS();
}
// The big "not recording" box: shown until the first good point, and again
// whenever nothing has reached the track for a while, whatever the reason.
function updateGpsWarning(){
  const el = document.getElementById('gpsWarning');
  if(!el) return;
  const live = !!(currentTrip && !currentTrip.isManual && timerId);
  const show = live && (recorderBlocked || !lastTrackTime || Date.now() - lastTrackTime > GPS_STALE_MS);
  el.style.display = show ? 'block' : 'none';
}
// Coming back to the app: collect whatever was recorded while it was hidden.
document.addEventListener('visibilitychange', () => {
  if(document.visibilityState !== 'visible' || !useSailTracker()) return;
  if(recorderBlocked) retryBlockedRecorder();
  else if(nativeGpsActive) drainSailTrackerFixes();
});

function startGPS(){
  document.getElementById('manualDistanceWrap').style.display='none';
  const gpsEl = document.getElementById('gpsStatus');
  renderLiveTrack();
  if(!('geolocation' in navigator)){
    gpsEl.textContent = t('gps.unavailable'); gpsEl.style.color='var(--coral)';
    document.getElementById('manualDistanceWrap').style.display='block';
    return;
  }
  gpsEl.textContent = t('gps.searching');
  lastFixTime = null;
  bestRejectedFix = null;
  pendingJumpCandidate = null;
  recorderBlocked = false;
  const lastPoint = currentTrip.path[currentTrip.path.length-1];
  lastTrackTime = lastPoint ? lastPoint.t : null;
  updateGpsWarning();
  if(useSailTracker()){
    nativeGpsActive = true;
    startSailTracker();
  } else {
    // Web/PWA, or native without SailTracker for some reason —
    // foreground-only tracking. Reliable while the app is open and the
    // screen is on; does not survive the screen locking.
    watchId = navigator.geolocation.watchPosition(onFix, onGpsError, {enableHighAccuracy:true, maximumAge:2000, timeout:15000});
  }
  if(gpsWatchdogInterval) clearInterval(gpsWatchdogInterval);
  gpsWatchdogInterval = setInterval(checkGpsFreshness, 15000);
  // The native trackers show their own "Recording" notification; only the
  // web/PWA version needs this one (it used to show two in the app).
  if(!nativeGpsActive) showRecordingNotification();
}

// Mirrors the persistent "Trip Recording" system notification other tracking
// apps (SeePeople, etc.) show — makes it obvious at a glance, even with the
// phone locked or another app open, that a journey is currently being
// tracked. Best-effort: web notifications on Android Chrome behave a lot
// like this, but there's no true PWA equivalent of a native foreground
// service — the notification CAN be swiped away by the user without
// stopping tracking (a native app can pin theirs so it can't be dismissed;
// a web one can't). It also depends on notification permission being
// granted, and is more limited on iOS. The in-app recording banner stays as
// the reliable fallback either way — this is an addition to it, not a
// replacement.
async function showRecordingNotification(){
  try{
    if(!('serviceWorker' in navigator) || !('Notification' in window)) return;
    if(Notification.permission==='default'){ await Notification.requestPermission(); }
    if(Notification.permission!=='granted') return;
    const reg = await navigator.serviceWorker.ready;
    const boat = state.boats.find(b=>b.id===currentTrip?.boatId);
    reg.showNotification(t('notification.recordingTitle'), {
      body: boat ? t('notification.recordingBodyBoat', {boat: boat.name}) : t('notification.recordingBody'),
      icon: './images/icon-192.png',
      tag: 'trip-recording',
      silent: true
    });
  }catch(e){ /* not fatal — in-app recording banner is still there */ }
}
async function clearRecordingNotification(){
  try{
    if(!('serviceWorker' in navigator)) return;
    const reg = await navigator.serviceWorker.ready;
    (await reg.getNotifications({tag:'trip-recording'})).forEach(n=>n.close());
  }catch(e){}
}
function onFix(pos){
  lastFixTime = Date.now(); // processing time — used only to detect GPS going silent (checkGpsFreshness), never for distance/speed math
  const gpsEl = document.getElementById('gpsStatus');
  const acc = pos.coords.accuracy; // meters, browser's own confidence radius for this fix
  // Use the fix's own real GPS timestamp when we have one (native background
  // fixes can arrive in a batch, several at once, well after they were
  // actually recorded — timing them by Date.now() at processing time made
  // real gaps between points look near-instant, which made ordinary movement
  // look like impossibly fast jumps and get wrongly excluded from distance
  // and average-speed totals below). Falls back to Date.now() when a source
  // doesn't provide one (plain browser watchPosition doesn't need this fix,
  // since it never batches, but pos.timestamp is used there too if present).
  const fixTime = pos.timestamp ? new Date(pos.timestamp).getTime() : Date.now();
  const point = { lat: pos.coords.latitude, lng: pos.coords.longitude, t: fixTime, acc };

  if(acc != null && acc > GPS_ACCURACY_LIMIT_M){
    // Too imprecise to trust — keep it as a fallback candidate (in case signal
    // stays weak for a while and we'd otherwise record nothing at all) but
    // don't let it touch the path or stats.
    if(!bestRejectedFix || acc < bestRejectedFix.acc) bestRejectedFix = point;
    gpsEl.textContent = t('gps.weakSignal', {acc: Math.round(acc)});
    gpsEl.style.color = 'var(--coral)';
    return;
  }
  acceptFix(point);
}
// A fix implying a speed above this is almost certainly a GPS glitch, not
// real movement — but the right ceiling depends entirely on what's actually
// moving. Testing has moved from car to boat, so this is back down to a
// sailing-appropriate ceiling: 30kt comfortably covers even a foiling dinghy
// or fast catamaran while still catching genuine GPS jump glitches, which
// the old car-tuned 100kt ceiling let straight through.
// Since 31.10.2026 the ceiling follows the chosen map icon (track-icons.js):
// 60 kt for the motorboat and windsurfer, 30 kt for sailboat, kayak and arrow.
// See maxPlausibleSpeedKt().
// Adds a fix to the track, unless it implies an impossible speed (see
// maxPlausibleSpeedKt()). Such a fix is held. Recording carries on as soon as
// the next one fits either the track (the held fix was a stray) or the held fix
// (we really did move). 31.12.2026: the old rule needed two fixes under a quarter
// of the limit, so going over it once stopped the track until you slowed right down.
function acceptFix(point){
  const prev = currentTrip.path[currentTrip.path.length-1];
  if(!prev){ commitFix(point, false); return; }

  const segNm = haversineNm(prev, point);

  if(point.acc > GPS_WOBBLE_ACC_M && segNm*1852 < point.acc*GPS_WOBBLE_SHARE){
    pendingJumpCandidate = null; // back near the last kept point, so any held jump was a glitch
    bestRejectedFix = null;
    lastTrackTime = point.t; // sitting still counts as recording
    const statusEl = document.getElementById('gpsStatus');
    statusEl.textContent = t('gps.live'); statusEl.style.color='var(--navy-text)';
    return;
  }

  const dtHours = (point.t - prev.t)/3600000;
  const instSpeed = dtHours>0 ? segNm/dtHours : Infinity;

  const limitKt = maxPlausibleSpeedKt();
  const fitsLast = instSpeed < limitKt; // believable from the last point on the track

  if(!pendingJumpCandidate && fitsLast){
    commitFix(point, true);
    return;
  }

  if(pendingJumpCandidate){
    const confirmNm = haversineNm(pendingJumpCandidate, point);
    const confirmDtHours = (point.t - pendingJumpCandidate.t)/3600000;
    // Do the held fix and this one agree with each other, within the normal limit?
    const fitsHeld = confirmDtHours>0 && confirmNm/confirmDtHours < limitKt;
    if(fitsHeld || fitsLast){
      pendingJumpCandidate = null;
      // After a real gap the route in between is unknown: draw it, but don't count it.
      commitFix(point, fitsLast && (point.t - prev.t) <= GPS_GAP_MS);
      return;
    }
  }
  pendingJumpCandidate = point;
  const gpsEl = document.getElementById('gpsStatus');
  gpsEl.textContent = t('gps.rejectedJump'); gpsEl.style.color='var(--coral)';
}
function commitFix(point, countStats){
  const gpsEl = document.getElementById('gpsStatus');
  const prev = currentTrip.path[currentTrip.path.length-1];
  if(countStats && prev){
    const segNm = haversineNm(prev, point);
    const dtHours = (point.t - prev.t)/3600000;
    if(dtHours>0){
      currentTrip.distanceNm += segNm;
    }
  }
  // A jump whose true route is unknown (see acceptFix): mark it, so speeds are never measured across it.
  if(!countStats && prev) point.jump = true;
  currentTrip.path.push(point);
  lastTrackTime = point.t;
  // Top speed is measured over 10 seconds, not between two fixes a second apart: there, a few
  // metres of GPS wobble looked like a burst (13.3 kt on a sail that never passed 7). See helpers.js.
  const recentSpeed = speedOverWindowKt(currentTrip.path, currentTrip.path.length-1);
  if(recentSpeed != null && recentSpeed > currentTrip.maxSpeed) currentTrip.maxSpeed = recentSpeed;
  if(currentTrip.path.length===1) autoFillPlaceFrom(point.lat, point.lng); // first fix of the sail: name where it started
  bestRejectedFix = null;
  gpsEl.textContent = t('gps.live'); gpsEl.style.color='var(--navy-text)';
  const elapsedH = currentTrip.elapsedSeconds/3600;
  currentTrip.avgSpeed = elapsedH>0 ? currentTrip.distanceNm/elapsedH : 0;
  if(batchingFixes) return; // drainSailTrackerFixes() redraws + saves once at the end of the batch
  renderLiveTrack();
  updateLiveStatDisplays();
  saveActiveTripCheckpoint();
}
function onGpsError(){
  const gpsEl = document.getElementById('gpsStatus');
  gpsEl.textContent = t('gps.noSignal'); gpsEl.style.color='var(--coral)';
  document.getElementById('manualDistanceWrap').style.display='block';
  renderLiveTrack();
}
// Watchdog: polls how long it's been since ANY fix arrived (not just accepted
// ones). Past GPS_STALE_MS it visibly flags "no fix" in the GPS status pill
// instead of silently saying "Live" forever, and tries to self-heal by
// tearing down and restarting the watch — cheap to attempt, and covers the
// case where the OS/browser has quietly stalled the watch rather than the
// boat genuinely having no signal. If we've been stuck long enough and have a
// weak-but-real fallback fix sitting around, accept it rather than leaving a
// total gap in the track.
function checkGpsFreshness(){
  if(!currentTrip || currentTrip.isManual) return;
  if(watchId===null && !nativeGpsActive) return;
  if(!lastFixTime) return; // still waiting on the very first fix — "Searching…" already covers this
  const staleFor = Date.now() - lastFixTime;
  if(staleFor <= GPS_STALE_MS) return;

  const gpsEl = document.getElementById('gpsStatus');
  const mins = Math.floor(staleFor/60000), secs = Math.floor((staleFor%60000)/1000);
  gpsEl.textContent = t('gps.stale', {time: mins>0 ? `${mins}m ${secs}s` : `${secs}s`});
  gpsEl.style.color = 'var(--coral)';

  if(bestRejectedFix){
    acceptFix(bestRejectedFix);
    bestRejectedFix = null;
  }
  if(nativeGpsActive){
    // Restart the native recorder the same way we do for the browser one
    // below — cheap to attempt, and covers the case where it has quietly
    // stalled rather than the boat genuinely having no signal.
    if(useSailTracker()){
      // Collect anything waiting first, then ask the recorder to re-request GPS.
      // If the service has died altogether, start it again from scratch.
      drainSailTrackerFixes();
      getSailTracker().restart()
        .then(r => { if(!r || !r.running){ nativeGpsActive = false; startGPS(); } })
        .catch(() => {});
    } else {
      nativeGpsActive = false; startGPS();
    }
  } else if('geolocation' in navigator){
    navigator.geolocation.clearWatch(watchId);
    watchId = navigator.geolocation.watchPosition(onFix, onGpsError, {enableHighAccuracy:true, maximumAge:2000, timeout:15000});
  }
}
function stopGPS(){
  if(watchId!==null && 'geolocation' in navigator){ navigator.geolocation.clearWatch(watchId); watchId=null; }
  if(nativeGpsActive){
    nativeGpsActive = false;
    if(useSailTracker()) getSailTracker().stop().catch(()=>{});
  }
  if(timerId){ clearInterval(timerId); timerId=null; }
  if(gpsWatchdogInterval){ clearInterval(gpsWatchdogInterval); gpsWatchdogInterval=null; }
  lastFixTime = null;
  bestRejectedFix = null;
  pendingJumpCandidate = null;
  lastTrackTime = null;
  recorderBlocked = false;
  updateGpsWarning();
  clearRecordingNotification();
  stopLiveConnCheck();
  releaseWakeLock();
}
function confirmLeaveActive(){
  // Leaving the screen no longer stops tracking — GPS/timer keep running in the
  // background. The journey only ends when "End Journey" / "Save Log Entry" / "Save Changes" is pressed.
  nav('home');
  showToast(currentTrip.isEditing ? t('toast.editsKept') : currentTrip.isManual ? t('toast.draftKept') : t('toast.stillRecording'));
}
// Editing a saved log entry (30.10.2026): a clear "Cancel — discard changes"
// button under Save changes, and the bin icon at the top is hidden (it looked
// like "delete this log", but in edit mode it only ever discarded the changes).
function refreshEditModeButtons(){
  refreshWeatherCredit();   // sail-weather.js
  const editing = !!(currentTrip && currentTrip.isEditing);
  const cancel = document.getElementById('discardEditsBtn'); if(cancel) cancel.style.display = editing ? '' : 'none';
  const del = document.getElementById('deleteFromEditBtn'); if(del) del.style.display = editing ? '' : 'none';
  const bin = document.getElementById('activeDiscardIcon'); if(bin) bin.style.visibility = editing ? 'hidden' : '';
  const title = document.getElementById('activeScreenTitle'); if(title) title.textContent = editing ? t('active.editTitle') : t('active.title');
}
// "Delete this log entry" at the bottom of the edit screen: drops the edit and
// deletes the saved sail itself (after the same warning as on the sail's page).
async function deleteTripFromEdit(){
  if(!currentTrip || !currentTrip.isEditing) return;
  if(!(await confirmDialog('deleteTrip', {danger:true, icon:'trash'}))) return;
  const id = currentTrip.id;
  currentTrip = null;
  clearActiveTripCheckpoint();
  document.getElementById('recordingBanner').classList.remove('show');
  await deleteTripById(id);
  nav('history'); renderHistory(); renderHomeStats();
}
async function discardJourney(){
  const which = currentTrip.isEditing ? 'discardEdits' : currentTrip.isManual ? 'discardManual' : 'discardJourney';
  if(await confirmDialog(which, {danger:true, icon:'trash'})){
    stopGPS();
    const wasEditing = currentTrip.isEditing, editedId = currentTrip.id;
    currentTrip = null;
    clearActiveTripCheckpoint();
    document.getElementById('recordingBanner').classList.remove('show');
    if(wasEditing){ nav('history'); openTripDetail(editedId); } else { nav('home'); }
  }
}
/* ---- photos while logging: added via camera or upload tile, tap any thumb
   to set it as the cover, ✕ to remove. Compressed on add (see photo-store.js),
   max MAX_PHOTOS_PER_SAIL per sail. ---- */
// Optional reference map image for manual/edited entries, since there's no
// GPS track to draw for a past sail. Just a plain resize (not the crop
// adjuster) since the whole image content matters more than a tidy crop here.
async function handleMapImage(ev){
  const f = ev.target.files[0]; if(!f) return;
  ev.target.value = '';
  currentTrip.mapImage = await resizeImage(f, 1000, 0.8);
  document.getElementById('mapImagePreview').src = photoImgSrc(currentTrip.mapImage);
  document.getElementById('mapImagePreviewWrap').style.display = 'block';
}
function removeMapImage(){
  currentTrip.mapImage = null;
  document.getElementById('mapImagePreviewWrap').style.display = 'none';
}
// Photos are compressed on add (preparePhotoForSail in photo-store.js) and a
// sail holds at most MAX_PHOTOS_PER_SAIL. Older sails that already have more
// keep all of theirs — they just can't take any more.
async function handleActivePhotos(ev){
  const files = Array.from(ev.target.files||[]);
  ev.target.value='';
  if(!files.length) return;
  const room = MAX_PHOTOS_PER_SAIL - currentTrip.photos.length;
  if(room <= 0){ showToast(t('photos.limitReached', {max: MAX_PHOTOS_PER_SAIL})); return; }
  const accepted = files.slice(0, room);
  for(const f of accepted){
    try{
      const dataUrl = await preparePhotoForSail(f);
      currentTrip.photos.push(dataUrl);
      if(!currentTrip.coverPhoto) currentTrip.coverPhoto = dataUrl;
    }catch(e){ showToast(t('toast.photoProcessFail')); }
  }
  renderActivePhotoStrip();
  if(files.length > accepted.length) showToast(t('photos.limitPartial', {n: accepted.length, max: MAX_PHOTOS_PER_SAIL}));
}
function renderActivePhotoStrip(){
  const strip = document.getElementById('activePhotoStrip');
  strip.querySelectorAll('.photo-thumb').forEach(n=>n.remove());
  currentTrip.photos.forEach((p,i)=>{
    const div = document.createElement('div'); div.className='photo-thumb';
    div.innerHTML = `<img src="${safeSrc(p)}" role="button" tabindex="0" aria-label="${t('a11y.makeCover', {n: i+1})}" onclick="setActiveCover(${i})">
      ${currentTrip.coverPhoto===p?`<div class="cover-badge">${t('active.coverBadge')}</div>`:''}
      <button type="button" class="rm" onclick="removeActivePhoto(${i})" aria-label="${t('a11y.removePhoto', {n: i+1})}">✕</button>`;
    strip.insertBefore(div, strip.firstChild);
  });
  // Editing keeps the existing cover untouched by default (see endJourney) — this
  // link is the deliberate way to change it instead, rather than being forced
  // to re-pick on every save.
  const changeCoverLink = document.getElementById('changeCoverLink');
  if(changeCoverLink) changeCoverLink.style.display = (currentTrip.isEditing && currentTrip.photos.length) ? 'block' : 'none';
  // "12 / 20" counter in the card header; the add tiles fade once the sail is full.
  const n = currentTrip.photos.length, full = n >= MAX_PHOTOS_PER_SAIL;
  const counter = document.getElementById('activePhotoCount');
  if(counter){
    counter.textContent = t('photos.counter', {n, max: MAX_PHOTOS_PER_SAIL});
    counter.classList.toggle('full', full);
  }
  strip.querySelectorAll('.add-photo-tile').forEach(tile=> tile.classList.toggle('at-limit', full));
}
function setActiveCover(i){ currentTrip.coverPhoto = currentTrip.photos[i]; renderActivePhotoStrip(); }
function removeActivePhoto(i){
  const removed = currentTrip.photos.splice(i,1)[0];
  if(currentTrip.coverPhoto===removed) currentTrip.coverPhoto = currentTrip.photos[0]||null;
  renderActivePhotoStrip();
}

// The finish line for all three modes (live/manual/edit). Reads every form field
// into currentTrip, converting distance to canonical NM if the log was in metric.
// Then either prompts for a cover photo (if any were added) or saves straight away.
async function endJourney(){
  // A sail logged by hand with no track and no Place: the weather report needs
  // a place name, so suggest adding one first (02.11.2026). They can still save without.
  const placeField = document.getElementById('tripPlace');
  if(currentTrip.isManual && !currentTrip.receivedFrom && !(currentTrip.path && currentTrip.path.length>1)
     && placeField && !placeField.value.trim()){
    const addPlace = await showConfirm(t('wx.askPlaceBody'), { title: t('wx.askPlaceTitle'), okLabel: t('wx.askPlaceOk'), cancelLabel: t('wx.askPlaceSkip'), icon: 'question' });
    if(addPlace){
      placeField.scrollIntoView({behavior:'smooth', block:'center'});
      setTimeout(()=>placeField.focus(), 350);
      return;
    }
  }
  const which = currentTrip.isEditing ? 'saveChanges' : currentTrip.isManual ? 'savePastSail' : 'endJourney';
  if(!(await confirmDialog(which, {icon: currentTrip.isEditing || currentTrip.isManual ? 'check' : 'flag'}))) return;

  if(currentTrip.isManual && currentTrip._gpsLocked && currentTrip.gpsLock){
    // Editing a GPS sail: the numbers always come from the lock, never the form
    const L = currentTrip.gpsLock;
    currentTrip.distanceNm = L.distanceNm; currentTrip.elapsedSeconds = L.elapsedSeconds;
    currentTrip.avgSpeed = L.avgSpeed; currentTrip.maxSpeed = L.maxSpeed; currentTrip.date = L.date;
  } else if(currentTrip.isManual){
    const hrs = parseFloat(document.getElementById('pastHours').value)||0;
    const mins = parseFloat(document.getElementById('pastMinutes').value)||0;
    const distInput = parseFloat(document.getElementById('pastDistance').value)||0;
    const dist = activeUnitSystem==='metric' ? distInput/NM_TO_KM : distInput; // convert to canonical NM
    const dateVal = document.getElementById('pastDate').value;
    currentTrip.elapsedSeconds = Math.round(hrs*3600 + mins*60);
    currentTrip.distanceNm = dist;
    const h = currentTrip.elapsedSeconds/3600;
    const autoAvg = h>0 ? dist/h : 0;
    // Avg/Max Speed default to the distance÷duration estimate, but a typed
    // value in either field (e.g. from a boat's own instruments) always wins.
    const avgInput = parseFloat(document.getElementById('pastAvgSpeed').value);
    const maxInput = parseFloat(document.getElementById('pastMaxSpeed').value);
    currentTrip.avgSpeed = !isNaN(avgInput) ? (activeUnitSystem==='metric' ? avgInput/KT_TO_KMH : avgInput) : autoAvg;
    // Max speed is only saved if it was typed in — copying the average here made
    // the PDF and the sail page show "max = average" (fixed 29.10.2026).
    currentTrip.maxSpeed = !isNaN(maxInput) && maxInput>0 ? (activeUnitSystem==='metric' ? maxInput/KT_TO_KMH : maxInput) : null;
    currentTrip.date = dateVal ? new Date(dateVal).toISOString() : new Date().toISOString();
  } else {
    await drainSailTrackerBeforeStop(); // last waiting GPS points first, then stop
    stopGPS();
    const manualInput = parseFloat(document.getElementById('manualDistance').value);
    if(!isNaN(manualInput) && (!currentTrip.path.length || currentTrip.distanceNm===0)){
      currentTrip.distanceNm = activeUnitSystem==='metric' ? manualInput/NM_TO_KM : manualInput; // canonical NM
      currentTrip._distOverridden = true; // typed in, not measured — not GPS-verified
      const h = currentTrip.elapsedSeconds/3600;
      currentTrip.avgSpeed = h>0 ? currentTrip.distanceNm/h : 0;
    }
  }
  currentTrip.weather = {
    sky: document.getElementById('sky').value,
    windDir: document.getElementById('windDir').value,
    windSpeed: parseFloat(document.getElementById('windSpeed').value)||0, // canonical kts
    gusts: parseFloat(document.getElementById('gusts').value)||0, // canonical kts
    waveDir: document.getElementById('waveDir').value,
    seaState: document.getElementById('seaState').value,
    waveHeight: document.getElementById('waveHeight').value,
    temp: document.getElementById('temp').value,
  };
  currentTrip.place = document.getElementById('tripPlace').value.trim();
  currentTrip.notes = document.getElementById('tripNotes').value;
  const boat = state.boats.find(b=>b.id===document.getElementById('activeBoatSelect').value);
  currentTrip.boatId = boat ? boat.id : null;
  const typedTitle = document.getElementById('tripTitle').value.trim();
  currentTrip._customTitle = !!typedTitle;
  currentTrip.title = typedTitle || (boat ? `Sail aboard ${boat.name}` : 'Untitled Sail');

  if(currentTrip.isEditing){
    // Editing keeps whatever cover was already set — no forced re-pick. Use the
    // "Change Cover Photo" link in the Photos section if you want to swap it.
    finalizeSaveTrip();
  } else if(currentTrip.photos && currentTrip.photos.length){
    openCoverPickSheet('onSave');
  } else {
    currentTrip.coverPhoto = null;
    finalizeSaveTrip();
  }
}
let coverPickMode = 'onSave'; // 'onSave' (part of finishing a new entry) | 'swap' (changing the cover mid-edit, doesn't save)
function openCoverPickSheet(mode){
  coverPickMode = mode || 'onSave';
  if(!currentTrip.photos || !currentTrip.photos.length){ showToast(t('toast.addPhotoFirst')); return; }
  // Default the selection to whatever's already the cover (editing) or the first photo, so
  // "Adjust Cover" has something sensible to work on even before the person taps a thumbnail.
  const existingIdx = currentTrip.photos.indexOf(currentTrip.coverPhoto);
  currentTrip._pickedCoverIndex = existingIdx>=0 ? existingIdx : 0;
  const strip = document.getElementById('coverPickStrip');
  strip.innerHTML = currentTrip.photos.map((p,i)=>`
    <button type="button" class="photo-thumb pickable${i===currentTrip._pickedCoverIndex?' selected':''}" data-i="${i}" onclick="pickCoverThumb(${i})" aria-label="${t('a11y.photo', {n: i+1})}">
      <img src="${safeSrc(p)}" alt="">
    </button>`).join('');
  document.getElementById('skipCoverPickBtn').style.display = coverPickMode==='onSave' ? 'block' : 'none';
  openSheet('sheetCoverPick');
}
function pickCoverThumb(i){
  document.querySelectorAll('#coverPickStrip .photo-thumb').forEach(n=>n.classList.remove('selected'));
  document.querySelector(`#coverPickStrip .photo-thumb[data-i="${i}"]`).classList.add('selected');
  currentTrip._pickedCoverIndex = i;
  currentTrip._coverAdjusted = false; // picking a different photo discards any crop made on the previous one
}
// Opens the rectangular crop/zoom adjuster on whichever photo is currently
// selected, matching the cover's actual wide-banner display shape. On confirm,
// confirmPhotoAdjust() sets currentTrip.coverPhoto directly (target:'cover'),
// which confirmCoverPick() below then respects instead of re-deriving from the
// raw, unedited photo array.
async function openCoverPhotoAdjuster(){
  const i = currentTrip._pickedCoverIndex ?? 0;
  // A photo already moved to cloud storage is a reference, not image data —
  // the crop tool needs the real image (from this device's copy, or the cloud).
  const src = await photoToDataUrl(currentTrip.photos[i]);
  if(!src){ showToast(t('toast.photoReadFail')); return; }
  currentTrip._coverAdjusted = true;
  startPhotoAdjuster(src, 'cover', 'sheetCoverPick', {shape:'rect', vw:320, vh:150, outputW:800, outputH:375});
}
function confirmCoverPick(){
  if(!currentTrip._coverAdjusted){
    const i = currentTrip._pickedCoverIndex;
    currentTrip.coverPhoto = (i!=null) ? currentTrip.photos[i] : (currentTrip.coverPhoto || currentTrip.photos[0]);
  } // else coverPhoto was already set by the adjuster — keep the cropped version
  delete currentTrip._pickedCoverIndex;
  delete currentTrip._coverAdjusted;
  closeSheets();
  if(coverPickMode==='onSave'){ finalizeSaveTrip(); }
  else { renderActivePhotoStrip(); showToast(t('toast.coverUpdated')); }
}
function skipCoverPick(){
  currentTrip.coverPhoto = null;
  delete currentTrip._pickedCoverIndex;
  delete currentTrip._coverAdjusted;
  closeSheets();
  if(coverPickMode==='onSave'){ finalizeSaveTrip(); }
  else { renderActivePhotoStrip(); showToast(t('toast.coverRemoved')); }
}
// The actual write to storage — shared by all three modes. Branches on
// isEditing to decide whether to overwrite the existing tripIndex entry in
// place or add a new one, since editing must never duplicate the trip.
async function finalizeSaveTrip(){
  // New sails: ask who can see it (Only me / Friends) — only when signed in,
  // since sharing needs an account. Edits keep their setting; it can be
  // changed any time from the chip at the top of the sail's page.
  if(!currentTrip.isEditing && !currentTrip.visibility){
    currentTrip.visibility = state.user ? await askTripVisibility() : 'private';
  }
  // Every sail gets an automatic "Weather on the water" report (sail-weather.js):
  // a recorded or imported track, or for a sail logged by hand, its Place name.
  // Marked waiting now, filled in once online. An edit that changes the date,
  // duration or place fetches it again.
  const needsWeatherReport = !currentTrip.receivedFrom && wxNeedsReport(currentTrip);
  if(needsWeatherReport) currentTrip.weatherReport = {status:'pending'};
  // GPS lock: a newly finished recording is locked now; an edited GPS sail goes
  // back to being a recorded sail (editing used to leave it marked "manual").
  if(!currentTrip.isEditing && !currentTrip.isManual){
    currentTrip.gpsRecorded = !!(currentTrip.path && currentTrip.path.length>1);
    if(currentTrip.gpsRecorded) currentTrip.gpsLock = gpsLockFrom(currentTrip, !!currentTrip._distOverridden);
  } else if(currentTrip.isEditing && currentTrip._gpsLocked){
    currentTrip.isManual = false;
    currentTrip.gpsRecorded = true;
  }
  delete currentTrip._gpsLocked; delete currentTrip._distOverridden;
  const savedBoat = currentTrip.boatId ? state.boats.find(b=>b.id===currentTrip.boatId) : null;
  currentTrip.boatName = savedBoat ? savedBoat.name : null; // shown to friends, who don't have your Fleet
  currentTrip.updatedAt = new Date().toISOString();
  const ok = await storeSet('trip:'+currentTrip.id, currentTrip);
  if(!ok){ showToast(t('toast.saveFailed')); return; }

  const indexEntry = {
    id: currentTrip.id, title: currentTrip.title, date: currentTrip.date,
    elapsedSeconds: currentTrip.elapsedSeconds, distanceNm: currentTrip.distanceNm,
    avgSpeed: currentTrip.avgSpeed, maxSpeed: currentTrip.maxSpeed,
    coverPhoto: currentTrip.coverPhoto, hasPhotos: currentTrip.photos.length>0,
    boatId: currentTrip.boatId, notes: currentTrip.notes, place: currentTrip.place,
    skipperId: currentTrip.skipperId||null
  };
  if(currentTrip.isEditing){
    const idx = state.tripIndex.findIndex(t=>t.id===currentTrip.id);
    if(idx>=0) state.tripIndex[idx] = indexEntry; else state.tripIndex.unshift(indexEntry);
  } else {
    state.tripIndex.unshift(indexEntry);
  }
  await storeSet(KEYS.INDEX, state.tripIndex);
  showToast(currentTrip.isEditing ? t('toast.changesSaved') : t('toast.journeySaved'));
  syncTripIfSignedIn(currentTrip);
  const savedId = currentTrip.id;
  currentTrip = null;
  clearActiveTripCheckpoint();
  nav('home');
  renderHomeStats();
  if(needsWeatherReport) await wxAddPending(savedId); // before opening, so an offline save is remembered
  openTripDetail(savedId);
}

/* ============================================================
   HISTORY
   ============================================================ */

/* ============================================================
   THEMED DATE & TIME PICKER — shared by the past-sail form and the Noticeboard form
   ------------------------------------------------------------
   Replaces the browser's own datetime-local widget (which ignored the app
   theme and, on Android, opened a plain spinner dialog). Tapping a Date/Time
   tap target opens #sheetDateTime with a month calendar and hour/minute
   scroll-wheels.

   The sheet edits a private draft (DT) and only hands the result back through
   DT.target.apply(dateStr, timeStr) when "Set" is tapped; Cancel/back discards it.
   A "target" describes who is asking:
     get()          -> {y,m,d,h,mi,hasTime} for the current value, or null if none yet
                       (m is 0-based, like JS Dates)
     apply(d, t)    -> called with 'YYYY-MM-DD' and 'HH:mm' ('' = no time chosen)
     optionalTime   -> true if a date without a time is a valid answer (Noticeboard)
     returnSheet    -> id of a sheet to reopen afterwards (Noticeboard form); null = just close
   For the past-sail form the value lives in a hidden <input type="datetime-local">
   (#pastDate, 'YYYY-MM-DDTHH:mm' local time) that endJourney()'s save code reads —
   anything that assigns #pastDate.value must call refreshPastDateDisplay() after.
   ============================================================ */
const DT_ITEM_PX = 44; // wheel row height — must match .wheel-item in the CSS
const DT = { y:0, m:0, d:1, h:0, mi:0, viewY:0, viewM:0, tab:'date', months:false, wheelsBuilt:false,
             target:null, hadTime:true, timeTouched:false };

// Locale for month/weekday names: the device's own locale when it matches the
// app language (so an en-GB phone gets "19 Sept 2026"), else the app's default.
function dtLocale(){
  const nav = (navigator.language || '').toLowerCase();
  return nav.startsWith(currentLang) ? navigator.language : currentLocale();
}
// First day of the week for the device's region, 0 = Sunday … 6 = Saturday.
function dtWeekStart(){
  try{
    const loc = new Intl.Locale(dtLocale());
    const wi = loc.getWeekInfo ? loc.getWeekInfo() : loc.weekInfo;
    if(wi && wi.firstDay) return wi.firstDay % 7; // Intl uses 1 = Mon … 7 = Sun
  }catch(e){}
  return currentLang==='he' ? 0 : 1;
}
const dtPad = n => String(n).padStart(2,'0');
function dtParse(v){ // 'YYYY-MM-DDTHH:mm' -> parts, or null
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(v || '');
  return m ? {y:+m[1], m:+m[2]-1, d:+m[3], h:+m[4], mi:+m[5]} : null;
}
function dtParseDate(v){ // 'YYYY-MM-DD' (optionally followed by a time) -> {y,m,d}, or null
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v || '');
  return m ? {y:+m[1], m:+m[2]-1, d:+m[3]} : null;
}
function dtNowParts(){
  const n = new Date();
  return {y:n.getFullYear(), m:n.getMonth(), d:n.getDate(), h:n.getHours(), mi:n.getMinutes()};
}
function dtFmtDate(p, opts){ return new Intl.DateTimeFormat(dtLocale(), opts).format(new Date(p.y, p.m, p.d)); }

/* ---- past-sail form ---- */
// Shows the current #pastDate value on the two tap targets in the form.
function refreshPastDateDisplay(){
  const dEl = document.getElementById('pastDateDisplay'), tEl = document.getElementById('pastTimeDisplay');
  if(!dEl || !tEl) return;
  const p = dtParse(document.getElementById('pastDate').value);
  if(!p){ dEl.textContent = tEl.textContent = '—'; return; }
  dEl.textContent = dtFmtDate(p, {day:'numeric', month:'short', year:'numeric'});
  tEl.textContent = dtPad(p.h) + ':' + dtPad(p.mi);
}
function openDateTimeSheet(tab){
  dtOpen(tab, {
    get: ()=>{ const p = dtParse(document.getElementById('pastDate').value); return p ? Object.assign(p, {hasTime:true}) : null; },
    apply: (d, t)=>{ document.getElementById('pastDate').value = d + 'T' + t; refreshPastDateDisplay(); },
    optionalTime: false, returnSheet: null
  });
}

/* ---- the sheet itself ---- */
function dtOpen(tab, target){
  DT.target = target;
  const cur = target.get();
  const base = cur || Object.assign(dtNowParts(), {hasTime:false});
  DT.y = base.y; DT.m = base.m; DT.d = base.d;
  DT.hadTime = target.optionalTime ? !!(cur && cur.hasTime) : true;
  DT.h  = (cur && cur.hasTime) ? cur.h  : (target.optionalTime ? 9 : base.h);
  DT.mi = (cur && cur.hasTime) ? cur.mi : (target.optionalTime ? 0 : base.mi);
  DT.timeTouched = false;
  DT.viewY = DT.y; DT.viewM = DT.m; DT.months = false;
  if(!DT.wheelsBuilt){
    dtBuildWheel(document.getElementById('wheelHour'), 'h', 24);
    dtBuildWheel(document.getElementById('wheelMin'), 'mi', 60);
    DT.wheelsBuilt = true;
  }
  document.getElementById('dtClearTimeRow').style.display = target.optionalTime ? 'block' : 'none';
  openSheet('sheetDateTime');
  dtRenderDow();
  dtSetTab(tab || 'date');
}
function dtSetTab(tab){
  DT.tab = tab;
  document.getElementById('dtPaneDate').style.display = tab==='date' ? 'block' : 'none';
  document.getElementById('dtPaneTime').style.display = tab==='time' ? 'block' : 'none';
  document.getElementById('dtTabDate').classList.toggle('active', tab==='date');
  document.getElementById('dtTabTime').classList.toggle('active', tab==='time');
  dtRenderTabs();
  if(tab==='date') dtRenderCalendar();
  // A wheel can only be scrolled into position once it is actually visible.
  else requestAnimationFrame(()=>{ dtWheelSet(document.getElementById('wheelHour'), DT.h); dtWheelSet(document.getElementById('wheelMin'), DT.mi); });
}
function dtHasTime(){ return !DT.target.optionalTime || DT.hadTime || DT.timeTouched; }
function dtRenderTabs(){
  document.getElementById('dtTabDateVal').textContent = dtFmtDate(DT, {weekday:'short', day:'numeric', month:'short'});
  document.getElementById('dtTabTimeVal').textContent = dtHasTime() ? dtPad(DT.h) + ':' + dtPad(DT.mi) : t('noticeboard.anyTime');
}
function dtRenderDow(){
  const ws = dtWeekStart(), fmt = new Intl.DateTimeFormat(dtLocale(), {weekday:'narrow'});
  let html = '';
  for(let i=0;i<7;i++) html += '<span>' + fmt.format(new Date(2023, 0, 1 + (ws + i) % 7)) + '</span>'; // 1 Jan 2023 was a Sunday
  document.getElementById('calDow').innerHTML = html;
}
function dtRenderCalendar(){
  const title = document.getElementById('calTitle'), grid = document.getElementById('calGrid'),
        dow = document.getElementById('calDow'), months = document.getElementById('calMonths');
  const first = new Date(DT.viewY, DT.viewM, 1);
  grid.style.display = dow.style.display = DT.months ? 'none' : '';
  months.style.display = DT.months ? '' : 'none';
  if(DT.months){
    title.textContent = String(DT.viewY);
    const fmt = new Intl.DateTimeFormat(dtLocale(), {month:'short'});
    let mh = '';
    for(let i=0;i<12;i++) mh += '<button type="button" class="cal-month' + (DT.viewY===DT.y && i===DT.m ? ' sel' : '') + '" onclick="dtPickMonth(' + i + ')">' + fmt.format(new Date(DT.viewY, i, 1)) + '</button>';
    months.innerHTML = mh;
    return;
  }
  title.textContent = new Intl.DateTimeFormat(dtLocale(), {month:'long', year:'numeric'}).format(first);
  const lead = (first.getDay() - dtWeekStart() + 7) % 7;
  const dim = new Date(DT.viewY, DT.viewM + 1, 0).getDate();
  const now = new Date();
  let html = '';
  for(let i=0;i<lead;i++) html += '<span></span>';
  for(let d=1; d<=dim; d++){
    const isSel = DT.viewY===DT.y && DT.viewM===DT.m && d===DT.d;
    const isToday = DT.viewY===now.getFullYear() && DT.viewM===now.getMonth() && d===now.getDate();
    html += '<button type="button" class="cal-day' + (isSel ? ' sel' : isToday ? ' today' : '') + '" onclick="dtPickDay(' + d + ')">' + d + '</button>';
  }
  grid.innerHTML = html;
}
function dtNav(dir){ // ‹ › — a month at a time, or a year at a time in the month picker
  if(DT.months){ DT.viewY += dir; }
  else { DT.viewM += dir; if(DT.viewM < 0){ DT.viewM = 11; DT.viewY--; } else if(DT.viewM > 11){ DT.viewM = 0; DT.viewY++; } }
  dtRenderCalendar();
}
function dtToggleMonths(){ DT.months = !DT.months; dtRenderCalendar(); }
function dtPickMonth(i){ DT.viewM = i; DT.months = false; dtRenderCalendar(); }
function dtPickDay(d){
  DT.y = DT.viewY; DT.m = DT.viewM; DT.d = d;
  dtRenderCalendar(); dtRenderTabs();
}

// Scroll-snap wheel: rows are DT_ITEM_PX tall, the row centred under the
// highlight band is (scrollTop / DT_ITEM_PX) rounded.
function dtBuildWheel(el, key, count){
  let html = '';
  for(let i=0;i<count;i++) html += '<div class="wheel-item" data-i="' + i + '">' + dtPad(i) + '</div>';
  el.innerHTML = html;
  el._sel = -1;
  el.addEventListener('scroll', ()=>{
    cancelAnimationFrame(el._raf);
    el._raf = requestAnimationFrame(()=>{
      const i = Math.max(0, Math.min(count-1, Math.round(el.scrollTop / DT_ITEM_PX)));
      if(i !== el._sel){ dtWheelMark(el, i); DT[key] = i; DT.timeTouched = true; dtRenderTabs(); }
    });
  }, {passive:true});
  el.addEventListener('click', (e)=>{
    const it = e.target.closest('.wheel-item');
    if(it) el.scrollTo({top: (+it.dataset.i) * DT_ITEM_PX, behavior:'smooth'});
  });
}
function dtWheelMark(el, i){
  if(el._sel >= 0 && el.children[el._sel]) el.children[el._sel].classList.remove('sel');
  el._sel = i;
  if(el.children[i]) el.children[i].classList.add('sel');
}
function dtWheelSet(el, i){ dtWheelMark(el, i); el.scrollTop = i * DT_ITEM_PX; }

function dtNow(){
  Object.assign(DT, dtNowParts());
  DT.timeTouched = true;
  DT.viewY = DT.y; DT.viewM = DT.m; DT.months = false;
  dtSetTab(DT.tab);
}
// After Set/Cancel: back to the sheet that asked (Noticeboard form), or just close.
function dtFinish(){
  const back = DT.target && DT.target.returnSheet;
  if(back) openSheet(back); else closeSheets();
}
function dtCancel(){ dtFinish(); }
function dtApply(){
  const time = dtHasTime() ? dtPad(DT.h) + ':' + dtPad(DT.mi) : '';
  DT.target.apply(DT.y + '-' + dtPad(DT.m+1) + '-' + dtPad(DT.d), time);
  dtFinish();
}
// Noticeboard only: keep the date, drop the time ("any time that day")
function dtClearTime(){
  DT.hadTime = false; DT.timeTouched = false;
  dtApply();
}
