# Grayfall Business Center • Program Ambasadorów 2.0

## Uruchomienie

1. Użyj podglądu gałęzi na Vercel. Ustaw istniejące zmienne logowania Discord, SESSION_SECRET, UPSTASH_REDIS_REST_URL i UPSTASH_REDIS_REST_TOKEN. Zarejestruj dokładny adres callback podglądu w Discordzie (/api/auth/callback). Zalecana osobna baza testowa. Panel używa prefiksu gf:preview:hub:1: dla podglądu Vercel i gf:hub:1: poza nim. Nie publikuj plików z sekretami.
2. Zaloguj się na stronie przez Panel Gracza. Przejdź do /grayfall-hub.html. Uprawnienia właściciela wynikają z dotychczasowej roli owner w lib/admin.js i ważnej sesji Discord. Zwykła rola admin nie daje wglądu w stawki. Po zmianie ról zaloguj się ponownie. Przed produkcją sprawdź wygasanie sesji i odbieranie uprawnień.
3. Właściciel dodaje kampanię z ID Discord osoby uprawnionej do raportu. Sprawdź ID przed zapisem. Nie da się go później zmienić w tym wpisie. Osobna kampania dla każdego kontraktu. Odbiorca loguje się przez ten sam Panel Gracza. Banery i awatary to adresy HTTPS, najlepiej z własnego magazynu mediów. Obraz wczytuje się bezpośrednio u odwiedzających. Wstrzymanie zachowuje historię. Usunięcie usuwa wpis, lecz nie archiwalne liczniki w Redis.
4. W zakładce Ambasadorzy dodaj zweryfikowaną osobę. Właściciel ręcznie sprawdza prawo do kanału, konto w grze i Discord. Wprowadź login Twitch bez @ lub ID kanału YouTube (UC i kolejne 22 znaki). Ambasador po zalogowaniu może edytować bio, grafikę, harmonogram i ID transmisji YouTube. Identyfikator gracza musi dokładnie odpowiadać danym integracji.
5. Zlecenia łączą aktywną kampanię z widocznym ambasadorem. Twórca przyjmuje ofertę i przesyła link. Właściciel zatwierdza materiał albo odsyła do poprawy. Ręczne rozliczenie nie wykonuje płatności. Raporty zapisuje się przez drukowanie do PDF. Limit 50 kampanii, 50 twórców i 300 zleceń.
6. Sekcja na stronie głównej i /grayfall-hub.html#public pokazują tylko aktywne reklamy i publicznych twórców. Aktualizacja co minutę. Obsługa API korzysta z istniejącej funkcji /api/team?hub=1. Bez tego parametru działa dotychczasowa lista ekipy.

## LIVE i Discord

Na Vercel ustaw GF_BRIDGE_TOKEN (losowy sekret minimum 32 znaki), GF_TWITCH_ID oraz GF_TWITCH_SECRET (aplikacja Twitch), GF_YOUTUBE_KEY (YouTube Data API v3) i ewentualnie GF_DISCORD_WEBHOOK dla powiadomień. Do prób użyj prywatnego kanału testowego. Brak webhooka wyłącza wiadomości. Brak kluczy danej platformy wyłącza jej transmisje. Nie przesyłaj kluczy w wiadomościach. Sprawdź dostępne limity zapytań.

Po stronie serwera gry uruchom grayfall-bridge.mjs jako oddzielny proces Node 22, poza katalogiem publicznym. Przekaż zmienne GF_ORIGIN (pełny adres HTTPS wdrożenia bez ścieżki) i identyczny GF_BRIDGE_TOKEN. Wybierz jeden sposób dostarczania obecności.

- GF_ROSTER jako ścieżka do aktualizowanego co 30–60 sekund pliku JSON, np. ["76561198000000000","76561198000000001"]. To musi być autorytatywna lista bieżących graczy z zaufanej integracji serwera. Najlepiej użyć stałych ID. Most nie generuje pliku. Zapisuj go atomowo. Po 85 sekundach bez aktualizacji plik jest odrzucany.
- Gdy GF_ROSTER jest puste, na maszynie z lokalnym serwerem gry zainstaluj w katalogu mostu npm install rcon-client@4 i ustaw GF_LOCAL_PORT oraz GF_LOCAL_PASSWORD do lokalnego RCON na 127.0.0.1. Skrypt wyłącznie czyta players. Wymaga odpowiedzi Players connected (2): i oddzielnych wierszy -nick. Przy innym formacie użyj pliku JSON. W trybie nicków wpisuj dokładny login konta gracza, nie imię postaci. Nie używaj nicków, jeśli gracze mogą je dowolnie zmieniać. Nie wystawiaj RCON publicznie.

Najpierw wykonaj node grayfall-bridge.mjs --once. Sprawdź liczbę graczy i wynik HTTP 200. Potem node grayfall-bridge.mjs pod nadzorem menedżera procesów. Jeden proces na środowisko. Można zamiast niego wysyłać bezpośrednio co 60 sekund POST /api/team?hub=1 z Authorization: Bearer <GF_BRIDGE_TOKEN>, Content-Type: application/json i {"action":"sync","players":["ID1","ID2"]}. Nie wysyłaj tego z przeglądarki. Dane listy służą do porównania, nie są zwracane w publicznym API.

Twitch wymaga kategorii Project Zomboid i tagu #Grayfall lub [Grayfall] w tytule. YouTube wymaga publicznego live na przypisanym kanale, nazwy Project Zomboid i tagu w tytule oraz ID bieżącego filmu wpisanego przez twórcę lub wykrytego przez Discord. Odtwarzanie zależy od zgody kanału na osadzanie. Zmiana gry lub brak potwierdzenia przez API przy synchronizacji ukrywa kartę LIVE. Brak gracza na pobranej liście ukrywa LIVE przy synchronizacji. Gdy cały proces synchronizacji przestaje działać, potwierdzenie wygasa po 5 minutach plus czas odświeżenia strony. Samo dopasowanie identyfikatorów nie analizuje obrazu streamu. W razie pomyłki właściciel może ukryć twórcę. Discord wysyła pojedyncze ogłoszenie o starcie z blokadą 15 minut, nie edytuje go po zakończeniu.

## Testy i ograniczenia

W katalogu głównym, po instalacji Python z pakietem fakeredis[lua], uruchom node --test hub.test.cjs. Test izoluje zewnętrzne API i bazę. Przed scaleniem wykonaj próbę na prawdziwym streamie z własnym kontem, restart serwera, test odebrania roli i próbę konta sponsora. Wersja demonstracyjna działa oddzielnie i nie zasila produkcji.

Odsłona to minimum połowa karty przez sekundę. Kliknięcia i odsłony są ograniczane osobno przez 30 minut według pseudonimu z IP i przeglądarki z dzienną rotacją. Prosty filtr botów. To dane orientacyjne, nie audyt ani liczba unikalnych osób. Kwoty to umowne stawki miesięczne. Przed publikacją uzgodnij zakres pomiarów, retencję danych, oznaczenia reklam, zgody na publikację i zasady osadzania zewnętrznych usług. Zapewnij kopię bazy. Wycofanie zmian polega na powrocie do poprzedniego wdrożenia i zatrzymaniu mostu. Nie kasuje to danych w Upstash.

## Zaproszenia i uprawnienia

1. Właściciel otwiera https://grayfall.pl/grayfall-hub.html#people i wybiera „Zaproś po ID”. To zaproszenie w panelu. Wyślij twórcy powyższy link samodzielnie. Panel nie wysyła prywatnych wiadomości i nie nadaje ról na Discordzie.
2. Twórca loguje się przez Discord w Panelu Gracza, otwiera link i uzupełnia profil. Właściciel widzi zgłoszenie w sekcji „Do zatwierdzenia”. Potwierdź właściciela kanału i identyfikator z serwera, uzgodnij publikację statystyk, a następnie kliknij „Sprawdź profil” i „Zatwierdź i opublikuj”. Własny profil dodaj ręcznie.
3. Progi miesięczne Bronze, Silver, Gold i Diamond domyślnie wynoszą 5, 15, 30 i 50 godzin. Zmiana progów działa od razu. Official Partner ustawiasz w profilu. Ranking publiczny pomija ukryte i niepotwierdzone profile. Zliczamy przerwy między kolejnymi potwierdzeniami tego samego LIVE do 90 sekund. Po zaniku potwierdzenia zaczyna się nowa sesja. Średnia i rekord dotyczą dostępnych próbek w danym miesiącu od aktualizacji. Łączny czas zawiera zachowane minuty bieżącego profilu i kolejne pomiary. Historycznych wyników utraconych przed aktualizacją nie odtwarzamy.
4. Diagnostyka zakładki Ambasadorzy pokazuje obecność kluczy, bez sprawdzania ich ważności. Po zmianie zmiennych na Vercel ponownie wdróż aplikację.

## Opcjonalny odczyt aktywności Discord

Na prywatnym hoście procesu grayfall-bridge.mjs użyj Node 24 i zainstaluj npm install discord.js@14 obok zależności RCON. Włącz Presence Intent dla bota należącego do serwera i ustaw GF_DISCORD_BOT_TOKEN oraz GF_GUILD_ID tylko w środowisku procesu. Zrestartuj proces. Nie dodawaj sekretów do repozytorium. Pierwsza synchronizacja pobiera ID zatwierdzonych ambasadorów, kolejna przekazuje tylko ich wskazówki o streamowaniu. Bez bota nadal działa Twitch i ręczne podanie linku YouTube. Discord może nie pokazać aktywności. Nie publikujemy udostępniania ekranu z kanałów głosowych. Zawsze sprawdzamy kanał w API platformy. Przy wielu kanałach YouTube limit jednej partii wynosi 50 filmów, więc usuń stare ręczne ID po transmisji.
