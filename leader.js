/* 주례중 스마트 교무실 — 🧭 교무 도우미 (leader.js)
 * · ?mode=leader (교무부장) 전용. 일반(/), 부서장(?dept=...) 화면에서는 탭 자체가 뜨지 않습니다.
 * · data/leader-cases.json 사례를 제목·태그·상황·처리·근거 전체에서 즉시 검색합니다.
 * · 도감에 없는 질문은 [질문 복사해서 피클에게 묻기]로 넘겨 법령 검증 후 사례를 추가합니다.
 */
(function () {
  "use strict";

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const norm = (s) => String(s == null ? "" : s).toLowerCase().replace(/[\s\u00a0·.,\/\(\)\[\]{}"'“”‘’~!?:\-–—+*#@%&|]+/g, "");

  const BADGE_CLASS = { "가능": "go", "불가": "no", "조건부·승인 필요": "cond", "지침 미명시·학교 결정": "open" };

  let DATA = null;
  let loadErr = "";
  let loading = false;
  let cat = "all";
  let query = "";
  let index = [];          // [{ id, all, title, tags, steps, basis, sit }]
  let lastResultIds = [];

  function isOwner() {
    try { return !!(window.JURYEE_ROLE && window.JURYEE_ROLE.info().kind === "leader"); } catch (e) { return false; }
  }

  /* ── 로드 ───────────────────────────────────────────── */
  function loadData() {
    if (DATA || loading) return;
    loading = true;
    loadErr = "";
    renderShell();
    const url = "data/leader-cases.json?v=" + (window.JURYEE_LEADER_V || "20261216b");
    fetch(url, { cache: "no-cache" })
      .then((r) => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then((json) => {
        DATA = json && Array.isArray(json.cases) ? json : null;
        if (!DATA) throw new Error("형식 오류");
        index = DATA.cases.map((c) => ({
          id: c.id,
          title: norm(c.title),
          tags: norm((c.tags || []).join(" ")),
          sit: norm(c.situation),
          steps: norm((c.steps || []).join(" ")),
          basis: norm((c.basis || []).map((b) => b.t + " " + b.d + " " + (b.src || "")).join(" ")),
          all: norm([c.title, c.lead, (c.tags || []).join(" "), c.situation, (c.steps || []).join(" "),
            (c.basis || []).map((b) => b.t + " " + b.d + " " + (b.src || "")).join(" "),
            (c.cautions || []).join(" "), (c.docs || []).join(" ")].join(" ")),
        }));
        loading = false;
        renderShell();
      })
      .catch((e) => {
        loading = false;
        loadErr = String(e && e.message ? e.message : e);
        renderShell();
      });
  }

  /* ── 검색 ───────────────────────────────────────────── */
  /* 조사·서술어 위주의 토큰은 빼고 본다 ("하고"만 걸려 엉뚝한 사례가 뜨는 걸 막음) */
  const STOP = new Set(["하고", "하면", "해서", "하는", "하여", "있는", "없는", "없이", "경우", "때", "어떻게", "뭐", "무슨", "인가요", "하나요", "되나요", "가능한가요", "그리고", "그럼", "좀", "이거", "그거", "입니다", "입니까"]);

  function rank(q) {
    const raw = String(q || "").trim();
    const byCat = (list) => (cat === "all" ? list : list.filter((c) => c.cat === cat));
    if (!raw) return byCat(DATA.cases.slice());
    let tokens = raw.split(/\s+/).map(norm).filter((t) => t && !STOP.has(t));
    if (!tokens.length) tokens = [norm(raw)].filter(Boolean);
    if (!tokens.length) return byCat(DATA.cases.slice());
    const scored = index.map((it) => {
      let score = 0, hit = 0;
      tokens.forEach((t) => {
        let s = 0;
        if (it.title.includes(t)) s += 8;
        if (it.tags.includes(t)) s += 6;
        if (it.steps.includes(t)) s += 4;
        if (it.sit.includes(t)) s += 3;
        if (it.basis.includes(t)) s += 2;
        if (!s && it.all.includes(t)) s += 1;
        if (s) hit++;
        score += s;
      });
      return { id: it.id, score, hit };
    }).filter((r) => r.score > 0);

    let pool;
    const strict = scored.filter((r) => r.hit === tokens.length);
    if (strict.length) pool = strict;
    else if (tokens.length === 1) pool = scored;
    else pool = scored.filter((r) => r.hit >= 2 && r.score >= 8);

    pool.sort((a, b) => (a.hit === b.hit ? b.score - a.score : b.hit - a.hit));
    return byCat(pool.map((r) => DATA.cases.find((c) => c.id === r.id)).filter(Boolean));
  }

  function catLabel(id) {
    if (!DATA) return "";
    if (id === "all") return "전체";
    const f = (DATA.categories || []).find((c) => c.id === id);
    return f ? f.label : "";
  }

  /* ── 렌더 ───────────────────────────────────────────── */
  function renderShell() {
    const host = $("#helperView");
    if (!host) return;
    if (loading) {
      host.innerHTML = `<div class="lc-wrap"><div class="lc-load"><span class="lc-spin"></span> 교무 도우미를 불러오는 중…</div></div>`;
      return;
    }
    if (loadErr || !DATA) {
      host.innerHTML = `<div class="lc-wrap">
        <div class="lc-hero"><h2>🧭 교무 도우미</h2><p class="lc-hero-sub">사례 도감을 불러오지 못했습니다.</p></div>
        <div class="lc-empty"><div class="lc-empty-ico">⚠️</div><b>파일을 읽을 수 없습니다</b>
          <p><span class="mono">data/leader-cases.json</span> — ${esc(loadErr || "알 수 없는 오류")}</p>
          <button class="btn btn-primary btn-sm" id="lcRetry">다시 시도</button></div>
      </div>`;
      const btn = $("#lcRetry");
      if (btn) btn.addEventListener("click", () => { loading = false; loadData(); });
      return;
    }

    const cats = [{ id: "all", label: "전체" }].concat(DATA.categories || []);
    host.innerHTML = `<div class="lc-wrap">
      <section class="lc-hero">
        <div class="lc-hero-top">
          <h2>🧭 교무 도우미</h2>
          <span class="lc-hero-meta">사례 ${DATA.cases.length}건 · 근거 확인 ${esc(DATA.updated || "")}</span>
        </div>
        <p class="lc-hero-sub">떠오르는 말 그대로 치면 처리 방법·근거가 바로 뜨립니다. 교무부장 화면에서만 보입니다.</p>
        <div class="lc-search">
          <span class="lc-search-ico" aria-hidden="true">🔎</span>
          <input type="search" id="lcQ" autocomplete="off" spellcheck="false"
            placeholder="${window.innerWidth <= 560 ? "예: 해외 가족돌봄, 정감독 나이스…" : "예: 해외 가족돌봄, 조회만 하고 조퇴, 정감독 나이스…"}"
            aria-label="교무 도우미 사례 검색" value="${esc(query)}">
          <button type="button" class="lc-search-clear" id="lcClear" aria-label="검색어 지우기"${query ? "" : " hidden"}>✕</button>
        </div>
        <div class="lc-cats" role="tablist" aria-label="분야">
          ${cats.map((c) => `<button type="button" class="lc-chip${cat === c.id ? " is-on" : ""}" data-cat="${esc(c.id)}" role="tab" aria-selected="${cat === c.id}">${esc(c.label)}</button>`).join("")}
        </div>
      </section>

      ${cheatHTML()}

      <div class="lc-resbar">
        <span id="lcCount"></span>
        <span class="lc-resbar-hint">결과가 없으면 질문을 복사해 피클에게 그대로 붙여 넣으세요.</span>
      </div>
      <div id="lcList" class="lc-list"></div>
    </div>`;

    renderList();

    const inp = $("#lcQ");
    let t = null;
    inp.addEventListener("input", () => {
      query = inp.value;
      const clr = $("#lcClear");
      if (clr) clr.hidden = !query;
      clearTimeout(t);
      t = setTimeout(renderList, 60);
    });
    inp.addEventListener("keydown", (e) => { if (e.key === "Escape") { inp.value = ""; query = ""; renderList(); } });
    const clr = $("#lcClear");
    if (clr) clr.addEventListener("click", () => { inp.value = ""; query = ""; clr.hidden = true; inp.focus(); renderList(); });
    $$(".lc-chip", host).forEach((b) => b.addEventListener("click", () => {
      cat = b.dataset.cat;
      $$(".lc-chip", host).forEach((x) => {
        const on = x.dataset.cat === cat;
        x.classList.toggle("is-on", on);
        x.setAttribute("aria-selected", on ? "true" : "false");
      });
      renderList();
    }));
  }

  function cheatHTML() {
    const list = DATA.cheats || [];
    if (!list.length) return "";
    return `<div class="lc-cheats">${list.map((ch) => `
      <details class="lc-cheat" id="cheat-${esc(ch.id)}">
        <summary>
          <span class="lc-cheat-ico">${esc(ch.icon || "📌")}</span>
          <span class="lc-cheat-t">${esc(ch.title)}</span>
          <span class="lc-cheat-s">${esc(ch.summary || "")}</span>
          <span class="lc-chev" aria-hidden="true">▾</span>
        </summary>
        <div class="lc-cheat-body">
          ${ch.cols && ch.cols.length === 3 ? `<div class="lc-cheat-table is3">
            <div class="lc-cheat-th">${ch.cols.map((c) => `<span>${esc(c)}</span>`).join("")}</div>
            ${(ch.rows || []).map((r) => `<div class="lc-cheat-tr">
              <span class="lc-cheat-k">${esc(r[0])}</span><span>${esc(r[1])}</span><span class="lc-cheat-v">${esc(r[2])}</span>
            </div>`).join("")}
          </div>` : `<dl class="lc-cheat-dl">
            ${(ch.rows || []).map((r) => `<div class="lc-cheat-dlrow"><dt>${esc(r[0])}</dt><dd>${esc(r[1])}</dd></div>`).join("")}
          </dl>`}
          ${ch.note ? `<p class="lc-cheat-note">${esc(ch.note)}</p>` : ""}
        </div>
      </details>`).join("")}</div>`;
  }

  function renderList() {
    const host = $("#lcList");
    if (!host || !DATA) return;
    /* 검색 중에는 치트시트를 접어 결과를 위로 올린다 */
    const cheats = $(".lc-cheats");
    if (cheats) cheats.hidden = !!query.trim();
    const res = rank(query);
    lastResultIds = res.map((c) => c.id);
    const cnt = $("#lcCount");
    if (cnt) {
      cnt.innerHTML = query.trim()
        ? `<b>${res.length}</b>건 <span class="lc-catnow">· ${esc(catLabel(cat))}</span>`
        : `<b>${res.length}</b>건 <span class="lc-catnow">· ${esc(catLabel(cat))}</span>`;
    }
    if (!res.length) {
      host.innerHTML = emptyHTML();
      bindEmpty();
      return;
    }
    host.innerHTML = res.map(cardHTML).join("");
    $$("[data-copy]", host).forEach((b) => b.addEventListener("click", () => {
      const c = DATA.cases.find((x) => x.id === b.dataset.copy);
      if (c) copy(c.oneline, "답변을 복사했습니다 — 그대로 붙여 넣으세요.");
    }));
  }

  function cardHTML(c) {
    const badge = BADGE_CLASS[c.badge] || "open";
    return `<article class="lc-card" data-case="${esc(c.id)}">
      <div class="lc-card-top">
        <span class="lc-badge is-${badge}">${esc(c.badge)}</span>
        ${c.badgeNote ? `<span class="lc-badenote">${esc(c.badgeNote)}</span>` : ""}
        <span class="lc-cat">${esc(catLabel(c.cat))}</span>
      </div>
      <h3 class="lc-title">${esc(c.title)}</h3>
      ${c.lead ? `<p class="lc-lead">${esc(c.lead)}</p>` : ""}
      ${c.situation ? `<p class="lc-sit"><span>이런 때</span> ${esc(c.situation)}</p>` : ""}

      <section class="lc-sec">
        <h4 class="lc-sec-h">처리 방법</h4>
        <ol class="lc-steps">${(c.steps || []).map((s) => `<li>${esc(s)}</li>`).join("")}</ol>
      </section>

      <section class="lc-sec">
        <h4 class="lc-sec-h">법령·지침 근거</h4>
        <ul class="lc-basis">${(c.basis || []).map((b) => `<li>
          <b>${esc(b.t)}</b>
          <span class="lc-basis-d">${esc(b.d)}</span>
          <span class="lc-basis-src">${esc(b.src)}${b.url ? ` <a href="${esc(b.url)}" target="_blank" rel="noopener">원문 ↗</a>` : ""}</span>
        </li>`).join("")}</ul>
      </section>

      <details class="lc-more">
        <summary>주의점 ${(c.cautions || []).length} · 필요 서류 ${(c.docs || []).length} 보기</summary>
        <div class="lc-more-grid">
          <div class="lc-sec">
            <h4 class="lc-sec-h">주의점</h4>
            <ul class="lc-dot">${(c.cautions || []).map((s) => `<li>${esc(s)}</li>`).join("")}</ul>
          </div>
          <div class="lc-sec">
            <h4 class="lc-sec-h">필요 서류</h4>
            <div class="lc-tags">${(c.docs || []).map((s) => `<span class="lc-tag">${esc(s)}</span>`).join("")}</div>
          </div>
        </div>
      </details>

      <footer class="lc-foot">
        <button type="button" class="btn btn-primary btn-sm lc-copy" data-copy="${esc(c.id)}">📋 답변 1줄 복사</button>
        <span class="lc-verified">${esc(c.verified || "")}</span>
      </footer>
    </article>`;
  }

  function emptyHTML() {
    const q = query.trim();
    const catEmpty = !q && cat !== "all";
    const name = catLabel(cat);
    return `<div class="lc-empty">
      <div class="lc-empty-ico">🔎</div>
      <b>${catEmpty ? `「${esc(name)}」 사례는 아직 없습니다` : "도감에 없는 상황입니다"}</b>
      <p>${catEmpty
        ? "이 분야 사례는 계속 쌓고 있습니다. 검색창에 상황을 한 줄 적어 질문을 보내 주시면 법령·지침을 확인해 바로 등록합니다."
        : "질문을 복사해서 피클에게 그대로 붙여 넣으면 법령·지침 원문을 확인해 답과 근거를 드리고, 확인된 사례는 이 도감에 추가합니다."}</p>
      ${q ? `<div class="lc-empty-q">“${esc(q)}”</div>` : ""}
      <button type="button" class="btn btn-primary lc-ask" id="lcAsk">📋 질문 복사해서 피클에게 묻기</button>
      <p class="lc-empty-hint">${q ? "질문이 그대로 담깁니다." : "검색창에 상황을 한 줄 적으면 그 질문이 담깁니다."}</p>
    </div>`;
  }

  function bindEmpty() {
    const btn = $("#lcAsk");
    if (!btn) return;
    btn.addEventListener("click", () => {
      const q = query.trim() || "(상황을 한 줄로 적어 주세요)";
      const text = `교무부장 실무 질문: ${q}\n\n`
        + "법령·지침 원문(교육공무원법, 초·중등교육법 시행령, 교육부 훈령, 교육청 학업성적관리·인사 시행지침)으로 확인해서 "
        + "① 결론(가능/불가/조건부) ② 처리 방법 ③ 근거 조항 ④ 주의점·필요 서류를 정리해 줘. "
        + "확인되면 jurye-board의 data/leader-cases.json에 사례를 추가해 줘.";
      copy(text, "질문을 복사했습니다 — 피클에게 붙여 넣으세요.");
    });
  }

  function copy(text, okMsg) {
    const api = window.JURYEE_NOTICES_API;
    if (api && api.copyText) { api.copyText(text, okMsg); return; }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => toast(okMsg)).catch(() => toast("복사가 막혔습니다 — 길게 눌러 복사하세요."));
      return;
    }
    toast("복사가 막혔습니다 — 길게 눌러 복사하세요.");
  }

  let toastTimer = null;
  function toast(msg) {
    const t = $("#toast");
    if (!t) return;
    t.textContent = msg;
    t.classList.add("is-on");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove("is-on"), 2600);
  }

  /* ── 이벤트 ─────────────────────────────────────────── */
  function bind() {
    document.addEventListener("jurye:mode", (ev) => {
      const mode = ev.detail && ev.detail.mode;
      if (mode !== "helper") return;
      if (!isOwner()) return;
      if (!DATA) loadData();
      else renderList();
    });
    document.addEventListener("jurye:leader", () => {
      if (isOwner() && !DATA) loadData();
    });
  }

  function init() {
    if (!$("#view-helper")) return;
    bind();
    if (isOwner()) loadData();
  }

  window.JURYEE_LEADER_API = {
    data: () => DATA,
    search: (q) => rank(q).map((c) => c.id),
    reload: () => { DATA = null; loadData(); },
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
