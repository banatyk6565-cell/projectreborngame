const crypto = require('node:crypto');
const { sign, verify } = require('../../lib/session');
const { serializeCookie, parseCookies } = require('../../lib/cookies');

const stateCookie = 'grayfall_oauth_state';
const stateOptions = { httpOnly: true, secure: true, sameSite: 'Lax', path: '/api/auth' };
const clearState = () => serializeCookie(stateCookie, '', {...stateOptions, maxAge: 0});

function handleLogin(req, res) {
  const secret = process.env.SESSION_SECRET;
  const client = process.env.DISCORD_CLIENT_ID;
  let redirect;
  try { redirect = new URL(process.env.DISCORD_REDIRECT_URI); } catch {}
  if (!secret || !client || !redirect || redirect.protocol !== 'https:' || redirect.pathname !== '/api/auth/callback') return res.status(503).send('Logowanie chwilowo niedostępne.');
  const next = req.query?.next === 'player' ? 'player' : 'home';
  if (req.headers.host !== redirect.host) {
    res.writeHead(302, { Location: redirect.origin + '/api/auth/login?next=' + next });
    return res.end();
  }
  const state = crypto.randomBytes(32).toString('hex');
  res.setHeader('Set-Cookie', serializeCookie(stateCookie, sign({state,next,exp:Date.now()+600000},secret), {...stateOptions,maxAge:600}));
  const params = new URLSearchParams({client_id:client,redirect_uri:redirect.href,response_type:'code',scope:'identify guilds.members.read',state});
  res.writeHead(302, { Location: 'https://discord.com/oauth2/authorize?' + params });
  return res.end();
}

async function handleCallback(req, res) {
  const { code, error, state } = req.query;
  let pending = null;
  try { if (process.env.SESSION_SECRET) pending = verify(parseCookies(req.headers.cookie)[stateCookie], process.env.SESSION_SECRET); } catch {}
  res.setHeader('Set-Cookie', clearState());
  if (!pending || typeof state !== 'string' || state !== pending.state) {
    res.writeHead(302, { Location: '/?login=error' });
    return res.end();
  }

  if (error) {
    res.writeHead(302, { Location: '/?login=error' });
    return res.end();
  }
  if (!code) {
    return res.status(400).send('Brak kodu autoryzacji (code) w zapytaniu.');
  }

  const required = ['DISCORD_CLIENT_ID', 'DISCORD_CLIENT_SECRET', 'DISCORD_REDIRECT_URI', 'SESSION_SECRET'];
  const missing = required.filter((key) => !process.env[key]);
  if (missing.length) {
    console.error('Brakuje zmiennych środowiskowych:', missing.join(', '));
    return res.status(500).send('Błąd konfiguracji serwera. Sprawdź zmienne środowiskowe.');
  }

  try {
    const tokenParams = new URLSearchParams({
      client_id: process.env.DISCORD_CLIENT_ID,
      client_secret: process.env.DISCORD_CLIENT_SECRET,
      grant_type: 'authorization_code',
      code,
      redirect_uri: process.env.DISCORD_REDIRECT_URI,
    });

    const tokenRes = await fetch('https://discord.com/api/oauth2/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: tokenParams,
    });

    if (!tokenRes.ok) {
      console.error('Wymiana tokenu nieudana:', await tokenRes.text());
      res.writeHead(302, { Location: '/?login=error' });
      return res.end();
    }

    const tokenData = await tokenRes.json();
    const userRes = await fetch('https://discord.com/api/users/@me', {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });

    if (!userRes.ok) {
      console.error('Pobranie użytkownika nieudane:', await userRes.text());
      res.writeHead(302, { Location: '/?login=error' });
      return res.end();
    }

    const user = await userRes.json();
    const avatarUrl = user.avatar
      ? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=128`
      : `https://cdn.discordapp.com/embed/avatars/${Number(user.discriminator || 0) % 5}.png`;

    let inGuild = false;
    let isWhitelisted = false;
    let memberRoles = [];
    const guildId = process.env.DISCORD_GUILD_ID;

    if (guildId) {
      try {
        const memberRes = await fetch(`https://discord.com/api/users/@me/guilds/${guildId}/member`, {
          headers: { Authorization: `Bearer ${tokenData.access_token}` },
        });

        if (memberRes.ok) {
          const member = await memberRes.json();
          inGuild = true;
          memberRoles = member.roles || [];
          const whitelistRoleId = process.env.DISCORD_WHITELIST_ROLE_ID;
          isWhitelisted = Boolean(whitelistRoleId && memberRoles.includes(whitelistRoleId));
        } else if (memberRes.status !== 404) {
          console.error('Nie udało się pobrać danych członkostwa:', memberRes.status, await memberRes.text());
        }
      } catch (guildError) {
        console.error('Błąd sprawdzania członkostwa na serwerze:', guildError);
      }
    }

    const sessionPayload = {
      id: user.id,
      username: user.username,
      globalName: user.global_name || user.username,
      avatar: avatarUrl,
      inGuild,
      isWhitelisted,
      roles: memberRoles,
      oauthStateVerified: true,
      exp: Date.now() + 1000 * 60 * 60 * 24 * 7,
    };

    res.setHeader(
      'Set-Cookie',
      [clearState(), serializeCookie('grayfall_session', sign(sessionPayload, process.env.SESSION_SECRET), {
        maxAge: 60 * 60 * 24 * 7,
        httpOnly: true,
        secure: true,
        sameSite: 'Lax',
      })]
    );

    res.writeHead(302, { Location: pending.next === 'player' ? '/player.html' : '/' });
    return res.end();
  } catch (error) {
    console.error('Błąd podczas logowania przez Discord:', error);
    res.writeHead(302, { Location: '/?login=error' });
    return res.end();
  }
}

function handleLogout(req, res) {
  res.setHeader(
    'Set-Cookie',
    serializeCookie('grayfall_session', '', {
      maxAge: 0,
      httpOnly: true,
      secure: true,
      sameSite: 'Lax',
    })
  );
  res.writeHead(302, { Location: '/' });
  res.end();
}

module.exports = async function handler(req, res) {
  const action = req.query?.action;
  if (action === 'login') return handleLogin(req, res);
  if (action === 'callback') return handleCallback(req, res);
  if (action === 'logout') return handleLogout(req, res);
  return res.status(404).json({ error: 'Nieznana akcja autoryzacji.' });
};
