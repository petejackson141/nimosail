// ===== a11y.js =====
// SCREEN READERS AND KEYBOARDS (accessibility round 3, 27 Dec 2026).
//
//   1. The spoken names that aren't also on screen ("Back", "Photo 2"...), English and Hebrew.
//   2. Whole cards (a sail, a boat, a plan) can't be real <button>s, because they hold headings,
//      pictures and sometimes buttons of their own. They have role="button" instead, so TalkBack
//      reads the card as one button. Real buttons also answer to Enter and Space on a keyboard;
//      cards need the few lines below to do the same.
//   3. Which choice is picked is shown by a CSS class (active, on, selected). A screen reader can't
//      see a class, so this file copies it into aria-pressed / aria-checked / aria-current.
//
// Adding a new icon-only button? Give it aria-label + data-i18n-aria, with the words here.

Object.assign(TRANSLATIONS.en, {
  'a11y.back': 'Back',
  'a11y.removeMap': 'Remove the map picture',
  'a11y.metric': 'Metric units',
  'a11y.photo': 'Photo {n}',
  'a11y.removePhoto': 'Remove photo {n}',
  'a11y.remove': 'Remove {name}',
  'a11y.makeCover': 'Photo {n}, make it the cover',
  'a11y.prevMonth': 'Previous month',
  'a11y.nextMonth': 'Next month',
  'a11y.recentre': 'Re-centre on boat',
  'a11y.viewCover': 'View cover photo',
  'a11y.viewPhoto': 'View profile photo',
  'a11y.changeCover': 'Change cover photo',
  'a11y.changePhoto': 'Change profile photo',
  'a11y.appName': 'Nimo Sail',
});
// Drafted by Claude, still to be checked by a native speaker
Object.assign(TRANSLATIONS.he, {
  'a11y.back': 'חזרה',
  'a11y.removeMap': 'הסרת תמונת המפה',
  'a11y.metric': 'יחידות מטריות',
  'a11y.photo': 'תמונה {n}',
  'a11y.removePhoto': 'הסרת תמונה {n}',
  'a11y.remove': 'הסרת {name}',
  'a11y.makeCover': 'תמונה {n}, הגדרה כתמונת נושא',
  'a11y.prevMonth': 'החודש הקודם',
  'a11y.nextMonth': 'החודש הבא',
  'a11y.recentre': 'מירכוז על כלי השיט',
  'a11y.viewCover': 'הצגת תמונת הנושא',
  'a11y.viewPhoto': 'הצגת תמונת הפרופיל',
  'a11y.changeCover': 'שינוי תמונת הנושא',
  'a11y.changePhoto': 'שינוי תמונת הפרופיל',
  'a11y.appName': 'נימו סייל',
});

document.addEventListener('keydown', (e)=>{
  if(e.key !== 'Enter' && e.key !== ' ') return;
  const el = e.target;
  if(!el.matches || !el.matches('[role="button"]') || el.tagName === 'BUTTON') return;
  e.preventDefault(); // Space would scroll the page
  el.click();
});

const A11Y_CHOICES = '.chip, .vis-chip, .dt-tab, .map-style-opt, .track-icon-opt, .pdf-theme-opt, .crew-pick-row, .photo-thumb.pickable, .reel-pick, .setdef';
function a11ySync(el){
  if(el.matches('.navitem')){
    if(el.classList.contains('active')) el.setAttribute('aria-current', 'page'); else el.removeAttribute('aria-current');
  } else if(el.matches(A11Y_CHOICES)){
    const on = ['active','on','selected','is-default'].some(c=> el.classList.contains(c));
    el.setAttribute(el.getAttribute('role') === 'switch' ? 'aria-checked' : 'aria-pressed', String(on));
  }
}
(function startA11ySync(){
  const all = '.navitem, ' + A11Y_CHOICES;
  document.querySelectorAll(all).forEach(a11ySync);
  new MutationObserver((muts)=>{
    for(const m of muts){
      if(m.type === 'attributes') a11ySync(m.target);
      else m.addedNodes.forEach(n=>{
        if(n.nodeType !== 1) return;
        a11ySync(n);
        n.querySelectorAll(all).forEach(a11ySync);
      });
    }
  }).observe(document.body, { subtree:true, childList:true, attributes:true, attributeFilter:['class'] });
})();
