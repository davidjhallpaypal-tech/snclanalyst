/* SNCL Analyst: static front end. No backend, no auth. Data: /data/<league>.json (built by scripts/build_data.py). */
(function () {
  "use strict";
  var $app = document.getElementById("app");
  var S = { idx: null, cache: {}, lg: null, D: null, byKey: null, teamById: null, f27: {}, season: 2026, leaders: null, search: null, leadTab: "runs" };
  var ASSET_BASE = (function () {
    var el = document.currentScript || document.querySelector('script[src$="app.js"]');
    if (el && el.src) return el.src.replace(/app\.js(\?.*)?$/, "");
    return "";
  })();

  var BAT_MODES = ["Bowled", "LBW", "Caught behind", "Caught in the field", "Caught & bowled", "Stumped", "Run out"];
  var BAT_KEYS = ["bowled", "lbw", "caught_keeper", "caught_fielder", "caught_and_bowled", "stumped", "run_out"];
  var BOWL_MODES = ["Bowled", "LBW", "Caught behind", "Caught in the field", "Caught & bowled", "Stumped"];
  var BALL_BANDS = ["0-10 balls", "11-30 balls", "31-60 balls", "61+ balls"];
  var RUN_BANDS = ["0-10 runs", "11-30 runs", "31-50 runs", "51+ runs"];

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function f(v, d) { return v == null || v === "" ? (d == null ? "-" : d) : v; }
  function num(v, dp) { return typeof v === "number" ? (dp == null ? v : v.toFixed(dp)) : "-"; }
  function sum(a) { return a.reduce(function (x, y) { return x + (y || 0); }, 0); }
  function pc(n, t) { return t ? Math.round(1000 * n / t) / 10 : null; }

  /* ---------- routing ---------- */
  function parse() {
    var p = (location.hash || "").replace(/^#\/?/, "").split("/").map(decodeURIComponent);
    if (p[0] === "" || p[0] === "home") return { page: "home" };
    if (p[0] === "about") return { page: "about" };
    if (p[0] === "divisions" || p[0] === "teams" || p[0] === "players") return { page: p[0] };
    if (p[0] === "scout") return { page: "scout", lg: "", team: "", pk: "", tab: "" };
    return { page: "scout", lg: p[0] || "", team: p[1] || "", pk: p[2] || "", tab: p[3] || "" };
  }
  function go(lg, team, pk, tab) {
    var h = "#/" + lg;
    if (team) h += "/" + encodeURIComponent(team);
    if (team && pk) h += "/" + encodeURIComponent(pk) + (tab ? "/" + tab : "");
    if (location.hash === h) render(); else location.hash = h;
  }

  function loadLeague(id) {
    if (S.cache[id]) return Promise.resolve(S.cache[id]);
    return fetch(ASSET_BASE + "data/" + id + ".json").then(function (r) {
      if (!r.ok) throw new Error("Could not load data for " + id);
      return r.json();
    }).then(function (d) {
      d.byKey = {}; d.players.forEach(function (p) { d.byKey[p.k] = p; });
      d.teamById = {}; d.teams.forEach(function (t) { d.teamById[t.id] = t; });
      d.teamByName = {}; d.teams.forEach(function (t) { d.teamByName[t.name] = t; });
      S.cache[id] = d; return d;
    });
  }

  /* ---------- small UI parts ---------- */
  function scrub(t) {
    if (t == null || t === "") return t == null ? "" : t;
    if (Array.isArray(t)) return t.map(scrub).filter(function (x) { return x; });
    var s = String(t);
    s = s.replace(/Confidence:\s*(?:Very\s+)?(?:low|medium|high)(?:\s*\([^)]*\))?\.?\s*/gi, "");
    s = s.replace(/\s*\[Small sample:[^\]]*\]\.?/gi, "");
    s = s.replace(/Small sample\s*\([^)]*\),\s*so treat as a guide only\.?\s*/gi, "");
    s = s.replace(/(?:Possibly|Inferred|Confirmed)\s+(?:pace|spin)\s*(?:\([^)]*confidence\))?\.?\s*/gi, "");
    s = s.replace(/\[(?:confirmed|inferred)\s+(Pace|Spin)(?:\/[A-Za-z-]+)?\]/gi, "[$1]");
    s = s.replace(/Without wagon-wheel data the side he favours isn't known, but\s*/gi, "");
    s = s.replace(/\s{2,}/g, " ").replace(/\s+([.,;:])/g, "$1").trim();
    return s;
  }
  function tile(v, label, sub) {
    return '<div class="tile"><b>' + esc(v) + "</b><span>" + esc(label) + "</span>" + (sub ? "<em>" + esc(sub) + "</em>" : "") + "</div>";
  }
  function list(arr, cls, emptyMsg) {
    if (!arr || !arr.length) return '<p class="empty">' + esc(emptyMsg) + "</p>";
    return '<ul class="pts ' + cls + '">' + arr.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</ul>";
  }
  function legend(a, b) {
    return '<div class="leg"><span><i style="background:var(--pitch2)"></i>' + esc(a) + '</span><span><i style="background:var(--league)"></i>' + esc(b) + "</span></div>";
  }
  /* rows: [{label, v (percent), b (baseline percent), sub}] ; hi: 'bad' (red when above league) or 'good' */
  function bars(rows, hi) {
    var max = 10;
    rows.forEach(function (r) { max = Math.max(max, r.v || 0, r.b || 0); });
    return rows.map(function (r) {
      var cls = "p";
      if (r.v != null && r.b != null && hi) {
        if (r.v >= r.b + 10) cls += hi === "bad" ? " hi" : " lo";
        else if (r.v <= r.b - 10) cls += hi === "bad" ? " lo" : " hi";
      }
      return '<div class="brow"><div class="l"><span>' + esc(r.label) + "</span><span>" + (r.v == null ? "-" : r.v + "%") +
        (r.sub ? " (" + esc(r.sub) + ")" : "") + " vs " + (r.b == null ? "-" : r.b + "%") + " league</span></div>" +
        '<div class="bar"><i class="' + cls + '" style="width:' + ((r.v || 0) / max * 100) + '%"></i></div>' +
        '<div class="bar lg2"><i class="b" style="width:' + ((r.b || 0) / max * 100) + '%"></i></div></div>';
    }).join("");
  }
  function stack(parts) {
    var t = sum(parts.map(function (p) { return p.n; }));
    if (!t) return "";
    return '<div class="stack">' + parts.filter(function (p) { return p.n; }).map(function (p) {
      return '<span class="' + p.c + '" style="width:' + (100 * p.n / t) + '%" title="' + esc(p.l) + '">' + (p.n / t > .12 ? esc(p.l) + " " + p.n : "") + "</span>";
    }).join("") + "</div>";
  }
  function formGuide(scores) {
    if (!scores || !scores.length) return "";
    return '<div class="form">' + scores.map(function (s) {
      var c = s[0] >= 100 ? "h" : s[0] >= 50 ? "h" : s[0] >= 25 ? "f" : s[0] === 0 && !s[1] ? "d" : "";
      return '<span class="sc ' + c + '" title="' + (s[2] != null ? s[2] + " balls" : "") + '">' + s[0] + (s[1] ? "*" : "") + "</span>";
    }).join("") + "</div>";
  }
  function typeChip(b) {
    var typ = b.type;
    if (typ === "Pace" || typ === "Spin") return '<span class="chip lime">' + esc(typ) + "</span>";
    return '<span class="chip">Type unknown</span>';
  }
  function typeWord(typ) {
    return typ === "Pace" || typ === "Spin" ? typ : "type unknown";
  }


  /* ---------- selectors ---------- */
  function lgInfo(id) { return S.idx.leagues.filter(function (l) { return l.id === id; })[0]; }
  function lgFor(season, div) { return S.idx.leagues.filter(function (l) { return l.season === season && l.div === div; })[0]; }
  function divName(d) { return (S.idx.names && S.idx.names[d]) || ("Division " + d); }
  function leagueSwitch(cur) {
    var L = lgInfo(cur);
    var seasons = [[2026, "Played", "2026 as played", "Every division as it finished in 2026"], [2027, "Projected", "Projected 2027", "Top 2 up, bottom 2 down in every division"]];
    var h = '<div class="leagues seasons" role="tablist" aria-label="Season">' + seasons.map(function (s) {
      var on = L.season === s[0];
      return '<button class="lg' + (on ? " on" : "") + '" data-season="' + s[0] + '" role="tab" aria-selected="' + on + '"><span class="tag">' + s[1] + "</span><b>" + esc(s[2]) + "</b><small>" + esc(s[3]) + "</small></button>";
    }).join("") + "</div>";
    var divs = (S.idx.order || []).filter(function (d) { return lgFor(L.season, d); });
    h += '<div class="sel divsel' + (L.season === 2027 ? " one" : "") + '"><div class="field"><label for="divSel">' + (L.season === 2027 ? "2027 division (projected)" : "2026 division") + '</label><select id="divSel">' +
      divs.map(function (d) { return '<option value="' + esc(d) + '"' + (d === L.div ? " selected" : "") + ">" + esc(divName(d)) + "</option>"; }).join("") + "</select></div>";
    if (L.season === 2026) {
      var D = S.cache[cur], opts = [];
      if (D) D.teams.forEach(function (t) { if (t.div27 && opts.indexOf(t.div27) < 0) opts.push(t.div27); });
      opts.sort(function (x, y) { return S.idx.order.indexOf(x) - S.idx.order.indexOf(y); });
      var f = S.f27[cur] || "";
      h += '<div class="field"><label for="f27Sel">Filter by 2027 division</label><select id="f27Sel"><option value="">All teams</option>' +
        opts.map(function (d) { return '<option value="' + esc(d) + '"' + (d === f ? " selected" : "") + ">" + esc(divName(d)) + "</option>"; }).join("") + "</select></div>";
    }
    return h + "</div>";
  }
  function f27Teams(D) {
    var f = S.f27[D.league.id] || "";
    return D.teams.filter(function (t) { return !f || t.div27 === f; });
  }
  function teamSelect(D, teamId) {
    var ts = f27Teams(D);
    if (teamId && !ts.some(function (t) { return t.id === teamId; })) ts = ts.concat(D.teams.filter(function (t) { return t.id === teamId; }));
    return '<div class="field"><label for="teamSel">Team</label><select id="teamSel"><option value="">' + (S.f27[D.league.id] ? "All teams in this filter" : "All teams in this league") + '</option>' +
      ts.map(function (t) {
        return '<option value="' + esc(t.id) + '"' + (t.id === teamId ? " selected" : "") + ">" + esc(t.short) + "</option>";
      }).join("") + "</select></div>";
  }
  function playerBox(cur) {
    return '<div class="field"><label for="plIn">Player (type to search)</label><div class="combo">' +
      '<input id="plIn" type="search" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Search players…" value="' + esc(cur ? cur.name : "") + '" aria-autocomplete="list" aria-controls="plOpts">' +
      '<div class="opts" id="plOpts" role="listbox" hidden></div></div></div>';
  }
  function playerStat(p) {
    var bits = [];
    if (p.bat) bits.push(p.bat.runs + " runs");
    if (p.bowl && p.bowl.wk) bits.push(p.bowl.wk + " wkts");
    return bits.join(" · ");
  }
  function wireSelectors(D, lg, teamId) {
    var cur = lgInfo(lg);
    document.querySelectorAll(".lg[data-season]").forEach(function (b) {
      b.onclick = function () {
        var to = lgFor(+b.dataset.season, cur.div) || lgFor(+b.dataset.season, S.idx.order[0]);
        if (to && to.id !== lg) go(to.id, "", "", "");
      };
    });
    document.getElementById("divSel").onchange = function (e) { var to = lgFor(cur.season, e.target.value); if (to) go(to.id, "", "", ""); };
    var fs = document.getElementById("f27Sel");
    if (fs) fs.onchange = function (e) { S.f27[lg] = e.target.value; go(lg, "", "", ""); };
    document.getElementById("teamSel").onchange = function (e) { go(lg, e.target.value, "", ""); };
    var inp = document.getElementById("plIn"), box = document.getElementById("plOpts"), act = -1, shown = [];
    function build(q) {
      q = (q || "").trim().toLowerCase();
      var allowed = {}; f27Teams(D).forEach(function (t) { allowed[t.name] = 1; });
      var pool = D.players.filter(function (p) { return teamId ? D.teamByName[p.team].id === teamId : allowed[p.team]; });
      if (q) pool = pool.filter(function (p) { return p.name.toLowerCase().indexOf(q) >= 0; });
      pool.sort(function (a, b) {
        var sa = ((a.bat || {}).runs || 0) + 10 * ((a.bowl || {}).wk || 0), sb = ((b.bat || {}).runs || 0) + 10 * ((b.bowl || {}).wk || 0);
        return q ? a.name.localeCompare(b.name) : sb - sa;
      });
      shown = pool.slice(0, 80); act = -1;
      box.innerHTML = shown.length ? shown.map(function (p, i) {
        return '<button class="opt" role="option" data-i="' + i + '"><span><span class="t">' + esc(p.name) + "</span>" +
          (teamId ? "" : '<span class="tm">' + esc(D.teamByName[p.team].short) + "</span>") + "</span><small>" + esc(playerStat(p)) + "</small></button>";
      }).join("") + (pool.length > 80 ? '<div class="nores">Showing 80 of ' + pool.length + ". Keep typing to narrow.</div>" : "")
        : '<div class="nores">No players match.</div>';
      box.hidden = false;
    }
    function pick(p) {
      box.hidden = true;
      var t = D.teamByName[p.team];
      go(lg, t.id, p.k, p.bat ? "bat" : "bowl");
    }
    inp.onfocus = function () { inp.select(); build(""); };
    inp.oninput = function () { build(inp.value); };
    inp.onkeydown = function (e) {
      var os = box.querySelectorAll(".opt");
      if (e.key === "ArrowDown") { act = Math.min(os.length - 1, act + 1); e.preventDefault(); }
      else if (e.key === "ArrowUp") { act = Math.max(0, act - 1); e.preventDefault(); }
      else if (e.key === "Enter") { if (shown[act < 0 ? 0 : act]) pick(shown[act < 0 ? 0 : act]); e.preventDefault(); return; }
      else if (e.key === "Escape") { box.hidden = true; return; }
      os.forEach(function (o, i) { o.classList.toggle("act", i === act); if (i === act) o.scrollIntoView({ block: "nearest" }); });
    };
    box.addEventListener("mousedown", function (e) { e.preventDefault(); });
    box.onclick = function (e) {
      var b = e.target.closest(".opt"); if (b) pick(shown[+b.dataset.i]);
    };
    document.addEventListener("click", function h(e) {
      if (!document.body.contains(inp)) { document.removeEventListener("click", h); return; }
      if (!e.target.closest(".combo")) box.hidden = true;
    });
  }

  /* ---------- views ---------- */
  function leagueHome(D) {
    var L = D.league, ts = f27Teams(D), f = S.f27[L.id] || "";
    var names = {}; ts.forEach(function (t) { names[t.name] = 1; });
    var np = D.players.filter(function (p) { return names[p.team]; }).length;
    var h = '<div class="hero photo" style="background-image:linear-gradient(90deg,rgba(1,55,59,.95),rgba(1,55,59,.6)),url(img/pavilion-800.webp)"><h1>' + esc(L.label) + '</h1><div class="sub">' + esc(L.sub) + "</div>" +
      '<div class="chips"><span class="chip lime">' + ts.length + ' teams</span><span class="chip">' + np + ' players</span>' + (f ? '<span class="chip">Filtered: ' + esc(divName(f)) + " in 2027</span>" : "") + "</div></div>";
    h += '<p class="hint">Pick a team below, or search for a player above.</p><div class="teamgrid">' + ts.map(function (t) {
      var nb = D.players.filter(function (p) { return p.team === t.name; }).length;
      return '<button class="tcard' + (t.is_eb ? " eb" : "") + '" data-team="' + esc(t.id) + '"><b>' + esc(t.short) + "</b><small>" + nb + " players</small></button>";
    }).join("") + "</div>";
    return h;
  }


  function teamView(D, t) {
    var h = '<div class="crumbs"><a href="#/' + D.league.id + '">' + esc(D.league.label) + "</a> / " + esc(t.short) + "</div>";
    h += '<div class="hero"><h1>' + esc(t.short) + '</h1><div class="sub">' + esc(D.league.label) + "</div></div>";
    if (t.std) h += '<div class="box warn" style="margin:0 0 12px">' + esc(t.std) + "</div>";
    if (t.batting) {
      h += '<div class="card"><h2>Batting line-up</h2><div class="tiles">' + tile(f(t.batting.avg_total), "Avg total") + tile(f(t.batting.runs), "Runs off the bat") +
        tile(f(t.batting.avg), "Avg per wicket") + tile(f(t.batting.sr), "Strike rate") + "</div>" +
        (t.batting.top ? '<p class="note"><b>Top run-scorers:</b> ' + esc(t.batting.top) + "</p>" : "") + "</div>";
    }
    h += '<div class="card"><h2>Squad: one-line plans</h2><p class="hint">Tap a player for the full dismissal plan.</p>' + t.squad.map(function (s) {
      var p = D.byKey[s.k]; if (!p) return "";
      return '<button class="row" data-pk="' + esc(p.k) + '"><span><span class="nm">' + esc(p.name) + '</span><span class="ln">' + esc(scrub(s.line) || "No plan (not enough data).") + '</span></span><span class="st"><b>' + esc(playerStat(p) || "-") + '</b><br><span class="go">View ›</span></span></button>';
    }).join("") + "</div>";
    if (t.attack) {
      var a = t.attack, B = D.base.bowl;
      h += '<div class="card"><h2>Bowling attack</h2><div class="tiles">' + tile(a.wk, "Wickets") + tile(num(a.avg, 2), "Average", "league " + num(B.avg, 2)) +
        tile(num(a.econ, 2), "Economy", "league " + num(B.econ, 2)) + tile(a.used, "Bowlers used") + "</div>";
      h += "<h3>How the attack takes wickets</h3>" + legend("Team", "League") + bars([
        { label: "Bowled + LBW", v: Math.round(10 * ((a.bowled || 0) + (a.lbw || 0))) / 10, b: Math.round(10 * (B.mix[0] + B.mix[1])) / 10 },
        { label: "Caught behind", v: a.ck, b: B.mix[2] }, { label: "Caught in the field", v: a.cf, b: B.mix[3] }
      ], "");
      h += "<h3>Pace v spin</h3>" + stack([{ n: a.pace_wk, l: "Pace", c: "s-pace" }, { n: a.spin_wk, l: "Spin", c: "s-spin" }, { n: Math.max(0, a.unk_wk), l: "Type unknown", c: "s-unk" }]) +
        '<p class="note">Wickets by bowler type.' +
        (a.pace && a.pace.length ? " <b>Pace:</b> " + esc(a.pace.join(", ")) + "." : "") + (a.spin && a.spin.length ? " <b>Spin:</b> " + esc(a.spin.join(", ")) + "." : "") + "</p>";
      if (a.notes && a.notes.length) h += "<h3>What it means</h3>" + list(a.notes, "", "");
      h += '<h3>Main wicket-takers</h3><table class="t"><tr><th>Bowler</th><th class="n">Wkts</th><th class="n">Avg</th><th class="n">Econ</th><th>Type</th></tr>' +
        t.top_bowlers.map(function (w) {
          var typ = (w.type === "Pace" || w.type === "Spin") ? w.type : "?";
          return '<tr data-k="' + esc(w.k) + '" data-tab="bowl"><td><b>' + esc(w.name) + '</b></td><td class="n">' + w.wk + '</td><td class="n">' + num(w.avg, 1) + '</td><td class="n">' + num(w.econ, 2) + "</td><td>" + esc(typ) + "</td></tr>";
        }).join("") + "</table></div>";
    }
    return h;
  }

  function playerHead(D, p, tab) {
    var t = D.teamByName[p.team];
    var h = '<div class="crumbs"><a href="#/' + D.league.id + '">' + esc(D.league.short) + '</a> / <a href="#/' + D.league.id + "/" + encodeURIComponent(t.id) + '">' + esc(t.short) + "</a> / " + esc(p.name) + "</div>";
    if (p.bat && p.bowl) {
      h += '<div class="tabs" role="tablist"><button class="tab' + (tab === "bat" ? " on" : "") + '" data-tab="bat" role="tab">Batting</button><button class="tab' + (tab === "bowl" ? " on" : "") + '" data-tab="bowl" role="tab">Bowling</button></div>';
    }
    return h;
  }

  function batterView(D, p) {
    var b = p.bat, B = D.base.bat, t = D.teamByName[p.team];
    var h = '<div class="hero"><h1>' + esc(p.name) + '</h1><div class="sub">' + esc(t.short) + " · " + esc(b.role || "Batter") + (b.pos ? " · usually No. " + b.pos : "") + '</div><div class="chips"><span class="chip lime">Batting</span>' + "</div></div>";
    h += '<div class="card"><h2>Key stats</h2><div class="tiles">' + tile(b.runs, "Runs", b.inn + " inns, " + b.no + " n.o.") + tile(num(b.avg, 2), "Average", "league " + B.avg) +
      tile(b.sr == null ? "-" : b.sr, "Strike rate", B.sr ? "league " + B.sr : "") + tile(b.hs, "High score", b.f100 + " x 100, " + b.f50 + " x 50") +
      tile(f(b.bpd), "Balls per dismissal") + tile(b.fours + " / " + b.sixes, "Fours / sixes") + tile(b.brp == null ? "-" : b.brp + "%", "Runs in boundaries") + tile(b.duck, "Ducks") + "</div>" +
      (b.scores && b.scores.length ? '<h3>Innings this season</h3>' + formGuide(b.scores) + '<p class="note">Green is 25+, dark is 50+, red is a duck. * is not out.</p>' : "") + "</div>";
    h += '<div class="card"><h2>How to get him out</h2>' + list(scrub(b.plan), "plan", "Not enough dismissals for a specific plan.") + "</div>";
    h += '<div class="grid2"><div class="card"><h2>Strengths</h2>' + list(scrub(b.strengths), "str", "Nothing stands out as a strength in this sample.") +
      '</div><div class="card"><h2>Weaknesses</h2>' + list(scrub(b.weaknesses), "weak", "No clear weakness showing in this sample.") + "</div></div>";
    /* dismissal breakdown */
    var rows = BAT_MODES.map(function (l, i) {
      return { label: l, v: pc(b.modes[i], b.out) || 0, b: B.mix[BAT_KEYS[i]], sub: b.modes[i] + "" };
    });
    h += '<div class="card"><h2>How he gets out v the league</h2>' + (b.out ? legend("This batter", "League baseline") + bars(rows, "bad") +
      '<p class="note">Based on ' + b.out + " dismissals. Red bars are well above the league rate. Baseline is the average across all batters in this league view.</p>" : '<p class="empty">Never dismissed (or no dismissals recorded).</p>') + "</div>";
    /* when out */
    var nb = sum(b.balls_band), nr = sum(b.runs_band);
    h += '<div class="card"><h2>When he gets out</h2>';
    if (nb) {
      h += "<h3>By balls faced</h3>" + legend("This batter", "League baseline") + bars(BALL_BANDS.map(function (l, i) { return { label: l, v: pc(b.balls_band[i], nb), b: B.balls[i], sub: b.balls_band[i] + "" }; }), "bad");
    } else h += '<p class="empty">No balls-faced data recorded for his dismissals.</p>';
    if (nr) h += "<h3>By score when out</h3>" + bars(RUN_BANDS.map(function (l, i) { return { label: l, v: pc(b.runs_band[i], nr), b: B.runs[i], sub: b.runs_band[i] + "" }; }), "bad");
    if (b.conv) h += '<p class="note"><b>Starts converted:</b> ' + esc(b.conv) + " scores of 20+ became 50+.</p>";
    h += "</div>";
    /* pace vs spin */
    var ps = b.ps || {};
    h += '<div class="card"><h2>Pace v spin</h2>';
    if (ps.classified >= 1) {
      h += "<h3>His dismissals by bowler type</h3>" + stack([{ n: ps.pace_outs, l: "Pace", c: "s-pace" }, { n: ps.spin_outs, l: "Spin", c: "s-spin" }, { n: ps.unclassified_outs, l: "Unknown", c: "s-unk" }]);
      if (ps.expected != null) h += '<p class="note">Spin was bowled in roughly <b>' + ps.expected + "%</b> of the classified overs he faced; spin took <b>" + (ps.actual == null ? "-" : ps.actual) + "%</b> of his classified outs.</p>";
    }
    if (ps.label) h += '<div class="box">' + esc(scrub(ps.label)) + "</div>";
    h += "</div>";
    /* bowlers who've had him */
    h += '<div class="card"><h2>Bowlers who have dismissed him</h2>';
    if (b.vs && b.vs.length) {
      h += b.vs.map(function (v) {
        var tm = D.teamByName[v[1]];
        var inner = '<span><span class="nm">' + esc(v[0]) + '</span><span class="ln">' + esc(tm ? tm.short : v[1]) + " · " + esc(typeWord(v[2]).toLowerCase()) + " · " + esc(v[4]) + '</span></span><span class="st"><b>' + v[3] + "x</b>" + (v[5] ? '<br><span class="go">Profile ›</span>' : "") + "</span>";
        return v[5] ? '<button class="row" data-pk="' + esc(v[5]) + '" data-tab="bowl">' + inner + "</button>" : '<div class="row" style="cursor:default">' + inner + "</div>";
      }).join("");
    } else h += '<p class="empty">No bowler data for his dismissals.</p>';
    h += "</div>";
    return h;
  }

  function bowlerView(D, p) {
    var w = p.bowl, B = D.base.bowl, t = D.teamByName[p.team], n = sum(w.modes);
    var h = '<div class="hero"><h1>' + esc(p.name) + '</h1><div class="sub">' + esc(t.short) + '</div><div class="chips"><span class="chip lime">Bowling</span>' + typeChip(w) + "</div></div>";
    h += '<div class="card"><h2>Key stats</h2><div class="tiles">' + tile(w.wk, "Wickets", w.inn + " innings") + tile(num(w.avg, 2), "Average", B.avg ? "league " + B.avg : "") + tile(num(w.econ, 2), "Economy", B.econ ? "league " + B.econ : "") +
      tile(num(w.sr, 1), "Strike rate", B.sr ? "league " + B.sr : "") + tile(w.overs, "Overs", w.mdn + " maidens") + tile(f(w.best), "Best figures") + tile(w.three + " / " + w.five, "3+ / 5+ wkt hauls") + tile((w.wides + w.nb), "Wides + no-balls") + "</div></div>";
    h += '<div class="card"><h2>How to play him</h2>' + list(scrub(w.how), "plan", "Not enough wickets for a specific plan.") + '<div class="box"><b>Type:</b> ' + esc(typeWord(w.type) === "type unknown" ? "Type unknown" : typeWord(w.type)) + "</div></div>";
    h += '<div class="grid2"><div class="card"><h2>Strengths</h2>' + list(scrub(w.strengths), "str", "Nothing stands out as a strength in this sample.") +
      '</div><div class="card"><h2>Weaknesses</h2>' + list(scrub(w.weaknesses), "weak", "No clear weakness showing in this sample.") + "</div></div>";
    h += '<div class="card"><h2>How he takes wickets v the league</h2>' + (n ? legend("This bowler", "League baseline") + bars(BOWL_MODES.map(function (l, i) { return { label: l, v: pc(w.modes[i], n) || 0, b: B.mix[i], sub: w.modes[i] + "" }; }), "good") +
      '<p class="note">From ' + n + " wickets credited to him on the scorecards. Green bars are well above the league rate.</p>" : '<p class="empty">No credited wickets.</p>') + "</div>";
    h += '<div class="card"><h2>When he takes them</h2>';
    var no = sum(w.order), np = sum(w.phase);
    if (np) h += "<h3>" + (/opening/.test(w.phase_label) ? "As opening bowler v as change bowler" : "New ball (inferred) v later") + "</h3>" + legend("This bowler", "League baseline") +
      bars([{ label: /opening/.test(w.phase_label) ? "As opening bowler" : "New ball (score 50 or under, opened)", v: pc(w.phase[0], np), b: B.phase[0], sub: w.phase[0] + "" },
        { label: /opening/.test(w.phase_label) ? "As change bowler" : "Later in the innings", v: pc(w.phase[1], np), b: B.phase[1], sub: w.phase[1] + "" }], "good");
    if (no) h += "<h3>Which batters he removes</h3>" + bars([{ label: "Top order (1-3)", v: pc(w.order[0], no), b: B.order[0], sub: w.order[0] + "" }, { label: "Middle order (4-7)", v: pc(w.order[1], no), b: B.order[1], sub: w.order[1] + "" }, { label: "Tail (8-11)", v: pc(w.order[2], no), b: B.order[2], sub: w.order[2] + "" }], "good");
    var ns = sum(w.score);
    if (ns) h += "<h3>Score of the batter when dismissed</h3>" + bars([["Under 10", 0], ["10-29", 1], ["30-49", 2], ["50+", 3]].map(function (x) { return { label: x[0], v: pc(w.score[x[1]], ns), b: B.score[x[1]], sub: w.score[x[1]] + "" }; }), "good");
    if (w.first && (w.first[0] || w.second[0])) h += '<h3>Innings split</h3><table class="t"><tr><th></th><th class="n">Wkts</th><th class="n">Avg</th><th class="n">Econ</th></tr><tr><td>Bowling first</td><td class="n">' + w.first[0] + '</td><td class="n">' + num(w.first[1], 1) + '</td><td class="n">' + num(w.first[2], 2) + '</td></tr><tr><td>Bowling second</td><td class="n">' + w.second[0] + '</td><td class="n">' + num(w.second[1], 1) + '</td><td class="n">' + num(w.second[2], 2) + "</td></tr></table>";
    if (w.pw != null) h += '<p class="note"><b>Wicket in ' + w.pw + "% of his innings.</b> " + esc(w.cons || "") + "</p>";
    h += "</div>";
    if (w.fielders) h += '<div class="card"><h2>Who takes the catches behind him</h2><p style="margin:0">' + esc(w.fielders) + "</p></div>";
    return h;
  }

  function aboutView() {
    return '<img class="banner" src="img/pavilion-800.webp" srcset="img/pavilion-800.webp 800w, img/pavilion-1400.webp 1400w" sizes="(min-width:1000px) 980px, 100vw" alt="A village cricket pavilion beside the pitch" width="800" height="450"><div class="card about"><h2>About SNCL Analyst</h2>' +
      "<p>SNCL Analyst is a scouting notebook for club cricketers. Pick a league, a team and a player to see how a batter gets out, where a bowler takes his wickets, and how to play each of them. It is independent analysis of public scorecards. It is not an official league or club product and is not affiliated with or endorsed by any league or club.</p>" +
      "<h2>Where the data comes from</h2><ul><li>Every figure is built from the public Play-Cricket scorecards of the 2026 season: runs, balls, boundaries, how out, bowler, fielder, fall of wickets and bowling figures.</li><li>The analysis covers every South Notts Cricket League division in 2026 (Divisions A to N, plus Development Green and Development Gold), and a projected 2027 version of each.</li></ul>" +
      "<h2>What it can't tell you</h2><ul><li><b>No ball-by-ball and no wagon wheels.</b> Scorecards don't show where a batter hits it or where he was caught. So there are no scoring-zone or fielding-position plans. Advice is based on how, when and to whom a batter got out.</li>" +
      "<li><b>Pace and spin are usually inferred.</b> Scorecards don't record bowling type. We infer it from who opened the bowling, stumpings and keeper catches. Only the clearer inferences are shown as Pace or Spin; otherwise the type is shown as unknown, both on the bowler's own profile and in every batter's pace v spin split. Many bowlers stay as &quot;type unknown&quot;. Treat inferred types as a hint.</li>" +
      "<li><b>A few East Bridgford bowling types were provided by David</b> rather than inferred (Tom Hodgson, Martin Mitchell, Lee Gomersall and Karl Glendenning as spin; Daniel Wright and Richard Povey as pace). Those override any inference. More can be added later.</li>" +
      "<li><b>Baselines</b> are the average across everyone in that league view, not an official league figure.</li></ul>" +
      "<h2>How the 2027 leagues were projected</h2><ul><li>The divisions are treated as one ladder: A at the top, then B, C, D, E, F, G, H, J, K, L, M and N at the bottom (there is no Division I).</li>" +
      "<li>In every division the top two go up a division and the bottom two go down. Division A keeps its top two because there is nowhere higher to go, and Division N sends two up but nobody comes in from below.</li>" +
      "<li>So 2027 Division D, for example, is Division D without its top two and bottom two, plus the bottom two from Division C and the top two from Division E.</li>" +
      "<li>Development Green and Development Gold are separate development groups, so their 2027 line-ups are left as they were in 2026.</li>" +
      "<li>The real league can differ: some divisions are different sizes, and clubs can decline promotion or be kept apart from their own other sides. This view uses the simple rule everywhere.</li>" +
      "<li>Final 2026 positions were worked out by adding up the points on every scorecard. Any points deductions or club decisions made outside the scorecards aren't included, so the real 2027 line-ups may differ.</li>" +
      "<li>Players who join, leave or move between sides in the winter aren't reflected. Figures for promoted and relegated teams come from a different division, so they may overstate or understate how a player goes in his new league.</li></ul>" +
      "<h2>Reading the charts</h2><ul><li>Dark bars are the player; grey bars are the league baseline. Red or green means well above or below the league rate.</li></ul>" +
      "<h2>Season leaders</h2><ul><li>The leaders panel on the home page covers 2026 across every division. Batting average needs at least 10 innings, bowling average at least 15 wickets and economy at least 60 overs. Divisions differ in strength, so a figure in one division isn't directly comparable with another.</li></ul>" +
      '<h2>Photo credits</h2><ul><li>Cricket photographs by Acabashi on Wikimedia Commons, licensed <a href="https://creativecommons.org/licenses/by-sa/4.0" rel="noopener">CC BY-SA 4.0</a>: <a href="https://commons.wikimedia.org/wiki/File:Eastons_CC_v_Epping_Foresters_CC_at_Little_Easton,_Essex,_England_009.jpg" rel="noopener">home page</a>, <a href="https://commons.wikimedia.org/wiki/File:Eastons_CC_v_Epping_Foresters_CC_at_Little_Easton,_Essex,_England_027.jpg" rel="noopener">pavilion</a> and <a href="https://commons.wikimedia.org/wiki/File:Hatfield_Heath_CC_v._Netteswell_CC_on_Hatfield_Heath_village_green,_Essex,_England_07.jpg" rel="noopener">batter</a>. They were cropped and compressed for this site. They show Essex village cricket, not South Notts clubs.</li></ul></div>';
  }

  /* ---------- homepage, divisions, teams, players ---------- */
  var DEV = { DGR: "Development Green", DGO: "Development Gold" };
  function yy(season) { return String(season).slice(2); }
  function leagueUrl(div, season) { var l = lgFor(season, div); return "#/" + (l ? l.id : "d27"); }
  function icon(name) {
    if (name === "search") return '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>';
    return '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12h15M13 6l6 6-6 6"/></svg>';
  }
  function seasonToggle() {
    return '<div class="seg" role="tablist" aria-label="Season">' +
      '<button class="' + (S.season === 2026 ? "on" : "") + '" data-sn="2026" role="tab" aria-selected="' + (S.season === 2026) + '">2026 as played</button>' +
      '<button class="' + (S.season === 2027 ? "on" : "") + '" data-sn="2027" role="tab" aria-selected="' + (S.season === 2027) + '">Projected 2027</button></div>';
  }
  function divButtons() {
    var order = S.idx.order || [], pyr = order.filter(function (d) { return !DEV[d]; });
    var h = '<div class="divgrid">' + pyr.map(function (d) {
      return '<a class="dbtn" href="' + leagueUrl(d, S.season) + '" aria-label="' + esc(divName(d)) + '">' + esc(d) + "</a>";
    }).join("") + "</div>";
    h += '<p class="mini">Development divisions</p><div class="devgrid">' + order.filter(function (d) { return DEV[d]; }).map(function (d) {
      return '<a class="dbtn wide" href="' + leagueUrl(d, S.season) + '">' + esc(DEV[d]) + "</a>";
    }).join("") + "</div>";
    return h;
  }
  function exploreBlock() {
    return '<section class="explore"><div class="explore-in"><h2 class="disp">Explore the divisions</h2><div class="explore-body">' +
      seasonToggle() + divButtons() + "</div></div></section>";
  }
  var LEAD_TABS = [["runs", "Runs", "Most runs"], ["wickets", "Wickets", "Most wickets"], ["batavg", "Bat avg", "Best batting average"], ["bowlavg", "Bowl avg", "Best bowling average"], ["economy", "Economy", "Best economy"]];
  function leaderFigure(tab, v) { return tab === "batavg" ? Number(v).toFixed(1) : tab === "bowlavg" || tab === "economy" ? Number(v).toFixed(2) : String(v); }
  function leaderRule(tab, R) {
    if (tab === "batavg") return "Minimum " + R.bat_inns + " innings.";
    if (tab === "bowlavg") return "Minimum " + R.bowl_wkts + " wickets.";
    if (tab === "economy") return "Minimum " + R.bowl_overs + " overs.";
    return "";
  }
  function leadersPanel() {
    var L = S.leaders; if (!L) return '<section class="leaders"><p class="loading dark">Loading leaders…</p></section>';
    var tab = S.leadTab, rows = L[tab] || [], bowl = tab === "wickets" || tab === "bowlavg" || tab === "economy";
    var h = '<section class="leaders" id="leaders"><h2 class="disp">2026 season <span>leaders</span></h2><p class="lsub">Across all divisions, 2026 as played.</p>' +
      '<div class="ltabs" role="tablist">' + LEAD_TABS.map(function (t) { return '<button class="ltab' + (t[0] === tab ? " on" : "") + '" data-lt="' + t[0] + '" role="tab" aria-selected="' + (t[0] === tab) + '">' + esc(t[1]) + "</button>"; }).join("") + "</div>" +
      '<ol class="llist">' + rows.map(function (r, i) {
        var href = "#/" + r.lg + "/" + encodeURIComponent(r.t) + "/" + encodeURIComponent(r.k) + "/" + (bowl ? "bowl" : "bat");
        return '<li><a href="' + href + '"><span class="rk">' + (i + 1) + '</span><span class="who"><b>' + esc(r.n) + "</b><small>" + esc(r.tm) + " · " + esc(divName(r.d)) + " · " + esc(r.sub) + '</small></span><span class="fig">' + esc(leaderFigure(tab, r.v)) + "</span></a></li>";
      }).join("") + "</ol>" +
      '<p class="lnote">' + esc(LEAD_TABS.filter(function (t) { return t[0] === tab; })[0][2]) + ". " + esc(leaderRule(tab, L.rules)) + " Figures are not adjusted for the strength of each division.</p></section>";
    return h;
  }
  function searchBox(ph, cls) {
    return '<form class="hsearch ' + (cls || "") + '" id="hsForm" role="search" autocomplete="off"><span class="mag">' + icon("search") + '</span>' +
      '<input id="hsIn" type="search" placeholder="' + esc(ph || (window.innerWidth < 480 ? "Players, teams or divisions" : "Search players, teams or divisions")) + '" aria-label="Search players, teams or divisions" autocomplete="off" autocapitalize="off" spellcheck="false" aria-controls="hsOpts">' +
      '<button class="go-btn" type="submit" aria-label="Search">' + icon("arrow") + '</button><div class="opts hsopts" id="hsOpts" role="listbox" hidden></div></form>';
  }
  function homeView() {
    return '<section class="hhero"><div class="hhero-text"><p class="kicker">South Nottinghamshire Cricket League</p>' +
      '<h1 class="disp">Local cricket,<br>in numbers.</h1>' + searchBox() + "</div>" +
      '<div class="hhero-photo"><img src="img/hero-1100.webp" srcset="img/hero-640.webp 640w, img/hero-1100.webp 1100w, img/hero-1600.webp 1600w" sizes="(min-width: 900px) 58vw, 100vw" width="1100" height="629" alt="A bowler follows through as the batter and wicketkeeper wait, at a village cricket match" fetchpriority="high"></div></section>' +
      '<div class="lower">' + exploreBlock() + leadersPanel() + "</div>";
  }
  function pageHeader(title, sub, img) {
    return '<div class="phead" style="background-image:linear-gradient(90deg,rgba(1,55,59,.94),rgba(1,55,59,.62)),url(img/' + img + '-1400.webp)"><h1 class="disp">' + esc(title) + "</h1><p>" + esc(sub) + "</p></div>";
  }
  function divisionsView() {
    var pyr = (S.idx.order || []);
    return pageHeader("Divisions", "Every South Notts division, 2026 as played or projected for 2027.", "pavilion") +
      '<div class="page-tools">' + seasonToggle() + "</div>" +
      '<div class="teamgrid">' + pyr.map(function (d) {
        var l = lgFor(S.season, d); if (!l) return "";
        return '<a class="tcard dlink" href="#/' + l.id + '"><b>' + esc(divName(d)) + (S.season === 2027 ? " (2027)" : "") + "</b><small>" + l.teams + " teams · " + l.players + " players</small></a>";
      }).join("") + "</div>";
  }
  function teamsView() {
    var order = S.idx.order || [];
    return pageHeader("Teams", "Every team in every division. Tap a team for its batters and bowlers.", "batter") +
      '<div class="page-tools">' + seasonToggle() + "</div>" +
      order.map(function (d) {
        var l = lgFor(S.season, d); if (!l) return "";
        return '<div class="card"><h2>' + esc(divName(d)) + (S.season === 2027 ? " (2027)" : "") + '</h2><div class="chipgrid">' + l.team_list.map(function (t) {
          return '<a class="tlink" href="#/' + l.id + "/" + encodeURIComponent(t[0]) + '">' + esc(t[1]) + "</a>";
        }).join("") + "</div></div>";
      }).join("");
  }
  function playersView() {
    return pageHeader("Players", "Search any batter or bowler in the league. Ordered by runs and wickets.", "batter") +
      '<div class="page-tools"><div class="pl-search">' + searchBox("Search players by name", "inline") + "</div></div>" + '<div class="lowerp">' + leadersPanel() + "</div>";
  }

  /* ---------- search (players, teams, divisions) ---------- */
  function loadSearch() {
    if (S.search) return Promise.resolve(S.search);
    return fetch(ASSET_BASE + "data/search.json").then(function (r) { return r.json(); }).then(function (a) { S.search = a; return a; });
  }
  function loadLeaders() {
    if (S.leaders) return Promise.resolve(S.leaders);
    return fetch(ASSET_BASE + "data/leaders.json").then(function (r) { return r.json(); }).then(function (a) { S.leaders = a; return a; });
  }
  function teamLeague(teamId, season) {
    var ls = S.idx.leagues.filter(function (l) { return l.season === season && l.team_list.some(function (t) { return t[0] === teamId; }); });
    return ls[0] || null;
  }
  function norm(x) { return String(x || "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim(); }
  function searchResults(q, playersOnly) {
    q = norm(q); var out = [];
    if (!q) return out;
    var toks = q.split(" ");
    var all = function (hay) { hay = norm(hay); return toks.every(function (t) { return hay.indexOf(t) >= 0; }); };
    if (!playersOnly) {
      (S.idx.order || []).forEach(function (d) {
        var nm = divName(d);
        if (all(nm) || q === norm(d) || q === "div " + norm(d) || q === "division " + norm(d)) out.push({ kind: "Division", label: nm, sub: (S.season === 2027 ? "Projected 2027" : "2026 as played"), href: leagueUrl(d, S.season) });
      });
      var seen = {};
      S.idx.leagues.filter(function (l) { return l.season === S.season; }).forEach(function (l) {
        l.team_list.forEach(function (t) {
          if (seen[t[0]] || !all(t[1])) return; seen[t[0]] = 1;
          out.push({ kind: "Team", label: t[1], sub: divName(l.div), href: "#/" + l.id + "/" + encodeURIComponent(t[0]) });
        });
      });
    }
    if (S.search) {
      var pl = [];
      for (var i = 0; i < S.search.length && pl.length < 400; i++) {
        var r = S.search[i];
        if (all(r[0])) pl.push(r);
      }
      pl.sort(function (a, b) {
        var ea = norm(a[0]).indexOf(q) === 0 ? 0 : 1, eb = norm(b[0]).indexOf(q) === 0 ? 0 : 1;
        return ea - eb || (b[5] + 10 * b[6]) - (a[5] + 10 * a[6]);
      });
      pl.slice(0, 8).forEach(function (r) {
        var l = teamLeague(r[2], S.season) || teamLeague(r[2], 2026);
        if (!l) return;
        var bits = []; if (r[5]) bits.push(r[5] + " runs"); if (r[6]) bits.push(r[6] + " wkts");
        out.push({ kind: "Player", label: r[0], sub: r[1] + " · " + divName(l.div) + (bits.length ? " · " + bits.join(", ") : ""),
          href: "#/" + l.id + "/" + encodeURIComponent(r[2]) + "/" + encodeURIComponent(r[4]) + "/" + (r[5] ? "bat" : "bowl") });
      });
    }
    return out;
  }
  function wireSearch(playersOnly) {
    var form = document.getElementById("hsForm"); if (!form) return;
    var inp = document.getElementById("hsIn"), box = document.getElementById("hsOpts"), act = -1, shown = [];
    function draw() {
      shown = searchResults(inp.value, playersOnly); act = -1;
      if (!inp.value.trim()) { box.hidden = true; return; }
      box.innerHTML = shown.length ? shown.map(function (r, i) {
        return '<a class="opt" role="option" href="' + esc(r.href) + '" data-i="' + i + '"><span><span class="t">' + esc(r.label) + '</span><span class="tm">' + esc(r.sub) + "</span></span><small>" + esc(r.kind) + "</small></a>";
      }).join("") : '<div class="nores">' + (S.search ? "Nothing matches that." : "Searching…") + "</div>";
      box.hidden = false;
    }
    function ensure() { if (!S.search) loadSearch().then(draw).catch(function () {}); }
    inp.onfocus = ensure; inp.oninput = function () { ensure(); draw(); };
    inp.onkeydown = function (e) {
      var os = box.querySelectorAll(".opt");
      if (e.key === "ArrowDown") { act = Math.min(os.length - 1, act + 1); e.preventDefault(); }
      else if (e.key === "ArrowUp") { act = Math.max(0, act - 1); e.preventDefault(); }
      else if (e.key === "Escape") { box.hidden = true; return; }
      else return;
      os.forEach(function (o, i) { o.classList.toggle("act", i === act); if (i === act) o.scrollIntoView({ block: "nearest" }); });
    };
    form.onsubmit = function (e) {
      e.preventDefault();
      var go1 = function () { var r = shown[act < 0 ? 0 : act]; if (r) { box.hidden = true; location.hash = r.href; } else draw(); };
      if (S.search) { shown = searchResults(inp.value, playersOnly); go1(); } else loadSearch().then(function () { shown = searchResults(inp.value, playersOnly); go1(); });
    };
    box.addEventListener("click", function () { box.hidden = true; });
    document.addEventListener("click", function h(e) {
      if (!document.body.contains(form)) { document.removeEventListener("click", h); return; }
      if (!e.target.closest(".hsearch")) box.hidden = true;
    });
  }
  function wireHome(playersOnly) {
    $app.querySelectorAll("[data-sn]").forEach(function (b) { b.onclick = function () { S.season = +b.dataset.sn; render(); }; });
    $app.querySelectorAll("[data-lt]").forEach(function (b) {
      b.onclick = function () {
        S.leadTab = b.dataset.lt;
        var el = document.getElementById("leaders"), tmp = document.createElement("div"); tmp.innerHTML = leadersPanel();
        el.parentNode.replaceChild(tmp.firstChild, el); wireHome(playersOnly);
      };
    });
    wireSearch(playersOnly);
  }
  function renderStatic(r) {
    var done = function (html, title) {
      $app.innerHTML = html; document.title = title; wireHome(r.page === "players"); window.scrollTo(0, 0);
    };
    if (r.page === "home" || r.page === "players") {
      var draw = function () { done(r.page === "home" ? homeView() : '<div class="wrap page">' + playersView() + "</div>", r.page === "home" ? "SNCL Analyst: local cricket, in numbers" : "Players - SNCL Analyst"); };
      draw(); loadLeaders().then(function () { if (parse().page === r.page) draw(); });
    } else if (r.page === "divisions") done('<div class="wrap page">' + divisionsView() + "</div>", "Divisions - SNCL Analyst");
    else done('<div class="wrap page">' + teamsView() + "</div>", "Teams - SNCL Analyst");
  }

  /* ---------- main render ---------- */
  function render() {
    var r = parse();
    ["divisions", "teams", "players", "scout"].forEach(function (n) { document.getElementById("nav-" + n).classList.toggle("on", r.page === n); });
    document.body.classList.toggle("is-home", r.page === "home");
    if (r.page === "about") { $app.innerHTML = '<div class="wrap page">' + aboutView() + "</div>"; window.scrollTo(0, 0); document.title = "About - SNCL Analyst"; return; }
    if (r.page !== "scout") { renderStatic(r); return; }
    var lg = r.lg && S.idx.leagues.some(function (l) { return l.id === r.lg; }) ? r.lg : (S.idx.default || S.idx.leagues[0].id);
    $app.innerHTML = '<div class="wrap page"><p class="loading">Loading ' + esc(lg) + "…</p></div>";
    loadLeague(lg).then(function (D) {
      var team = r.team && D.teamById[r.team] ? r.team : "";
      var p = r.pk && D.byKey[r.pk] ? D.byKey[r.pk] : null;
      if (p) team = D.teamByName[p.team].id;
      var tab = p ? (r.tab === "bowl" && p.bowl ? "bowl" : r.tab === "bat" && p.bat ? "bat" : p.bat ? "bat" : "bowl") : "";
      var h = leagueSwitch(lg) + '<div class="sel">' + teamSelect(D, team) + playerBox(p) + "</div>";
      var title = "SNCL Analyst";
      if (p) { h += playerHead(D, p, tab) + (tab === "bat" ? batterView(D, p) : bowlerView(D, p)); title = p.name + " - SNCL Analyst"; }
      else if (team) { h += teamView(D, D.teamById[team]); title = D.teamById[team].short + " - SNCL Analyst"; }
      else h += leagueHome(D);
      $app.innerHTML = '<div class="wrap page">' + h + "</div>"; document.title = title;
      wireSelectors(D, lg, team);
      $app.querySelectorAll("[data-team]").forEach(function (b) { b.onclick = function () { go(lg, b.dataset.team, "", ""); }; });
      $app.querySelectorAll("button.row[data-pk]").forEach(function (b) {
        b.onclick = function () { var q = D.byKey[b.dataset.pk]; go(lg, D.teamByName[q.team].id, q.k, b.dataset.tab || (q.bat ? "bat" : "bowl")); };
      });
      $app.querySelectorAll("tr[data-k]").forEach(function (b) {
        b.onclick = function () { var q = D.byKey[b.dataset.k]; if (q) go(lg, D.teamByName[q.team].id, q.k, b.dataset.tab); };
      });
      $app.querySelectorAll(".tab").forEach(function (b) { b.onclick = function () { go(lg, team, p.k, b.dataset.tab); }; });
      window.scrollTo(0, 0);
    }).catch(function (e) { $app.innerHTML = '<div class="wrap page"><div class="card"><b>Something went wrong.</b><p>' + esc(e.message) + "</p></div></div>"; });
  }

  fetch(ASSET_BASE + "data/index.json").then(function (r) { return r.json(); }).then(function (idx) {
    S.idx = idx; window.addEventListener("hashchange", render); render();
  }).catch(function (e) { $app.innerHTML = '<div class="wrap page"><div class="card"><b>Could not load data.</b><p>' + esc(e.message) + "</p></div></div>"; });
})();
