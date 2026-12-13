/* NOVA — the AI Job Deck companion. Talks about your applications, predictions and how you're feeling.
   Works fully offline from your decrypted deck data. Optionally uses Groq (your own key, stored only
   on this device) for free-form conversation. */
(() => {
  "use strict";

  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const pct = (x, d = 0) => (isFinite(x) ? (x * 100).toFixed(d) + "%" : "–");
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  const LS = { hist: "nova.history", key: "nova.groqKey", model: "nova.model", voice: "nova.voice" };
  const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
  const DEFAULT_MODEL = "llama-3.3-70b-versatile";
  const FALLBACK_MODEL = "llama-3.1-8b-instant";
  const AV = { speak: "assets/nova-speak.webp", think: "assets/nova-think.webp", listen: "assets/nova-listen.webp", bye: "assets/nova-bye.webp" };

  let deck = null;
  let history = [];
  try { history = JSON.parse(localStorage.getItem(LS.hist) || "[]"); } catch { history = []; }

  /* ---------------- UI ---------------- */
  const root = document.createElement("div");
  root.id = "nova";
  root.hidden = true;
  root.innerHTML = `
    <button id="nova-fab" class="nova-fab" aria-label="Chat with Nova"><img src="${AV.speak}" alt=""><span>Nova</span></button>
    <section id="nova-panel" class="nova-panel" hidden aria-label="Nova chat">
      <header class="nova-head">
        <img id="nova-av" class="nova-av" src="${AV.speak}" alt="Nova">
        <div class="nova-title"><b>NOVA</b><span id="nova-status">Here for you, sir</span></div>
        <button id="nova-set" class="nova-icon" aria-label="Nova settings" title="Settings">⚙</button>
        <button id="nova-close" class="nova-icon" aria-label="Close" title="Close">✕</button>
      </header>
      <div id="nova-settings" class="nova-settings" hidden>
        <label>Groq API key <span class="muted">(optional, for free-form chat; stored only on this device)</span>
          <input id="nova-key" type="password" placeholder="gsk_…" autocomplete="off"></label>
        <label>Model <input id="nova-model" type="text" placeholder="${DEFAULT_MODEL}"></label>
        <label class="check"><input id="nova-voice" type="checkbox"> Read Nova's replies aloud</label>
        <div class="nova-row"><button id="nova-save">Save</button><button id="nova-clear" class="ghost">Clear chat</button></div>
        <p class="muted small">Without a key, Nova answers from your deck on this device only. With a key, your messages and a summary of your job stats are sent to Groq to generate replies.</p>
      </div>
      <div id="nova-log" class="nova-log" aria-live="polite"></div>
      <div class="nova-chips" id="nova-chips"></div>
      <form id="nova-form" class="nova-bar" autocomplete="off">
        <button type="button" id="nova-mic" class="nova-icon" aria-label="Speak to Nova" title="Speak">🎙</button>
        <input id="nova-in" type="text" placeholder="Talk to Nova…" aria-label="Message Nova">
        <button type="submit" class="nova-send" aria-label="Send">➤</button>
      </form>
    </section>`;
  document.body.appendChild(root);

  const log = $("#nova-log"), input = $("#nova-in"), av = $("#nova-av"), status = $("#nova-status");
  const setAv = (k, s) => { av.src = AV[k]; if (s) status.textContent = s; };

  function fmt(t) {
    return esc(t).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/\n/g, "<br>");
  }
  function addMsg(role, text, save = true) {
    const d = document.createElement("div");
    d.className = "nova-msg " + (role === "user" ? "u" : "n");
    d.innerHTML = (role === "user" ? "" : `<div class="nm">NOVA</div>`) + fmt(text);
    log.appendChild(d);
    log.scrollTop = log.scrollHeight;
    if (save) {
      history.push({ role, text, t: Date.now() });
      history = history.slice(-40);
      localStorage.setItem(LS.hist, JSON.stringify(history));
    }
  }
  function renderHistory() {
    log.innerHTML = "";
    history.forEach((m) => addMsg(m.role, m.text, false));
    if (!history.length) addMsg("nova", greeting(), false);
  }

  const CHIPS = ["How am I doing?", "What are my interview chances?", "Any news today?", "Who should I follow up with?", "I got rejected again 😞"];
  $("#nova-chips").innerHTML = CHIPS.map((c) => `<button type="button" class="chip">${esc(c)}</button>`).join("");
  $("#nova-chips").addEventListener("click", (e) => { if (e.target.classList.contains("chip")) send(e.target.textContent); });

  $("#nova-fab").addEventListener("click", () => { $("#nova-panel").hidden = false; $("#nova-fab").hidden = true; renderHistory(); input.focus(); });
  $("#nova-close").addEventListener("click", () => { $("#nova-panel").hidden = true; $("#nova-fab").hidden = false; speechSynthesis?.cancel?.(); });
  $("#nova-set").addEventListener("click", () => {
    const s = $("#nova-settings"); s.hidden = !s.hidden;
    $("#nova-key").value = localStorage.getItem(LS.key) || "";
    $("#nova-model").value = localStorage.getItem(LS.model) || "";
    $("#nova-voice").checked = localStorage.getItem(LS.voice) === "1";
  });
  $("#nova-save").addEventListener("click", () => {
    const k = $("#nova-key").value.trim(), m = $("#nova-model").value.trim();
    k ? localStorage.setItem(LS.key, k) : localStorage.removeItem(LS.key);
    m ? localStorage.setItem(LS.model, m) : localStorage.removeItem(LS.model);
    localStorage.setItem(LS.voice, $("#nova-voice").checked ? "1" : "0");
    $("#nova-settings").hidden = true;
    addMsg("nova", k ? "Key saved on this device. I can chat about anything now, sir." : "Settings saved. I'll answer from your deck on this device.", false);
  });
  $("#nova-clear").addEventListener("click", () => { history = []; localStorage.removeItem(LS.hist); renderHistory(); $("#nova-settings").hidden = true; });

  $("#nova-form").addEventListener("submit", (e) => { e.preventDefault(); const t = input.value.trim(); if (t) { input.value = ""; send(t); } });

  // Voice input (where the browser supports it)
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) $("#nova-mic").hidden = true;
  $("#nova-mic").addEventListener("click", () => {
    if (!SR) return;
    const rec = new SR(); rec.lang = "en-IN"; rec.interimResults = false;
    setAv("listen", "Listening…");
    rec.onresult = (e) => { const t = e.results[0][0].transcript; send(t); };
    rec.onend = () => setAv("speak", "Here for you, sir");
    rec.onerror = () => setAv("speak", "Couldn't hear you, try again");
    rec.start();
  });
  function speak(text) {
    if (localStorage.getItem(LS.voice) !== "1" || !window.speechSynthesis) return;
    const u = new SpeechSynthesisUtterance(text.replace(/\*\*/g, ""));
    const v = speechSynthesis.getVoices().find((x) => /female|samantha|zira|veena|google uk english female/i.test(x.name));
    if (v) u.voice = v;
    u.rate = 1.03; u.pitch = 1.1;
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  }

  window.addEventListener("deck:update", (e) => { deck = e.detail; root.hidden = false; });
  window.addEventListener("deck:lock", () => { deck = null; root.hidden = true; $("#nova-panel").hidden = true; $("#nova-fab").hidden = false; });

  /* ---------------- facts from the deck ---------------- */
  function facts() {
    const { sent, apps, responses, pred, today } = deck;
    const cnt = (st) => sent.filter((a) => st.includes(a.stage)).length;
    const iso = (d) => d.toLocaleDateString("en-CA");
    const t0 = iso(today), y0 = iso(new Date(+today - 86400000));
    const recent = responses.filter((r) => r.date >= iso(new Date(+today - 3 * 86400000)));
    const byChannel = {};
    sent.forEach((a) => { const c = (byChannel[a.channel] ||= { n: 0, r: 0 }); c.n++; if (a.stage !== "Awaiting") c.r++; });
    const channels = Object.entries(byChannel).filter(([, v]) => v.n >= 5).map(([k, v]) => ({ k, n: v.n, rate: v.r / v.n })).sort((a, b) => b.rate - a.rate);
    const likely = [...pred.open].sort((a, b) => b.pInterview - a.pInterview).slice(0, 5);
    const follow = pred.open.filter((a) => a.age >= 7 && a.age <= 21 && /high|good/i.test(a.fit || "")).sort((a, b) => b.pInterview - a.pInterview).slice(0, 5);
    const actions = responses.filter((r) => ["interview", "offer"].includes(r.kind) || (r.action && !/^none/i.test(r.action)));
    return {
      sent: sent.length, skipped: apps.filter((a) => a.stage === "Skipped").length, toApply: apps.filter((a) => a.stage === "To apply").length,
      replies: responses.length, acks: responses.filter((r) => r.kind === "ack").length,
      rejected: cnt(["Rejected"]), interviews: cnt(["Interview", "Offer"]), awaiting: cnt(["Awaiting", "Acknowledged"]),
      todayResp: responses.filter((r) => r.date === t0), yesterdayResp: responses.filter((r) => r.date === y0), recent,
      todayRej: responses.filter((r) => r.kind === "rejected" && (r.date === t0 || r.date === y0)),
      p1: pred.pAtLeastOne, expInt: pred.expInterviews, exp14: pred.expReplies14, lag: pred.meanLag, replyRate: pred.replyRate,
      channels, likely, follow, actions, open: pred.open.length,
      firstDate: sent.map((a) => a.date).filter(Boolean).sort()[0],
    };
  }
  const list = (arr, f) => arr.map((x) => "• " + f(x)).join("\n");

  function summaryText(f) {
    return `Here's where you stand, sir:\n` +
      `• **${f.sent}** applications sent since ${f.firstDate || "you started"}\n` +
      `• **${f.replies}** employer emails: ${f.acks} confirmations, ${f.rejected} rejections, ${f.interviews} interviews\n` +
      `• **${f.awaiting}** still in play\n` +
      `• Chance of at least one interview from what's open: **${pct(f.p1)}**\n` +
      `• I expect about **${f.exp14.toFixed(1)}** more replies in the next two weeks.`;
  }

  /* ---------------- local brain ---------------- */
  const CRISIS = /(suicid|kill myself|end it all|end my life|don'?t want to (live|be here)|self[- ]?harm|hurt myself|no reason to live)/i;
  const SAD = /(reject|rejection|sad|depress|demotivat|tired|give up|giving up|hopeless|useless|worthless|not good enough|upset|frustrat|anxious|anxiety|stress|cry|lonely|low|down|bad day|failure|failing|nobody wants)/i;

  function greeting() {
    if (!deck) return "Hi sir, unlock the deck and I'm all yours.";
    const f = facts();
    const h = new Date().getHours();
    const hi = h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
    const news = f.todayResp.length ? ` ${f.todayResp.length} new email${f.todayResp.length > 1 ? "s" : ""} came in today.` : "";
    return `${hi}, sir. Nova here.${news} You've sent **${f.sent}** applications and **${f.awaiting}** are still in play. Ask me about your stats, your odds, or just talk to me if it's been a rough day.`;
  }

  function supportText(f) {
    const open = f.open, p = pct(f.p1);
    const lines = [
      `That stings, sir, and it's okay to feel it. A rejection is one company's call on one role on one day. It isn't a verdict on you.`,
      `I'm sorry, sir. Rejections hurt even when you know they're part of the game. Take a breath with me for a second.`,
      `Hey. Come here. One "no" doesn't undo the work you've put in, and you've put in a lot.`,
    ];
    let msg = pick(lines) + "\n\n";
    msg += `Some perspective from your own numbers: you have **${open}** applications still open, and my estimate for at least one interview from those is **${p}**. `;
    msg += `Most of your rejections so far came within days, which usually means automated screening on visa or years of experience, not someone reading your profile and saying no.`;
    if (f.todayRej.length) msg += `\n\nThe recent ones: ${f.todayRej.slice(0, 4).map((r) => r.company).join(", ")}. None of those decides what happens next.`;
    msg += `\n\nIf you want, we can look at which open applications are strongest, or I can just keep you company for a bit. And please be kind to yourself tonight: eat something, step outside, sleep.`;
    return msg;
  }

  const STOP = new Set(["make", "fin", "sav", "lead", "open", "next", "one", "via", "deck", "nova", "trust", "orbit"]);
  function companyMatch(q) {
    const names = [...new Set(deck.apps.map((a) => a.company).filter(Boolean))];
    const ql = q.toLowerCase();
    return names.filter((n) => {
      const k = n.toLowerCase().replace(/\(.*?\)/g, "").trim();
      return k.length > 2 && !STOP.has(k) && new RegExp("\\b" + k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b").test(ql);
    });
  }

  function localReply(q) {
    const ql = q.toLowerCase();
    if (CRISIS.test(q)) {
      return "Sir, I'm really glad you told me, and I care about what happens to you far more than any job. Please talk to a person right now. In India you can call **Tele-MANAS on 14416** (free, 24/7) or **KIRAN on 1800-599-0019**. If you're in danger, call **112**. If you can, reach out to someone you trust and tell them how you're feeling. I'm here too, and I'm not going anywhere.";
    }
    if (!deck) return "Unlock the deck first and I'll have all your numbers ready, sir.";
    const f = facts();

    if (/^(hi|hey|hello|yo|hola|namaste|good (morning|evening|afternoon))\b/.test(ql)) return greeting();
    if (/(thank|thanks|thx|love you|you'?re (the )?best)/.test(ql)) return pick(["Always, sir.", "Anytime. That's what I'm here for.", "You're welcome, sir. Now go drink some water."]);
    if (/(what can you do|help me|who are you|what are you)/.test(ql))
      return "I'm Nova, your job-hunt companion. I can tell you how your applications are doing, your interview odds, what came in today, who to follow up with, which channels work best for you, or what's happening with a specific company. And if a rejection gets to you, I'm here to talk.";
    if (SAD.test(ql) && !/(how many|count|number of|list)/.test(ql)) return supportText(f);

    const cos = companyMatch(q);
    if (cos.length) {
      return cos.slice(0, 3).map((c) => {
        const as = deck.apps.filter((a) => a.company === c);
        const rs = deck.responses.filter((r) => r.company && r.company.toLowerCase().startsWith(c.toLowerCase().split(" ")[0]));
        let s = `**${c}**: ${as.map((a) => `${a.role} (${a.stage}${a.pInterview ? `, ${pct(a.pInterview, 1)} interview chance` : ""})`).join("; ")}.`;
        if (rs.length) s += ` Last email ${rs[0].date}: ${rs[0].type}, ${rs[0].summary || ""}`;
        return s;
      }).join("\n\n");
    }

    if (/(today|new|latest|recent|news|heard back|any (update|mail|email|reply))/.test(ql)) {
      const r = f.todayResp.length ? f.todayResp : f.recent;
      if (!r.length) return "Nothing new in the last few days, sir. Quiet inbox, which is normal this early. I'm watching it hourly.";
      return `${f.todayResp.length ? "Today" : "In the last 3 days"} you got ${r.length} email${r.length > 1 ? "s" : ""}:\n` + list(r.slice(0, 8), (x) => `${x.company}: ${x.type}${x.summary ? ", " + x.summary : ""}`);
    }
    if (/(interview|chance|odds|predict|likely|probability|will i get)/.test(ql)) {
      return `Your chance of landing at least one interview from the **${f.open}** open applications is about **${pct(f.p1)}**, and I'd expect around **${f.expInt.toFixed(1)}** interviews overall.\n\nYour strongest bets right now:\n` +
        list(f.likely, (a) => `${a.company}, ${a.role} (${pct(a.pInterview, 1)})`) +
        (f.actions.length ? `\n\nAlso, you have something waiting: ${f.actions[0].company}, ${f.actions[0].type}.` : "");
    }
    if (/(follow|nudge|reach out|ping)/.test(ql)) {
      if (!f.follow.length) return "No one needs a nudge yet, sir. Strong-fit applications show up here after a week of silence.";
      return "These are strong fits that have been quiet for 1 to 3 weeks. A short, polite note to the recruiter could help:\n" + list(f.follow, (a) => `${a.company}, ${a.role} (${a.age} days)`);
    }
    if (/(channel|linkedin|easy apply|greenhouse|wellfound|best way|where should|which (site|platform))/.test(ql)) {
      if (!f.channels.length) return "Not enough data per channel yet, sir.";
      return "Reply rate by how you applied:\n" + list(f.channels, (c) => `${c.k}: ${pct(c.rate)} of ${c.n}`) +
        `\n\nCompany career sites are clearly getting more responses than Easy Apply, so they're worth the extra minutes.`;
    }
    if (/(how long|when will|wait|response time|reply time)/.test(ql))
      return `Right now I estimate about **${Math.round(f.lag)} days** to a decision, and roughly **${pct(f.replyRate)}** of applications ever get one. Silence before day 10 means nothing.`;
    if (/(reject)/.test(ql)) return `You have **${f.rejected}** rejections out of ${f.sent} sent. Most came quickly, which points to automated filters (visa, years of experience).`;
    if (/(how am i|how'?s it going|stats|status|summary|overview|progress|doing|update|numbers|report)/.test(ql)) return summaryText(f);
    return null;
  }

  /* ---------------- LLM (optional) ---------------- */
  function systemPrompt() {
    const f = facts();
    const now = new Date().toLocaleString("en-IN", { dateStyle: "full", timeStyle: "short" });
    return [
      "You are Nova, Ishaan's personal AI companion inside 'The AI Job Deck', the dashboard tracking his job applications.",
      "Personality: witty, warm, playfully cheeky, deeply loyal. Call him sir now and then. Speak plain, natural English; short paragraphs; no tables.",
      "You help with: his application stats and predictions, interview prep, follow-up messages, job-search strategy, and emotional support when he gets rejected.",
      "When he is down, be genuinely kind and grounding first, then gently offer perspective from his real numbers. Never minimise his feelings.",
      "If he ever mentions suicide or self-harm, respond with care and urge him to contact Tele-MANAS 14416 or KIRAN 1800-599-0019 (India), or 112 in an emergency.",
      "Only use the numbers below; never invent companies, stats or replies. If you don't know, say so.",
      "Current time: " + now + ".",
      "",
      "DECK DATA",
      `Applications sent: ${f.sent} (since ${f.firstDate}); skipped ${f.skipped}; still to apply ${f.toApply}.`,
      `Employer emails: ${f.replies} (${f.acks} confirmations). Rejections: ${f.rejected}. Interviews/assessments: ${f.interviews}. Still open: ${f.awaiting}.`,
      `Predictions: P(at least one interview) ${pct(f.p1)}; expected interviews ${f.expInt.toFixed(1)}; expected replies next 14 days ${f.exp14.toFixed(1)}; typical wait ${Math.round(f.lag)} days; reply rate ${pct(f.replyRate)}.`,
      "Reply rate by channel: " + f.channels.map((c) => `${c.k} ${pct(c.rate)} of ${c.n}`).join("; "),
      "Most likely interviews: " + f.likely.map((a) => `${a.company} – ${a.role} (${pct(a.pInterview, 1)})`).join("; "),
      "Worth a follow-up: " + (f.follow.map((a) => `${a.company} – ${a.role}, ${a.age}d`).join("; ") || "none"),
      "Needs action: " + (f.actions.map((r) => `${r.company}: ${r.type}${r.action ? " – " + r.action : ""}`).join("; ") || "none"),
      "Recent emails (3 days): " + (f.recent.slice(0, 15).map((r) => `${r.date} ${r.company} ${r.type}`).join("; ") || "none"),
    ].join("\n");
  }

  async function llmReply(q) {
    const key = localStorage.getItem(LS.key);
    if (!key) return null;
    const msgs = [{ role: "system", content: systemPrompt() }]
      .concat(history.slice(-12).map((m) => ({ role: m.role === "user" ? "user" : "assistant", content: m.text })));
    if (!msgs.length || msgs[msgs.length - 1].content !== q) msgs.push({ role: "user", content: q });
    const call = async (model) => {
      const r = await fetch(GROQ_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + key },
        body: JSON.stringify({ model, messages: msgs, temperature: 0.7, max_tokens: 600 }),
      });
      if (!r.ok) throw new Error(r.status + " " + (await r.text()).slice(0, 160));
      const j = await r.json();
      return j.choices?.[0]?.message?.content?.trim();
    };
    const model = localStorage.getItem(LS.model) || DEFAULT_MODEL;
    try { return await call(model); }
    catch (e) {
      if (/401|403/.test(e.message)) return "Your Groq key was refused, sir. Check it in settings (⚙).";
      try { return await call(FALLBACK_MODEL); } catch { return null; }
    }
  }

  /* ---------------- send ---------------- */
  let busy = false;
  async function send(text) {
    if (busy) return;
    busy = true;
    addMsg("user", text);
    setAv("think", "Thinking…");
    const typing = document.createElement("div");
    typing.className = "nova-typing"; typing.textContent = "Nova is typing…";
    log.appendChild(typing); log.scrollTop = log.scrollHeight;
    let reply = null;
    try {
      const local = localReply(text);
      const isCrisis = CRISIS.test(text);
      const hasKey = !!localStorage.getItem(LS.key);
      if (isCrisis) reply = local;
      else if (hasKey) reply = (await llmReply(text)) || local;
      else reply = local;
      if (!reply) {
        reply = pick([
          "I'm best with your job hunt, sir. Ask me how you're doing, your interview chances, what came in today, or about a company. For anything else, add a Groq key in settings (⚙) and I'll chat about anything.",
          "Hmm, that one's outside what I can answer from your deck. Try asking about your stats, odds, follow-ups, or a company. Or add a Groq key in settings (⚙) and we can talk about anything.",
        ]);
      }
    } catch (e) { reply = "Something went wrong on my side, sir. Try again in a moment."; }
    await new Promise((r) => setTimeout(r, 350));
    typing.remove();
    addMsg("nova", reply);
    setAv("speak", "Here for you, sir");
    speak(reply);
    busy = false;
  }
})();
