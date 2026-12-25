const net = require('net');
const dgram = require('dgram');

const HOST = process.env.PROJECT_ZOMBOID_SERVER_HOST || process.env.PROJECT_ZOMBOID_HOST || '5.39.69.222';
const GAME_PORT = Number(process.env.PROJECT_ZOMBOID_GAME_PORT || 27000);
const RCON_PORT = Number(process.env.PROJECT_ZOMBOID_RCON_PORT || 27001);
const RCON_PASSWORD = process.env.PROJECT_ZOMBOID_RCON_PASSWORD;

function makeFallbackStatus() {
  return {
    online: false,
    serverName: 'Grayfall',
    map: 'Serwer offline',
    version: 'Weryfikacja w toku',
    playersOnline: 0,
    maxPlayers: 0,
    uptime: 'Brak danych',
    ping: null,
    maintenance: null,
    restartScheduled: null,
    address: `${HOST}:${GAME_PORT}`,
    host: HOST,
    gamePort: GAME_PORT,
    rconPort: RCON_PORT,
    players: [],
    stats: {
      zombiesKilled: 'Brak danych',
      deaths: 'Brak danych',
      longestSessionHours: null,
      topActivity: 'Brak danych',
    },
    lastUpdated: new Date().toISOString(),
    source: 'fallback',
  };
}

function parseA2SInfo(buffer) {
  if (!buffer || buffer.length < 20 || buffer[4] !== 0x49) return null;

  let offset = 5;
  const protocol = buffer[offset++];

  const readString = () => {
    const end = buffer.indexOf(0, offset);
    if (end < 0) return '';
    const value = buffer.subarray(offset, end).toString('utf8');
    offset = end + 1;
    return value;
  };

  const serverName = readString();
  const map = readString();
  const folder = readString();
  const game = readString();

  if (buffer.length < offset + 7) return null;
  const appId = buffer.readUInt16LE(offset);
  offset += 2;
  const playersOnline = buffer[offset++];
  const maxPlayers = buffer[offset++];
  const bots = buffer[offset++];

  return {
    protocol,
    serverName: serverName || 'Grayfall',
    map: map || 'Brak danych',
    folder: folder || 'zomboid',
    game: game || 'Project Zomboid',
    appId,
    playersOnline,
    maxPlayers,
    bots,
  };
}

function queryA2SInfo(host, port, timeoutMs = 4000) {
  return new Promise((resolve) => {
    const socket = dgram.createSocket('udp4');
    const started = Date.now();
    let finished = false;

    const finish = (value) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      socket.close();
      resolve(value);
    };

    const timer = setTimeout(() => finish(null), timeoutMs);

    socket.on('error', () => finish(null));
    socket.on('message', (buffer) => {
      if (buffer.length >= 9 && buffer.readUInt32BE(0) === 0xffffffff && buffer[4] === 0x41) {
        const challenge = buffer.subarray(5, 9);
        const packet = Buffer.concat([
          Buffer.from([0xff, 0xff, 0xff, 0xff, 0x54]),
          Buffer.from('Source Engine Query\0'),
          challenge,
        ]);
        socket.send(packet, port, host);
        return;
      }

      const parsed = parseA2SInfo(buffer);
      if (parsed) {
        finish({
          ...parsed,
          ping: Math.max(1, Date.now() - started),
        });
      }
    });

    const initialPacket = Buffer.concat([
      Buffer.from([0xff, 0xff, 0xff, 0xff, 0x54]),
      Buffer.from('Source Engine Query\0'),
    ]);
    socket.send(initialPacket, port, host);
  });
}

function buildRconPacket(id, type, body) {
  const payload = Buffer.from(`${body}\0\0`, 'utf8');
  const packet = Buffer.alloc(4 + 4 + 4 + payload.length);
  packet.writeInt32LE(packet.length - 4, 0);
  packet.writeInt32LE(id, 4);
  packet.writeInt32LE(type, 8);
  payload.copy(packet, 12);
  return packet;
}

function parseRconPackets(buffer) {
  const packets = [];
  let offset = 0;

  while (offset + 4 <= buffer.length) {
    const size = buffer.readInt32LE(offset);
    if (size < 10 || offset + 4 + size > buffer.length) break;

    const id = buffer.readInt32LE(offset + 4);
    const type = buffer.readInt32LE(offset + 8);
    const bodyEnd = offset + 4 + size;
    const body = buffer.subarray(offset + 12, Math.max(offset + 12, bodyEnd - 2)).toString('utf8').replace(/\0+$/g, '').trim();

    packets.push({ id, type, body });
    offset = bodyEnd;
  }

  return { packets, remainder: buffer.subarray(offset) };
}

async function queryRcon(host, port, password, timeoutMs = 5000) {
  if (!password) return null;

  return new Promise((resolve) => {
    const socket = new net.Socket();
    let chunks = Buffer.alloc(0);
    let authenticated = false;
    let commandIndex = 0;
    let finished = false;
    const responses = {};
    const commands = ['serverinfo', 'showoptions', 'status', 'showplayers'];

    const finish = (value) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      socket.destroy();
      resolve(value);
    };

    const timer = setTimeout(() => finish(authenticated ? responses : null), timeoutMs);

    const sendNextCommand = () => {
      if (commandIndex >= commands.length) {
        finish(responses);
        return;
      }
      const command = commands[commandIndex++];
      socket.write(buildRconPacket(100 + commandIndex, 2, command));
    };

    socket.on('error', () => finish(null));
    socket.on('timeout', () => finish(authenticated ? responses : null));
    socket.setTimeout(timeoutMs);

    socket.on('data', (chunk) => {
      chunks = Buffer.concat([chunks, chunk]);
      let parsed;

      do {
        parsed = parseRconPackets(chunks);
        chunks = parsed.remainder;

        for (const packet of parsed.packets) {
          if (packet.id === -1) {
            finish(null);
            return;
          }

          if (!authenticated && packet.type === 2 && packet.id === 0) {
            authenticated = true;
            setTimeout(sendNextCommand, 100);
            continue;
          }

          if (authenticated && packet.id >= 101) {
            const command = commands[packet.id - 101];
            if (command) responses[command] = packet.body;

            if (Object.keys(responses).length >= commands.length) {
              finish(responses);
              return;
            }

            sendNextCommand();
          }
        }
      } while (parsed.packets.length && chunks.length);
    });

    socket.connect(RCON_PORT, host, () => {
      socket.write(buildRconPacket(0, 3, password));
    });
  });
}

function parseNumber(text, patterns) {
  for (const pattern of patterns) {
    const match = text?.match(pattern);
    if (match) {
      const value = Number(match[1]);
      if (Number.isFinite(value)) return value;
    }
  }
  return null;
}

function parsePlayerRows(text) {
  if (!text) return [];

  const rows = [];
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);

  for (const line of lines) {
    const match = line.match(/^(?:\d+\.?\s*)?[\"']?([^\"']+)[\"']?(?:\s+steamid[:=]?\s*)?(\d{17})?/i);
    if (!match) continue;
    const name = match[1].replace(/^(?:\d+\s+|name[:=]?\s*)/i, '').trim();
    if (!name || /^(?:players?|name|steamid)/i.test(name)) continue;
    rows.push({
      id: match[2] || `player-${rows.length + 1}`,
      name,
      status: 'online',
      time: 'Online',
    });
  }

  return rows.slice(0, 50);
}

function mergeRconData(status, rcon) {
  if (!rcon) return status;

  const combined = [rcon.serverinfo, rcon.showoptions, rcon.status, rcon.showplayers].filter(Boolean).join('\n');
  const map = combined.match(/(?:map(?: name)?|world)\s*[:=]\s*([^\r\n]+)/i)?.[1]?.trim();
  const serverName = combined.match(/(?:server name|hostname)\s*[:=]\s*([^\r\n]+)/i)?.[1]?.trim();
  const zombies = parseNumber(combined, [/zombies?\s*(?:killed)?\s*[:=]\s*([\d,]+)/i, /killed zombies\s*[:=]\s*([\d,]+)/i]);
  const deaths = parseNumber(combined, [/deaths?\s*[:=]\s*([\d,]+)/i]);
  const uptimeHours = parseNumber(combined, [/uptime\s*[:=]\s*([\d.]+)\s*(?:h|hours?)?/i, /server uptime\s*[:=]\s*([\d.]+)/i]);
  const restartScheduled = /restart\s*scheduled|scheduled restart|restart in\s*/i.test(combined);

  const players = parsePlayerRows(rcon.showplayers || rcon.status);
  if (players.length) status.players = players;

  return {
    ...status,
    serverName: serverName || status.serverName,
    map: map || status.map,
    uptime: uptimeHours != null ? `${uptimeHours} h` : status.uptime,
    restartScheduled,
    stats: {
      ...status.stats,
      zombiesKilled: zombies != null ? zombies.toLocaleString('pl-PL') : status.stats.zombiesKilled,
      deaths: deaths != null ? deaths.toLocaleString('pl-PL') : status.stats.deaths,
      longestSessionHours: status.stats.longestSessionHours,
      topActivity: status.stats.topActivity,
    },
  };
}

module.exports = async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Metoda niedozwolona.' });
  }

  try {
    const query = await queryA2SInfo(HOST, GAME_PORT, 4000);

    if (!query) {
      const fallback = makeFallbackStatus();
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).json({
        ...fallback,
        map: 'Serwer offline / brak synchronizacji',
        message: 'Steam Query nie odpowiada na porcie gry.',
      });
    }

    let status = {
      ...makeFallbackStatus(),
      online: true,
      serverName: query.serverName,
      map: query.map,
      version: query.game || 'Project Zomboid',
      playersOnline: query.playersOnline,
      maxPlayers: query.maxPlayers,
      ping: query.ping,
      uptime: 'Brak danych',
      maintenance: null,
      restartScheduled: null,
      address: `${HOST}:${GAME_PORT}`,
      host: HOST,
      gamePort: GAME_PORT,
      rconPort: RCON_PORT,
      players: [],
      stats: {
        zombiesKilled: 'Brak danych',
        deaths: 'Brak danych',
        longestSessionHours: null,
        topActivity: 'Brak danych',
      },
      lastUpdated: new Date().toISOString(),
      source: 'udp-query',
    };

      const rcon = await queryRcon(HOST, RCON_PORT, RCON_PASSWORD, 5000);
    if (rcon && Object.keys(rcon).length) {
      status = mergeRconData(status, rcon);
      status.source = 'udp-query + rcon';
    }

    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json(status);
  } catch (error) {
    console.error('Błąd pobierania statusu serwera:', error);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({
      ...makeFallbackStatus(),
      source: 'fallback',
      message: 'Nie udało się pobrać danych serwera.',
    });
  }
};
