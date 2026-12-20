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
async function run() {
  const url = new URL("/api/team?hub=1", process.env.GF_ORIGIN);
  if (url.protocol !== "https:" || !(process.env.GF_BRIDGE_TOKEN?.length >= 32))
    throw Error("Sprawdź GF_ORIGIN i GF_BRIDGE_TOKEN");
  do {
    let players = [];
    try {
      players = await roster();
      if (!Array.isArray(players)) throw Error("Niepoprawny plik");
    } catch {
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
        body: JSON.stringify({ action: "sync", players }),
        signal: AbortSignal.timeout(18000),
      });
      console.log(
        new Date().toISOString(),
        players.length,
        "graczy",
        res.status,
        await res.json(),
      );
    } catch {
      console.error("Brak odpowiedzi API panelu");
    }
    if (process.argv.includes("--once")) break;
    await sleep(60000);
  } while (true);
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url)
  await run();
