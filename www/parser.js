/* OCR로 읽은 텍스트에서 구독 정보(이름, 월 요금, 다음 결제일, 무료체험 여부)를 뽑는다.
   브라우저(window.SubParser)와 Node(require) 양쪽에서 같은 코드를 쓴다. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SubParser = factory();
})(typeof self !== 'undefined' ? self : this, function () {

  // 자주 쓰는 서비스. 공백을 뺀 형태로 비교해서 OCR이 글자 사이에 공백을 넣어도 잡는다.
  var KNOWN = [
    ['넷플릭스', ['넷플릭스', 'netflix']],
    ['유튜브 프리미엄', ['유튜브프리미엄', 'youtubepremium']],
    ['유튜브 뮤직', ['유튜브뮤직', 'youtubemusic']],
    ['디즈니플러스', ['디즈니플러스', '디즈니+', 'disney+', 'disneyplus']],
    ['왓챠', ['왓챠', 'watcha']],
    ['웨이브', ['웨이브', 'wavve']],
    ['티빙', ['티빙', 'tving']],
    ['쿠팡 와우', ['쿠팡와우', '와우멤버십', 'coupangwow']],
    ['스포티파이', ['스포티파이', 'spotify']],
    ['멜론', ['멜론', 'melon']],
    ['지니뮤직', ['지니뮤직', '지니', 'genie']],
    ['플로', ['플로', 'flomusic']],
    ['애플뮤직', ['애플뮤직', 'applemusic']],
    ['노션', ['노션', 'notion']],
    ['ChatGPT', ['chatgpt', 'openai', 'openal', 'gpt-4', 'gpt-40', 'gpt-5']],
    ['Claude', ['claudepro', 'claudemax', 'claude']],
    ['Google One', ['googleone', '구글원']],
    ['iCloud+', ['icloud']],
    ['Microsoft 365', ['microsoft365', 'office365']],
    ['Adobe', ['adobe', '어도비']],
    ['밀리의서재', ['밀리의서재', '밀리의서']],
    ['리디', ['리디셀렉트', '리디']],
    ['네이버 플러스 멤버십', ['네이버플러스', 'naverplus']],
    ['Instagram', ['instagram']],
    ['Discord', ['discord']],
    ['Surfshark', ['surfshark']],
    ['Duolingo', ['duolingo']],
    ['Roblox', ['roblox']],
    ['Canva', ['canva']],
    ['Twitch', ['twitch']],
    ['Tinder', ['tinder']],
    ['NordVPN', ['nordvpn']],
    ['Perplexity', ['perplexity']]
  ];

  var NOT_NAME = [
    /결제|정기|갱신|취소|해지|관리|만료|활성|체험|혜택|프로모션|할인|환불|내역|수단|카드|계정|도움말|설정/,
    /^(구독|구독 ?목록|subscriptions?|payments?( ?(&|and) ?subscriptions?)?)$/i,
    /(billing|renews?|cancel|manage|active|expired|trial|promo|offer|account|payment)/i,
    /^\d+\s*(개|건)/
  ];

  var MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function iso(y, m, d) { return y + '-' + pad(m) + '-' + pad(d); }
  function validMD(m, d) { return m >= 1 && m <= 12 && d >= 1 && d <= 31; }

  // 가격 찾기. 통화 기호나 '원', 천 단위 쉼표가 있어야 가격으로 본다(날짜의 숫자를 가격으로 읽지 않기 위해).
  var PRICE_PATTERNS = [
    /(?:₩|￦|\\|W|KRW|#|¥)\s*(\d{1,3}(?:[,.\s]\d{3})+|\d{3,6})(?!\d)/i,
    /(?<![\d,.])(\d{1,3}(?:[,.\s]\d{3})+|\d{3,6})\s*원/,
    // 통화 기호를 못 읽었어도 '결제 예정' 바로 앞의 숫자는 금액으로 본다.
    /(?<![\d,.])(\d{1,3}(?:,\d{3})+|\d{3,6})\s*(?:에\s*)?결제\s*예정/,
    // 기호 없이 쉼표 숫자만 있는 경우는 결제 문맥이 있을 때만(예: 'Over 4,500 VPN servers'를 거른다).
    /(?<![\d,.])(\d{1,3}(?:,\d{3})+)(?![\d,])/
  ];

  function findPrice(line) {
    for (var i = 0; i < PRICE_PATTERNS.length; i++) {
      var m = PRICE_PATTERNS[i].exec(line);
      if (!m) continue;
      if (i === 3 && !/결제|예정|원|월|month|mo\b/i.test(line)) continue;
      var value = parseInt(m[1].replace(/[,.\s]/g, ''), 10);
      if (!value) continue;
      var after = line.slice(m.index + m[0].length, m.index + m[0].length + 8);
      var yearly = /(\/|\s)?\s*(년|연|year|yr)/i.test(after) && !/(월|달|month|mo)/i.test(after);
      var monthly = value;
      if (yearly) monthly = Math.round(value / 12 / 10) * 10;
      if (monthly < 300 || monthly > 500000) continue;
      return { index: m.index, length: m[0].length, price: monthly, yearly: yearly };
    }
    return null;
  }

  function findDate(text, today) {
    var m = /(20\d{2})\s*[.\-\/년]\s*(\d{1,2})\s*[.\-\/월]\s*(\d{1,2})/.exec(text);
    if (m && validMD(+m[2], +m[3])) return iso(+m[1], +m[2], +m[3]);

    m = /(\d{1,2})\s*월\s*(\d{1,2})\s*일/.exec(text);
    if (m && validMD(+m[1], +m[2])) return inferYear(+m[1], +m[2], today);

    // '월'을 숫자 8이나 B로 잘못 읽은 경우("12월 8일" -> "128 8일"). 결제 문맥이 있을 때만 보정한다.
    if (/결제|종료|갱신/.test(text)) {
      m = /(\d{1,2})\s*[8B]\s*(\d{1,2})\s*일/.exec(text);
      if (m && validMD(+m[1], +m[2])) return inferYear(+m[1], +m[2], today);
    }

    m = /(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+(\d{1,2})(?:\s*,\s*(20\d{2}))?/i.exec(text);
    if (m) {
      var mm = MONTHS[m[1].toLowerCase()], dd = +m[2];
      if (validMD(mm, dd)) return m[3] ? iso(+m[3], mm, dd) : inferYear(mm, dd, today);
    }
    return null;
  }

  // 연도가 없는 날짜는 다음 결제일이므로, 이미 지난 날짜면 내년으로 본다.
  function inferYear(m, d, today) {
    var t = today || new Date();
    var y = t.getFullYear();
    var cand = new Date(y, m - 1, d);
    var base = new Date(t.getFullYear(), t.getMonth(), t.getDate());
    if (cand < base) y += 1;
    return iso(y, m, d);
  }

  function nospace(s) { return s.toLowerCase().replace(/\s+/g, ''); }

  function canonical(name) {
    var n = nospace(name);
    if (!n) return null;
    for (var i = 0; i < KNOWN.length; i++) {
      var keys = KNOWN[i][1];
      for (var k = 0; k < keys.length; k++) {
        if (n.indexOf(keys[k]) !== -1) return KNOWN[i][0];
      }
    }
    return null;
  }

  function cleanName(s) {
    s = s.replace(/[|_~•·●○▪■□◆◇▶►▷›»]/g, ' ');
    var tokens = s.split(/\s+/).filter(Boolean);
    // 맨 앞의 기호만 있는 토큰(앱 아이콘 오인식)은 버린다.
    while (tokens.length && !/[\p{L}\p{N}]/u.test(tokens[0])) tokens.shift();
    // 앱 아이콘이 'OO', '@' 같은 글자로 읽힌 경우
    if (tokens.length >= 2 && /^[OoQ0@©®]{1,3}$/.test(tokens[0])) tokens.shift();
    s = tokens.join(' ');
    s = s.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}+)\]]+$/gu, '').trim();
    return s;
  }

  // 'Spotify: 음악과 팟캐스트', 'Discord - Talk, Play' 처럼 뒤에 붙은 설명은 뗀다.
  function shortName(name) {
    var first = name.split(/\s*[:：]\s*|\s+[-–]\s+/)[0].trim();
    return first.length >= 2 ? first : name;
  }

  function isNameLine(raw) {
    var t = cleanName(raw);
    if (t.length < 2 || t.length > 40) return false;
    if (!/\p{L}/u.test(t)) return false;
    if (canonical(t)) return true;
    for (var i = 0; i < NOT_NAME.length; i++) if (NOT_NAME[i].test(t)) return false;
    if (findPrice(t) || /20\d{2}\s*[.\-\/년]/.test(t)) return false;
    return true;
  }

  // OCR이 금액 숫자 0을 O, 1을 l로 읽은 경우를 고친다(통화 기호 뒤나 '결제 예정' 앞에서만).
  function fixDigits(s) {
    function fx(t) { return t.replace(/[Oo]/g, '0').replace(/[Il|]/g, '1'); }
    s = s.replace(/([₩￦W#\\]\s*)([0-9OoIl|][0-9OoIl|,.]{1,9})/g, function (m, a, b) { return /\d/.test(b) ? a + fx(b) : m; });
    s = s.replace(/(\d[0-9OoIl|,.]{1,9})(\s*(?:원|결제\s*예정))/g, function (m, a, b) { return fx(a) + b; });
    return s;
  }

  var GP_ANCHOR = /다\s*음\s*결\s*[제재]|결\s*[제재]\s*예\s*정/;
  var GP_SKIP = /요금제에\s*포함|포함된\s*항목|^활성$|^만료|^구독$|정기\s*결제|결제\s*및\s*구독/;

  // 구글 플레이 '정기 결제' 목록: '앱 이름 / 상품명 / 다음 결제: 날짜에 금액 결제 예정' 묶음을 하나씩 읽는다.
  // 금액을 못 읽어도 항목은 남겨서(금액 0) 빠지는 서비스가 없게 한다.
  function parseGooglePlay(lines, today) {
    var items = [];
    for (var i = 0; i < lines.length; i++) {
      if (!GP_ANCHOR.test(lines[i])) continue;
      var block = lines[i], used = i;
      // '다음 결제: 날짜에'와 '₩금액 결제 예정'이 두 줄로 갈린 경우 합친다.
      var nx = lines[i + 1];
      if (nx && !/다\s*음\s*결/.test(nx) && (/결\s*[제재]\s*예\s*정/.test(nx) || /^[₩￦W#\\]?\s*[\d,.OoIl]+\s*(원)?$/.test(nx)) && !/결\s*[제재]\s*예\s*정/.test(lines[i])) {
        block += ' ' + nx; used = i + 1;
      }
      var fixed = fixDigits(block);
      var pm = findPrice(fixed);
      var price = pm ? pm.price : 0;
      if (!pm) {
        var noDate = fixed.replace(/20\d{2}\s*[.\-\/년]\s*\d{1,2}\s*[.\-\/월]\s*\d{1,2}\s*[.일]?/g, ' ');
        var bm = /(\d{1,3}(?:[,.]\d{3})+|\d{3,6})/.exec(noDate);
        if (bm) { var v = parseInt(bm[1].replace(/[,.]/g, ''), 10); if (v >= 100 && v <= 500000) price = v; }
      }
      var date = findDate(fixed, today);

      // 이름: 바로 위 두 줄(앱 이름, 상품명) 중 앱 이름을 우선
      var name = null, cands = [];
      for (var j = i - 1; j >= Math.max(0, i - 3); j--) {
        if (GP_ANCHOR.test(lines[j])) break;
        if (GP_SKIP.test(lines[j])) continue;
        cands.unshift(lines[j]);
      }
      cands = cands.slice(-2);
      for (var c = 0; !name && c < cands.length; c++) if (canonical(cands[c])) name = canonical(cands[c]);
      for (c = 0; !name && c < cands.length; c++) if (isNameLine(cands[c])) name = shortName(cleanName(cands[c]));
      if (!name && cands.length) name = shortName(cleanName(cands[0])) || null;
      if (!name) name = '이름 확인 필요';

      items.push({ name: name, price: price, date: date, trial: /무료\s*체험|무료\s*평가|free\s*trial/i.test(block), yearly: !!(pm && pm.yearly) });
      i = used;
    }
    return items;
  }

  function parse(text, today, opts) {
    var lines = String(text || '').split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean);
    var items = [];

    // 구글 플레이 목록이면 전용 규칙을 쓴다.
    if (lines.some(function (l) { return /다\s*음\s*결\s*[제재]/.test(l); }) && lines.some(function (l) { return /결\s*[제재]\s*예\s*정/.test(l); })) {
      var gpItems = parseGooglePlay(lines, today);
      if (gpItems.length) {
        var seenG = {}, outG = [];
        gpItems.forEach(function (it) { var k = nospace(it.name) + '|' + it.price; if (!seenG[k]) { seenG[k] = 1; outG.push(it); } });
        return outG;
      }
    }

    for (var i = 0; i < lines.length; i++) {
      var pm = findPrice(lines[i]);
      if (!pm) continue;

      // 이름: 같은 줄 앞부분, 없으면 위쪽 줄에서 가장 가까운 이름 같은 줄
      var name = null;
      var prefix = lines[i].slice(0, pm.index);
      // 구글 플레이 구독 화면은 '앱 이름 / 상품명 / 다음 결제: ... 결제 예정' 순서라서 두 줄 위가 앱 이름이다.
      if (/다음\s*결제|결제\s*예정/.test(lines[i])) {
        var gp = [i - 2, i - 1];
        for (var g = 0; !name && g < gp.length; g++) {
          var gl = lines[gp[g]];
          if (gp[g] >= 0 && !findPrice(gl) && isNameLine(gl)) name = canonical(gl) || shortName(cleanName(gl));
        }
      }
      if (!name && isNameLine(prefix)) name = canonical(prefix) || cleanName(prefix);
      for (var j = i - 1; !name && j >= Math.max(0, i - 3); j--) {
        if (findPrice(lines[j])) break;
        if (isNameLine(lines[j])) name = canonical(lines[j]) || cleanName(lines[j]);
      }
      if (!name) continue;

      // 날짜와 무료체험 여부: 가격 줄 앞뒤를 함께 본다
      var windowText = lines.slice(Math.max(0, i - 1), Math.min(lines.length, i + 4)).join('\n');
      var after = lines.slice(i, Math.min(lines.length, i + 4)).join('\n');
      var date = findDate(after, today) || findDate(windowText, today);
      var trial = /무료\s*체험|무료\s*평가|free\s*trial/i.test(windowText);

      items.push({ name: name, price: pm.price, date: date, trial: trial, yearly: pm.yearly });
    }

    // 같은 이름+금액은 한 번만
    var seen = {}, out = [];
    items.forEach(function (it) {
      var key = nospace(it.name) + '|' + it.price;
      if (seen[key]) return;
      seen[key] = true;
      out.push(it);
    });
    // 구글 플레이 목록 구성이 아니고, 이름이 사전에 없는 항목뿐이면 서비스 화면 방식을 먼저 쓴다.
    var gpLayout = /다음\s*결제[\s\S]*결제\s*예정/.test(String(text || ''));
    if (!out.length || (!gpLayout && out.every(function (it) { return !canonical(it.name); }))) {
      var svc = parseServiceScreen(text, today, opts);
      if (svc.length) out = svc;
    }
    return out;
  }

  // 구글 플레이 목록이 아니라 서비스 자체의 결제 화면(Claude, 유튜브 프리미엄 등)일 때:
  // 화면 전체에서 서비스 이름, 다음 결제일, 금액을 각각 찾는다.
  function parseServiceScreen(text, today, opts) {
    var rate = (opts && opts.usdRate) || 1400;
    var raw = String(text || '');
    var lines = raw.split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean);
    var flat = nospace(raw);
    if (!flat) return [];

    // 서비스 이름: 사전에 있는 이름 중 화면에 가장 많이 나오는 것
    var best = null, bestCount = 0;
    KNOWN.forEach(function (k) {
      var c = 0;
      k[1].forEach(function (key) {
        var from = 0, at;
        while ((at = flat.indexOf(key, from)) !== -1) { c++; from = at + key.length; }
      });
      if (c > bestCount) { best = k[0]; bestCount = c; }
    });
    // 'Pro 플랜'처럼 서비스 이름 없이 플랜만 보이는 Claude 설정 화면
    if (!best && /(pro|max|ultra)\s*플랜/i.test(raw) && /갱신|renew/i.test(raw)) best = 'Claude';
    if (!best) return [];

    // 다음 결제일: '갱신/다음 결제/renews' 줄과 그 다음 줄을 합쳐서 본다
    var date = null, i;
    var KEY = /갱신|다음\s*(결제|청구)|결제\s*예정|결제일|renews?|next\s*(billing|payment)|다음\s*날짜/i;
    for (i = 0; i < lines.length && !date; i++) {
      if (KEY.test(lines[i])) {
        date = findDate(lines[i] + ' ' + (lines[i + 1] || '') + ' ' + (lines[i + 2] || ''), today);
      }
    }

    // 요금제 선택 화면이면 현재 플랜 가격을 쓴다(화면에 여러 플랜 가격이 같이 있어서).
    var cp = currentPlan(best, raw, (PRICE_DB.usdRate || rate));
    if (cp) return [{ name: cp.name, price: cp.price, date: date, trial: false, yearly: cp.yearly, usd: true, fromService: true, planNote: cp.note }];

    // 금액: 원화 먼저, 없으면 달러를 환율로 바꾼다
    var price = null, usd = false;
    for (i = 0; i < lines.length && price === null; i++) {
      var fp = findPrice(lines[i]);
      if (fp && !/^(over|up to)\b/i.test(lines[i])) price = fp.price;
    }
    if (price === null) {
      for (i = 0; i < lines.length && price === null; i++) {
        var um = /(?:US\s*\$|USD|\$)\s*(\d{1,4}(?:\.\d{1,2})?)/i.exec(lines[i]);
        if (um && +um[1] > 0) { price = Math.round(parseFloat(um[1]) * rate / 10) * 10; usd = true; }
      }
    }
    // 화면에 금액이 없으면 플랜 이름으로 공식 가격표에서 찾는다.
    var plan = null, name = best;
    if (price === null) {
      plan = planPrice(best, raw, rate);
      if (plan) { price = plan.price; usd = true; name = plan.name; }
    }
    if (price === null) return [];

    return [{ name: name, price: price, date: date, trial: /무료\s*체험|free\s*trial/i.test(raw), yearly: !!(plan && plan.yearly), usd: usd, fromService: true, planNote: plan ? plan.note : null }];
  }


  // 금액이 안 보이는 결제 화면용 가격표. 앱이 켜질 때 GitHub의 prices.json을 받아 바꾼다(setPriceDB).
  // 아래는 받지 못했을 때 쓰는 기본값이다. 빠른 추가 화면도 같은 표를 쓴다.
  var PRICE_DB = {
    "updated": "2026-12-09",
    "usdRate": 1400,
    "services": {
      "넷플릭스": {
        "cat": "ott",
        "src": "넷플릭스 한국 요금, 2026년",
        "plans": [
          {
            "tier": "광고형 스탠다드",
            "krw": 7000,
            "match": "광고형|with\\s*ads"
          },
          {
            "tier": "스탠다드",
            "krw": 13500,
            "match": ""
          },
          {
            "tier": "프리미엄",
            "krw": 17000,
            "match": "프리미엄|premium"
          }
        ]
      },
      "유튜브 프리미엄": {
        "cat": "ott",
        "src": "안드로이드·웹 결제 가격, 2026년",
        "plans": [
          {
            "tier": "라이트",
            "krw": 8500,
            "match": "lite|라이트"
          },
          {
            "tier": "",
            "krw": 14900,
            "match": "",
            "note": "아이폰 앱에서 결제했다면 더 비쌀 수 있어요."
          }
        ]
      },
      "디즈니플러스": {
        "cat": "ott",
        "src": "2026년 11월 10일 이후 신규 가입 가격",
        "plans": [
          {
            "tier": "광고형 스탠다드",
            "krw": 7000,
            "match": "광고형|with\\s*ads"
          },
          {
            "tier": "스탠다드",
            "krw": 11500,
            "match": "",
            "note": "11월 10일 전에 가입했다면 9,900원일 수 있어요."
          },
          {
            "tier": "프리미엄",
            "krw": 16500,
            "match": "프리미엄|premium",
            "note": "11월 10일 전에 가입했다면 13,900원일 수 있어요."
          }
        ]
      },
      "티빙": {
        "cat": "ott",
        "src": "티빙 공식 이용권 페이지, 2026년 10월",
        "plans": [
          {
            "tier": "광고형 스탠다드",
            "krw": 5500,
            "match": "광고형"
          },
          {
            "tier": "베이직",
            "krw": 9500,
            "match": "베이직|basic"
          },
          {
            "tier": "스탠다드",
            "krw": 13500,
            "match": ""
          },
          {
            "tier": "프리미엄",
            "krw": 17000,
            "match": "프리미엄|premium"
          }
        ]
      },
      "웨이브": {
        "cat": "ott",
        "src": "웨이브 요금, 2026년",
        "plans": [
          {
            "tier": "광고형 스탠다드",
            "krw": 5500,
            "match": "광고형"
          },
          {
            "tier": "베이직",
            "krw": 7900,
            "match": "베이직|basic"
          },
          {
            "tier": "스탠다드",
            "krw": 10900,
            "match": ""
          },
          {
            "tier": "프리미엄",
            "krw": 13900,
            "match": "프리미엄|premium"
          }
        ]
      },
      "왓챠": {
        "cat": "ott",
        "src": "웹 결제 가격, 2026년",
        "plans": [
          {
            "tier": "베이직",
            "krw": 7900,
            "match": ""
          },
          {
            "tier": "프리미엄",
            "krw": 12900,
            "match": "프리미엄|premium"
          }
        ]
      },
      "스포티파이": {
        "cat": "music",
        "src": "스포티파이 한국 요금(부가세 포함), 2026년",
        "plans": [
          {
            "tier": "학생",
            "krw": 6600,
            "match": "학생|student"
          },
          {
            "tier": "베이직",
            "krw": 8690,
            "match": "베이직|basic"
          },
          {
            "tier": "개인",
            "krw": 11990,
            "match": ""
          },
          {
            "tier": "듀오",
            "krw": 17985,
            "match": "듀오|duo"
          }
        ]
      },
      "멜론": {
        "cat": "music",
        "src": "2026년 8월 보도 기준",
        "plans": [
          {
            "tier": "모바일 스트리밍 클럽",
            "krw": 7590,
            "match": ""
          }
        ]
      },
      "ChatGPT": {
        "cat": "ai",
        "src": "한국 원화 가격, 2026년 10월",
      "srcUsd": "OpenAI 공식 달러 가격",
        "plans": [
          {
            "tier": "Go",
            "key": "Go",
            "krw": 13000,
            "usd": 8,
            "vat": 0.1,
            "match": "\\bgo\\b"
          },
          {
            "tier": "Plus",
            "key": "Plus",
            "krw": 29000,
            "usd": 20,
            "vat": 0.1,
            "match": "plus|플러스"
          },
          {
            "tier": "Pro 100",
            "krw": 159000,
            "usd": 100,
            "vat": 0.1,
            "match": "pro\\s*100"
          },
          {
            "tier": "Pro",
            "key": "Pro",
            "krw": 299000,
            "usd": 200,
            "vat": 0.1,
            "match": "pro",
            "note": "Pro는 단계가 여러 개라 Pro 200 기준으로 넣었어요."
          }
        ]
      },
      "Claude": {
        "cat": "ai",
        "src": "claude.com/pricing, 2026년 12월",
        "plans": [
          {
            "tier": "Pro",
            "key": "Pro",
            "usd": 20,
            "usdYearly": 17,
            "vat": 0.1,
            "match": "pro"
          },
          {
            "tier": "Max 5x",
            "key": "Max",
            "usd": 100,
            "vat": 0.1,
            "match": "max"
          },
          {
            "tier": "Max 20x",
            "usd": 200,
            "vat": 0.1,
            "match": "ultra|max\\s*20|20\\s*x"
          }
        ]
      },
      "Google One": {
        "cat": "cloud",
        "src": "Google One 한국 요금, 2026년 11월",
        "plans": [
          {
            "tier": "Basic 100GB",
            "krw": 2400,
            "match": "100\\s*gb|basic"
          },
          {
            "tier": "AI Plus 2TB",
            "krw": 11900,
            "match": "(?<!\\d)2\\s*tb|ai\\s*plus"
          },
          {
            "tier": "AI Pro 5TB",
            "krw": 29000,
            "match": "5\\s*tb|ai\\s*pro"
          }
        ]
      },
      "iCloud+": {
        "cat": "cloud",
        "src": "Apple 한국 요금, 2026년",
        "plans": [
          {
            "tier": "50GB",
            "krw": 1100,
            "match": "50\\s*gb"
          },
          {
            "tier": "200GB",
            "krw": 4400,
            "match": "200\\s*gb"
          },
          {
            "tier": "2TB",
            "krw": 14000,
            "match": "(?<!\\d)2\\s*tb"
          },
          {
            "tier": "6TB",
            "krw": 44000,
            "match": "6\\s*tb"
          },
          {
            "tier": "12TB",
            "krw": 88000,
            "match": "12\\s*tb"
          }
        ]
      },
      "Roblox": {
        "cat": "game",
        "src": "구글 플레이 결제 화면",
        "plans": [
          {
            "tier": "Roblox Plus",
            "krw": 7500,
            "match": ""
          }
        ]
      },
      "Discord": {
        "cat": "social",
        "src": "구글 플레이 결제 화면",
        "plans": [
          {
            "tier": "Nitro",
            "krw": 9800,
            "match": ""
          }
        ]
      },
      "밀리의서재": {
        "cat": "edu",
        "src": "밀리의서재 요금, 2026년",
        "plans": [
          {
            "tier": "웹 결제",
            "krw": 11900,
            "match": ""
          },
          {
            "tier": "앱스토어 결제",
            "krw": 14900,
            "match": "app\\s*store|앱스토어|아이폰"
          }
        ]
      },
      "쿠팡 와우": {
        "cat": "shopping",
        "src": "쿠팡 와우 월 회비, 2026년 11월",
        "plans": [
          {
            "tier": "",
            "krw": 7890,
            "match": ""
          }
        ]
      },
      "네이버 플러스 멤버십": {
        "cat": "shopping",
        "src": "네이버플러스 멤버십 요금, 2026년",
        "plans": [
          {
            "tier": "",
            "krw": 4900,
            "match": ""
          }
        ]
      },
      "Surfshark": {
        "cat": "vpn",
        "src": "구글 플레이 결제 화면",
        "plans": [
          {
            "tier": "Starter 월간",
            "krw": 12000,
            "match": ""
          }
        ]
      }
    }
  };
  function setPriceDB(db) { if (db && db.services) PRICE_DB = db; }
  function getPriceDB() { return PRICE_DB; }
  function planName(service, pl) { return (service + ' ' + (pl.tier || '')).trim(); }
  function planKrw(pl, preferUsd, yearly, rate) {
    if (pl.krw && !(preferUsd && pl.usd)) return { price: pl.krw, how: pl.krw.toLocaleString('ko-KR') + '원', isUsd: false };
    if (!pl.usd) return null;
    var usd = yearly && pl.usdYearly ? pl.usdYearly : pl.usd;
    var vat = pl.vat || 0;
    return { price: Math.round(usd * (1 + vat) * rate / 100) * 100,
      how: '$' + usd + (vat ? '에 부가세 ' + Math.round(vat * 100) + '%' : '') + ', 1달러 ' + rate.toLocaleString('ko-KR') + '원', isUsd: true };
  }
  function makeResult(service, svc, pl, raw, rate, why) {
    var yearly = /연간|annual|yearly|매년/i.test(raw) && !/월간|monthly/i.test(raw);
    var preferUsd = /USD|\$\s*\d/.test(raw);
    var k = planKrw(pl, preferUsd, yearly, rate);
    if (!k) return null;
    var name = planName(service, pl);
    return { name: name, price: k.price, yearly: yearly,
      note: (why || '화면에 금액이 없어서') + ' ' + name + ' 가격(' + k.how + ', ' + (k.isUsd ? (svc.srcUsd || svc.src) : svc.src) + ')으로 넣었어요.' + (pl.note ? ' ' + pl.note : '') + ' 실제 청구액과 다를 수 있어요.' };
  }
  // 요금제 선택 화면('나의 현재 플랜')에서 지금 쓰는 플랜 찾기: '이용하기/업그레이드' 버튼이 붙은 플랜을 빼고 하나가 남으면 그것이다.
  function currentPlan(service, raw, rate) {
    var svc = PRICE_DB.services && PRICE_DB.services[service];
    if (!svc || !/현재\s*플랜|current\s*plan|나의\s*플랜|사용\s*중인\s*플랜|your\s*plan/i.test(raw)) return null;
    var left = svc.plans.filter(function (pl) {
      if (!pl.key) return false;
      var k = pl.key;
      if (!new RegExp('(^|[^A-Za-z])' + k + '([^A-Za-z]|$)').test(raw)) return false;
      var action = new RegExp(k + '\\s*(으로|로)?\\s*(이용하기|업그레이드|시작하기|구독하기|사용해\\s*보기|변경)|(get|upgrade\\s*to|try|switch\\s*to)\\s*' + k, 'i');
      return !action.test(raw);
    });
    if (left.length !== 1) return null;
    return makeResult(service, svc, left[0], raw, rate, '요금제 화면에서 현재 플랜을 찾아서');
  }
  function planPrice(service, raw, rate) {
    var svc = PRICE_DB.services && PRICE_DB.services[service];
    if (!svc) return null;
    var r = PRICE_DB.usdRate || rate || 1400;
    var cur = currentPlan(service, raw, r);
    if (cur) return cur;
    // 구체적인 조건(긴 match)부터, 같으면 상위 등급(뒤쪽)부터 본다. match가 빈 것은 기본 요금제.
    var order = svc.plans.map(function (pl, i) { return { pl: pl, i: i }; }).sort(function (a, b) {
      var la = a.pl.match ? a.pl.match.length : -1, lb = b.pl.match ? b.pl.match.length : -1;
      return lb - la || b.i - a.i;
    });
    for (var i = 0; i < order.length; i++) {
      var pl = order[i].pl;
      if (pl.match && !new RegExp(pl.match, 'i').test(raw)) continue;
      return makeResult(service, svc, pl, raw, r);
    }
    return null;
  }

  return {
    parse: parse, parseServiceScreen: parseServiceScreen, setPriceDB: setPriceDB, getPriceDB: getPriceDB, planName: planName, findPrice: findPrice, findDate: findDate, canonical: canonical,
    isNameLine: isNameLine, cleanName: cleanName
  };
});
