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
    if (!el) return false;
    const value = typeof url === 'string' ? url.trim() : '';
    const validUrl = /^https?:\/\//i.test(value);
    const item = el.closest('.ig-item');
    if (validUrl) {
      el.src = value;
      el.hidden = false;
      if (item) item.hidden = false;
      return true;
    }
    el.removeAttribute('src');
    el.hidden = true;
    if (item) item.hidden = true;
    return false;
  };
  const setTxt = (id, txt) => {
    const el = document.getElementById(id);
    if (el && txt != null && txt !== '') el.textContent = txt;
  };

  // Never substitute random stock photos for the shop's real product imagery.
  const hasStoryImage = setImg('storyImg', c.story_img);
  const storyImageWrap = document.querySelector('.story__img');
  if (storyImageWrap) storyImageWrap.hidden = !hasStoryImage;

  // Show the Instagram gallery only when real content images are configured.
  let hasInstagramImages = false;
  for (let i = 1; i <= 6; i++) {
    hasInstagramImages = setImg(`igImg${i}`, c[`instagram_${i}`]) || hasInstagramImages;
  }
  const instagramSection = document.getElementById('instagram');
  if (instagramSection) instagramSection.hidden = !hasInstagramImages;
}

window.loadContent = loadContent;
window.applyContent = applyContent;
