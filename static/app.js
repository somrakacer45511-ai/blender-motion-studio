const IS_STATIC_HOST = location.hostname.endsWith("github.io") || location.protocol === "file:";

const state = {
  films: [],
  filmsSignature: "",
  currentFilm: null,
  filmData: null,
  selectedScenePath: null,
  activeJobId: null,
  jobPollTimer: null,
  showcaseLoaded: false,
  web3dLoaded: false,
  cloudMode: IS_STATIC_HOST,
  staticCloud: IS_STATIC_HOST,
  initialRouted: false,
  serverWasDown: false,
};

function _readLocalFilms() {
  try {
    return JSON.parse(localStorage.getItem("bms_local_films") || "{}");
  } catch {
    return {};
  }
}

function _writeLocalFilms(map) {
  try {
    localStorage.setItem("bms_local_films", JSON.stringify(map));
  } catch {}
}

async function staticFallbackApi(url, opts = {}) {
  const method = (opts.method || "GET").toUpperCase();
  const cleanUrl = url.split("?")[0];
  const fetchStaticJson = async (rel) => {
    const r = await fetch(rel);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json();
  };

  if (cleanUrl === "/api/health") return fetchStaticJson("api-static/health.json");
  if (cleanUrl.startsWith("/api/doctor")) return fetchStaticJson("api-static/doctor.json");
  if (cleanUrl === "/api/memory") return fetchStaticJson("api-static/memory.json");
  if (cleanUrl === "/api/showcase") return fetchStaticJson("api-static/showcase.json");

  if (cleanUrl === "/api/films" && method === "GET") {
    const base = await fetchStaticJson("api-static/films.json");
    const localMap = _readLocalFilms();
    const extra = Object.values(localMap).map((f) => ({
      name: f.name,
      path: `localStorage/${f.name}`,
      mtime: f.mtime || Math.floor(Date.now() / 1000),
      cut: f.cut_json || null,
      stills_count: 0,
      has_sound: false,
      outputs: [],
    }));
    const merged = [...extra, ...(base.films || []).filter((b) => !localMap[b.name])];
    return { films: merged, films_root: "Browser Workspace (Cloud)" };
  }

  if (cleanUrl === "/api/films" && method === "POST") {
    const body = JSON.parse(opts.body || "{}");
    const name = (body.name || "").trim();
    if (!/^[\w.-]+$/.test(name)) throw new Error("ตั้งชื่อเป็นภาษาอังกฤษ ตัวเลข - หรือ _ เท่านั้น");
    const localMap = _readLocalFilms();
    if (localMap[name]) throw new Error(`มีโปรเจกต์ '${name}' อยู่แล้ว`);
    localMap[name] = {
      name,
      path: `localStorage/${name}`,
      mtime: Math.floor(Date.now() / 1000),
      truth_md: `# ${name}\n\n- **One-sentence idea:** ${body.idea || "Brand story in 3D"}\n- **Target shape:** ${body.size || "1920x1080"}, ~${body.duration_note || "30s"}\n- **Language:** ${body.language || "Thai"}\n`,
      brand_md: "# Brand Palette & Fonts\n\n- Primary: #0c0d14\n- Accent: #f59e0b\n",
      notes_md: `# Production Notes: ${name}\n\n- **Prompt:** ${body.idea || ""}\n`,
      cut_py: `fps(24)\nsize('${body.size || "1920x1080"}')\nshot('open', seconds=5.0)\n`,
      score_py: "# Sound script\n",
      target_res: body.size || "1920x1080",
      cut_json: { fps: 24, size: body.size || "1920x1080", frames: 120, shots: [{ name: "open", start: 1, end: 120, seconds: 5.0 }] },
      timing_json: null,
      scenes: [{ name: "open.py", path: "scenes/open.py", content: "# Blender 5.0+ scene module\nimport bpy\n" }],
      stills: [],
      outputs: [],
      sound_url: null,
      sound_info: null,
    };
    _writeLocalFilms(localMap);
    return { ok: true, name };
  }

  const mFilm = cleanUrl.match(/^\/api\/films\/([^/]+)$/);
  if (mFilm && method === "GET") {
    const name = decodeURIComponent(mFilm[1]);
    const localMap = _readLocalFilms();
    if (localMap[name]) return localMap[name];
    return fetchStaticJson(`api-static/film-${encodeURIComponent(name)}.json`);
  }

  const mPrompt = cleanUrl.match(/^\/api\/films\/([^/]+)\/prompt$/);
  if (mPrompt) {
    const name = decodeURIComponent(mPrompt[1]);
    const film = await staticFallbackApi(`/api/films/${encodeURIComponent(name)}`);
    const prompt = `ใช้สกิล blender-motion-graphics เพื่อสร้างภาพยนตร์ 3D สำหรับโปรเจกต์ "${name}"\n\n${film.truth_md || ""}\n${film.notes_md || ""}`.trim();
    return { prompt };
  }

  const mFile = cleanUrl.match(/^\/api\/films\/([^/]+)\/file$/);
  if (mFile && method === "POST") {
    const name = decodeURIComponent(mFile[1]);
    const body = JSON.parse(opts.body || "{}");
    const localMap = _readLocalFilms();
    let film = localMap[name];
    if (!film) {
      film = await staticFallbackApi(`/api/films/${encodeURIComponent(name)}`);
    }
    if (body.path === "truth.md") film.truth_md = body.content;
    else if (body.path === "brand.md") film.brand_md = body.content;
    else if (body.path === "notes.md") film.notes_md = body.content;
    else if (body.path === "cut.py") film.cut_py = body.content;
    else if (body.path === "sound/score.py") film.score_py = body.content;
    else if (body.path?.startsWith("scenes/")) {
      const sc = (film.scenes || []).find((s) => s.path === body.path);
      if (sc) sc.content = body.content;
    }
    film.mtime = Math.floor(Date.now() / 1000);
    localMap[name] = film;
    _writeLocalFilms(localMap);
    return { ok: true };
  }

  const mScene = cleanUrl.match(/^\/api\/films\/([^/]+)\/scenes$/);
  if (mScene && method === "POST") {
    const name = decodeURIComponent(mScene[1]);
    const body = JSON.parse(opts.body || "{}");
    const shot = (body.shot || "shot").replace(/[^\w-]/g, "");
    const localMap = _readLocalFilms();
    const film = localMap[name] || (await staticFallbackApi(`/api/films/${encodeURIComponent(name)}`));
    const p = `scenes/${shot}.py`;
    film.scenes = film.scenes || [];
    if (!film.scenes.some((s) => s.path === p)) {
      film.scenes.push({ name: `${shot}.py`, path: p, content: `# Scene: ${shot}\nimport bpy\n` });
    }
    localMap[name] = film;
    _writeLocalFilms(localMap);
    return { ok: true, path: p };
  }

  throw new Error("โหมด Cloud Web 3D: ใช้เมนู '⚡ สร้างคลิป 3D ทันที' เพื่อเรนเดอร์และดาวน์โหลดวิดีโอบนเบราว์เซอร์ (Blender Cycles/EEVEE ต้องรันบนเครื่องของคุณ)");
}

async function ensureWeb3D() {
  if (state.web3dLoaded) return;
  if (typeof window.initWeb3DStudio === "function") {
    window.initWeb3DStudio();
    state.web3dLoaded = true;
    return;
  }
  const mod = await import("static/web3d.js");
  const initFn = mod.initWeb3DStudio || window.initWeb3DStudio;
  if (typeof initFn === "function") {
    initFn();
    state.web3dLoaded = true;
  }
}

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

function toast(msg) {
  const el = $("#toast");
  el.textContent = msg;
  el.classList.remove("hidden");
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.add("hidden"), 2800);
}

async function api(url, opts = {}) {
  if (state.staticCloud) {
    return staticFallbackApi(url, opts);
  }
  const res = await fetch(url, {
    headers: { "Content-Type": "application/json" },
    ...opts,
  });
  if (res.status === 404 || res.status === 405) {
    const ct = res.headers.get("content-type") || "";
    if (!ct.includes("application/json")) {
      state.staticCloud = true;
      state.cloudMode = true;
      return staticFallbackApi(url, opts);
    }
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.detail || `HTTP ${res.status}`);
  return data;
}

function showView(viewId) {
  $$(".view").forEach((v) => v.classList.add("hidden"));
  $(`#${viewId}`).classList.remove("hidden");
  $$(".nav-btn").forEach((b) => b.classList.toggle("active", `view-${b.dataset.view}` === viewId));
  if (viewId !== "view-film") {
    $$(".film-item").forEach((i) => i.classList.remove("active"));
  }
}

async function checkHeartbeat() {
  const hb = $("#server-heartbeat");
  try {
    const h = await api("/api/health");
    if (state.serverWasDown) {
      state.serverWasDown = false;
      toast("เซิร์ฟเวอร์กลับมาทำงานแล้ว");
      loadFilms(state.currentFilm);
    }
    hb.textContent = h.cloud_mode
      ? `Cloud Studio ปกติ · Web 3D พร้อมใช้งาน`
      : `เซิร์ฟเวอร์ปกติ (PID ${h.pid} · งานที่รัน ${h.active_jobs})`;
    hb.style.color = "#86efac";
  } catch (e) {
    state.serverWasDown = true;
    hb.textContent = "⚠ เซิร์ฟเวอร์หยุดตอบสนอง กำลังรอเชื่อมต่อใหม่...";
    hb.style.color = "#fca5a5";
  }
}

async function loadDoctor(verify = false) {
  const pill = $("#health-pill");
  const tbl = $("#doctor-table");
  if (verify) {
    tbl.innerHTML = `<div class="status-box running">กำลังทดสอบเรนเดอร์ 1 เฟรมด้วย Blender และตรวจเสียงด้วย FFprobe...</div>`;
  }
  try {
    const data = await api(`/api/doctor${verify ? "?verify=1" : ""}`);
    state.cloudMode = Boolean(data.cloud_mode || data.has_blender === false);
    pill.textContent = state.cloudMode
      ? "☁ Cloud Web 3D พร้อมใช้งาน"
      : data.ready
      ? data.verified_mode
        ? "✓ ทดสอบเรนเดอร์ & FFprobe ผ่านจริง"
        : "✓ พบ Blender 5.0 · FFmpeg · Chrome"
      : "⚠ มีบางส่วนยังไม่พร้อม (ดูที่ Doctor)";
    pill.className = `health-pill ${data.ready ? "ok" : "warn"}`;

    if (data.recommended_engine) {
      $("#still-engine").value = data.recommended_engine;
      $("#render-engine").value = data.recommended_engine;
    }
    if (data.checks) {
      tbl.innerHTML = data.checks
        .map((c) => {
          const foundTxt = c.found ? "พบไฟล์" : "ไม่พบ";
          const verTxt =
            c.verified === true
              ? "ทดสอบสำเร็จ"
              : c.verified === false
              ? "ทดสอบล้มเหลว"
              : "ยังไม่ทดสอบรัน";
          return `
        <div class="doc-row">
          <span class="st-${c.state}">${c.state.toUpperCase()}</span>
          <strong>${c.name}</strong>
          <span>${foundTxt} / <strong>${verTxt}</strong></span>
          <span>${c.text}${c.fix ? `<br><code class="mono">${escapeHtml(c.fix)}</code>` : ""}</span>
        </div>`;
        })
        .join("");
    }
  } catch (e) {
    pill.textContent = "✗ ตรวจระบบไม่สำเร็จ";
    pill.className = "health-pill warn";
    tbl.innerHTML = `<div class="status-box failed">${escapeHtml(e.message)}</div>`;
  }
}

async function loadFilms(selectName = null, silent = false) {
  let data;
  try {
    data = await api("/api/films");
  } catch (e) {
    return;
  }
  const films = data.films || [];
  const sig = JSON.stringify(
    films.map((f) => [f.name, f.mtime, f.stills_count, f.outputs, f.cut?.frames])
  );
  const changed = sig !== state.filmsSignature;
  state.films = films;
  state.filmsSignature = sig;

  const list = $("#film-list");
  if (!films.length) {
    list.innerHTML = `<div style="font-size:12px;color:#8f9bb3;padding:6px 4px">ยังไม่มีโปรเจกต์ กดปุ่มสร้างด้านบนได้เลย</div>`;
    if (!selectName && !silent) showView("view-welcome");
    return;
  }

  if (changed || selectName) {
    list.innerHTML = films
      .map((f) => {
        const dur = f.cut ? `${(f.cut.frames / f.cut.fps).toFixed(1)}s` : "new";
        return `
        <button class="film-item ${state.currentFilm === f.name ? "active" : ""}" data-film="${f.name}">
          <span>🎬 ${f.name}</span>
          <small>${dur}</small>
        </button>`;
      })
      .join("");

    $$(".film-item").forEach((el) => {
      el.addEventListener("click", () => openFilm(el.dataset.film));
    });
  }

  if (selectName && films.some((f) => f.name === selectName)) {
    await openFilm(selectName);
  } else if (!state.currentFilm && !silent && !state.cloudMode) {
    await openFilm(films[0].name);
  }
}

async function openFilm(name) {
  const switched = state.currentFilm !== name;
  state.currentFilm = name;
  if (switched) {
    state.selectedScenePath = null;
    const stBox = $("#still-status");
    stBox.className = "status-box hidden mt-8";
    stBox.textContent = "";
    $("#clock-output").textContent = "";
    $("#sound-output").textContent = "";
    $("#film-verify-panel").classList.add("hidden");
    $("#film-verify-panel").innerHTML = "";
  }
  $$(".film-item").forEach((el) => el.classList.toggle("active", el.dataset.film === name));
  showView("view-film");

  const d = await api(`/api/films/${encodeURIComponent(name)}`);
  state.filmData = d;
  $("#film-title").textContent = d.name;
  $("#film-path").textContent = d.path;

  const cut = d.cut_json;
  const targetRes = d.target_res || cut?.size || "1920x1080";
  $("#badge-res").textContent = `เป้าหมาย: ${targetRes}`;
  $("#badge-dur").textContent = cut ? `${(cut.frames / cut.fps).toFixed(1)}s (${cut.frames}f)` : "0s";
  $("#badge-shots").textContent = cut ? `${cut.shots.length} shots` : "0 shots";

  const latestOut = d.outputs?.find((o) => o.size === "full" && o.actual_res) || d.outputs?.find((o) => o.actual_res);
  const actualBadge = $("#badge-actual-res");
  if (latestOut?.actual_res) {
    actualBadge.classList.remove("hidden");
    actualBadge.textContent = `ไฟล์จริง (${latestOut.size}): ${latestOut.actual_res}`;
    actualBadge.className = `pill ${latestOut.res_mismatch ? "warn" : "ok"}`;
  } else {
    actualBadge.classList.add("hidden");
  }

  $("#ed-truth").value = d.truth_md;
  $("#ed-brand").value = d.brand_md;
  $("#ed-notes").value = d.notes_md;
  $("#ed-cut").value = d.cut_py;
  $("#ed-score").value = d.score_py;

  renderTimeline(cut, d.timing_json);
  populateScenes(d.scenes);
  renderStills(d.stills);
  renderSound(d.sound_url, d.sound_info);
  renderOutputs(d.outputs);
  await refreshPrompt();
}

function renderTimeline(cut, timing) {
  const bar = $("#timeline-bar");
  const shotsEl = $("#timeline-shots");
  if (!cut || !cut.shots?.length) {
    bar.innerHTML = "";
    shotsEl.textContent = "ยังไม่มี cut.json กด Run cut.py เพื่อคำนวณ";
    return;
  }
  const palette = ["#f59e0b", "#38bdf8", "#a78bfa", "#34d399", "#fb7185", "#fbbf24"];
  bar.innerHTML = cut.shots
    .map((s, idx) => {
      const pct = (s.frames / cut.frames) * 100;
      const sec = (s.frames / cut.fps).toFixed(1);
      return `<div class="tl-seg" style="width:${pct}%;background:${palette[idx % palette.length]}" title="${s.name} (${sec}s)">${s.name} · ${sec}s</div>`;
    })
    .join("");
  shotsEl.innerHTML = cut.shots
    .map((s) => `<span><strong>${s.name}</strong>: ${s.start}s → ${(s.start + s.frames / cut.fps).toFixed(1)}s (${s.frames}f)</span>`)
    .join("");
  if (timing) {
    $("#timing-json-view").textContent = JSON.stringify(timing, null, 2);
  }
}

function populateScenes(scenes) {
  const sel = $("#scene-select");
  sel.innerHTML = scenes.map((s) => `<option value="${s.path}">${s.path}</option>`).join("");
  const pick =
    (state.selectedScenePath && scenes.find((s) => s.path === state.selectedScenePath)) ||
    scenes.find((s) => s.name === "open") ||
    scenes[0];
  if (pick) {
    state.selectedScenePath = pick.path;
    sel.value = pick.path;
    $("#ed-scene").value = pick.content;
  }
}

function renderStills(stills) {
  const grid = $("#stills-grid");
  if (!stills?.length) {
    grid.innerHTML = `<div style="color:#8f9bb3;font-size:12px">ยังไม่มีภาพนิ่ง กดเรนเดอร์ภาพนิ่งด้านบนได้เลย</div>`;
    return;
  }
  grid.innerHTML = stills
    .map(
      (s) => `
    <div class="still-card" data-img="${s.url}" data-name="${s.name}">
      <img src="${s.url}" alt="${s.name}" />
      <span>${s.name}</span>
    </div>`
    )
    .join("");
  $$(".still-card").forEach((c) => {
    c.addEventListener("click", () => {
      $("#inspect-title").textContent = c.dataset.name;
      $("#inspect-body").innerHTML = `<img src="${c.dataset.img}" style="width:100%;border-radius:8px" />`;
      $("#modal-inspect").classList.remove("hidden");
    });
  });
}

function renderSound(url, info) {
  const wrap = $("#audio-player-wrap");
  const probeEl = $("#audio-probe-info");
  if (!url) {
    wrap.innerHTML = `<div style="color:#8f9bb3;font-size:12px">ยังไม่มี sound/film.wav</div>`;
    probeEl.textContent = "";
    return;
  }
  wrap.innerHTML = `<audio controls src="${url}"></audio>`;
  if (info?.valid) {
    probeEl.textContent = `✓ FFprobe: ${info.audio_codec} · ${info.sample_rate} Hz · ${info.channels} ch · ${info.duration_s}s`;
    probeEl.style.color = "#86efac";
  } else if (info) {
    probeEl.textContent = `✗ ไฟล์เสียงเสีย: ${info.error || "invalid"}`;
    probeEl.style.color = "#fca5a5";
  }
}

function renderOutputs(outputs) {
  const el = $("#outputs-list");
  if (!outputs?.length) {
    el.innerHTML = `<div style="color:#8f9bb3;font-size:12px">ยังไม่มีไฟล์วิดีโอหรือ Contact Sheet ใน out/</div>`;
    return;
  }
  el.innerHTML = outputs
    .map((o) => {
      const playUrl = o.mp4_url || o.video_url;
      const mi = o.media_info;
      const metaLine = mi?.valid
        ? `📐 ขนาดจริง (FFprobe): ${mi.actual_res || "-"} · ${mi.fps || "-"} fps · ${mi.duration_s || "-"}s · ${mi.video_codec || "-"}${mi.audio_codec ? ` / ${mi.audio_codec}` : ""}`
        : mi?.error
        ? `✗ FFprobe error: ${mi.error}`
        : "";
      const warnLine = o.res_mismatch
        ? `⚠ คำเตือน: ขนาดเป้าหมาย ${o.target_res} แต่ไฟล์ที่เรนเดอร์จริงคือ ${o.actual_res}`
        : "";
      return `
    <div class="output-card">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
        <strong>out/${o.size}</strong>
        <div class="btn-row" style="align-items:center">
          <span>${o.size_mb ? `${o.size_mb} MB` : "sheets only"}</span>
          ${o.video_url ? `<a class="btn btn-sm btn-ghost" href="${o.video_url}" download="${state.currentFilm}-${o.size}.mov">⬇ .mov</a>` : ""}
          ${o.mp4_url ? `<a class="btn btn-sm btn-primary" href="${o.mp4_url}" download="${state.currentFilm}-${o.size}.mp4">⬇ .mp4</a>` : ""}
        </div>
      </div>
      ${metaLine ? `<div class="output-meta">${escapeHtml(metaLine)}</div>` : ""}
      ${warnLine ? `<div class="output-warn">${escapeHtml(warnLine)}</div>` : ""}
      ${playUrl ? `<video controls preload="metadata" src="${playUrl}"></video>` : ""}
      ${
        o.sheets?.length
          ? `<div class="stills-grid mt-8">${o.sheets
              .map(
                (sh) => `<div class="still-card" data-img="${sh.url}" data-name="${o.size}/${sh.name}">
                <img src="${sh.url}" /><span>${sh.name}</span></div>`
              )
              .join("")}</div>`
          : ""
      }
    </div>`;
    })
    .join("");
  $$(".output-card .still-card").forEach((c) => {
    c.addEventListener("click", () => {
      $("#inspect-title").textContent = c.dataset.name;
      $("#inspect-body").innerHTML = `<img src="${c.dataset.img}" style="width:100%;border-radius:8px" />`;
      $("#modal-inspect").classList.remove("hidden");
    });
  });
}

async function verifyCurrentFilm() {
  if (!state.currentFilm) return;
  const panel = $("#film-verify-panel");
  panel.classList.remove("hidden");
  panel.innerHTML = `<div class="status-box running">กำลังทดสอบรันฉากจริง (1 เฟรม/ฉาก) และตรวจไฟล์เสียงด้วย FFprobe...</div>`;
  try {
    const res = await api(`/api/films/${encodeURIComponent(state.currentFilm)}/verify`, { method: "POST" });
    const rows = res.scenes
      .map((s) => {
        const badge =
          s.verified === true
            ? `<span class="st-ok">พบไฟล์ + ทดสอบสำเร็จ (${s.duration_s}s)</span>`
            : s.verified === false
            ? `<span class="st-missing">พบไฟล์ แต่ทดสอบล้มเหลว</span>`
            : `<span class="st-note">พบไฟล์ (${escapeHtml(s.note || "")})</span>`;
        const errHtml = s.error ? `<pre class="log-pre mt-8">${escapeHtml(s.error)}</pre>` : "";
        return `<div class="doc-row"><span>${s.shot}</span><span>${s.path}</span>${badge}<span>${errHtml}</span></div>`;
      })
      .join("");
    const snd = res.sound;
    const sndBadge = snd.verified
      ? `<span class="st-ok">พบไฟล์ + FFprobe สำเร็จ (${snd.info.sample_rate} Hz, ${snd.info.duration_s}s)</span>`
      : snd.file_exists
      ? `<span class="st-missing">พบไฟล์ แต่ FFprobe ตรวจไม่ผ่าน</span>`
      : `<span class="st-missing">ไม่พบไฟล์ sound/film.wav</span>`;
    panel.innerHTML = `
      <div class="panel-head">
        <h3>ผลการทดสอบความพร้อมจริง: ${res.ready ? "✅ พร้อมเรนเดอร์" : "❌ พบปัญหาในโปรเจกต์"}</h3>
        <button class="btn btn-sm btn-ghost" onclick="document.querySelector('#film-verify-panel').classList.add('hidden')">ซ่อน</button>
      </div>
      ${rows}
      <div class="doc-row"><span>sound</span><span>sound/film.wav</span>${sndBadge}<span></span></div>
    `;
  } catch (e) {
    panel.innerHTML = `<div class="status-box failed">${escapeHtml(e.message)}</div>`;
  }
}

async function saveFile(relPath, content) {
  await api(`/api/films/${encodeURIComponent(state.currentFilm)}/file`, {
    method: "POST",
    body: JSON.stringify({ path: relPath, content }),
  });
  toast(`บันทึก ${relPath} แล้ว`);
}

async function refreshPrompt(copy = false) {
  if (!state.currentFilm) return;
  const data = await api(`/api/films/${encodeURIComponent(state.currentFilm)}/prompt`);
  $("#ai-prompt-box").textContent = data.prompt;
  if (copy && navigator.clipboard) {
    await navigator.clipboard.writeText(data.prompt);
    toast("คัดลอก Prompt สำหรับ Antigravity แล้ว");
  }
}

async function loadShowcase() {
  if (state.showcaseLoaded) return;
  const data = await api("/api/showcase");
  state.showcaseLoaded = true;
  const grid = $("#showcase-grid");
  const cards = data.items.map(
    (it) => `
    <div class="sc-card">
      <div class="sc-media">
        ${
          it.video_url
            ? `<video controls preload="none" poster="${it.thumb_url || ""}" src="${it.video_url}"></video>`
            : `<img src="${it.thumb_url || ""}" style="width:100%;height:100%;object-fit:cover" />`
        }
      </div>
      <div class="sc-body">
        <div class="sc-title">${it.title} <span class="pill">${it.id}</span></div>
        <div class="sc-idea">"${it.idea}"</div>
        <div class="sc-tech">${it.technique}</div>
        <button class="btn btn-sm btn-ghost sc-code-btn" data-id="${it.id}">ดูโค้ด scene.py</button>
      </div>
    </div>`
  );
  grid.innerHTML = cards.join("");
  $$(".sc-code-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const item = data.items.find((x) => x.id === btn.dataset.id);
      $("#inspect-title").textContent = `showcase/${item.id}/scene.py`;
      $("#inspect-body").innerHTML = `<pre class="log-pre" style="max-height:70vh">${escapeHtml(item.scene_code)}</pre>`;
      $("#modal-inspect").classList.remove("hidden");
    });
  });
}

function escapeHtml(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

async function loadMemory() {
  const data = await api("/api/memory");
  $("#memory-output").textContent = data.spent_text || "ไม่มีประวัติ";
}

function pollJob(jobId) {
  clearInterval(state.jobPollTimer);
  state.activeJobId = jobId;
  $("#btn-stop-job").classList.remove("hidden");
  const tick = async () => {
    try {
      const j = await api(`/api/jobs/${jobId}`);
      const badge = $("#job-status-badge");
      badge.textContent = `${j.status} (${j.elapsed_s}s)`;
      badge.className = `pill ${j.status === "failed" ? "fail" : j.status === "done" ? "ok" : ""}`;
      $("#job-log-pre").textContent = j.log || "(รอ log...)";
      $("#active-jobs-mini").textContent = `${j.label}: ${j.status} (${j.elapsed_s}s)`;
      if (j.status !== "running") {
        clearInterval(state.jobPollTimer);
        $("#btn-stop-job").classList.add("hidden");
        toast(`${j.label}: ${j.status}`);
        await loadFilms(state.currentFilm, true);
      }
    } catch (e) {
      clearInterval(state.jobPollTimer);
      $("#btn-stop-job").classList.add("hidden");
    }
  };
  tick();
  state.jobPollTimer = setInterval(tick, 1500);
}

function wireEvents() {
  $$(".nav-btn").forEach((b) => {
    b.addEventListener("click", async () => {
      const view = b.dataset.view;
      showView(`view-${view}`);
      if (view === "web3d") await ensureWeb3D();
      if (view === "showcase") await loadShowcase();
      if (view === "memory") await loadMemory();
      if (view === "doctor") await loadDoctor(false);
    });
  });

  $$(".tab").forEach((t) => {
    t.addEventListener("click", () => {
      $$(".tab").forEach((x) => x.classList.remove("active"));
      $$(".tab-panel").forEach((x) => x.classList.remove("active"));
      t.classList.add("active");
      $(`#tab-${t.dataset.tab}`).classList.add("active");
    });
  });

  const openNewModal = () => {
    $("#new-error").textContent = "";
    $("#modal-new").classList.remove("hidden");
  };
  $("#btn-new-film").addEventListener("click", openNewModal);
  $("#hero-create").addEventListener("click", openNewModal);
  $("#btn-refresh-films").addEventListener("click", async () => {
    await loadFilms(state.currentFilm, true);
    toast("อัปเดตรายการโปรเจกต์แล้ว");
  });
  $("#hero-showcase").addEventListener("click", async () => {
    showView("view-showcase");
    await loadShowcase();
  });
  $("#modal-new-close").addEventListener("click", () => $("#modal-new").classList.add("hidden"));
  $("#modal-new-cancel").addEventListener("click", () => $("#modal-new").classList.add("hidden"));
  $("#modal-inspect-close").addEventListener("click", () => $("#modal-inspect").classList.add("hidden"));

  $("#modal-new-submit").addEventListener("click", async () => {
    const name = $("#new-name").value.trim();
    const idea = $("#new-idea").value.trim();
    const size = $("#new-size").value;
    const duration_note = $("#new-dur").value;
    try {
      await api("/api/films", {
        method: "POST",
        body: JSON.stringify({ name, idea, size, duration_note }),
      });
      $("#modal-new").classList.add("hidden");
      toast(`สร้างโปรเจกต์ ${name} เรียบร้อย`);
      await loadFilms(name);
    } catch (e) {
      $("#new-error").textContent = e.message;
    }
  });

  $$("[data-save]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const p = btn.dataset.save;
      const map = {
        "truth.md": "#ed-truth",
        "brand.md": "#ed-brand",
        "notes.md": "#ed-notes",
        "cut.py": "#ed-cut",
        "sound/score.py": "#ed-score",
      };
      await saveFile(p, $(map[p]).value);
      if (p === "truth.md" || p === "notes.md") await refreshPrompt();
    });
  });

  $("#btn-verify-film").addEventListener("click", verifyCurrentFilm);
  $("#btn-copy-prompt").addEventListener("click", () => refreshPrompt(true));
  $("#btn-refresh-prompt").addEventListener("click", () => refreshPrompt(true));

  $("#btn-run-clock").addEventListener("click", async () => {
    await saveFile("cut.py", $("#ed-cut").value);
    const res = await api(`/api/films/${encodeURIComponent(state.currentFilm)}/clock`, { method: "POST" });
    $("#clock-output").textContent = res.output;
    renderTimeline(res.cut_json, res.timing_json);
    await loadFilms(state.currentFilm, true);
    toast(res.ok ? "คำนวณจังหวะเรียบร้อย" : "พบข้อผิดพลาดใน cut.py");
  });

  $("#scene-select").addEventListener("change", (e) => {
    state.selectedScenePath = e.target.value;
    const found = state.filmData?.scenes?.find((s) => s.path === e.target.value);
    if (found) $("#ed-scene").value = found.content;
  });

  $("#btn-new-scene").addEventListener("click", async () => {
    const shot = window.prompt("ตั้งชื่อไฟล์ฉากใหม่ (ภาษาอังกฤษ/ตัวเลข เช่น reveal):");
    if (!shot) return;
    try {
      const res = await api(`/api/films/${encodeURIComponent(state.currentFilm)}/scenes`, {
        method: "POST",
        body: JSON.stringify({ shot }),
      });
      state.selectedScenePath = res.path;
      await openFilm(state.currentFilm);
      toast(`สร้าง ${res.path} แล้ว`);
    } catch (e) {
      toast(`ผิดพลาด: ${e.message}`);
    }
  });

  $("#btn-save-scene").addEventListener("click", async () => {
    const p = $("#scene-select").value;
    await saveFile(p, $("#ed-scene").value);
    const found = state.filmData?.scenes?.find((s) => s.path === p);
    if (found) found.content = $("#ed-scene").value;
  });

  $("#btn-render-still").addEventListener("click", async () => {
    const scenePath = $("#scene-select").value;
    if (!scenePath) return;
    await saveFile(scenePath, $("#ed-scene").value);
    const shot = scenePath.replace("scenes/", "").replace(".py", "");
    const stBox = $("#still-status");
    stBox.className = "status-box running mt-8";
    stBox.textContent = `กำลังเรนเดอร์ ${shot} ...`;
    try {
      const res = await api(`/api/films/${encodeURIComponent(state.currentFilm)}/still`, {
        method: "POST",
        body: JSON.stringify({
          shot,
          frames: $("#still-frames").value,
          res: $("#still-res").value,
          engine: $("#still-engine").value,
          spp: Number($("#still-spp").value) || 8,
        }),
      });
      if (res.ok) {
        stBox.className = "status-box ok mt-8";
        stBox.textContent = `✓ เรนเดอร์เสร็จใน ${res.duration_s} วินาที`;
      } else {
        stBox.className = "status-box failed mt-8";
        stBox.textContent = `✗ Failed (${res.duration_s}s): ${res.error || res.output}`;
      }
      renderStills(res.stills);
      await loadFilms(null, true);
    } catch (e) {
      stBox.className = "status-box failed mt-8";
      stBox.textContent = `✗ Failed: ${e.message}`;
    }
  });

  $("#btn-run-sound").addEventListener("click", async () => {
    await saveFile("sound/score.py", $("#ed-score").value);
    const res = await api(`/api/films/${encodeURIComponent(state.currentFilm)}/sound`, { method: "POST" });
    $("#sound-output").textContent = res.output;
    renderSound(res.sound_url, res.sound_info);
    await loadFilms(null, true);
    toast(res.ok ? "สร้าง sound/film.wav แล้ว" : "score.py ผิดพลาด");
  });

  $$("[data-render]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      try {
        const target = btn.dataset.useTarget ? $("#render-target").value : (btn.dataset.target || "small");
        const res = await api(`/api/films/${encodeURIComponent(state.currentFilm)}/render`, {
          method: "POST",
          body: JSON.stringify({
            action: btn.dataset.render,
            target,
            engine: $("#render-engine").value,
            spp: $("#render-spp").value || "8",
            res: $("#render-res").value || "",
          }),
        });
        toast(`เริ่มงาน: ${res.label}`);
        pollJob(res.job_id);
      } catch (e) {
        toast(`ผิดพลาด: ${e.message}`);
      }
    });
  });

  $("#btn-stop-job").addEventListener("click", async () => {
    if (!state.activeJobId) return;
    await api(`/api/jobs/${state.activeJobId}/stop`, { method: "POST" });
    toast("ส่งสัญญาณหยุดงานแล้ว");
  });

  $("#btn-rerun-doctor").addEventListener("click", () => loadDoctor(false));
  $("#btn-deep-doctor").addEventListener("click", () => loadDoctor(true));
}

(async function init() {
  wireEvents();
  await checkHeartbeat();
  await loadDoctor(false);
  await loadFilms();
  if (!state.initialRouted) {
    state.initialRouted = true;
    if (state.cloudMode) {
      showView("view-web3d");
      await ensureWeb3D();
    }
  }
  setInterval(checkHeartbeat, 8000);
  setInterval(() => loadFilms(null, true), 5000);
})();
