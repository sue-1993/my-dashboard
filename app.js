const express = require('express');
const axios = require('axios');
const xml2js = require('xml2js');

const app = express();
const PORT = process.env.PORT || 3000;

const headers = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
};

// 1. 주식/ETF 조회 함수 (야후 파이낸스 API)
async function getStock(name, symbol, isKR = false) {
  try {
    const host = ['query1', 'finance', 'yahoo', 'com'].join('.');
    const path = '/v8/finance/chart/' + symbol + '?interval=1d&range=1d';
    const fullUrl = 'https://' + host + path;

    const res = await axios.get(fullUrl, { headers });
    const resultList = res.data.chart.result;
    const firstItem = resultList.at(0);
    const meta = firstItem.meta;

    const price = meta.regularMarketPrice;
    const prevClose = meta.chartPreviousClose;
    const diff = price - prevClose;
    const rate = ((diff / prevClose) * 100).toFixed(2);

    const isUp = diff > 0;
    const isDown = diff < 0;
    const sign = isUp ? '▲' : (isDown ? '▼' : '-');
    const color = isUp ? '#d60000' : (isDown ? '#0051c7' : '#333');

    if (isKR) {
      const fmtPrice = Math.round(price).toLocaleString('ko-KR') + '원';
      const fmtDiff = Math.abs(Math.round(diff)).toLocaleString('ko-KR') + '원';
      return { name, code: symbol.replace('.KS', ''), price: fmtPrice, change: `${sign} ${fmtDiff} (${rate}%)`, color };
    } else {
      const fmtPrice = '$' + price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      const fmtDiff = '$' + Math.abs(diff).toFixed(2);
      return { name, code: symbol, price: fmtPrice, change: `${sign} ${fmtDiff} (${rate}%)`, color };
    }
  } catch (e) {
    return { name, code: symbol, price: '조회 실패', change: e.message, color: '#333' };
  }
}

// 2. 부동산 키워드 뉴스 조회 함수 (구글 뉴스 RSS)
async function getKeywordNews(keyword) {
  try {
    const host = ['news', 'google', 'com'].join('.');
    const query = encodeURIComponent(keyword);
    const fullUrl = 'https://' + host + '/rss/search?q=' + query + '&hl=ko&gl=KR&ceid=KR:ko';

    const res = await axios.get(fullUrl, { headers });
    const parser = new xml2js.Parser({ explicitArray: false });
    const parsed = await parser.parseStringPromise(res.data);

    let items = parsed.rss.channel.item;
    if (!items) return [];
    if (!Array.isArray(items)) items = [items];

    return items
      .sort((a, b) => new Date(b.pubDate) - new Date(a.pubDate))
      .slice(0, 5)
      .map(item => {
        const dateObj = new Date(item.pubDate);
        const dateStr = `${dateObj.getMonth() + 1}/${dateObj.getDate()} ${String(dateObj.getHours()).padStart(2, '0')}:${String(dateObj.getMinutes()).padStart(2, '0')}`;
        return {
          title: item.title,
          link: item.link,
          date: dateStr
        };
      });
  } catch (e) {
    console.error(keyword, e.message);
    return [];
  }
}

app.get('/', async (req, res) => {
  const [stocks, newsWolgye, newsMimisam] = await Promise.all([
    Promise.all([
      getStock('삼성전자', '005930.KS', true),
      getStock('TSMC', 'TSM', false),
      getStock('테슬라', 'TSLA', false),
      getStock('S&P 500 동일가중 ETF', 'RSP', false)
    ]),
    getKeywordNews('월계시영'),
    getKeywordNews('미미삼')
  ]);

  const stockCardsHtml = stocks.map(s => `
    <div class="card">
      <h2>${s.name} <span class="ticker">${s.code}</span></h2>
      <div class="data" style="color: ${s.color};">${s.price}</div>
      <div class="desc" style="color: ${s.color};">${s.change}</div>
    </div>
  `).join('');

  const makeNewsHtml = (title, newsList) => {
    const listItems = newsList.length > 0
      ? newsList.map(n => `
          <li>
            <a href="${n.link}" target="_blank">${n.title}</a>
            <span class="news-date">${n.date}</span>
          </li>
        `).join('')
      : '<li style="color:#888;">최근 등록된 뉴스가 없습니다.</li>';

    return `
      <div class="news-card">
        <h2>🏢 키워드 뉴스: #${title}</h2>
        <ul class="news-list">${listItems}</ul>
      </div>
    `;
  };

  res.send(`
    <!DOCTYPE html>
    <html lang="ko">
    <head>
      <meta charset="UTF-8">
      <title>나만의 주식 & 부동산 대시보드</title>
      <style>
        body { font-family: 'Malgun Gothic', sans-serif; background-color: #f4f6f9; margin: 0; padding: 30px; }
        h1 { color: #222; margin-bottom: 5px; }
        .sub { color: #666; margin-bottom: 25px; font-size: 14px; }
        .section-title { font-size: 18px; font-weight: bold; color: #333; margin: 30px 0 15px 0; }
        .container { display: flex; gap: 20px; flex-wrap: wrap; }
        
        .card { background: white; border-radius: 12px; padding: 22px; width: 250px; box-shadow: 0 4px 10px rgba(0,0,0,0.06); }
        .card h2 { margin-top: 0; font-size: 17px; color: #222; border-bottom: 1px solid #eee; padding-bottom: 10px; display: flex; justify-content: space-between; align-items: center; }
        .ticker { font-size: 12px; background: #eef2f7; color: #555; padding: 3px 7px; border-radius: 5px; }
        .data { font-size: 26px; font-weight: bold; margin: 15px 0 8px 0; }
        .desc { font-size: 14px; font-weight: bold; }

        .news-card { background: white; border-radius: 12px; padding: 22px; width: 540px; max-width: 100%; box-shadow: 0 4px 10px rgba(0,0,0,0.06); }
        .news-card h2 { margin-top: 0; font-size: 18px; color: #0066cc; border-bottom: 1px solid #eee; padding-bottom: 12px; }
        .news-list { list-style: none; padding: 0; margin: 0; }
        .news-list li { padding: 10px 0; border-bottom: 1px solid #f2f2f2; display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; }
        .news-list li:last-child { border-bottom: none; }
        .news-list a { text-decoration: none; color: #222; font-size: 14px; line-height: 1.4; }
        .news-list a:hover { color: #0066cc; text-decoration: underline; }
        .news-date { font-size: 12px; color: #999; white-space: nowrap; }
      </style>
    </head>
    <body>
      <h1>📊 나만의 실시간 투자 & 부동산 대시보드</h1>
      <div class="sub">새로고침(F5)할 때마다 관심 종목 시세와 '월계시영', '미미삼' 최신 뉴스를 수집합니다.</div>
      
      <div class="section-title">📈 관심 주식 / ETF</div>
      <div class="container">
        ${stockCardsHtml}
      </div>

      <div class="section-title">🏘️ 관심 부동산 최신 뉴스</div>
      <div class="container">
        ${makeNewsHtml('월계시영', newsWolgye)}
        ${makeNewsHtml('미미삼', newsMimisam)}
      </div>
    </body>
    </html>
  `);
});

app.listen(PORT, () => {
  console.log('✅ 주식 & 부동산 대시보드 실행 중! http://localhost:' + PORT);
});