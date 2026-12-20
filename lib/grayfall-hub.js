const { redis, readJson } = require("./admin-store");
const { parseCookies } = require("./cookies");
const { verify } = require("./session");
const { getAdminAccess } = require("./admin");
const { randomUUID, createHmac } = require("node:crypto");
const K = process.env.VERCEL_ENV === "preview" ? "gf:preview:hub:1:" : "gf:hub:1:",
  DB = K + "data",
  env = process.env;
function day(ms = Date.now()) {
  return new Date(ms).toLocaleDateString("sv-SE", {
    timeZone: "Europe/Warsaw",
  });
}
const active = (a) => a.enabled && a.from <= day() && day() <= a.to;
const live = (c) => !c.hidden && c.until > Date.now();
function check(b, msg = "Nieprawidłowe dane.", status = 400) {
  if (!b) throw Object.assign(Error(msg), { status });
}
const str = (v, n = 100) =>
  String(v ?? "")
    .trim()
    .slice(0, n);
function link(v) {
  if (!v) return "";
  let u;
  try {
    u = new URL(v);
  } catch {}
  check(
    u?.protocol === "https:" && u.href.length <= 900,
    "Wymagany link HTTPS.",
  );
  return u.href;
}
function id(v) {
  check(/^\d{17,20}$/.test(v), "Sprawdź ID Discord.");
  return String(v);
}
function validDate(v) {
  check(
    /^\d{4}-\d\d-\d\d$/.test(v) &&
      Number.isFinite(Date.parse(v)) &&
      new Date(v).toISOString().startsWith(v),
    "Sprawdź datę.",
  );
  return v;
}
const empty = () => ({ rev: 0, ads: [], people: [] });
async function save(db) {
  const prev = db.rev++;
  const ok = await redis([
    "EVAL",
    "local old=redis.call('get',KEYS[1]); if old and cjson.decode(old).rev~=tonumber(ARGV[1]) then return 0 end; redis.call('set',KEYS[1],ARGV[2]);return 1",
    1,
    DB,
    prev,
    JSON.stringify(db),
  ]);
  check(ok === 1, "Dane zmieniono w innej sesji. Odśwież panel.", 409);
}
async function json(url, opts = {}) {
  let r = await fetch(url, { ...opts, signal: AbortSignal.timeout(4500) });
  if (!r.ok) throw Error("API");
  return r.json();
}
async function streams(people) {
  let results = new Map();
  const t = people.filter((c) => c.platform === "Twitch"),
    y = people.filter((c) => c.platform === "YouTube" && c.video);
  await Promise.allSettled([
    (async () => {
      if (!t.length) return;
      const client_id = env.GF_TWITCH_ID,
        client_secret = env.GF_TWITCH_SECRET;
      if (!client_id || !client_secret) return;
      let token = await redis(["GET", K + "token"]);
      if (!token) {
        let a = await json("https://id.twitch.tv/oauth2/token", {
          method: "POST",
          body: new URLSearchParams({
            client_id,
            client_secret,
            grant_type: "client_credentials",
          }),
        });
        token = a.access_token;
        await redis([
          "SET",
          K + "token",
          token,
          "EX",
          Math.max(1, a.expires_in - 120),
        ]);
      }
      const r = await json(
        "https://api.twitch.tv/helix/streams?first=100&" +
          t.map((c) => "user_login=" + c.channel).join("&"),
        {
          headers: { "Client-ID": client_id, Authorization: "Bearer " + token },
        },
      );
      for (const c of t) {
        const v = r.data.find((s) => s.user_login.toLowerCase() === c.channel);
        results.set(
          c.id,
          v
            ? {
                ok: v.type === "live" && v.game_name === "Project Zomboid",
                title: v.title,
                count: v.viewer_count,
                url: "https://www.twitch.tv/" + c.channel,
                stream: v.id,
              }
            : null,
        );
      }
    })(),
    (async () => {
      if (!y.length || !env.GF_YOUTUBE_KEY) return;
      const r = await json(
        "https://www.googleapis.com/youtube/v3/videos?part=snippet,status,liveStreamingDetails&id=" +
          y.map((c) => c.video).join(",") +
          "&key=" +
          encodeURIComponent(env.GF_YOUTUBE_KEY),
      );
      for (const c of y) {
        const v = r.items?.find(
          (v) => v.id === c.video && v.snippet.channelId === c.channel,
        );
        results.set(
          c.id,
          v
            ? {
                ok:
                  v.snippet.liveBroadcastContent === "live" &&
                  v.status.privacyStatus === "public" &&
                  /Project Zomboid/i.test(v.snippet.title),
                title: v.snippet.title,
                count: Number(v.liveStreamingDetails?.concurrentViewers || 0),
                url: "https://www.youtube.com/watch?v=" + v.id,
                stream: v.id,
              }
            : null,
        );
      }
    })(),
  ]);
  return results;
}
async function sync(db, players) {
  check(
    Array.isArray(players) &&
      players.length <= 2000 &&
      players.every((p) => typeof p === "string" && p.trim()),
    "Potrzebna jest lista identyfikatorów graczy.",
  );
  const people = db.people.filter((c) => !c.hidden),
    rows = await streams(people),
    notify = [];
  const now = Date.now(),
    month = day().slice(0, 7);
  for (let c of people) {
    let v = rows.get(c.id);
    if (!v || !v.ok || !/(?:#grayfall\b|\[grayfall\])/i.test(v.title)) {
      c.until = 0;
      c.reason =
        v === undefined
          ? "Brak konfiguracji lub błąd API"
          : v
            ? "Niepoprawna gra lub tag"
            : "Offline";
      continue;
    }
    if (!players.includes(c.player)) {
      if (c.stream !== v.stream) c.until = 0;
      c.reason = "Brak potwierdzenia gracza";
      continue;
    }
    let same = live(c) && c.stream === v.stream;
    c.seconds =
      (c.month === month ? c.seconds || 0 : 0) +
      (same && c.month === month
        ? Math.min(90, Math.max(0, Math.floor((now - c.checked) / 1000)))
        : 0);
    if (!same && now - (c.announced || 0) > 900000 && env.GF_DISCORD_WEBHOOK) {
      notify.push(c);
      c.announced = now;
    }
    Object.assign(c, {
      ...v,
      month,
      checked: now,
      until: now + 300000,
      reason: "Potwierdzono",
    });
  }
  db.checked = now;
  await save(db);
  let sends = await Promise.allSettled(
    notify.map((c) =>
      fetch(env.GF_DISCORD_WEBHOOK, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          content: "🔴 " + c.name + " nadaje z Grayfall! " + c.url,
          allowed_mentions: { parse: [] },
        }),
        signal: AbortSignal.timeout(2800),
      }),
    ),
  );
  return {
    online: people.filter(live).length,
    unavailable: people.filter((c) => !rows.has(c.id)).length,
    discordFailed: sends.filter((s) => !s.value?.ok).length,
  };
}
function ticket(a, slot) {
  return createHmac("sha256", env.SESSION_SECRET)
    .update(a.id + ":" + slot)
    .digest("hex");
}
module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "private, no-store");
  try {
    check(env.SESSION_SECRET, "Brak konfiguracji sesji.", 503);
    const b = req.body || {},
      post = req.method === "POST";
    check(post || req.method === "GET", "Metoda niedozwolona", 405);
    if (post) {
      check(
        /^application\/json\b/i.test(req.headers["content-type"] || "") &&
          JSON.stringify(b).length < 120000,
      );
      if (b.action === "sync") {
        check(
          env.GF_BRIDGE_TOKEN?.length >= 32 &&
            req.headers.authorization === "Bearer " + env.GF_BRIDGE_TOKEN,
          "Odmowa.",
          403,
        );
        check(
          await redis(["SET", K + "lock", 1, "NX", "EX", 35]),
          "Odczekaj 35 sekund.",
          429,
        );
        return res.json(await sync(await readJson(DB, empty()), b.players));
      }
      check(
        req.headers.origin === "https://" + req.headers.host &&
          req.headers["x-grayfall"] === "1",
        "Odmowa.",
        403,
      );
    }
    const db = await readJson(DB, empty()),
      slot = Math.floor(Date.now() / 3600000);
    if (post && ["view", "click"].includes(b.action)) {
      const a = db.ads.find((a) => a.id === b.id && active(a));
      check(
        a && [slot, slot - 1].some((v) => ticket(a, v) === b.ticket),
        "Odśwież stronę.",
        403,
      );
      const hash = createHmac("sha256", env.SESSION_SECRET)
        .update(
          day() +
            ":" +
            (req.headers["x-vercel-forwarded-for"] ||
              req.socket?.remoteAddress ||
              "") +
            ":" +
            str(req.headers["user-agent"], 220),
        )
        .digest("hex");
      const prefix = K + a.id + ":" + b.action + ":" + hash;
      if (!/crawler|spider|bot\b/i.test(req.headers["user-agent"] || ""))
        await redis([
          "EVAL",
          "if redis.call('set',KEYS[1],1,'NX','EX',1800) then redis.call('hincrby',KEYS[2],ARGV[1],1) end return 1",
          2,
          prefix,
          K + "stats:" + a.id,
          day() + b.action,
        ]);
      return res.json({ ok: true });
    }
    const s = verify(
      parseCookies(req.headers.cookie).grayfall_session,
      env.SESSION_SECRET,
    );
    const owner = !!s && getAdminAccess(s.roles || []).isOwner;
    db.jobs ||= [];
    if (post && b.kind === "jobs") {
      check(s?.id, "Wymagane logowanie.", 403);
      check(b.rev === (db.editRev || 0), "Odśwież panel.", 409);
      let j = db.jobs.find((x) => x.id === b.id),
        d = b.data || {};
      if (b.action === "offer") {
        check(owner, "Brak uprawnień.", 403);
        const c = db.people.find((c) => c.id === d.creator && !c.hidden),
          a = db.ads.find((a) => a.id === d.ad);
        check(
          c &&
            a &&
            active(a) &&
            str(d.brief, 500) &&
            Number.isFinite(+d.amount) &&
            +d.amount >= 0 &&
            +d.amount < 1e7 &&
            db.jobs.length < 300,
          "Sprawdź ofertę i limit 300 zleceń.",
        );
        db.jobs.push({
          id: randomUUID(),
          creator: c.id,
          uid: c.uid,
          sponsor: a.uid,
          ad: a.id,
          brand: a.name,
          nick: c.name,
          amount: +d.amount,
          brief: str(d.brief, 500),
          status: "offer",
          date: day(),
        });
      } else {
        check(j, "Nie znaleziono oferty.", 404);
        const author =
          j.uid === s.id &&
          db.people.some(
            (c) => c.id === j.creator && c.uid === s.id && !c.hidden,
          );
        const allowed = owner
          ? {
              offer: ["cancel"],
              review: ["approved", "accepted"],
              approved: ["paid"],
            }
          : author
            ? { offer: ["accepted", "declined"], accepted: ["review"] }
            : {};
        check(
          allowed[j.status]?.includes(b.action),
          "Niedozwolona zmiana statusu.",
          403,
        );
        if (b.action === "review") {
          j.proof = link(d.proof);
          check(j.proof);
        }
        j.status = b.action;
        j.date = day();
      }
      db.editRev = (db.editRev || 0) + 1;
      await save(db);
      return res.json({ ok: true });
    }
    if (post) {
      check(owner || (s?.id && b.action === "profile"), "Brak uprawnień.", 403);
      const list = b.kind === "ads" ? db.ads : db.people;
      check(
        ["ads", "people"].includes(b.kind) && b.rev === (db.editRev || 0),
        "Odśwież dane przed zapisem.",
        409,
      );
      let item = list.find((x) => x.id === b.id);
      check(!b.id || item, "Nie znaleziono wpisu.", 404);
      if (b.action === "remove") {
        check(item);
        check(
          !db.jobs.some(
            (j) =>
              (j.creator === item.id || j.ad === item.id) &&
              ["offer", "accepted", "review", "approved"].includes(j.status),
          ),
          "Najpierw zakończ otwarte zlecenia.",
        );
        list.splice(list.indexOf(item), 1);
      } else if (b.action === "toggle") {
        check(item);
        if (list === db.ads) item.enabled = !item.enabled;
        else {
          item.hidden = !item.hidden;
          item.until = 0;
        }
      } else {
        check(["save", "profile"].includes(b.action));
        if (!owner)
          check(
            list === db.people && item && item.uid === s.id,
            "Brak uprawnień.",
            403,
          );
        if (!item) {
          check(list.length < 50, "Limit 50 wpisów.");
          item = { id: randomUUID() };
          list.push(item);
        }
        let d = b.data;
        if (owner) {
          check(
            !item.uid || item.uid === d.uid,
            "Zmiana odbiorcy wymaga utworzenia nowego wpisu.",
          );
          item.uid = id(d.uid);
          item.name = str(d.name, 60);
          check(item.name);
          if (list === db.ads) {
            const fee = Number(d.fee);
            check(Number.isFinite(fee) && fee >= 0 && fee < 1e7 && d.url);
            Object.assign(item, {
              url: link(d.url),
              image: link(d.image),
              code: str(d.code, 40),
              from: validDate(d.from),
              to: validDate(d.to),
              fee,
              enabled: !!d.enabled,
            });
            check(d.from <= d.to, "Koniec przed startem.");
          } else {
            let yt = d.platform === "YouTube",
              channel = str(d.channel),
              player = str(d.player);
            check(
              player &&
                (yt ? /^UC[\w-]{22}$/ : /^[a-zA-Z0-9_]{1,25}$/).test(channel),
              "Podaj login Twitch albo ID kanału YouTube (UC…).",
            );
            if (!yt) channel = channel.toLowerCase();
            check(
              !list.some(
                (o) =>
                  o !== item &&
                  (o.channel === channel ||
                    o.player === player ||
                    o.uid === item.uid),
              ),
              "Gracz lub kanał już przypisany.",
            );
            if (item.channel !== channel || item.player !== player) {
              item.until = 0;
              item.seconds = 0;
              item.announced = 0;
              item.reason = "Oczekuje";
            }
            Object.assign(item, {
              channel,
              player,
              platform: yt ? "YouTube" : "Twitch",
            });
          }
        }
        if (list === db.people) {
          let video = item.platform === "YouTube" ? str(d.video) : "";
          check(
            !video || /^[\w-]{11}$/.test(video),
            "Wklej 11 znaków ID transmisji.",
          );
          if (item.video !== video) item.until = 0;
          Object.assign(item, {
            video,
            bio: str(d.bio, 280),
            schedule: str(d.schedule, 120),
            avatar: link(d.avatar),
          });
        }
      }
      db.editRev = (db.editRev || 0) + 1;
      await save(db);
      return res.json({ ok: true });
    }
    const pub = req.query.public === "1",
      admin = owner && !pub;
    let ads = db.ads.filter((a) =>
      pub ? active(a) : admin || s?.id === a.uid,
    );
    let people = db.people
      .filter((c) => admin || !c.hidden || (!pub && s?.id === c.uid))
      .map((c) => {
        const info = {
          id: c.id,
          name: c.name,
          platform: c.platform,
          channel: c.channel,
          bio: c.bio,
          schedule: c.schedule,
          avatar: c.avatar,
          live: live(c),
          seconds: c.month === day().slice(0, 7) ? c.seconds : 0,
        };
        if (info.live)
          Object.assign(info, { title: c.title, url: c.url, count: c.count });
        if (!pub && (admin || s?.id === c.uid))
          Object.assign(info, {
            mine: true,
            hidden: c.hidden,
            reason: c.reason,
            video: c.video,
          });
        if (admin) Object.assign(info, { uid: c.uid, player: c.player });
        return info;
      });
    let totals = [];
    if (!pub && ads.length)
      totals = await redis([
        "EVAL",
        "local t={} for i,k in ipairs(KEYS) do t[i]=redis.call('hgetall',k) end return t",
        ads.length,
        ...ads.map((a) => K + "stats:" + a.id),
      ]);
    ads = ads.map((a, i) => {
      if (pub)
        return {
          id: a.id,
          name: a.name,
          image: a.image,
          url: a.url,
          code: a.code,
          ticket: ticket(a, slot),
        };
      let stats = {};
      for (let j = 0; j < totals[i].length; j += 2)
        stats[totals[i][j]] = Number(totals[i][j + 1]);
      let { uid, ...rest } = a;
      return { ...rest, ...(admin ? { uid } : {}), stats };
    });
    return res.json({
      jobs: pub
        ? []
        : admin
          ? db.jobs
          : db.jobs.flatMap(({ uid, sponsor, amount, ...j }) => {
              if (
                s?.id === uid &&
                db.people.some(
                  (c) => c.id === j.creator && c.uid === uid && !c.hidden,
                )
              )
                return [{ ...j, amount }];
              if (
                s?.id === sponsor &&
                ads.some((a) => a.id === j.ad) &&
                ["approved", "paid"].includes(j.status)
              )
                return [
                  {
                    brand: j.brand,
                    nick: j.nick,
                    proof: j.proof,
                    status: "approved",
                    date: j.date,
                  },
                ];
              return [];
            }),
      ads,
      people,
      day: day(),
      owner: admin,
      logged: !pub && !!s,
      rev: pub ? undefined : db.editRev || 0,
      checked: admin ? db.checked : undefined,
    });
  } catch (e) {
    res.status(e.status || 500).json({
      error: e.status ? e.message : "Błąd połączenia z bazą. Sprawdź Upstash.",
    });
  }
};
