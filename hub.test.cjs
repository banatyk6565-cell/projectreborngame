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
  assert.equal((await tick([])).online, 2);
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
  const roster = (await import("./grayfall-bridge.mjs")).parsePlayers;
  assert.deepEqual(roster("Players connected (2):\n-bob\n-eva"), [
    "bob",
    "eva",
  ]);
  assert.throws(() => roster("Players connected (2):\n-bob"));
});
