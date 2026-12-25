// Zgłoszenia na whitelistę są obsługiwane wyłącznie na Discordzie.
// Historyczne zgłoszenia i panel administracyjny pozostają bez zmian.
module.exports = function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ ok: false, error: 'Metoda niedozwolona.' });
  }
  return res.status(410).json({
    ok: false,
    error: 'Zgłoszenia na whitelistę przyjmujemy wyłącznie na oficjalnym serwerze Discord.'
  });
};
