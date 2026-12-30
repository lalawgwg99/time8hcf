// TIME 8 即時查詢：新聞（Google News RSS）＋天氣（Open-Meteo）＋匯率（ExchangeRate-API）＋台股收盤（證交所 STOCK_DAY＋櫃買 OpenAPI）＋台股大盤（證交所 MI_INDEX），免費、免 key。
// v2.12.60：天氣預報拉到 4 天（問後天不再拿明天資料頂替）；新增 kind=twindex 大盤指數（舊版問大盤落回模型瞎答）。
// v2.12.63：天氣拉到 7 天＋紫外線（問週末天氣有真資料）；台股上市查不到退櫃買中心（上櫃股也查得到收盤）；景點城市別名補齊。
// v2.12.66：天氣加空氣品質（Open-Meteo Air Quality，PM2.5／PM10／美國 AQI，舊版問空氣品質查不到事實）；
// 上櫃改 MIS 即時報價優先、櫃買 OpenAPI 備援（櫃買從 Workers 連兩跑燒滿 25 秒逾時才退 MIS，改優先後約 1 秒）；
// MIS 盤中價標 intraday（舊版盤中最新價被講成收盤價）。
// v2.12.68：城市別名補鹽埕／新興／前金／大社／燕巢（高雄）、西屯／北屯／南屯（台中）、安南（台南），與 index.html 同步。
// 只回伺服器端抓到的事實，絕不編造；上游掛了就回通用錯誤，不洩漏細節。
// 天氣 in-memory 快取 10 分鐘；匯率快取 10 分鐘（牌價一天才變一次）；台股收盤快取 10 分鐘（收盤價一天只變一次）。
// v2.12.110：新聞改快取 5 分鐘＋上游掛掉時 60 分鐘內舊聞頂著（舊版不快取、Google 10 秒逾時再串 Yahoo 10 秒，
// 2026-12-30 實測等 16 秒回 502）；無搜尋字時 Google／Yahoo 賽跑先到先贏（Yahoo 讓 0.8 秒給 Google），
// 逾時縮到 Google 4 秒／Yahoo 6 秒，最壞情況也比舊版快一倍以上。

const RATE_LIMIT = 60; // 每 IP 每 10 分鐘最多 60 次（v2.12.3：使用者連續測試＋泡泡天氣抓取共用，放寬）
const RATE_WINDOW_MS = 10 * 60 * 1000;
const FETCH_TIMEOUT_MS = 10000;
const WEATHER_CACHE_MS = 10 * 60 * 1000;
const FX_CACHE_MS = 10 * 60 * 1000;
const TW_CACHE_MS = 10 * 60 * 1000;
const TW_INDEX_CACHE_MS = 10 * 60 * 1000;
const FX_BASES = ['USD', 'EUR', 'JPY', 'CNY', 'GBP', 'HKD', 'AUD', 'KRW', 'SGD', 'CAD', 'THB', 'NZD', 'CHF', 'PHP', 'VND', 'MYR', 'IDR', 'TWD'];
const FX_KEEP = ['TWD', 'USD', 'JPY', 'EUR', 'CNY', 'GBP', 'HKD', 'AUD', 'KRW', 'SGD', 'CAD', 'THB', 'NZD', 'CHF', 'PHP', 'VND', 'MYR', 'IDR'];
const NEWS_MAX = 8;
const NEWS_CACHE_MS = 5 * 60 * 1000; // v2.12.110：新聞快取 5 分鐘（頭條 5 分鐘內不會差多少，換秒回）
const NEWS_STALE_MS = 60 * 60 * 1000; // 上游全掛時，60 分鐘內的舊聞頂著回，不讓使用者看到失敗
const NEWS_GOOGLE_TIMEOUT_MS = 4000;
const NEWS_YAHOO_TIMEOUT_MS = 6000;
const NEWS_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';
const YAHOO_RSS = 'https://tw.news.yahoo.com/rss';

// v2.12.44：補苗栗／彰化／南投／雲林／屏東＋連江（同馬祖座標），與 index.html 的 RT_CITIES／T8_CITY_COORDS 對照
const CITIES = {
  '台北': [25.03, 121.56], '新北': [25.01, 121.46], '桃園': [24.99, 121.30],
  '新竹': [24.80, 120.97], '苗栗': [24.56, 120.82], '台中': [24.14, 120.68],
  '彰化': [24.08, 120.54], '南投': [23.91, 120.69], '雲林': [23.71, 120.54],
  '嘉義': [23.48, 120.45], '台南': [22.99, 120.21], '高雄': [22.62, 120.31],
  '屏東': [22.68, 120.49], '基隆': [25.13, 121.74],
  '宜蘭': [24.75, 121.75], '花蓮': [23.97, 121.60], '台東': [22.75, 121.15],
  '澎湖': [23.57, 119.58], '金門': [24.44, 118.38], '馬祖': [26.16, 119.95], '連江': [26.16, 119.95],
};

// v2.12.57：行政區→縣市（與 index.html RT_CITY_ALIASES 同步；直接打 city=板橋 也認得，不再默默回高雄）
const CITY_ALIASES = {
  '士林': '台北', '北投': '台北', '內湖': '台北', '南港': '台北', '文山': '台北', '萬華': '台北', '大安': '台北', '松山': '台北',
  '板橋': '新北', '三重': '新北', '新莊': '新北', '中和': '新北', '永和': '新北', '新店': '新北', '淡水': '新北', '汐止': '新北', '土城': '新北', '蘆洲': '新北', '樹林': '新北', '林口': '新北', '鶯歌': '新北', '三峽': '新北', '瑞芳': '新北',
  '中壢': '桃園', '龜山': '桃園', '八德': '桃園', '楊梅': '桃園', '蘆竹': '桃園', '平鎮': '桃園', '龍潭': '桃園', '大溪': '桃園',
  '竹北': '新竹', '竹東': '新竹', '湖口': '新竹', '新豐': '新竹', '關西': '新竹',
  '竹南': '苗栗', '頭份': '苗栗', '苑裡': '苗栗', '通霄': '苗栗', '後龍': '苗栗', '大湖': '苗栗', '三義': '苗栗', '南庄': '苗栗',
  '豐原': '台中', '大里': '台中', '太平': '台中', '清水': '台中', '沙鹿': '台中', '烏日': '台中', '潭子': '台中', '大甲': '台中', '梧棲': '台中', '霧峰': '台中', '大雅': '台中', '新社': '台中', '西屯': '台中', '北屯': '台中', '南屯': '台中',
  '員林': '彰化', '鹿港': '彰化', '和美': '彰化', '溪湖': '彰化', '北斗': '彰化', '二林': '彰化', '田中': '彰化', '花壇': '彰化',
  '埔里': '南投', '草屯': '南投', '竹山': '南投', '集集': '南投', '鹿谷': '南投', '魚池': '南投', '水里': '南投',
  '斗六': '雲林', '虎尾': '雲林', '西螺': '雲林', '北港': '雲林', '斗南': '雲林', '古坑': '雲林', '麥寮': '雲林', '土庫': '雲林',
  '民雄': '嘉義', '太保': '嘉義', '朴子': '嘉義', '布袋': '嘉義', '大林': '嘉義', '新港': '嘉義', '阿里山': '嘉義', '梅山': '嘉義', '竹崎': '嘉義',
  '永康': '台南', '仁德': '台南', '歸仁': '台南', '新營': '台南', '麻豆': '台南', '佳里': '台南', '安平': '台南', '善化': '台南', '新化': '台南', '學甲': '台南', '玉井': '台南', '關廟': '台南', '安南': '台南',
  '鳳山': '高雄', '左營': '高雄', '楠梓': '高雄', '小港': '高雄', '前鎮': '高雄', '苓雅': '高雄', '三民': '高雄', '岡山': '高雄', '旗山': '高雄', '美濃': '高雄', '林園': '高雄', '大寮': '高雄', '仁武': '高雄', '鳥松': '高雄', '五甲': '高雄', '鼓山': '高雄', '旗津': '高雄', '大樹': '高雄', '路竹': '高雄', '橋頭': '高雄', '六龜': '高雄', '鹽埕': '高雄', '新興': '高雄', '前金': '高雄', '大社': '高雄', '燕巢': '高雄',
  '潮州': '屏東', '東港': '屏東', '恆春': '屏東', '內埔': '屏東', '萬丹': '屏東', '枋寮': '屏東', '林邊': '屏東', '佳冬': '屏東', '琉球': '屏東', '三地門': '屏東', '霧台': '屏東',
  '七堵': '基隆', '暖暖': '基隆', '安樂': '基隆',
  '羅東': '宜蘭', '礁溪': '宜蘭', '蘇澳': '宜蘭', '頭城': '宜蘭', '冬山': '宜蘭', '三星': '宜蘭', '南澳': '宜蘭',
  '吉安': '花蓮', '玉里': '花蓮', '新城': '花蓮', '壽豐': '花蓮', '鳳林': '花蓮', '光復': '花蓮', '瑞穗': '花蓮', '富里': '花蓮',
  '卑南': '台東', '關山': '台東', '池上': '台東', '東河': '台東', '長濱': '台東', '鹿野': '台東', '太麻里': '台東', '綠島': '台東', '蘭嶼': '台東',
  '馬公': '澎湖', '白沙': '澎湖', '西嶼': '澎湖', '望安': '澎湖', '七美': '澎湖',
  '金城': '金門', '金湖': '金門', '金沙': '金門', '烈嶼': '金門',
  '南竿': '馬祖', '北竿': '馬祖', '東引': '馬祖', '莒光': '馬祖',
  // v2.12.63：著名景點也對到縣市（與 index.html 同步；舊版 city=墾丁 默默回高雄）
  '西門町': '台北', '九份': '新北', '福隆': '新北', '貢寮': '新北', '野柳': '新北',
  '日月潭': '南投', '清境': '南投', '溪頭': '南投', '合歡山': '南投', '武陵': '台中',
  '太魯閣': '花蓮', '墾丁': '屏東',
};

// WMO 天氣代碼 → 繁中
const WMO = {
  0: '晴天', 1: '大致晴朗', 2: '多雲', 3: '陰天',
  45: '霧', 48: '霧淞', 51: '毛毛雨', 53: '毛毛雨', 55: '毛毛雨',
  56: '凍毛毛雨', 57: '凍毛毛雨', 61: '小雨', 63: '雨', 65: '大雨',
  66: '凍雨', 67: '凍雨', 71: '小雪', 73: '雪', 75: '大雪',
  77: '雪粒', 80: '陣雨', 81: '陣雨', 82: '強陣雨',
  85: '陣雪', 86: '陣雪', 95: '雷陣雨', 96: '雷陣雨伴冰雹', 99: '雷陣雨伴冰雹',
};

const hits = new Map(); // ip -> [timestamps]，isolate 內 best-effort 限流
const weatherCache = new Map(); // city -> { at, body }
const fxCache = new Map(); // base -> { at, body }
const twCache = new Map(); // symbol -> { at, body }
let twIndexCache = null; // { at, body }，大盤只有一筆
const newsCache = new Map(); // 搜尋字（無字為 ''）-> { at, body }，v2.12.110

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=UTF-8', 'Cache-Control': 'no-store' },
  });
}

function rateLimited(ip) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter((t) => now - t < RATE_WINDOW_MS);
  if (list.length >= RATE_LIMIT) return true;
  list.push(now);
  hits.set(ip, list);
  return false;
}

function decodeEntities(s) {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, n) => String.fromCharCode(parseInt(n, 16)));
}

function tagText(block, tag) {
  const m = block.match(new RegExp('<' + tag + '[^>]*>([\\s\\S]*?)</' + tag + '>', 'i'));
  if (!m) return '';
  let v = m[1].trim();
  const cd = v.match(/^<!\[CDATA\[([\s\S]*)\]\]>$/);
  if (cd) v = cd[1];
  return decodeEntities(v).trim();
}

// Google News RSS 的標題尾巴是「 - 來源」，拆開顯示
function splitTitle(raw) {
  const m = raw.match(/^(.*?)\s+-\s+([^-]{1,30})$/);
  if (m) return { title: m[1].trim(), source: m[2].trim() };
  return { title: raw, source: '' };
}

function parseNewsRss(xml, defaultSource) {
  const items = [];
  const blocks = xml.match(/<item>[\s\S]*?<\/item>/gi) || [];
  for (const b of blocks) {
    const rawTitle = tagText(b, 'title');
    if (!rawTitle) continue;
    const { title, source } = splitTitle(rawTitle);
    const link = tagText(b, 'link');
    const pub = tagText(b, 'pubDate');
    let time = '';
    if (pub) {
      const d = new Date(pub);
      if (!isNaN(d.getTime())) time = d.toISOString();
    }
    items.push({ title, source: source || defaultSource || '', time, link });
    if (items.length >= NEWS_MAX) break;
  }
  return items;
}

async function fetchRssText(url, timeoutMs) {
  const res = await fetch(url, {
    headers: { 'User-Agent': NEWS_UA, Accept: 'application/rss+xml, application/xml, text/xml' },
    signal: AbortSignal.timeout(timeoutMs || FETCH_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error('rss upstream ' + res.status);
  return res.text();
}

// v2.12.110：Google／Yahoo 賽跑＋短逾時（舊版串行 10+10 秒，Google 被擋掛住時使用者等 16 秒還失敗）
async function fetchNewsUpstream(q) {
  const googleUrl = q
    ? 'https://news.google.com/rss/search?q=' + encodeURIComponent(q) + '&hl=zh-TW&gl=TW&ceid=TW:zh-Hant'
    : 'https://news.google.com/rss?hl=zh-TW&gl=TW&ceid=TW:zh-Hant';
  const fromGoogle = async () => {
    const items = parseNewsRss(await fetchRssText(googleUrl, NEWS_GOOGLE_TIMEOUT_MS), 'Google 新聞');
    if (!items.length) throw new Error('google empty');
    return { items, source: 'Google News', query: q || null };
  };
  const fromYahoo = async () => {
    const items = parseNewsRss(await fetchRssText(YAHOO_RSS, NEWS_YAHOO_TIMEOUT_MS), 'Yahoo奇摩新聞');
    if (!items.length) throw new Error('yahoo empty');
    return { items, source: 'Yahoo奇摩新聞', query: null };
  };
  if (q) {
    // 有搜尋字只有 Google 能搜，先給它機會，掛了才退 Yahoo 頭條（舊行為不變、只是逾時縮短）
    try { return await fromGoogle(); } catch (e) { return fromYahoo(); }
  }
  // 無搜尋字：兩邊賽跑先成功先贏；Yahoo 讓 0.8 秒，Google 正常時仍優先用 Google
  const yahooGrace = fromYahoo().then(async (r) => {
    await new Promise((resolve) => setTimeout(resolve, 800));
    return r;
  });
  return Promise.any([fromGoogle(), yahooGrace]);
}

// v2.12.110：快取 5 分鐘秒回；上游全掛時 60 分鐘內舊聞頂著（fetchedAt 標原始抓取時間，不假裝最新）
export async function fetchNews(q) {
  const key = q || '';
  const cached = newsCache.get(key);
  if (cached && Date.now() - cached.at < NEWS_CACHE_MS) return cached.body;
  try {
    const result = await fetchNewsUpstream(q);
    const body = { ...result, fetchedAt: new Date().toISOString() };
    newsCache.set(key, { at: Date.now(), body });
    return body;
  } catch (e) {
    if (cached && Date.now() - cached.at < NEWS_STALE_MS) return cached.body;
    throw e;
  }
}

function wmoDesc(code) {
  return WMO[code] || '未知天氣';
}

async function fetchWeather(city) {
  const cached = weatherCache.get(city);
  if (cached && Date.now() - cached.at < WEATHER_CACHE_MS) return cached.body;
  const [lat, lon] = CITIES[city] || CITIES['高雄'];
  const url = 'https://api.open-meteo.com/v1/forecast?latitude=' + lat + '&longitude=' + lon
    + '&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m'
    + '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,uv_index_max'
    + '&timezone=Asia%2FTaipei&forecast_days=7'; // v2.12.60：拉到 4 天；v2.12.63：拉到 7 天＋紫外線（問週末天氣／紫外線有真資料，舊版只有 4 天且無紫外線）
  const res = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!res.ok) throw new Error('weather upstream ' + res.status);
  const d = await res.json();
  /* v2.12.66：空氣品質（Open-Meteo Air Quality，免費免 key）；抓不到就給 null，天氣本體不受影響 */
  let air = null;
  try {
    const ar = await fetch('https://air-quality-api.open-meteo.com/v1/air-quality?latitude=' + lat + '&longitude=' + lon
      + '&current=pm2_5,pm10,us_aqi&timezone=Asia%2FTaipei', { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (ar.ok) {
      const ad = await ar.json();
      const ac = (ad && ad.current) || {};
      if (typeof ac.us_aqi === 'number') air = { pm25: ac.pm2_5, pm10: ac.pm10, usAqi: ac.us_aqi, time: ac.time || '' };
    }
  } catch (e) { /* 空氣品質抓不到不影響天氣 */ }
  const cur = d.current || {};
  const daily = d.daily || {};
  const day = (i) => ({
    date: (daily.time || [])[i] || '',
    code: (daily.weather_code || [])[i],
    desc: wmoDesc((daily.weather_code || [])[i]),
    max: (daily.temperature_2m_max || [])[i],
    min: (daily.temperature_2m_min || [])[i],
    rainChance: (daily.precipitation_probability_max || [])[i],
    uv: (daily.uv_index_max || [])[i],
  });
  const body = {
    kind: 'weather',
    city,
    fetchedAt: new Date().toISOString(),
    current: {
      time: cur.time || '',
      temp: cur.temperature_2m,
      feelsLike: cur.apparent_temperature,
      humidity: cur.relative_humidity_2m,
      wind: cur.wind_speed_10m,
      code: cur.weather_code,
      desc: wmoDesc(cur.weather_code),
    },
    air,
    today: day(0),
    tomorrow: day(1),
    days: [day(0), day(1), day(2), day(3), day(4), day(5), day(6)], // v2.12.60：含後天／大後天；v2.12.63：含 7 天（today/tomorrow 保留，舊客戶端不受影響）
  };
  weatherCache.set(city, { at: Date.now(), body });
  return body;
}

/* ---- 匯率（v2.12.11）：open.er-api.com 優先，掛了退到 exchangerate-api v4；兩邊都是免費免 key 的同一家公開牌價 ---- */
async function fetchFxJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!res.ok) throw new Error('fx upstream ' + res.status);
  const d = await res.json();
  if (!d || typeof d.rates !== 'object') throw new Error('fx bad payload');
  return d;
}

async function fetchFx(base) {
  const cached = fxCache.get(base);
  if (cached && Date.now() - cached.at < FX_CACHE_MS) return cached.body;
  let data = null;
  let updated = '';
  try {
    data = await fetchFxJson('https://open.er-api.com/v6/latest/' + base);
    updated = data.time_last_update_utc || '';
  } catch (e) { /* 掉到備援 */ }
  if (!data) {
    data = await fetchFxJson('https://api.exchangerate-api.com/v4/latest/' + base);
    updated = data.date || '';
  }
  const rates = {};
  FX_KEEP.forEach(function (c) {
    if (typeof data.rates[c] === 'number') rates[c] = data.rates[c];
  });
  if (typeof rates.TWD !== 'number' && base !== 'TWD') throw new Error('fx no TWD rate');
  if (base === 'TWD' && typeof rates.USD !== 'number') throw new Error('fx no USD rate');
  const body = {
    kind: 'fx',
    base: base,
    updated: updated,
    source: 'ExchangeRate-API',
    fetchedAt: new Date().toISOString(),
    rates: rates,
  };
  fxCache.set(base, { at: Date.now(), body });
  return body;
}

/* ---- 台股收盤（v2.12.34）：證交所 STOCK_DAY 官方 API，免費免 key；取當月最後一筆＝最近交易日收盤 ---- */
function tpeYearMonth(offsetMonths) {
  const now = new Date(Date.now() + 8 * 60 * 60 * 1000); // 台北時間
  let y = now.getUTCFullYear(), m = now.getUTCMonth() + 1 + offsetMonths;
  while (m < 1) { m += 12; y -= 1; }
  while (m > 12) { m -= 12; y += 1; }
  return { y, m };
}
function twNum(v) {
  if (typeof v !== 'string') return NaN;
  const n = parseFloat(v.replace(/,/g, '').trim());
  return isFinite(n) ? n : NaN;
}
async function fetchTwstockMonth(symbol, y, m) {
  const date = String(y) + String(m).padStart(2, '0') + '01';
  const url = 'https://www.twse.com.tw/rwd/zh/afterTrading/STOCK_DAY?date=' + date + '&stockNo=' + symbol + '&response=json';
  const res = await fetch(url, { headers: { 'User-Agent': NEWS_UA }, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!res.ok) throw new Error('twse upstream ' + res.status);
  const d = await res.json();
  if (!d || d.stat !== 'OK' || !Array.isArray(d.data) || !d.data.length) return null;
  return d;
}
/* ---- 上櫃收盤（v2.12.63）：櫃買中心 OpenAPI 每日收盤行情（免費免 key）；上市查不到才退這裡（舊版問上櫃股如環球晶直接回連不上） ---- */
export function parseTpexQuote(row) {
  if (!row || typeof row !== 'object') return null;
  const close = twNum(row.Close), change = twNum(row.Change);
  if (!isFinite(close) || !isFinite(change)) return null;
  const dm = String(row.Date || '').match(/^(\d{3})(\d{2})(\d{2})$/); // 民國 yyyymmdd（1151204）
  if (!dm) return null;
  const prev = close - change;
  return {
    kind: 'twstock',
    symbol: String(row.SecuritiesCompanyCode || ''),
    name: String(row.CompanyName || ''),
    date: (Number(dm[1]) + 1911) + '-' + dm[2] + '-' + dm[3],
    open: twNum(row.Open),
    high: twNum(row.High),
    low: twNum(row.Low),
    close,
    change,
    changePct: prev ? Math.round(change / prev * 10000) / 100 : 0,
    volume: twNum(row.TradingShares),
    turnover: twNum(row.TransactionAmount),
    trades: twNum(row.TransactionNumber),
    source: '證券櫃檯買賣中心',
    fetchedAt: new Date().toISOString(),
  };
}
async function fetchTpexQuote(symbol) {
  // OpenAPI 一次回全部上櫃行情（約 5MB）；只抽出該代號那一筆物件解析，不整包 JSON.parse 省 CPU
  // v2.12.64：逾時拉到 25 秒（櫃買伺服器慢，15 秒會先斷線）；抓不到再退 MIS 即時報價
  const res = await fetch('https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes', {
    headers: { 'User-Agent': NEWS_UA, Accept: 'application/json' },
    signal: AbortSignal.timeout(25000),
  });
  if (!res.ok) throw new Error('tpex upstream ' + res.status);
  const text = await res.text();
  const m = text.match(new RegExp('\\{[^{}]*"SecuritiesCompanyCode":"' + symbol + '"[^{}]*\\}'));
  if (!m) return null;
  let row = null;
  try { row = JSON.parse(m[0]); } catch (e) { return null; }
  return parseTpexQuote(row);
}
/* ---- 上櫃即時報價（v2.12.64 備援、v2.12.66 改優先）：證交所 MIS 即時報價（otc_ 代號），免費免 key；
   櫃買 OpenAPI 從 Workers 連兩跑燒滿 25 秒逾時（2026-12-06、12-07 實測），MIS 約 1 秒就回，改 MIS 優先、櫃買備援 ---- */
export function parseMisQuote(row, nowMs) {
  if (!row || typeof row !== 'object' || !row.c) return null;
  const z = twNum(row.z), y = twNum(row.y);
  const fmtD = (s) => {
    const m = String(s || '').match(/^(\d{4})(\d{2})(\d{2})$/);
    return m ? m[1] + '-' + m[2] + '-' + m[3] : '';
  };
  const prevWeekday = (s) => {
    const m = String(s || '').match(/^(\d{4})(\d{2})(\d{2})$/);
    if (!m) return '';
    const dt = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    do { dt.setUTCDate(dt.getUTCDate() - 1); } while (dt.getUTCDay() === 0 || dt.getUTCDay() === 6);
    return dt.getUTCFullYear() + '-' + String(dt.getUTCMonth() + 1).padStart(2, '0') + '-' + String(dt.getUTCDate()).padStart(2, '0');
  };
  const base = {
    kind: 'twstock',
    symbol: String(row.c),
    name: String(row.n || ''),
    source: '臺灣證券交易所即時報價系統',
    fetchedAt: new Date().toISOString(),
  };
  if (isFinite(z)) {
    // 交易日：z＝最新成交價（收盤後即收盤價），漲跌用 z－昨收 y 算；MIS 成交量 v 單位是張，換回股數讓前端統一除以 1000
    const change = isFinite(y) ? Math.round((z - y) * 100) / 100 : NaN;
    const v = twNum(row.v);
    // v2.12.66：盤中（台北時間 13:30 前、交易日就是今天）z 只是最新成交價還不是收盤價，標 intraday 讓前端講「最新價」（舊版一律講收盤價）
    const tpe = new Date((typeof nowMs === 'number' ? nowMs : Date.now()) + 8 * 60 * 60 * 1000);
    const todayStr = String(tpe.getUTCFullYear()) + String(tpe.getUTCMonth() + 1).padStart(2, '0') + String(tpe.getUTCDate()).padStart(2, '0');
    const intraday = String(row.d || '') === todayStr && (tpe.getUTCHours() * 60 + tpe.getUTCMinutes()) < 13 * 60 + 30;
    return {
      ...base,
      intraday,
      date: fmtD(row.d),
      open: twNum(row.o), high: twNum(row.h), low: twNum(row.l),
      close: z, change,
      changePct: (isFinite(y) && y) ? Math.round(change / y * 10000) / 100 : NaN,
      volume: isFinite(v) ? v * 1000 : NaN,
      turnover: NaN, trades: NaN,
    };
  }
  if (isFinite(y)) {
    // 非交易時段：z 沒值，y 就是最近一個交易日的收盤價；漲跌 MIS 沒給就不編（前端會略過漲跌段）
    return {
      ...base,
      intraday: false,
      date: prevWeekday(row.d),
      open: NaN, high: NaN, low: NaN,
      close: y, change: NaN, changePct: NaN,
      volume: NaN, turnover: NaN, trades: NaN,
    };
  }
  return null;
}
async function fetchMisQuote(symbol) {
  const url = 'https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch=otc_' + symbol + '.tw&json=1&delay=0';
  const res = await fetch(url, {
    headers: { 'User-Agent': NEWS_UA, Referer: 'https://mis.twse.com.tw/stock/fibest.jsp?stock=' + symbol },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error('mis upstream ' + res.status);
  const text = await res.text();
  const start = text.indexOf('{');
  if (start < 0) return null;
  let d = null;
  try { d = JSON.parse(text.slice(start)); } catch (e) { return null; }
  const row = (d && Array.isArray(d.msgArray)) ? d.msgArray[0] : null;
  return parseMisQuote(row);
}
/* ---- 上市收盤列解析（v2.12.91）：證交所 STOCK_DAY 單列轉事實；除權息日漲跌價差帶 "X" 前綴
   （如 2330 2026-12-10 除息當天 "X0.00"），舊版 twNum 回 NaN、整支丟 502；X 表示漲跌不可比
   （參考價已扣權息），改當沒給（漲跌 NaN，前端既有慣例會略過漲跌段），並標 exDiv 讓前端講明除權息 ---- */
export function parseTwseDayRow(row, symbol, title) {
  if (!Array.isArray(row) || row.length < 9) return null;
  const close = twNum(row[6]);
  if (!isFinite(close)) return null;
  const changeRaw = String(row[7] || '').trim();
  const exDiv = /^[A-Za-z]/.test(changeRaw);
  const change = exDiv ? NaN : twNum(row[7]);
  const prev = close - change;
  const changePct = exDiv ? NaN : (prev ? Math.round(change / prev * 10000) / 100 : 0);
  const roc = (row[0] || '').split('/');
  const date = roc.length === 3 ? (Number(roc[0]) + 1911) + '-' + roc[1].padStart(2, '0') + '-' + roc[2].padStart(2, '0') : '';
  let name = '';
  const tm = (title || '').match(new RegExp(symbol + '\\s+(\\S+)'));
  if (tm) name = tm[1];
  return {
    kind: 'twstock',
    symbol,
    name,
    date,
    open: twNum(row[3]),
    high: twNum(row[4]),
    low: twNum(row[5]),
    close,
    change,
    changePct,
    volume: twNum(row[1]),
    turnover: twNum(row[2]),
    trades: twNum(row[8]),
    exDiv,
    source: '臺灣證券交易所',
    fetchedAt: new Date().toISOString(),
  };
}
async function fetchTwstock(symbol) {
  const cached = twCache.get(symbol);
  if (cached && Date.now() - cached.at < TW_CACHE_MS) return cached.body;
  let d = null;
  for (let off = 0; off >= -1; off--) {
    const ym = tpeYearMonth(off);
    try { d = await fetchTwstockMonth(symbol, ym.y, ym.m); } catch (e) { d = null; }
    if (d) break; // 當月還沒開市（月初）才退到上個月；代號錯誤兩月都拿不到，最後丟錯
  }
  if (!d) {
    // v2.12.63：證交所查不到就是上櫃股；v2.12.66：MIS 即時報價優先（約 1 秒）、櫃買 OpenAPI 備援（櫃買從 Workers 連兩跑燒滿 25 秒逾時，舊順序每次上櫃查詢都要等 25 秒）
    let otc = null;
    try { otc = await fetchMisQuote(symbol); } catch (e) { otc = null; }
    if (!otc || otc.symbol !== symbol) {
      try { otc = await fetchTpexQuote(symbol); } catch (e) { otc = null; }
    }
    if (otc && otc.symbol === symbol) {
      twCache.set(symbol, { at: Date.now(), body: otc });
      return otc;
    }
    throw new Error('twse no data');
  }
  const body = parseTwseDayRow(d.data[d.data.length - 1], symbol, d.title);
  if (!body) throw new Error('twse bad row');
  twCache.set(symbol, { at: Date.now(), body });
  return body;
}

/* ---- 台股大盤（v2.12.60）：證交所 MI_INDEX 官方 API，免費免 key；從今天往回找最近一個有資料的交易日 ---- */
export function parseTwindexBody(d) {
  if (!d || d.stat !== 'OK' || !Array.isArray(d.tables)) return null;
  for (const t of d.tables) {
    if (!t || !Array.isArray(t.data)) continue;
    const row = t.data.find((r) => Array.isArray(r) && r[0] === '發行量加權股價指數');
    if (!row) continue;
    const tm = (t.title || '').match(/(\d+)年(\d+)月(\d+)日/);
    const close = twNum(row[1]);
    const points = twNum(row[3]);
    const pct = twNum(row[4]); // 漲跌百分比本身帶正負號；漲跌點數不帶，方向看第 3 欄的 +/- 
    if (!tm || !isFinite(close) || !isFinite(points) || !isFinite(pct)) return null;
    const sign = /\+/.test(row[2] || '') ? 1 : -1;
    return {
      kind: 'twindex',
      name: '發行量加權股價指數',
      date: (Number(tm[1]) + 1911) + '-' + tm[2].padStart(2, '0') + '-' + tm[3].padStart(2, '0'),
      close,
      change: sign * points,
      changePct: pct,
      source: '臺灣證券交易所',
      fetchedAt: new Date().toISOString(),
    };
  }
  return null;
}
function tpeDateStr(offsetDays) {
  const now = new Date(Date.now() + 8 * 60 * 60 * 1000); // 台北時間
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + offsetDays));
  return String(d.getUTCFullYear()) + String(d.getUTCMonth() + 1).padStart(2, '0') + String(d.getUTCDate()).padStart(2, '0');
}
async function fetchTwindex() {
  if (twIndexCache && Date.now() - twIndexCache.at < TW_INDEX_CACHE_MS) return twIndexCache.body;
  for (let back = 0; back <= 7; back++) { // 週末／連假往回找最近交易日（休市日 stat 仍 OK 但無指數列）
    const url = 'https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=' + tpeDateStr(-back) + '&type=IND&response=json';
    let body = null;
    try {
      const res = await fetch(url, { headers: { 'User-Agent': NEWS_UA }, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
      if (res.ok) body = parseTwindexBody(await res.json());
    } catch (e) { body = null; }
    if (body) {
      twIndexCache = { at: Date.now(), body };
      return body;
    }
  }
  throw new Error('twse index no data');
}

export async function onRequestGet(context) {
  const { request } = context;
  const url = new URL(request.url);
  const kind = url.searchParams.get('kind') || '';
  if (kind !== 'news' && kind !== 'weather' && kind !== 'fx' && kind !== 'twstock' && kind !== 'twindex') return json({ error: 'kind 必須是 news、weather、fx、twstock 或 twindex' }, 400);

  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  if (rateLimited(ip)) return json({ error: '問太快了，休息一下再問' }, 429);

  try {
    if (kind === 'news') {
      const q = (url.searchParams.get('q') || '').trim().slice(0, 30);
      const { items, source, query, fetchedAt } = await fetchNews(q || null);
      return json({ kind: 'news', query, source, fetchedAt, items });
    }
    if (kind === 'fx') {
      const base = (url.searchParams.get('base') || 'USD').trim().toUpperCase();
      const b = FX_BASES.indexOf(base) !== -1 ? base : 'USD';
      return json(await fetchFx(b));
    }
    if (kind === 'twstock') {
      const symbol = (url.searchParams.get('symbol') || '').trim().toUpperCase();
      if (!/^[0-9]{4,6}[A-Z]?$/.test(symbol)) return json({ error: 'symbol 必須是 4～6 碼股票代號' }, 400);
      return json(await fetchTwstock(symbol));
    }
    if (kind === 'twindex') {
      return json(await fetchTwindex());
    }
    const city = (url.searchParams.get('city') || '高雄').trim().replace(/臺/g, '台').replace(/(市|縣)$/, ''); // v2.12.44：臺北／臺東也認得；v2.12.86：台北市／嘉義縣這種帶後綴的也認得（舊版查不到默默回高雄）
    const name = CITIES[city] ? city : (CITY_ALIASES[city] || '高雄'); // v2.12.57：行政區先對到縣市
    const body = await fetchWeather(name);
    return json(body);
  } catch {
    return json({ error: '即時查詢暫時連不上，請稍後再試' }, 502);
  }
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: { Allow: 'GET, OPTIONS' } });
}
