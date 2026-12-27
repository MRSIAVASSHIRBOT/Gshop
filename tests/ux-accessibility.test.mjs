import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const html=read("../index.html"),app=read("../app.js"),admin=read("../admin.js"),content=read("../content.js"),css=read("../styles.css"),experience=read("../experience.css");
test("product detail gallery, variants and live stock are accessible",()=>{assert.match(app,/gallery__thumb[^\n]*aria-pressed/);assert.match(app,/data-color[^\n]*aria-pressed/);assert.match(app,/data-size[^\n]*aria-pressed/);assert.match(app,/id="variantStockStatus" role="status" aria-live="polite"/);});
test("checkout has a clear step indicator and field-specific errors",()=>{assert.match(app,/class="checkout-steps" aria-label="مراحل خرید"/);assert.match(app,/role="alert" aria-live="assertive"/);assert.match(app,/aria-invalid/);assert.match(app,/showErr\('شماره موبایل[^\n]+#ckPhone/);});
test("modal uses dialog semantics and keyboard focus management",()=>{assert.match(html,/role="dialog" aria-modal="true"/);assert.match(app,/function focusModalDialog/);assert.match(app,/e\.key === 'Tab'[\s\S]*?modalEl/);assert.match(app,/function restoreModalFocus/);});
test("admin navigation and search controls are labelled",()=>{assert.match(admin,/role="tablist"/);assert.match(admin,/aria-controls="panel-\$\{t\}"/);assert.match(admin,/aria-labelledby="tab-\$\{t\}"/);assert.match(admin,/aria-label="فیلتر وضعیت سفارش/);assert.match(admin,/aria-label="فیلتر وضعیت محصولات"/);});
test("admin cards and order actions have mobile layouts",()=>{assert.match(admin,/prod-admin__layout/);assert.match(css,/\.prod-admin__layout\{grid-template-columns:76px/);assert.match(css,/\.ocard__actions\{display:grid;grid-template-columns:repeat\(2/);assert.match(css,/#adminTabs\{display:flex;flex-wrap:nowrap;overflow-x:auto/);});
test("reduced motion does not re-enable hero animation",()=>{assert.match(css,/prefers-reduced-motion: reduce\)[\s\S]*?\.hero__title em\{animation:none!important\}/);});

test("frontend API retries only idempotent reads",()=>{
  assert.match(app,/const method = String\(opts\.method \|\| 'GET'\)\.toUpperCase\(\)/);
  assert.match(app,/const retryable = method === 'GET' \|\| method === 'HEAD'/);
  assert.match(app,/if \(retryable && retries > 0 && !e\.status && navigator\.onLine\)/);
});

test("product showcase uses only real rating data and removes fabricated social proof",()=>{
  assert.match(app,/Number\(p\.rating_count\)/);
  assert.match(app,/p\.rating_avg/);
  assert.doesNotMatch(app,/FAKE_NAMES|FAKE_CITIES|function startSocialProof|purchasePopup|pcard__viewers/);
  assert.doesNotMatch(app,/ضمانت اصالت|مرجوعی آسان|۱۰۰٪ اصل و باکیفیت/);
});
test("product detail purchase controls remain visible while scrolling on mobile",()=>{
  assert.match(app,/class="product-purchase-bar"/);
  assert.match(experience,/\.product-purchase-bar\{[\s\S]*?position:sticky/);
  assert.match(experience,/env\(safe-area-inset-bottom\)/);
});
test("product cards show category and only render ratings when review count exists",()=>{
  assert.match(app,/class="pcard__category"/);
  assert.match(app,/ratingCount > 0/);
  assert.match(app,/class="pcard__rating"/);
});

test("checkout shows an escaped order review and authoritative server validation note",()=>{
  assert.match(app,/class="checkout-order-summary"/);
  assert.match(app,/checkout-order-summary__items/);
  assert.match(app,/موجودی و قیمت نهایی هنگام ثبت سفارش دوباره بررسی می‌شود/);
  assert.match(app,/تا ۶۰ دقیقه رزرو می‌ماند/);
  assert.match(app,/checkout-shipping-note/);
});
test("checkout validation errors clear when the customer corrects a field",()=>{
  assert.match(app,/checkoutFields\.forEach/);
  assert.match(app,/field\.removeAttribute\('aria-invalid'\)/);
});
test("cart and checkout have dedicated small-screen ergonomics",()=>{
  assert.match(experience,/\.drawer__foot\{padding:15px 16px calc\(14px \+ env\(safe-area-inset-bottom\)\)\}/);
  assert.match(experience,/@media\(max-width:480px\)[\s\S]*?max-height:calc\(100dvh - 8px\)/);
});


test("hero section and its promotional imagery are removed",()=>{
  assert.doesNotMatch(html,/<section class="hero">|heroImg[12]/);
  assert.doesNotMatch(app,/heroLead|heroTag|heroLine[12]|initCountdown|cdD|cdH|cdM|cdS/);
  assert.doesNotMatch(admin,/hero_tag|hero_line[12]|hero_lead|hero_img_[12]|Hero/);
  assert.doesNotMatch(read("../content.js"),/heroImg[12]|heroCardTitle|heroCardPrice/);
});
test("static imagery reserves layout space, decodes asynchronously and loads lazily",()=>{
  const images=[...html.matchAll(/<img\b[^>]*>/g)].map(match=>match[0]);
  assert.ok(images.length >= 8, "expected story, social and trust imagery");
  for (const image of images) {
    assert.match(image, /\bwidth="\d+"/, "image width must reserve layout space");
    assert.match(image, /\bheight="\d+"/, "image height must reserve layout space");
    assert.match(image, /\bdecoding="async"/, "images should decode asynchronously");
    assert.match(image, /\bloading="lazy"/, "static images should load lazily");
    assert.doesNotMatch(image, /\bloading="eager"|fetchpriority="high"/);
  }
});
test("critical application scripts remain deferred",()=>{
  for (const file of ["keys.js","content.js","app.js","admin.js"]) {
    assert.match(html, new RegExp('<script\\s+src="' + file + '(?:\\?v=[^"]+)?' + '"\\s+defer'));
  }
});


test("product grid defers below-the-fold images behind the hero image",()=>{
  assert.match(app,/loading="lazy" fetchpriority="low" decoding="async"/);
  assert.doesNotMatch(app,/idx < 4 \? 'eager' : 'lazy'/);
  assert.doesNotMatch(app,/idx < 2 \? 'high' : 'auto'/);
});


test("admin image uploads optimize JPEG, PNG and WebP files before sending",()=>{
  assert.match(admin,/async function optimizeAdminImage\(file\)/);
  assert.match(admin,/createImageBitmap\(file\)/);
  assert.match(admin,/canvas\.toBlob\(resolve, 'image\/webp', 0\.82\)/);
  assert.match(admin,/1800 \/ Math\.max\(bitmap\.width, bitmap\.height\)/);
  assert.ok(admin.includes('jpeg|png|webp'));
  assert.equal((admin.match(/fd\.append\('file', uploadFile, uploadFile\.name\)/g)||[]).length,4);
  assert.equal((admin.match(/const uploadFile = await optimizeAdminImage\(file\)/g)||[]).length,4);
});


test("lookbook is removed from storefront, navigation, admin editor and content bindings",()=>{
  assert.doesNotMatch(html,/lookbook|لوک‌بوک/i);
  assert.doesNotMatch(html,/<li>\s*<\/li>/);
  assert.doesNotMatch(app,/lookbook|#lookbook/i);
  assert.doesNotMatch(admin,/lookbook/i);
  assert.doesNotMatch(read("../content.js"),/lookbook/i);
});
test("product cards expose a visible detail action and label available colors",()=>{
  assert.match(app,/pcard__quick[^>]*>مشاهده جزئیات و انتخاب سایز/);
  assert.match(app,/pcard__colors-label/);
  assert.match(app,/aria-label="مشاهده جزئیات \$\{esc\(p\.name\)\}"/);
  assert.doesNotMatch(app,/class="pcard reveal"|transition-delay:\$\{Math\.min/);
});
test("catalog uses lighter product-card rendering and a wider desktop grid",()=>{
  assert.doesNotMatch(app,/initTilt3D/);
  assert.match(experience,/backdrop-filter:none!important/);
  assert.match(experience,/\.pcard__img img\{transition:none!important\}/);
  assert.match(experience,/\.grid\{grid-template-columns:repeat\(3,minmax\(0,1fr\)\);gap:24px\}/);
  assert.match(experience,/@media\(max-width:900px\)\{\.grid\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
});

test("catalog filter toolbar is compact and uses a translucent glass surface",()=>{
  assert.match(experience,/\.sec \.toolbar\{[\s\S]*?backdrop-filter:blur\(18px\)/);
  assert.match(experience,/\.sec \.toolbar input\[type="text"\][\s\S]*?min-height:38px/);
  assert.match(experience,/\.sec \.toolbar \.chip\{[\s\S]*?min-height:36px/);
});


test("mobile visual effects avoid continuous GPU-heavy background animation",()=>{
  assert.match(experience,/@media\(max-width:700px\)[\s\S]*?\.aurora__blob\{[^}]*animation:none!important/);
  assert.match(experience,/backdrop-filter:blur\(12px\) saturate\(135%\)/);
});

test("global reduced-motion preference disables animation and smooth scrolling",()=>{
  assert.match(experience,/@media\(prefers-reduced-motion:reduce\)[\s\S]*?animation-duration:\.01ms!important/);
  assert.match(experience,/scroll-behavior:auto!important/);
});


test("order admin only offers valid next statuses",()=>{
  assert.match(admin,/const ORDER_NEXT_STATUSES = \{/);
  assert.match(admin,/STATUSES\.filter\(s => s\.v === o\.status \|\| ORDER_NEXT_STATUSES\[o\.status\]\?\.includes\(s\.v\)\)/);
  assert.doesNotMatch(admin,/data-del="\\$\\{esc\\(o\\.order_no\\)\\}"/);
});


test("storefront clearly warns when a payment requires reconciliation",()=>{
  assert.match(app,/paymentStatus === 'review' && paymentOrder/);
  assert.match(app,/از پرداخت مجدد خودداری کنید/);
  assert.match(admin,/⚠️ بررسی پرداخت/);
});


test("storefront opens with a conversion-focused hero backed by a real in-stock product",()=>{
  assert.match(html,/class="storefront-hero"/);
  assert.match(html,/id="storefrontFeature"/);
  assert.match(app,/function renderStorefrontHero\(\)/);
  assert.match(app,/state\.products\.filter\(p => totalStock\(p\) > 0 && p\.image\)/);
  assert.match(app,/open\.dataset\.productId = String\(featured\.id\)/);
  assert.doesNotMatch(html,/ارسال رایگان بالای ۱ میلیون تومان|پرداخت در محل موجود است/);
});

test("product cards use explicit accessible action buttons instead of nested button semantics",()=>{
  assert.match(app,/<article class="pcard" data-pid=/);
  assert.match(app,/<button type="button" class="pcard__quick" data-open-product=/);
  assert.doesNotMatch(app,/<article class="pcard"[^>]*role="button"/);
});

test("Iranian and Arabic-Indic digits are normalized for checkout and order tracking",()=>{
  assert.match(app,/const normalizeDigits = \(value\) =>/);
  assert.match(app,/\[۰-۹\]/);
  assert.match(app,/\[٠-٩\]/);
  assert.match(app,/const pd = normalizeDigits\(phone\)/);
  assert.match(app,/const pcd = normalizeDigits\(postal\)/);
  assert.match(app,/const phone = normalizeDigits\(\$\('#trackPhone'\)\.value\.trim\(\)\)/);
});


test("storefront does not use random stock-photo placeholders for brand or social imagery",()=>{
  assert.doesNotMatch(html,/picsum\.photos/);
  assert.match(content,/const hasStoryImage = setImg\('storyImg', c\.story_img\)/);
  assert.match(content,/instagramSection\.hidden = !hasInstagramImages/);
  assert.match(content,/el\.removeAttribute\('src'\)/);
});

test("admin entry is kept out of the customer primary navigation",()=>{
  const nav=html.match(/<nav class="nav"[\s\S]*?<\/nav>/)?.[0]||"";
  assert.doesNotMatch(nav,/id="openAdmin"/);
  assert.match(html,/class="foot__admin-link" id="openAdmin"/);
});

test("offline banner reflects real API health rather than navigator.onLine hints",()=>{
  assert.match(app,/fetch\('\/api\/health'/);
  assert.match(app,/cache: 'no-store'/);
  assert.match(app,/health\?\.ok === true/);
  assert.doesNotMatch(app,/classList\.toggle\('on', !navigator\.onLine\)/);
  assert.match(html,/ارتباط با سرور برقرار نیست/);
});
