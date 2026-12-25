# GRAYFALL PLAYER HUB • RC1

## Zawartość

- `/player.html` — centrum gracza; `/player.html?demo=1` — jawny, odizolowany podgląd przykładowych danych, bez komunikacji z API.
- Sesja Discord, jednorazowe kody ważne 10 minut, odczyt danych ograniczony do właściciela konta. Publiczny ranking jest domyślnie wyłączony i pokazuje jedynie imię postaci, eliminacje i przetrwanie.
- `/api/team?playerhub=1` — istniejąca funkcja Vercel z dodatkową, izolowaną trasą. Nie dodaje kolejnej funkcji serverless.
- Baza korzysta z istniejących zmiennych Upstash i odrębnego prefiksu `gf:player:1:`; podgląd Vercela używa `gf:preview:player:1:`.
- OAuth Discord korzysta z istniejących zmiennych i dodatkowej weryfikacji state w podpisanym ciasteczku. Stare sesje wymagają odświeżenia logowania przed wykonywaniem operacji zapisu w Player Hub.
- `playerhub/mod/GrayfallPlayerSync` — mod B42 MP z serwerowym raportem.
- `playerhub/bridge/playerhub_bridge.py` — prywatny proces Python 3, bez bibliotek zewnętrznych. Raport odczytuje co 20 sekund; wysyła tylko jego nowe wersje. Sekret nie znajduje się w modzie ani w repozytorium.

## Instalacja (po przejściu prób lokalnych)

1. Zrób kopię świata i skonfiguruj mod **GrayfallPlayerSync** na kopii/testowym serwerze B42. Wypakuj folder mod do katalogu modów lub przygotuj pozycję Workshop (oryginalny mod nie ma jeszcze opublikowanego WorkshopID).
2. Włącz mod na serwerze i po stronie klientów tak jak inne mody. Po restarcie sprawdź log `[Grayfall Player Sync] RC1 ready`. Plik **Grayfall-PlayerHub-v1.tsv** ma powstawać w katalogu **Zomboid/Lua** konta uruchamiającego serwer, podobnie jak raport F6. Po wejściu gracza pierwszy okresowy snapshot powstanie podczas kolejnego cyklu, maks. ok. 5 minut (lub od razu przy próbie parowania). Nie kopiuj tego prywatnego raportu do Workshop/publicznego WWW.
3. Zaloguj się do `https://grayfall.pl/player.html` jako właściciel. W zakładce Administracja Sync potwierdź konto Discord, jeśli sesja jest starsza, a następnie wygeneruj klucz. Skopiuj go do schowka, nie przesyłaj w czacie. Kolejny klucz unieważni poprzedni.
4. Na maszynie serwera uruchom most Python z kluczem w zmiennej środowiskowej. Przykład PowerShell (wprowadzenie sekretu jest maskowane):

```powershell
$secret = Read-Host "Klucz Player Hub" -AsSecureString
$ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
try { $env:GRAYFALL_PLAYERHUB_TOKEN = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) }
finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
python .\playerhub_bridge.py --report "C:\Users\KONTO_SERWERA\Zomboid\Lua\Grayfall-PlayerHub-v1.tsv" --once
python .\playerhub_bridge.py --report "C:\Users\KONTO_SERWERA\Zomboid\Lua\Grayfall-PlayerHub-v1.tsv"
```

Zastąp ścieżkę rzeczywistą. Po udanej próbie zostaw proces włączony pod kontrolą administratora. Po jego zamknięciu usuń zmienną środowiskową z bieżącej powłoki (`Remove-Item Env:GRAYFALL_PLAYERHUB_TOKEN`). Domyślny adres to grayfall.pl; w osobnym środowisku testowym użyj `--origin https://ADRES-PODGLADU`, wyłącznie gdy ma osobną konfigurację Discord/Redis i własny klucz.

5. Gracz w Player Hub wybiera Połączenie konta i generuje kod, w grze kliknięciem prawym przyciskiem myszy na ziemię otwiera **Grayfall Player Hub - polacz konto**, wpisuje kod. Odświeża stronę po wysłaniu raportu. Kod jest jednorazowy. Nigdy nie zapisujemy niepowiązanych postaci w bazie.

## Ograniczenia i testy

- RC1: statystyki odczytywane okresowo przez serwer Lua, nie z dowolnych danych klienta; niedostępne odczyty są puste, nie liczone jako 0. Dane są stanem ostatniego raportu, nie transmisją na żywo. Nazwa konta gry jest podstawą powiązania w ramach jednego serwera: jej zmiana lub transfer konta wymagają ręcznej weryfikacji administratora. Nie udostępniaj loginu gry innym.
- Czas przetrwania to godziny świata gry, nie rzeczywisty czas online. Osiągnięcia wylicza się z maksymalnie 20 zapisanych postaci, a nie odrębnego stałego systemu odznaczeń. Nie odtwarza zgonów sprzed instalacji. Death event i trwałe ID postaci (modData) wymagają rzeczywistej próby B42 MP, w tym ponownego połączenia, restartu i śmierci. Przy niedostępnym evencie śmierci w B42 nie ma gwarancji zapisania zgonu. Nie ma jeszcze pełnej historii offline ani integracji członkostwa F6. Rejestr frakcji jest linkiem do istniejącej podstrony.
- Nie wykrywamy automatycznie IP, ekwipunku, koordynatów, wiadomości, danych medycznych czy prywatnych danych Discord. Wyłącznie dane postaci wymienione w panelu. Surowe nazwy kont gry nie trafiają do profili; mapowanie jest skrótem nazwy. Zgłoszenie unlink/reset i odtworzenie historycznego profilu wymagają przyszłego uzgodnionego narzędzia administracyjnego.
- Maks. 200 rekordów/raport, okresowy zapis co około 5 minut i na żądanie parowania. Most nie wysyła duplikatów, API odrzuca stare lub źle sformatowane raporty. Budżet Upstash zależy od liczby aktywnych połączeń i innych modułów. Kontroluj limity w panelu dostawcy.
- Testy: `node --test tests/playerhub.test.cjs`; `python3 tests/test_bridge.py`; `python3 tests/lua_harness.py` (Linux z liblua5.4; symulowane API gry i komendy Redis, nie prawdziwy serwer). Przed rozpoczęciem właściwego sezonu wymagane testy na rzeczywistym serwerze i w Redis podglądu/produkcji.
- Cofnięcie wdrożenia nie usuwa danych w Redis; zatrzymaj most przed zmianą wersji. Wycofuj cały commit/PR, nie nadpisuj kodowania strony.

