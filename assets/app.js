/* The AI Job Deck — client-side only. Data arrives encrypted and is decrypted in this browser. */
(() => {
  "use strict";

  const DATA_URL = "data/deck.enc.json";
  const POLL_MS = 60_000;
  const STORE_KEY = "ajd.pass";
  const DAY = 86_400_000;
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const pct = (x, d = 0) => (isFinite(x) ? (x * 100).toFixed(d) + "%" : "–");
  const fmtDate = (d) => (d ? new Date(d + "T00:00:00").toLocaleDateString(undefined, { day: "numeric", month: "short" }) : "–");

  let passphrase = null;
  let lastStamp = null;
  let model = null;

  /* ---------------- crypto ---------------- */
  const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  async function decrypt(blob, pass) {
    const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(pass), "PBKDF2", false, ["deriveKey"]);
    const key = await crypto.subtle.deriveKey(
      { name: "PBKDF2", hash: "SHA-256", salt: b64(blob.salt), iterations: blob.iter },
      base, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64(blob.iv) }, key, b64(blob.ct));
    return JSON.parse(new TextDecoder().decode(pt));
  }
  async function fetchBlob() {
    const r = await fetch(DATA_URL + "?t=" + Date.now(), { cache: "no-store" });
    if (!r.ok) throw new Error("Could not load data (" + r.status + ")");
    return r.json();
  }

  /* ---------------- unlock / live ---------------- */
  async function unlock(pass, remember) {
    const blob = await fetchBlob();
    const data = await decrypt(blob, pass);
    passphrase = pass;
    if (remember) localStorage.setItem(STORE_KEY, pass);
    lastStamp = blob.updated;
    load(data);
    $("#lock").hidden = true;
    $("#app").hidden = false;
  }

  $("#unlock").addEventListener("submit", async (e) => {
    e.preventDefault();
    $("#lock-err").textContent = "Unlocking…";
    try { await unlock($("#pass").value.trim(), $("#remember").checked); $("#lock-err").textContent = ""; }
    catch (err) { $("#lock-err").textContent = err.name === "OperationError" ? "Wrong passphrase." : err.message; }
  });
  $("#lockbtn").addEventListener("click", () => {
    localStorage.removeItem(STORE_KEY); passphrase = null; model = null;
    window.dispatchEvent(new CustomEvent("deck:lock"));
    $("#app").hidden = true; $("#lock").hidden = false; $("#pass").value = "";
  });
  $("#theme").addEventListener("click", () => {
    const cur = document.documentElement.dataset.theme
      || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
    const next = cur === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    localStorage.setItem("ajd.theme", next);
  });
  const savedTheme = localStorage.getItem("ajd.theme");
  if (savedTheme) document.documentElement.dataset.theme = savedTheme;

  async function poll() {
    if (!passphrase) return;
    try {
      const blob = await fetchBlob();
      $("#live").classList.remove("stale"); $("#live-text").textContent = "Live";
      if (blob.updated !== lastStamp) {
        const data = await decrypt(blob, passphrase);
        lastStamp = blob.updated;
        load(data);
      }
    } catch { $("#live").classList.add("stale"); $("#live-text").textContent = "Offline"; }
  }
  setInterval(poll, POLL_MS);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) poll(); });

  const stored = localStorage.getItem(STORE_KEY);
  if (stored) unlock(stored, true).catch(() => localStorage.removeItem(STORE_KEY));

  /* ---------------- tabs ---------------- */
  document.querySelectorAll(".tabs button").forEach((b) => b.addEventListener("click", () => {
    document.querySelectorAll(".tabs button").forEach((x) => x.classList.toggle("active", x === b));
    document.querySelectorAll(".tab").forEach((t) => (t.hidden = t.id !== "tab-" + b.dataset.tab));
  }));

  /* ---------------- normalisation ---------------- */
  const normCo = (s) => String(s || "").toLowerCase()
    .replace(/\(.*?\)/g, " ").replace(/\b(group|ireland|uk|inc|ltd|gmbh|plc|by lyft|formerly .*)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ").trim();
  const tokens = (s) => new Set(String(s || "").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !["engineer", "the", "and"].includes(w)));
  function overlap(a, b) { const A = tokens(a), B = tokens(b); let n = 0; A.forEach((t) => B.has(t) && n++); return n / Math.max(1, Math.min(A.size, B.size)); }

  const REGIONS = [
    ["India", /india|gurgaon|gurugram|noida|delhi|bengaluru|bangalore|hyderabad|pune|mumbai|chennai|ncr|kolkata/i],
    ["UK", /london|uk\b|united kingdom|edinburgh|bristol|manchester|cambridge|england|scotland/i],
    ["Ireland", /dublin|ireland|cork/i],
    ["Germany", /berlin|munich|germany|hamburg|frankfurt|cologne/i],
    ["Netherlands", /amsterdam|netherlands|rotterdam|utrecht|eindhoven/i],
    ["Spain", /madrid|barcelona|spain|valencia|malaga/i],
    ["Portugal", /lisbon|porto|portugal/i],
    ["France", /paris|france|lyon/i],
    ["Nordics", /copenhagen|denmark|stockholm|sweden|oslo|norway|helsinki|finland/i],
    ["Rest of Europe", /malta|prague|czech|warsaw|poland|vienna|austria|athens|greece|zurich|switzerland|brussels|belgium|milan|italy|budapest|bucharest|tallinn|luxembourg|europe|emea|eu\b/i],
    ["Middle East", /dubai|uae|abu dhabi|riyadh|qatar|doha/i],
    ["Remote", /remote|anywhere|worldwide/i],
  ];
  const region = (loc) => { for (const [n, re] of REGIONS) if (re.test(loc || "")) return n; return "Other"; };

  const channel = (via) => {
    const v = String(via || "").toLowerCase();
    if (v.includes("easy apply") || v.includes("linkedin")) return "LinkedIn Easy Apply";
    if (v.includes("greenhouse") || v.includes("company") || v.includes("career") || v.includes("lever") || v.includes("workday") || v.includes("ashby")) return "Company site";
    if (v.includes("wellfound") || v.includes("cutshort") || v.includes("freehire") || v.includes("instahyre") || v.includes("naukri")) return "Job boards";
    if (v.includes("email")) return "Email";
    return "Other";
  };
  const fitScore = (f) => {
    const s = String(f || "").toLowerCase();
    if (s.startsWith("high")) return 1.5; if (s.startsWith("medium-high")) return 1.25; if (s.startsWith("good")) return 1.15;
    if (s.startsWith("medium-low")) return 0.75; if (s.startsWith("medium")) return 1.0;
    if (s.startsWith("low") || s.startsWith("stretch")) return 0.55; if (s.startsWith("not")) return 0.25; return 1.0;
  };
  const fitBucket = (f) => { const x = fitScore(f); return x >= 1.25 ? "High" : x >= 0.95 ? "Medium" : "Low / stretch"; };

  const RESP_KIND = (t) => {
    const s = String(t || "").toLowerCase();
    if (/offer/.test(s)) return "offer";
    if (/interview|shortlist|screen|call|recruiter/.test(s)) return "interview";
    if (/assessment|test|challenge|assignment|hackerrank|codility/.test(s)) return "interview";
    if (/reject|declin|not moving/.test(s)) return "rejected";
    if (/ack|received|confirm/.test(s)) return "ack";
    return "other";
  };
  const REASONS = [
    ["Visa sponsorship", /visa|sponsor|work permit|right to work/i],
    ["Experience level", /experience|senior|years/i],
    ["Other candidates", /other candidate|better-suited|better suited|other applicants|stronger/i],
    ["Role closed / filled", /closed|filled|no longer/i],
    ["Location", /location|relocat/i],
  ];

  /* ---------------- model ---------------- */
  function load(data) {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const apps = (data.apps || []).map((a, i) => ({
      ...a, id: i,
      region: region(a.location), channel: channel(a.via), fitB: fitBucket(a.fit),
      sheetStatus: String(a.status || "").trim(),
      events: [],
    }));
    // "Shortlisted" in the tracker means shortlisted *to apply*, so it is not sent yet.
    const sent = apps.filter((a) => /applied|rejected|interview|offer|assessment|ack/i.test(a.sheetStatus));
    const responses = (data.responses || []).map((r) => ({ ...r, kind: RESP_KIND(r.type) }))
      .sort((a, b) => String(b.date).localeCompare(String(a.date)));

    // Attach each employer reply to the matching application(s).
    for (const r of responses) {
      const co = normCo(r.company);
      const cands = sent.filter((a) => { const c = normCo(a.company); return c && co && (c === co || c.startsWith(co) || co.startsWith(c)); });
      if (!cands.length) { r.matched = 0; continue; }
      const generic = /application received|multiple|^$/i.test(r.role || "");
      let picks = cands;
      if (!generic && cands.length > 1) {
        const scored = cands.map((a) => [a, overlap(a.role, r.role)]);
        const best = Math.max(...scored.map((x) => x[1]));
        picks = best > 0 ? scored.filter((x) => x[1] >= best * 0.99 || x[1] >= 0.5).map((x) => x[0]) : (r.kind === "ack" ? cands : []);
      }
      picks.forEach((a) => a.events.push(r));
      r.matched = picks.length;
    }

    for (const a of sent) {
      const s = a.sheetStatus.toLowerCase();
      let st = /offer/.test(s) ? "Offer" : /interview|assessment/.test(s) ? "Interview" : /reject/.test(s) ? "Rejected" : "Awaiting";
      const evs = [...a.events].sort((x, y) => String(x.date).localeCompare(String(y.date)));
      for (const e of evs) {
        if (e.kind === "offer") st = "Offer";
        else if (e.kind === "interview" && st !== "Offer") st = "Interview";
        else if (e.kind === "rejected" && st !== "Offer") st = "Rejected";
        else if (e.kind === "ack" && st === "Awaiting") st = "Acknowledged";
      }
      a.stage = st;
      a.applied = a.date ? new Date(a.date + "T00:00:00") : null;
      a.age = a.applied ? Math.max(0, Math.round((today - a.applied) / DAY)) : null;
      const decisive = evs.find((e) => e.kind !== "ack");
      a.firstReply = decisive || null;
      a.lag = decisive && a.applied ? Math.max(0, Math.round((new Date(decisive.date + "T00:00:00") - a.applied) / DAY)) : null;
    }
    apps.filter((a) => !sent.includes(a)).forEach((a) => (a.stage = /skip/i.test(a.sheetStatus) ? "Skipped" : "To apply"));

    model = { data, apps, sent, responses, today };
    predict(model);
    render(model);
    window.dispatchEvent(new CustomEvent("deck:update", { detail: model }));
  }

  /* Probability model (see "How these predictions work" in the UI). */
  function predict(m) {
    const { sent } = m;
    const decided = sent.filter((a) => ["Rejected", "Interview", "Offer"].includes(a.stage));
    const interviews = sent.filter((a) => ["Interview", "Offer"].includes(a.stage)).length;
    const lags = decided.map((a) => a.lag).filter((x) => x != null);
    // Mean days to a decisive reply, with a prior of 12 days worth 5 observations.
    // Strong prior because early replies are over-represented while most applications are young.
    const meanLag = (14 * 15 + lags.reduce((s, x) => s + x, 0)) / (15 + lags.length);
    // Share of applications that ever get a decisive reply: Beta(4, 6) prior (~40%),
    // updated using exposure-weighted applications (young ones count only partly).
    const F = (t) => 1 - Math.exp(-t / meanLag);
    const exposure = sent.reduce((s, a) => s + (a.age == null ? 0.5 : F(a.age)), 0);
    const replyRate = Math.min(0.9, (4 + decided.length) / (10 + exposure));
    // Interview rate per application: Beta(2, 38) prior (~5%), updated the same way.
    const baseInt = (2 + interviews) / (40 + exposure * 1);
    for (const a of sent) {
      a.pReply = 0; a.pInterview = 0; a.pNext14 = 0;
      if (["Rejected", "Offer"].includes(a.stage)) continue;
      if (a.stage === "Interview") { a.pInterview = 1; continue; }
      let mult = fitScore(a.fit);
      if (a.channel === "Company site") mult *= 1.2; else if (a.channel === "LinkedIn Easy Apply") mult *= 0.8;
      const needsVisa = !["India", "Remote", "Other"].includes(a.region) && !/india/i.test(a.location || "");
      if (needsVisa) mult *= 0.7;
      if (a.stage === "Acknowledged") mult *= 1.05;
      const t = a.age ?? 0;
      const still = 1 - F(t); // chance a reply is still to come, given none yet
      const pr = replyRate * still / (1 - replyRate * F(t));
      a.pReply = Math.max(0, Math.min(0.99, pr));
      a.pInterview = Math.min(0.6, baseInt * mult * still / (1 - baseInt * F(t)));
      a.pNext14 = a.pReply * (F(t + 14) - F(t)) / Math.max(1e-6, 1 - F(t));
      a.ghost = t >= Math.max(21, meanLag * 2.2) && a.stage !== "Interview";
      a.needsVisa = needsVisa;
    }
    const open = sent.filter((a) => !["Rejected", "Offer", "Interview"].includes(a.stage));
    const pNone = open.reduce((p, a) => p * (1 - a.pInterview), 1);
    // Day-by-day reply forecast for the next 14 days.
    const forecast = [];
    for (let d = 1; d <= 14; d++) {
      let mu = 0, v = 0;
      for (const a of open) {
        const t = a.age ?? 0;
        const p = a.pReply * (F(t + d) - F(t + d - 1)) / Math.max(1e-6, 1 - F(t));
        mu += p; v += p * (1 - p);
      }
      forecast.push({ d, mu, lo: Math.max(0, mu - 1.28 * Math.sqrt(v)), hi: mu + 1.28 * Math.sqrt(v) });
    }
    m.pred = {
      meanLag, replyRate, baseInt, pAtLeastOne: 1 - pNone,
      expInterviews: open.reduce((s, a) => s + a.pInterview, 0),
      expReplies14: open.reduce((s, a) => s + a.pNext14, 0),
      expRejections14: open.reduce((s, a) => s + a.pNext14 * (1 - a.pInterview / Math.max(a.pReply, 1e-6)), 0),
      forecast, open, decided: decided.length, interviews,
    };
  }

  /* ---------------- rendering helpers ---------------- */
  const tip = $("#tip");
  function bindTips(root) {
    root.querySelectorAll("[data-tip]").forEach((el) => {
      el.addEventListener("mousemove", (e) => {
        tip.innerHTML = el.getAttribute("data-tip"); tip.hidden = false;
        const x = Math.min(e.clientX + 14, innerWidth - tip.offsetWidth - 8);
        tip.style.left = x + "px"; tip.style.top = (e.clientY + 14) + "px";
      });
      el.addEventListener("mouseleave", () => (tip.hidden = true));
    });
  }
  const set = (sel, html) => { const el = $(sel); el.innerHTML = html; bindTips(el); };
  const pill = (stage) => {
    const cls = { Interview: "p-interview", Offer: "p-interview", Rejected: "p-rejected", Acknowledged: "p-ack", Skipped: "p-skip" }[stage] || "";
    return `<span class="pill ${cls}">${esc(stage)}</span>`;
  };
  const kpi = (label, value, sub = "") => `<div class="kpi"><div class="label">${esc(label)}</div><div class="value">${value}</div><div class="sub">${sub}</div></div>`;
  const legend = (items) => `<div class="legend">${items.map(([c, l]) => `<span><i class="${c}"></i>${esc(l)}</span>`).join("")}</div>`;

  // Horizontal bars. rows: [{label, segs:[{v, cls, name}], tipExtra, valueText}]
  function hbars(rows, opts = {}) {
    if (!rows.length) return `<div class="empty">Nothing yet.</div>`;
    const W = 520, labelW = opts.labelW ?? 140, rowH = 26, barH = 14, valW = 64;
    const max = opts.max ?? Math.max(1, ...rows.map((r) => r.segs.reduce((s, x) => s + x.v, 0)));
    const plotW = W - labelW - valW;
    let y = 0, out = "";
    for (const r of rows) {
      let x = labelW;
      const total = r.segs.reduce((s, z) => s + z.v, 0);
      out += `<text x="${labelW - 8}" y="${y + rowH / 2 + 4}" text-anchor="end" class="ink">${esc(r.label)}</text>`;
      r.segs.forEach((sg, i) => {
        const w = (sg.v / max) * plotW; if (w <= 0) return;
        const gap = i < r.segs.length - 1 && w > 3 ? 2 : 0;
        out += `<rect x="${x}" y="${y + (rowH - barH) / 2}" width="${Math.max(1, w - gap)}" height="${barH}" rx="3" class="${sg.cls}"/>`;
        x += w;
      });
      out += `<text x="${W - valW + 6}" y="${y + rowH / 2 + 4}">${esc(r.valueText ?? total)}</text>`;
      const tipHtml = `<b>${esc(r.label)}</b>` + r.segs.map((s) => `${esc(s.name)}: ${s.v}`).join("<br>") + (r.tipExtra ? "<br>" + r.tipExtra : "");
      out += `<rect x="0" y="${y}" width="${W}" height="${rowH}" class="hit" data-tip="${esc(tipHtml)}"/>`;
      y += rowH;
    }
    return `<svg viewBox="0 0 ${W} ${y}" role="img">${out}</svg>`;
  }

  // Stacked columns over days.
  function columns(days, keys) {
    const W = 760, H = 220, padL = 30, padB = 26, padT = 8;
    const max = Math.max(1, ...days.map((d) => keys.reduce((s, k) => s + d[k.key], 0)));
    const step = Math.ceil(max / 4 / 5) * 5 || 1; const top = step * 4;
    const plotW = W - padL, plotH = H - padB - padT;
    const bw = plotW / days.length;
    let out = "";
    for (let i = 0; i <= 4; i++) {
      const y = padT + plotH - (i * step / top) * plotH;
      out += `<line x1="${padL}" x2="${W}" y1="${y}" y2="${y}" class="${i ? "gridline" : "baseline"}"/><text x="${padL - 6}" y="${y + 4}" text-anchor="end">${i * step}</text>`;
    }
    days.forEach((d, i) => {
      let y = padT + plotH; const x = padL + i * bw + bw * 0.18, w = bw * 0.64;
      keys.forEach((k, j) => {
        const h = (d[k.key] / top) * plotH; if (h <= 0) return;
        const gap = j > 0 ? 2 : 0;
        out += `<rect x="${x}" y="${y - h}" width="${w}" height="${Math.max(1, h - gap)}" rx="${j === keys.length - 1 || true ? 3 : 0}" class="${k.cls}"/>`;
        y -= h;
      });
      if (days.length <= 16 || i % Math.ceil(days.length / 12) === 0)
        out += `<text x="${x + w / 2}" y="${H - 8}" text-anchor="middle">${esc(fmtDate(d.date))}</text>`;
      const tipHtml = `<b>${esc(fmtDate(d.date))} · ${keys.reduce((s, k) => s + d[k.key], 0)} sent</b>` + keys.map((k) => `${esc(k.name)}: ${d[k.key]}`).join("<br>");
      out += `<rect x="${padL + i * bw}" y="${padT}" width="${bw}" height="${plotH}" class="hit" data-tip="${esc(tipHtml)}"/>`;
    });
    return `<svg viewBox="0 0 ${W} ${H}" role="img">${out}</svg>`;
  }

  function forecastChart(fc) {
    const W = 760, H = 200, padL = 30, padB = 26, padT = 8;
    const max = Math.max(1, ...fc.map((f) => f.hi));
    const raw = max / 4, step = [0.25, 0.5, 1, 2, 5, 10, 20].find((x) => x >= raw) || 50, top = step * 4;
    const plotW = W - padL - 10, plotH = H - padB - padT;
    const X = (d) => padL + ((d - 1) / 13) * plotW, Y = (v) => padT + plotH - (v / top) * plotH;
    let out = "";
    for (let i = 0; i <= 4; i++) {
      const v = step * i, y = Y(v);
      out += `<line x1="${padL}" x2="${W - 10}" y1="${y}" y2="${y}" class="${i ? "gridline" : "baseline"}"/><text x="${padL - 6}" y="${y + 4}" text-anchor="end">${+v.toFixed(2)}</text>`;
    }
    const band = fc.map((f) => `${X(f.d)},${Y(f.hi)}`).join(" ") + " " + [...fc].reverse().map((f) => `${X(f.d)},${Y(f.lo)}`).join(" ");
    out += `<polygon points="${band}" class="s-band"/>`;
    out += `<polyline points="${fc.map((f) => `${X(f.d)},${Y(f.mu)}`).join(" ")}" class="s-line"/>`;
    const base = new Date(); base.setHours(0, 0, 0, 0);
    fc.forEach((f) => {
      const dt = new Date(+base + f.d * DAY).toISOString().slice(0, 10);
      if (f.d % 2 === 1) out += `<text x="${X(f.d)}" y="${H - 8}" text-anchor="middle">${esc(fmtDate(dt))}</text>`;
      out += `<rect x="${X(f.d) - plotW / 26}" y="${padT}" width="${plotW / 13}" height="${plotH}" class="hit" data-tip="${esc(`<b>${fmtDate(dt)}</b>Expected replies: ${f.mu.toFixed(1)}<br>Likely range: ${f.lo.toFixed(1)}–${f.hi.toFixed(1)}`)}"/>`;
    });
    return `<svg viewBox="0 0 ${W} ${H}" role="img">${out}</svg><div class="legend"><span><i class="s-ack"></i>Expected replies per day (line) with 80% range (band)</span></div>`;
  }

  const miniBar = (p) => `<svg class="bar-mini" viewBox="0 0 60 6" width="60" height="6"><rect width="60" height="6" rx="3" class="gridline" fill="currentColor" opacity="0.15"/><rect width="${Math.max(2, 60 * p)}" height="6" rx="3" class="s-int"/></svg>`;

  function table(rows, cols, id, opts = {}) {
    if (!rows.length) return `<div class="empty">${esc(opts.empty || "Nothing here yet.")}</div>`;
    const head = cols.map((c, i) => `<th class="${c.num ? "num" : ""}" data-col="${i}">${esc(c.h)}</th>`).join("");
    const body = rows.map((r) => `<tr>${cols.map((c) => `<td class="${c.num ? "num" : ""}">${c.f(r)}</td>`).join("")}</tr>`).join("");
    return `<div class="table-wrap"><table id="${id}"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
  }

  /* ---------------- render ---------------- */
  function render(m) {
    const { sent, apps, responses, pred } = m;
    $("#updated").textContent = new Date(m.data.generated).toLocaleString();

    const by = (arr, f) => arr.reduce((o, a) => ((o[f(a)] = o[f(a)] || []).push(a), o), {});
    const count = (arr, st) => arr.filter((a) => st.includes(a.stage)).length;
    const nInt = count(sent, ["Interview", "Offer"]), nRej = count(sent, ["Rejected"]), nAck = count(sent, ["Acknowledged"]);
    const replied = nInt + nRej;

    // Alerts: interviews and anything with an action/deadline.
    const actions = responses.filter((r) => r.kind === "interview" || r.kind === "offer" || (r.action && !/^none/i.test(r.action)));
    set("#alerts", actions.length
      ? actions.map((r) => `<div class="alert"><span class="ic">★</span><div><b>${esc(r.company)}</b> · ${esc(r.role || "")} — ${esc(r.type)}<br><span class="muted">${esc(r.summary || "")}${r.action ? " · Action: " + esc(r.action) : ""}${r.deadline ? " · Deadline " + esc(fmtDate(r.deadline)) : ""}</span></div></div>`).join("")
      : `<div class="alert info"><span class="ic">i</span><div>No interview invites or actions waiting right now. You'll see them here first.</div></div>`);

    set("#kpis", [
      kpi("Applications sent", sent.length, `${apps.filter((a) => a.stage === "Skipped").length} skipped · ${apps.filter((a) => /to apply/i.test(a.stage)).length} to apply`),
      kpi("Employer replies", responses.length, `${responses.filter((r) => r.kind === "ack").length} confirmations · ${responses.filter((r) => r.kind !== "ack").length} decisions`),
      kpi("Interviews", nInt, nInt ? "keep going!" : "none yet"),
      kpi("Rejections", nRej, `${pct(nRej / Math.max(1, sent.length))} of sent`),
      kpi("Awaiting", sent.length - replied, `${nAck} acknowledged`),
      kpi("Chance of ≥1 interview", pct(pred.pAtLeastOne), "from what's still open"),
    ].join(""));

    // Daily columns
    const dates = sent.filter((a) => a.date).map((a) => a.date).sort();
    const days = [];
    if (dates.length) {
      for (let t = new Date(dates[0] + "T00:00:00"); t <= m.today; t = new Date(+t + DAY)) {
        const iso = t.toLocaleDateString("en-CA");
        const ds = sent.filter((a) => a.date === iso);
        days.push({ date: iso, int: count(ds, ["Interview", "Offer"]), rej: count(ds, ["Rejected"]), ack: count(ds, ["Acknowledged"]), wait: count(ds, ["Awaiting"]) });
      }
    }
    const keys = [
      { key: "int", cls: "s-int", name: "Interview" }, { key: "ack", cls: "s-ack", name: "Acknowledged" },
      { key: "rej", cls: "s-rej", name: "Rejected" }, { key: "wait", cls: "s-wait", name: "No reply yet" }];
    set("#ch-daily", columns(days, keys) + legend(keys.map((k) => [k.cls, k.name])));

    set("#ch-funnel", hbars([
      { label: "Sent", segs: [{ v: sent.length, cls: "s-wait", name: "Applications" }] },
      { label: "Heard back", segs: [{ v: sent.filter((a) => a.stage !== "Awaiting").length, cls: "s-ack", name: "Any reply" }], valueText: pct(sent.filter((a) => a.stage !== "Awaiting").length / Math.max(1, sent.length)) },
      { label: "Decision", segs: [{ v: replied, cls: "s-rej", name: "Decision received" }], valueText: pct(replied / Math.max(1, sent.length)) },
      { label: "Interview", segs: [{ v: nInt, cls: "s-int", name: "Interview or test" }], valueText: String(nInt) },
    ], { labelW: 90 }));

    const outcomeRows = (groups, order) => order.filter((k) => groups[k]).map((k) => {
      const g = groups[k];
      return {
        label: k, valueText: `${g.length}`,
        segs: [{ v: count(g, ["Interview", "Offer"]), cls: "s-int", name: "Interview" }, { v: count(g, ["Acknowledged"]), cls: "s-ack", name: "Acknowledged" },
          { v: count(g, ["Rejected"]), cls: "s-rej", name: "Rejected" }, { v: count(g, ["Awaiting"]), cls: "s-wait", name: "No reply yet" }],
      };
    });
    const chG = by(sent, (a) => a.channel);
    set("#ch-channel", hbars(Object.keys(chG).sort((a, b) => chG[b].length - chG[a].length).map((k) => {
      const g = chG[k], rep = g.filter((a) => a.stage !== "Awaiting").length;
      return { label: k, segs: [{ v: rep, cls: "s-ack", name: "Replied" }, { v: g.length - rep, cls: "s-wait", name: "No reply yet" }], valueText: pct(rep / g.length), tipExtra: `${g.length} sent` };
    })) + legend([["s-ack", "Replied"], ["s-wait", "No reply yet"]]));

    const rG = by(sent, (a) => a.region);
    set("#ch-region", hbars(outcomeRows(rG, Object.keys(rG).sort((a, b) => rG[b].length - rG[a].length))) + legend(keys.map((k) => [k.cls, k.name])));
    const fG = by(sent, (a) => a.fitB);
    set("#ch-fit", hbars(outcomeRows(fG, ["High", "Medium", "Low / stretch"])) + legend(keys.map((k) => [k.cls, k.name])));

    // Lag histogram
    const lags = sent.map((a) => a.lag).filter((x) => x != null);
    const bins = [["Same day", 0, 0], ["1–3 days", 1, 3], ["4–7 days", 4, 7], ["8–14 days", 8, 14], ["15–30 days", 15, 30], ["30+ days", 31, 1e9]];
    set("#ch-lag", lags.length
      ? hbars(bins.map(([l, lo, hi]) => ({ label: l, segs: [{ v: lags.filter((x) => x >= lo && x <= hi).length, cls: "s-ack", name: "Replies" }] })), { labelW: 90 })
        + `<div class="muted small">Typical wait so far: about ${Math.round(pred.meanLag)} days to a decision.</div>`
      : `<div class="empty">No decisions yet.</div>`);

    const rej = responses.filter((r) => r.kind === "rejected");
    const reasonCounts = {};
    rej.forEach((r) => { const hit = REASONS.find(([, re]) => re.test(r.summary || "")); const k = hit ? hit[0] : "No reason given"; reasonCounts[k] = (reasonCounts[k] || 0) + 1; });
    set("#ch-reasons", hbars(Object.entries(reasonCounts).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ label: k, segs: [{ v, cls: "s-rej", name: "Rejection emails" }] }))));

    const cG = by(sent, (a) => a.company);
    set("#ch-companies", hbars(outcomeRows(cG, Object.keys(cG).sort((a, b) => cG[b].length - cG[a].length).slice(0, 10))));

    /* Predictions */
    set("#pred-kpis", [
      kpi("Chance of ≥1 interview", pct(pred.pAtLeastOne), `from ${pred.open.length} open applications`),
      kpi("Expected interviews", pred.expInterviews.toFixed(1), "eventually, from open ones"),
      kpi("Replies in next 14 days", pred.expReplies14.toFixed(1), "expected"),
      kpi("Reply rate (est.)", pct(pred.replyRate), "share that ever get a decision"),
      kpi("Typical wait", Math.round(pred.meanLag) + " days", "to a decision"),
    ].join(""));
    set("#ch-forecast", forecastChart(pred.forecast));

    const likely = [...pred.open].sort((a, b) => b.pInterview - a.pInterview).slice(0, 12);
    set("#tbl-likely", table(likely, [
      { h: "Company", f: (a) => esc(a.company) }, { h: "Role", f: (a) => esc(a.role) },
      { h: "Where", f: (a) => esc(a.region) }, { h: "Fit", f: (a) => esc(a.fit || "–") }, { h: "Status", f: (a) => pill(a.stage) },
      { h: "Interview chance", num: true, f: (a) => miniBar(Math.min(1, a.pInterview / Math.max(0.0001, likely[0].pInterview))) + pct(a.pInterview, 1) },
    ], "t-likely"));
    const follow = pred.open.filter((a) => a.age >= 7 && a.age <= 21 && fitScore(a.fit) >= 1.15).sort((a, b) => b.pInterview - a.pInterview).slice(0, 10);
    set("#tbl-follow", table(follow, [
      { h: "Company", f: (a) => esc(a.company) }, { h: "Role", f: (a) => esc(a.role) }, { h: "Days", num: true, f: (a) => a.age },
    ], "t-follow", { empty: "Nothing yet. Strong-fit applications show up here after a week with no reply." }));
    const ghosts = pred.open.filter((a) => a.ghost).sort((a, b) => b.age - a.age).slice(0, 10);
    set("#tbl-ghost", table(ghosts, [
      { h: "Company", f: (a) => esc(a.company) }, { h: "Role", f: (a) => esc(a.role) }, { h: "Days", num: true, f: (a) => a.age },
    ], "t-ghost", { empty: `None yet. An application lands here after about ${Math.round(Math.max(21, pred.meanLag * 2.2))} days of silence.` }));
    set("#method", `
      <p><b>Reply timing.</b> Days from applying to a decision are modelled as an exponential wait. The average is learned from your own replies (now about ${Math.round(pred.meanLag)} days), starting from a 14-day guess that carries the weight of 15 replies, because the earliest replies always come in fastest.</p>
      <p><b>Reply rate.</b> The share of applications that ever get a decision starts at about 40% and is updated from your results, counting young applications only partly. Right now it is ${pct(pred.replyRate)}.</p>
      <p><b>Interview chance.</b> A base rate (starting at 5%, now ${pct(pred.baseInt, 1)}) is adjusted for fit (high ×1.5, low ×0.55), channel (company site ×1.2, Easy Apply ×0.8), and visa need for roles outside India (×0.7). It fades the longer an application stays silent.</p>
      <p><b>Chance of at least one interview</b> combines every open application as independent chances. Everything updates automatically as replies come in.</p>`);

    /* Responses */
    set("#tbl-resp", table(responses, [
      { h: "Date", f: (r) => esc(fmtDate(r.date)) }, { h: "Company", f: (r) => esc(r.company) }, { h: "Role", f: (r) => esc(r.role) },
      { h: "Type", f: (r) => pill(r.kind === "rejected" ? "Rejected" : r.kind === "ack" ? "Acknowledged" : r.kind === "interview" ? "Interview" : r.type) },
      { h: "Summary", f: (r) => esc(r.summary) }, { h: "Action", f: (r) => esc(r.action || "–") },
    ], "t-resp"));

    renderApps();
  }

  /* Applications table with filters + sorting */
  let sortKey = "date", sortDir = -1;
  function fillSelect(sel, label, values) {
    const el = $(sel), cur = el.value;
    el.innerHTML = `<option value="">${esc(label)}</option>` + values.map((v) => `<option${v === cur ? " selected" : ""}>${esc(v)}</option>`).join("");
  }
  function renderApps() {
    if (!model) return;
    const { apps } = model;
    const uniq = (f) => [...new Set(apps.map(f).filter(Boolean))].sort();
    fillSelect("#f-status", "All statuses", uniq((a) => a.stage));
    fillSelect("#f-via", "All channels", uniq((a) => a.channel));
    fillSelect("#f-region", "All regions", uniq((a) => a.region));
    const q = $("#q").value.toLowerCase(), st = $("#f-status").value, via = $("#f-via").value, rg = $("#f-region").value;
    let rows = apps.filter((a) => (!st || a.stage === st) && (!via || a.channel === via) && (!rg || a.region === rg)
      && (!q || [a.company, a.role, a.location, a.notes].join(" ").toLowerCase().includes(q)));
    const val = (a) => ({ date: a.date || "", company: a.company || "", stage: a.stage, p: a.pInterview || 0 }[sortKey]);
    rows.sort((a, b) => (val(a) > val(b) ? 1 : val(a) < val(b) ? -1 : 0) * sortDir);
    $("#count").textContent = `${rows.length} of ${apps.length}`;
    set("#tbl-apps", table(rows, [
      { h: "Applied", key: "date", f: (a) => esc(fmtDate(a.date)) },
      { h: "Company", key: "company", f: (a) => a.link ? `<a href="${esc(a.link)}" target="_blank" rel="noopener noreferrer">${esc(a.company)}</a>` : esc(a.company) },
      { h: "Role", f: (a) => esc(a.role) }, { h: "Location", f: (a) => esc(a.location || "–") },
      { h: "Channel", f: (a) => esc(a.channel) }, { h: "Fit", f: (a) => esc(a.fit || "–") },
      { h: "Status", key: "stage", f: (a) => pill(a.stage) },
      { h: "Interview chance", key: "p", num: true, f: (a) => (a.pInterview ? pct(a.pInterview, 1) : "–") },
      { h: "Notes", f: (a) => `<span class="muted small">${esc(a.notes || "")}</span>` },
    ], "t-apps"));
    const keysByCol = ["date", "company", null, null, null, null, "stage", "p", null];
    document.querySelectorAll("#t-apps th").forEach((th, i) => keysByCol[i] && th.addEventListener("click", () => {
      sortDir = sortKey === keysByCol[i] ? -sortDir : -1; sortKey = keysByCol[i]; renderApps();
    }));
  }
  ["#q", "#f-status", "#f-via", "#f-region"].forEach((s) => $(s).addEventListener("input", renderApps));
})();
