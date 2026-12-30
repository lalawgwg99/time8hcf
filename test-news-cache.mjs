// v2.12.110 回歸測試：新聞查詢不能再等 16 秒還失敗（2026-12-30 實測 502/16s）。
// 守三件事：①Google 掛住時 Yahoo 備援快速接手（總耗時 < 7 秒）；
// ②5 分鐘內重複查詢走快取、不再打上游；③搜尋字查詢仍優先 Google。
// 跑法：node test-news-cache.mjs（無修復的舊版會失敗：fetchNews 未匯出／無快取／逾時 10+10 秒）
import assert from 'node:assert';

const RSS = (src) => `<?xml version="1.0"?><rss><channel><item><title>測試新聞 - ${src}</title><link>https://example.com/1</link><pubDate>${new Date().toUTCString()}</pubDate></item></channel></rss>`;

let fetchCount = 0;
let googleMode = 'hang'; // hang | ok
globalThis.fetch = (url, opts = {}) => {
  fetchCount++;
  const u = String(url);
  if (u.includes('news.google.com')) {
    if (googleMode === 'ok') return Promise.resolve({ ok: true, text: async () => RSS('Google') });
    // 模擬 Google 擋住不回：只在逾時 abort 時 reject
    return new Promise((_, reject) => {
      const sig = opts.signal;
      if (sig) sig.addEventListener('abort', () => reject(new Error('aborted')));
    });
  }
  return Promise.resolve({ ok: true, text: async () => RSS('Yahoo奇摩新聞') });
};

const { fetchNews } = await import('./functions/api/realtime.js');
assert.equal(typeof fetchNews, 'function', 'fetchNews 必須匯出供測試');

const t0 = Date.now();
const r1 = await fetchNews(null);
const elapsed = Date.now() - t0;
assert.equal(r1.source, 'Yahoo奇摩新聞', 'Google 掛住時應由 Yahoo 接手');
assert.ok(elapsed < 7000, `新聞查詢總耗時 ${elapsed}ms，必須 < 7000ms（舊版 10+10 秒逾時會等到 16 秒還失敗）`);

const before = fetchCount;
const r2 = await fetchNews(null);
assert.equal(fetchCount, before, '5 分鐘內重複查詢必須走快取、不打上游');
assert.deepEqual(r2.items, r1.items, '快取內容應與第一次相同');

googleMode = 'ok';
const r3 = await fetchNews('台積電');
assert.equal(r3.source, 'Google News', '搜尋字查詢應優先 Google');
assert.equal(r3.query, '台積電');

console.log(`PASS 新聞快取回歸測試（首次 ${elapsed}ms、快取命中、搜尋走 Google）`);
