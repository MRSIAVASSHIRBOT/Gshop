/* ==========================================================
   G_SHOP — content.js
   مدیریت محتوای داینامیک (عکس‌ها و متن‌ها)
   ========================================================== */
'use strict';

const CONTENT_CACHE_KEY = window.GSHOP_KEYS?.CONTENT_CACHE || 'gshop_content_cache_v7';

async function loadContent() {
  try {
    const r = await api('/api/content');
    if (r && typeof r.content === 'object' && r.content !== null) {
      state.content = r.content;
      safeStore(CONTENT_CACHE_KEY, state.content);
      applyContent();
    }
  } catch (e) {
    const cached = safeGet(CONTENT_CACHE_KEY, null);
    if (cached && typeof cached === 'object') {
      state.content = cached;
      applyContent();
    }
  }
}

function applyContent() {
  const c = (state && state.content) || {};
  const setImg = (id, url) => {
    const el = document.getElementById(id);
    if (el && url) el.src = url;
  };
  const setTxt = (id, txt) => {
    const el = document.getElementById(id);
    if (el && txt != null && txt !== '') el.textContent = txt;
  };

  // Story
  setImg('storyImg', c.story_img);

  // Instagram
  for (let i = 1; i <= 6; i++) setImg(`igImg${i}`, c[`instagram_${i}`]);
}

window.loadContent = loadContent;
window.applyContent = applyContent;
