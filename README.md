# Powtórka

Aplikacja do nauki w klasie 4. Uczeń może czytać notatki, ćwiczyć z fiszkami, wpisywać odpowiedzi i rozwiązywać zadania matematyczne. Dziennik i kalendarz pomagają rozłożyć naukę przed sprawdzianem.

## Uruchomienie lokalne

- `npm run dev` uruchamia stronę na [localhost:8000](http://127.0.0.1:8000/). Do podglądu wystarczy Python 3 i aktualna przeglądarka.
- Instalacja narzędzi sprawdzających wymaga Node.js 22.13 lub nowszego z obsługiwanej linii LTS. Uruchom `npm ci`, potem `npm run check`, aby sprawdzić JavaScript, JSON, CSS, materiały i testy. `npm run lint:materials -- ścieżka/do/pliku.json` sprawdza osobny plik z materiałami.

## Prywatne materiały i terminy

- **Dla rodzica → Dodaj lekcję** zapisuje notatkę, quiz i zdjęcia w prywatnej bibliotece danej przeglądarki. Aplikacja przyjmuje zdjęcia JPG, PNG i WebP do 5 MB na plik. Pliki tekstowe zgodne z [instrukcją dla AI](MATERIALY-AI.md) można wczytać przez **Importuj pakiet**.
- **Pobierz pakiet lekcji** albo **Pobierz bibliotekę** tworzy plik `*.powtorka.json` z lekcjami i zdjęciami. Ten plik możesz zapisać w oddzielnym **prywatnym repozytorium** i przekazać synowi prywatnie. Syn otwiera aplikację i wybiera **Materiały → Importuj pakiet**. Jeśli ma dostęp do prywatnego repozytorium, może pobrać z niego plik po zalogowaniu do GitHuba.
- **Kalendarz → Dodaj termin** wiąże sprawdzian lub kartkówkę z tagami lekcji. Quiz końcowy jest dostępny od dnia przed terminem. **Pobierz prywatny plan** tworzy pakiet z terminem oraz wymaganymi lekcjami i zdjęciami. Odbiorca importuje go w zakładce **Kalendarz**.
- **Kalendarz → Plany nauki → Nowy plan** pozwala przypisać lekcje i ustawić własny cel z datą lub wybrać sprawdzian albo kartkówkę z kalendarza. **Co na dziś** pokazuje zadania ze wszystkich planów na dany dzień. Aby przenieść plan i powiązany termin na telefon, pobierz prywatny pakiet i wczytaj go przez **Kalendarz → Importuj pakiet planu**.
- Pełny quiz dobiera 6 pytań wyboru i 2 wpisywane, jeśli bank pytań na to pozwala. Po zakończeniu uczeń sam wybiera zapis, powtórzenie quizu lub powrót. Suma punktów uwzględnia najlepszy zapisany wynik z każdego pełnego quizu, a **Wyniki** pokazują wszystkie zapisane próby.
- Wskaźnik opanowania to średnia ostatnich pełnych quizów ze sprawdzonych lekcji oraz liczba sprawdzonych tematów. Osobno są widoczne tematy bez wyniku i rezultat quizu końcowego.
- Wyniki, dziennik i terminy fiszek pozostają w przeglądarce. Wyniki i dziennik można pobrać jako pliki tekstowe. Prywatne pakiety przenoszą materiały, plany nauki i terminy sprawdzianów.

## Pobieranie z prywatnego repozytorium GitHub

1. Załóż oddzielne prywatne repozytorium z materiałami dla każdego dziecka. Umieść w nim plik pobrany z aplikacji, np. `materialy-prywatne.powtorka.json`, albo plik lekcji w formacie opisanym w instrukcji dla AI. Aplikacja czyta plik z domyślnej gałęzi repozytorium.
2. W ustawieniach GitHuba utwórz osobny token **fine-grained personal access token** dla każdego repozytorium. W **Repository access** wybierz **Only select repositories**, wskaż jedno repozytorium i ustaw **Contents → Read-only**. Wybierz właściciela repozytorium jako **Resource owner**.
3. Na telefonie otwórz opublikowaną aplikację przez HTTPS. W **Materiały → Połącz z GitHubem** wpisz adres wybranego repozytorium, ścieżkę pliku i token. Wybierz **Zapisz i pobierz materiały**.
4. Przy kolejnych aktualizacjach zamień plik w prywatnym repozytorium i wybierz **Materiały → Pobierz z GitHuba**. Po pobraniu aplikacja korzysta z lokalnej kopii pakietu. Opcja **Odłącz repozytorium** usuwa z tego urządzenia zapisany token i kopię pobranego pakietu.

Token jest szyfrowany kluczem zapisanym w tej przeglądarce. Aplikacja może go użyć po ponownym otwarciu strony i wysyła go wyłącznie w nagłówku zapytań do `api.github.com`. Pliki lekcji i eksporty zawierają materiały bez tokenu. Dotychczasowy import pliku działa także bez podłączenia repozytorium.

[Tworzenie tokenu GitHub](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens)

## Publikacja aplikacji na GitHub Pages

1. Uruchom `npm run check`, a potem `npm run build:pages -- ścieżka/do/nowego-katalogu`. Wygenerowany katalog zawiera pliki aplikacji i pustą bibliotekę startową.
2. Umieść wygenerowane pliki w katalogu głównym gałęzi `gh-pages` publicznego repozytorium. W **Settings → Pages → Build and deployment → Source** wybierz **Deploy from a branch**, gałąź `gh-pages` i katalog `/ (root)`.
3. Adres aplikacji pojawi się po wdrożeniu w **Settings → Pages**. Lekcje demonstracyjne z `docs/przyklady.json` w gałęzi `main` służą do lokalnego podglądu i testów.

Prywatne repozytorium przechowuje pakiety i zdjęcia. Aplikacja zapisuje pobrane pakiety w przeglądarce odbiorcy.

[Konfiguracja źródła GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

## Możliwe rozszerzenia

Pobieranie z GitHuba i import pliku korzystają z tego samego formatu pakietu. Integracja z Dyskiem Google może dostarczać taki pakiet do istniejącej walidacji.

Przyszły serwer MCP może udostępnić w ChatGPT narzędzie do dodania opracowanej lekcji. ChatGPT przygotuje materiał ze zdjęć i zakresu, a serwer sprawdzi format i zapisze pakiet do prywatnego źródła wskazanego dziecka. Uprawnienie do zapisu będzie należało do serwera MCP. Telefon pobiera lekcje poświadczeniem tylko do odczytu.

[Podłączenie serwera MCP do ChatGPT](https://developers.openai.com/api/docs/guides/custom-mcp-server)

## Metody nauki

Fiszki łączą przypominanie z pamięci z rosnącymi odstępami między poprawnymi powtórkami. Quizy mieszają wybór odpowiedzi z wpisywaniem krótkich odpowiedzi, pokazują wyjaśnienia i pozwalają wrócić do błędów. [Przegląd technik uczenia się APS](https://www.psychologicalscience.org/publications/journals/pspi/learning-techniques.html), [badanie nad formatami pytań Smith i Karpicke](https://pubmed.ncbi.nlm.nih.gov/24059563/).
