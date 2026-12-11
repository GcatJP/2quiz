/* ============================================================
   quiz.js  -  shared engine for the Adventure Island end-of-class quizzes.
   Each quizNN.html just calls Quiz.start({...}) with a small config.

   Step types you can use in "steps":
     pick           hear a color word, tap the matching box (all colors used)
     sentence       jumble the words of a sentence      items: [{ text, img? }]
     spell          tap letters to spell a word         items: [{ word, img? }]
     colorSentence  build the question, then choose the answer sentence
   Every step also takes:  label, en, jp  (text on its intro screen)
   ============================================================ */
const Quiz = (() => {
  const DEFAULTS = {
    subtitle: "",
    imgPath: "", // folder for the color pngs, e.g. "images/"
    chars: {
      sami: ["Sami1.png", "Sami2.png"], // [normal, happy]
      kevin: ["Kevin1.png", "Kevin2.png"],
    },
    steps: [],
  };
   let cfg, app, right, wrong, actx, userCfg;
let players = 1, curPlayer = 0, wrongBy = [], decks = new Map();

  /* ---------- tiny helpers ---------- */
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };
  const shuffle = (a) => {
    const b = a.slice();
    for (let i = b.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [b[i], b[j]] = [b[j], b[i]];
    }
    return b;
  };
  const shuffleDifferent = (a) => {
    if (new Set(a).size < 2) return a.slice();
    let b;
    do {
      b = shuffle(a);
    } while (b.join("\u0001") === a.join("\u0001"));
    return b;
  };
  const tokenize = (t) => t.match(/[\w']+|[^\s\w']/g) || [];
  const imgOf = (o) => cfg.imgPath + (o.img || o.id + ".png");
  /* ---------- players: how many questions, and fair dealing ---------- */
const perPlayer = () => (players === 1 ? 6 : players === 2 ? 4 : players === 3 ? 3 : 2);

// vocabulary rounds: 6 words for 1-2 players, the full set for 3+.
// (a unit with only one round uses the normal per-player question rules)
function amount(st, full, size) {
  const vocab = (st.type === "pick" || st.type === "drag") && cfg.steps.length > 1;
  if (!vocab) return perPlayer();
  return Math.min(players <= 2 ? 6 : full, full, size);
}

// deals n items; a block is used up completely before any item repeats
function take(key, arr, n) {
  if (!arr.length) return [];
  const d = decks.get(key) || { deck: [] };
  decks.set(key, d);
  const out = [];
  while (out.length < n) {
    if (!d.deck.length) {
      d.deck = shuffle(arr).sort((a, b) => (out.includes(a) ? 0 : 1) - (out.includes(b) ? 0 : 1));
    }
    out.push(d.deck.pop());
  }
  return out;
}

  const btn = (text, fn, cls) => {
    const b = el("button", cls || "wood", text);
    b.type = "button";
    if (fn) b.addEventListener("click", fn);
    return b;
  };

  /* ---------- voice + sounds ---------- */
  function say(text) {
    if (!text || !("speechSynthesis" in window)) return;
    try {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = "en-US";
      u.rate = 0.6;
      u.pitch = 1.1;
      const v = speechSynthesis.getVoices().find((x) => x.lang.replace("_", "-") === "en-US");
      if (v) u.voice = v;
      speechSynthesis.speak(u);
    } catch (e) {}
  }
  const speaker = (t) => btn("🔊", () => say(typeof t === "function" ? t() : t), "wood round-btn");

  function ctx() {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    return actx;
  }
  function beep(freq, dur, type, delay) {
    try {
      const c = ctx();
      const o = c.createOscillator();
      const g = c.createGain();
      const t = c.currentTime + (delay || 0);
      o.type = type || "sine";
      o.frequency.value = freq;
      g.gain.setValueAtTime(0.15, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g);
      g.connect(c.destination);
      o.start(t);
      o.stop(t + dur);
    } catch (e) {}
  }
  const sfx = {
    tap: () => beep(520, 0.1),
    good: () => {
      beep(660, 0.15);
      beep(880, 0.22, "sine", 0.12);
    },
    bad: () => beep(150, 0.3, "sawtooth"),
  };
  // call inside a tap so iPads/iPhones allow voice + sound afterwards
  function unlock() {
    try {
      if ("speechSynthesis" in window) {
        const u = new SpeechSynthesisUtterance(" ");
        u.volume = 0;
        speechSynthesis.speak(u);
      }
      if (ctx().state === "suspended") ctx().resume();
    } catch (e) {}
  }

  /* ---------- screen pieces ---------- */
  function shake() {
    app.classList.remove("shake");
    void app.offsetWidth;
    app.classList.add("shake");
    try {
      navigator.vibrate && navigator.vibrate(120);
    } catch (e) {}
  }

  function hero(who) {
    const i = el("img", "hero");
    i.src = cfg.chars[who][0];
    i.alt = who;
    i.dataset.hero = who;
    i.onerror = () => (i.style.visibility = "hidden");
    return i;
  }
  function cheer() {
    const all = () => document.querySelectorAll("img[data-hero]");
    all().forEach((i) => {
      i.src = cfg.chars[i.dataset.hero][1];
      i.classList.add("hop");
    });
    setTimeout(() => {
      all().forEach((i) => {
        i.src = cfg.chars[i.dataset.hero][0];
        i.classList.remove("hop");
      });
    }, 900);
  }
  function heroesRow(content) {
    const row = el("div", "heroes");
    const mid = el("div", "mid");
    if (content) mid.append(content);
    row.append(hero("sami"), mid, hero("kevin"));
    return { row, mid };
  }

 function screen(cls) {
  app.replaceChildren();
  const s = el("div", "screen" + (cls ? " " + cls : ""));
  app.append(s);
  if (curPlayer) {
    const b = el("div", "player-banner", "Player " + curPlayer);
    b.style.background = "hsl(" + (curPlayer - 1) * 47 + ",65%,42%)";
    s.append(b);
  }
  return s;
}
  function hud(parent, label, total) {
    const w = el("div", "hud");
    const bar = el("div", "bar");
    const fill = el("i");
    const count = el("span", "hud-count");
    bar.append(fill);
    w.append(el("span", "hud-label", label || ""), bar, count);
    parent.append(w);
    return {
      set(n) {
        fill.style.width = (total ? (n / total) * 100 : 0) + "%";
        count.textContent = Math.min(n + 1, total) + " / " + total;
      },
    };
  }
  function blob(o, big) {
    const i = el("img", "blob" + (big ? " big" : ""));
    i.src = imgOf(o);
    i.alt = o.label || "";
    i.onerror = () => (i.style.display = "none");
    return i;
  }
  const tick = () => el("span", "tick", "✔");

  /* ---------- the tap-to-build jumble (words or letters) ---------- */
  function jumble(tokens, o, onDone) {
    const box = el("div", "jumble" + (o.letters ? " letters" : ""));
    const slots = el("div", "slots");
    const pool = el("div", "pool");
    tokens.forEach(() => slots.append(el("div", "slot")));
    let next = 0;
    let lock = false;
       const order = shuffleDifferent(tokens);
    (o.extras || []).forEach((x) =>
      order.splice(Math.floor(Math.random() * (order.length + 1)), 0, x)
    );
    order.forEach((t) => {
      const b = btn(t, null, "wood tile");
      b.addEventListener("click", () => {
        if (lock || b.disabled) return;
        if (t === tokens[next]) {
          const sl = slots.children[next];
          sl.textContent = t;
          sl.classList.add("filled");
          b.classList.add("used");
          b.disabled = true;
          next++;
          right++;
          sfx.tap();
                   if (next === tokens.length) {
            lock = true;
            pool.querySelectorAll(".tile:not(.used)").forEach((x) => x.classList.add("used"));
            sfx.good();
            cheer();
            if (o.finish) say(o.finish);
            setTimeout(onDone, o.finish ? 1500 : 900);
          }
        } else {
          wrong++;
          shake();
          sfx.bad();
        }
      });
      pool.append(b);
    });
    box.append(slots, pool);
    return box;
  }
function showPlayers(more) {
  curPlayer = 0;
  const s = screen();
  const sign = el("div", "sign");
  sign.append(el("div", "sign-title", "How many players?"));
  s.append(heroesRow(sign).row);
  const grid = el("div", "player-grid");
  (more ? [6, 7, 8, 9, 10] : [1, 2, 3, 4, 5]).forEach((n) =>
    grid.append(
      btn(String(n), () => {
        players = n;
        wrongBy = Array(n).fill(0);
        unlock();
        showTitle();
      }, "wood")
    )
  );
  grid.append(
    more
      ? btn("Back", () => showPlayers(false), "wood more")
      : btn("More", () => showPlayers(true), "wood more")
  );
  s.append(grid);
}

function nextPlayerPopup(n, go) {
  const o = el("div", "turn-pop");
  const box = el("div", "turn-box");
  box.append(el("div", "turn-title", "Next Player!"), el("div", "turn-num", "Player " + n));
  o.append(box);
  document.body.append(o);
  say("Next player!");
  setTimeout(() => {
    o.remove();
    go();
  }, 2000);
}
  /* ---------- screens ---------- */
  function showTitle() {
    const s = screen();
    const sign = el("div", "sign");
       sign.append(el("div", "sign-title", "Jungle Quiz!"), el("p", "sign-en", cfg.subtitle));
    s.append(heroesRow(sign).row);
    const r = el("div", "btn-row");
    r.append(
      btn("Start!", () => {
        unlock();
        next(0);
      }, "wood big")
    );
    s.append(r);
  }

  function intro(st, go) {
    const s = screen();
    const sign = el("div", "sign");
       sign.append(el("div", "sign-title", st.label || ""), el("p", "sign-en", st.en || ""));
    s.append(heroesRow(sign).row);
    const r = el("div", "btn-row");
    r.append(
      btn("Go!", () => {
        unlock();
        go();
      }, "wood big")
    );
    s.append(r);
  }

 function next(i) {
  if (i >= cfg.steps.length) return showResults();
  const st = cfg.steps[i];
  intro(st, () => playRound(i, st, 0));
}

// every player takes all of their turns in one go, then the next player starts
function playRound(i, st, p) {
  curPlayer = players > 1 ? p + 1 : 0;
  const w0 = wrong;
  RUN[st.type](st, () => {
    wrongBy[p] += wrong - w0;
    if (p + 1 < players) {
      nextPlayerPopup(p + 2, () => playRound(i, st, p + 1));
    } else {
      curPlayer = 0;
      next(i + 1);
    }
  });
}

  /* Round: hear a color, tap the matching box (flip + tick) */
  function runPick(st, done) {
      const all = st.items || st.colors;
   const colors = take(st, all, Math.min(amount(st, st.count || all.length, all.length), all.length));
    const s = screen();
    const h = hud(s, st.label, colors.length);
    let cur = null;
    const word = el("div", "prompt-word");
    const prompt = el("div", "prompt");
    prompt.append(word, speaker(() => cur && cur.label));
    s.append(heroesRow(prompt).row);

    const grid = el("div", "gem-grid");
    grid.style.setProperty("--cols", st.cols || (colors.length > 6 ? 5 : 3));
    const cards = colors.map((c) => {
      const b = el("button", "flip");
      b.type = "button";
      b.setAttribute("aria-label", c.label);
      const inner = el("div", "flip-inner");
      const front = el("div", "face front");
      const back = el("div", "face back");
      const img = el("img");
      img.src = imgOf(c);
      img.alt = c.label;
      if (st.faces === "image") {
        // picture boxes: the picture is on the front, the word + tick on the back
        front.style.background = "#fffdf0";
        const fimg = el("img");
        fimg.src = imgOf(c);
        fimg.alt = "";
        fimg.onerror = () => {
          fimg.style.display = "none";
          front.textContent = c.label;
        };
        front.append(fimg);
        back.classList.add("labeled");
        img.onerror = () => (img.style.display = "none");
        back.append(img, el("div", "lbl", c.label), tick());
      } else {
        // color boxes: flat color on the front, picture + tick on the back
        front.style.background = c.hex;
        img.onerror = () => {
          img.style.display = "none";
          back.style.background = c.hex;
        };
        back.append(img, tick());
      }
      inner.append(front, back);
      b.append(inner);
      grid.append(b);
      return { c, b };
    });
    s.append(grid);

    const queue = shuffle(colors);
    let idx = 0;
    let locked = true;
    const ask = () => {
      if (idx >= queue.length) {
        h.set(idx);
        setTimeout(done, 900);
        return;
      }
      cur = queue[idx];
      word.textContent = cur.label;
      h.set(idx);
      cards.forEach((x) => x.b.classList.remove("gray"));
      locked = false;
      setTimeout(() => say(cur.label), 300);
    };
    cards.forEach(({ c, b }) =>
      b.addEventListener("click", () => {
        if (locked || b.classList.contains("done") || b.classList.contains("gray")) return;
        if (c.id === cur.id) {
          locked = true;
          right++;
          b.classList.add("done");
          sfx.good();
          cheer();
          say(c.label);
          idx++;
          setTimeout(ask, 1400);
        } else {
          wrong++;
          b.classList.add("gray");
          shake();
          sfx.bad();
        }
      })
    );
    ask();
  }
  /* Round: sentence jumble (words) or spelling (letters) */
  function runItems(st, done, letters) {
     const items = take(st, st.items, amount(st));
    const s = screen();
    const h = hud(s, st.label, items.length);
    const { row, mid } = heroesRow();
    const bottom = el("div", "bottom");
    s.append(row, bottom);
    let i = 0;
    const show = () => {
      if (i >= items.length) return done();
      const it = items[i];
      h.set(i);
      const text = letters ? it.word : it.text;
      const tokens = letters ? Array.from(text) : tokenize(text);
      const card = el("div", "prompt");
      if (it.img) card.append(blob(it));
      card.append(speaker(text));
      if (st.caption) card.append(el("div", "prompt-cap", st.caption));
      mid.replaceChildren(card);
      bottom.replaceChildren(
               jumble(tokens, { letters, finish: text, extras: it.extras }, () => {
          i++;
          show();
        })
      );
      setTimeout(() => say(text), 300);
    };
    show();
  }

  /* Round: build the question, then pick the right answer sentence */
  function runColorSentence(st, done) {
        const pool = st.items || st.colors;
   const qs = take(st, pool, amount(st));
    const qText = st.question || "What color is this?";
    const tokens = tokenize(qText);
        const ans = (o) => (st.answer || "It's {label}.").replace("{label}", o.label);
    const s = screen();
    const h = hud(s, st.label, qs.length);
    const { row, mid } = heroesRow();
    const bottom = el("div", "bottom");
    s.append(row, bottom);
    let i = 0;

    const choose = (c) => {
      let locked = false;
      const wrap = el("div", "blob-wrap");
      wrap.append(blob(c, true));
      const card = el("div", "prompt");
      card.append(wrap, speaker(qText), el("div", "prompt-cap", qText));
      mid.replaceChildren(card);

           const others = pool.filter((x) => x.id !== c.id);
      const other = others[Math.floor(Math.random() * others.length)];
      const pills = el("div", "pills");
      shuffle([c, other]).forEach((o) => {
                const b = btn(ans(o), () => {
          if (locked || b.classList.contains("gray")) return;
          if (o.id === c.id) {
            locked = true;
            right++;
            b.classList.add("good");
            wrap.append(tick());
            sfx.good();
            cheer();
                       say(ans(c));
            setTimeout(() => {
              i++;
              ask();
            }, 1500);
          } else {
            wrong++;
            b.classList.add("gray");
            shake();
            sfx.bad();
          }
        }, "wood pill");
        pills.append(b);
      });
      bottom.replaceChildren(pills);
      setTimeout(() => say(qText), 300);
    };

    const ask = () => {
      if (i >= qs.length) return done();
      h.set(i);
      const c = qs[i];
      if (st.jumble === false) return choose(c);
      const card = el("div", "prompt");
      card.append(el("div", "prompt-cap", st.caption || "Make the question!"));
      mid.replaceChildren(card);
      bottom.replaceChildren(jumble(tokens, {}, () => choose(c)));
    };
    ask();
  }
  /* ---------- drag and drop rounds ---------- */
  // draws items that no earlier round of the same "pool" has used
function draw(st) {
  const n = Math.min(amount(st, st.perRound || 8, st.items.length), st.items.length);
  return take("drag:" + (st.pool || "default"), st.items, n);
}

  function runDrag(st, done) {
    const items = draw(st);
    const topIsImg = st.top === "img";
        const textBoth = st.top === "text";
    const s = screen("dnd");
    const h = hud(s, st.label, items.length);
    h.set(0);
    const sign = el("div", "prompt");
    sign.append(el("div", "prompt-cap", st.caption || "Drag each one to the right place!"));
    s.append(heroesRow(sign).row);

    const board = el("div", "dnd-board");
    board.style.setProperty("--cols", items.length);
    const tray = el("div", "dnd-tray");
    let placed = 0;
    let drag = null;

    const picture = (it, cls) => {
      const i = el("img", cls);
      i.src = imgOf(it);
      i.alt = "";
      i.draggable = false;
      i.onerror = () => i.replaceWith(el("div", "dnd-fallback", it.say || it.id));
      return i;
    };

    // top row: the pictures (or words) with an empty slot under each
    items.forEach((it) => {
      const card = el("div", "dnd-card");
      const q = el("div", "dnd-q");
          q.append(topIsImg ? picture(it, "dnd-img") : el("div", "dnd-word", it.text));
      q.addEventListener("click", () => say(it.say || it.id));
      const dz = el("div", "dz");
      dz.dataset.id = it.id;
      card.append(q, dz);
      board.append(card);
    });

    // dragging uses pointer events so it works with a finger on the iPad
    const centre = (e) => ({ x: e.clientX, y: e.clientY - 36 });
    const clearOver = () =>
      document.querySelectorAll(".dz.over").forEach((d) => d.classList.remove("over"));
    const dzAt = (c) => {
      const t = document.elementFromPoint(c.x, c.y);
      return t && t.closest ? t.closest(".dz") : null;
    };
    const follow = (e) => {
      if (!drag) return;
      const c = centre(e);
      drag.ghost.style.left = c.x - drag.w / 2 + "px";
      drag.ghost.style.top = c.y - drag.h / 2 + "px";
      clearOver();
      const dz = dzAt(c);
      if (dz && !dz.classList.contains("full")) dz.classList.add("over");
    };
    const finish = (e) => {
      if (!drag) return;
      const g = drag;
      drag = null;
      window.removeEventListener("pointermove", follow);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
      const dz = e.type === "pointercancel" ? null : dzAt(centre(e));
      g.ghost.remove();
      g.p.classList.remove("lifted");
      clearOver();
      if (!dz || dz.classList.contains("full")) return;
      if (dz.dataset.id === g.it.id) {
        dz.classList.add("full");
        dz.append(g.p);
        g.p.classList.add("placed");
        dz.parentNode.append(tick());
        right++;
        placed++;
        sfx.good();
        cheer();
        say(g.it.say || g.it.id);
        h.set(placed);
        if (placed === items.length) setTimeout(done, 1600);
      } else {
        wrong++;
        dz.classList.add("bad");
        setTimeout(() => dz.classList.remove("bad"), 500);
        shake();
        sfx.bad();
      }
    };
    const begin = (e, p, it) => {
      if (drag || p.classList.contains("placed")) return;
      e.preventDefault();
      const r = p.getBoundingClientRect();
      const ghost = p.cloneNode(true);
      ghost.classList.add("ghost");
      ghost.style.width = r.width + "px";
      ghost.style.height = r.height + "px";
      document.body.append(ghost);
      p.classList.add("lifted");
      drag = { p, it, ghost, w: r.width, h: r.height };
      follow(e);
      window.addEventListener("pointermove", follow);
      window.addEventListener("pointerup", finish);
      window.addEventListener("pointercancel", finish);
    };

    // bottom row: the pieces to drag, in random order
    shuffle(items).forEach((it) => {
           const p = el("div", "wood dnd-pill" + (topIsImg || textBoth ? " is-text" : " is-img"));
      if (textBoth) p.textContent = it.pill;
      else if (topIsImg) p.textContent = it.text;
      else p.append(picture(it, "dnd-pimg"));
      p.dataset.id = it.id;
      p.addEventListener("pointerdown", (e) => begin(e, p, it));
      tray.append(p);
    });
    s.append(board, tray);
  }
    /* Round: answer a question by tapping a pill (any answer is correct) */
  function runAnswer(st, done) {
     const qs = take(st, st.items, amount(st));
    const s = screen();
    const h = hud(s, st.label, qs.length);
    const { row, mid } = heroesRow();
    const bottom = el("div", "bottom");
    s.append(row, bottom);
    let i = 0;

    const ask = () => {
      if (i >= qs.length) return done();
      const q = qs[i];
      let locked = false;
      h.set(i);
      const wrap = el("div", "blob-wrap");
      if (q.img) wrap.append(blob(q, true));
      const card = el("div", "prompt");
      if (q.img) card.append(wrap);
      card.append(speaker(q.q), el("div", "prompt-cap", q.q));
      mid.replaceChildren(card);

      const pills = el("div", "pills");
            if (q.answers.length === 1) {
        pills.style.gridTemplateColumns = "1fr";
        pills.style.maxWidth = "460px";
      }
      q.answers.forEach((a) => {
        const b = btn(a, () => {
          if (locked) return;
          locked = true;
          right++;
          b.classList.add("good");
          wrap.append(tick());
          sfx.good();
          cheer();
          say(a);
          setTimeout(() => {
            i++;
            ask();
          }, 1500);
        }, "wood pill");
        pills.append(b);
      });
      bottom.replaceChildren(pills);
      setTimeout(() => say(q.q), 300);
    };
    ask();
  }
    /* Round: look at the picture, answer "Yes, it is." / "No, it isn't." */
  function runYesNo(st, done) {
    const pool = st.items;
    const both = st.answers !== "yes";
   const targets = take(st, pool, amount(st));
    const flags = shuffle(targets.map((_, k) => (both ? k % 2 === 0 : true)));
    const qs = targets.map((t, k) => {
      if (flags[k]) return { t, shown: t, yes: true };
      const ids = t.no ? pool.filter((x) => t.no.includes(x.id)) : pool.filter((x) => x.id !== t.id);
      return { t, shown: ids[Math.floor(Math.random() * ids.length)], yes: false };
    });
    const template = st.question || "Is it {w}?";
    const s = screen();
    const h = hud(s, st.label, qs.length);
    const { row, mid } = heroesRow();
    const bottom = el("div", "bottom");
    s.append(row, bottom);
    let i = 0;

    const ask = () => {
      if (i >= qs.length) return done();
      const q = qs[i];
      const qText = template.replace("{w}", q.t.w || q.t.label);
      let locked = false;
      h.set(i);
      const wrap = el("div", "blob-wrap");
      wrap.append(blob(q.shown, true));
      const card = el("div", "prompt");
      card.append(wrap, speaker(qText), el("div", "prompt-cap", qText));
      mid.replaceChildren(card);

      const pills = el("div", "pills");
      const opts = both ? [["Yes, it is.", true], ["No, it isn't.", false]] : [["Yes, it is.", true]];
      if (!both) {
        pills.style.gridTemplateColumns = "1fr";
        pills.style.maxWidth = "460px";
      }
      opts.forEach(([text, isYes]) => {
        const b = btn(text, () => {
          if (locked || b.classList.contains("gray")) return;
          if (isYes === q.yes) {
            locked = true;
            right++;
            b.classList.add("good");
            wrap.append(tick());
            sfx.good();
            cheer();
            say(text);
            setTimeout(() => {
              i++;
              ask();
            }, 1500);
          } else {
            wrong++;
            b.classList.add("gray");
            shake();
            sfx.bad();
          }
        }, "wood pill");
        pills.append(b);
      });
      bottom.replaceChildren(pills);
      setTimeout(() => say(qText), 300);
    };
    ask();
  }
    /* Round: see a group of animals, choose the right "How many?" answer */
  function runHowMany(st, done) {
   const qs = take(st, st.items, amount(st));
    const template = st.question || "How many {w}?";
    const s = screen();
    const h = hud(s, st.label, qs.length);
    const { row, mid } = heroesRow();
    const bottom = el("div", "bottom");
    s.append(row, bottom);
    let i = 0;

    const ask = () => {
      if (i >= qs.length) return done();
      const q = qs[i];
      const qText = template.replace("{w}", q.w);
      const wrongN = shuffle([1, 2, 3, 4, 5].filter((x) => x !== q.n))[0];
      let locked = false;
      h.set(i);
      const wrap = el("div", "blob-wrap");
      wrap.append(blob(q, true));
      const card = el("div", "prompt");
      card.append(wrap, speaker(qText), el("div", "prompt-cap", qText));
      mid.replaceChildren(card);

      const pills = el("div", "pills");
      shuffle([q.n, wrongN]).forEach((n) => {
        const text = n + " " + (n === 1 ? q.id : q.w) + ".";
        const b = btn(text, () => {
          if (locked || b.classList.contains("gray")) return;
          if (n === q.n) {
            locked = true;
            right++;
            b.classList.add("good");
            wrap.append(tick());
            sfx.good();
            cheer();
            say(text);
            setTimeout(() => {
              i++;
              ask();
            }, 1500);
          } else {
            wrong++;
            b.classList.add("gray");
            shake();
            sfx.bad();
          }
        }, "wood pill");
        pills.append(b);
      });
      bottom.replaceChildren(pills);
      setTimeout(() => say(qText), 300);
    };
    ask();
  }
    /* Round: look at the picture, choose the right answer (correct: index, or "any") */
  function runChoose(st, done) {
  const qs = take(st, st.items, amount(st));
    const s = screen();
    const h = hud(s, st.label, qs.length);
    const { row, mid } = heroesRow();
    const bottom = el("div", "bottom");
    s.append(row, bottom);
    let i = 0;

    const ask = () => {
      if (i >= qs.length) return done();
      const q = qs[i];
      let locked = false;
      h.set(i);
      const wrap = el("div", "blob-wrap");
      if (q.img) wrap.append(blob(q, true));
      const card = el("div", "prompt");
      if (q.img) card.append(wrap);
      card.append(speaker(q.q), el("div", "prompt-cap", q.q));
      mid.replaceChildren(card);

      const pills = el("div", "pills");
      shuffle(q.answers.map((text, idx) => ({ text, idx }))).forEach(({ text, idx }) => {
        const b = btn(text, () => {
          if (locked || b.classList.contains("gray")) return;
          if (q.correct === "any" || q.correct === idx) {
            locked = true;
            right++;
            b.classList.add("good");
            if (q.img) wrap.append(tick());
            sfx.good();
            cheer();
            say(text);
            setTimeout(() => {
              i++;
              ask();
            }, 1500);
          } else {
            wrong++;
            b.classList.add("gray");
            shake();
            sfx.bad();
          }
        }, "wood pill");
        pills.append(b);
      });
      bottom.replaceChildren(pills);
      setTimeout(() => say(q.q), 300);
    };
    ask();
  }
    /* Round: hear a letter name, tap it from 3 choices; the letters build a word */
  const LETTER_NAMES = {
    a: "ei", b: "bee", c: "see", d: "dee", e: "ee", f: "eff", g: "gii", h: "aitch",
    i: "eye", j: "jay", k: "kay", l: "el", m: "em", n: "en", o: "oh", p: "pee",
    q: "cue", r: "are", s: "ess", t: "tee", u: "you", v: "vee", w: "double you",
    x: "ex", y: "why", z: "zee",
  };
  const ALPHA = Object.keys(LETTER_NAMES);

  function runLetterWord(st, done) {
  const words = take(st, st.items, st.count || 1);
    const total = words.reduce((n, w) => n + w.word.length, 0);
    const s = screen();
    const h = hud(s, st.label, total);
    const { row, mid } = heroesRow();
    const bottom = el("div", "bottom");
    s.append(row, bottom);
    let wi = 0;
    let step = 0;

    const showWord = () => {
      if (wi >= words.length) return done();
      const it = words[wi];
      const letters = Array.from(it.word);
      let pos = 0;
      let lock = false;

      const card = el("div", "prompt");
      if (it.img) card.append(blob(it));
      card.append(
        speaker(() => LETTER_NAMES[letters[pos]]),
        el("div", "prompt-cap", st.caption || "Listen and tap the letter!")
      );
      mid.replaceChildren(card);

      const box = el("div", "jumble letters");
      const slots = el("div", "slots");
      const pool = el("div", "pool");
      letters.forEach(() => slots.append(el("div", "slot")));
      box.append(slots, pool);
      bottom.replaceChildren(box);

      const offer = () => {
        pool.replaceChildren();
        const target = letters[pos];
        const others = shuffle(ALPHA.filter((x) => x !== target)).slice(0, 2);
        shuffle([target, ...others]).forEach((L) => {
          const b = btn(L.toUpperCase() + L, () => {
            if (lock || b.classList.contains("gray")) return;
            if (L === target) {
              lock = true;
              right++;
              const sl = slots.children[pos];
              sl.textContent = L;
              sl.classList.add("filled");
              sfx.tap();
              pos++;
              step++;
              h.set(step);
              if (pos === letters.length) {
                pool.replaceChildren();
                sfx.good();
                cheer();
                say(it.word);
                setTimeout(() => {
                  wi++;
                  showWord();
                }, 1800);
              } else {
                setTimeout(() => {
                  lock = false;
                  offer();
                }, 500);
              }
            } else {
              wrong++;
              b.classList.add("gray");
              shake();
              sfx.bad();
            }
          }, "wood tile");
          pool.append(b);
        });
        setTimeout(() => say(LETTER_NAMES[target]), 300);
      };
      h.set(step);
      offer();
    };
    showWord();
  }
    /* Round: hear a number, tap it from 4 cards */
  function runNumber(st, done) {
    const pool = st.numbers;
  const qs = take(st, pool, amount(st));
    const s = screen();
    const h = hud(s, st.label, qs.length);
    const { row, mid } = heroesRow();
    const bottom = el("div", "bottom");
    s.append(row, bottom);
    let i = 0;

    const ask = () => {
      if (i >= qs.length) return done();
      const n = qs[i];
      let locked = false;
      h.set(i);
      const card = el("div", "prompt");
      card.append(speaker(String(n)), el("div", "prompt-cap", st.caption || "Listen and tap the number!"));
      mid.replaceChildren(card);

      // wrong cards come from the numbers closest to the right one
      const near = pool
        .filter((x) => x !== n)
        .sort((a, b) => Math.abs(a - n) - Math.abs(b - n))
        .slice(0, 6);
      const choices = shuffle([n, ...shuffle(near).slice(0, 3)]);
      const pills = el("div", "pills");
      choices.forEach((c) => {
        const b = btn(String(c), () => {
          if (locked || b.classList.contains("gray")) return;
          if (c === n) {
            locked = true;
            right++;
            b.classList.add("good");
            sfx.good();
            cheer();
            say(String(n));
            setTimeout(() => {
              i++;
              ask();
            }, 1300);
          } else {
            wrong++;
            b.classList.add("gray");
            shake();
            sfx.bad();
          }
        }, "wood pill");
        pills.append(b);
      });
      bottom.replaceChildren(pills);
      setTimeout(() => say(String(n)), 300);
    };
    ask();
  }
    /* Round: drag words (days, months) into numbered slots in order */
  function runOrder(st, done) {
    const set = st.sets ? st.sets[Math.floor(Math.random() * st.sets.length)] : st;
    const start = set.start || 1;
    const items = set.names.map((t, k) => ({ id: String(k), text: t, num: start + k }));
    const s = screen("dnd ord");
    const h = hud(s, st.label, items.length);
    h.set(0);
    const sign = el("div", "prompt");
    sign.append(el("div", "prompt-cap", st.caption || "Put them in order!"));
    s.append(heroesRow(sign).row);

    const board = el("div", "dnd-board");
    board.style.setProperty("--cols", items.length);
    const tray = el("div", "dnd-tray");
    let placed = 0;
    let drag = null;

    items.forEach((it) => {
      const card = el("div", "dnd-card");
      const q = el("div", "dnd-q");
      q.append(el("div", "dnd-word", String(it.num)));
      const dz = el("div", "dz");
      dz.dataset.id = it.id;
      card.append(q, dz);
      board.append(card);
    });

    const centre = (e) => ({ x: e.clientX, y: e.clientY - 36 });
    const clearOver = () =>
      document.querySelectorAll(".dz.over").forEach((d) => d.classList.remove("over"));
    const dzAt = (c) => {
      const t = document.elementFromPoint(c.x, c.y);
      return t && t.closest ? t.closest(".dz") : null;
    };
    const follow = (e) => {
      if (!drag) return;
      const c = centre(e);
      drag.ghost.style.left = c.x - drag.w / 2 + "px";
      drag.ghost.style.top = c.y - drag.h / 2 + "px";
      clearOver();
      const dz = dzAt(c);
      if (dz && !dz.classList.contains("full")) dz.classList.add("over");
    };
    const finish = (e) => {
      if (!drag) return;
      const g = drag;
      drag = null;
      window.removeEventListener("pointermove", follow);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
      const dz = e.type === "pointercancel" ? null : dzAt(centre(e));
      g.ghost.remove();
      g.p.classList.remove("lifted");
      clearOver();
      if (!dz || dz.classList.contains("full")) return;
      if (dz.dataset.id === g.it.id) {
        dz.classList.add("full");
        dz.append(g.p);
        g.p.classList.add("placed");
        dz.parentNode.append(tick());
        right++;
        placed++;
        sfx.good();
        cheer();
        say(g.it.text);
        h.set(placed);
        if (placed === items.length) setTimeout(done, 1600);
      } else {
        wrong++;
        dz.classList.add("bad");
        setTimeout(() => dz.classList.remove("bad"), 500);
        shake();
        sfx.bad();
      }
    };
    const begin = (e, p, it) => {
      if (drag || p.classList.contains("placed")) return;
      e.preventDefault();
      const r = p.getBoundingClientRect();
      const ghost = p.cloneNode(true);
      ghost.classList.add("ghost");
      ghost.style.width = r.width + "px";
      ghost.style.height = r.height + "px";
      document.body.append(ghost);
      p.classList.add("lifted");
      drag = { p, it, ghost, w: r.width, h: r.height };
      say(it.text);
      follow(e);
      window.addEventListener("pointermove", follow);
      window.addEventListener("pointerup", finish);
      window.addEventListener("pointercancel", finish);
    };

    shuffle(items).forEach((it) => {
      const p = el("div", "wood dnd-pill is-text", it.text);
      p.dataset.id = it.id;
      p.addEventListener("pointerdown", (e) => begin(e, p, it));
      tray.append(p);
    });
    s.append(board, tray);
  }
    /* Round: a mix of sentence-building, answer buttons and number cards */
  function runMixed(st, done) {
   const qs = take(st, st.items, amount(st));
    const s = screen();
    const h = hud(s, st.label, qs.length);
    const { row, mid } = heroesRow();
    const bottom = el("div", "bottom");
    s.append(row, bottom);
    let i = 0;

    const next = () => {
      i++;
      ask();
    };
    // opts: [{ text, ok }]
    const makePills = (opts, wrap) => {
      let locked = false;
      const pills = el("div", "pills");
      shuffle(opts).forEach((o) => {
        const b = btn(o.text, () => {
          if (locked || b.classList.contains("gray")) return;
          if (o.ok) {
            locked = true;
            right++;
            b.classList.add("good");
            if (wrap) wrap.append(tick());
            sfx.good();
            cheer();
            say(o.text);
            setTimeout(next, 1500);
          } else {
            wrong++;
            b.classList.add("gray");
            shake();
            sfx.bad();
          }
        }, "wood pill");
        pills.append(b);
      });
      return pills;
    };

    const ask = () => {
      if (i >= qs.length) return done();
      const q = qs[i];
      h.set(i);

      if (q.kind === "build") {
        const card = el("div", "prompt");
        if (q.img) card.append(blob(q));
        card.append(speaker(q.text), el("div", "prompt-cap", st.caption || "Make the sentence!"));
        mid.replaceChildren(card);
        bottom.replaceChildren(
          jumble(tokenize(q.text), { finish: q.text, extras: q.extras }, next)
        );
        setTimeout(() => say(q.text), 300);
      } else if (q.kind === "num") {
        const pool = st.numbers;
        const card = el("div", "prompt");
        card.append(speaker(String(q.n)), el("div", "prompt-cap", "Listen and tap the number!"));
        mid.replaceChildren(card);
        const near = pool
          .filter((x) => x !== q.n)
          .sort((a, b) => Math.abs(a - q.n) - Math.abs(b - q.n))
          .slice(0, 6);
        const choices = [q.n, ...shuffle(near).slice(0, 3)];
        bottom.replaceChildren(makePills(choices.map((c) => ({ text: String(c), ok: c === q.n }))));
        setTimeout(() => say(String(q.n)), 300);
      } else {
        const wrap = el("div", "blob-wrap");
        if (q.img) wrap.append(blob(q, true));
        const card = el("div", "prompt");
        if (q.img) card.append(wrap);
        card.append(speaker(q.q), el("div", "prompt-cap", q.q));
        mid.replaceChildren(card);
        const opts = q.answers.map((t, idx) => ({
          text: t,
          ok: q.correct === "any" || q.correct === idx,
        }));
        bottom.replaceChildren(makePills(opts, q.img ? wrap : null));
        setTimeout(() => say(q.q), 300);
      }
    };
    ask();
  }
    /* Round: answer "What's your name?" - build "My name is", then type a name */
  function runName(st, done) {
    const qText = st.question || "What's your name?";
    const start = st.sentence || "My name is";
    const tokens = tokenize(start);
    const s = screen();
    const h = hud(s, st.label, 2);
    h.set(0);
    const card = el("div", "prompt");
    card.append(el("div", "prompt-word q", qText), speaker(qText));
    const { row } = heroesRow(card);
    const bottom = el("div", "bottom top");
    s.append(row, bottom);

    const finish = (name) => {
      bottom.replaceChildren(el("div", "name-final", start + " " + name + "."));
      sfx.good();
      cheer();
      say(start + " " + name + ".");
      setTimeout(done, 2800);
    };
    const typeName = () => {
      h.set(1);
      const wrap = el("div", "name-wrap");
      const line = el("div", "name-row");
      const input = el("input", "name-input");
      input.type = "text";
      input.maxLength = 20;
      input.placeholder = "your name";
      input.setAttribute("autocomplete", "off");
      input.setAttribute("autocorrect", "off");
      input.setAttribute("autocapitalize", "words");
      input.spellcheck = false;
      line.append(el("div", "name-lead", start), input);
      let sent = false;
      const submit = () => {
        const name = input.value.trim();
        if (!name) {
          shake();
          sfx.bad();
          input.focus();
          return;
        }
        if (sent) return;
        sent = true;
        input.blur();
        finish(name);
      };
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") submit();
      });
      wrap.append(line, btn("OK", submit, "wood big"));
      bottom.replaceChildren(wrap);
    };

    bottom.replaceChildren(jumble(tokens, { finish: start }, typeName));
    setTimeout(() => say(qText), 300);
  }
  const RUN = {
    pick: runPick,
    sentence: (st, d) => runItems(st, d, false),
    spell: (st, d) => runItems(st, d, true),
           colorSentence: runColorSentence,
    itemSentence: runColorSentence,
    drag: runDrag,
        answer: runAnswer,
            yesno: runYesNo,
                howmany: runHowMany,
                    choose: runChoose,
                        letterWord: runLetterWord,
                            number: runNumber,
                                order: runOrder,
                                    mixed: runMixed,
                                        name: runName,
  };

  /* ---------- congratulations ---------- */
  function confetti() {
    const c = el("div", "confetti");
    const bits = ["🍃", "🌿", "⭐", "🍌", "🌺"];
    for (let i = 0; i < 30; i++) {
      const sp = el("span", "", bits[i % bits.length]);
      sp.style.left = Math.random() * 100 + "%";
      sp.style.animationDuration = 2.5 + Math.random() * 2.5 + "s";
      sp.style.animationDelay = Math.random() * 1.5 + "s";
      c.append(sp);
    }
    document.body.append(c);
    setTimeout(() => c.remove(), 7000);
  }

  function showResults() {
    const total = right + wrong;
    const pct = total ? Math.round((right / total) * 100) : 0;
    const s = screen("results");
    s.append(el("h2", "big-title", "Congratulations!"));

    const row = el("div", "heroes");
    const mkHero = (w) => {
      const i = el("img", "hero hop");
      i.src = cfg.chars[w][1];
      i.alt = w;
      i.onerror = () => (i.style.visibility = "hidden");
      return i;
    };
    const mid = el("div", "mid");
    const box = el("div");
    const score = el("div", "score", "0%");
    box.append(score, el("div", "score-label", "Your score"));
    mid.append(box);
    row.append(mkHero("sami"), mid, mkHero("kevin"));
    s.append(row);

    const n = pct >= 90 ? 3 : pct >= 70 ? 2 : 1;
    const stars = el("div", "stars");
    for (let i = 0; i < 3; i++) stars.append(el("span", i < n ? "" : "off", "⭐"));
    s.append(stars);
if (players > 1) {
  const ps = el("div", "player-stars");
  wrongBy.forEach((w, k) => {
    if (!w) ps.append(el("span", "pstar", "⭐ Player " + (k + 1) + " ⭐"));
  });
  if (ps.children.length) s.append(ps);
}
       const msg = pct >= 90 ? "Amazing!" : pct >= 70 ? "Great job!" : "Good try!";
    s.append(el("p", "result-msg", msg));

    const r = el("div", "btn-row");
          r.append(btn("Play again", () => start(userCfg), "wood"));
    s.append(r);

    let c = 0;
    const stepUp = Math.max(1, Math.round(pct / 25));
    const t = setInterval(() => {
      c = Math.min(pct, c + stepUp);
      score.textContent = c + "%";
      if (c >= pct) clearInterval(t);
    }, 40);

    sfx.good();
    say("Congratulations!");
    confetti();
  }

  /* ---------- go! ---------- */
  function start(config) {
    userCfg = config;
    cfg = Object.assign({}, DEFAULTS, config);
    const chars = Object.assign({}, DEFAULTS.chars, config.chars || {});
    cfg.chars = {};
    Object.keys(chars).forEach((k) => {
      cfg.chars[k] = chars[k].map((f) => cfg.imgPath + f);
    });
    app = document.getElementById("app");
       right = 0;
    wrong = 0;
    players = 1;
    curPlayer = 0;
    wrongBy = [];
    decks = new Map();
    if ("speechSynthesis" in window) speechSynthesis.getVoices();
    showPlayers(false);
  }

  return { start };
})();