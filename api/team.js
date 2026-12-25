const { readJson } = require('../lib/admin-store');

module.exports = async function handler(req, res) {
  if (req.query?.playerhub === "1") return require("../lib/player-hub")(req, res);
  if (req.query?.factions === "1") return require("../lib/factions")(req,res);
  if (req.query?.hub === "1") return require("../lib/grayfall-hub")(req, res);
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Metoda niedozwolona.' });
  }

  try {
    const team = await readJson('grayfall:admin:team', []);
    res.setHeader('Cache-Control', 's-maxage=30, stale-while-revalidate=120');
    return res.status(200).json({ team });
  } catch (error) {
    if (error.code === 'STORE_NOT_CONFIGURED') return res.status(200).json({ team: [] });
    console.error('Błąd publicznej ekipy:', error);
    return res.status(500).json({ error: 'Nie udało się pobrać ekipy.' });
  }
};
