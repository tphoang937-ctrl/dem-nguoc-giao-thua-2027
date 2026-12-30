(() => {
  'use strict';

  // Mốc cố định theo giờ Việt Nam, không phụ thuộc múi giờ của máy.
  const TARGET = Date.parse('2027-01-01T00:00:00+07:00');
  const CLOSE = TARGET + 10 * 60 * 1000; // trang khép lại lúc 0 giờ 10
  const RESYNC_MS = 5 * 60 * 1000;

  const $ = (id) => document.getElementById(id);
  const body = document.body;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

  /* ---------- Giờ thực ---------- */

  // Mốc neo: giờ chuẩn `epoch` ứng với lúc máy đọc `wall` (đồng hồ) và `perf` (đơn điệu).
  let anchor = { epoch: Date.now(), wall: Date.now(), perf: performance.now() };
  let synced = false;
  let syncing = false;
  let closed = false; // đã khép hẳn: không còn đường quay lại trong lần mở này
  let renderTimer;
  let resyncTimer;

  function now() {
    const byPerf = performance.now() - anchor.perf;
    const byWall = Date.now() - anchor.wall;
    // performance.now() có thể đứng yên khi máy ngủ: lúc đó tin đồng hồ máy rồi đồng bộ lại.
    return anchor.epoch + (byWall - byPerf > 2000 ? byWall : byPerf);
  }

  async function sample() {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 5000);
    try {
      const t0 = performance.now();
      const res = await fetch(`${location.pathname}?t=${Date.now()}-${Math.random()}`, {
        method: 'HEAD',
        cache: 'no-store',
        signal: abort.signal,
      });
      const t1 = performance.now();
      const date = Date.parse(res.headers.get('date'));
      if (!res.ok || Number.isNaN(date)) return null;
      // Header Date bị cắt tới giây, và được tạo đâu đó giữa lúc gửi và lúc nhận.
      // Vậy (giờ máy chủ - performance.now()) nằm trong khoảng [lo, hi].
      return { lo: date - t1, hi: date + 1000 - t0 };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  // Lấy vài mẫu rồi giao các khoảng lại để chính xác hơn một giây.
  async function sync(onFirst) {
    if (syncing || closed) return;
    syncing = true;
    let range = null;
    for (let i = 0; i < 4; i++) {
      const s = await sample();
      if (!s || closed) break;
      const lo = range ? Math.max(range.lo, s.lo) : s.lo;
      const hi = range ? Math.min(range.hi, s.hi) : s.hi;
      range = lo <= hi ? { lo, hi } : s;
      const perf = performance.now();
      anchor = { epoch: (range.lo + range.hi) / 2 + perf, wall: Date.now(), perf };
      synced = true;
      if (onFirst) { onFirst(); onFirst = null; }
      await new Promise((r) => setTimeout(r, 270));
    }
    syncing = false;
    $('sync').textContent = synced
      ? 'Giờ đã đồng bộ với máy chủ'
      : 'Không lấy được giờ máy chủ, đang dùng giờ của máy';
    if (onFirst) onFirst();
  }

  /* ---------- Âm thanh (Web Audio) ---------- */

  let audio = null;
  let soundOn = false;
  let noise = null;

  function tone(freq, duration, volume, type = 'sine') {
    if (!soundOn || audio.state !== 'running') return;
    const t = audio.currentTime;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(volume, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + duration);
    osc.connect(gain).connect(audio.destination);
    osc.start(t);
    osc.stop(t + duration);
  }

  function burstNoise(freq, duration, volume, delay = 0, type = 'lowpass') {
    if (!soundOn || audio.state !== 'running') return;
    const t = audio.currentTime + delay;
    const src = audio.createBufferSource();
    const filter = audio.createBiquadFilter();
    const gain = audio.createGain();
    src.buffer = noise;
    filter.type = type;
    filter.frequency.value = freq;
    gain.gain.setValueAtTime(volume, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + duration);
    src.connect(filter).connect(gain).connect(audio.destination);
    src.start(t, Math.random());
    src.stop(t + duration);
  }

  const tick = (sec) => tone(sec <= 3 ? 1320 : 880, 0.09, 0.25, 'square');

  function boom() {
    burstNoise(300 + Math.random() * 500, 0.9, 0.5);
    for (let i = 0; i < 5; i++) {
      burstNoise(3500, 0.05, 0.12, 0.2 + Math.random() * 0.6, 'highpass');
    }
  }

  // Biểu tượng loa bật/tắt do CSS đổi theo aria-pressed.
  $('sound').addEventListener('click', () => {
    if (body.dataset.state === 'closed') return;
    soundOn = !soundOn;
    if (soundOn && !audio) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) { soundOn = false; return; }
      audio = new Ctx();
      noise = audio.createBuffer(1, audio.sampleRate * 2, audio.sampleRate);
      const data = noise.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    $('sound').setAttribute('aria-pressed', String(soundOn));
    if (soundOn) audio.resume().then(() => tone(880, 0.15, 0.2));
  });

  /* ---------- Bầu trời và thành phố ---------- */

  function drawStars() {
    const c = $('stars');
    const g = c.getContext('2d');
    const w = c.width = innerWidth;
    const h = c.height = innerHeight;
    const count = Math.min(260, Math.round((w * h) / 4500));
    for (let i = 0; i < count; i++) {
      g.globalAlpha = 0.25 + Math.random() * 0.75;
      g.fillStyle = Math.random() < 0.15 ? '#ffe6b0' : '#ffffff';
      g.beginPath();
      g.arc(Math.random() * w, Math.random() * h * 0.82, Math.random() * 1.3 + 0.2, 0, Math.PI * 2);
      g.fill();
    }
  }

  function drawCity() {
    const svg = $('city');
    const width = 1200;
    const height = 260;
    let seed = 2027;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    let out = '';
    for (const [fill, min, max, lit] of [['#1b1b4a', 90, 230, 0.12], ['#0a0c24', 40, 160, 0.28]]) {
      for (let x = 0; x < width;) {
        const w = 40 + Math.floor(rnd() * 55);
        const h = min + Math.floor(rnd() * (max - min));
        out += `<rect x="${x}" y="${height - h}" width="${w}" height="${h}" fill="${fill}"/>`;
        for (let wy = height - h + 10; wy < height - 8; wy += 18) {
          for (let wx = x + 8; wx < x + w - 10; wx += 14) {
            if (rnd() < lit) out += `<rect x="${wx}" y="${wy}" width="5" height="8" fill="#ffd978" opacity="${(0.4 + rnd() * 0.5).toFixed(2)}"/>`;
          }
        }
        x += w + 2;
      }
    }
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    svg.innerHTML = out;
  }

  /* ---------- Pháo hoa ---------- */

  const fw = (() => {
    const canvas = $('fireworks');
    const g = canvas.getContext('2d');
    const small = () => innerWidth < 700 || (navigator.hardwareConcurrency || 8) <= 4;
    let rockets = [];
    let sparks = [];
    let running = false;
    let frame = 0;
    let last = 0;
    let nextLaunch = 0;

    function resize() {
      const dpr = Math.min(devicePixelRatio || 1, small() ? 1.5 : 2);
      canvas.width = innerWidth * dpr;
      canvas.height = innerHeight * dpr;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function explode(x, y, hue, count) {
      const limit = small() ? 350 : 800;
      const n = Math.min(count, limit - sparks.length);
      const power = Math.min(innerWidth, innerHeight) * (0.22 + Math.random() * 0.2);
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const v = power * (0.35 + Math.random() * 0.65);
        sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, fade: 0.45 + Math.random() * 0.4, hue: hue + Math.random() * 30 });
      }
    }

    function launch() {
      const x = innerWidth * (0.08 + Math.random() * 0.84);
      const top = innerHeight * (0.08 + Math.random() * 0.45);
      const flight = 0.7 + Math.random() * 0.5;
      rockets.push({ x, y: innerHeight, vy: (top - innerHeight) / flight, top, hue: Math.random() * 360 });
    }

    function loop(t) {
      frame = requestAnimationFrame(loop);
      const dt = Math.min((t - last) / 1000 || 0, 0.05);
      last = t;

      // Làm mờ dần khung trước để tạo đuôi sáng mà vẫn thấy bầu trời.
      g.globalCompositeOperation = 'destination-out';
      g.fillStyle = `rgba(0,0,0,${Math.min(1, dt * 9)})`;
      g.fillRect(0, 0, innerWidth, innerHeight);
      g.globalCompositeOperation = 'lighter';

      nextLaunch -= dt;
      if (nextLaunch <= 0) {
        launch();
        if (!small() && Math.random() < 0.4) launch();
        nextLaunch = 0.3 + Math.random() * 0.55;
      }

      rockets = rockets.filter((r) => {
        r.y += r.vy * dt;
        g.fillStyle = `hsl(${r.hue},100%,80%)`;
        g.fillRect(r.x - 1.5, r.y, 3, 7);
        if (r.y > r.top) return true;
        explode(r.x, r.y, r.hue, small() ? 70 : 120);
        boom();
        return false;
      });

      sparks = sparks.filter((p) => {
        p.life -= p.fade * dt;
        if (p.life <= 0) return false;
        p.vx *= 1 - 1.4 * dt;
        p.vy = p.vy * (1 - 1.4 * dt) + 90 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        g.fillStyle = `hsla(${p.hue},100%,65%,${p.life})`;
        g.beginPath();
        g.arc(p.x, p.y, 2.2, 0, Math.PI * 2);
        g.fill();
        return true;
      });
    }

    // Chế độ giảm chuyển động: chỉ vẽ một bức pháo hoa đứng yên.
    function still() {
      g.clearRect(0, 0, innerWidth, innerHeight);
      const spots = [[0.18, 0.2, 45], [0.8, 0.3, 320], [0.5, 0.11, 190], [0.12, 0.62, 110], [0.88, 0.66, 20]];
      for (const [fx, fy, hue] of spots) {
        const r = Math.min(innerWidth, innerHeight) * 0.14;
        g.fillStyle = `hsl(${hue},100%,68%)`;
        for (let i = 0; i < 48; i++) {
          const a = (i / 48) * Math.PI * 2;
          const d = r * (i % 2 ? 1 : 0.62);
          g.beginPath();
          g.arc(innerWidth * fx + Math.cos(a) * d, innerHeight * fy + Math.sin(a) * d, 2, 0, Math.PI * 2);
          g.fill();
        }
      }
    }

    function halt() {
      cancelAnimationFrame(frame);
      frame = 0;
    }

    function update() {
      halt();
      if (!running || document.hidden) return;
      if (reducedMotion.matches) { still(); return; }
      last = performance.now();
      frame = requestAnimationFrame(loop);
    }

    function start() {
      if (running) return;
      running = true;
      resize();
      nextLaunch = 0;
      if (!reducedMotion.matches) {
        const count = small() ? 60 : 110;
        for (const fx of [0.22, 0.5, 0.78]) explode(innerWidth * fx, innerHeight * 0.25, Math.random() * 360, count);
      }
      boom();
      update();
    }

    function stop() {
      if (!running) return;
      running = false;
      halt();
      rockets = [];
      sparks = [];
      g.clearRect(0, 0, innerWidth, innerHeight);
    }

    addEventListener('resize', () => { if (running) { resize(); update(); } });
    reducedMotion.addEventListener('change', () => { g.clearRect(0, 0, innerWidth, innerHeight); update(); });

    return { start, stop, update };
  })();

  /* ---------- Lời chúc ---------- */

  // Mỗi câu có mã cố định (thứ được lưu trên máy người xem): sửa hay đổi thứ tự câu thì giữ nguyên mã.
  const WISHES = {
    w01: 'Chúc bạn năm mới bình an, sức khỏe dồi dào và lúc nào cũng có chuyện vui để kể.',
    w02: 'Năm 2027, mong mọi điều bạn đang chờ đều đến đúng lúc.',
    w03: 'Chúc bạn ngủ ngon, ăn ngon và bớt lo nghĩ hơn năm cũ.',
    w04: 'Mong năm nay bạn làm được việc mình thích và được trả công xứng đáng.',
    w05: 'Chúc cả nhà bạn mạnh khỏe, quây quần, bữa cơm nào cũng rộn tiếng cười.',
    w06: 'Chúc bạn thi đâu đậu đó, học gì cũng vào.',
    w07: 'Năm mới, chúc ví bạn dày lên còn muộn phiền thì mỏng đi.',
    w08: 'Mong bạn gặp được những người tử tế, và được đối xử dịu dàng.',
    w09: 'Chúc bạn đủ can đảm để bắt đầu điều còn đang chần chừ.',
    w10: 'Chúc công việc hanh thông, đồng nghiệp dễ thương, hạn chót dễ thở.',
    w11: 'Mong những chuyện không vui ở lại hết trong năm cũ.',
    w12: 'Chúc bạn đi nhiều nơi mới, ăn nhiều món ngon và về nhà an toàn.',
    w13: 'Năm 2027, chúc bạn thương mình nhiều hơn một chút.',
    w14: 'Chúc tình cảm của bạn ấm áp, người bạn thương cũng thương bạn thật nhiều.',
    w15: 'Mong mỗi sáng thức dậy bạn đều thấy có điều đáng để mong chờ.',
    w16: 'Chúc bạn vạn sự như ý, nếu chưa như ý thì cũng nhẹ lòng.',
    w17: 'Chúc những kế hoạch dang dở của bạn năm nay về đích.',
    w18: 'Mong bạn luôn có người để gọi khi vui và chỗ để về khi mệt.',
    w19: 'Chúc bạn một năm rực rỡ như màn pháo hoa đêm nay.',
    w20: 'Chúc mừng năm mới! Mong may mắn gõ cửa nhà bạn thật sớm.',
    w21: 'Chúc bạn khỏe để làm, vui để sống và rảnh để yêu thương.',
  };
  // Mỗi người một lời chúc, lưu trên máy của họ. Đổi khóa này thì ai cũng được chọn lại.
  const WISH_KEY = 'giaothua2027-loi-chuc-that';
  let myWish = null; // dùng khi localStorage bị chặn: giữ một câu suốt lần mở trang

  // Luôn đọc lại bộ nhớ trước, để các tab đang mở dùng chung một câu.
  function savedWish() {
    try {
      const id = localStorage.getItem(WISH_KEY);
      if (Object.hasOwn(WISHES, id)) myWish = id;
    } catch { /* bị chặn */ }
    return myWish;
  }

  function claimWish() {
    if (now() >= CLOSE || savedWish()) return;
    const ids = Object.keys(WISHES);
    myWish = ids[Math.floor(Math.random() * ids.length)];
    try { localStorage.setItem(WISH_KEY, myWish); } catch { /* bị chặn hoặc đầy */ }
  }

  function showWish() {
    const id = body.dataset.state === 'party' ? savedWish() : null;
    $('wish').textContent = id ? WISHES[id] : '';
    $('wish-button').hidden = Boolean(id);
    body.classList.toggle('has-wish', Boolean(id));
  }

  // Chạm ở đâu cũng được, trừ thanh nút phía trên. Bàn phím dùng nút lời chúc.
  document.addEventListener('click', (e) => {
    if (body.dataset.state !== 'party' || e.target.closest('#controls')) return;
    claimWish();
    showWish();
  });

  // Tab khác vừa lưu câu: hiện đúng câu đó.
  addEventListener('storage', showWish);

  /* ---------- Màn hình ---------- */

  let shownSecond = null;

  const pad = (n) => String(n).padStart(2, '0');

  let lastRender = 0;
  let confirming = false;

  // Xác nhận lại với máy chủ rồi mới khép hẳn, vì việc xóa câu chúc không hoàn tác được
  // (đồng hồ máy bị chỉnh nhảy tới cũng làm now() nhảy theo).
  async function shutDown() {
    if (closed || confirming) return;
    confirming = true;
    const s = await sample();
    confirming = false;
    if (s) {
      const perf = performance.now();
      const server = (s.lo + s.hi) / 2 + perf;
      if (Math.abs(server - now()) > 2000) anchor = { epoch: server, wall: Date.now(), perf };
    }
    if (now() < CLOSE) { render(); return; }

    closed = true;
    clearInterval(renderTimer);
    clearInterval(resyncTimer);
    if (audio) audio.close();
    audio = null;
    myWish = null;
    $('wish').textContent = '';
    // Chỉ xóa khóa của trang này: tên miền github.io còn dùng chung với trang khác.
    for (const key of [WISH_KEY, 'giaothua2027-loi-chuc']) {
      try { localStorage.removeItem(key); } catch { /* bị chặn */ }
    }
  }

  // Màn khép lại. Chỉ chuyển mượt khi người xem đang nhìn đúng lúc 0 giờ 10;
  // mở trang hay quay lại tab sau mốc thì hiện thẳng.
  function showClosed(watching) {
    body.classList.toggle('smooth', watching);
    body.dataset.state = 'closed';
    document.title = 'Trang đã khép lại';
    soundOn = false;
    $('sound').setAttribute('aria-pressed', 'false');
    if (audio) audio.suspend();
    const stopFireworks = () => { if (body.dataset.state === 'closed') fw.stop(); };
    if (watching) setTimeout(stopFireworks, 1200);
    else stopFireworks();
  }

  function render() {
    if (closed) return;
    const watching = !document.hidden && Date.now() - lastRender < 1500;
    lastRender = Date.now();
    const left = TARGET - now();
    const secs = Math.max(0, Math.ceil(left / 1000));
    const state = now() >= CLOSE ? 'closed' : left <= 0 ? 'party' : secs <= 10 ? 'final' : 'countdown';
    const previous = body.dataset.state;

    if (state === 'closed') {
      if (previous !== 'closed') showClosed(watching && previous !== 'loading');
      // Chưa từng lấy được giờ máy chủ thì chỉ che đi, chưa xóa gì.
      if (synced) shutDown();
      return;
    }

    if (state !== previous) {
      body.dataset.state = state;
      shownSecond = null;
      if (state === 'party') {
        document.title = 'Chúc mừng năm mới 2027';
        fw.start();
      } else {
        fw.stop();
      }
      showWish();
    }

    if (state === 'party' || secs === shownSecond) return;
    shownSecond = secs;

    if (state === 'final') {
      const big = $('big');
      big.textContent = secs;
      big.classList.remove('pop');
      void big.offsetWidth; // chạy lại hiệu ứng
      big.classList.add('pop');
      tick(secs);
      document.title = `${secs}…`;
    } else {
      const d = Math.floor(secs / 86400);
      const h = Math.floor(secs / 3600) % 24;
      const m = Math.floor(secs / 60) % 60;
      $('d').textContent = pad(d);
      $('h').textContent = pad(h);
      $('m').textContent = pad(m);
      $('s').textContent = pad(secs % 60);
      document.title = `${d ? `${d} ngày ` : ''}${pad(h)}:${pad(m)}:${pad(secs % 60)} · Giao thừa 2027`;
    }
  }

  /* ---------- Khởi động ---------- */

  drawStars();
  drawCity();

  let resizeTimer;
  let lastWidth = innerWidth;
  addEventListener('resize', () => {
    // Thanh địa chỉ trên điện thoại co giãn chiều cao liên tục: chỉ vẽ lại sao khi đổi bề ngang.
    if (innerWidth === lastWidth) return;
    lastWidth = innerWidth;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(drawStars, 200);
  });

  let started = false;
  function start() {
    if (started) return;
    started = true;
    render();
    renderTimer = setInterval(render, 100);
  }

  // Chờ giờ máy chủ để máy sai giờ không thấy nhầm màn hình. Mỗi yêu cầu tự hủy sau 5 giây,
  // nên mốc dự phòng đặt dài hơn thế.
  sync(start);
  setTimeout(start, 5500);

  resyncTimer = setInterval(sync, RESYNC_MS);
  addEventListener('pageshow', () => { if (started) render(); });
  addEventListener('online', () => sync());
  document.addEventListener('visibilitychange', () => {
    fw.update();
    if (document.hidden) {
      if (audio) audio.suspend();
      return;
    }
    if (soundOn) audio.resume();
    sync();
    if (started) render();
  });
})();
