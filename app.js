/* SNCL Analyst: static front end. No backend, no auth. Data: /data/<league>.json (built by scripts/build_data.py). */
(function () {
  "use strict";
  var $app = document.getElementById("app");
  var S = { idx: null, cache: {}, lg: null, D: null, byKey: null, teamById: null, f27: {} };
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
    var h = decodeURIComponent((location.hash || "").replace(/^#\/?/, ""));
    var p = (location.hash || "").replace(/^#\/?/, "").split("/").map(decodeURIComponent);
    if (p[0] === "about") return { page: "about" };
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
  function confChip(c) {
    var k = /High/.test(c) ? "good" : /Medium/.test(c) && !/Low/.test(c) ? "" : /Low|Insufficient|Very/.test(c) ? "warn" : "";
    return '<span class="chip ' + k + '">Confidence: ' + esc(c) + "</span>";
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
    var typ = b.type, conf = String(b.tconf || "");
    if ((typ === "Pace" || typ === "Spin") && conf === "Confirmed") return '<span class="chip lime">' + esc(typ) + " (confirmed)</span>";
    if ((typ === "Pace" || typ === "Spin") && /^(Medium|High)$/i.test(conf)) return '<span class="chip lime">' + esc(typ) + " (inferred, " + esc(conf.toLowerCase()) + ")</span>";
    return '<span class="chip">Type unknown</span>';
  }
  function bowlerTypeLine(typ) {
    if (typ === "Pace" || typ === "Spin") return typ;
    if (typ && /confirmed/i.test(typ)) return typ;
    return "type unknown";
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
        opts.map(function (d) { return '<option value="' + esc(d) + '"' + (d === f ? " selected" : "") + ">" + esc(divName(d)) + " in 2027</option>"; }).join("") + "</select></div>";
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
    var h = '<div class="hero"><h1>' + esc(L.label) + '</h1><div class="sub">' + esc(L.sub) + "</div>" +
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
      return '<button class="row" data-pk="' + esc(p.k) + '"><span><span class="nm">' + esc(p.name) + '</span><span class="ln">' + esc(s.line || "No plan (not enough data).") + '</span></span><span class="st"><b>' + esc(playerStat(p) || "-") + '</b><br><span class="go">View ›</span></span></button>';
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
        '<p class="note">Wickets by bowler type. Types are confirmed where we have them, otherwise inferred at medium or high confidence only. Low-confidence inferences count as unknown.' +
        (a.pace && a.pace.length ? " <b>Pace:</b> " + esc(a.pace.join(", ")) + "." : "") + (a.spin && a.spin.length ? " <b>Spin:</b> " + esc(a.spin.join(", ")) + "." : "") + "</p>";
      if (a.notes && a.notes.length) h += "<h3>What it means</h3>" + list(a.notes, "", "");
      h += '<h3>Main wicket-takers</h3><table class="t"><tr><th>Bowler</th><th class="n">Wkts</th><th class="n">Avg</th><th class="n">Econ</th><th>Type</th></tr>' +
        t.top_bowlers.map(function (w) {
          var typ = (w.type === "Pace" || w.type === "Spin") ? (w.type + (w.tconf === "Confirmed" ? " (confirmed)" : "")) : "?";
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
    var h = '<div class="hero"><h1>' + esc(p.name) + '</h1><div class="sub">' + esc(t.short) + " · " + esc(b.role || "Batter") + (b.pos ? " · usually No. " + b.pos : "") + '</div><div class="chips"><span class="chip lime">Batting</span>' + confChip(b.conf) + "</div></div>";
    h += '<div class="card"><h2>Key stats</h2><div class="tiles">' + tile(b.runs, "Runs", b.inn + " inns, " + b.no + " n.o.") + tile(num(b.avg, 2), "Average", "league " + B.avg) +
      tile(b.sr == null ? "-" : b.sr, "Strike rate", B.sr ? "league " + B.sr : "") + tile(b.hs, "High score", b.f100 + " x 100, " + b.f50 + " x 50") +
      tile(f(b.bpd), "Balls per dismissal") + tile(b.fours + " / " + b.sixes, "Fours / sixes") + tile(b.brp == null ? "-" : b.brp + "%", "Runs in boundaries") + tile(b.duck, "Ducks") + "</div>" +
      (b.scores && b.scores.length ? '<h3>Innings this season</h3>' + formGuide(b.scores) + '<p class="note">Green is 25+, dark is 50+, red is a duck. * is not out.</p>' : "") + "</div>";
    h += '<div class="card"><h2>How to get him out</h2>' + list(b.plan, "plan", "Not enough dismissals for a specific plan.") + "</div>";
    h += '<div class="grid2"><div class="card"><h2>Strengths</h2>' + list(b.strengths, "str", "Nothing stands out as a strength in this sample.") +
      '</div><div class="card"><h2>Weaknesses</h2>' + list(b.weaknesses, "weak", "No clear weakness showing in this sample.") + "</div></div>";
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
    h += '<div class="box' + (ps.verdict === "spin" || ps.verdict === "pace" ? "" : "") + '">' + esc(ps.label || "No pace or spin data.") + "</div>" +
      '<p class="note">Scorecards do not record bowling type. A type is shown only when it is confirmed, or inferred at medium or high confidence. Low-confidence inferences are treated as unknown.</p></div>';
    /* bowlers who've had him */
    h += '<div class="card"><h2>Bowlers who have dismissed him</h2>';
    if (b.vs && b.vs.length) {
      h += b.vs.map(function (v) {
        var tm = D.teamByName[v[1]];
        var inner = '<span><span class="nm">' + esc(v[0]) + '</span><span class="ln">' + esc(tm ? tm.short : v[1]) + " · " + esc(v[2] === "Pace" || v[2] === "Spin" ? ((v[6] === "Confirmed") ? "confirmed " : "inferred ") + v[2].toLowerCase() : "type unknown") + " · " + esc(v[4]) + '</span></span><span class="st"><b>' + v[3] + "x</b>" + (v[5] ? '<br><span class="go">Profile ›</span>' : "") + "</span>";
        return v[5] ? '<button class="row" data-pk="' + esc(v[5]) + '" data-tab="bowl">' + inner + "</button>" : '<div class="row" style="cursor:default">' + inner + "</div>";
      }).join("");
    } else h += '<p class="empty">No bowler data for his dismissals.</p>';
    h += "</div>";
    h += '<div class="card"><h2>Sample size and confidence</h2>' + confChip(b.conf) + '<p style="margin:8px 0 0">' + esc(b.conf_note) + "</p>" +
      '<p class="note">No ball-by-ball or wagon-wheel data is available, so we cannot say which side of the wicket he scores or where he is caught. Plans use how he was out, when, and who got him.</p></div>';
    return h;
  }

  function bowlerView(D, p) {
    var w = p.bowl, B = D.base.bowl, t = D.teamByName[p.team], n = sum(w.modes);
    var h = '<div class="hero"><h1>' + esc(p.name) + '</h1><div class="sub">' + esc(t.short) + '</div><div class="chips"><span class="chip lime">Bowling</span>' + typeChip(w) + '<span class="chip' + (w.sample === "OK" ? " good" : " warn") + '">Sample: ' + esc(w.sample) + "</span>" + "</div></div>";
    h += '<div class="card"><h2>Key stats</h2><div class="tiles">' + tile(w.wk, "Wickets", w.inn + " innings") + tile(num(w.avg, 2), "Average", B.avg ? "league " + B.avg : "") + tile(num(w.econ, 2), "Economy", B.econ ? "league " + B.econ : "") +
      tile(num(w.sr, 1), "Strike rate", B.sr ? "league " + B.sr : "") + tile(w.overs, "Overs", w.mdn + " maidens") + tile(f(w.best), "Best figures") + tile(w.three + " / " + w.five, "3+ / 5+ wkt hauls") + tile((w.wides + w.nb), "Wides + no-balls") + "</div></div>";
    h += '<div class="card"><h2>How to play him</h2>' + list(w.how, "plan", "Not enough wickets for a specific plan.") + '<div class="box"><b>Type:</b> ' + esc(w.tlabel) + (w.tev ? '<br><span style="color:var(--mute);font-size:13px">' + (w.tconf === 'Confirmed' ? 'Source: ' : 'Evidence: ') + esc(w.tev) + "</span>" : "") + "</div></div>";
    h += '<div class="grid2"><div class="card"><h2>Strengths</h2>' + list(w.strengths, "str", "Nothing stands out as a strength in this sample.") +
      '</div><div class="card"><h2>Weaknesses</h2>' + list(w.weaknesses, "weak", "No clear weakness showing in this sample.") + "</div></div>";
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
    h += '<div class="card"><h2>Sample size and confidence</h2><p style="margin:0">' + esc(w.inn) + " innings bowled, " + esc(w.wk) + " wickets. " + (w.sample === "OK" ? "A fair sample." : w.sample === "Small" ? "Small sample: use these patterns as hints, not facts." : "Very small sample: treat everything here as a guess.") + " Bowler type is confirmed where we have it, otherwise inferred at medium or high confidence only. Low-confidence inferences are shown as type unknown. No ball-by-ball data.</p></div>";
    return h;
  }

  function aboutView() {
    return '<div class="card about"><h2>About SNCL Analyst</h2>' +
      "<p>SNCL Analyst is a scouting notebook for club cricketers. Pick a league, a team and a player to see how a batter gets out, where a bowler takes his wickets, and how to play each of them. It is independent analysis of public scorecards. It is not an official league or club product and is not affiliated with or endorsed by any league or club.</p>" +
      "<h2>Where the data comes from</h2><ul><li>Every figure is built from the public Play-Cricket scorecards of the 2026 season: runs, balls, boundaries, how out, bowler, fielder, fall of wickets and bowling figures.</li><li>The analysis covers every South Notts Cricket League division in 2026 (Divisions A to N, plus Development Green and Development Gold), and a projected 2027 version of each.</li></ul>" +
      "<h2>What it can't tell you</h2><ul><li><b>No ball-by-ball and no wagon wheels.</b> Scorecards don't show where a batter hits it or where he was caught. So there are no scoring-zone or fielding-position plans. Advice is based on how, when and to whom a batter got out.</li>" +
      "<li><b>Pace and spin are usually inferred.</b> Scorecards don't record bowling type. We infer it from who opened the bowling, stumpings and keeper catches. Only medium or high confidence inferences are shown as Pace or Spin; a low-confidence inference is treated as type unknown, in the bowler's own profile and in every batter's pace v spin split. Many bowlers stay as &quot;type unknown&quot;. Treat inferred types as a hint.</li>" +
      "<li><b>A few East Bridgford bowling types are confirmed</b> rather than inferred (Tom Hodgson, Martin Mitchell, Lee Gomersall and Karl Glendenning as spin; Daniel Wright and Richard Povey as pace). Those override any inference and are labelled Confirmed. More confirmations can be added later.</li>" +
      "<li><b>Small samples.</b> A club batter has 10 to 20 innings in a season. Each profile shows a confidence label; below about 8 dismissals, patterns are guesses.</li>" +
      "<li><b>Baselines</b> are the average across everyone in that league view, not an official league figure.</li></ul>" +
      "<h2>How the 2027 leagues were projected</h2><ul><li>The divisions are treated as one ladder: A at the top, then B, C, D, E, F, G, H, J, K, L, M and N at the bottom (there is no Division I).</li>" +
      "<li>In every division the top two go up a division and the bottom two go down. Division A keeps its top two because there is nowhere higher to go, and Division N sends two up but nobody comes in from below.</li>" +
      "<li>So 2027 Division D, for example, is Division D without its top two and bottom two, plus the bottom two from Division C and the top two from Division E.</li>" +
      "<li>Development Green and Development Gold are separate development groups, so their 2027 line-ups are left as they were in 2026.</li>" +
      "<li>The real league can differ: some divisions are different sizes, and clubs can decline promotion or be kept apart from their own other sides. This view uses the simple rule everywhere.</li>" +
      "<li>Final 2026 positions were worked out by adding up the points on every scorecard. Any points deductions or club decisions made outside the scorecards aren't included, so the real 2027 line-ups may differ.</li>" +
      "<li>Players who join, leave or move between sides in the winter aren't reflected. Figures for promoted and relegated teams come from a different division, so they may overstate or understate how a player goes in his new league.</li></ul>" +
      "<h2>Reading the charts</h2><ul><li>Dark bars are the player; grey bars are the league baseline. Red or green means well above or below the league rate.</li></ul></div>";
  }

  /* ---------- main render ---------- */
  function render() {
    var r = parse();
    document.getElementById("nav-about").classList.toggle("on", r.page === "about");
    document.getElementById("nav-scout").classList.toggle("on", r.page !== "about");
    if (r.page === "about") { $app.innerHTML = aboutView(); window.scrollTo(0, 0); document.title = "About - SNCL Analyst"; return; }
    var lg = r.lg && S.idx.leagues.some(function (l) { return l.id === r.lg; }) ? r.lg : (S.idx.default || S.idx.leagues[0].id);
    $app.innerHTML = '<p class="loading">Loading ' + esc(lg) + "…</p>";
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
      $app.innerHTML = h; document.title = title;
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
    }).catch(function (e) { $app.innerHTML = '<div class="card"><b>Something went wrong.</b><p>' + esc(e.message) + "</p></div>"; });
  }

  fetch(ASSET_BASE + "data/index.json").then(function (r) { return r.json(); }).then(function (idx) {
    S.idx = idx; window.addEventListener("hashchange", render); render();
  }).catch(function (e) { $app.innerHTML = '<div class="card"><b>Could not load data.</b><p>' + esc(e.message) + "</p></div>"; });
})();
