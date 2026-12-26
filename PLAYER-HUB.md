# GRAYFALL PLAYER HUB — RC3
## Najpierw raport, potem synchronizacja
Build 42.23 wprowadził ModStorage: zapis w katalogu cache moda wg ModID, z awaryjną próbą starego API. RC3 zapisuje raport na starcie, co około 5 minut i natychmiast po wprowadzeniu kodu parowania. Sprawdza ponownym odczytem każdy zapis. Log podaje etap, nie dane graczy. Most Python jest osobnym procesem, NIE jest generowany ani uruchamiany przez Lua.

### Aktualizacja w istniejącym tablecie
1. Wykonaj kopię zapasową moda i świata. Podmień **istniejący** plik `42/media/lua/server/GrayfallPlayerSyncServer.lua` w modzie `LakeIvySheriffTablet`. Nie dodawaj drugiej kopii. Klient RC2 nie wymaga zmian.
2. Zaktualizuj Workshop, zatrzymaj i uruchom serwer. Sprawdź `server-console.txt` pod kątem `[Grayfall Player Sync RC3] ready` i `EXPORT OK`. Na starcie może być 0 rekordów.
3. Na FTP w pierwszej kolejności sprawdź `/server-data/mod_storage/lakeivysherifftablet/Grayfall-PlayerHub-v3.txt`. Dla osobnego moda: `/server-data/mod_storage/grayfallplayersync/Grayfall-PlayerHub-v3.txt`. Awaryjnie stary katalog `/server-data/Lua/Grayfall-PlayerHub-v3.txt`. Rzeczywista ścieżka zależy od konfiguracji cache serwera. 
4. W panelu `https://grayfall.pl/player.html` wygeneruj **nowy** kod parowania. Wpisz go w grze (menu pod PPM na ziemi). Oczekuj komunikatu „Raport RC3 zapisany i odczytany”. Nie wysyłaj kodu w czacie.
5. Pobierz świeży raport przez FTP na własny komputer i w ciągu 10 minut od wygenerowania kodu wybierz go w zakładce właściciela **Administracja Sync > Import raportu z serwera > Wczytaj raport**. To próba połączenia bez Pythona i bez generowania sekretu. Wróć do pulpitu, odśwież. Nie publikuj raportu, zawiera dane graczy i kody. Usuń lokalną kopię po próbie.
6. Jeśli RC3 nie pojawi się w logu, serwer ma inną wersję moda/inną aktywną kopię. Jeśli log zawiera EXPORT FAILED, przekaż wyłącznie wiersze z prefiksem RC3, bez kodów graczy.

### Automatyczne działanie (dopiero po udanym imporcie)
Zastąp istniejący `/server-data/PlayerHub/playerhub_bridge.py` nową wersją. Sam FTP nie uruchamia skryptu. Na hostingu wymagany jest Python 3 i możliwość utrzymania procesu (terminal SSH lub zadanie/usługa); alternatywnie proces nadzorowany na innej prywatnej maszynie z aktualnym dostępem do pliku raportu. Jeżeli FTP pokazuje inny katalog niż faktyczna ścieżka procesu, przekaż ją przez `--report`.

Przykład na Linuksie (terminal serwera, nie konsola Project Zomboid):
```bash
cd /server-data/PlayerHub
python3 playerhub_bridge.py --check
read -r -s -p "Klucz mostu: " GRAYFALL_PLAYERHUB_TOKEN; echo
export GRAYFALL_PLAYERHUB_TOKEN
python3 playerhub_bridge.py --once
python3 playerhub_bridge.py
```
Użyj istniejącego klucza z Administracji Sync lub wygeneruj go raz (wymiana unieważnia stary). Nigdy nie zapisuj go w Workshop, raporcie ani publicznym repo. Po zakończeniu procesu usuń zmienną z powłoki. Wersja RC3 wykrywa raport w standardowych lokalizacjach lub przyjmuje `--report /faktyczna/sciezka/Grayfall-PlayerHub-v3.txt`. Raport jest wysyłany tylko jeśli nowy, poprawny i aktualny; czas pochodzi z gry, nie z mtime FTP.

### Bezpieczeństwo i ograniczenia
- Raport manualny jest przyjmowany tylko od zalogowanego właściciela z potwierdzoną sesją Discord i ochroną origin. Normalna synchronizacja nadal wymaga sekretu mostu. W obu trybach atomowa operacja w Redis kontroluje jednorazowe kody, chronologię raportu, zapis tylko powiązanych kont i duplikaty.
- Nie zmieniaj ModID tabletu ani sejwa. Nie nadpisuj pozostałych modułów. RC3 nie modyfikuje F6, skarbca, ekonomii, najemników, mapy ani frakcji. 
- Odczyty opcjonalnych statystyk mogą być puste, jeśli API danej wersji gry ich nie udostępnia. Brak danych nie jest zerem. Nie odtwarza historii sprzed instalacji. Trwałość ID postaci, śmierć, statystyki B42.23 i zapis w faktycznym cache wymagają testu na serwerze.
- Testy lokalne: `node --test tests/playerhub.test.cjs`, `python3 tests/test_bridge.py`, `python3 tests/lua_harness.py`. Symulacja Lua/Redis nie zastępuje testu na realnym serwerze. 


## Automatyczna synchronizacja chmurowa SFTP (CLOUD1)

Działający mod RC3 nie wymaga aktualizacji. Raport jest odczytywany z
`/server-data/mod_storage/lakeivysherifftablet/Grayfall-PlayerHub-v3.txt`.
Wgrywanie lub utrzymywanie mostka Python na Broccoli ani na komputerze nie jest wymagane.
Raport i hasło nie są przekazywane do harmonogramu zewnętrznego.

1. W FileZilli, mając aktywne połączenie SFTP, sprawdź port oraz zaufany odcisk klucza hosta SHA256 (ikona kłódki). Jeśli nie masz odcisku, potwierdź go u dostawcy. Nie wyłączaj weryfikacji klucza. 
2. W projekcie Vercel obsługującym grayfall.pl, Settings > Environment Variables, dodaj poniższe zmienne tylko dla **Production**. Ustaw je jako Sensitive, gdy to możliwe. Hasło wpisz samodzielnie do Vercel, NIE do czatu, publicznego repo ani harmonogramu.

| Nazwa | Wartość |
|---|---|
| GRAYFALL_SFTP_HOST | adres hosta z FileZilla (bez sftp://) |
| GRAYFALL_SFTP_PORT | port SFTP (domyślnie 22, sprawdź w panelu Broccoli) |
| GRAYFALL_SFTP_USER | użytkownik SFTP |
| GRAYFALL_SFTP_PASSWORD | prywatne hasło SFTP |
| GRAYFALL_SFTP_HOSTKEY | potwierdzony odcisk hosta SHA256:... |
| GRAYFALL_CLOUD_TRIGGER | niezależny losowy sekret 64 znaków hex |

Jeżeli Broccoli udostępnia konto tylko do odczytu, użyj go zamiast konta zarządzającego. Ogranicz jego uprawnienia do niezbędnego katalogu; sam kod używa wyłącznie stat/odczytu i nie uruchamia zdalnych poleceń. W kliencie SFTP wymagamy poprawnego odcisku klucza hosta przed wysłaniem hasła. Jeśli zmieni się klucz hosta, zweryfikuj nowy odcisk z hostingiem przed zmianą konfiguracji. Nie używaj sekretu mostu Python jako sekretu wyzwalacza.

Wygeneruj sekret w lokalnym PowerShell:
```powershell
$bytes = New-Object byte[] 32
$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
$secret = -join ($bytes | ForEach-Object { $_.ToString("x2") })
Set-Clipboard $secret
```
Wklej go w Vercel i później w prywatny nagłówek harmonogramu. Po zakończeniu wyczyść schowek. 

3. W Vercel wykonaj Redeploy aktualnej produkcji, aby wydanie otrzymało zmienne. Zaloguj się do Player Hub jako właściciel, wybierz Administracja Sync > Synchronizacja chmurowa SFTP > Sprawdź połączenie SFTP. W przypadku nieaktualnego raportu poproś o nowy raport z gry. Jeśli konto jest już połączone, nie generuj kolejnego kodu; statystyki pojawią się w kolejnym zapisie.
4. Dopiero po udanym teście skonfiguruj bezpłatny harmonogram na cron-job.org (przy zachowaniu limitów):
   - URL: `https://grayfall.pl/api/team?playerhub=1&action=cloud-sync`
   - Metoda: POST
   - Interwał: co 3 minuty
   - Nagłówek Authorization: `Bearer [wartość GRAYFALL_CLOUD_TRIGGER]`
   - Body: puste, Content-Type nie jest wymagany.
   - Nie włączaj zapisywania odpowiedzi, jeżeli niepotrzebne. Uruchom test i włącz harmonogram.
   - Wyzwalacz nie otrzymuje żadnych danych osobowych, kodów, loginów ani danych SFTP; zwraca jedynie zagregowany stan i liczby zapisów.
   - Sekret harmonogramu jest odrębny od istniejącego mostka Python, który może nadal działać. Każde wyzwolenie chroni autoryzacja, wspólny 45-sekundowy limit i odczyt tylko jednej ścieżki. Idempotencja w Redis nadal obowiązuje.
5. Kontroluj zużycie bezpłatnych limitów Vercel i Upstash. Harmonogram zewnętrzny nie gwarantuje SLA; awaryjny import raportu jest nadal dostępny. Vercel Hobby jest tylko do zastosowań prywatnych/niekomercyjnych. 

Testy: `npm ci`, `node --test tests/*.test.cjs`. Dodatkowy test tworzy lokalny serwer SSH/SFTP, sprawdza poprawny odcisk, odmowę połączenia przy niezgodnym kluczu przed uwierzytelnieniem, rozmiar i ścieżkę raportu. Po wdrożeniu konieczna jest jednorazowa próba rzeczywistego połączenia z chmury do Broccoli.

## CLOUD2 — ciągły harmonogram bez komputera

RC3 i zmienne SFTP w Vercel pozostają bez zmian. Vercel Hobby ma limity
harmonogramów, dlatego CLOUD2 korzysta z istniejącego bezpłatnego zewnętrznego
cron-job.org, a nie z płatnego planu. W Player Hub > Administracja Sync >
Automatyczna synchronizacja 24/7 użyj jednokrotnie klucza API utworzonego
w ustawieniach konta cron-job.org. Nie wysyłaj go w czacie. Grayfall wywołuje
API wyłącznie po HTTPS, tworzy (lub aktualizuje) jedno zadanie o nazwie
Grayfall Player Hub CLOUD2, z metodą POST i interwałem 3 minut. Nie zapisuje
klucza API. Zadanie otrzymuje wyłącznie oddzielny, ograniczony token
wyzwalacza, którego hash jest trzymany w Redis. Po konfiguracji klucz API
można unieważnić w cron-job.org; zapisane zadanie pozostaje aktywne.
Nie trzeba zmieniać hasła SFTP ani ponownie wdrażać moda.
Status aktywny oznacza potwierdzone wywołanie harmonogramu, nie gwarantuje
poprawnego raportu — osobno sprawdź wynik synchronizacji i czas nowego raportu.
Przy awarii harmonogramu podpisane konta połączone lub oczekujące na parowanie
mogą automatycznie uruchomić odczyt tylko gdy ostatnia próba jest odpowiednio
stara (4 lub 2 minuty); wspólny limit połączeń wynosi 2 minuty. Otwarte
profile odświeżają się co 60 sekund (30 sekund podczas parowania). W grze
RC3 eksportuje statystyki nadal co około 5 minut, więc aktualizacja danych
nie jest natychmiastowa. Synchronizacja zachowuje atomową kontrolę duplikatów
i starszych raportów. Kontroluj limity Vercel/Upstash oraz historię zadania
w cron-job.org; w razie awarii wciąż można użyć ręcznego importu.
