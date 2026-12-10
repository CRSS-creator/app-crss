# Testy regresyjne APP CRSS

## Uruchamianie po każdej zmianie

Wymagany Node.js 24 i zależności zgodne z `package-lock.json`:

```sh
npm ci
npx playwright install chromium
npm run check:all
```

`npm run check` sprawdza matrycę stron, uruchamia wszystkie testy i sprawdza TypeScript. `npm test` uruchamia sam pełny zestaw, `npm run test:regression` dodaje kontrolę matrycy. Nie trzeba dodawać nowych plików do skryptu: runner wykrywa wszystkie `tests/**/*.test.cjs` i `tests/**/*.test.mjs`. Brak testów lub błąd procesu oznacza błąd całego polecenia. Nie ma trybu „pomiń błędy”.

Raport czytelny dla człowieka trafia na konsolę, raport JUnit do `test-results/regression.xml`. Testy wykonują się z maksymalnie dwoma plikami równocześnie, żeby bazy PGlite nie wyczerpały pamięci. Strefa czasowa: `Europe/Warsaw`; scenariusze zależne od konkretnej daty powinny dodatkowo ustawiać własny zegar.

## Co jest sprawdzane

Dokładna matryca jest w [`tests/coverage-plan.json`](../tests/coverage-plan.json). Obejmuje wszystkie strony aplikacji i rozróżnia automatyczne testy od wymagających przeglądarki lub środowiska testowego. `npm run test:inventory` wykrywa nową stronę, której nie uwzględniono w matrycy, oraz brakujące pliki testowe. Przypisanie pliku do modułu **nie oznacza 100% pokrycia tego modułu**.

| Obszar | Automatyczne scenariusze |
| --- | --- |
| Logowanie, role, widoczność | Poprawne/błędne logowanie, wymuszona zmiana hasła, reset, macierz ról, aktywność konta, odmowy API i brak renderowania chronionej treści |
| Klienci i onboarding | Statusy aktywny/onboarding, opiekunowie, alternatywne zapytanie dla starszego schematu, dane umowy i kompletność onboardingu |
| Rozliczenia i faktury | Progi i bufor na granicach, pojedynczy abonament, z góry/z dołu, brak podwójnej dopłaty, zamknięta historia, opis dokumentów, idempotencja, kadry za właściwy miesiąc |
| wFirma | Powiązanie konkretnego dokumentu, niejednoznaczność i zajęte identyfikatory, odczyt wybranych faktur, płatności, aktualizacja PDF, numer rachunku, obsługa błędów |
| Zadania i czas | Edycja pojedynczego zapisu, korekty, konflikt edycji, roczny okres kosztu, rozdzielenie rzeczywistej daty pracy i okresu księgowego |
| Kadry i A1 | Zapis/historia A1, klienci bez anonimowych wierszy, dane archiwalne, kwalifikacja do wakacji składkowych, daty ZUS i status studenta |
| CRM i CSO | MRR także ze starszych miesięcy, zmiany statusów i wartości, usuwanie z obsługą błędów, osobne platformy, trwałe usunięcie propozycji i zachowanie notatek |
| CFO i budżet | Koszty i przychody, roczne rozliczenia kosztów, cashflow, terminy zapłaty, pensje/podatki, raty i cele, brak podwójnego prognozowania, stronicowanie i błędy odczytu |
| AML, RODO, dokumenty | Walidacja wielu beneficjentów, publiczne dane startowe, generowanie PDF, częściowe zmiany umów, ochrona podpisanych plików, nazwy pobierania i błąd zapisu materiału |
| Limity, zamykanie roku, powiadomienia | Ręczne dodawanie do rejestru, trwałość checklist per klient/rok, wybrane ograniczenia opiekunów, liczniki i stronicowanie powiadomień |

W testach bazowych PGlite tworzy izolowaną bazę PostgreSQL w pamięci, wykonuje migracje i usuwa ją po scenariuszu. Nie łączy się z Supabase. Ważny przykład: `document-buffer-billing.test.cjs` stosuje również późniejsze poprawki funkcji faktur; sprawdzenie wyłącznie pierwszej migracji abonamentów nie chroniłoby aktualnej aplikacji.

## Bezpieczeństwo i ograniczenia

Runner blokuje rzeczywiste połączenia HTTP/TCP w procesach testowych. Usługi zewnętrzne muszą być atrapami. Nie wpisuj do testów prawdziwych tokenów, adresów klientów, haseł, `.env.local` ani klucza `service_role`. Raporty mogą zawierać dane fikstur, dlatego fikstury muszą być anonimowe.

Te testy nie zastępują:

- testów pełnych przepływów w przeglądarce: wygląd, kalendarze, otwieranie/zamykanie szczegółów, przeciąganie kart, wysyłka pliku, ponowne logowanie;
- sprawdzenia RLS i Supabase Auth/Storage w prawdziwym lokalnym albo oddzielnym testowym Supabase; PGlite sprawdza tylko te polityki i role, które przygotowano w konkretnej fiksturze;
- integracji z testową firmą wFirmy, GUS/CRBR i kontrolowaną skrzynką mailową;
- pełnej odbudowy produkcyjnego schematu ze wszystkich historycznych migracji. Część starszych testów dotyczy określonej migracji, a nie całej historii bazy.

Pliki `tests/*.sql` są dodatkowymi scenariuszami dla przygotowanej bazy testowej i **nie są automatycznie uruchamiane przez `npm test`**. Dotyczy to m.in. dostępu do plików, uprawnień do czasu pracy, powiadomień i wybranych rozliczeń. Nie wolno uruchamiać ich w produkcji. Kolejny etap rozbudowy: odtwarzalny, anonimowy schemat lokalnego Supabase, osobny etap RLS w CI oraz rozszerzenie istniejącego Playwright o rzeczywiste konta i bazę na takim środowisku. Bez tego nie należy twierdzić, że przetestowano wszystkie uprawnienia bazy i każdy przycisk.

Po zmianie UI wykonaj kroki `manual` danego modułu z matrycy. Dla każdej operacji zapisu sprawdź: wykonanie → odświeżenie → ponowne otwarcie → inne konto z dozwoloną rolą. Dla usuwania: anulowanie → potwierdzenie → odświeżenie. Dla historii: klient aktywny, onboarding i były klient. Weryfikuj dane początkowe i końcowe, nie tylko brak błędu na ekranie.

## Nowe wątki i nowe funkcje

Główny `AGENTS.md` nakazuje każdemu agentowi pracującemu w tym repozytorium przeczytać tę instrukcję, dopisać regresję i uruchomić cały zestaw. Instrukcja działa wtedy, gdy kolejny wątek korzysta z tego repozytorium i odczytuje jego instrukcje — sama wiadomość w innym projekcie nie uruchamia testów. Niezależnym zabezpieczeniem jest GitHub Actions.

Każdy naprawiony błąd powinien mieć test wykrywający go przed poprawką. Testuj oczekiwany wynik i dane pozostające bez zmian. Dla finansów uwzględnij zero, granicę limitu, limit+5, limit+6, opłaconą fakturę, szkic, zamknięty okres, powtórne wywołanie, model z góry/z dołu oraz korektę. Dla zapisu uwzględnij błąd sieci i brak uprawnień. Dla czasu — granicę miesiąca i stycznia oraz strefę Europe/Warsaw.

Nie wyłączaj starego testu, żeby przepchnąć zmianę. Jeżeli wymaganie się zmieniło, opisz powód aktualizacji scenariusza. Atrapy muszą odpowiadać aktualnemu interfejsowi zależności; brak `.in()` w atrapie Supabase nie dowodzi błędu aplikacji.

## Automatyzacja w GitHubie

Workflow `.github/workflows/regression.yml` uruchamia się dla PR, push na `main` i ręcznie (`Actions → Regression checks → Run workflow`). Ma dwa niezależne zadania:

1. `regression`: instalacja z lockfile, kontrola matrycy, pełny zestaw i raport JUnit jako artefakt `regression-results` zachowany przez 14 dni.
2. `build`: instalacja, TypeScript i produkcyjny build Next.js z fikcyjną konfiguracją publicznego Supabase. Nie wymaga sekretów produkcyjnych.

Sam workflow sygnalizuje błąd; **nie blokuje bezpośredniego push na `main` ani wdrożenia**. Żeby wymuszać przechodzenie kontroli przed scaleniem, w ustawieniach GitHuba ustaw regułę dla `main`: wymagany pull request i wymagane kontrole `regression` oraz `build`, a także brak pomijania reguły przez zwykły proces zmian. Wybierz te kontrole po pierwszym uruchomieniu workflow. Automatyczny deploy powinien następować dopiero po ich sukcesie. Zmiana ochrony gałęzi i procesu wdrożenia jest osobną czynnością administracyjną; ten zestaw jej nie włącza.

Przy braku sieci lub zależności raportuj ograniczenie osobno. Wynik testów na zainstalowanych zależnościach nie jest potwierdzeniem świeżego `npm ci`; TypeScript nie jest potwierdzeniem udanego builda; zielony test z atrapami nie jest testem produkcyjnej integracji.


## Testy w prawdziwej przeglądarce (Playwright)

Playwright jest przypięty do wersji 1.65.2. Instalacja przeglądarki jest jednorazowa:

```sh
npm ci
npx playwright install chromium
npm run check:all
```

Na Linuxie może być potrzebne `npx playwright install --with-deps chromium`. Samo `npm run test:browser` buduje aplikację z fikcyjną konfiguracją i uruchamia testy Chromium. `npm run test:browser:ui` otwiera tryb interaktywny. Nie podawaj adresu produkcyjnej aplikacji ani prawdziwych danych logowania.

Testy uruchamiają pełny interfejs Next.js pod `http://127.0.0.1:3210` i lokalną atrapę Supabase pod `http://127.0.0.1:54329`. Oba porty muszą być wolne; istniejący serwer nie jest przejmowany. Budowa z danymi testowymi trafia do osobnego `.next-e2e`, więc nie nadpisuje deployowalnego `.next`. Konfiguracja normalnej aplikacji pozostaje bez zmian. Nie wdrażaj artefaktu `.next-e2e`.

Każdy scenariusz resetuje fikcyjne dane, ma własny kontekst przeglądarki, a scenariusze wykonują się pojedynczo. Zapis i odświeżenie czytają stan lokalnego backendu; nie jest to wyłącznie statyczny zrzut ekranu. Połączenia przeglądarki poza te dwa adresy są blokowane i powodują błąd testu. Wywołania aplikacyjnych endpointów wysyłkowych są blokowane; serwer Next ma dodatkową blokadę połączeń wychodzących poza loopback. Backend testowy nie ma połączenia z produkcyjną bazą, pocztą ani wFirmą.

Pliki w `e2e/*.spec.ts` obejmują: nieudaną i udaną autoryzację, odmowę dostępu do CFO, sesję po odświeżeniu, tworzenie/edycję MRR, listę aktywnych klientów, A1 z opiekunem i archiwalnym klientem, pozostawanie szczegółów po wyjściu myszą, kategorie materiałów, wyszukiwanie, nazwę pobrania, dodanie pliku, błąd ładowania i ponowienie, a także anulowanie/potwierdzenie usunięcia tematu po odświeżeniu.

To rzeczywiste testy interfejsu z atrapą API. **Nie potwierdzają rzeczywistych polityk RLS, działania serwera Supabase ani integracji z wFirmą/pocztą.** Pozostałe kroki `manual` z matrycy nadal obowiązują dla nieobjętych scenariuszy. Pola `browserTests` w matrycy wskazują faktyczne pliki Playwright.

Workflow `Browser regression` działa dla PR i zmian na `main`. Instaluje Chromium, uruchamia pełny `npm run check` i testy przeglądarkowe. Przy błędzie zapisuje zrzut ekranu, nagranie oraz ślad Playwright. Raport HTML i JUnit są artefaktem `browser-regression-results` przez 7 dni. W regule ochrony `main` dodaj też wymaganą kontrolę `browser`. Nie wymaga to płatnej usługi ani sekretów produkcyjnych.
