(() => {
  const $ = (id) => document.getElementById(id);
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }
  };
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const r0 = (n) => Math.round(Number(n) || 0);
  const r1 = (n) => Math.round((Number(n) || 0) * 10) / 10;

  // ---------- Daily targets ----------
  const profileIds = ["sex", "age", "height", "weight", "activity", "goal", "bodyfat", "bmrScale", "targetWeight", "nickname"];
  const savedProfile = store.get("profile", null);
  if (savedProfile) profileIds.forEach((k) => { if (savedProfile[k] != null) $(k).value = savedProfile[k]; });
  // Number fields are plain text so full-width digits typed on a Chinese keyboard (６１) aren't silently dropped
  // the way type="number" drops them; convert them to normal digits as the person types.
  const NUM_IDS = ["age", "height", "weight", "bodyfat", "bmrScale", "targetWeight"];
  function halfNum(v) {
    return String(v ?? "").replace(/[０-９．]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/。/g, ".")
      .replace(/[^\d.]/g, "").replace(/\./g, (d, i, str) => (str.indexOf(".") === i ? d : ""));
  }
  const normNum = (el) => { const v = halfNum(el.value); if (v !== el.value) el.value = v; };
  NUM_IDS.forEach((id) => {
    const el = $(id); normNum(el);
    el.addEventListener("input", (e) => { if (!e.isComposing) normNum(el); });
    el.addEventListener("compositionend", () => { normNum(el); el.dispatchEvent(new Event("input")); });
  });

  function targets() {
    const p = Object.fromEntries(profileIds.map((k) => [k, $(k).value]));
    const age = +p.age || 30, h = +p.height || 163, w = +p.weight || 56, act = +p.activity || 1.375;
    const bf = +p.bodyfat, bmrScale = +p.bmrScale, tw = +p.targetWeight;
    const lbm = bf > 0 && bf < 70 ? w * (1 - bf / 100) : 0;
    let bmr, method;
    if (bmrScale >= 800) { bmr = bmrScale; method = "體重機量到的基礎代謝"; }
    else if (lbm) { bmr = 370 + 21.6 * lbm; method = "去脂體重（Katch-McArdle 公式）"; }
    else { bmr = 10 * w + 6.25 * h - 5 * age + (p.sex === "m" ? 5 : -161); method = "Mifflin-St Jeor 公式"; }
    const tdee = bmr * act;
    let kcal = tdee + (p.goal === "lose" ? -500 : p.goal === "gain" ? 300 : 0);
    kcal = Math.max(kcal, p.sex === "m" ? 1500 : 1200);
    // With a known lean mass, base protein on it so high body fat doesn't inflate the target.
    const protein = lbm ? lbm * (p.goal === "keep" ? 1.6 : 1.8) : w * (p.goal === "keep" ? 1.2 : 1.6);
    const fat = (kcal * 0.28) / 9;
    const carbs = Math.max(0, (kcal - protein * 4 - fat * 9) / 4);
    return { bmr, tdee, kcal, protein, fat, carbs, fiber: (kcal / 1000) * 14, sodium: 2300, goal: p.goal, method, lbm, w, bf, tw };
  }

  function renderTargets() {
    const t = targets();
    const cells = [
      ["建議熱量", r0(t.kcal), "kcal"], ["蛋白質", r0(t.protein), "g"], ["碳水", r0(t.carbs), "g"],
      ["脂肪", r0(t.fat), "g"], ["膳食纖維", r0(t.fiber), "g"], ["鈉 上限", t.sodium, "mg"]
    ];
    $("targets").innerHTML = cells.map(([k, v, u]) =>
      `<div class="target"><span class="label">${k}</span><span class="v">${v.toLocaleString()}</span><span class="s">${u} / 天</span></div>`).join("");
    const goalText = { lose: "每天少吃約 500 kcal", keep: "維持目前體重", gain: "每天多吃約 300 kcal" }[t.goal];
    let note = `基礎代謝 ${r0(t.bmr)} kcal（依${t.method}），加上活動量每天消耗約 ${r0(t.tdee)} kcal；目標「${goalText}」。`;
    if (t.lbm) note += `去脂體重約 ${r1(t.lbm)} kg，蛋白質依去脂體重計算。`;
    if (t.goal === "lose" && t.tw && t.tw < t.w) {
      const deficit = Math.max(1, t.tdee - t.kcal);
      const weeks = ((t.w - t.tw) * 7700) / deficit / 7;
      note += `從 ${t.w} kg 減到 ${t.tw} kg，以每天少吃 ${r0(deficit)} kcal 計算，大約需要 ${r0(weeks)} 週（每週約 ${r1((deficit * 7) / 7700)} kg）。`;
    }
    $("tdeeNote").textContent = note;
    store.set("profile", Object.fromEntries(profileIds.map((k) => [k, $(k).value])));
    saveProfileCloud();
    renderAll();
  }

  profileIds.forEach((k) => $(k).addEventListener("input", renderTargets));

  // ---------- Result ----------
  let current = null;

  function totals(items) {
    const t = { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, fiber_g: 0, sodium_mg: 0 };
    (items || []).forEach((it) => { for (const k in t) t[k] += Number(it[k]) || 0; });
    return t;
  }

  function barsHTML(sum, t) {
    const rows = [
      ["熱量", sum.kcal, t.kcal, "kcal", "var(--bar)"],
      ["蛋白質", sum.protein_g, t.protein, "g", "var(--protein)"],
      ["碳水", sum.carbs_g, t.carbs, "g", "var(--carbs)"],
      ["脂肪", sum.fat_g, t.fat, "g", "var(--fat)"],
      ["纖維", sum.fiber_g, t.fiber, "g", "var(--bar)"],
      ["鈉", sum.sodium_mg, t.sodium, "mg", "var(--muted)"]
    ];
    return rows.map(([k, v, max, u, c]) => {
      const pct = max ? (v / max) * 100 : 0;
      const over = pct > 100 && (k === "熱量" || k === "鈉" || k === "脂肪");
      return `<div class="bar" style="--c:${c}"><span>${k}</span><div class="track"><div class="fill${over ? " over" : ""}" style="width:${Math.min(100, pct)}%"></div></div><span class="pct">${r0(pct)}%・${r0(v)}${u}</span></div>`;
    }).join("");
  }

  function renderResult() { renderCard($("result"), current); }
  function renderCard(el, d) {
    if (!d) { el.innerHTML = `<h2>分析結果</h2><p class="summary">記完一餐後，這一餐的熱量和營養素會顯示在這裡。</p>`; return; }
    if (d.is_food === false) {
      el.innerHTML = `<h2>看起來不是食物</h2><p class="summary">${esc(d.summary || "照片裡找不到可以估算的餐點，換一張拍得清楚一點的照片試試。")}</p>`;
      return;
    }
    const sum = totals(d.items);
    const t = targets();
    const pk = sum.protein_g * 4, ck = sum.carbs_g * 4, fk = sum.fat_g * 9, mk = pk + ck + fk || 1;
    el.innerHTML = `
      <div class="res-head">
        <div style="min-width:0">
          <h2>${esc(d.title || "這一餐")}</h2>
          <p class="summary">${esc(d.summary)}</p>
        </div>
        <div class="row" style="gap:6px">
          ${d.sample ? '<span class="chip sample">範例，非你的照片</span>' : ""}
          ${d.confidence ? `<span class="chip">估算把握度：${esc(d.confidence)}</span>` : ""}
        </div>
      </div>
      <div class="kcal"><span class="big">${r0(sum.kcal)}</span><span class="unit">kcal</span></div>
      <div class="split" aria-hidden="true">
        <i style="width:${(pk / mk) * 100}%;background:var(--protein)"></i>
        <i style="width:${(ck / mk) * 100}%;background:var(--carbs)"></i>
        <i style="width:${(fk / mk) * 100}%;background:var(--fat)"></i>
      </div>
      <div class="macros">
        <div class="macro" style="--c:var(--protein)"><span class="label">蛋白質</span><span class="v">${r1(sum.protein_g)} g</span><span class="s">占熱量 ${r0((pk / mk) * 100)}%</span></div>
        <div class="macro" style="--c:var(--carbs)"><span class="label">碳水化合物</span><span class="v">${r1(sum.carbs_g)} g</span><span class="s">占熱量 ${r0((ck / mk) * 100)}%</span></div>
        <div class="macro" style="--c:var(--fat)"><span class="label">脂肪</span><span class="v">${r1(sum.fat_g)} g</span><span class="s">占熱量 ${r0((fk / mk) * 100)}%</span></div>
      </div>
      <div class="table-scroll">
        <table>
          <thead><tr><th>食物</th><th>熱量</th><th>蛋白質</th><th>碳水</th><th>脂肪</th><th>纖維</th><th>鈉</th></tr></thead>
          <tbody>${(d.items || []).map((it) => `<tr><td>${esc(it.name)}<span class="portion">${esc(it.portion)}${it.ref ? `<br>依「${esc(SRC[it.src]?.[0] || "")}」${esc(it.ref)}` : ""}</span></td><td class="n">${r0(it.kcal)}</td><td class="n">${r1(it.protein_g)}</td><td class="n">${r1(it.carbs_g)}</td><td class="n">${r1(it.fat_g)}</td><td class="n">${r1(it.fiber_g)}</td><td class="n">${r0(it.sodium_mg)}</td></tr>`).join("")}</tbody>
          <tfoot><tr><td>合計</td><td class="n">${r0(sum.kcal)}</td><td class="n">${r1(sum.protein_g)}</td><td class="n">${r1(sum.carbs_g)}</td><td class="n">${r1(sum.fat_g)}</td><td class="n">${r1(sum.fiber_g)}</td><td class="n">${r0(sum.sodium_mg)}</td></tr></tfoot>
        </table>
      </div>
      <p class="notes">單位：熱量 kcal、鈉 mg，其餘為公克。</p>
      <div class="field"><span class="label">這一餐占你一天所需</span><div class="bars">${barsHTML(sum, t)}</div></div>
      ${d.tips?.length ? `<div class="field"><span class="label">建議</span><ul class="tips">${d.tips.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>` : ""}
      ${d.notes ? `<p class="notes">估算假設：${esc(d.notes)}</p>` : ""}
      ${(() => { const used = [...new Set((d.items || []).filter((i) => i.src).map((i) => i.src))]; return used.length ? `<p class="notes">參考資料：${used.map((k) => `<a href="${SRC[k][1]}" target="_blank" rel="noopener">${SRC[k][0]}</a>`).join("、")}。其餘項目為 Claude 估算。</p>` : ""; })()}
      <div class="row">${d.sample ? "" : `<button id="addLog"${d.logged ? " disabled" : ""}>${d.logged ? "已加入今天的紀錄" : "加入今天的紀錄"}</button><button id="saveFav"${d.faved ? " disabled" : ""}>${d.faved ? "已存進常吃清單" : "存成常吃"}</button>`}</div>`;
    if (d.sample) return;
    const fv = el.querySelector("#saveFav");
    if (fv && !d.faved) fv.onclick = () => { d.faved = true; addFav({ title: String(d.title || "一餐").slice(0, 60), kind: d.kind || "meal", ...totals(d.items) }); };
    const add = el.querySelector("#addLog");
    if (add && !d.logged) add.onclick = () => {
      d.logged = true;
      addMeal({ date: today(), at: Date.now(), title: String(d.title || "一餐").slice(0, 60), kind: d.kind || "meal", ...totals(d.items) });
    };
  }

  // ---------- Records: kept in this browser (localStorage); backup/restore as a JSON file ----------
  const pad = (n) => String(n).padStart(2, "0");
  const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const today = () => dayKey(new Date());
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const FIELDS = ["kcal", "protein_g", "carbs_g", "fat_g", "fiber_g", "sodium_mg"];

  let meals = store.get("meals-v2", null);
  if (!Array.isArray(meals)) {
    meals = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && /^log-\d{4}-\d{2}-\d{2}$/.test(k)) (store.get(k, []) || []).forEach((m) => meals.push({ ...m, id: newId(), date: k.slice(4) }));
      }
    } catch {}
    store.set("meals-v2", meals);
  }
  const isSample = (m) => /^範例/.test((m && m.title) || "");
  if (meals.some(isSample)) { meals = meals.filter((m) => !isSample(m)); store.set("meals-v2", meals); }
  let bodies = store.get("body-v2", []);
  if (!Array.isArray(bodies)) bodies = [];

  // ---------- Validate records before using them (localStorage, backup files and the cloud can all hold anything) ----------
  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/, ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
  const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
  const cleanNum = (v, max) => { const n = Number(v); return isFinite(n) && n > 0 ? Math.min(Math.round(n * 10) / 10, max) : 0; };
  const cleanText = (v, max) => String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max);
  const NUM_MAX = { kcal: 20000, protein_g: 2000, carbs_g: 3000, fat_g: 2000, fiber_g: 500, sodium_mg: 100000 };
  function cleanFood(v, withDate) {
    if (!isObj(v) || !ID_RE.test(String(v.id ?? ""))) return null;
    if (withDate && !DATE_RE.test(String(v.date ?? ""))) return null;
    const o = { id: String(v.id) };
    if (withDate) o.date = v.date;
    const at = Number(v.at); if (isFinite(at) && at > 0 && at < 4102444800000) o.at = Math.round(at);
    o.title = cleanText(v.title, 60) || "一餐";
    o.kind = ["meal", "label", "text"].includes(v.kind) ? v.kind : "meal";
    FIELDS.forEach((k) => { o[k] = cleanNum(v[k], NUM_MAX[k]); });
    return o;
  }
  const cleanMeal = (v) => cleanFood(v, true), cleanFav = (v) => cleanFood(v, false);
  function cleanBody(v) {
    if (!isObj(v) || !DATE_RE.test(String(v.date ?? ""))) return null;
    const at = Number(v.at), w = cleanNum(v.weight, 400), bf = cleanNum(v.bodyfat, 80), bmr = cleanNum(v.bmr, 10000);
    return { date: v.date, at: isFinite(at) && at > 0 && at < 4102444800000 ? Math.round(at) : 0, weight: w || null, bodyfat: bf || null, bmr: bmr ? Math.round(bmr) : null };
  }
  const NUM_PROFILE = ["age", "height", "weight", "bodyfat", "bmrScale", "targetWeight"];
  function cleanProfile(v) {
    if (!isObj(v)) return null;
    const o = {};
    profileIds.forEach((k) => { if (v[k] != null) o[k] = NUM_PROFILE.includes(k) ? (typeof halfNum === "function" ? halfNum(v[k]) : String(v[k]).replace(/[^\d.]/g, "")).slice(0, 8) : cleanText(v[k], 20); });
    if (typeof v.color === "string") o.color = cleanText(v.color, 20);
    if (typeof v.mascot === "string") o.mascot = cleanText(v.mascot, 20);
    return o;
  }
  const cleanList = (list, fn, max) => (Array.isArray(list) ? list : []).slice(0, max).map(fn).filter(Boolean);
  meals = cleanList(meals, cleanMeal, 50000); bodies = cleanList(bodies, cleanBody, 20000);
  const syncNote = (msg) => { $("syncNote").textContent = msg; };

  async function addMeal(m) {
    if (isSample(m)) return;
    m.id = newId();
    FIELDS.forEach((f) => { m[f] = Math.round((Number(m[f]) || 0) * 10) / 10; });
    if (m.date === today()) viewDate = m.date;
    meals = meals.concat([m]); store.set("meals-v2", meals); renderAll();
    enqueue("meals", m.id, m);
  }
  async function delMeal(id) {
    meals = meals.filter((x) => x.id !== id); store.set("meals-v2", meals); renderAll();
    enqueue("meals", id, null);
  }
  async function saveBody(b) {
    bodies = bodies.filter((x) => x.date !== b.date).concat([b]); store.set("body-v2", bodies); renderAll();
    enqueue("body", b.date, b);
  }

  // ---------- Cloud sync (optional): Supabase auth + one table "records" with row-level security ----------
  // Fill these two after creating the Supabase project. Both are public values (safe in page source).
  const SB_URL = "https://ilecpcvichofeeraynmk.supabase.co";
  const SB_KEY = "sb_publishable_Wt2COA5Jye7ijHK8aLHHEA_lmYB6jgZ";
  const SB_GOOGLE = true; // set true after the Google provider is enabled in Supabase; until then the sync panel stays hidden
  const sync = { client: null, user: null, busy: false, queue: store.get("sync-queue", []) };
  if (!Array.isArray(sync.queue)) sync.queue = [];
  function enqueue(coll, id, data) {
    if (!sync.user) return; // signed out: local only; first sign-in uploads everything
    sync.queue = sync.queue.filter((o) => !(o.coll === coll && o.id === id)).concat([{ coll, id, data }]);
    store.set("sync-queue", sync.queue);
    flush();
  }
  let profTimer = null;
  function saveProfileCloud() {
    clearTimeout(profTimer);
    profTimer = setTimeout(() => enqueue("profile", "main", { ...Object.fromEntries(profileIds.map((k) => [k, $(k).value])), color: getColor(), mascot: getMascot() }), 1500);
  }
  async function flush() {
    if (!sync.user || sync.busy || !sync.queue.length) return;
    sync.busy = true;
    const ops = sync.queue.slice();
    try {
      const ups = ops.filter((o) => o.data).map((o) => ({ user_id: sync.user.id, coll: o.coll, id: String(o.id), data: o.data, updated_at: new Date().toISOString() }));
      for (let i = 0; i < ups.length; i += 500) {
        const { error } = await sync.client.from("records").upsert(ups.slice(i, i + 500));
        if (error) throw error;
      }
      for (const d of ops.filter((o) => !o.data)) {
        const { error } = await sync.client.from("records").delete().match({ user_id: sync.user.id, coll: d.coll, id: String(d.id) });
        if (error) throw error;
      }
      sync.queue = sync.queue.filter((o) => !ops.includes(o)); store.set("sync-queue", sync.queue);
      syncNote("已同步到雲端 ✓");
    } catch {
      syncNote("雲端同步暫停，紀錄先存在這支手機，連上網後會自動補傳。");
    } finally {
      sync.busy = false;
      if (sync.queue.length && sync.queue.some((o) => !ops.includes(o))) flush();
    }
  }
  // Cloud is the source of truth, except changes still waiting to upload.
  async function pull() {
    if (!sync.user) return;
    const rows = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await sync.client.from("records").select("coll,id,data").range(from, from + 999);
      if (error) throw error;
      rows.push(...data);
      if (data.length < 1000) break;
    }
    const pend = new Map(sync.queue.map((o) => [o.coll + "/" + o.id, o]));
    const merge = (coll, local, key) => {
      const out = new Map();
      const clean = { meals: cleanMeal, body: cleanBody, favs: cleanFav }[coll];
      rows.filter((r) => r.coll === coll).forEach((r) => { const v = clean(r.data); if (v) out.set(String(r.id), v); });
      local.forEach((x) => { const k = String(x[key]); if (pend.has(coll + "/" + k)) out.set(k, x); });
      pend.forEach((o) => { if (o.coll === coll && !o.data) out.delete(String(o.id)); });
      return [...out.values()].filter(Boolean);
    };
    meals = merge("meals", meals, "id").filter((m) => m.date && !isSample(m)); store.set("meals-v2", meals);
    bodies = merge("body", bodies, "date").filter((b) => b.date); store.set("body-v2", bodies);
    favs = merge("favs", favs, "id").sort((a, b) => (b.at || 0) - (a.at || 0)); store.set("favs-v1", favs); renderFavs();
    const profRow = rows.find((r) => r.coll === "profile"), prof = profRow && cleanProfile(profRow.data) && { data: cleanProfile(profRow.data) };
    if (prof && !pend.has("profile/main")) { profileIds.forEach((k) => { if (prof.data[k] != null && prof.data[k] !== "") $(k).value = prof.data[k]; }); store.set("profile", prof.data); if (prof.data.color) setColor(prof.data.color, false); if (prof.data.mascot) setMascot(prof.data.mascot, false); }
    renderTargets(); renderAll();
  }
  async function onSignedIn(user) {
    if (sync.user && sync.user.id === user.id) return;
    sync.user = user;
    $("acctState").textContent = `已用 Google 登入：${user.user_metadata?.full_name || user.user_metadata?.name || user.email || "Google 帳號"}。紀錄會自動同步到雲端，其他使用者看不到。`;
    $("googleBtn").hidden = true; $("logoutBtn").hidden = false; authMsg("");
    syncNote("同步中…");
    const flag = "migrated-" + user.id;
    if (!store.get(flag, false)) {
      // First sign-in on this phone: upload what is already here.
      meals.forEach((m) => enqueue("meals", m.id, m));
      bodies.forEach((b) => enqueue("body", b.date, b));
      favs.forEach((f) => enqueue("favs", f.id, f));
      store.set(flag, true);
    }
    try { await pull(); await flush(); if (!sync.queue.length) syncNote("已同步到雲端 ✓"); }
    catch { syncNote("雲端連線較慢，先顯示這支手機上的紀錄。"); }
  }
  function onSignedOut() {
    sync.user = null; sync.queue = []; store.set("sync-queue", []);
    $("acctState").textContent = "按下按鈕會跳到 Google 的登入畫面，密碼是在 Google 那邊輸入，這個網站拿不到。登入後紀錄會存到雲端，換手機也不會不見。";
    $("googleBtn").hidden = false; $("logoutBtn").hidden = true;
    syncNote("紀錄存在這支手機的瀏覽器裡。");
  }
  function initSync() {
    if (!SB_URL || !SB_KEY || !SB_GOOGLE) return;
    $("accountPanel").hidden = false; $("navSync").hidden = false;
    const sc = document.createElement("script");
    sc.src = "/vendor/supabase-js-2.121.0.min.js"; // pinned copy served from this site (no third-party CDN)
    sc.integrity = "sha384-8iyj9fdzaHyaEbnrpV+/XO7DfQDpyCLUCXjvf8ZUSCdo2V6Tl2aFEkgp+PKsaN+p";
    sc.onload = async () => {
      sync.client = window.supabase.createClient(SB_URL, SB_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: "pkce" } });
      sync.client.auth.onAuthStateChange((ev, session) => {
        if (session?.user) setTimeout(() => onSignedIn(session.user), 0);
        else if (ev === "SIGNED_OUT") onSignedOut();
      });
      const { data } = await sync.client.auth.getSession();
      if (data?.session?.user) onSignedIn(data.session.user);
    };
    sc.onerror = () => syncNote("雲端同步暫時連不上，紀錄先存在這支手機。");
    document.head.appendChild(sc);
    document.addEventListener("visibilitychange", () => { if (!document.hidden && sync.user) pull().then(flush).catch(() => {}); });
    window.addEventListener("online", () => flush());
  }
  const authMsg = (m, err) => { $("authMsg").textContent = m; $("authMsg").style.color = err ? "var(--warn)" : ""; };
  $("googleBtn").onclick = async () => {
    if (!sync.client) { authMsg("還在連線，請等一下再按。", true); return; }
    authMsg("正在前往 Google 登入…");
    const { error } = await sync.client.auth.signInWithOAuth({ provider: "google", options: { redirectTo: location.origin + "/" } });
    if (error) authMsg("沒辦法打開 Google 登入，請稍後再試。", true);
  };
  $("logoutBtn").onclick = async () => { await sync.client?.auth.signOut(); onSignedOut(); };

  // ---------- Backup / restore ----------
  const backupNote = (m) => { $("backupNote").textContent = m; };
  $("exportBtn").onclick = () => {
    const data = { app: "xiaoka", v: 1, at: new Date().toISOString(), profile: store.get("profile", null), meals, bodies, favs };
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: "application/json" }));
    a.download = `小卡路里備份-${today()}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    store.set("last-backup", Date.now());
    backupNote(`已下載備份檔（${meals.length} 筆餐點、${bodies.length} 筆體重）。換手機時按「還原」選這個檔案。`);
  };
  $("importFile").addEventListener("change", async (e) => {
    const f = e.target.files[0]; e.target.value = "";
    if (!f) return;
    if (f.size > 10 * 1024 * 1024) { backupNote("這個檔案太大了，不是小卡路里的備份檔。"); return; }
    try {
      const d = JSON.parse(await f.text());
      if (!isObj(d) || d.app !== "xiaoka") throw 0;
      const byId = new Map(meals.map((m) => [m.id, m]));
      cleanList(d.meals, cleanMeal, 50000).forEach((m) => { if (!isSample(m)) byId.set(m.id, m); });
      meals = [...byId.values()]; store.set("meals-v2", meals);
      const byDate = new Map(bodies.map((b) => [b.date, b]));
      cleanList(d.bodies, cleanBody, 20000).forEach((b) => byDate.set(b.date, b));
      bodies = [...byDate.values()]; store.set("body-v2", bodies);
      const fv = new Map(favs.map((x) => [x.id, x]));
      cleanList(d.favs, cleanFav, 1000).forEach((x) => fv.set(x.id, x));
      favs = [...fv.values()].sort((a, b) => (b.at || 0) - (a.at || 0)); store.set("favs-v1", favs); renderFavs();
      const dp = cleanProfile(d.profile);
      if (dp) profileIds.forEach((k) => { if (dp[k] != null && dp[k] !== "") $(k).value = dp[k]; });
      renderTargets();
      meals.forEach((m) => enqueue("meals", m.id, m)); bodies.forEach((b) => enqueue("body", b.date, b)); favs.forEach((f) => enqueue("favs", f.id, f));
      backupNote(`已還原：現在共有 ${meals.length} 筆餐點、${bodies.length} 筆體重。`);
    } catch { backupNote("這個檔案不是小卡路里的備份檔。"); }
  });

  function renderAll() { renderResult(); renderLog(); renderStats(); }

  // ---------- Today's log ----------
  // ---------- Favorites: re-add a known food with zero Claude calls ----------
  let favs = cleanList(store.get("favs-v1", []), cleanFav, 1000);
  favs = favs.filter((f) => !isSample(f));
  async function addFav(f) {
    if (isSample(f)) return;
    f.id = newId(); f.at = Date.now();
    FIELDS.forEach((k) => { f[k] = Math.round((Number(f[k]) || 0) * 10) / 10; });
    favs = [f].concat(favs.filter((x) => x.title !== f.title)); store.set("favs-v1", favs); renderFavs(); renderResult();
    enqueue("favs", f.id, f);
  }
  async function delFav(id) {
    favs = favs.filter((x) => x.id !== id); store.set("favs-v1", favs); renderFavs();
    enqueue("favs", id, null);
  }
  function renderFavs() {
    $("favs").innerHTML = favs.length
      ? favs.map((f) => `<span class="fav"><button class="add" data-fav="${esc(f.id)}" aria-label="把 ${esc(f.title)} 加入今天">＋ ${esc(f.title)}<span class="num">${r0(f.kcal)}</span></button><button class="x" data-unfav="${esc(f.id)}" aria-label="從常吃清單移除 ${esc(f.title)}">×</button></span>`).join("")
      : `<p class="empty">分析完一餐後按「存成常吃」，下次點一下就能加入，不用再問 AI。</p>`;
  }
  $("favs").addEventListener("click", (e) => {
    const a = e.target.closest("[data-fav]"), x = e.target.closest("[data-unfav]");
    if (x) { delFav(x.dataset.unfav); return; }
    if (a) {
      const f = favs.find((v) => v.id === a.dataset.fav); if (!f) return;
      const m = { date: today(), at: Date.now(), title: f.title, kind: f.kind || "meal" };
      FIELDS.forEach((k) => { m[k] = f[k]; });
      addMeal(m);
      setStatus(`已把「${f.title}」加入今天的紀錄。`);
    }
  });

  // ---------- Day log: today by default, any past day via the date bar or the charts ----------
  let viewDate = today(), editingId = null;
  const dateLabel = (k) => { const d = new Date(k + "T00:00:00"); return `${d.getMonth() + 1}/${d.getDate()}（${WD[d.getDay()]}）`; };
  const shiftDay = (k, n) => { const d = new Date(k + "T00:00:00"); d.setDate(d.getDate() + n); return dayKey(d); };
  function showDay(k, scroll) {
    const tk = today();
    viewDate = !/^\d{4}-\d{2}-\d{2}$/.test(k || "") || k > tk ? tk : k;
    editingId = null; renderLog();
    if (scroll) $("logTitle").scrollIntoView({ behavior: "smooth", block: "start" });
  }
  function renderLog() {
    const tk = today();
    if (viewDate > tk) viewDate = tk;
    const isToday = viewDate === tk;
    const list = meals.filter((m) => m.date === viewDate).sort((a, b) => a.at - b.at);
    $("logTitle").textContent = isToday ? "今天吃了什麼" : `${dateLabel(viewDate)} 吃了什麼`;
    $("logDate").value = viewDate; $("logDate").max = tk;
    $("nextDay").disabled = isToday; $("toToday").hidden = isToday;
    {
      const tg = targets(), lim = tg.kcal, ate = totals(list).kcal, rest = lim - ate, over = rest < 0;
      const n = (v) => r0(Math.abs(v)).toLocaleString();
      // Leave room past the daily burn so overeating shows; grow further if they ate even more.
      const max = Math.max(lim * 1.3, tg.tdee * 1.3, ate * 1.06) || 1, pos = (v) => (v / max) * 100;
      const diff = r0(tg.tdee - lim);
      const same = Math.abs(tg.tdee - lim) < 1;
      const marks = [
        { k: "bmr", v: tg.bmr, name: "基" },
        { k: "tdee", v: tg.tdee, name: "每" },
        { k: "lim", v: lim, name: "建" }
      ];
      // 基/每 sit above the bar, 建 below; each label is a badge plus its number, kept inside the card.
      const W = Math.max(240, ($("kcalSum").clientWidth || 320) - 24);
      // Lower value hangs left of its tick, higher value hangs right, so the two rarely collide; stack only if they still do.
      const place = (list) => { const rows = []; const sorted = [...list].sort((x, y) => x.v - y.v);
        sorted.forEach((m, idx) => {
          const x = (pos(m.v) / 100) * W, w = 64 + n(m.v).length * 8;
          let side = sorted.length > 1 ? (idx === 0 ? "l" : "r") : "c";
          if (side === "l" && x - w < 0) side = "r"; if (side === "r" && x + w > W) side = "l";
          const L = side === "l" ? x - w : side === "r" ? x : x - (x / W) * w, R = L + w;
          let l = 0; while ((rows[l] || []).some(([a, b]) => L < b + 6 && R > a - 6)) l++;
          (rows[l] = rows[l] || []).push([L, R]); m.l = l; m.side = side; });
        return rows.length; };
      const top = marks.filter((m) => m.k !== "lim"), bot = marks.filter((m) => m.k === "lim");
      const topRows = place(top), botRows = place(bot);
      const label = (m, up) => `<span class="${m.k}" style="left:${pos(m.v)}%;transform:translateX(${m.side === "l" ? "calc(-100% - 2px)" : m.side === "r" ? "2px" : `-${pos(m.v)}%`});${up ? "bottom" : "top"}:${m.l * 26}px"><i class="badge">${m.name}</i> <b>${n(m.v)}</b> <small>kcal</small></span>`;
      $("kcalSum").className = "kcalsum" + (over ? " over" : "");
      $("kcalSum").innerHTML = `
        <div class="kbar-top">
          <div><span class="k">${isToday ? "今天已吃" : "這天吃了"}</span><span class="v">${n(ate)}<small>kcal</small></span></div>
          <div class="left"><span class="k">${over ? "超過建議上限" : isToday ? "還可以吃" : "離建議上限還差"}</span><span class="v">${n(rest)}<small>kcal</small></span></div>
        </div>
        <p class="kbar-title">${isToday ? "今天" : "這天"}吃到建議上限的 ${r0((ate / (lim || 1)) * 100)}%</p>
        <div class="kbar-marks top" style="height:${topRows * 26 + 2}px">${top.map((m) => label(m, true)).join("")}</div>
        <div class="kbar" role="img" style="--lim:${(lim / Math.max(ate, 1)) * 100}%" aria-label="${isToday ? "今天" : "這天"}吃了 ${n(ate)} kcal；建議上限 ${n(lim)}、每天消耗 ${n(tg.tdee)}、基礎代謝 ${n(tg.bmr)} kcal">
          <div class="eat" style="width:${pos(ate)}%"></div>
          ${marks.map((m) => `<i class="tick ${m.k}" style="left:${pos(m.v)}%"></i>`).join("")}
        </div>
        <div class="kbar-marks bot" style="height:${botRows * 26 + 2}px">${bot.map((m) => label(m, false)).join("")}</div>
        <div class="defs"><div class="defs-h"><i class="badge">基</i><b>基礎代謝率（BMR）</b><span class="dn">${n(tg.bmr)} <small>kcal</small></span></div>什麼都不做、躺著休息一天也會用掉的熱量，用來維持心跳、呼吸和體溫。</div>
        <div class="defs"><div class="defs-h"><i class="badge">每</i><b>每日總消耗熱量（TDEE）</b><span class="dn">${n(tg.tdee)} <small>kcal</small></span></div>BMR 再加上走路、上班、做家事、運動用掉的熱量，就是你一天實際消耗多少。吃到 TDEE 體重大致不變。</div>
        <div class="defs"><div class="defs-h"><i class="badge">建</i><b>建議上限</b><span class="dn">${n(lim)} <small>kcal</small></span></div>${diff > 0 ? `比 TDEE 少 ${diff.toLocaleString()} kcal，每天這樣吃，大約一週可以減 ${r1((diff * 7) / 7700)} 公斤。` : diff < 0 ? `比 TDEE 多 ${(-diff).toLocaleString()} kcal，用來增重。` : "跟 TDEE 一樣，用來維持體重。"}${lim < tg.bmr ? "現在的建議上限比 BMR 還低，容易餓、掉肌肉，不建議長期這樣吃。" : "盡量不要長期吃得比 BMR 還少，容易餓、掉肌肉。"}</div>
        <p class="hint">${over
          ? `超過 ${n(rest)} kcal。偶爾一天沒關係，看「統計」的一週平均更準。`
          : `這些數字是照<a href="#goalSec">每日所需</a>算的，填好身高、體重和活動量會更準。`}</p>`;
    }
    $("daySum").textContent = isToday ? `📅 今天 ${dateLabel(tk)}的合計，只算今天吃的，每天半夜 12 點重新計算` : `📅 ${dateLabel(viewDate)}這一天的合計`;
    $("dayBars").innerHTML = barsHTML(totals(list), targets());
    const num = (v) => r1(v);
    $("log").innerHTML = list.length
      ? list.map((m) => m.id === editingId
        ? `<li class="editing" data-id="${esc(m.id)}"><label class="notes">名稱<input data-f="title" value="${esc(m.title)}" maxlength="60"></label>
            <div class="edit-grid">${[["kcal", "熱量"], ["protein_g", "蛋白質"], ["carbs_g", "碳水"], ["fat_g", "脂肪"]].map(([f, n]) => `<label>${n}<input data-f="${f}" type="text" inputmode="decimal" min="0" step="0.1" value="${num(m[f])}"></label>`).join("")}</div>
            <div class="row" style="gap:8px"><button class="primary" data-save="${esc(m.id)}">儲存</button><button data-cancel="1">取消</button></div></li>`
        : `<li><div class="name">${esc(m.title)}<div class="meta">${new Date(m.at).toLocaleTimeString("zh-TW", { hour: "2-digit", minute: "2-digit" })}・蛋白質 ${r0(m.protein_g)} g・碳水 ${r0(m.carbs_g)} g・脂肪 ${r0(m.fat_g)} g</div></div><div class="acts"><span class="num">${r0(m.kcal)} kcal</span><button data-edit="${esc(m.id)}" aria-label="修改 ${esc(m.title)}">修改</button><button data-del="${esc(m.id)}" aria-label="刪除 ${esc(m.title)}">刪除</button></div></li>`).join("")
      : `<li><p class="empty">${isToday ? "今天還沒有紀錄。記完一餐，這裡會幫你加總一整天吃進的熱量和營養。" : "這天沒有紀錄。"}</p></li>`;
    const todayList = isToday ? list : meals.filter((m) => m.date === tk);
    const t = targets(), sum = totals(todayList), left = t.kcal - sum.kcal;
    const M = MASCOTS[getMascot()], mood = !todayList.length ? "hello" : left >= 0 ? "good" : "cry";
    const protein = sum.protein_g < t.protein * 0.6 ? "，記得多補點蛋白質" : "";
    $("mascotSay").textContent = mood === "hello" ? M.hello : mood === "good" ? M.good(r0(left), protein) : M.cry(r0(-left));
    if (M.img) { $("mascotImg").src = M.img[mood]; }
    $("mascotImg").alt = getMascot() === "cat" ? "吉祥物：橘貓 Oscar" : "吉祥物：邊境牧羊犬小卡";
  }
  function updateMeal(id, patch) {
    const m = meals.find((x) => x.id === id); if (!m) return;
    const next = { ...m, ...patch };
    FIELDS.forEach((f) => { next[f] = Math.round((Number(halfNum(next[f])) || 0) * 10) / 10; });
    meals = meals.map((x) => (x.id === id ? next : x)); store.set("meals-v2", meals);
    editingId = null; renderAll();
    enqueue("meals", id, next);
  }
  $("log").addEventListener("click", (e) => {
    const del = e.target.closest("[data-del]")?.dataset.del;
    if (del) { delMeal(del); return; }
    const ed = e.target.closest("[data-edit]")?.dataset.edit;
    if (ed) { editingId = ed; renderLog(); $("log").querySelector('[data-f="title"]')?.focus(); return; }
    if (e.target.closest("[data-cancel]")) { editingId = null; renderLog(); return; }
    const sv = e.target.closest("[data-save]")?.dataset.save;
    if (sv) {
      const li = e.target.closest("li"), patch = {};
      li.querySelectorAll("[data-f]").forEach((inp) => { patch[inp.dataset.f] = inp.dataset.f === "title" ? (inp.value.trim() || "一餐").slice(0, 60) : inp.value; });
      updateMeal(sv, patch);
    }
  });
  $("prevDay").onclick = () => showDay(shiftDay(viewDate, -1));
  $("nextDay").onclick = () => showDay(shiftDay(viewDate, 1));
  $("toToday").onclick = () => showDay(today());
  $("logDate").addEventListener("change", (e) => showDay(e.target.value));
  let clearArmed = false;
  $("clearLog").onclick = async () => {
    if (!clearArmed) { clearArmed = true; $("clearLog").textContent = "再按一次確認清空"; setTimeout(() => { clearArmed = false; $("clearLog").textContent = "清空這天"; }, 3000); return; }
    clearArmed = false; $("clearLog").textContent = "清空這天";
    for (const m of meals.filter((x) => x.date === viewDate)) await delMeal(m.id);
  };

  $("saveBody").onclick = () => {
    const w = +$("weight").value, bf = +$("bodyfat").value, bmr = +$("bmrScale").value;
    if (!(w > 0)) { $("scanStatus").textContent = "請先填體重。"; return; }
    saveBody({ date: today(), at: Date.now(), weight: w, bodyfat: bf > 0 ? bf : null, bmr: bmr > 0 ? bmr : null });
    $("scanStatus").classList.remove("err");
    $("scanStatus").textContent = `已記錄今天：${w} kg${bf > 0 ? `、體脂 ${bf}%` : ""}。`;
  };

  // ---------- Weekly / monthly stats ----------
  const WD = ["日", "一", "二", "三", "四", "五", "六"];
  const md = (d) => `${d.getMonth() + 1}/${d.getDate()}`;
  const stat = { mode: store.get("statMode", "week") === "month" ? "month" : "week", offset: 0 };
  function periodDays() {
    const now = new Date(); now.setHours(0, 0, 0, 0);
    let start, n;
    if (stat.mode === "week") { start = new Date(now); start.setDate(now.getDate() - ((now.getDay() + 6) % 7) + stat.offset * 7); n = 7; }
    else { start = new Date(now.getFullYear(), now.getMonth() + stat.offset, 1); n = new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate(); }
    return Array.from({ length: n }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
  }
  let statRows = [];

  function statsSummary() {
    const days = periodDays(), t = targets(), tk = today();
    const rows = days.map((d) => { const k = dayKey(d); const ms = meals.filter((m) => m.date === k); return { d, k, future: k > tk, n: ms.length, ...totals(ms) }; });
    const logged = rows.filter((r) => r.n > 0), L = logged.length;
    const avg = Object.fromEntries(FIELDS.map((f) => [f, L ? logged.reduce((s, r) => s + r[f], 0) / L : 0]));
    const onTarget = logged.filter((r) => r.kcal <= t.kcal + 50).length;
    const deficit = logged.reduce((s, r) => s + (t.tdee - r.kcal), 0);
    const bs = bodies.filter((b) => b.date >= rows[0].k && b.date <= rows[rows.length - 1].k).sort((a, b) => (a.date < b.date ? -1 : 1));
    const ws = bs.filter((b) => b.weight > 0);
    const wChange = ws.length >= 2 ? ws[ws.length - 1].weight - ws[0].weight : null;
    const past = rows.filter((r) => !r.future).length;
    const T = (key, k, v, s, bad) => ({ key, k, v, s, bad });
    const tiles = [
      T("kcal", "平均每日熱量", L ? `${r0(avg.kcal).toLocaleString()}` : "—", `目標 ${r0(t.kcal).toLocaleString()} kcal`, L && avg.kcal > t.kcal + 50),
      T("days", "熱量達標天數", L ? `${onTarget} / ${L}` : "—", `已記錄 ${L} 天，共 ${past} 天`, false),
      T("deficit", deficit >= 0 ? "累計熱量缺口" : "累計熱量超出", L ? `${r0(Math.abs(deficit)).toLocaleString()}` : "—", L ? `約${deficit >= 0 ? "減掉" : "增加"} ${r1(Math.abs(deficit) / 7700)} kg 脂肪` : "kcal", deficit < 0),
      T("weight", "體重變化", wChange == null ? "—" : `${wChange > 0 ? "+" : ""}${r1(wChange)} kg`, ws.length >= 2 ? `${r1(ws[0].weight)} → ${r1(ws[ws.length - 1].weight)} kg` : "這段期間至少要記錄 2 次體重", wChange > 0 && t.goal === "lose")
    ];
    return { rows, logged, L, avg, onTarget, deficit, bs, ws, wChange, past, tiles };
  }

  function renderStats() {
    const days = periodDays(), t = targets(), tk = today();
    $("modeWeek").setAttribute("aria-pressed", stat.mode === "week");
    $("modeMonth").setAttribute("aria-pressed", stat.mode === "month");
    $("periodLabel").textContent = stat.mode === "week" ? `${md(days[0])} – ${md(days[6])}` : `${days[0].getFullYear()} 年 ${days[0].getMonth() + 1} 月`;
    $("nextPeriod").disabled = stat.offset >= 0;
    const S = statsSummary(), rows = statRows = S.rows, { logged, L, avg, bs, ws } = S;
    $("tiles").innerHTML = S.tiles.map(({ k, v, s, bad }) => `<div class="tile"><span class="label">${k}</span><span class="v${bad ? " bad" : ""}">${v}</span><span class="s">${s}</span></div>`).join("");

    kcalChart(rows, t);
    lineChart($("weightChart"), rows, ws.map((b) => ({ k: b.date, v: r1(b.weight) })), "kg", "var(--fat)", t.tw > 0 ? t.tw : null, "這段期間沒有體重紀錄。量完體重按「記錄今天的體重與體脂」，或上傳體重機截圖。");
    lineChart($("fatChart"), rows, bs.filter((b) => b.bodyfat > 0).map((b) => ({ k: b.date, v: r1(b.bodyfat) })), "%", "var(--protein)", null, "這段期間沒有體脂紀錄。");
    $("avgBars").innerHTML = L ? barsHTML(avg, t) : `<p class="empty">這段期間還沒有飲食紀錄。</p>`;
    $("dayTable").innerHTML = L
      ? `<table><thead><tr><th>日期</th><th>熱量</th><th>蛋白質</th><th>碳水</th><th>脂肪</th><th>纖維</th><th>鈉</th></tr></thead><tbody>${logged.map((r) => `<tr><td><button class="dt-go" data-go="${r.k}">${md(r.d)}（${WD[r.d.getDay()]}）</button></td><td class="n">${r0(r.kcal)}</td><td class="n">${r0(r.protein_g)}</td><td class="n">${r0(r.carbs_g)}</td><td class="n">${r0(r.fat_g)}</td><td class="n">${r0(r.fiber_g)}</td><td class="n">${r0(r.sodium_mg)}</td></tr>`).join("")}</tbody></table><p class="notes">累計熱量缺口 = 每天消耗（約 ${r0(t.tdee)} kcal）減掉吃進的熱量，只算有紀錄的日子；一天的餐沒記完整，缺口會被高估。</p>`
      : `<p class="empty">這段期間還沒有飲食紀錄。</p>`;
  }

  $("dayTable").addEventListener("click", (e) => { const k = e.target.closest("[data-go]")?.dataset.go; if (k) showDay(k, true); });

  function capText(r, t) {
    if (!r) return "";
    const head = `${md(r.d)}（${WD[r.d.getDay()]}）`;
    if (r.future) return `${head}：還沒到`;
    if (!r.n) return `${head}：沒有紀錄`;
    return `${head}：${r0(r.kcal).toLocaleString()} kcal（${r.n} 餐）・蛋白質 ${r0(r.protein_g)} g・碳水 ${r0(r.carbs_g)} g・脂肪 ${r0(r.fat_g)} g${r.kcal > t.kcal + 50 ? "・超過目標" : ""}`;
  }

  function kcalChart(rows, t) {
    const el = $("kcalChart");
    const W = Math.max(280, Math.round(el.clientWidth || 600)), H = 190, pl = 40, pr = 10, pt = 14, pb = 24;
    const step = 500;
    const maxV = Math.max(t.kcal * 1.25, ...rows.map((r) => r.kcal));
    const top = Math.ceil(maxV / step) * step;
    const y = (v) => pt + (H - pt - pb) * (1 - v / top);
    const n = rows.length, bw = (W - pl - pr) / n, barW = Math.max(3, Math.min(26, bw * 0.6));
    let s = "";
    for (let v = 0; v <= top; v += step) s += `<line x1="${pl}" x2="${W - pr}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)" stroke-width="1"/><text x="${pl - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>`;
    const tk = today();
    rows.forEach((r, i) => {
      const cx = pl + bw * i + bw / 2;
      s += `<rect class="hit" data-i="${i}" x="${pl + bw * i}" y="${pt}" width="${bw}" height="${H - pt - pb}"/>`;
      if (r.n) {
        const h = Math.max(2, (H - pt - pb) - (y(r.kcal) - pt)), x = cx - barW / 2, yy = y(r.kcal), rr = Math.min(4, barW / 2, h);
        s += `<path pointer-events="none" fill="${r.kcal > t.kcal + 50 ? "var(--warn)" : "var(--bar)"}" d="M${x},${yy + h} V${yy + rr} Q${x},${yy} ${x + rr},${yy} H${x + barW - rr} Q${x + barW},${yy} ${x + barW},${yy + rr} V${yy + h} Z"/>`;
      }
      const showLabel = n <= 7 || i === 0 || (i + 1) % 5 === 0 || r.k === tk;
      if (showLabel) s += `<text x="${cx}" y="${H - 6}" text-anchor="middle"${r.k === tk ? ' style="fill:var(--ink);font-weight:600"' : ""}>${n <= 7 ? WD[r.d.getDay()] : r.d.getDate()}</text>`;
    });
    s += `<line pointer-events="none" x1="${pl}" x2="${W - pr}" y1="${y(t.kcal)}" y2="${y(t.kcal)}" stroke="var(--ink)" stroke-width="1.5" stroke-dasharray="5 4"/><text x="${W - pr}" y="${y(t.kcal) - 5}" text-anchor="end" style="fill:var(--ink)">目標 ${r0(t.kcal)}</text>`;
    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="每天熱量長條圖">${s}</svg>`;
    const cap = $("kcalCap");
    const last = [...rows].reverse().find((r) => r.n);
    cap.textContent = last ? capText(last, t) + "（點長條可以看那天吃了什麼）" : "這段期間還沒有飲食紀錄。";
    const show = (e) => {
      const hit = e.target.closest(".hit"); if (!hit) return;
      el.querySelectorAll(".hit.on").forEach((h) => h.classList.remove("on")); hit.classList.add("on");
      cap.textContent = capText(statRows[+hit.dataset.i], t);
    };
    el.onpointerover = show;
    el.onclick = (e) => {
      show(e);
      const r = statRows[+e.target.closest(".hit")?.dataset.i];
      if (r && !r.future) showDay(r.k, true);
    };
  }

  function lineChart(el, rows, pts, unit, color, ref, emptyMsg) {
    if (!pts.length) { el.innerHTML = `<p class="empty">${emptyMsg}</p>`; return; }
    const W = Math.max(260, Math.round(el.clientWidth || 400)), H = 150, pl = 40, pr = 14, pt = 16, pb = 22;
    const idx = Object.fromEntries(rows.map((r, i) => [r.k, i]));
    const n = rows.length, bw = (W - pl - pr) / n;
    const vals = pts.map((p) => p.v).concat(ref != null ? [ref] : []);
    let lo = Math.min(...vals), hi = Math.max(...vals);
    if (hi - lo < 2) { lo -= 1; hi += 1; }
    const padV = (hi - lo) * 0.15; lo = Math.floor(lo - padV); hi = Math.ceil(hi + padV);
    const x = (k) => pl + bw * idx[k] + bw / 2, y = (v) => pt + (H - pt - pb) * (1 - (v - lo) / (hi - lo));
    let s = "";
    [lo, (lo + hi) / 2, hi].forEach((v) => { s += `<line x1="${pl}" x2="${W - pr}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/><text x="${pl - 6}" y="${y(v) + 4}" text-anchor="end">${r1(v)}</text>`; });
    if (ref != null) s += `<line x1="${pl}" x2="${W - pr}" y1="${y(ref)}" y2="${y(ref)}" stroke="var(--ink)" stroke-width="1.5" stroke-dasharray="5 4"/><text x="${W - pr}" y="${y(ref) - 5}" text-anchor="end" style="fill:var(--ink)">目標 ${ref}</text>`;
    if (pts.length > 1) s += `<path d="${pts.map((p, i) => `${i ? "L" : "M"}${x(p.k)},${y(p.v)}`).join(" ")}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
    pts.forEach((p, i) => {
      s += `<circle cx="${x(p.k)}" cy="${y(p.v)}" r="4.5" fill="${color}" stroke="var(--surface)" stroke-width="2"><title>${esc(p.k)}：${esc(p.v)} ${esc(unit)}</title></circle>`;
      if (i === 0 || i === pts.length - 1) s += `<text x="${x(p.k)}" y="${y(p.v) - 9}" text-anchor="middle" style="fill:var(--ink)">${p.v}</text>`;
    });
    const first = rows[0], lastR = rows[rows.length - 1];
    s += `<text x="${pl}" y="${H - 5}">${md(first.d)}</text><text x="${W - pr}" y="${H - 5}" text-anchor="end">${md(lastR.d)}</text>`;
    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${unit === "kg" ? "體重" : "體脂率"}折線圖">${s}</svg>`;
  }

  $("modeWeek").onclick = () => { stat.mode = "week"; stat.offset = 0; store.set("statMode", "week"); renderStats(); };
  $("modeMonth").onclick = () => { stat.mode = "month"; stat.offset = 0; store.set("statMode", "month"); renderStats(); };
  $("prevPeriod").onclick = () => { stat.offset--; renderStats(); };
  $("nextPeriod").onclick = () => { if (stat.offset < 0) { stat.offset++; renderStats(); } };
  let rsz = null;
  window.addEventListener("resize", () => { clearTimeout(rsz); rsz = setTimeout(renderStats, 150); });

  // ---------- Upload ----------
  const status = $("status");
  function setStatus(msg, err) { status.textContent = msg; status.classList.toggle("err", !!err); }

  // Token-saving: separate short prompts, compact JSON, small images, quick tier for labels, cache on.
  // ---------- Reference values (sourced). Photos: zero extra tokens, applied on the page after Claude answers. ----------
  const FOODS=[[["白飯","白米飯"],"白飯","每100g",183,3.1,41,0.3,"tfnd",1],[["饅頭"],"白饅頭","每100g",248,8.1,51.3,1.2,"tfnd",1],[["白吐司","白土司","吐司","土司"],"白吐司(土司)","每100g",289,9.5,48.6,6.3,"tfnd",1],[["全麥吐司","全麥土司"],"全麥吐司(含全穀粉土司)","每100g",292,10,49.2,6.1,"tfnd",1],[["油麵","黃麵"],"油麵(濕)","每100g",163,5.5,31.2,1.8,"tfnd",1],[["烏龍麵"],"烏龍麵(冷凍濕麵)","每100g",129,3.4,28.2,0.3,"tfnd",1],[["地瓜"],"地瓜(黃肉,生)","每100g",121,1.3,27.8,0.2,"tfnd",0],[["馬鈴薯"],"馬鈴薯(生)","每100g",70,2.3,14.9,0,"tfnd",0],[["燕麥"],"燕麥片(乾)","每100g",393,12.3,64.1,9.7,"tfnd",0],[["雞胸"],"雞胸肉(去皮清肉,生)","每100g",119,23.3,0,2.1,"tfnd",0],[["去皮雞腿"],"雞腿肉(去皮去骨,生)","每100g",165,19.8,0,8.9,"tfnd",0],[["里肌"],"豬大里肌(生)","每100g",212,19.2,0,14.4,"tfnd",0],[["豬瘦肉","瘦肉"],"豬後腿瘦肉(生)","每100g",120,21.1,0.3,3.4,"tfnd",0],[["鮭魚"],"鮭魚(大西洋,去皮,生)","每100g",221,20.2,0,14.9,"tfnd",0],[["鯛魚"],"台灣鯛魚片(生)","每100g",110,18.2,2.5,3.6,"tfnd",0],[["蝦仁","白蝦"],"白蝦(去殼,生)","每100g",99,21.3,0,0.9,"tfnd",0],[["雞蛋"],"雞蛋(生)","每100g",135,12.7,1.6,8.9,"tfnd",0],[["水煮蛋","白煮蛋"],"水煮蛋","每100g",144,14,1.7,9.2,"tfnd",1],[["茶葉蛋"],"茶葉蛋","每100g",145,13.7,2.2,9.1,"tfnd",1],[["滷蛋"],"滷蛋","每100g",184,16.4,4.6,11.1,"tfnd",1],[["荷包蛋","煎蛋"],"荷包蛋(加油1小匙)","每100g",192,13,1.6,14.9,"tfnd",1],[["板豆腐","傳統豆腐"],"板豆腐(傳統豆腐)","每100g",96,9.6,1.9,5.5,"tfnd",1],[["豆干"],"五香豆干","每100g",197,19.3,6.2,10.6,"tfnd",1],[["無糖豆漿"],"無糖豆漿","每100g",35,3.6,0.7,1.9,"tfnd",1],[["豆漿"],"含糖豆漿","每100g",60,3.2,9,1.3,"tfnd",1],[["全脂鮮奶","鮮奶","牛奶"],"全脂鮮奶","每100g",63,3.1,4.8,3.6,"tfnd",1],[["低脂鮮奶","低脂牛奶"],"低脂鮮奶","每100g",43,3.3,5,1.1,"tfnd",1],[["優格"],"全脂優格(凝態發酵乳)","每100g",97,3.1,13.6,3.3,"tfnd",1],[["珍珠奶茶全糖","珍奶全糖","珍珠奶茶","珍奶"],"珍珠奶茶(全糖,去冰)","每100g(去冰大杯約700mL)",94,0.2,17.9,2.4,"tfnd",1],[["珍珠奶茶半糖","珍奶半糖"],"珍珠奶茶(半糖,去冰)","每100g(去冰大杯約700mL)",84,0.2,14.5,2.7,"tfnd",1],[["珍珠奶茶微糖","珍奶微糖","珍珠奶茶少糖","珍奶少糖"],"珍珠奶茶(微糖,去冰)","每100g(去冰大杯約700mL)",75,0.2,13.5,2.3,"tfnd",1],[["無糖鮮奶茶","鮮奶茶無糖"],"鮮奶茶(無糖)","每100g",27,2,1.4,1.4,"tfnd",1],[["無糖拿鐵","拿鐵無糖"],"拿鐵(無糖)","每100g",43,3,3.4,2,"tfnd",1],[["高麗菜"],"高麗菜(甘藍,生)","每100g",23,1.3,4.8,0.1,"tfnd",0],[["地瓜葉"],"地瓜葉(生)","每100g",28,3.2,4.4,0.3,"tfnd",0],[["香蕉"],"香蕉(北蕉)","每100g",85,1.5,22.1,0.1,"tfnd",1],[["芭樂"],"芭樂(白肉)","每100g",40,0.7,10.2,0.1,"tfnd",1],[["蘋果"],"蘋果","每100g",51,0.2,13.9,0.1,"tfnd",1],[["木瓜"],"木瓜","每100g",38,0.6,9.9,0.1,"tfnd",1],[["西瓜"],"西瓜(紅肉)","每100g",33,0.8,8,0.1,"tfnd",1],[["鳳梨"],"鳳梨","每100g",53,0.7,13.6,0.1,"tfnd",1],[["柳橙"],"柳橙","每100g",44,0.8,11,0.1,"tfnd",1],[["三角飯糰","御飯糰"],"三角飯糰(肉鬆)","每100g",219,5.8,36.6,5.5,"tfnd",1],[["糯米飯糰","飯糰"],"糯米飯糰","每100g",335,5.9,38.3,17.6,"tfnd",1],[["水餃"],"豬肉水餃(熟,冷凍)","每100g",235,7.2,28.9,10.1,"tfnd",1],[["鍋貼"],"豬肉鍋貼","每100g",238,7.8,26.2,11.3,"tfnd",1],[["廣式蘿蔔糕"],"蘿蔔糕(廣式,未煎)","每100g",111,2.2,20.4,2.3,"tfnd",0],[["蔥油餅"],"蔥油餅","每100g",305,8.3,46.9,9.3,"tfnd",1],[["燒餅"],"燒餅","每100g",323,9.1,51.1,9.1,"tfnd",1],[["油條"],"油條","每100g",551,10.1,37.3,40.2,"tfnd",1],[["火腿蛋三明治"],"火腿蛋三明治","每100g",275,10.9,28.2,13.2,"tfnd",1],[["冷凍雞塊"],"雞塊(冷凍)","每100g",228,15.3,12.6,12.9,"tfnd",0],[["肉粽","粽子"],"肉粽","每100g",235,8.2,30.7,8.8,"tfnd",1],[["擔仔麵"],"擔仔麵(含肉燥,去湯)","每100g",124,4.4,11.9,6.5,"tfnd",1],[["蚵仔煎"],"蚵仔煎(不含醬)","每100g",192,4.9,19.7,10.4,"tfnd",1],[["甜不辣","天婦羅"],"甜不辣(天婦羅)","每100g",176,12.4,21,4.7,"tfnd",1],[["香腸"],"香腸(生)","每100g",354,17,12.3,26.3,"tfnd",0],[["菠蘿麵包"],"菠蘿麵包","每100g",378,9.2,51.5,15,"tfnd",1],[["泡麵"],"泡麵(牛肉口味,乾)","每100g",473,9.6,53.6,24.5,"tfnd",0],[["大麥克"],"麥當勞 大麥克","每份(1個)",496,26,43,25,"ntu",0],[["勁辣雞腿堡"],"麥當勞 勁辣雞腿堡","每份(1個)",461,19,42,24,"ntu",0],[["麥克鷄塊","麥克雞塊","麥當勞雞塊"],"麥當勞 麥克鷄塊","每份(6塊)",316,18,12,22,"ntu",0],[["麥當勞薯條","中薯"],"麥當勞 薯條(中)","每份(中)",313,5,36,17,"ntu",0],[["高麗菜鍋貼"],"高麗菜鍋貼","每顆",60,2,6,2,"ntu",0],[["玉米水餃"],"豬肉玉米水餃","每顆",45,2,6,1,"ntu",0],[["牛肉湯麵","牛肉麵"],"牛肉湯麵(不含牛肉)","每碗",591,22,115,5,"ntu",0],[["肉燥乾麵","乾麵"],"肉燥乾麵(Noodles with ground pork)","每碗",563,20,93,12,"ntu",0],[["炸雞腿飯","炸雞腿便當","雞腿便當","雞腿飯"],"炸雞腿飯","每份",733,44,85,24,"ntu",0],[["滷雞腿飯","滷雞腿便當"],"滷雞腿飯","每份",665,44,85,17,"ntu",0],[["炸排骨飯","排骨便當","排骨飯"],"炸排骨飯","每份",799,43,85,32,"ntu",0],[["雞排飯","雞排便當"],"雞排飯","每份",736,47,74,28,"ntu",0],[["起司蛋餅"],"起司蛋餅","每份",259.1,12.8,25.2,12,"nycu",0],[["培根蛋餅"],"培根蛋餅","每份",295,13.2,25.9,15.5,"nycu",0],[["蘿蔔糕"],"蘿蔔糕(早餐店)","每份(339g)",459,14.1,69.6,13.8,"nycu",0],[["早餐店奶茶","鮮奶茶","奶茶"],"早餐店奶茶","每杯(350g)",300.5,6,54.5,6.5,"nycu",0],[["豬排堡"],"里肌豬排堡","每個",435.5,21.6,47,18,"nycu",0],[["鐵板麵"],"鐵板麵(義大利醬)","每份",726.8,17.3,71.9,36.8,"nycu",0],[["蔥抓餅"],"蔥抓餅加荷包蛋","每份",360.6,13.7,40.9,15.9,"nycu",0]];
  const SRC = {
    tfnd: ["衛福部食品營養成分資料庫", "https://consumer.fda.gov.tw/Food/TFND.aspx?nodeID=178"],
    ntu: ["臺大膳食協調委員會 校園餐廳營養標示", "https://meals.ntu.edu.tw/CampusDining/cal/activitycenter"],
    nycu: ["陽明交大總務處 校園早餐店營養分析", "https://ga.nycu.edu.tw/userfiles/gach/files/20231227133959095.pdf"]
  };
  const FOOD_KEYS = FOODS.flatMap((r) => r[0].map((k) => [k, r])).sort((a, b) => b[0].length - a[0].length);
  const norm = (t) => String(t || "").replace(/[\s()（）、,，・．.]/g, "");
  const matchFood = (name) => { const n = norm(name); const hit = FOOD_KEYS.find(([k]) => n.includes(k)); return hit ? hit[1] : null; };
  function refLines(text) {
    let n = norm(text); const seen = new Set(), out = [];
    for (const [k, r] of FOOD_KEYS) if (n.includes(k)) { n = n.split(k).join("|"); if (!seen.has(r)) { seen.add(r); out.push(`${r[1]}｜${r[2]}｜${r[3]}kcal P${r[4]} C${r[5]} F${r[6]}`); } }
    return out.slice(0, 8);
  }
  function applyRef(d) {
    const stated = /標示/.test(d.notes || "");
    d.items.forEach((it) => {
      const r = matchFood(it.name); if (!r) return;
      const g = Number(it.g) || 0, n = norm(it.name);
      // Processed variants (鳳梨酥, 蘋果汁, 鮮奶茶…) are different foods: never apply the plain food's values.
      const variant = /酥|派|蛋糕|塔|醬|汁|冰沙|奶昔|果凍|布丁|牛奶糖/.test(n) || (/鮮奶|牛奶|豆漿/.test(r[1]) && /茶|咖啡|拿鐵/.test(n));
      if (r[8] && g > 0 && !stated && !variant) {
        const k = g / 100;
        it.kcal = Math.round(r[3] * k); it.protein_g = Math.round(r[4] * k * 10) / 10; it.carbs_g = Math.round(r[5] * k * 10) / 10; it.fat_g = Math.round(r[6] * k * 10) / 10;
        it.src = r[7]; it.ref = `${r[1]}，${r[2]}換算 ${g} g`;
      } else if (d.kind === "text" && !r[8]) { it.src = r[7]; it.ref = `${r[1]}（${r[2]}）`; }
    });
  }

  const SHAPE = (tips) => `{"is_food":true,"title":"","summary":"","confidence":"高|中|低","items":[{"name":"","portion":"","g":0,"kcal":0,"protein_g":0,"carbs_g":0,"fat_g":0,"fiber_g":0,"sodium_mg":0}],"notes":""${tips ? ',"tips":["最多 2 條、各 20 字內"]' : ""}}`;
  const PROMPT = (note, kind, tips) => (kind === "text"
    ? `使用者描述吃了：「${note}」。估算每樣食物與飲料的營養（台灣常見份量與做法；有寫店名或熱量就照用）。${(() => { const L = refLines(note); return L.length ? `可對應的參考值（名稱｜基準｜營養）請優先採用並依份量換算：\n${L.join("\n")}\n` : ""; })()}portion 如「約 1 碗 200 g」；g=可食重量公克；summary、notes 各 20 字內。`
    : kind === "label"
    ? `讀這張營養標示，數字照抄不估算。預設吃 1 份${note ? `，但使用者說：「${note}」，請按比例換算` : ""}。title=品名；portion 如「1 份（185 公克）」；notes 寫「本包裝含 N 份」；標示沒有的欄位填 null；confidence 填「高」。`
    : `估算照片中每樣食物與飲料的營養（台灣常見份量與做法，含油、醬、含糖飲料）${note ? `。使用者說：「${note}」` : ""}。portion 如「約 1 碗 200 g」；g=可食重量公克（飲料填毫升）；summary、notes 各 20 字內；若畫面寫了熱量（菜單、官網、店家截圖），kcal 照用標示值，蛋白質、碳水、脂肪依食物類型估算，並讓 蛋白質×4＋碳水×4＋脂肪×9 約等於該熱量，notes 註明「熱量為標示值，營養素為估算」；沒有食物則 is_food=false、items 空。`)
    + `繁體中文。只回 JSON：${SHAPE(tips)}`;

  let kind = "meal";
  const STEP2 = {
    meal: ["打開上面任一個 AI，貼上提示詞，附上餐點照片後送出", "用 App 或網頁都可以，照片直接在 AI 裡拍或選。菜單、店家截圖也可以。"],
    label: ["打開上面任一個 AI，貼上提示詞，附上營養標示照片後送出", "拍清楚包裝上的「營養標示」那一塊就好。"],
    text: ["打開上面任一個 AI，貼上提示詞後送出", "打字模式不用附照片。"]
  };
  function setKind(k) {
    kind = k;
    [["meal", "kindMeal"], ["label", "kindLabel"], ["text", "kindText"]].forEach(([v, id]) => $(id).setAttribute("aria-pressed", String(v === k)));
    const isText = k === "text";
    $("noteWrap").hidden = isText; $("textWrap").hidden = !isText;
    $("step2").textContent = STEP2[k][0]; $("step2note").textContent = STEP2[k][1];
    refreshPrompt();
  }
  $("kindMeal").onclick = () => setKind("meal");
  $("kindLabel").onclick = () => setKind("label");
  $("kindText").onclick = () => setKind("text");

  const PROJECT_INST = `你是「小卡路里」的熱量估算助手。我每次傳照片或文字，你都只回一段 JSON（可以放在 json 程式碼區塊裡），不要其他說明文字，不要用工具、不要建立檔案、畫布或 artifact。JSON 一律用半形符號，數字欄位只填數字不加單位。文字內容用繁體中文。

依我傳的內容判斷 kind：
- meal（餐點照片、菜單、店家截圖）：估算照片中每樣食物與飲料的營養（台灣常見份量與做法，含油、醬、含糖飲料）。portion 如「約 1 碗 200 g」；g=可食重量公克（飲料填毫升）。若畫面寫了熱量，kcal 照用標示值，蛋白質、碳水、脂肪依食物類型估算，並讓 蛋白質×4＋碳水×4＋脂肪×9 約等於該熱量，notes 註明「熱量為標示值，營養素為估算」。沒有食物則 is_food=false、items 空。
- label（營養標示）：數字照抄不估算。預設吃 1 份，我有說吃多少就按比例換算。title=品名；portion 如「1 份（185 公克）」；notes 寫「本包裝含 N 份」；標示沒有的欄位填 null；confidence 填「高」。
- text（只有打字描述）：估算每樣食物與飲料的營養（台灣常見份量與做法；有寫店名或熱量就照用）。portion 如「約 1 碗 200 g」；g=可食重量公克。
我額外寫的補充（例如「飯只吃一半」）要納入計算。summary、notes 各 20 字內。

格式：{"kind":"meal|label|text","is_food":true,"title":"","summary":"","confidence":"高|中|低","items":[{"name":"","portion":"","g":0,"kcal":0,"protein_g":0,"carbs_g":0,"fat_g":0,"fiber_g":0,"sodium_mg":0}],"notes":"","tips":["最多 2 條、各 20 字內的飲食建議"]}

例外：如果是體重機 App 截圖，改回這個格式（age 只填實際年齡，身體年齡不算；target_weight_kg 取「標準體重」或「目標體重」；看不到填 null）：
{"measured_date":"YYYY-MM-DD","weight_kg":null,"body_fat_pct":null,"bmr_kcal":null,"bmi":null,"height_cm":null,"age":null,"sex":"f|m","target_weight_kg":null}`;
  ["copyInst", "copyInst2"].forEach((id) => {
    $(id).onclick = async () => {
      const ok = await copyText(PROJECT_INST);
      $(id).textContent = ok ? "已複製 ✓" : "複製失敗，請看詳細教學的方法二";
      setTimeout(() => { $(id).textContent = "複製小卡指示"; }, 3000);
    };
  });
  const CHAT = "（請直接回答，不要用工具或建立檔案，回覆只要一段 JSON。）\n";
  function buildPrompt() {
    const tips = $("wantTips").checked;
    return kind === "text"
      ? PROMPT($("textInput").value.trim().slice(0, 500), "text", tips) + CHAT
      : PROMPT($("note").value.trim(), kind, tips) + CHAT;
  }
  function refreshPrompt() {
    const p = buildPrompt();
    $("promptPeek").textContent = p;
    $("openClaude").href = "https://claude.ai/new?q=" + encodeURIComponent(p);
    $("openGPT").href = "https://chatgpt.com/?q=" + encodeURIComponent(p);
  }
  ["note", "textInput"].forEach((id) => $(id).addEventListener("input", refreshPrompt));
  $("wantTips").addEventListener("change", refreshPrompt);

  // Synchronous copy: finishes inside the tap, before a link switches apps and the page loses focus (iPhone needs this).
  function copySync(t) {
    let ta;
    try {
      ta = document.createElement("textarea");
      ta.value = t; ta.readOnly = false; ta.contentEditable = "true";
      ta.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;font-size:16px;";
      document.body.appendChild(ta);
      ta.focus({ preventScroll: true });
      const r = document.createRange(); r.selectNodeContents(ta);
      const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r);
      ta.setSelectionRange(0, t.length);
      const ok = document.execCommand("copy");
      sel.removeAllRanges();
      return ok;
    } catch { return false; } finally { ta?.remove(); }
  }
  async function copyText(t) {
    if (copySync(t)) return true;
    try { await navigator.clipboard.writeText(t); return true; } catch { return false; }
  }
  $("copyPrompt").onclick = async () => {
    if (kind === "text" && !$("textInput").value.trim()) { setStatus("請先輸入吃了什麼，例如「雞腿便當＋無糖綠茶」。", true); return; }
    refreshPrompt();
    if (await copyText(buildPrompt())) setStatus(kind === "text" ? "已複製！到 AI 貼上送出，回來按「一鍵貼上並記錄」。" : "已複製！到 AI 貼上、附上照片送出，回來按「一鍵貼上並記錄」。");
    else { $("promptPeek").closest("details").open = true; setStatus("這個瀏覽器不讓網頁複製，請長按下方的提示詞全選複製。", true); }
  };

  // AI buttons: always copy the prompt first (apps may drop the prefill link).
  [["openClaude", "Claude"], ["openGPT", "ChatGPT"]].forEach(([id, name]) => {
    $(id).addEventListener("click", (e) => {
      if (kind === "text" && !$("textInput").value.trim()) { e.preventDefault(); setStatus("請先輸入吃了什麼，例如「雞腿便當＋無糖綠茶」。", true); return; }
      refreshPrompt();
      const p = buildPrompt();
      let ok = copySync(p);
      if (!ok && navigator.clipboard) { navigator.clipboard.writeText(p).catch(() => {}); ok = true; }
      setStatus(ok
        ? `已複製提示詞！到 ${name} 在輸入框長按「貼上」${kind === "text" ? "" : "，再附上照片"}送出，回來按「一鍵貼上並記錄」。`
        : `這個瀏覽器不讓網頁複製，請先按「複製不了？」那行，長按全選提示詞複製，再到 ${name} 貼上。`, !ok);
    });
  });

  // Pull the JSON object out of a chat reply (code fences, extra words around it are fine).
  function parseAnswer(t) {
    t = String(t || "")
      .replace(/[​-‍﻿]/g, "")
      // Phones (e.g. ChatGPT on Android) can copy pretty-printed JSON with non-breaking or other Unicode spaces,
      // which JSON.parse rejects; turn them into normal spaces.
      .replace(/[\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]/g, " ")
      .replace(/```[a-zA-Z]*/g, "\n")
      .replace(/[“”＂]/g, '"').replace(/[‘’]/g, "'");
    if (!/[{]/.test(t)) t = t.replace(/｛/g, "{").replace(/｝/g, "}").replace(/：/g, ":").replace(/，/g, ",").replace(/［/g, "[").replace(/］/g, "]");
    // Raw line breaks or tabs inside a "string" (some apps wrap long text when copying) make JSON.parse fail.
    const fixStrings = (y) => { let out = "", str = false, esc = false; for (const c of y) { if (str) { if (esc) esc = false; else if (c === "\\") esc = true; else if (c === '"') str = false; else if (c < " ") { out += " "; continue; } } else if (c === '"') str = true; out += c; } return out; };
    // ChatGPT on Android copies replies as Markdown, escaping brackets and such: "items": \[ {...} \]
    const unMd = (y) => y.replace(/\\([[\]_*#()\-{}<>!+.|`~])/g, "$1");
    const tryParse = (x) => {
      const fixes = [(y) => y, fixStrings, (y) => fixStrings(unMd(y)), (y) => fixStrings(unMd(y)).replace(/,\s*([}\]])/g, "$1"), (y) => y.replace(/,\s*([}\]])/g, "$1"), (y) => y.replace(/\/\/[^\n"]*$/gm, "").replace(/,\s*([}\]])/g, "$1").replace(/:\s*NaN/g, ": null")];
      for (const f of fixes) { try { const v = JSON.parse(f(x)); if (v && typeof v === "object" && !Array.isArray(v)) return v; } catch {} }
      return null;
    };
    // Each balanced {...} block, string-aware; keep the first one that looks like our data.
    const blocks = [];
    for (let i = t.indexOf("{"); i >= 0 && blocks.length < 20; i = t.indexOf("{", i + 1)) {
      let depth = 0, str = false, esc = false;
      for (let j = i; j < t.length; j++) {
        const c = t[j];
        if (str) { if (esc) esc = false; else if (c === "\\") esc = true; else if (c === '"') str = false; continue; }
        if (c === '"') str = true;
        else if (c === "{") depth++;
        else if (c === "}" && --depth === 0) { blocks.push(t.slice(i, j + 1)); i = j; break; }
      }
    }
    let first = null;
    for (const blk of blocks) {
      const v = tryParse(blk); if (!v) continue;
      if (Array.isArray(v.items) || "weight_kg" in v || "body_fat_pct" in v) return normalize(v);
      first = first || v;
    }
    // Outer object still broken: rebuild it from the item objects that do parse.
    if (!first) {
      const items = blocks.map(tryParse).filter((v) => v && "kcal" in v && ("name" in v || "portion" in v));
      if (items.length) {
        const title = (t.match(/"title"\s*:\s*"([^"]*)"/) || [])[1], summary = (t.match(/"summary"\s*:\s*"([^"]*)"/) || [])[1];
        return normalize({ is_food: true, title: title || items[0].name, summary: summary || "", items });
      }
    }
    const a = t.indexOf("{"), b = t.lastIndexOf("}");
    return first ? normalize(first) : (a >= 0 && b > a ? normalize(tryParse(t.slice(a, b + 1))) : null);
  }
  // Short hint for debugging a failed paste: length, where JSON.parse stopped, and the odd characters there.
  function parseDiag(raw) {
    const a = raw.indexOf("{"), b = raw.lastIndexOf("}"), body = a >= 0 && b > a ? raw.slice(a, b + 1) : raw;
    let where = "";
    try { JSON.parse(body); } catch (e) { const m = String(e.message).match(/position (\d+)/); const i = m ? +m[1] : -1; where = i >= 0 ? `@${i} ` + [...body.slice(Math.max(0, i - 2), i + 3)].map((c) => c.charCodeAt(0).toString(16)).join(" ") : String(e.message).slice(0, 40); }
    return `長度 ${raw.length}，${b > a ? "有" : "沒有"}結尾 }，${where}`;
  }
  // Numbers may come back as "300 kcal" or "約 20"; keep just the number.
  function normalize(v) {
    if (!v) return v;
    const num = (x) => (typeof x === "number" ? x : x == null || x === "" ? x : (m => (m ? parseFloat(m[0]) : null))(String(x).replace(/,/g, "").match(/-?\d+(\.\d+)?/)));
    if (Array.isArray(v.items)) v.items.forEach((it) => { if (it && typeof it === "object") ["g", "kcal", "protein_g", "carbs_g", "fat_g", "fiber_g", "sodium_mg"].forEach((k) => { if (k in it) it[k] = num(it[k]); }); });
    ["weight_kg", "body_fat_pct", "bmr_kcal", "bmi", "height_cm", "age", "target_weight_kg"].forEach((k) => { if (k in v) v[k] = num(v[k]); });
    return v;
  }

  // Parse a pasted Claude reply, show it, and add it to today's log in one go.
  function handleAnswer(raw) {
    raw = String(raw || "").trim();
    if (!raw) { setStatus("剪貼簿是空的。請先在 AI 的回答下方按「複製」。", true); return false; }
    const data = parseAnswer(raw);
    if (data && typeof data === "object" && !Array.isArray(data.items) && ("weight_kg" in data || "body_fat_pct" in data)) {
      fillScan(data);
      setStatus("這是體重機的數據，已經填到「我一天需要多少」那一區了。");
      return true;
    }
    if (!data || typeof data !== "object") { setStatus(`讀不到 AI 的結果。請確認複製的是整段回答（要包含 { 和 }），或跟 AI 說「只回 JSON」再複製一次。剪貼簿裡讀到的開頭是：「${raw.replace(/\s+/g, " ").slice(0, 40)}${raw.length > 40 ? "…" : ""}」（技術資訊：${parseDiag(raw)}）`, true); return false; }
    if (data.is_food === false) { setStatus("AI 說這張照片裡看不到食物，換一張試試。", true); return false; }
    data.items = (Array.isArray(data.items) ? data.items : []).filter((it) => it && typeof it === "object");
    if (!data.items.length) { setStatus("結果裡沒有食物項目，請 AI 再分析一次。", true); return false; }
    delete data.sample; delete data.faved;
    data.kind = ["meal", "label", "text"].includes(data.kind) ? data.kind : kind;
    if (data.kind !== "label") applyRef(data);
    const sig = JSON.stringify(data.items);
    if (sig === lastLogged) { current = current || data; renderResult(); setStatus("這筆剛剛已經記過了。要記新的一餐，請先複製 AI 新的回答。", true); return false; }
    data.logged = true;
    current = data;
    addMeal({ date: today(), at: Date.now(), title: String(data.title || "一餐").slice(0, 60), kind: data.kind, ...totals(data.items) });
    lastLogged = sig; store.set("last-logged", sig);
    setStatus(`已記錄「${String(data.title || "一餐").slice(0, 30)}」${r0(totals(data.items).kcal)} kcal！記錯了可以在「今天吃了什麼」按刪除。`);
    $("result").scrollIntoView({ behavior: "smooth", block: "start" });
    return true;
  }
  let lastLogged = store.get("last-logged", null);
  $("go").onclick = () => { if (handleAnswer($("answer").value)) $("answer").value = ""; };
  $("oneTap").onclick = async () => {
    let t = null;
    try { t = await navigator.clipboard.readText(); } catch {}
    if (t == null) {
      $("manualWrap").open = true; $("answer").focus();
      setStatus("這個瀏覽器不讓網頁讀剪貼簿，請在下面的框長按選「貼上」，再按「送出並記錄」。", true);
      return;
    }
    handleAnswer(t);
  };

  // ---------- Scale screenshot ----------
  const SCAN_PROMPT = `讀這張體重機 App 截圖的數值。age 只填實際年齡（身體年齡不算）；target_weight_kg 取「標準體重」或「目標體重」；看不到填 null。只回 JSON：{"measured_date":"YYYY-MM-DD","weight_kg":null,"body_fat_pct":null,"bmr_kcal":null,"bmi":null,"height_cm":null,"age":null,"sex":"f|m","target_weight_kg":null}`;
  $("scanCopy").onclick = async () => {
    $("scanPaste").hidden = false;
    const ok = await copyText(SCAN_PROMPT + CHAT);
    $("scanStatus").classList.remove("err");
    $("scanStatus").textContent = ok ? "已複製讀截圖提示詞，到 AI 貼上並附上截圖。" : "無法複製，請手動輸入數字。";
  };
  $("scanGo").onclick = () => {
    const st = $("scanStatus");
    const d = parseAnswer($("scanAnswer").value);
    if (!d) { st.classList.add("err"); st.textContent = "讀不到結果，請確認整段回答都有貼上。"; return; }
    fillScan(d);
  };
  function fillScan(d) {
    const st = $("scanStatus");
    st.classList.remove("err");
    {
      const filled = [];
      const put = (id, v, name) => { if (v != null && isFinite(+v) && +v > 0) { $(id).value = Math.round(+v * 10) / 10; filled.push(name); } };
      put("weight", d.weight_kg, "體重");
      put("bodyfat", d.body_fat_pct, "體脂率");
      put("bmrScale", d.bmr_kcal, "基礎代謝");
      put("age", d.age, "年齡");
      put("targetWeight", d.target_weight_kg, "目標體重");
      let hcm = +d.height_cm;
      if (!(hcm > 0) && +d.bmi > 0 && +d.weight_kg > 0) hcm = Math.sqrt(+d.weight_kg / +d.bmi) * 100;
      put("height", hcm, "身高");
      if (d.sex === "f" || d.sex === "m") $("sex").value = d.sex;
      renderTargets();
      let saved = "";
      if (+d.weight_kg > 0) {
        const date = /^\d{4}-\d{2}-\d{2}$/.test(d.measured_date || "") && d.measured_date <= today() ? d.measured_date : today();
        saveBody({ date, at: Date.now(), weight: r1(d.weight_kg), bodyfat: +d.body_fat_pct > 0 ? r1(d.body_fat_pct) : null, bmr: +d.bmr_kcal > 0 ? r0(d.bmr_kcal) : null });
        saved = `已記錄 ${date} 的體重。`;
      }
      st.textContent = filled.length ? `已填入：${filled.join("、")}。${saved}請確認一下數字是否正確。` : "截圖裡讀不到數值，請手動輸入。";
      if (filled.length) { $("scanAnswer").value = ""; $("scanPaste").hidden = true; }
    }
  }

  // Mascot: 小卡 (border collie photo) or the owner's 上班族橘貓 sticker (named Oscar).
  const DOG_SRC = $("mascotImg").src;
  const MASCOTS = {
    dog: { hello: "汪！我是邊境牧羊犬小卡，今天吃了什麼，拍給我看看吧。",
      good: (l, p) => `汪！今天還可以吃 ${l} kcal${p}，小卡幫你顧著～`,
      cry: (o) => `嗚…今天多了 ${o} kcal。沒關係，帶小卡去散步走一走，明天再加油！`,
      done: "汪！小卡幫你算好熱量、記進今天了 ✓", flowImg: "/icon-192.png", theme: "xiaoka" },
    cat: { hello: "喵～我是 Oscar，今天吃了什麼，拍給我看看吧。",
      good: (l, p) => `喵～今天還可以吃 ${l} kcal${p}，Oscar 幫你顧著～`,
      cry: (o) => `喵嗚…今天多了 ${o} kcal。沒關係，起來伸個懶腰走一走，明天再加油！`,
      done: "喵～Oscar 幫你算好熱量、記進今天了 ✓", flowImg: "/mascots/cat-look.webp", theme: "tea",
      img: { hello: "/mascots/cat-look.webp", good: "/mascots/cat-look.webp", cry: "/mascots/cat-look.webp" } }
  };
  MASCOTS.dog.img = { hello: DOG_SRC, good: DOG_SRC, cry: DOG_SRC };
  const getMascot = () => (document.documentElement.dataset.mascot === "cat" ? "cat" : "dog");
  function setMascot(m, save) {
    if (!Object.prototype.hasOwnProperty.call(MASCOTS, m)) return;
    document.documentElement.dataset.mascot = m;
    try { localStorage.setItem("mascot", m); } catch {}
    document.querySelectorAll(".mascotpick button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.m === m)));
    $("flowDoneImg").src = MASCOTS[m].flowImg; $("flowDoneSay").textContent = MASCOTS[m].done;
    if (save) { setColor(MASCOTS[m].theme, false); saveProfileCloud(); renderAll(); }
  }
  document.querySelectorAll(".mascotpick button").forEach((b) => b.addEventListener("click", () => setMascot(b.dataset.m, true)));
  // Theme colour picker (remembered; synced with the profile when logged in).
  const THEME_META = { mint: "#127e6c", tea: "#9a5b2e", xiaoka: "#2f2a26" };
  const getColor = () => document.documentElement.dataset.color || "xiaoka";
  function setColor(c, save) {
    if (!Object.prototype.hasOwnProperty.call(THEME_META, c)) return;
    document.documentElement.dataset.color = c;
    try { localStorage.setItem("color", c); } catch {}
    document.querySelector('meta[name="theme-color"]').content = THEME_META[c];
    document.querySelectorAll(".colorpick button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.c === c)));
    if (save) { saveProfileCloud(); renderAll(); }
  }
  document.querySelectorAll(".colorpick button").forEach((b) => b.addEventListener("click", () => setColor(b.dataset.c, true)));
  setColor(getColor(), false);
  // Home-screen install: hide the guide when already installed; offer a one-tap install where the browser allows it (Android Chrome).
  (() => {
    const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
    if (standalone) { $("pwaDone").hidden = false; $("pwaSteps").hidden = true; return; }
    let deferred = null;
    window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferred = e; $("pwaInstall").hidden = false; });
    $("pwaInstall").onclick = async () => { if (!deferred) return; deferred.prompt(); await deferred.userChoice.catch(() => {}); deferred = null; $("pwaInstall").hidden = true; };
  })();
  setMascot(getMascot(), false);
  // ---------- Save a tab as an image ----------
  // Drawn on a canvas (not a screenshot) so the card looks the same on every phone and computer.
  const PIC = { kind: null, blob: null, url: null, fname: "", timer: 0, seq: 0 };
  const PW = 1080, PM = 44, PP = 56, PX = PM + PP, PCW = PW - PX * 2;
  const isTouch = matchMedia("(pointer: coarse)").matches;
  const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const canShareFiles = (() => { try { return isTouch && !!navigator.canShare && navigator.canShare({ files: [new File(["x"], "x.png", { type: "image/png" })] }); } catch { return false; } })();
  const dateFull = (k) => { const d = new Date(k + "T00:00:00"); return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}（${WD[d.getDay()]}）`; };
  const kfmt = (v) => r0(Math.abs(v)).toLocaleString();

  function picColors() {
    const probe = document.createElement("i"); probe.style.display = "none"; document.body.appendChild(probe);
    const c1 = document.createElement("canvas"); c1.width = c1.height = 1;
    const x = c1.getContext("2d", { willReadFrequently: true });
    const get = (v) => {
      probe.style.color = `var(--${v})`;
      x.clearRect(0, 0, 1, 1); x.fillStyle = "#000"; x.fillStyle = getComputedStyle(probe).color; x.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = x.getImageData(0, 0, 1, 1).data; return `rgba(${r},${g},${b},${(a / 255).toFixed(3)})`;
    };
    const C = {};
    ["bg", "surface", "ink", "line", "accent", "accent-ink", "accent-soft", "warn", "warn-soft", "fill", "hi", "bar", "protein", "carbs", "fat"].forEach((k) => { C[k] = get(k); });
    probe.remove(); return C;
  }
  function rrect(ctx, x, y, w, h, r) {
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function fitText(ctx, s, maxW) {
    s = String(s); if (ctx.measureText(s).width <= maxW) return s;
    while (s.length > 1 && ctx.measureText(s + "…").width > maxW) s = s.slice(0, -1);
    return s + "…";
  }
  function wrapText(ctx, s, maxW) {
    const lines = []; let cur = "";
    for (const ch of String(s)) { if (ctx.measureText(cur + ch).width > maxW && cur) { lines.push(cur); cur = ch; } else cur += ch; }
    if (cur) lines.push(cur); return lines;
  }
  function paw(ctx, x, y, s, color) {
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.ellipse(x, y + s * 0.28, s * 0.36, s * 0.3, 0, 0, Math.PI * 2); ctx.fill();
    [[-0.42, -0.12], [-0.15, -0.38], [0.15, -0.38], [0.42, -0.12]].forEach(([dx, dy]) => { ctx.beginPath(); ctx.ellipse(x + dx * s, y + dy * s, s * 0.14, s * 0.17, 0, 0, Math.PI * 2); ctx.fill(); });
  }

  // Drawing context with the fonts and colours of the current theme.
  function picKit(ctx, C) {
    const F = { d: cssVar("--font-display"), b: cssVar("--font-body"), n: cssVar("--font-num") };
    const font = (px, kind = "b", w = 400) => { ctx.font = `${w} ${px}px ${F[kind]}`; };
    const text = (s, x, y, o = {}) => {
      font(o.px || 28, o.kind || "b", o.w || 400); ctx.fillStyle = o.color || C.ink; ctx.textAlign = o.align || "left"; ctx.textBaseline = "alphabetic";
      const t = o.max ? fitText(ctx, s, o.max) : String(s); ctx.fillText(t, x, y); return ctx.measureText(t).width;
    };
    const width = (s, px, kind = "b", w = 400) => { font(px, kind, w); return ctx.measureText(String(s)).width; };
    const heading = (s, y) => { text(s, PX, y + 40, { px: 36, kind: "d", w: 700 }); return y + 66; };
    const badge = (ch, x, y, bg) => { // y = top; returns width
      const w = Math.max(40, width(ch, 24, "d", 700) + 22);
      ctx.fillStyle = bg || C.accent; rrect(ctx, x, y, w, 40, 20); ctx.fill();
      text(ch, x + w / 2, y + 29, { px: 24, kind: "d", w: 700, color: C["accent-ink"], align: "center" }); return w;
    };
    // Nutrient bars: [name, value, target, unit, colour, warnWhenOver]
    // Two lines per nutrient: name + % on the left, "eaten / target unit" on the right, full-width bar below.
    const bars = (rows, y) => {
      rows.forEach(([k, v, max, u, c, warnOver]) => {
        const pct = max ? (v / max) * 100 : 0, over = warnOver && pct > 100, col = over ? C.warn : C.ink;
        text(k, PX, y + 32, { px: 28, w: 700, max: 100 });
        text(`${r0(pct)}%`, PX + 112, y + 32, { px: 26, kind: "n", w: 600, color: over ? C.warn : C.hi });
        const tail = ` / ${r0(max).toLocaleString()} ${u}`, tw = width(tail, 22);
        text(tail, PX + PCW, y + 32, { px: 22, align: "right", color: col });
        text(r0(v).toLocaleString(), PX + PCW - tw, y + 33, { px: 32, kind: "n", w: 600, align: "right", color: col });
        ctx.fillStyle = C["accent-soft"]; rrect(ctx, PX, y + 48, PCW, 24, 12); ctx.fill();
        if (pct > 0) { ctx.fillStyle = over ? C.warn : c; rrect(ctx, PX, y + 48, Math.max(24, (PCW * Math.min(100, pct)) / 100), 24, 12); ctx.fill(); }
        y += 96;
      });
      return y;
    };
    return { F, font, text, width, heading, badge, bars };
  }
  function cssVar(n) { return getComputedStyle(document.documentElement).getPropertyValue(n).trim(); }

  // 存圖的頭貼：圓形（使用者 12/16 改回圓的）。圖由使用者在「存成圖片」視窗挑（AVATARS）。
  function drawHeader(ctx, K, C, img, title, sub) {
    const y = PX, s = 128;
    ctx.save(); ctx.beginPath(); ctx.arc(PX + s / 2, y + s / 2, s / 2, 0, Math.PI * 2); ctx.closePath();
    ctx.fillStyle = C["accent-soft"]; ctx.fill(); ctx.clip();
    if (img && img.naturalWidth) {
      const m = Math.min(img.naturalWidth, img.naturalHeight);
      try { ctx.drawImage(img, (img.naturalWidth - m) / 2, (img.naturalHeight - m) / 2, m, m, PX, y, s, s); } catch {}
    }
    ctx.restore();
    ctx.lineWidth = 6; ctx.strokeStyle = C.accent; ctx.beginPath(); ctx.arc(PX + s / 2, y + s / 2, s / 2 - 3, 0, Math.PI * 2); ctx.stroke();
    const tx = PX + s + 32, tw = PCW - s - 32;
    let px = 60; while (px > 36 && K.width(title, px, "d", 700) > tw) px -= 2;
    K.text(title, tx, y + 64, { px, kind: "d", w: 700, max: tw });
    K.text(sub, tx, y + 112, { px: 30, max: tw });
    return y + s + 44;
  }
  // QR code for https://xiaoka-calorie.vercel.app/ (version 3, level M), precomputed so no QR library or
  // outside service is needed. Each entry is one row of 29 modules as a hex bitmask, leftmost module = highest bit.
  const QR = ["1fc94f7f", "10528741", "1746245d", "1748865d", "175b925d", "104a6741", "1fd5557f", "00062a00", "154e1b12", "09b2a9c9", "00c74127", "06a1dc52", "054178cb", "16374dc9", "18709c7b", "011d292a", "1b430b4b", "0ea799cd", "15c75db3", "0c34ef3a", "17dc4bf0", "00115b17", "1fc8835b", "104f2d1b", "175c19f1", "174d9037", "17541139", "10479ba2", "1fddff8b"];
  // Light tile + theme ink when the card is light; on a dark card keep a cream tile with dark ink so phones still scan it.
  function lum(c) { const [r, g, b] = (c.match(/[\d.]+/g) || [255, 255, 255]).map(Number); return 0.299 * r + 0.587 * g + 0.114 * b; }
  function drawQR(ctx, x, y, size, C) {
    const n = QR.length, quiet = 2, m = Math.floor(size / (n + quiet * 2)), full = m * (n + quiet * 2);
    const light = lum(C.surface) > 160 && lum(C.ink) < 90;
    ctx.fillStyle = light ? C.surface : "#fffdf9"; rrect(ctx, x, y, full, full, 22); ctx.fill();
    ctx.fillStyle = light ? C.ink : "#1a1816";
    QR.forEach((hex, r) => {
      const bits = parseInt(hex, 16);
      for (let c = 0; c < n; c++) if ((bits / 2 ** (n - 1 - c)) & 1) ctx.fillRect(x + (quiet + c) * m, y + (quiet + r) * m, m, m);
    });
    return full;
  }
  // Footer sits in a soft rounded panel (same style as the body-data cells) with the QR as a tile inside it,
  // instead of a bare white square next to the text.
  function drawFooter(ctx, K, C, y) {
    y += 20;
    const pad = 22, qsz = 198, ph = qsz + pad * 2;
    ctx.fillStyle = C["accent-soft"]; rrect(ctx, PX, y, PCW, ph, 30); ctx.fill();
    ctx.globalAlpha = 0.5; ctx.fillStyle = C.surface; ctx.fill(); ctx.globalAlpha = 1;   // 底板淡一點：accent-soft 和卡片底色各半
    const qs = drawQR(ctx, PX + PCW - pad - qsz, y + pad, qsz, C);
    const tx = PX + 34, tmax = PCW - qs - pad - 34 - 30, ty = y + (ph - 150) / 2;
    paw(ctx, tx + 18, ty + 26, 34, C.accent);
    K.text("小卡路里", tx + 50, ty + 40, { px: 38, kind: "d", w: 700 });
    K.text("拍照記熱量，掃 QR Code 一起用", tx, ty + 96, { px: 26, w: 700, max: tmax });
    K.text("xiaoka-calorie.vercel.app", tx, ty + 138, { px: 24, kind: "n", max: tmax });
    return y + ph;
  }

  // Calorie bar with 基 / 每 above and 建 below, same layout as on the page.
  function drawKbar(ctx, K, C, y, tg, ate) {
    const lim = tg.kcal, max = Math.max(lim * 1.3, tg.tdee * 1.3, ate * 1.06) || 1, pos = (v) => PX + (Math.min(v, max) / max) * PCW;
    const marks = [{ k: "bmr", v: tg.bmr, name: "基" }, { k: "tdee", v: tg.tdee, name: "每" }, { k: "lim", v: lim, name: "建" }];
    marks.forEach((m) => { m.w = 40 + 10 + K.width(kfmt(m.v), 30, "n", 600) + 8 + K.width("kcal", 22); });
    const place = (list) => {
      const rows = [], sorted = [...list].sort((a, b) => a.v - b.v);
      sorted.forEach((m, i) => {
        const x = pos(m.v);
        let side = sorted.length > 1 ? (i === 0 ? "l" : "r") : "c";
        if (side === "l" && x - m.w - 6 < PX) side = "r";
        if (side === "r" && x + 6 + m.w > PX + PCW) side = "l";
        let L = side === "l" ? x - m.w - 6 : side === "r" ? x + 6 : x - m.w / 2;
        L = Math.max(PX, Math.min(L, PX + PCW - m.w)); const R = L + m.w;
        let l = 0; while ((rows[l] || []).some(([a, b]) => L < b + 12 && R > a - 12)) l++;
        (rows[l] = rows[l] || []).push([L, R]); m.l = l; m.L = L;
      });
      return rows.length;
    };
    const top = marks.filter((m) => m.k !== "lim"), bot = marks.filter((m) => m.k === "lim");
    const topRows = place(top), botRows = place(bot), RH = 52;
    const label = (m, yy) => {
      const bw = K.badge(m.name, m.L, yy, m.k === "lim" ? C.hi : C.accent);
      const nw = K.text(kfmt(m.v), m.L + bw + 10, yy + 31, { px: 30, kind: "n", w: 600 });
      K.text("kcal", m.L + bw + 10 + nw + 8, yy + 30, { px: 22 });
    };
    top.forEach((m) => label(m, y + (topRows - 1 - m.l) * RH));
    y += topRows * RH + 6;
    const bh = 70, x0 = PX, over = ate > lim;
    ctx.save(); rrect(ctx, x0, y, PCW, bh, bh / 2); ctx.fillStyle = C.surface; ctx.fill(); ctx.clip();
    if (ate > 0) {
      ctx.fillStyle = C.fill; ctx.fillRect(x0, y, pos(Math.min(ate, lim)) - x0, bh);
      if (over) { ctx.fillStyle = C.warn; ctx.fillRect(pos(lim), y, pos(ate) - pos(lim), bh); }
    }
    marks.forEach((m) => {
      ctx.strokeStyle = C.ink; ctx.lineWidth = m.k === "lim" ? 6 : 3; ctx.setLineDash(m.k === "lim" ? [] : [8, 7]);
      ctx.beginPath(); ctx.moveTo(pos(m.v), y); ctx.lineTo(pos(m.v), y + bh); ctx.stroke();
    });
    ctx.restore(); ctx.setLineDash([]);
    ctx.lineWidth = 7; ctx.strokeStyle = C.ink; rrect(ctx, x0 + 3.5, y + 3.5, PCW - 7, bh - 7, (bh - 7) / 2); ctx.stroke();
    y += bh + 12;
    bot.forEach((m) => label(m, y + m.l * RH));
    return y + botRows * RH + 4;
  }

  function nutriRows(sum, t, withKcal) {
    const rows = [
      ["蛋白質", sum.protein_g, t.protein, "g", "protein", false], ["碳水", sum.carbs_g, t.carbs, "g", "carbs", false],
      ["脂肪", sum.fat_g, t.fat, "g", "fat", true], ["纖維", sum.fiber_g, t.fiber, "g", "bar", false], ["鈉", sum.sodium_mg, t.sodium, "mg", "ink", true]
    ];
    if (withKcal) rows.unshift(["熱量", sum.kcal, t.kcal, "kcal", "bar", true]);
    return rows;
  }

  function drawLog(ctx, K, C, img, name) {
    const tk = today(), isToday = viewDate === tk;
    const list = meals.filter((m) => m.date === viewDate).sort((a, b) => a.at - b.at);
    const tg = targets(), sum = totals(list), ate = sum.kcal, rest = tg.kcal - ate, over = rest < 0;
    let y = drawHeader(ctx, K, C, img, `${name ? name + "的" : ""}${isToday ? "今日紀錄" : "飲食紀錄"}`, dateFull(viewDate));
    K.text(isToday ? "今天已吃" : "這天吃了", PX, y + 30, { px: 28, w: 700 });
    K.text(over ? "超過建議上限" : "還可以吃", PX + PCW, y + 30, { px: 28, w: 700, align: "right", color: over ? C.warn : C.hi });
    const big = (v, x, align, color) => {
      const kw = K.width(" kcal", 28), nw = K.width(kfmt(v), 84, "n", 600);
      const sx = align === "right" ? x - kw - nw : x;
      K.text(kfmt(v), sx, y + 118, { px: 84, kind: "n", w: 600, color });
      K.text(" kcal", sx + nw, y + 116, { px: 28, color });
    };
    big(ate, PX, "left", C.ink); big(rest, PX + PCW, "right", over ? C.warn : C.hi);
    y += 150;
    const pct = tg.kcal ? r0((ate / tg.kcal) * 100) : 0;
    K.text(`吃到建議上限的 ${pct}%`, PX, y + 36, { px: 36, kind: "d", w: 700, color: over ? C.warn : C.hi });
    y += 64;
    y = drawKbar(ctx, K, C, y, tg, ate) + 24;
    y = K.heading("營養素", y);
    y = K.bars(nutriRows(sum, tg, false).map((r) => [r[0], r[1], r[2], r[3], C[r[4]], r[5]]), y) + 20;
    y = K.heading(list.length ? `吃了 ${list.length} 餐` : "吃了什麼", y);
    if (!list.length) { K.text("這天還沒有紀錄。", PX, y + 34, { px: 28 }); return y + 60; }
    const MAXN = 14;
    list.slice(0, MAXN).forEach((m, i) => {
      if (i) { ctx.fillStyle = C.line; ctx.fillRect(PX, y, PCW, 2); }
      const kw = K.width(kfmt(m.kcal), 32, "n", 600) + K.width(" kcal", 22);
      K.text(m.title || "一餐", PX, y + 44, { px: 30, w: 700, max: PCW - kw - 30 });
      const nw = K.width(kfmt(m.kcal), 32, "n", 600);
      K.text(kfmt(m.kcal), PX + PCW - K.width(" kcal", 22) - nw, y + 44, { px: 32, kind: "n", w: 600 });
      K.text(" kcal", PX + PCW, y + 43, { px: 22, align: "right" });
      const time = new Date(m.at).toLocaleTimeString("zh-TW", { hour: "2-digit", minute: "2-digit" });
      K.text(`${time}・蛋白質 ${r0(m.protein_g)} g・碳水 ${r0(m.carbs_g)} g・脂肪 ${r0(m.fat_g)} g`, PX, y + 84, { px: 23, max: PCW });
      y += 104;
    });
    if (list.length > MAXN) { K.text(`…還有 ${list.length - MAXN} 餐`, PX, y + 34, { px: 26 }); y += 50; }
    return y;
  }

  function drawStats(ctx, K, C, img, name, body) {
    const S = statsSummary(), t = targets();
    const label = $("periodLabel").textContent, mode = stat.mode === "week" ? "每週統計" : "每月統計";
    let y = drawHeader(ctx, K, C, img, `${name ? name + "的" : ""}${mode}`, label);
    const tiles = S.tiles.filter((x) => body || x.key !== "weight");
    const gap = 20, tw = (PCW - gap) / 2, th = 176;
    tiles.forEach((x, i) => {
      const full = tiles.length % 2 === 1 && i === tiles.length - 1;
      const tx = PX + (full ? 0 : (i % 2) * (tw + gap)), ty = y + Math.floor(i / 2) * (th + gap), w = full ? PCW : tw;
      ctx.fillStyle = C["accent-soft"]; rrect(ctx, tx, ty, w, th, 28); ctx.fill();
      K.text(x.k, tx + 28, ty + 46, { px: 24, w: 700, max: w - 56 });
      let px = 52; while (px > 30 && K.width(x.v, px, "n", 600) > w - 56) px -= 2;
      K.text(x.v, tx + 28, ty + 110, { px, kind: "n", w: 600, color: x.bad ? C.warn : C.ink });
      K.text(x.s, tx + 28, ty + 150, { px: 22, max: w - 56 });
    });
    y += Math.ceil(tiles.length / 2) * (th + gap) + 20;

    y = K.heading("每天吃進的熱量", y);
    const rows = S.rows, H = 380, pl = 76, pb = 44, cx0 = PX + pl, cw = PCW - pl, ch = H - pb;
    const step = 500, topV = Math.ceil(Math.max(t.kcal * 1.25, ...rows.map((r) => r.kcal)) / step) * step || step;
    const yy = (v) => y + ch * (1 - v / topV);
    for (let v = 0; v <= topV; v += step) {
      ctx.fillStyle = C.line; ctx.fillRect(cx0, yy(v), cw, 2);
      K.text(v.toLocaleString(), cx0 - 12, yy(v) + 8, { px: 20, kind: "n", align: "right" });
    }
    const n = rows.length, bw = cw / n, barW = Math.max(8, Math.min(60, bw * 0.62)), tk = today();
    rows.forEach((r, i) => {
      const cx = cx0 + bw * i + bw / 2;
      if (r.n) { ctx.fillStyle = r.kcal > t.kcal + 50 ? C.warn : C.bar; const h = Math.max(4, y + ch - yy(r.kcal)); rrect(ctx, cx - barW / 2, y + ch - h, barW, h, Math.min(10, barW / 2)); ctx.fill(); }
      const show = n <= 7 || i === 0 || (i + 1) % 5 === 0 || r.k === tk;
      if (show) K.text(n <= 7 ? WD[r.d.getDay()] : String(r.d.getDate()), cx, y + H - 8, { px: 22, align: "center", w: r.k === tk ? 700 : 400 });
    });
    ctx.strokeStyle = C.ink; ctx.lineWidth = 3; ctx.setLineDash([12, 9]);
    ctx.beginPath(); ctx.moveTo(cx0, yy(t.kcal)); ctx.lineTo(cx0 + cw, yy(t.kcal)); ctx.stroke(); ctx.setLineDash([]);
    const tl = `建議 ${kfmt(t.kcal)}`, tlw = K.width(tl, 22, "b", 700) + 20;
    ctx.fillStyle = C.surface; rrect(ctx, cx0 + cw - tlw, yy(t.kcal) - 38, tlw, 32, 10); ctx.fill();
    K.text(tl, cx0 + cw - 10, yy(t.kcal) - 14, { px: 22, w: 700, align: "right" });
    y += H + 30;

    y = K.heading("平均每天的營養素，對照目標", y);
    if (S.L) y = K.bars(nutriRows(S.avg, t, true).map((r) => [r[0], r[1], r[2], r[3], C[r[4]], r[5]]), y) + 10;
    else { K.text("這段期間還沒有飲食紀錄。", PX, y + 34, { px: 28 }); y += 60; }

    if (body) {
      const line = (title, pts, unit, color) => {
        if (pts.length === 0) return;
        y += 16; y = K.heading(title, y);
        const H2 = 240, pl2 = 76, x0 = PX + pl2, w2 = PCW - pl2 - 20, h2 = H2 - 40, idx = Object.fromEntries(rows.map((r, i) => [r.k, i]));
        let lo = Math.min(...pts.map((p) => p.v)), hi = Math.max(...pts.map((p) => p.v)); if (hi - lo < 2) { lo -= 1; hi += 1; }
        const px = (k) => x0 + (rows.length > 1 ? (idx[k] / (rows.length - 1)) * w2 : w2 / 2), py = (v) => y + 10 + h2 * (1 - (v - lo) / (hi - lo));
        [lo, hi].forEach((v) => { ctx.fillStyle = C.line; ctx.fillRect(x0, py(v), w2, 2); K.text(r1(v), x0 - 12, py(v) + 8, { px: 20, kind: "n", align: "right" }); });
        ctx.strokeStyle = color; ctx.lineWidth = 5; ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(px(p.k), py(p.v)) : ctx.moveTo(px(p.k), py(p.v)))); ctx.stroke();
        pts.forEach((p) => { ctx.fillStyle = color; ctx.beginPath(); ctx.arc(px(p.k), py(p.v), 9, 0, Math.PI * 2); ctx.fill(); });
        const last = pts[pts.length - 1];
        K.text(`${r1(last.v)} ${unit}`, Math.min(px(last.k), x0 + w2), py(last.v) - 18, { px: 24, kind: "n", w: 600, align: "right" });
        y += H2;
      };
      line("體重 (kg)", S.ws.map((b) => ({ k: b.date, v: r1(b.weight) })), "kg", C.fat);
      line("體脂率 (%)", S.bs.filter((b) => b.bodyfat > 0).map((b) => ({ k: b.date, v: r1(b.bodyfat) })), "%", C.protein);
    }
    return y;
  }

  function drawGoal(ctx, K, C, img, name, body) {
    const t = targets();
    let y = drawHeader(ctx, K, C, img, `${name ? name + "的" : ""}每日所需`, dateFull(today()));
    ctx.fillStyle = C["accent-soft"]; rrect(ctx, PX, y, PCW, 210, 32); ctx.fill();
    K.text("建議熱量", PX + 36, y + 56, { px: 30, w: 700 });
    const goalText = { lose: `減脂：每天少吃約 ${kfmt(t.tdee - t.kcal)} kcal`, keep: "維持目前體重", gain: `增肌：每天多吃約 ${kfmt(t.kcal - t.tdee)} kcal` }[t.goal] || "";
    K.text(goalText, PX + PCW - 36, y + 56, { px: 26, align: "right", color: C.hi, w: 700 });
    const nw = K.text(kfmt(t.kcal), PX + 36, y + 164, { px: 96, kind: "n", w: 600, color: C.hi });
    K.text(" kcal / 天", PX + 36 + nw, y + 160, { px: 30 });
    y += 240;
    const cells = [["蛋白質", t.protein, "g"], ["碳水", t.carbs, "g"], ["脂肪", t.fat, "g"], ["膳食纖維", t.fiber, "g"], ["鈉 上限", t.sodium, "mg"]];
    const gap = 18, cw = (PCW - gap * 2) / 3, ch = 150;
    cells.forEach(([k, v, u], i) => {
      const cx = PX + (i % 3) * (cw + gap), cy = y + Math.floor(i / 3) * (ch + gap);
      ctx.strokeStyle = C.line; ctx.lineWidth = 3; rrect(ctx, cx + 1.5, cy + 1.5, cw - 3, ch - 3, 26); ctx.stroke();
      K.text(k, cx + 26, cy + 44, { px: 24, w: 700 });
      const w = K.text(r0(v).toLocaleString(), cx + 26, cy + 106, { px: 48, kind: "n", w: 600 });
      K.text(` ${u}/天`, cx + 26 + w, cy + 104, { px: 22 });
    });
    y += 2 * ch + gap + 36;
    y = K.heading("怎麼算的", y);
    const act = $("activity").selectedOptions[0]?.textContent || "";
    const defs = [
      ["基", C.accent, "基礎代謝率（BMR）", t.bmr, "躺著休息一天也會用掉的熱量"],
      ["每", C.accent, "每日總消耗熱量（TDEE）", t.tdee, `BMR 加上活動量：${act}`],
      ["建", C.hi, "建議熱量", t.kcal, t.tdee - t.kcal > 1 ? `比 TDEE 少 ${kfmt(t.tdee - t.kcal)} kcal，一週約減 ${r1(((t.tdee - t.kcal) * 7) / 7700)} 公斤` : t.kcal - t.tdee > 1 ? `比 TDEE 多 ${kfmt(t.kcal - t.tdee)} kcal` : "吃到 TDEE，體重大致不變"]
    ];
    defs.forEach(([ch2, bg, a, num, b]) => {
      const bw = K.badge(ch2, PX, y + 4, bg);
      const kw = K.width(" kcal", 22), nw = K.width(kfmt(num), 32, "n", 600);
      K.text(a, PX + bw + 16, y + 34, { px: 28, w: 700, max: PCW - bw - 16 - nw - kw - 20 });
      K.text(kfmt(num), PX + PCW - kw, y + 34, { px: 32, kind: "n", w: 600, align: "right" });
      K.text(" kcal", PX + PCW, y + 33, { px: 22, align: "right" });
      K.text(b, PX + bw + 16, y + 74, { px: 24, max: PCW - bw - 16 });
      y += 100;
    });
    y += 6; y = K.heading(body ? "身體數據" : "目標與活動量", y);
    const v = (id) => +halfNum($(id).value) || 0;
    const h = v("height"), w = v("weight"), bf = v("bodyfat"), tw = v("targetWeight");
    const actFull = $("activity").selectedOptions[0]?.textContent || "", actM = actFull.match(/^(.+?)（(.+)）$/);
    const goalName = $("goal").selectedOptions[0]?.textContent || "";
    // [label, value, unit, columns spanned (default 1)]
    const cells2 = [
      body && ["性別", $("sex").value === "m" ? "男" : "女", ""], body && v("age") && ["年齡", r0(v("age")), "歲"], body && h && ["身高", r1(h), "cm"], body && w && ["體重", r1(w), "kg"],
      body && h && w && ["BMI", r1(w / (h / 100) ** 2), ""], body && bf > 0 && ["體脂率", r1(bf), "%"], body && bf > 0 && w && ["去脂體重", r1(w * (1 - bf / 100)), "kg"],
      body && tw > 0 && ["目標體重", r1(tw), "kg"], body && tw > 0 && w && w !== tw && [w > tw ? "還要減" : "還要增", r1(Math.abs(w - tw)), "kg"],
      ["目標", goalName, ""], ["活動量", actM ? actM[1] : actFull, actM ? actM[2] : "", 2]
    ].filter(Boolean);
    const g2 = 18, cw2 = (PCW - g2 * 2) / 3, ch2 = 128;
    let col = 0, row = 0;
    cells2.forEach(([k, val, u, span = 1]) => {
      const wide = span > 1;
      if (col + span > 3) { col = 0; row++; }
      const cx = PX + col * (cw2 + g2), cy = y + row * (ch2 + g2), cw3 = cw2 * span + g2 * (span - 1);
      ctx.strokeStyle = C.line; ctx.lineWidth = 3; rrect(ctx, cx + 1.5, cy + 1.5, cw3 - 3, ch2 - 3, 26); ctx.stroke();   // 跟營養素格子同樣式（只有框線），不要太顯眼
      K.text(k, cx + 26, cy + 42, { px: 24, w: 700 });
      const isNum = /^[\d.]+$/.test(String(val));
      const vw = K.text(String(val), cx + 26, cy + 98, { px: isNum ? 42 : 38, kind: isNum ? "n" : "b", w: isNum ? 600 : 700, max: cw3 - 52 });
      if (u) K.text(wide ? `（${u}）` : ` ${u}`, cx + 26 + vw + (wide ? 4 : 0), cy + 96, { px: wide ? 28 : 22, max: cw3 - 52 - vw });
      col += span; if (col >= 3) { col = 0; row++; }
    });
    y += (row + (col ? 1 : 0)) * (ch2 + g2);
    if (body) {
      const miss = [!v("age") && "年齡", !h && "身高", !w && "體重"].filter(Boolean);
      if (miss.length) { K.text(`（${miss.join("、")}還沒填，填好後算出來的數字會更準）`, PX, y + 30, { px: 22, max: PCW }); y += 50; }
    }
    return y;
  }

  async function renderPic() {
    const seq = ++PIC.seq, kind = PIC.kind;
    const name = $("picName").value.trim().slice(0, 20), body = $("picBody").checked;
    $("picSave").disabled = true; $("picShare").disabled = true;
    const F = [cssVar("--font-display"), cssVar("--font-num"), cssVar("--font-body")];
    try {
      await Promise.race([
        Promise.all([document.fonts.load(`700 40px ${F[0]}`, "今日紀錄每週統計每日所需小卡路里營養素吃了什麼基每建怎麼算的身體數據"), document.fonts.load(`600 40px ${F[1]}`, "0123456789,%kcal"), document.fonts.load(`400 40px ${F[2]}`, "今天已吃")]),
        new Promise((r) => setTimeout(r, 2500))
      ]);
    } catch {}
    const img = avatarImg();
    if (!img.complete) await new Promise((r) => { img.addEventListener("load", r, { once: true }); img.addEventListener("error", r, { once: true }); setTimeout(r, 1500); });
    if (seq !== PIC.seq) return;
    const C = picColors();
    const cv = document.createElement("canvas"); cv.width = PW; cv.height = 5200;
    const ctx = cv.getContext("2d"), K = picKit(ctx, C);
    let y = kind === "log" ? drawLog(ctx, K, C, img, name) : kind === "stats" ? drawStats(ctx, K, C, img, name, body) : drawGoal(ctx, K, C, img, name, body);
    y = drawFooter(ctx, K, C, y);
    const H = Math.min(5200, Math.ceil(y + PP + PM));
    const out = document.createElement("canvas"); out.width = PW; out.height = H;
    const o = out.getContext("2d");
    o.fillStyle = C.bg; o.fillRect(0, 0, PW, H);
    [[60, 30, 44, -0.3], [PW - 40, 90, 50, 0.3], [30, H - 120, 46, 0.2], [PW - 70, H - 30, 40, -0.2]].forEach(([x, yy, s]) => { o.globalAlpha = 0.12; paw(o, x, yy, s, C.accent); });
    o.globalAlpha = 1;
    o.shadowColor = "rgba(0,0,0,.08)"; o.shadowBlur = 24; o.shadowOffsetY = 6;
    o.fillStyle = C.surface; rrect(o, PM, PM, PW - PM * 2, H - PM * 2, 40); o.fill();
    o.shadowColor = "transparent";
    o.drawImage(cv, 0, 0, PW, H, 0, 0, PW, H);
    const blob = await new Promise((r) => out.toBlob(r, "image/png"));
    if (seq !== PIC.seq || !blob) return;
    if (PIC.url) URL.revokeObjectURL(PIC.url);
    PIC.blob = blob; PIC.url = URL.createObjectURL(blob);
    const label = { log: viewDate === today() ? "今日紀錄" : "飲食紀錄", stats: stat.mode === "week" ? "每週統計" : "每月統計", goal: "每日所需" }[kind];
    // ASCII file name: some browsers drop non-ASCII names and save as "download" with no .png, which galleries skip.
    PIC.fname = `xiaoka-${kind === "stats" ? stat.mode : kind}-${kind === "log" ? viewDate : today()}.png`;
    $("picImg").src = PIC.url; $("picImg").hidden = false; $("picBusy").hidden = true;
    $("picSave").disabled = false; $("picShare").disabled = false;
  }

  // 頭像：小卡（狗）＋第一組貼圖挑出的 16 張橘貓（mascots/av/NN.webp，NN＝第一組編號），選的存在這支手機；沒選過就跟著主角（橘貓預設 18 喝奶茶）
  const AVATARS = [{ id: "dog", label: "小卡", src: DOG_SRC }].concat(
    "01 02 03 04 05 06 17 18 24 30 31 32 33 34 36 40".split(" ").map((n) => ({ id: "c" + n, label: `橘貓貼圖 ${n}`, src: `/mascots/av/${n}.webp` })));   // 12/16 使用者從 40 張挑的（20 後來不要）
  const AV_OLD = { milktea: "c18", look: "c38", thumb: "c05", coffee: "c30", peek: "c37" };   // 12/16 第一版只有 5 張時的代號
  const AV_IMG = {};
  function avatarId() {
    let id = ""; try { id = localStorage.getItem("picAvatar") || ""; } catch {}
    id = AV_OLD[id] || id;
    return AVATARS.some((a) => a.id === id) ? id : getMascot() === "cat" ? "c18" : "dog";
  }
  function avatarImg() {
    const a = AVATARS.find((x) => x.id === avatarId());
    if (!AV_IMG[a.id]) { AV_IMG[a.id] = new Image(); AV_IMG[a.id].src = a.src; }
    return AV_IMG[a.id];
  }
  function renderAvPick() {
    const box = $("avPick"), cur = avatarId();
    if (!box.children.length) AVATARS.forEach((a) => {
      const b = document.createElement("button"); b.type = "button"; b.dataset.av = a.id; b.setAttribute("role", "radio");
      b.setAttribute("aria-label", a.label); b.innerHTML = `<img src="${a.src}" alt="" loading="lazy">`;
      b.onclick = () => { try { localStorage.setItem("picAvatar", a.id); } catch {} renderAvPick(); renderPic(); };
      box.appendChild(b);
    });
    [...box.children].forEach((b) => b.setAttribute("aria-checked", b.dataset.av === cur));
  }
  function openPic(kind) {
    PIC.kind = kind;
    $("picName").value = $("nickname").value;
    $("picBodyRow").hidden = kind === "log";
    $("picTitle").textContent = `把「${{ log: "今日紀錄", stats: "統計", goal: "每日所需" }[kind]}」存成圖片`;
    $("picImg").hidden = true; $("picBusy").hidden = false;
    // iPhone: a download goes to the Files app, so saving to Photos goes through the share sheet (儲存影像).
    // Android: the share sheet has no "save to gallery", so the main button downloads (shows up in 相簿 › Download).
    const shareFirst = canShareFiles && isIOS;
    $("picSave").textContent = shareFirst ? "📤 儲存／分享圖片" : isTouch ? "📥 存到手機相簿" : "📥 下載圖片";
    $("picShare").hidden = !canShareFiles || shareFirst;
    $("picHint").textContent = shareFirst
      ? "按上面的按鈕後，在選單裡點「儲存影像」就會存到「照片」，也可以直接傳到 LINE。也可以長按圖片儲存。"
      : isTouch ? "圖片會存到手機的「下載」資料夾，打開相簿的「Download」就看得到。想直接傳給朋友，按「分享」。也可以長按圖片選「下載圖片」。" : "會下載成 PNG 圖片檔。";
    $("picModal").hidden = false; document.body.style.overflow = "hidden";
    renderAvPick();
    renderPic();
  }
  function closePic() { $("picModal").hidden = true; document.body.style.overflow = ""; PIC.seq++; }
  document.querySelectorAll("[data-pic]").forEach((b) => b.addEventListener("click", () => openPic(b.dataset.pic)));
  $("picClose").onclick = closePic;
  $("picModal").addEventListener("click", (e) => { if (e.target === $("picModal")) closePic(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("picModal").hidden) closePic(); });
  $("picName").addEventListener("input", () => {
    $("nickname").value = $("picName").value.slice(0, 20); renderTargets();
    clearTimeout(PIC.timer); PIC.timer = setTimeout(renderPic, 300);
  });
  try { $("picBody").checked = localStorage.getItem("picBody") !== "0"; } catch {}
  $("picBody").addEventListener("change", () => { try { localStorage.setItem("picBody", $("picBody").checked ? "1" : "0"); } catch {} renderPic(); });
  const sharePic = async () => {
    const file = new File([PIC.blob], PIC.fname, { type: "image/png" });
    try { await navigator.share({ files: [file] }); return true; } catch (e) { return !!(e && e.name === "AbortError"); }
  };
  $("picShare").onclick = () => { if (PIC.blob) sharePic(); };
  $("picSave").onclick = async () => {
    if (!PIC.blob) return;
    if (canShareFiles && isIOS) {
      const file = new File([PIC.blob], PIC.fname, { type: "image/png" });
      if (navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file] }); return; } catch (e) { if (e && e.name === "AbortError") return; }
      }
    }
    const a = document.createElement("a"); a.href = PIC.url; a.download = PIC.fname; document.body.appendChild(a); a.click(); a.remove();
  };
  // 教學區「存成圖片長這樣」輪播：左右按鈕、圓點、手指滑動都可以
  (() => {
    const tr = $("picTrack"), figs = [...tr.children], dots = $("picDots");
    const cur = () => Math.round(tr.scrollLeft / Math.max(1, tr.clientWidth));
    const go = (i) => tr.scrollTo({ left: Math.max(0, Math.min(figs.length - 1, i)) * tr.clientWidth, behavior: "smooth" });
    figs.forEach((f, i) => { const b = document.createElement("button"); b.setAttribute("aria-label", `第 ${i + 1} 張：${f.querySelector("figcaption").textContent}`); b.onclick = () => go(i); dots.appendChild(b); });
    const sync = () => { const i = cur(); [...dots.children].forEach((b, k) => b.setAttribute("aria-current", k === i)); $("picPrev").disabled = i === 0; $("picNext").disabled = i === figs.length - 1; };
    $("picPrev").onclick = () => go(cur() - 1); $("picNext").onclick = () => go(cur() + 1);
    tr.addEventListener("scroll", () => requestAnimationFrame(sync), { passive: true });
    $("picSamples").addEventListener("toggle", sync); sync();
  })();
  // First visit: health notice that must be acknowledged once.
  (() => {
    const KEY = "consent-v1";
    if (localStorage.getItem(KEY)) return;
    const box = $("consentBox"), ok = $("consentOk");
    $("consent").hidden = false; document.body.style.overflow = "hidden";
    box.onchange = () => { ok.disabled = !box.checked; };
    ok.onclick = () => { try { localStorage.setItem(KEY, new Date().toISOString()); } catch {} $("consent").hidden = true; document.body.style.overflow = ""; };
  })();
  renderFavs();
  renderTargets();
  setKind("meal");
  // Highlight the menu item for the section on screen.
  const navLinks = [...document.querySelectorAll(".topnav a")];
  const markNav = (href) => navLinks.forEach((a) => { const on = a.getAttribute("href") === href; a.classList.toggle("on", on); if (on) a.setAttribute("aria-current", "true"); else a.removeAttribute("aria-current"); });
  // A tapped tab stays lit while the page scrolls there (two panels can share a row on wide screens).
  let navLock = 0;
  navLinks.forEach((a) => a.addEventListener("click", () => { markNav(a.getAttribute("href")); navLock = Date.now() + 1200; }));
  if ("IntersectionObserver" in window) {
    const io = new IntersectionObserver((ents) => {
      if (Date.now() < navLock) return;
      ents.forEach((en) => { if (en.isIntersecting) markNav("#" + en.target.id); });
    }, { rootMargin: "-70px 0px -60% 0px" });
    navLinks.forEach((a) => { const t = document.querySelector(a.getAttribute("href")); if (t) io.observe(t); });
  }
  const toTop = $("toTop");
  const onScroll = () => { toTop.hidden = window.scrollY < 500; };
  window.addEventListener("scroll", onScroll, { passive: true }); onScroll();
  toTop.onclick = () => window.scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  initSync();
  // iPhone Shortcut "傳給小卡" opens /#add=<Claude reply> (or ?add=): log it, then clean the URL.
  (() => {
    let raw = null;
    try {
      const h = new URLSearchParams(location.hash.slice(1)), q = new URLSearchParams(location.search);
      raw = h.get("add") ?? q.get("add");
    } catch {}
    if (raw == null) return;
    history.replaceState(null, "", location.pathname);
    // A link can be made by anyone, so show what it would record and ask first.
    setTimeout(() => {
      const d = parseAnswer(String(raw).trim());
      if (!d || typeof d !== "object") { handleAnswer(raw); return; }
      const isScale = !Array.isArray(d.items) && ("weight_kg" in d || "body_fat_pct" in d);
      const items = Array.isArray(d.items) ? d.items.filter((it) => it && typeof it === "object") : [];
      const what = isScale ? "一筆體重機數據（會填進「我一天需要多少」）"
        : `「${cleanText(d.title, 30) || "一餐"}」約 ${r0(totals(items).kcal)} kcal`;
      if (confirm(`這個連結要幫你記錄${what}。\n\n確定要記錄嗎？`)) handleAnswer(raw);
      else setStatus("沒有記錄連結裡的資料。");
    }, 0);
  })();
  if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("/sw.js").catch(() => {});
  syncNote(meals.length ? "紀錄存在這支手機的瀏覽器裡，記得偶爾按「備份」。" : "紀錄只存在這支手機的瀏覽器裡，不會上傳。");
  setStatus("選好上面的方式，照 1、2、3 步驟做就可以。");
})();
