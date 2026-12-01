const express = require('express');
const axios = require('axios');
const xml2js = require('xml2js');

const app = express();
const PORT = process.env.PORT || 3000;

const headers = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
};

// 1. 주식/ETF 현재가 조회 함수 (야후 파이낸스 API)
async function getStock(name, symbol, isKR = false) {
  try {
    const host = ['query1', 'finance', 'yahoo', 'com'].join('.');
    const path = '/v8/finance/chart/' + encodeURIComponent(symbol) + '?interval=1d&range=1d';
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
      return {
        name,
        symbol,
        code: symbol.replace('.KS', ''),
        isKR,
        price: fmtPrice,
        change: `${sign} ${fmtDiff} (${rate}%)`,
        color
      };
    } else {
      const fmtPrice = '$' + price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      const fmtDiff = '$' + Math.abs(diff).toFixed(2);
      return {
        name,
        symbol,
        code: symbol,
        isKR,
        price: fmtPrice,
        change: `${sign} ${fmtDiff} (${rate}%)`,
        color
      };
    }
  } catch (e) {
    return {
      name,
      symbol,
      code: symbol,
      isKR,
      price: '조회 실패',
      change: e.message,
      color: '#333'
    };
  }
}

// 1-2. 주식 시세차트 데이터 조회 API
app.get('/api/chart/:symbol', async (req, res) => {
  const { symbol } = req.params;
  const allowedRanges = new Set(['1d', '5d', '1mo', '3mo', '1y']);
  const range = allowedRanges.has(req.query.range) ? req.query.range : '1mo';
  const intervalMap = {
    '1d': '15m',
    '5d': '1h',
    '1mo': '1d',
    '3mo': '1d',
    '1y': '1wk'
  };
  const interval = intervalMap[range];

  try {
    const host = ['query1', 'finance', 'yahoo', 'com'].join('.');
    const url = `https://${host}/v8/finance/chart/${encodeURIComponent(symbol)}?interval=${interval}&range=${range}`;
    const response = await axios.get(url, { headers });
    const result = response.data?.chart?.result?.[0];

    if (!result || !result.timestamp) {
      return res.status(404).json({ error: '차트 데이터를 찾을 수 없습니다.' });
    }

    const timestamps = result.timestamp;
    const closes = result.indicators?.quote?.[0]?.close || [];
    const isKR = symbol.endsWith('.KS') || symbol.endsWith('.KQ');

    const points = [];
    for (let i = 0; i < timestamps.length; i++) {
      const val = closes[i];
      if (typeof val === 'number' && !Number.isNaN(val)) {
        const d = new Date(timestamps[i] * 1000);
        const label = range === '1d'
          ? `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
          : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        points.push({
          label,
          value: isKR ? Math.round(val) : Number(val.toFixed(2))
        });
      }
    }

    res.json({
      symbol,
      range,
      currency: isKR ? 'KRW' : 'USD',
      points
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// 2. 키워드 뉴스 조회 함수 (구글 뉴스 RSS)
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

function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

app.get('/', async (req, res) => {
  const [stocks, newsWolgye, newsMimisam, newsPowerSupervisor] = await Promise.all([
    Promise.all([
      getStock('삼성전자', '005930.KS', true),
      getStock('TSMC', 'TSM', false),
      getStock('테슬라', 'TSLA', false),
      getStock('엔비디아', 'NVDA', false),
      getStock('구글', 'GOOGL', false),
      getStock('S&P 500 동일가중 ETF', 'RSP', false)
    ]),
    getKeywordNews('월계시영'),
    getKeywordNews('미미삼'),
    getKeywordNews('전력감독원')
  ]);

  const stockCardsHtml = stocks.map(s => `
    <div class="card clickable-card" onclick="openChartModal('${escapeHtml(s.symbol)}', '${escapeHtml(s.name)}', '${escapeHtml(s.code)}')">
      <h2>${escapeHtml(s.name)} <span class="ticker">${escapeHtml(s.code)}</span></h2>
      <div class="data" style="color: ${s.color};">${escapeHtml(s.price)}</div>
      <div class="desc" style="color: ${s.color};">${escapeHtml(s.change)}</div>
      <div class="card-hint">클릭하여 시세차트 보기 →</div>
    </div>
  `).join('');

  const makeNewsHtml = (icon, sectionLabel, title, newsList) => {
    const listItems = newsList.length > 0
      ? newsList.map(n => `
          <li>
            <a href="${escapeHtml(n.link)}" target="_blank" rel="noopener noreferrer">${escapeHtml(n.title)}</a>
            <span class="news-date">${escapeHtml(n.date)}</span>
          </li>
        `).join('')
      : '<li style="color:#888;">최근 등록된 뉴스가 없습니다.</li>';

    return `
      <div class="news-card">
        <h2>${icon} ${sectionLabel}: #${escapeHtml(title)}</h2>
        <ul class="news-list">${listItems}</ul>
      </div>
    `;
  };

  const makeCommunityCardHtml = (keyword) => {
    const encoded = encodeURIComponent(keyword);
    const hogangUrl = `https://hogangnono.com/search?q=${encoded}`;
    const fmkoreaUrl = `https://www.fmkorea.com/search.php?mid=stock&query=${encoded}`;

    return `
      <div class="community-card">
        <h2>💬 커뮤니티 빠른 조회: #${escapeHtml(keyword)}</h2>
        <p class="community-note">호갱노노·에펨코리아는 외부 자동 수집이 차단되어 있어 직접 검색 링크로 연결됩니다.</p>
        <div class="community-links">
          <a class="comm-btn hogang" href="${hogangUrl}" target="_blank" rel="noopener noreferrer">
            호갱노노 '${escapeHtml(keyword)}' 검색 ↗
          </a>
          <a class="comm-btn fm" href="${fmkoreaUrl}" target="_blank" rel="noopener noreferrer">
            에펨코리아 '${escapeHtml(keyword)}' 검색 ↗
          </a>
        </div>
      </div>
    `;
  };

  res.send(`
    <!DOCTYPE html>
    <html lang="ko">
    <head>
      <meta charset="UTF-8">
      <title>나만의 주식 & 부동산 대시보드</title>
      <script src="https://cdn.jsdelivr.net/npm/chart.js"></script>
      <style>
        body { font-family: 'Malgun Gothic', sans-serif; background-color: #f4f6f9; margin: 0; padding: 30px; }
        h1 { color: #222; margin-bottom: 5px; }
        .sub { color: #666; margin-bottom: 25px; font-size: 14px; }
        .section-title { font-size: 18px; font-weight: bold; color: #333; margin: 30px 0 15px 0; }
        .container { display: flex; gap: 20px; flex-wrap: wrap; }
        
        .card { background: white; border-radius: 12px; padding: 22px; width: 250px; box-shadow: 0 4px 10px rgba(0,0,0,0.06); transition: transform 0.15s ease, box-shadow 0.15s ease; }
        .clickable-card { cursor: pointer; }
        .clickable-card:hover { transform: translateY(-3px); box-shadow: 0 8px 18px rgba(0,0,0,0.1); }
        .card h2 { margin-top: 0; font-size: 17px; color: #222; border-bottom: 1px solid #eee; padding-bottom: 10px; display: flex; justify-content: space-between; align-items: center; }
        .ticker { font-size: 12px; background: #eef2f7; color: #555; padding: 3px 7px; border-radius: 5px; }
        .data { font-size: 26px; font-weight: bold; margin: 15px 0 8px 0; }
        .desc { font-size: 14px; font-weight: bold; }
        .card-hint { margin-top: 12px; font-size: 12px; color: #0066cc; font-weight: bold; }

        .news-card, .community-card { background: white; border-radius: 12px; padding: 22px; width: 540px; max-width: 100%; box-shadow: 0 4px 10px rgba(0,0,0,0.06); }
        .news-card h2 { margin-top: 0; font-size: 18px; color: #0066cc; border-bottom: 1px solid #eee; padding-bottom: 12px; }
        .community-card h2 { margin-top: 0; font-size: 18px; color: #1b7a43; border-bottom: 1px solid #eee; padding-bottom: 12px; }
        .community-note { font-size: 13px; color: #666; margin: 10px 0 14px 0; line-height: 1.4; }
        .community-links { display: flex; gap: 10px; flex-wrap: wrap; }
        .comm-btn { display: inline-block; padding: 9px 14px; border-radius: 8px; text-decoration: none; font-size: 13px; font-weight: bold; }
        .comm-btn.hogang { background: #eef6ff; color: #0051c7; border: 1px solid #c6defd; }
        .comm-btn.fm { background: #eefaf2; color: #156536; border: 1px solid #bfe8cf; }
        .comm-btn:hover { opacity: 0.88; }

        .news-list { list-style: none; padding: 0; margin: 0; }
        .news-list li { padding: 10px 0; border-bottom: 1px solid #f2f2f2; display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; }
        .news-list li:last-child { border-bottom: none; }
        .news-list a { text-decoration: none; color: #222; font-size: 14px; line-height: 1.4; }
        .news-list a:hover { color: #0066cc; text-decoration: underline; }
        .news-date { font-size: 12px; color: #999; white-space: nowrap; }

        /* 시세차트 모달 */
        .modal-backdrop { display: none; position: fixed; inset: 0; background: rgba(0,0,0,0.5); z-index: 1000; justify-content: center; align-items: center; padding: 20px; }
        .modal-backdrop.open { display: flex; }
        .modal-box { background: white; border-radius: 14px; width: 760px; max-width: 100%; padding: 24px; box-shadow: 0 12px 30px rgba(0,0,0,0.2); }
        .modal-header { display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid #eee; padding-bottom: 12px; margin-bottom: 16px; }
        .modal-title { font-size: 19px; font-weight: bold; color: #222; }
        .close-btn { border: none; background: #f0f2f5; color: #333; font-size: 18px; width: 34px; height: 34px; border-radius: 8px; cursor: pointer; }
        .range-bar { display: flex; gap: 8px; margin-bottom: 16px; }
        .range-btn { border: 1px solid #ddd; background: #fff; color: #444; padding: 6px 12px; border-radius: 6px; cursor: pointer; font-size: 13px; }
        .range-btn.active { background: #0066cc; color: #fff; border-color: #0066cc; font-weight: bold; }
        .chart-wrap { position: relative; height: 320px; }
        .chart-status { text-align: center; color: #666; font-size: 14px; padding: 120px 0; }
      </style>
    </head>
    <body>
      <h1>📊 나만의 실시간 투자 & 부동산 대시보드</h1>
      <div class="sub">새로고침(F5)할 때마다 관심 종목 시세와 '월계시영', '미미삼', '전력감독원' 최신 뉴스를 수집합니다. 종목 카드를 누르면 시세차트를 볼 수 있습니다.</div>
      
      <div class="section-title">📈 관심 주식 / ETF</div>
      <div class="container">
        ${stockCardsHtml}
      </div>

      <div class="section-title">🏘️ 관심 부동산 최신 뉴스 & 커뮤니티</div>
      <div class="container">
        ${makeNewsHtml('🏢', '키워드 뉴스', '월계시영', newsWolgye)}
        ${makeCommunityCardHtml('월계시영')}
        ${makeNewsHtml('🏢', '키워드 뉴스', '미미삼', newsMimisam)}
        ${makeCommunityCardHtml('미미삼')}
      </div>

      <div class="section-title">⚡ 관심 주제 최신 뉴스</div>
      <div class="container">
        ${makeNewsHtml('⚡', '관심 주제 뉴스', '전력감독원', newsPowerSupervisor)}
      </div>

      <!-- 시세차트 모달 -->
      <div id="chartModal" class="modal-backdrop" onclick="handleBackdropClick(event)">
        <div class="modal-box">
          <div class="modal-header">
            <div id="modalTitle" class="modal-title">시세차트</div>
            <button class="close-btn" onclick="closeChartModal()">✕</button>
          </div>
          <div class="range-bar">
            <button class="range-btn" data-range="1d" onclick="changeRange('1d')">1일</button>
            <button class="range-btn" data-range="5d" onclick="changeRange('5d')">1주</button>
            <button class="range-btn active" data-range="1mo" onclick="changeRange('1mo')">1달</button>
            <button class="range-btn" data-range="3mo" onclick="changeRange('3mo')">3달</button>
            <button class="range-btn" data-range="1y" onclick="changeRange('1y')">1년</button>
          </div>
          <div class="chart-wrap">
            <div id="chartStatus" class="chart-status">차트 데이터를 불러오는 중...</div>
            <canvas id="stockChartCanvas" style="display:none;"></canvas>
          </div>
        </div>
      </div>

      <script>
        let currentSymbol = null;
        let currentName = '';
        let currentCode = '';
        let currentRange = '1mo';
        let chartInstance = null;

        function openChartModal(symbol, name, code) {
          currentSymbol = symbol;
          currentName = name;
          currentCode = code;
          currentRange = '1mo';
          document.getElementById('modalTitle').textContent = name + ' (' + code + ') 시세차트';
          updateRangeButtons();
          document.getElementById('chartModal').classList.add('open');
          loadChartData();
        }

        function closeChartModal() {
          document.getElementById('chartModal').classList.remove('open');
        }

        function handleBackdropClick(e) {
          if (e.target.id === 'chartModal') {
            closeChartModal();
          }
        }

        function changeRange(range) {
          currentRange = range;
          updateRangeButtons();
          loadChartData();
        }

        function updateRangeButtons() {
          document.querySelectorAll('.range-btn').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.range === currentRange);
          });
        }

        async function loadChartData() {
          const statusEl = document.getElementById('chartStatus');
          const canvasEl = document.getElementById('stockChartCanvas');
          statusEl.style.display = 'block';
          statusEl.textContent = '차트 데이터를 불러오는 중...';
          canvasEl.style.display = 'none';

          try {
            const res = await fetch('/api/chart/' + encodeURIComponent(currentSymbol) + '?range=' + currentRange);
            const data = await res.json();
            if (!res.ok || !data.points || data.points.length === 0) {
              throw new Error(data.error || '데이터가 없습니다.');
            }

            const labels = data.points.map(p => p.label);
            const values = data.points.map(p => p.value);
            const isUp = values[values.length - 1] >= values[0];
            const lineColor = isUp ? '#d60000' : '#0051c7';

            statusEl.style.display = 'none';
            canvasEl.style.display = 'block';

            if (chartInstance) {
              chartInstance.destroy();
            }

            chartInstance = new Chart(canvasEl.getContext('2d'), {
              type: 'line',
              data: {
                labels,
                datasets: [{
                  label: currentName + ' (' + data.currency + ')',
                  data: values,
                  borderColor: lineColor,
                  backgroundColor: isUp ? 'rgba(214, 0, 0, 0.08)' : 'rgba(0, 81, 199, 0.08)',
                  borderWidth: 2,
                  pointRadius: 1.5,
                  fill: true,
                  tension: 0.15
                }]
              },
              options: {
                responsive: true,
                maintainAspectRatio: false,
                interaction: { mode: 'index', intersect: false },
                plugins: { legend: { display: true } },
                scales: {
                  x: { ticks: { maxTicksLimit: 8 } }
                }
              }
            });
          } catch (err) {
            statusEl.textContent = '차트 조회 실패: ' + err.message;
          }
        }

        document.addEventListener('keydown', (e) => {
          if (e.key === 'Escape') closeChartModal();
        });
      </script>
    </body>
    </html>
  `);
});

app.listen(PORT, () => {
  console.log('✅ 주식 & 부동산 대시보드 실행 중! http://localhost:' + PORT);
});
