// pip install "fakeredis[lua]" ; node --test hub.test.cjs
const test = require("node:test"),
  assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { sign } = require("./lib/session"),
  { ROLE_IDS } = require("./lib/admin");
test("Grayfall Hub: role, synchronizacja, limity, prywatność", async (t) => {
  const srv = spawn(process.env.PYTHON || "python", [
    "-u",
    "-c",
    `
import fakeredis,sys,json
db=fakeredis.FakeRedis(decode_responses=True)
for line in sys.stdin:
 try:
  result=db.execute_command(*json.loads(line))
  print(json.dumps('OK' if result is True else result))
 except Exception as e:
  print(json.dumps({'err':str(e)}))
`,
  ]);
  t.after(() => srv.kill());
  srv.stderr.pipe(process.stderr);
  const lines = require("node:readline")
    .createInterface({ input: srv.stdout })
    [Symbol.asyncIterator]();
  async function redis(...args) {
    srv.stdin.write(JSON.stringify(args) + "\n");
    const result = JSON.parse((await lines.next()).value);
    if (result?.err) throw Error(result.err);
    return result;
  }
  Object.assign(process.env, {
    UPSTASH_REDIS_REST_URL: "test",
    UPSTASH_REDIS_REST_TOKEN: "test",
    SESSION_SECRET: "test",
    GF_BRIDGE_TOKEN: "t".repeat(33),
    GF_TWITCH_ID: "client",
    GF_TWITCH_SECRET: "test",
    GF_DISCORD_WEBHOOK: "mock",
    GF_YOUTUBE_KEY: "key",
  });
  let title = "#Grayfall",
    alerts = 0;
  global.fetch = async (url, opt) => ({
    ok: true,
    json: async () =>
      url === "test"
        ? { result: await redis(...JSON.parse(opt.body)) }
        : url.includes("oauth2")
          ? { access_token: "test", expires_in: 500 }
          : url.includes("googleapis")
            ? {
                items: [
                  {
                    id: "abcdefghijk",
                    snippet: {
                      liveBroadcastContent: "live",
                      title: "Project Zomboid " + title,
                      channelId: "UC" + "a".repeat(22),
                    },
                    status: { privacyStatus: "public" },
                  },
                ],
              }
            : {
                data: [
                  {
                    id: "one",
                    type: "live",
                    game_name: "Project Zomboid",
                    user_login: "nova",
                    viewer_count: 10,
                    title,
                  },
                ],
              },
    ...(url === "mock" ? { status: ++alerts } : {}),
  });
  const handler = require("./api/team");
  const own = "111111111111111111",
    uid = "222222222222222222",
    other = "333333333333333333";
  async function req(who, body, pub = false, expected = 200, token = "") {
    let status = 200,
      data;
    const headers = {
      host: "test",
      origin: "https://test",
      "x-grayfall": "1",
      "content-type": "application/json",
      authorization: "Bearer " + token,
      cookie: who
        ? "grayfall_session=" +
          sign({ id: who, roles: who === own ? [ROLE_IDS.owner] : [] }, "test")
        : "",
    };
    await handler(
      {
        method: body ? "POST" : "GET",
        body,
        query: { hub: "1", public: pub ? "1" : "0" },
        headers,
      },
      {
        setHeader() {},
        status(s) {
          status = s;
          return this;
        },
        json(x) {
          data = x;
        },
      },
    );
    assert.equal(status, expected, JSON.stringify(data));
    return data;
  }
  let ad = {
    action: "save",
    rev: 0,
    kind: "ads",
    data: {
      name: "Acme",
      uid,
      fee: 10,
      url: "https://example.com",
      enabled: true,
      from: "2020-01-01",
      to: "2099-12-31",
    },
  };
  await req(uid, ad, false, 403);
  await req(own, ad);
  await req(own, ad, false, 409);
  let a = (await req(null, null, true)).ads[0];
  assert(!a.uid && !a.fee);
  assert.equal((await req(other)).ads.length, 0);
  for (let i = 0; i < 2; i++) await req(null, { ...a, action: "view" });
  assert.deepEqual(Object.values((await req(uid)).ads[0].stats), [1]);
  let c = {
    action: "save",
    kind: "people",
    rev: 1,
    data: {
      uid: other,
      name: "Nova",
      player: "bob",
      channel: "nova",
      platform: "Twitch",
    },
  };
  await req(own, c);
  await req(own, {
    ...c,
    rev: 2,
    data: {
      uid,
      name: "You",
      player: "eva",
      channel: "UC" + "a".repeat(22),
      platform: "YouTube",
      video: "abcdefghijk",
    },
  });
  let id = (await req(own)).people[0].id;
  let prof = {
    action: "profile",
    kind: "people",
    rev: 3,
    id,
    data: { bio: "OK", player: "alice" },
  };
  await req(uid, prof, false, 403);
  await req(null, { action: "sync", players: [] }, false, 403);
  async function tick(players) {
    await redis("DEL", "gf:hub:1:lock");
    return req(
      null,
      { action: "sync", players },
      false,
      200,
      process.env.GF_BRIDGE_TOKEN,
    );
  }
  assert.equal((await tick([])).online, 0);
  await req(other, prof);
  assert.equal((await tick(["bob", "eva"])).online, 2);
  await tick(["bob", "eva"]);
  assert.equal(alerts, 2);
  const snap = (await req(other)).people.find((x) => x.mine);
  assert.deepEqual(snap.metrics, { peak: 10, avg: 10, sessions: 1 });
  assert.equal((await tick([])).online, 0);
  title = "inne";
  assert.equal((await tick(["bob", "eva"])).online, 0);
  let job = {
    kind: "jobs",
    action: "offer",
    rev: 4,
    data: { ad: a.id, creator: id, amount: 50, brief: "test" },
  };
  await req(own, job);
  const jid = (await req(other)).jobs[0].id;
  assert.equal((await req(uid)).jobs.length, 0);
  const move = (who, action, rev, expected = 200) =>
    req(
      who,
      {
        id: jid,
        kind: "jobs",
        action,
        rev,
        data: { proof: "https://example.com/video" },
      },
      false,
      expected,
    );
  await move(uid, "accepted", 5, 403);
  await move(other, "accepted", 5);
  await move(other, "approved", 6, 403);
  await move(other, "review", 6);
  await move(own, "approved", 7);
  const result = (await req(uid)).jobs[0];
  assert(result.proof && !("amount" in result));
  assert.equal((await req(null, null, true)).jobs.length, 0);
  await move(own, "paid", 8);
  const newId = "444444444444444444";
  const invite = { action: "invite", rev: 9, data: { uid: newId } };
  await req(uid, invite, false, 403);
  await req(own, invite);
  await req(own, { ...invite, rev: 10 }, false, 400);
  const pending = (await req(newId)).people.find((x) => x.pending);
  assert(pending.mine);
  const body = {
    action: "profile",
    kind: "people",
    id: pending.id,
    rev: 10,
    data: {
      uid: other,
      partner: true,
      player: "sample",
      channel: "test",
      name: "Test",
    },
  };
  await req(other, body, false, 403);
  await req(newId, body);
  const review = (await req(own)).people.find((x) => x.pending);
  assert(review.submitted && review.uid === newId && !review.partner);
  assert.equal((await req(null, null, true)).people.length, 2);
  await req(own, {
    ...body,
    rev: 11,
    action: "save",
    data: { ...body.data, uid: newId },
  });
  const pub = await req(null, null, true);
  assert(pub.people[2].partner && !pub.integrations);
  assert(!pub.people.some((x) => x.uid || x.player || x.metrics));
  const tiers = { action: "tiers", rev: 12, data: { hours: [1, 2, 3, 4] } };
  await req(newId, tiers, false, 403);
  await req(own, { ...tiers, data: { hours: [2, 2, 3, 4] } }, false, 400);
  await req(own, tiers);
  assert.deepEqual((await req(newId)).tiers, [1, 2, 3, 4]);
  const { streamHint } = await import("./grayfall-bridge.mjs");
  assert.equal(
    streamHint([{ type: 1, url: "https://youtube.com/watch?v=abcdefghijk" }]),
    "abcdefghijk",
  );
  assert.equal(
    streamHint([{ type: 1, url: "https://example.com/abc" }]),
    false,
  );
  await req(uid, {
    action: "profile",
    kind: "people",
    rev: 13,
    id: pub.people[1].id,
    data: { video: "" },
  });
  title = "#Grayfall";
  await redis("DEL", "gf:hub:1:lock");
  const auto = await req(
    null,
    {
      action: "sync",
      players: ["eva"],
      connected: true,
      hints: { [uid]: "abcdefghijk" },
    },
    false,
    200,
    process.env.GF_BRIDGE_TOKEN,
  );
  assert.equal(auto.online, 1);
  assert(auto.watchIds.includes(uid));
  const roster = (await import("./grayfall-bridge.mjs")).parsePlayers;
  assert.deepEqual(roster("Players connected (2):\n-bob\n-eva"), [
    "bob",
    "eva",
  ]);
  assert.throws(() => roster("Players connected (2):\n-bob"));
});
