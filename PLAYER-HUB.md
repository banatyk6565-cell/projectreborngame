# GRAYFALL PLAYER HUB — RC3
## Najpierw raport, potem synchronizacja
Build 42.23 wprowadził ModStorage: zapis w katalogu cache moda wg ModID, z awaryjną próbą starego API. RC3 zapisuje raport na starcie, co około 5 minut i natychmiast po wprowadzeniu kodu parowania. Sprawdza ponownym odczytem każdy zapis. Log podaje etap, nie dane graczy. Most Python jest osobnym procesem, NIE jest generowany ani uruchamiany przez Lua.

### Aktualizacja w istniejącym tablecie
1. Wykonaj kopię zapasową moda i świata. Podmień **istniejący** plik `42/media/lua/server/GrayfallPlayerSyncServer.lua` w modzie `LakeIvySheriffTablet`. Nie dodawaj drugiej kopii. Klient RC2 nie wymaga zmian.
2. Zaktualizuj Workshop, zatrzymaj i uruchom serwer. Sprawdź `server-console.txt` pod kątem `[Grayfall Player Sync RC3] ready` i `EXPORT OK`. Na starcie może być 0 rekordów.
3. Na FTP w pierwszej kolejności sprawdź `/server-data/mod_storage/LakeIvySheriffTablet/Grayfall-PlayerHub-v3.txt`. Dla osobnego moda: `/server-data/mod_storage/GrayfallPlayerSync/Grayfall-PlayerHub-v3.txt`. Awaryjnie stary katalog `/server-data/Lua/Grayfall-PlayerHub-v3.txt`. Rzeczywista ścieżka zależy od konfiguracji cache serwera. 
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
