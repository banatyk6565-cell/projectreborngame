// Run on a trusted host, outside the public web root. No credentials in this file.
import { readFile, stat } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";
export function parsePlayers(text) {
  const lines = text
    .replace(/<LINE>/g, "\n")
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter(Boolean);
  const count = lines
    .shift()
    ?.match(/^Players connected\s*\(?\s*(\d+)\s*\)?\s*:?$/i);
  if (
    !count ||
    +count[1] !== lines.length ||
    !lines.every((x) => /^-.+/.test(x))
  )
    throw Error("Niepełny lub nieznany format odpowiedzi players");
  return lines.map((x) => x.slice(1).trim());
}
async function roster() {
  if (process.env.GF_ROSTER) {
    const file = process.env.GF_ROSTER;
    if (Math.abs(Date.now() - (await stat(file)).mtimeMs) > 85000)
      throw Error("Nieaktualna lista graczy");
    return JSON.parse(await readFile(file, "utf8"));
  }
  const { Rcon } = await import("rcon-client");
  const r = new Rcon({
    host: "127.0.0.1",
    port: Number(process.env.GF_LOCAL_PORT || 27015),
    password: process.env.GF_LOCAL_PASSWORD,
    timeout: 5000,
  });
  try {
    await r.connect();
    return parsePlayers(await r.send("players"));
  } finally {
    if (r.authenticated) await r.end();
  }
}
export function streamHint(activities) {
  for (const activity of activities || []) {
    if (activity.type !== 1 || !activity.url) continue;
    try {
      const u = new URL(activity.url);
      if (u.protocol !== "https:") continue;
      if (/^(www\.)?twitch\.tv$/.test(u.hostname)) return true;
      if (
        /^(www\.|m\.)?youtube\.com$/.test(u.hostname) ||
        u.hostname === "youtu.be"
      ) {
        const video = u.searchParams.get("v") || u.pathname.split("/").pop();
        return /^[\w-]{11}$/.test(video) ? video : true;
      }
    } catch {}
  }
  return false;
}
async function discord() {
  if (!process.env.GF_DISCORD_BOT_TOKEN || !process.env.GF_GUILD_ID) return;
  let client;
  try {
    const { Client, GatewayIntentBits: I } = await import("discord.js");
    client = new Client({ intents: [I.Guilds, I.GuildPresences] });
    client.on("error", () => console.warn("Błąd połączenia Discord"));
    client
      .login(process.env.GF_DISCORD_BOT_TOKEN)
      .catch(() => console.warn("Sprawdź token i Presence Intent"));
    return client;
  } catch {
    console.warn("Brak integracji statusu Discord. Sprawdź discord.js.");
  }
}
async function run() {
  const url = new URL("/api/team?hub=1", process.env.GF_ORIGIN);
  if (url.protocol !== "https:" || !(process.env.GF_BRIDGE_TOKEN?.length >= 32))
    throw Error("Sprawdź GF_ORIGIN i GF_BRIDGE_TOKEN");
  const bot = await discord();
  let ids = [];
  do {
    const guild =
      bot?.isReady() && bot.guilds.cache.get(process.env.GF_GUILD_ID);
    const hints = {};
    if (guild)
      for (const id of ids) {
        const hint = streamHint(guild.presences.cache.get(id)?.activities);
        if (hint) hints[id] = hint;
      }
    let rosterOK = true;
    let players = [];
    try {
      players = await roster();
      if (!Array.isArray(players)) throw Error("Niepoprawny plik");
    } catch {
      rosterOK = false;
      players = [];
      console.error(
        "Brak aktualnej listy. Sprawdź plik JSON lub lokalny RCON i format players.",
      );
    }
    try {
      const res = await fetch(url, {
        method: "POST",
        redirect: "error",
        headers: {
          Authorization: "Bearer " + process.env.GF_BRIDGE_TOKEN,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          action: "sync",
          players,
          rosterOK,
          connected: !!guild,
          hints,
        }),
        signal: AbortSignal.timeout(18000),
      });
      const { watchIds = [], ...report } = await res.json();
      ids = watchIds;
      console.log(
        new Date().toISOString(),
        players.length,
        "graczy",
        res.status,
        report,
      );
    } catch {
      console.error("Brak odpowiedzi API panelu");
    }
    if (process.argv.includes("--once")) {
      await bot?.destroy();
      break;
    }
    await sleep(60000);
  } while (true);
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url)
  await run();
