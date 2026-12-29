// ===== friends.js =====
// FRIENDS — mutual friendships (request + accept), like Facebook.
//
// Needs these in Supabase (all in supabase/00-full-database-setup.sql):
//   public_profiles  — the small, searchable "business card" (username, name, avatar)
//                      other signed-in users may see. The full profile stays private.
//   friendships      — one row per pair: 'pending' (request sent) or 'accepted'.
//                      Declining, cancelling and unfriending all DELETE the row.
//   trips.visibility — 'private' | 'friends'. Friends can read 'friends' sails only;
//                      the database's security rules enforce that, not this file.
//   noticeboard.visibility — the same for Noticeboard plans.
//                      A friend's page shows their shared UPCOMING plans above their sails.
//
// Screens:
//   screen-friends — your username, search for sailors, requests, your friends
//   screen-friend  — one friend's page: their card + the sails they shared
//   screen-blocked — Settings › Blocked sailors (18.11.2026)
//
// BLOCK AND REPORT (18.11.2026, supabase/block-and-report.sql). Google Play's
// user-generated content policy expects users to be able to block and report.
//   • Block: block_user() adds the block and removes any friendship, request and
//     unadded sent sails between the two. The database then refuses new requests
//     and sails between them, and hides the blocker from the blocked person's search.
//   • Report: a "Contact us" message (feedback table) with topic 'report', so it
//     emails Pete straight away (email-alerts.sql). Pete reviews each report and can
//     remove content or close an account that breaks the Terms of Use.
// A friend's sail opens in the normal trip detail screen in read-only mode
// (see openTripDetail(id, from, friendView) in history-maps.js).
//
// Everything here is a no-op while signed out.
//
// SHOW_ALL_SAILORS_FOR_TESTING (switched OFF 02.11.2026): when true it lists every
// sailor who has a public card (i.e. has chosen a username) — at the bottom of the
// Friends screen and as a sideways-scrolling row on the Profile screen. Now friends
// are found only by searching a username, name or full email address.
const SHOW_ALL_SAILORS_FOR_TESTING = false; // switched off 02.11.2026 for the Google Play release: find friends by username, name or email

// SAFETY NET for live updates. Friend requests normally arrive instantly through
// Supabase Realtime (the friends channel in auth.js). If that ever misses one —
// the phone was asleep, the connection dropped, or realtime isn't switched on for
// the friendships table — the app also re-checks:
//   • every FRIENDS_POLL_MS while the app is open on screen, and
//   • straight away whenever the app comes back to the foreground.
// Each check is two or three tiny queries, so this is cheap.
const FRIENDS_POLL_MS = 20000;

Object.assign(TRANSLATIONS.en, {
  'friends.title': 'Friends',
  'friends.signedOutTitle': 'Sign in to add friends',
  'friends.signedOutHint': 'Friends can see the sails you choose to share with them.',
  'friends.signIn': 'Sign In / Create Account',
  'friends.loading': 'Loading…',
  'friends.loadFailed': "Couldn't load friends — check your connection.",
  'friends.retry': 'Try again',
  'friends.chooseTitle': 'Choose your username',
  'friends.chooseHint': 'This is how other sailors find you. 3–20 characters: letters, numbers and spaces are fine.',
  'friends.usernamePh': 'e.g. Pete Jackson',
  'friends.save': 'Save username',
  'friends.cancel': 'Cancel',
  'friends.change': 'Change',
  'friends.badFormat': 'Use 3–20 characters: letters, numbers and single spaces (. _ - are fine too).',
  'ugate.title': 'Choose your username',
  'ugate.sub': 'This is how other sailors find you and add you as a friend.',
  'ugate.ph': 'e.g. Pete Jackson',
  'ugate.rules': '3–20 characters. Letters, numbers and spaces are fine.',
  'ugate.save': 'Save and continue',
  'ugate.public': 'Your username, name and profile photo let other sailors find you and add you as a friend. Your sails stay private unless you share them with friends.',
  'ugate.signOut': 'Sign out',
  'friends.taken': 'That username is already taken.',
  'friends.saved': 'Username saved ⚓',
  'friends.searchPh': 'Find sailors by username, name or email…',
  'friends.emailNotFound': 'No sailor with that email. Check it, or ask them for their username.',
  'friends.searchHint': 'Type at least 2 letters.',
  'friends.noResults': 'No sailors found.',
  'friends.requests': 'Friend requests',
  'friends.sent': 'Requests sent',
  'friends.yourFriends': 'Your friends',
  'friends.noFriends': 'No friends yet — search for a sailor above to send a request.',
  'friends.add': 'Add',
  'friends.accept': 'Accept',
  'friends.decline': 'Decline',
  'friends.cancelRequest': 'Cancel',
  'friends.requested': 'Requested',
  'friends.isFriend': 'Friends ✓',
  'friends.needUsername': 'Choose a username first.',
  'friends.requestSent': 'Friend request sent',
  'friends.nowFriends': "You're now friends ⚓",
  'friends.actionFailed': 'Something went wrong — try again.',
  'friends.count': '{n} friends',
  'friends.countOne': '1 friend',
  'friends.pending': '{n} new',
  'friends.cardEmpty': 'Find sailors you know and share your sails.',
  'friends.sharedSails': 'Shared sails',
  'friends.noSharedSails': "{name} hasn't shared any sails with friends yet.",
  'friends.remove': 'Remove friend',
  'friends.removed': 'Friend removed',
  'friends.sharedBy': 'Shared by {name}',
  'friends.about': 'About',
  'friends.statsShared': 'Shared sailing',
  'friends.statSails': 'Sails',
  'friends.statDistance': 'Distance',
  'friends.statTime': 'Time at sea',
  'friends.statLongest': 'Longest sail',
  'friends.noDetails': "{name} hasn't added any profile details yet.",
  'friends.onApp': 'Sailors on NimoSail',
  'friends.onAppHint': 'Everyone testing the app who has chosen a username.',
  'friends.onAppEmpty': 'No other sailors yet.',
  'friends.you': 'You',
  'friends.notFriendsYet': 'Become friends with {name} to see the sails they share.',
  'friends.addFriend': 'Add friend',
  'friends.requestPending': 'Friend request sent — waiting for {name} to accept.',
  'friends.acceptRequest': 'Accept friend request',
  'friends.pickUsernameForList': 'Choose a username on the Friends screen so other testers can find you too.',
  'dlg.removeFriend.title': 'Remove {name}?',
  'dlg.removeFriend.body': "You'll stop seeing each other's shared sails. You can send a new request later.",
  'dlg.removeFriend.ok': 'Remove',
  'vis.askTitle': 'Who can see this sail?',
  'vis.askBody': 'You can change this later from the sail’s page.',
  'vis.private': '🔒 Only me',
  'vis.friends': '👥 Friends',
  'vis.chipPrivate': '🔒 Only me',
  'vis.chipFriends': '👥 Friends can see this',
  'vis.nowPrivate': 'Only you can see this sail now',
  'vis.nowFriends': 'Your friends can see this sail now',
  'plan.askTitle': 'Who can see this plan?',
  'plan.askBody': 'You can change this later by opening the plan.',
  'plan.whoCanSee': 'Who can see this?',
  'plan.chipFriends': '👥 Friends can see this',
  'plan.sharedTag': '👥 Shared',
  'friends.upcomingPlans': 'Upcoming plans',
  // Block and report (18.11.2026)
  'block.link': 'Block {name}',
  'block.blockedHint': "You've blocked {name}. They can't find you, send you friend requests or send you sails.",
  'block.unblock': 'Unblock',
  'block.done': '{name} is blocked',
  'block.undone': '{name} is unblocked',
  'block.settingsLink': 'Blocked sailors',
  'block.screenTitle': 'Blocked sailors',
  'block.screenHint': "People you've blocked can't find you, send you friend requests or send you sails. Unblocking doesn't make you friends again.",
  'block.none': "You haven't blocked anyone.",
  'dlg.blockUser.title': 'Block {name}?',
  'dlg.blockUser.body': "They won't be able to find you, send you friend requests or send you sails. If you're friends, you'll stop being friends. They aren't told.",
  'dlg.blockUser.ok': 'Block',
  'report.link': 'Report {name}',
  'report.sailLink': 'Report this sail',
  'report.title': 'Report {name}',
  'report.sailTitle': 'Report this sail',
  'report.why': 'What is wrong?',
  'report.rPhoto': 'Inappropriate photo',
  'report.rText': 'Offensive or abusive text',
  'report.rHarass': 'Harassment or unwanted contact',
  'report.rSpam': 'Spam or fake account',
  'report.rOther': 'Something else',
  'report.detailsPh': 'Anything that helps us look into it (optional)',
  'report.send': 'Send report',
  'report.cancel': 'Cancel',
  'report.pickReason': 'Choose what is wrong first.',
  'report.sent': "Thanks. We'll look into it.",
  'report.failed': "Couldn't send the report. Check your connection and try again.",
  'report.offline': "You're offline. Connect to the internet to send a report.",
  'report.alsoBlock': 'Also block {name}',
});

// Hebrew (checked by a native speaker, Dec 2026)
Object.assign(TRANSLATIONS.he, {
  'friends.title': 'חברים',
  'friends.signedOutTitle': 'התחברו כדי להוסיף חברים',
  'friends.signedOutHint': 'חברים יכולים לראות את ההפלגות שתבחרו לשתף איתם.',
  'friends.signIn': 'התחברות / יצירת חשבון',
  'friends.loading': 'טוען…',
  'friends.loadFailed': 'לא יכול לטעון חברים - בדקו את החיבור לאינטרנט.',
  'friends.retry': 'נסה שוב',
  'friends.chooseTitle': 'בחרו שם משתמש',
  'friends.chooseHint': 'כך שייטים אחרים ימצאו אתכם. 3–20 תווים: אותיות, מספרים ורווחים.',
  'friends.usernamePh': 'לדוגמה: פיט ג׳קסון',
  'friends.save': 'שמור שם משתמש',
  'friends.cancel': 'ביטול',
  'friends.change': 'שינוי',
  'friends.badFormat': 'השתמשו ב־3–20 תווים: אותיות, מספרים ורווח בודד (מותר גם . _ -).',
  'ugate.title': 'בחרו שם משתמש',
  'ugate.sub': 'כך שייטים אחרים ימצאו אתכם ויוסיפו אתכם כחברים.',
  'ugate.ph': 'לדוגמה: פיט ג׳קסון',
  'ugate.rules': '3–20 תווים. אותיות, מספרים ורווחים.',
  'ugate.save': 'שמור והמשך',
  'ugate.public': 'שם המשתמש, השם ותמונת הפרופיל שלכם מאפשרים לשייטים אחרים למצוא אתכם ולהוסיף אתכם כחברים. ההפלגות שלכם נשארות פרטיות אלא אם תשתפו אותן עם חברים.',
  'ugate.signOut': 'התנתקות',
  'friends.taken': 'שם המשתמש הזה כבר תפוס.',
  'friends.saved': 'שם המשתמש נשמר ⚓',
  'friends.searchPh': 'חיפוש שייטים לפי שם משתמש, שם או אימייל…',
  'friends.searchHint': 'הקלידו לפחות 2 אותיות.',
  'friends.noResults': 'לא נמצאו שייטים.',
  'friends.requests': 'בקשות חברות',
  'friends.sent': 'בקשות שנשלחו',
  'friends.yourFriends': 'החברים שלכם',
  'friends.noFriends': 'אין חברים עדיין — חפשו שייט למעלה כדי לשלוח בקשה.',
  'friends.add': 'הוסף',
  'friends.accept': 'אשר',
  'friends.decline': 'דחה',
  'friends.cancelRequest': 'ביטול',
  'friends.requested': 'נשלחה בקשה',
  'friends.isFriend': 'חברים ✓',
  'friends.needUsername': 'בחרו קודם שם משתמש.',
  'friends.requestSent': 'בקשת החברות נשלחה',
  'friends.nowFriends': 'אתם חברים עכשיו ⚓',
  'friends.actionFailed': 'משהו השתבש — נסו שוב.',
  'friends.count': '{n} חברים',
  'friends.countOne': 'חבר אחד',
  'friends.pending': '{n} חדשים',
  'friends.cardEmpty': 'מצאו שייטים שאתם מכירים ושתפו את ההפלגות שלכם.',
  'friends.sharedSails': 'הפלגות משותפות',
  'friends.noSharedSails': '{name} עדיין לא שיתפו הפלגות עם חברים.',
  'friends.remove': 'הסר חבר',
  'friends.removed': 'החבר הוסר',
  'friends.sharedBy': 'שותף על ידי {name}',
  'friends.about': 'אודות',
  'friends.statsShared': 'הפלגות משותפות',
  'friends.statSails': 'הפלגות',
  'friends.statDistance': 'מרחק',
  'friends.statTime': 'זמן בים',
  'friends.statLongest': 'ההפלגה הארוכה ביותר',
  'friends.noDetails': '{name} עדיין לא הוסיפו פרטי פרופיל.',
  'friends.onApp': 'שייטים ב־NimoSail',
  'friends.onAppHint': 'כל מי שבודק את האפליקציה ובחר שם משתמש.',
  'friends.onAppEmpty': 'אין עדיין שייטים אחרים.',
  'friends.you': 'אתם',
  'friends.notFriendsYet': 'הפכו לחברים של {name} כדי לראות את ההפלגות שהם משתפים.',
  'friends.addFriend': 'הוספת חבר',
  'friends.requestPending': 'בקשת החברות נשלחה — ממתינים לאישור של {name}.',
  'friends.acceptRequest': 'אישור בקשת חברות',
  'friends.pickUsernameForList': 'בחרו שם משתמש במסך החברים כדי שגם בודקים אחרים ימצאו אתכם.',
  'dlg.removeFriend.title': 'להסיר את {name}?',
  'dlg.removeFriend.body': 'לא תראו יותר את ההפלגות המשותפות אחד של השני. ניתן בהמשך לשלוח בקשה חדשה.',
  'dlg.removeFriend.ok': 'להסיר',
  'vis.askTitle': 'מי יכול לראות את ההפלגה הזו?',
  'vis.askBody': 'אפשר לשנות זאת מאוחר יותר מדף ההפלגה.',
  'vis.private': '🔒 רק אני',
  'vis.friends': '👥 חברים',
  'vis.chipPrivate': '🔒 רק אני',
  'vis.chipFriends': '👥 גלוי לחברים',
  'vis.nowPrivate': 'עכשיו רק אתם יכולים לראות את ההפלגה',
  'vis.nowFriends': 'עכשיו החברים שלכם יכולים לראות את ההפלגה',
  'plan.askTitle': 'מי יכול לראות את התוכנית הזו?',
  'plan.askBody': 'ניתן לשנות בהמשך בפתיחת התוכנית.',
  'plan.whoCanSee': 'מי יכול לראות את זה?',
  'plan.chipFriends': '👥 גלוי לחברים',
  'plan.sharedTag': '👥 משותף',
  'friends.upcomingPlans': 'תוכניות קרובות',
  // חסימה ודיווח (18.11.2026)
  'block.link': 'חסימת {name}',
  'block.blockedHint': 'חסמתם את {name}. הם לא יכולים למצוא אתכם, לשלוח לכם בקשות חברות או לשלוח לכם הפלגות.',
  'block.unblock': 'ביטול חסימה',
  'block.done': '{name} נחסם/ה',
  'block.undone': 'החסימה של {name} בוטלה',
  'block.settingsLink': 'ימאים חסומים',
  'block.screenTitle': 'ימאים חסומים',
  'block.screenHint': 'מי שחסמתם לא יכול למצוא אתכם, לשלוח לכם בקשות חברות או לשלוח לכם הפלגות. ביטול חסימה לא מחזיר את החברות.',
  'block.none': 'לא חסמתם אף אחד.',
  'dlg.blockUser.title': 'לחסום את {name}?',
  'dlg.blockUser.body': 'הם לא יוכלו למצוא אתכם, לשלוח לכם בקשות חברות או לשלוח לכם הפלגות. אם אתם חברים, החברות תוסר. הם לא יקבלו הודעה על כך.',
  'dlg.blockUser.ok': 'חסימה',
  'report.link': 'דיווח על {name}',
  'report.sailLink': 'דיווח על הפלגה זו',
  'report.title': 'דיווח על {name}',
  'report.sailTitle': 'דיווח על הפלגה זו',
  'report.why': 'מה הבעיה?',
  'report.rPhoto': 'תמונה לא הולמת',
  'report.rText': 'טקסט פוגעני או מעליב',
  'report.rHarass': 'הטרדה או פנייה לא רצויה',
  'report.rSpam': 'ספאם או חשבון מזויף',
  'report.rOther': 'משהו אחר',
  'report.detailsPh': 'כל פרט שיעזור לנו לבדוק (לא חובה)',
  'report.send': 'שליחת דיווח',
  'report.cancel': 'ביטול',
  'report.pickReason': 'קודם בחרו מה הבעיה.',
  'report.sent': 'תודה. נבדוק את זה.',
  'report.failed': 'דיווח לא נשלח. בדקו את החיבור ונסו שוב.',
  'report.offline': 'אין חיבור לאינטרנט. התחברו כדי לשלוח דיווח.',
  'report.alsoBlock': 'לחסום גם את {name}',
});


// A "two people" icon for the visibility question, used through showConfirm().
CONFIRM_ICONS.users = '<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.4 2.7-6 6-6s6 2.6 6 6"/><circle cx="17" cy="9" r="2.4"/><path d="M16.5 14.3c2.5.4 4.5 2.5 4.5 5.4"/>';

let _friendsReloadQueued = false;
let friendsState = { loaded:false, loading:false, failed:false, me:null, rows:[], people:{} };
let myBlocks = { ids:new Set(), loaded:false };   // people I've blocked (18.11.2026)
let friendUsernameEditing = false;   // true while the "change username" form is open
let openFriendId = null;             // whose page screen-friend is showing
let friendPageFrom = 'friends';      // screen the friend page's back arrow returns to
// TESTING: every public card on the app (see SHOW_ALL_SAILORS_FOR_TESTING)
let allSailors = { list:null, loading:false, failed:false };

function resetFriendsState(){
  friendsState = { loaded:false, loading:false, failed:false, me:null, rows:[], people:{} };
  myBlocks = { ids:new Set(), loaded:false };
  friendUsernameEditing = false;
  allSailors = { list:null, loading:false, failed:false };
  // 18.11.2026: also forget the last account's search and which friend's page or
  // shared sail was open, so the next account to sign in never sees them.
  openFriendId = null;
  window._friendDetail = null;
  if(typeof _friendSearchTimer !== 'undefined'){ clearTimeout(_friendSearchTimer); _friendSearchResults = null; }
  const input = document.getElementById('friendSearchInput');
  if(input) input.value = '';
  const results = document.getElementById('friendSearchResults');
  if(results) results.innerHTML = '';
}

/* ---------- derived lists ---------- */
function friendOtherId(row){ return row.requester_id === state.user.id ? row.addressee_id : row.requester_id; }
function friendRows(){ return friendsState.rows.filter(r=>r.status==='accepted'); }
function incomingRequests(){ return friendsState.rows.filter(r=>r.status==='pending' && r.addressee_id===state.user.id); }
function outgoingRequests(){ return friendsState.rows.filter(r=>r.status==='pending' && r.requester_id===state.user.id); }
function friendshipWith(userId){ return friendsState.rows.find(r=>friendOtherId(r)===userId) || null; }
// Someone's public card: from the friends data, or failing that the all-sailors list.
function personById(id){
  return friendsState.people[id] || (allSailors.list||[]).find(p=>p.user_id===id) || null;
}
function personName(p){ return (p && (p.display_name || p.username)) || t('default.sailorName'); }

/* ---------- loading ---------- */
// Pulls this person's public card, every friendship row they're part of, and
// the public cards of everyone on the other side of those rows.
// Waking the phone after hours: the 20-second friends check can fire before
// Supabase has renewed the sign-in pass (it lasts an hour). The request then
// goes out with an expired pass ("JWT expired", PGRST303) or none, so it's
// treated as signed out ("permission denied for table friendships", 42501).
// Seen 21 Nov - 4 Dec 2026. These two codes get one renew-and-retry before
// anything is reported; a real permissions problem still fails the retry and
// is reported as usual. (09.12.2026)
let _friendsAuthRetried = false;
function isAuthTimingError(e){
  const code = (e && e.code) || '';
  const msg = (e && e.message) || String(e || '');
  return code === '42501' || code === 'PGRST303' || /JWT expired|permission denied for table/i.test(msg);
}
async function loadFriendsData(){
  if(!state.user){ resetFriendsState(); refreshFriendsUI(); return; }
  if(friendsState.loading){ _friendsReloadQueued = true; return; } // one more pass once this finishes
  friendsState.loading = true;
  _friendsReloadQueued = false;
  const me = state.user.id;
  let unchanged = false;
  try{
    const sb = getSupabaseClient();
    const [mine, rel, blk] = await Promise.all([
      sb.from('public_profiles').select('user_id,username,display_name,avatar_url').eq('user_id', me).maybeSingle(),
      sb.from('friendships').select('id,requester_id,addressee_id,status,created_at'),
      sb.from('blocks').select('blocked_id')
    ]);
    if(mine.error) throw mine.error;
    if(rel.error) throw rel.error;
    // Blocks: if the table isn't there yet (block-and-report.sql not run), carry on without them
    if(blk.error) console.warn('blocks load failed', blk.error);
    else myBlocks = { ids: new Set((blk.data||[]).map(b=>b.blocked_id)), loaded:true };
    const rows = rel.data || [];
    // Everyone on the other side of a friendship row, plus people I've blocked (for Blocked sailors)
    const otherIds = [...new Set([...rows.map(r=> r.requester_id===me ? r.addressee_id : r.requester_id), ...myBlocks.ids])];
    const people = {};
    if(otherIds.length){
      const { data, error } = await sb.from('public_profiles')
        .select('user_id,username,display_name,avatar_url').in('user_id', otherIds);
      if(error) throw error;
      (data||[]).forEach(p=>{ people[p.user_id] = p; });
    }
    if(!state.user || state.user.id !== me) return; // signed out / switched account while loading
    // Nothing changed since last time (the usual case for the background re-checks)?
    // Then don't redraw — keeps scroll positions and anything being typed untouched.
    unchanged = friendsState.loaded && !friendsState.failed &&
      JSON.stringify([friendsState.me, friendsState.rows, friendsState.people]) === JSON.stringify([mine.data || null, rows, people]);
    friendsState = { loaded:true, loading:false, failed:false, me: mine.data || null, rows, people };
    _friendsAuthRetried = false;
  }catch(e){
    // No signal: expected, and the next check (every 20 s) will try again — so warn, don't report
    if(isNetworkError(e)) console.warn('friends load failed (no connection)', e);
    else if(isAuthTimingError(e) && !_friendsAuthRetried){
      // Sign-in pass not renewed yet: renew it now and load again straight away
      // (the reload runs through _friendsReloadQueued, just below the finally).
      console.warn('friends load: sign-in pass expired, renewing and retrying', e);
      _friendsAuthRetried = true;
      try{ await getSupabaseClient().auth.refreshSession(); }catch(err){ console.warn('session refresh failed', err); }
      _friendsReloadQueued = true;
    }
    else{
      console.error('friends load failed', e);
      _friendsAuthRetried = false;
      friendsState.failed = !friendsState.loaded;
    }
  }finally{
    friendsState.loading = false;
  }
  if(!state.user || state.user.id !== me) return;
  if(_friendsReloadQueued){ _friendsReloadQueued = false; return loadFriendsData(); }
  updateUsernameGate();
  if(!unchanged) refreshFriendsUI();
  // Keep the public card's name/photo in step with the local profile, quietly.
  if(friendsState.me) syncPublicProfileIfSignedIn(true);
  // Sails friends have sent you (share.js), shown at the top of History
  if(typeof loadIncomingSails === 'function') loadIncomingSails();
  // Crew card that looks like a friend? Ask "Same person?" (crew-friends.js)
  if(typeof checkCrewFriendMatches === 'function') setTimeout(checkCrewFriendMatches, 1500);
}

// Called by applySession() (auth.js) whenever the signed-in account changes.
function onFriendsSessionChanged(){
  const uid = state.user ? state.user.id : null;
  if(onFriendsSessionChanged._last === uid) return;
  onFriendsSessionChanged._last = uid;
  resetFriendsState();
  refreshFriendsUI();
  updateUsernameGate();
  if(uid) loadFriendsData();
}

// Redraws whatever friends UI is currently visible, plus the nav badge.
function refreshFriendsUI(){
  updateFriendsBadge();
  const active = (document.querySelector('.screen.active')||{}).id;
  if(active==='screen-friends') renderFriendsScreen();
  if(active==='screen-friend') renderFriendPage();
  if(active==='screen-profile' && typeof renderProfileFriends==='function'){ renderProfileFriends(); renderProfileSailors(); }
}
function updateFriendsBadge(){
  const n = state.user && friendsState.loaded ? incomingRequests().length : 0;
  const el = document.getElementById('navFriendsBadge');
  if(el){ el.textContent = n>9 ? '9+' : String(n); el.style.display = n ? 'flex' : 'none'; }
}

// Re-fetch friends (and, on the screens that show it, the all-sailors list) quietly.
function refreshFriendsNow(){
  if(!state.user || document.visibilityState === 'hidden') return;
  loadFriendsData();
  const active = (document.querySelector('.screen.active')||{}).id;
  if(SHOW_ALL_SAILORS_FOR_TESTING && (active==='screen-friends' || active==='screen-profile')) loadAllSailors();
}
setInterval(refreshFriendsNow, FRIENDS_POLL_MS);
document.addEventListener('visibilitychange', ()=>{ if(document.visibilityState === 'visible') refreshFriendsNow(); });

/* ---------- public card (username / name / small avatar) ---------- */
// Shrinks the profile photo to a small square JPEG so the public card stays light.
function smallAvatarFrom(src){
  return new Promise(resolve=>{
    if(!src) return resolve(null);
    const img = new Image();
    img.onload = ()=>{
      const size = 128, c = document.createElement('canvas');
      c.width = size; c.height = size;
      const s = Math.min(img.width, img.height);
      c.getContext('2d').drawImage(img, (img.width-s)/2, (img.height-s)/2, s, s, 0, 0, size, size);
      try{ resolve(c.toDataURL('image/jpeg', 0.8)); }catch(e){ resolve(null); }
    };
    img.onerror = ()=>resolve(null);
    img.src = src;
  });
}
let _publicAvatarCache = { src:null, small:null };
async function currentSmallAvatar(){
  const src = state.profile.avatar || null;
  // The profile photo may be a photo-storage reference now: fetch the real image first.
  if(_publicAvatarCache.src !== src){ _publicAvatarCache = { src, small: await smallAvatarFrom(isPhotoRef(src) ? await photoToDataUrl(src) : src) }; }
  return _publicAvatarCache.small;
}
// Pushes the local name + photo to the public card (only once a username exists).
// onlyIfChanged skips the write when nothing differs.
async function syncPublicProfileIfSignedIn(onlyIfChanged){
  if(!state.user || !friendsState.me) return;
  const display_name = (state.profile.name||'').trim() || null;
  const avatar_url = await currentSmallAvatar();
  if(onlyIfChanged && friendsState.me.display_name===display_name && friendsState.me.avatar_url===avatar_url) return;
  const { error } = await getSupabaseClient().from('public_profiles')
    .update({ display_name, avatar_url, updated_at: new Date().toISOString() }).eq('user_id', state.user.id);
  if(error){ console.error('public profile sync failed', error); return; }
  friendsState.me = { ...friendsState.me, display_name, avatar_url };
}

/* ---------- usernames ----------
   Usernames can be written the way people write their names: "Pete Jackson", "Sea Breeze 2".
   Rules (the database checks the same thing — see usernames-with-spaces.sql):
     • 3–20 characters
     • letters (any language, so Hebrew, Spanish accents etc. work), numbers, and . _ - '
     • single spaces between words (extra spaces are tidied up automatically)
   Capitals are kept as typed, but two usernames that differ only in capitals count as the
   same name, so "pete jackson" is taken if "Pete Jackson" exists. */
const USERNAME_RE = /^[\p{L}\p{N}._'’׳-]+(?: [\p{L}\p{N}._'’׳-]+)*$/u;
function normaliseUsername(v){ return String(v||'').replace(/^\s*@/, '').replace(/\s+/g, ' ').trim(); }
function isValidUsername(u){ return u.length >= 3 && u.length <= 20 && USERNAME_RE.test(u); }

async function saveUsername(){
  const ok = await saveUsernameFrom('friendUsernameInput', 'friendUsernameError', 'friendUsernameSave');
  if(ok){ friendUsernameEditing = false; refreshFriendsUI(); }
}
// Validates and saves the username typed in inputId. Shared by the Friends screen form and the
// username gate. Returns true when saved.
async function saveUsernameFrom(inputId, errId, btnId){
  const input = document.getElementById(inputId);
  const errEl = document.getElementById(errId);
  const username = normaliseUsername(input.value);
  input.value = username;
  errEl.style.display = 'none';
  if(!isValidUsername(username)){ errEl.textContent = t('friends.badFormat'); errEl.style.display = 'block'; return false; }
  // Unchanged name (e.g. only re-saved from the Change form): nothing to do.
  if(friendsState.me && friendsState.me.username === username) return true;
  const btn = document.getElementById(btnId);
  btn.disabled = true;
  try{
    const row = {
      user_id: state.user.id, username,
      display_name: (state.profile.name||'').trim() || null,
      avatar_url: await currentSmallAvatar(),
      updated_at: new Date().toISOString()
    };
    const { error } = await getSupabaseClient().from('public_profiles').upsert(row);
    if(error){
      if(error.code === '23505'){ errEl.textContent = t('friends.taken'); errEl.style.display = 'block'; return false; }
      // 23514 = the database's format check said no (e.g. the new SQL hasn't been run yet).
      if(error.code === '23514'){ errEl.textContent = t('friends.badFormat'); errEl.style.display = 'block'; return false; }
      throw error;
    }
    friendsState.me = row;
    showToast(t('friends.saved'));
    updateUsernameGate();
    refreshFriendsUI();
    if(SHOW_ALL_SAILORS_FOR_TESTING) loadAllSailors();
    return true;
  }catch(e){
    console.error('username save failed', e);
    errEl.textContent = t('friends.actionFailed'); errEl.style.display = 'block';
    return false;
  }finally{
    btn.disabled = false;
  }
}

/* ---------- username gate ----------
   Right after signing in, an account without a username gets #usernameGate (index.html): it
   covers the app until a username is chosen, which creates the public card so the sailor shows
   up for everyone straight away. It only appears once the friends data has actually loaded and
   confirmed there's no username — never while offline or while that check is still running. */
function updateUsernameGate(){
  const gate = document.getElementById('usernameGate');
  if(!gate) return;
  const need = !!state.user && friendsState.loaded && !friendsState.failed && !friendsState.me;
  if(need && !gate.classList.contains('show')){
    const input = document.getElementById('gateUsernameInput');
    // Suggest the profile name if it already fits the rules; otherwise start empty.
    const suggestion = normaliseUsername(state.profile && state.profile.name);
    if(input && !input.value) input.value = isValidUsername(suggestion) ? suggestion : '';
    document.getElementById('gateUsernameError').style.display = 'none';
    gate.classList.add('show');
  } else if(!need && gate.classList.contains('show')){
    gate.classList.remove('show');
    const input = document.getElementById('gateUsernameInput');
    if(input) input.value = '';
  }
}
async function saveGateUsername(){
  const ok = await saveUsernameFrom('gateUsernameInput', 'gateUsernameError', 'gateUsernameSave');
  if(ok) updateUsernameGate();
}
function startChangeUsername(){ friendUsernameEditing = true; renderFriendsScreen(); }
function cancelChangeUsername(){ friendUsernameEditing = false; renderFriendsScreen(); }

/* ---------- friend requests ---------- */
async function sendFriendRequest(userId){
  if(!friendsState.me){ showToast(t('friends.needUsername')); return; }
  const { error } = await getSupabaseClient().from('friendships')
    .insert({ requester_id: state.user.id, addressee_id: userId });
  if(error && error.code !== '23505'){ console.error(error); showToast(t('friends.actionFailed')); return; }
  showToast(t('friends.requestSent'));
  await loadFriendsData();
  rerenderFriendSearch();
}
async function acceptFriendRequest(rowId){
  const { error } = await getSupabaseClient().rpc('accept_friend_request', { request_id: rowId });
  if(error){ console.error(error); showToast(t('friends.actionFailed')); return; }
  showToast(t('friends.nowFriends'));
  await loadFriendsData();
  rerenderFriendSearch();
}
// Decline / cancel / unfriend — all the same delete.
async function deleteFriendship(rowId){
  const { error } = await getSupabaseClient().from('friendships').delete().eq('id', rowId);
  if(error){ console.error(error); showToast(t('friends.actionFailed')); return false; }
  await loadFriendsData();
  rerenderFriendSearch();
  return true;
}
async function removeFriendPrompt(userId){
  const row = friendshipWith(userId);
  if(!row) return;
  const name = personName(friendsState.people[userId]);
  if(!(await confirmDialog('removeFriend', {danger:true, icon:'userMinus', vars:{name}}))) return;
  if(await deleteFriendship(row.id)){ showToast(t('friends.removed')); nav('friends'); }
}

/* ---------- search ---------- */
let _friendSearchTimer = null;
let _friendSearchResults = null; // last result list, so status buttons can be redrawn after an action
function onFriendSearchInput(){
  clearTimeout(_friendSearchTimer);
  _friendSearchTimer = setTimeout(runFriendSearch, 350);
}
async function runFriendSearch(){
  const box = document.getElementById('friendSearchResults');
  const input = document.getElementById('friendSearchInput');
  if(!box || !input || !state.user) return;
  const q = input.value.trim().replace(/^@/, '');
  if(q.length < 2){ _friendSearchResults = null; box.innerHTML = q.length ? `<div class="fr-hint">${t('friends.searchHint')}</div>` : ''; return; }
  // A full email address: look it up exactly (find_sailor_by_email, supabase/find-by-email.sql).
  // Emails stay private — only an exact match returns that sailor's public card, never the email.
  if(/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(q)){
    try{
      const { data, error } = await getSupabaseClient().rpc('find_sailor_by_email', { p_email: q });
      if(error) throw error;
      if(input.value.trim().replace(/^@/, '') !== q) return;
      _friendSearchResults = (data || []).filter(p=>!myBlocks.ids.has(p.user_id));
      if(!_friendSearchResults.length){ box.innerHTML = `<div class="fr-hint">${t('friends.emailNotFound')}</div>`; return; }
      rerenderFriendSearch();
    }catch(e){
      console.error('email search failed', e);
      box.innerHTML = `<div class="fr-hint">${t('friends.actionFailed')}</div>`;
    }
    return;
  }
  const like = '%' + q.replace(/[\\%_]/g, m=>'\\'+m) + '%'; // treat _ and % as plain characters
  const sb = getSupabaseClient();
  const cols = 'user_id,username,display_name,avatar_url';
  try{
    const [byUser, byName] = await Promise.all([
      sb.from('public_profiles').select(cols).ilike('username', like).neq('user_id', state.user.id).limit(20),
      sb.from('public_profiles').select(cols).ilike('display_name', like).neq('user_id', state.user.id).limit(20)
    ]);
    if(byUser.error) throw byUser.error;
    if(byName.error) throw byName.error;
    if(input.value.trim().replace(/^@/, '') !== q) return; // typed on since — a newer search will draw
    const seen = new Map();
    [...(byUser.data||[]), ...(byName.data||[])].forEach(p=>seen.set(p.user_id, p));
    _friendSearchResults = [...seen.values()].filter(p=>!myBlocks.ids.has(p.user_id));
    rerenderFriendSearch();
  }catch(e){
    console.error('friend search failed', e);
    box.innerHTML = `<div class="fr-hint">${t('friends.actionFailed')}</div>`;
  }
}
function rerenderFriendSearch(){
  const box = document.getElementById('friendSearchResults');
  if(!box || !_friendSearchResults) return;
  if(!_friendSearchResults.length){ box.innerHTML = `<div class="fr-hint">${t('friends.noResults')}</div>`; return; }
  box.innerHTML = _friendSearchResults.map(p=>friendRowHtml(p, friendActionHtml(p.user_id), `openFriendPage('${safeId(p.user_id)}')`)).join('');
}
// The status/button for one person: Friends ✓ / Requested / Accept / Add.
function friendActionHtml(userId){
  const row = friendshipWith(userId);
  if(row && row.status==='accepted') return `<span class="fr-status">${t('friends.isFriend')}</span>`;
  if(row && row.requester_id===state.user.id) return `<span class="fr-status">${t('friends.requested')}</span>`;
  if(row) return `<button class="btn btn-primary btn-sm" onclick="event.stopPropagation();acceptFriendRequest('${row.id}')">${t('friends.accept')}</button>`;
  return `<button class="btn btn-primary btn-sm" onclick="event.stopPropagation();sendFriendRequest('${userId}')">${t('friends.add')}</button>`;
}

/* ---------- TESTING: everyone on the app ---------- */
// Every public card except your own, A–Z. Only people who've chosen a username have one.
async function loadAllSailors(){
  if(!SHOW_ALL_SAILORS_FOR_TESTING || !state.user || allSailors.loading) return;
  allSailors.loading = true;
  const me = state.user.id;
  try{
    const { data, error } = await getSupabaseClient().from('public_profiles')
      .select('user_id,username,display_name,avatar_url').neq('user_id', me).limit(500);
    if(error) throw error;
    if(!state.user || state.user.id !== me) return;
    const list = (data||[]).sort((a,b)=>personName(a).localeCompare(personName(b)));
    const same = allSailors.list && JSON.stringify(allSailors.list) === JSON.stringify(list);
    allSailors = { list, loading:false, failed:false };
    if(same) return; // nothing new — skip the redraw
  }catch(e){
    console.error('all sailors load failed', e);
    allSailors = { list: allSailors.list, loading:false, failed: !allSailors.list };
  }finally{
    allSailors.loading = false;
  }
  refreshFriendsUI();
}
function allSailorsListHtml(){
  if(!allSailors.list){
    if(!allSailors.loading && !allSailors.failed) loadAllSailors();
    return `<div class="fr-hint">${allSailors.failed ? t('friends.loadFailed') : t('friends.loading')}</div>`;
  }
  if(!allSailors.list.length) return `<div class="fr-hint" style="padding:14px 4px;">${t('friends.onAppEmpty')}</div>`;
  return allSailors.list.map(p=>friendRowHtml(p, friendActionHtml(p.user_id), `openFriendPage('${safeId(p.user_id)}')`)).join('');
}

// Profile screen row: sideways-scrolling photo cards (same look as the old Crew row),
// your own card first, then everyone else. Tap a card to open that sailor's page.
function renderProfileSailors(){
  const wrap = document.getElementById('profileSailorsWrap');
  const el = document.getElementById('profileSailors');
  if(!wrap || !el) return;
  if(!SHOW_ALL_SAILORS_FOR_TESTING || !state.user){ wrap.style.display = 'none'; return; }
  wrap.style.display = 'block';
  if(!allSailors.list){
    if(!allSailors.loading && !allSailors.failed) loadAllSailors();
    el.innerHTML = `<div class="fr-hint">${allSailors.failed ? t('friends.loadFailed') : t('friends.loading')}</div>`;
    return;
  }
  const loaded = friendsState.loaded;
  const meCard = friendsState.me
    ? `<div class="pf-crew-card pf-sailor-card me">
        <img src="${safeSrc(state.profile.avatar || friendsState.me.avatar_url || placeholderAvatar())}" alt="">
        <div class="nm">${escapeHtml((state.profile.name||'').trim() || personName(friendsState.me))}</div>
        <div class="sb">${bdi('@'+escapeHtml(friendsState.me.username))}</div>
        <div class="pf-sailor-act"><span class="fr-status">${t('friends.you')}</span></div>
      </div>` : '';
  const cards = allSailors.list.map(p=>`<div class="pf-crew-card pf-sailor-card" onclick="openFriendPage('${safeId(p.user_id)}','profile')">
      <img src="${safeSrc(p.avatar_url || placeholderAvatar())}" alt="">
      <div class="nm" role="button" tabindex="0">${escapeHtml(personName(p))}</div>
      <div class="sb">${p.username ? bdi('@'+escapeHtml(p.username)) : ''}</div>
      ${loaded && friendsState.me ? `<div class="pf-sailor-act">${friendActionHtml(p.user_id)}</div>` : ''}
    </div>`).join('');
  const hint = loaded && !friendsState.me ? `<div class="fr-hint" style="text-align:start;padding:0 2px 10px;">${t('friends.pickUsernameForList')}</div>` : '';
  const oldScroll = el.querySelector('.pf-crew-scroll');
  const keepLeft = oldScroll ? oldScroll.scrollLeft : 0; // redraws keep the row where it was swiped to
  el.innerHTML = (meCard || cards)
    ? `${hint}<div class="pf-crew-scroll">${meCard}${cards}</div>`
    : `${hint}<div class="fr-hint" style="padding:14px 4px;">${t('friends.onAppEmpty')}</div>`;
  const newScroll = el.querySelector('.pf-crew-scroll');
  if(newScroll && keepLeft) newScroll.scrollLeft = keepLeft;
}

/* ---------- rendering ---------- */
function friendRowHtml(p, actionHtml, onclick){
  return `<div class="row-card fr-row"${onclick ? ` onclick="${onclick}"` : ''}>
    <img class="row-photo round" src="${safeSrc((p && p.avatar_url) || placeholderAvatar())}" alt="">
    <div class="row-info"${onclick ? ' role="button" tabindex="0"' : ''}><div class="name">${escapeHtml(personName(p))}</div>
      <div class="sub">${p && p.username ? bdi('@'+escapeHtml(p.username)) : ''}</div></div>
    ${actionHtml ? `<div class="fr-actions">${actionHtml}</div>` : ''}
  </div>`;
}

function renderFriendsScreen(){
  const out = document.getElementById('friendsSignedOut');
  const main = document.getElementById('friendsMain');
  const meBox = document.getElementById('friendsMeCard');
  const lists = document.getElementById('friendsLists');
  const searchWrap = document.getElementById('friendSearchWrap');
  if(!out) return;

  if(!state.user){ out.style.display = 'block'; main.style.display = 'none'; return; }
  out.style.display = 'none'; main.style.display = 'block';

  if(!friendsState.loaded){
    searchWrap.style.display = 'none'; lists.innerHTML = '';
    meBox.innerHTML = friendsState.failed
      ? `<div class="fr-hint">${t('friends.loadFailed')}</div><button class="btn btn-outline" style="margin-top:10px;" onclick="loadFriendsData()">${t('friends.retry')}</button>`
      : `<div class="fr-hint">${t('friends.loading')}</div>`;
    if(!friendsState.loading && !friendsState.failed) loadFriendsData();
    return;
  }

  // 1. Your username — a form until one is chosen (or while changing it)
  const me = friendsState.me;
  if(!me || friendUsernameEditing){
    // If the username form is already on screen, leave it alone so a background
    // refresh never wipes what's being typed.
    if(document.getElementById('friendUsernameInput')){ /* keep the form as is */ }
    else meBox.innerHTML = `<div class="form-card">
      <div class="fr-card-title">${t('friends.chooseTitle')}</div>
      <p class="fr-hint" style="margin:4px 0 12px;text-align:start;">${t('friends.chooseHint')}</p>
      <input type="text" id="friendUsernameInput" maxlength="20" autocapitalize="words" autocomplete="off" spellcheck="false"
        placeholder="${t('friends.usernamePh')}" value="${me ? escapeHtml(me.username) : ''}">
      <div class="fr-error" id="friendUsernameError" style="display:none;"></div>
      <button class="btn btn-primary" id="friendUsernameSave" style="margin-top:12px;" onclick="saveUsername()">${t('friends.save')}</button>
      ${me ? `<button class="btn btn-outline" style="margin-top:8px;" onclick="cancelChangeUsername()">${t('friends.cancel')}</button>` : ''}
    </div>`;
  } else {
    meBox.innerHTML = friendRowHtml({ ...me, display_name: (state.profile.name||'').trim() || me.display_name, avatar_url: state.profile.avatar || me.avatar_url },
      `<button class="btn btn-outline btn-sm" onclick="startChangeUsername()">${t('friends.change')}</button>`, '');
  }
  searchWrap.style.display = me ? 'block' : 'none';

  // 2. Requests in, requests out, friends
  const P = id=>friendsState.people[id] || null;
  const incoming = incomingRequests(), outgoing = outgoingRequests(), friends = friendRows();
  let html = '';
  if(incoming.length){
    html += `<div class="section-title">${t('friends.requests')}</div>` + incoming.map(r=>friendRowHtml(P(r.requester_id),
      `<button class="btn btn-primary btn-sm" onclick="event.stopPropagation();acceptFriendRequest('${r.id}')">${t('friends.accept')}</button>
       <button class="btn btn-outline btn-sm" onclick="event.stopPropagation();deleteFriendship('${r.id}')">${t('friends.decline')}</button>`, `openFriendPage('${safeId(r.requester_id)}')`)).join('');
  }
  if(outgoing.length){
    html += `<div class="section-title">${t('friends.sent')}</div>` + outgoing.map(r=>friendRowHtml(P(r.addressee_id),
      `<button class="btn btn-outline btn-sm" onclick="deleteFriendship('${r.id}')">${t('friends.cancelRequest')}</button>`, '')).join('');
  }
  html += `<div class="section-title">${t('friends.yourFriends')}</div>`;
  const sorted = friends.map(r=>friendOtherId(r)).sort((a,b)=>personName(P(a)).localeCompare(personName(P(b))));
  html += sorted.length
    ? sorted.map(id=>friendRowHtml(P(id) || {user_id:id}, '', `openFriendPage('${id}')`)).join('')
    : `<div class="fr-hint" style="padding:14px 4px;">${t('friends.noFriends')}</div>`;
  if(SHOW_ALL_SAILORS_FOR_TESTING && me){
    html += `<div class="section-title">${t('friends.onApp')}</div>
      <div class="fr-hint" style="text-align:start;padding:0 4px 8px;">${t('friends.onAppHint')}</div>` + allSailorsListHtml();
  }
  lists.innerHTML = html;
  rerenderFriendSearch();
}

// The "Friends" card on the Profile screen: a few faces, a count, and a badge for new requests.
function renderProfileFriends(){
  const el = document.getElementById('profileFriends');
  if(!el) return;
  if(!state.user){
    el.innerHTML = `<div class="row-card fr-summary" role="button" tabindex="0" onclick="openAuthSheet('signin')">
      <div class="row-info"><div class="name">${t('friends.signedOutTitle')}</div><div class="sub">${t('friends.signedOutHint')}</div></div>
      <svg class="fr-chev" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 18l6-6-6-6"/></svg></div>`;
    return;
  }
  if(!friendsState.loaded && !friendsState.loading && !friendsState.failed) loadFriendsData();
  const ids = friendsState.loaded ? friendRows().map(friendOtherId) : [];
  const pending = friendsState.loaded ? incomingRequests().length : 0;
  const faces = ids.slice(0,4).map(id=>`<img src="${safeSrc((friendsState.people[id]||{}).avatar_url || placeholderAvatar())}" alt="">`).join('');
  const countText = !friendsState.loaded ? (friendsState.failed ? t('friends.title') : t('friends.loading')) : ids.length===1 ? t('friends.countOne') : ids.length ? t('friends.count', {n: ids.length}) : t('friends.title');
  el.innerHTML = `<div class="row-card fr-summary" role="button" tabindex="0" onclick="nav('friends')">
    ${faces ? `<div class="fr-faces">${faces}</div>` : ''}
    <div class="row-info"><div class="name">${countText}</div>${ids.length ? '' : `<div class="sub">${t('friends.cardEmpty')}</div>`}</div>
    ${pending ? `<span class="fr-pill">${t('friends.pending', {n: pending})}</span>` : ''}
    <svg class="fr-chev" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 18l6-6-6-6"/></svg>
  </div>`;
}

/* ---------- one friend's page ---------- */
let _friendSails = { userId:null, list:null, failed:false };
// from = the screen the back arrow should return to ('friends' or 'profile').
// Works for anyone: friends see shared sails; for everyone else the page offers Add / Accept.
function openFriendPage(userId, from){
  openFriendId = userId;
  friendPageFrom = from || 'friends';
  const row = friendshipWith(userId);
  const isFriend = !!(row && row.status==='accepted');
  _friendSails = { userId, list:null, failed:false, requested:isFriend };
  _friendProfile = { userId, data:null, loaded:false };
  _friendPlans = { userId, list:null };
  if(isFriend){ loadFriendSails(userId); loadFriendProfile(userId); loadFriendPlans(userId); }
  nav('friend');
}

/* ---------- a friend's profile details ----------
   Friends can read each other's full profile (cover, bio, role, licence, contact
   details) — allowed by the "Friends can read profile" policy in
   friends-profile.sql. Only the fields shown here are fetched (not theme, units etc.).
   If that policy isn't in place yet, the query just returns nothing and the page
   falls back to the public card (name, username, small photo). */
let _friendProfile = { userId:null, data:null, loaded:false };
async function loadFriendProfile(userId){
  try{
    const { data, error } = await getSupabaseClient().from('profiles')
      .select('name:profile_data->>name,role:profile_data->>role,license:profile_data->>license,bio:profile_data->>bio,'+
              'phone:profile_data->>phone,email:profile_data->>email,social:profile_data->>social,'+
              'avatar:profile_data->>avatar,cover:profile_data->>cover')
      .eq('id', userId).maybeSingle();
    if(error) throw error;
    if(openFriendId !== userId) return;
    _friendProfile = { userId, data: data || null, loaded:true };
  }catch(e){
    console.error('friend profile load failed', e);
    _friendProfile = { userId, data:null, loaded:true };
  }
  if((document.querySelector('.screen.active')||{}).id==='screen-friend') renderFriendPage();
}
// Tap the friend's cover or profile photo to see it full size.
function viewFriendPhoto(which){
  const fp = _friendProfile.userId===openFriendId ? _friendProfile.data : null;
  const p = personById(openFriendId) || {};
  const src = which==='cover' ? (fp && fp.cover) : ((fp && fp.avatar) || p.avatar_url);
  if(src) openLightbox([src], 0, null);
}
// Phone / email / website lines, same style as your own profile.
function friendContactsHtml(fp){
  const rows = [];
  if(fp.phone) rows.push(['📞', `<a href="tel:${escapeHtml(fp.phone.replace(/\s+/g,''))}">${escapeHtml(fp.phone)}</a>`]);
  if(fp.email) rows.push(['✉️', `<a href="mailto:${escapeHtml(fp.email)}">${escapeHtml(fp.email)}</a>`]);
  if(fp.social){
    const looksLikeSite = /^https?:\/\//i.test(fp.social) || /^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(fp.social);
    const href = /^https?:\/\//i.test(fp.social) ? fp.social : 'https://' + fp.social;
    rows.push(['🔗', looksLikeSite ? `<a href="${escapeHtml(href)}" target="_blank" rel="noopener">${escapeHtml(fp.social)}</a>` : `<span>${escapeHtml(fp.social)}</span>`]);
  }
  return rows.map(([ico, html])=>`<div class="pf-contact"><span aria-hidden="true">${ico}</span>${html}</div>`).join('');
}
// Totals from the sails this friend has shared (their private sails aren't visible to us).
function friendStatsHtml(list){
  const nm = list.reduce((a,s)=>a+(Number(s.distanceNm)||0),0);
  const secs = list.reduce((a,s)=>a+(Number(s.elapsedSeconds)||0),0);
  const longest = list.reduce((a,s)=>Math.max(a, Number(s.distanceNm)||0),0);
  return `<div class="stat-card stat-grid">
    <div class="cell"><div class="stat-label">${t('friends.statSails')}</div><div class="stat-value">${list.length}</div></div>
    <div class="cell"><div class="stat-label">${t('friends.statDistance')}</div><div class="stat-value">${nm.toFixed(1)}<span class="stat-unit"> ${t('unit.nm')}</span></div></div>
    <div class="cell"><div class="stat-label">${t('friends.statTime')}</div><div class="stat-value">${durationStat(secs)}</div></div>
    <div class="cell"><div class="stat-label">${t('friends.statLongest')}</div><div class="stat-value">${longest.toFixed(1)}<span class="stat-unit"> ${t('unit.nm')}</span></div></div>
  </div>`;
}
function friendPageBack(){ nav(friendPageFrom || 'friends'); }
async function loadFriendSails(userId){
  try{
    // Only the summary fields — photos and GPS tracks load when a sail is opened.
    const { data, error } = await getSupabaseClient().from('trips')
      .select('id,title:data->>title,date:data->>date,distanceNm:data->distanceNm,elapsedSeconds:data->elapsedSeconds,place:data->>place,coverPhoto:data->>coverPhoto')
      .eq('user_id', userId).is('deleted_at', null).neq('visibility', 'private');
    if(error) throw error;
    if(openFriendId !== userId) return;
    _friendSails = { userId, list: (data||[]).sort((a,b)=>(Date.parse(b.date)||0)-(Date.parse(a.date)||0)), failed:false };
  }catch(e){
    console.error('friend sails load failed', e);
    _friendSails = { userId, list:null, failed:true };
  }
  if((document.querySelector('.screen.active')||{}).id==='screen-friend') renderFriendPage();
}
/* ---------- a friend's shared Noticeboard plans ----------
   Only plans they marked "Friends", only upcoming ones (today onwards), soonest first.
   Allowed by the "Friends can read shared plans" policy in noticeboard-friends.sql; if
   that hasn't been run yet the query just fails/returns nothing and the section stays hidden. */
let _friendPlans = { userId:null, list:null };
async function loadFriendPlans(userId){
  let list = [];
  try{
    const { data, error } = await getSupabaseClient().from('noticeboard')
      .select('id,data').eq('user_id', userId).is('deleted_at', null).eq('visibility', 'friends');
    if(error) throw error;
    list = (data||[]).map(r=>r.data).filter(e=>e && e.date && noticeboardDaysFromToday(e.date) >= 0)
      .sort((a,b)=>noticeboardSortKey(a).localeCompare(noticeboardSortKey(b)));
  }catch(e){ console.error('friend plans load failed', e); }
  if(openFriendId !== userId) return;
  _friendPlans = { userId, list };
  if((document.querySelector('.screen.active')||{}).id==='screen-friend') renderFriendPage();
}
// Same card as your own Noticeboard, but read-only (no tap-to-edit).
function friendPlanCardHtml(e){
  const p = dtParseDate(e.date);
  if(!p) return '';
  const n = noticeboardDaysFromToday(e.date);
  const meta = [e.time ? '🕐 ' + escapeHtml(e.time) : '', e.place ? '📍 ' + bdi(escapeHtml(e.place)) : '', e.boatName ? '⛵ ' + bdi(escapeHtml(e.boatName)) : ''].filter(Boolean).join(' · ');
  return `<div class="noticeboard-card tint-cream fr-plan${n === 0 ? ' is-today' : ''}">
    <div class="dc-date">
      <div class="dc-mon">${dtFmtDate(p, {month:'short'})}</div>
      <div class="dc-day">${p.d}</div>
      <div class="dc-wd">${dtFmtDate(p, {weekday:'short'})}</div>
    </div>
    <div class="dc-body">
      <div class="dc-top"><div class="dc-title">${escapeHtml(e.title || '')}</div><span class="dc-when">${noticeboardWhenLabel(n)}</span></div>
      ${meta ? `<div class="dc-meta">${meta}</div>` : ''}
      ${e.notes ? `<div class="dc-notes">${escapeHtml(e.notes)}</div>` : ''}
    </div>
  </div>`;
}
function renderFriendPage(){
  const body = document.getElementById('friendBody');
  if(!body || !openFriendId) return;
  const p = personById(openFriendId) || {};
  const name = personName(p);
  document.getElementById('friendTitle').textContent = name;
  const row = friendshipWith(openFriendId);
  const isFriend = !!(row && row.status==='accepted');
  const blockedByMe = myBlocks.ids.has(openFriendId);
  let sails;
  if(blockedByMe){
    sails = `<div class="fr-hint" style="padding:14px 4px;">${t('block.blockedHint', {name: escapeHtml(name)})}</div>
      <button class="btn btn-outline" onclick="unblockUser('${safeId(openFriendId)}')">${t('block.unblock')}</button>`;
  }
  else if(!isFriend){
    // Not friends (yet): no sails to show — the database wouldn't return them anyway.
    let action;
    if(!friendsState.me) action = `<button class="btn btn-primary" onclick="nav('friends')">${t('friends.chooseTitle')}</button>`;
    else if(row && row.requester_id===state.user.id) action = `<div class="fr-hint">${t('friends.requestPending', {name: escapeHtml(name)})}</div>`;
    else if(row) action = `<button class="btn btn-primary" onclick="acceptFriendRequest('${safeId(row.id)}')">${t('friends.acceptRequest')}</button>`;
    else action = `<button class="btn btn-primary" onclick="sendFriendRequest('${safeId(openFriendId)}')">${t('friends.addFriend')}</button>`;
    sails = `<div class="fr-hint" style="padding:14px 4px;">${t('friends.notFriendsYet', {name: escapeHtml(name)})}</div>${action}`;
  }
  else if(_friendSails.userId===openFriendId && !_friendSails.list && !_friendSails.failed && !_friendSails.requested){
    _friendSails.requested = true; loadFriendSails(openFriendId); // just became friends while on this page
    if(!_friendProfile.loaded) loadFriendProfile(openFriendId);
    loadFriendPlans(openFriendId);
    sails = `<div class="fr-hint">${t('friends.loading')}</div>`;
  }
  else if(_friendSails.failed) sails = `<div class="fr-hint">${t('friends.loadFailed')}</div>`;
  else if(!_friendSails.list) sails = `<div class="fr-hint">${t('friends.loading')}</div>`;
  else if(!_friendSails.list.length) sails = `<div class="fr-hint" style="padding:14px 4px;">${t('friends.noSharedSails', {name: escapeHtml(name)})}</div>`;
  else sails = _friendSails.list.map(s=>{
    const d = new Date(s.date);
    const meta = [isNaN(d) ? '' : bdi(d.toLocaleDateString(currentLocale(), {day:'numeric', month:'short', year:'numeric'})),
      s.place ? '📍 '+bdi(escapeHtml(s.place)) : '', bdi(fmtDistance(Number(s.distanceNm)||0))].filter(Boolean).join(' · ');
    return `<div class="row-card" role="button" tabindex="0" onclick="openFriendTrip('${safeId(s.id)}')">
      ${s.coverPhoto ? `<img class="row-photo" src="${safeSrc(s.coverPhoto)}" alt="">` : `<div class="row-photo fr-noimg">⛵</div>`}
      <div class="row-info"><div class="name">${escapeHtml(tripName(s.title) || t('detail.tripFallback'))}</div><div class="sub">${meta}</div></div>
    </div>`;
  }).join('');
  // Laid out like your own Profile: cover + round photo, bio card, stats, then sails.
  const fp = (isFriend && _friendProfile.userId===openFriendId) ? _friendProfile.data : null;
  const fullName = (fp && fp.name) || name;
  const avatar = (fp && fp.avatar) || p.avatar_url || placeholderAvatar();
  const tags = fp ? (fp.role ? `<span class="pf-tag role">${escapeHtml(fp.role)}</span>` : '') +
                    (fp.license ? `<span class="pf-tag license">${escapeHtml(fp.license)}</span>` : '') : '';
  const contacts = fp ? friendContactsHtml(fp) : '';
  const hasDetails = !!(tags || (fp && fp.bio) || contacts);
  const detailsHint = isFriend && _friendProfile.loaded && !hasDetails
    ? `<div class="fc-hint" style="margin-top:8px;">${t('friends.noDetails', {name: escapeHtml(fullName)})}</div>` : '';
  const planList = (isFriend && _friendPlans.userId===openFriendId && _friendPlans.list) || [];
  const plans = planList.length
    ? `<div class="section-divider pf"><span>${t('friends.upcomingPlans')}</span></div>${planList.map(friendPlanCardHtml).join('')}` : '';
  const stats = isFriend && _friendSails.list && _friendSails.list.length
    ? `<div class="section-divider pf"><span>${t('friends.statsShared')}</span></div>
       <div class="profile-stats">${friendStatsHtml(_friendSails.list)}</div>` : '';
  body.innerHTML = `
    <div class="pf-cover">
      ${fp && fp.cover ? `<img src="${safeSrc(fp.cover)}" style="cursor:zoom-in;" role="button" tabindex="0" aria-label="${t('a11y.viewCover')}" onclick="viewFriendPhoto('cover')">` : ''}
    </div>
    <div class="pf-idrow">
      <div class="pf-avatar"><img class="pf-avatar-img" src="${safeSrc(avatar)}" role="button" tabindex="0" aria-label="${t('a11y.viewPhoto')}" onclick="viewFriendPhoto('avatar')"></div>
    </div>
    <div class="form-card pf-bio-card" style="margin-top:12px;">
      <div class="pf-name">${escapeHtml(fullName)}</div>
      ${p.username ? `<div class="fr-hero-user" style="margin-top:3px;">${bdi('@'+escapeHtml(p.username))}</div>` : ''}
      ${tags ? `<div class="pf-tags">${tags}</div>` : ''}
      ${fp && fp.bio ? `<div class="pf-bio">${escapeHtml(fp.bio)}</div>` : ''}
      ${contacts ? `<div class="pf-contacts">${contacts}</div>` : ''}
      ${detailsHint}
    </div>
    ${stats}
    ${plans}
    <div class="section-divider pf"><span>${t('friends.sharedSails')}</span></div>
    ${sails}
    ${isFriend && typeof crewLinkOnFriendPageHtml === 'function' ? crewLinkOnFriendPageHtml(openFriendId) : ''}
    ${isFriend && !blockedByMe ? `<button type="button" class="link-plain" style="color:var(--coral);text-align:center;margin-top:22px;" onclick="removeFriendPrompt('${safeId(openFriendId)}')">${t('friends.remove')}</button>` : ''}
    <div class="fr-safety">
      <button type="button" class="link-plain" onclick="openReportSheet({userId:'${safeId(openFriendId)}'})">${t('report.link', {name: escapeHtml(name)})}</button>
      ${blockedByMe ? '' : `<button type="button" class="link-plain" onclick="blockUserPrompt('${safeId(openFriendId)}')">${t('block.link', {name: escapeHtml(name)})}</button>`}
    </div>`;
}
async function openFriendTrip(tripId){
  try{
    const { data, error } = await getSupabaseClient().from('trips').select('data').eq('id', tripId).single();
    if(error) throw error;
    const p = personById(openFriendId) || {};
    openTripDetail(null, 'friend', { trip: data.data, ownerName: personName(p), ownerId: openFriendId, tripId });
  }catch(e){
    console.error('friend trip load failed', e);
    showToast(t('toast.tripLoadFail'));
  }
}

/* ---------- plan visibility (Noticeboard) ---------- */
// Asked once when a NEW Noticeboard plan is saved (signed in only). Tapping outside = Only me.
async function askPlanVisibility(){
  const friends = await showConfirm(t('plan.askBody'), {
    title: t('plan.askTitle'), okLabel: t('vis.friends'), cancelLabel: t('vis.private'), icon: 'users'
  });
  return friends ? 'friends' : 'private';
}

/* ---------- sail visibility ---------- */
// Asked once when a NEW sail is saved (signed in only). Tapping outside = Only me.
async function askTripVisibility(){
  const friends = await showConfirm(t('vis.askBody'), {
    title: t('vis.askTitle'), okLabel: t('vis.friends'), cancelLabel: t('vis.private'), icon: 'users'
  });
  return friends ? 'friends' : 'private';
}
function tripVisibilityChipHtml(trip){
  const isFriends = trip.visibility === 'friends';
  return `<button type="button" class="vis-chip${isFriends ? ' on' : ''}" onclick="toggleTripVisibility()">${isFriends ? t('vis.chipFriends') : t('vis.chipPrivate')}</button>`;
}
// Flips the open sail between Only me and Friends, saves it, and pushes it up.
async function toggleTripVisibility(){
  const trip = window._detailTrip;
  if(!trip || window._friendDetail || !state.user) return;
  trip.visibility = trip.visibility === 'friends' ? 'private' : 'friends';
  trip.updatedAt = new Date().toISOString();
  await storeSet('trip:'+trip.id, trip);
  const chip = document.querySelector('#detailBody .vis-chip');
  if(chip) chip.outerHTML = tripVisibilityChipHtml(trip);
  showToast(trip.visibility === 'friends' ? t('vis.nowFriends') : t('vis.nowPrivate'));
  syncTripIfSignedIn(trip);
}

/* ---------- block and report (18.11.2026) ----------
   Needs supabase/block-and-report.sql. See the note at the top of this file. */
CONFIRM_ICONS.block = '<circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/>';

async function blockUserPrompt(userId){
  if(!state.user || !userId) return;
  const name = personName(personById(userId));
  if(!(await confirmDialog('blockUser', {danger:true, icon:'block', vars:{name}}))) return;
  return blockUser(userId, true);
}
async function blockUser(userId, toast){
  const name = personName(personById(userId));
  const { error } = await getSupabaseClient().rpc('block_user', { p_user: userId });
  if(error){ console.error('block failed', error); showToast(t('friends.actionFailed')); return false; }
  myBlocks.ids.add(userId);
  // Sails they'd sent me that I hadn't added are gone from the database; drop them here too
  if(typeof incomingSails !== 'undefined' && Array.isArray(incomingSails)){
    incomingSails = incomingSails.filter(s=>s.sender_id!==userId);
    if(typeof renderIncomingSails === 'function') renderIncomingSails();
  }
  if(toast) showToast(t('block.done', {name}));
  await loadFriendsData();
  if(_friendSearchResults) _friendSearchResults = _friendSearchResults.filter(p=>p.user_id!==userId);
  rerenderFriendSearch();
  refreshFriendsUI();
  return true;
}
async function unblockUser(userId){
  const name = personName(personById(userId));
  const { error } = await getSupabaseClient().from('blocks').delete().eq('blocker_id', state.user.id).eq('blocked_id', userId);
  if(error){ console.error('unblock failed', error); showToast(t('friends.actionFailed')); return; }
  myBlocks.ids.delete(userId);
  showToast(t('block.undone', {name}));
  await loadFriendsData();
  refreshFriendsUI();
  renderBlockedScreen();
}

// Settings › Account › Blocked sailors
function openBlockedSailors(){
  if(!state.user) return;
  nav('blocked');
  renderBlockedScreen();
  if(!friendsState.loading) loadFriendsData().then(renderBlockedScreen);
}
function renderBlockedScreen(){
  const el = document.getElementById('blockedList');
  if(!el || !state.user) return;
  const ids = [...myBlocks.ids];
  if(!friendsState.loaded && !myBlocks.loaded){ el.innerHTML = `<div class="fr-hint">${t('friends.loading')}</div>`; return; }
  el.innerHTML = ids.length
    ? ids.map(id=>personById(id) || {user_id:id})
        .sort((a,b)=>personName(a).localeCompare(personName(b)))
        .map(p=>friendRowHtml(p, `<button class="btn btn-outline btn-sm" onclick="unblockUser('${safeId(p.user_id)}')">${t('block.unblock')}</button>`, '')).join('')
    : `<div class="fr-hint" style="padding:14px 4px;">${t('block.none')}</div>`;
}

// Report a sailor, or one of their sails.
//   target = { userId, tripId?, tripTitle? }  (userId = the person being reported)
// Sent as a "Contact us" message with topic 'report'; the email reaches Pete straight away.
let _reportState = null;
const REPORT_REASONS = ['rPhoto', 'rText', 'rHarass', 'rSpam', 'rOther'];
function openReportSheet(target){
  if(!state.user || !target || !target.userId) return;
  if(document.getElementById('reportOverlay')) return;
  ensureReportStyles();
  const person = personById(target.userId) || {};
  const name = target.name || personName(person);
  _reportState = { ...target, name, username: person.username || '', reason: null, sending: false };
  const already = myBlocks.ids.has(target.userId);
  const overlay = document.createElement('div');
  overlay.className = 'rs-overlay';
  overlay.id = 'reportOverlay';
  overlay.innerHTML = `
    <div class="rs-card" role="dialog" aria-modal="true">
      <p class="rs-title">${escapeHtml(target.tripId ? t('report.sailTitle') : t('report.title', {name}))}</p>
      <p class="rs-sub">${escapeHtml(t('report.why'))}</p>
      <div class="rs-reasons">${REPORT_REASONS.map(r=>`<button type="button" class="rs-reason" data-r="${r}" onclick="pickReportReason('${r}')">${escapeHtml(t('report.'+r))}</button>`).join('')}</div>
      <textarea id="reportDetails" maxlength="1500" rows="3" placeholder="${escapeHtml(t('report.detailsPh'))}"></textarea>
      ${already ? '' : `<label class="rs-block"><input type="checkbox" id="reportAlsoBlock"> ${escapeHtml(t('report.alsoBlock', {name}))}</label>`}
      <div class="rs-actions">
        <button class="btn btn-outline" onclick="closeReportSheet()">${escapeHtml(t('report.cancel'))}</button>
        <button class="btn btn-danger" id="reportSendBtn" onclick="sendReport()">${escapeHtml(t('report.send'))}</button>
      </div>
    </div>`;
  overlay.addEventListener('click', e=>{ if(e.target===overlay) closeReportSheet(); });
  document.body.appendChild(overlay);
  requestAnimationFrame(()=>overlay.classList.add('show'));
}
function pickReportReason(r){
  if(!_reportState) return;
  _reportState.reason = r;
  document.querySelectorAll('#reportOverlay .rs-reason').forEach(b=>b.classList.toggle('on', b.dataset.r===r));
}
function closeReportSheet(){
  const o = document.getElementById('reportOverlay');
  if(o){ o.classList.remove('show'); setTimeout(()=>o.remove(), 200); }
  _reportState = null;
}
async function sendReport(){
  const st = _reportState;
  if(!st || st.sending) return;
  if(!st.reason){ showToast(t('report.pickReason')); return; }
  if(navigator.onLine === false){ showToast(t('report.offline')); return; }
  const details = (document.getElementById('reportDetails').value || '').trim();
  const alsoBlock = !!(document.getElementById('reportAlsoBlock') || {}).checked;
  // Written in English whatever the app language, so Pete can always read it.
  const reasonEn = { rPhoto:'Inappropriate photo', rText:'Offensive or abusive text', rHarass:'Harassment or unwanted contact', rSpam:'Spam or fake account', rOther:'Something else' }[st.reason];
  const who = (st.username ? '@'+st.username : st.name) + (st.username && st.name && st.name!==st.username ? ' ('+st.name+')' : '');
  const message = [
    `Reported ${st.tripId ? 'sail by ' : ''}${who}: ${reasonEn}`,
    `Reported user id: ${st.userId}`,
    st.tripId ? `Sail: ${st.tripTitle || '(no title)'} (id ${st.tripId})` : null,
    `Details: ${details || '(none)'}`,
    alsoBlock ? 'The reporter also blocked them.' : null
  ].filter(Boolean).join('\n');
  st.sending = true;
  const btn = document.getElementById('reportSendBtn');
  if(btn) btn.disabled = true;
  try{
    const { error } = await getSupabaseClient().from('feedback').insert({
      user_id: state.user.id, email: state.user.email || null, topic: 'report',
      message, app_version: APP_VERSION, device: null
    });
    if(error) throw error;
    closeReportSheet();
    showToast(t('report.sent'));
    if(alsoBlock){
      await blockUser(st.userId, false);
      const scr = (document.querySelector('.screen.active')||{}).id;
      if(scr==='screen-detail' && window._friendDetail) nav('friend');
    }
  }catch(e){
    console.warn('report send failed', e);
    showToast(t('report.failed'));
    st.sending = false;
    if(btn) btn.disabled = false;
  }
}
function ensureReportStyles(){
  if(document.getElementById('reportStyles')) return;
  const style = document.createElement('style');
  style.id = 'reportStyles';
  style.textContent = `
    .rs-overlay{position:fixed;inset:0;z-index:9990;padding:24px;
      background:rgba(10,22,34,.5);backdrop-filter:blur(3px);-webkit-backdrop-filter:blur(3px);
      display:flex;align-items:center;justify-content:center;opacity:0;transition:opacity .18s ease;}
    .rs-overlay.show{opacity:1;}
    .rs-card{width:100%;max-width:360px;max-height:90vh;overflow:auto;padding:22px 20px 18px;
      background:var(--surface-ivory, var(--bg-elevated));color:var(--ink);
      border:1px solid var(--border);border-radius:var(--radius-lg);box-shadow:var(--shadow);}
    .rs-title{margin:0 0 4px;font-family:var(--font-display);font-size:19px;font-weight:600;line-height:1.3;color:var(--ink);}
    .rs-sub{margin:0 0 12px;font-size:14px;color:var(--ink-muted);}
    .rs-reasons{display:flex;flex-direction:column;gap:8px;margin-bottom:12px;}
    .rs-reason{text-align:start;padding:11px 13px;border-radius:12px;border:1.5px solid var(--border);
      background:transparent;color:var(--ink);font:inherit;font-size:14.5px;cursor:pointer;}
    .rs-reason.on{border-color:var(--teal);background:color-mix(in srgb, var(--teal) 12%, transparent);font-weight:600;}
    .rs-card textarea{width:100%;box-sizing:border-box;font:inherit;font-size:14.5px;padding:10px 12px;
      border-radius:12px;border:1.5px solid var(--border);background:transparent;color:var(--ink);resize:vertical;}
    .rs-block{display:flex;align-items:center;gap:8px;margin:12px 0 2px;font-size:14px;color:var(--ink);}
    .rs-actions{display:flex;gap:10px;margin-top:16px;}
    .rs-actions .btn{padding:13px 12px;font-size:15px;flex:1;min-width:0;box-shadow:none;}
    .fr-safety{display:flex;flex-wrap:wrap;justify-content:center;gap:10px 22px;margin:18px 0 8px;}
    .fr-safety .link-plain{color:var(--ink-muted);font-size:13.5px;}
    .incoming-sail-report{margin-top:6px;font-size:12.5px;color:var(--ink-muted);text-decoration:underline;cursor:pointer;}
  `;
  document.head.appendChild(style);
}
ensureReportStyles(); // .fr-safety is used on the friend page before any report is opened
