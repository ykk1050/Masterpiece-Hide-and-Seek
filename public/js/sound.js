// 명화 속 숨바꼭질 — 효과음·배경음악
// 아이패드는 사용자가 한 번 누르기 전에는 소리가 나지 않으므로, 첫 터치·키 입력에서 소리를 켠다.
// 소리가 막혀 있거나 불러오지 못해도 게임은 그대로 돌아간다.
const Sound = (() => {
  const FILES = {
    join: 'join.mp3', brush: 'brush.mp3', found: 'found.mp3', miss: 'miss.mp3',
    turn: 'turn.mp3', tick: 'tick.mp3', start: 'start.mp3', end: 'end.mp3', results: 'results.mp3',
  };
  // earshot measure로 맞춘 음량 (붓·결과 발표 원본이 작아서 크게, 차례 넘김은 원본이 커서 작게)
  const VOL = { join: 0.6, brush: 1.0, found: 0.7, miss: 0.75, turn: 0.45, tick: 0.5, start: 0.85, end: 0.6, results: 1.0 };
  const MUSIC_FILE = 'music.mp3';
  const MUSIC_LEVELS = [0.12, 0.25, 0.45]; // 작게 · 보통 · 크게
  const KEY = { muted: 'mhs-sound-muted', music: 'mhs-music-on', level: 'mhs-music-level' };

  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* 저장이 막혀도 괜찮음 */ } },
  };

  let muted = store.get(KEY.muted, '0') === '1';
  let musicOn = store.get(KEY.music, '1') === '1';
  let level = Math.min(2, Math.max(0, Number(store.get(KEY.level, '1')) || 0));
  let wantMusic = false; // 이 화면이 배경음악을 쓰는지 (선생님 화면만)

  const AC = window.AudioContext || window.webkitAudioContext;
  let ctx = null, master = null, musicGain = null;
  const buffers = {};
  const loading = {};
  const lastPlayed = {};
  let unlocked = false;
  let musicSrc = null;

  function ensureCtx() {
    if (ctx || !AC) return ctx;
    try {
      ctx = new AC();
      master = ctx.createGain();
      master.connect(ctx.destination);
      musicGain = ctx.createGain();
      musicGain.gain.value = MUSIC_LEVELS[level];
      musicGain.connect(ctx.destination);
    } catch (e) { ctx = null; }
    return ctx;
  }

  function load(name, file) {
    if (buffers[name] || loading[name] || !ensureCtx()) return loading[name];
    loading[name] = fetch('/sounds/' + file)
      .then((r) => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })
      .then((ab) => new Promise((ok, bad) => ctx.decodeAudioData(ab, ok, bad)))
      .then((buf) => { buffers[name] = buf; return buf; })
      .catch(() => { loading[name] = null; return null; });
    return loading[name];
  }

  function unlock() {
    if (!ensureCtx()) return;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    if (!unlocked) {
      unlocked = true;
      try { // 아이패드용: 아주 짧은 무음 재생
        const b = ctx.createBuffer(1, 1, 22050);
        const s = ctx.createBufferSource();
        s.buffer = b; s.connect(ctx.destination); s.start(0);
      } catch (e) { /* 무시 */ }
      Object.keys(FILES).forEach((n) => load(n, FILES[n]));
      if (wantMusic) startMusic();
    }
  }
  ['pointerdown', 'touchend', 'keydown'].forEach((ev) => document.addEventListener(ev, unlock, { capture: true, passive: true }));

  // opts.gap: 같은 소리를 이 시간(ms) 안에 다시 내지 않음
  function play(name, opts) {
    opts = opts || {};
    if (muted || !unlocked || !ctx) return;
    const now = performance.now();
    if (opts.gap && lastPlayed[name] && now - lastPlayed[name] < opts.gap) return;
    lastPlayed[name] = now;
    const buf = buffers[name];
    if (!buf) { load(name, FILES[name]); return; }
    try {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      if (opts.rate) src.playbackRate.value = opts.rate;
      const g = ctx.createGain();
      g.gain.value = (VOL[name] || 0.7) * (opts.vol || 1);
      src.connect(g); g.connect(master);
      src.start(0);
    } catch (e) { /* 무시 */ }
  }

  /* ---------- 배경음악 (선생님 화면) ---------- */
  function startMusic() {
    if (!wantMusic || !musicOn || !unlocked || !ctx || musicSrc) return;
    const buf = buffers.music;
    if (!buf) { load('music', MUSIC_FILE).then((b) => { if (b) startMusic(); }); return; }
    try {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      // mp3 앞뒤에 붙는 짧은 무음을 건너뛰어 이음매를 줄인다
      src.loopStart = Math.min(0.05, buf.duration / 10);
      src.loopEnd = buf.duration - Math.min(0.05, buf.duration / 10);
      src.connect(musicGain);
      musicGain.gain.cancelScheduledValues(ctx.currentTime);
      musicGain.gain.setValueAtTime(0, ctx.currentTime);
      musicGain.gain.linearRampToValueAtTime(MUSIC_LEVELS[level], ctx.currentTime + 1.5);
      src.start(0);
      musicSrc = src;
    } catch (e) { musicSrc = null; }
  }
  function stopMusic() {
    if (!musicSrc) return;
    const s = musicSrc;
    musicSrc = null;
    try {
      musicGain.gain.cancelScheduledValues(ctx.currentTime);
      musicGain.gain.setValueAtTime(musicGain.gain.value, ctx.currentTime);
      musicGain.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.4);
      s.stop(ctx.currentTime + 0.45);
    } catch (e) { /* 무시 */ }
  }
  // 결과 발표 때처럼 잠깐 음악을 줄였다가 되돌림
  function duck(ms) {
    if (!musicSrc || !ctx) return;
    const v = MUSIC_LEVELS[level], t = ctx.currentTime;
    musicGain.gain.cancelScheduledValues(t);
    musicGain.gain.setValueAtTime(musicGain.gain.value, t);
    musicGain.gain.linearRampToValueAtTime(v * 0.25, t + 0.2);
    musicGain.gain.setValueAtTime(v * 0.25, t + ms / 1000);
    musicGain.gain.linearRampToValueAtTime(v, t + ms / 1000 + 1.2);
  }

  /* ---------- 상단 버튼 ---------- */
  function btn(id, title) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn sound-btn';
    b.id = id;
    b.title = title;
    b.setAttribute('aria-label', title);
    return b;
  }

  function refresh() {
    const s = document.getElementById('sfxBtn');
    if (s) { s.textContent = muted ? '🔇' : '🔊'; s.classList.toggle('off', muted); s.title = muted ? '효과음 켜기' : '효과음 끄기'; }
    const m = document.getElementById('musicBtn');
    if (m) { m.textContent = musicOn ? '🎵 음악 켜짐' : '🎵 음악 꺼짐'; m.classList.toggle('off', !musicOn); m.title = musicOn ? '배경음악 끄기' : '배경음악 켜기'; }
    const v = document.getElementById('musicVolBtn');
    if (v) { v.textContent = '음량 ' + ['작게', '보통', '크게'][level]; v.disabled = !musicOn; }
  }

  // options.music: 배경음악 버튼까지 둘지 (선생님 화면)
  function mountControls(container, options) {
    options = options || {};
    if (!container) return;
    const wrap = document.createElement('span');
    wrap.className = 'sound-ctrl';
    const s = btn('sfxBtn', '효과음 끄기');
    s.onclick = () => {
      muted = !muted;
      store.set(KEY.muted, muted ? '1' : '0');
      if (!muted) { unlock(); play('join', { vol: 0.6 }); }
      refresh();
    };
    wrap.appendChild(s);
    if (options.music) {
      wantMusic = true;
      const m = btn('musicBtn', '배경음악 끄기');
      m.onclick = () => {
        musicOn = !musicOn;
        store.set(KEY.music, musicOn ? '1' : '0');
        if (musicOn) { unlock(); startMusic(); } else stopMusic();
        refresh();
      };
      const v = btn('musicVolBtn', '배경음악 음량');
      v.classList.add('vol');
      v.onclick = () => {
        level = (level + 1) % MUSIC_LEVELS.length;
        store.set(KEY.level, String(level));
        if (ctx && musicSrc) {
          musicGain.gain.cancelScheduledValues(ctx.currentTime);
          musicGain.gain.setValueAtTime(musicGain.gain.value, ctx.currentTime);
          musicGain.gain.linearRampToValueAtTime(MUSIC_LEVELS[level], ctx.currentTime + 0.3);
        }
        refresh();
      };
      wrap.appendChild(m);
      wrap.appendChild(v);
    }
    container.appendChild(wrap);
    refresh();
  }

  // 남은 시간 째깍: 마지막 10초 동안 1초마다 한 번
  let lastTickSec = null;
  function countdown(leftMs) {
    if (leftMs == null || leftMs <= 0 || leftMs > 10000) { lastTickSec = null; return; }
    const sec = Math.ceil(leftMs / 1000);
    if (sec !== lastTickSec) {
      if (lastTickSec !== null) play('tick', { rate: sec <= 3 ? 1.25 : 1 });
      lastTickSec = sec;
    }
  }

  // 선생님 화면을 닫거나 다른 탭으로 가면 음악을 멈춤
  document.addEventListener('visibilitychange', () => {
    if (!ctx) return;
    if (document.hidden) ctx.suspend().catch(() => {});
    else if (unlocked) ctx.resume().catch(() => {});
  });
  window.addEventListener('pagehide', () => { stopMusic(); });

  return { play, mountControls, countdown, duck, unlock };
})();
