const { sign } = require('../../lib/session');
const { serializeCookie } = require('../../lib/cookies');

async function handleCallback(req, res) {
  const { code, error } = req.query;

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
      exp: Date.now() + 1000 * 60 * 60 * 24 * 7,
    };

    res.setHeader(
      'Set-Cookie',
      serializeCookie('grayfall_session', sign(sessionPayload, process.env.SESSION_SECRET), {
        maxAge: 60 * 60 * 24 * 7,
        httpOnly: true,
        secure: true,
        sameSite: 'Lax',
      })
    );

    res.writeHead(302, { Location: '/' });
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
  if (action === 'callback') return handleCallback(req, res);
  if (action === 'logout') return handleLogout(req, res);
  return res.status(404).json({ error: 'Nieznana akcja autoryzacji.' });
};
