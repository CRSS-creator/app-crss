# APP CRSS — obowiązkowa weryfikacja zmian

Te instrukcje dotyczą całego repozytorium i każdego kolejnego zadania, także nowego wątku.
Przed zmianami przeczytaj `docs/TESTING.md` oraz scenariusze danego modułu w `tests/coverage-plan.json`.

## Przed zakończeniem zadania

1. Dla naprawianego błędu dodaj test zachowania: powinien wykrywać błąd przed poprawką i przechodzić po niej. Nie kopiuj logiki produkcyjnej do testu.
2. Uruchom `npm run test:inventory` i pełne `npm test`. Nowe pliki `*.test.cjs` / `*.test.mjs` w `tests/` są wykrywane automatycznie.
3. Uruchom `npm run test:browser` (Playwright z lokalnym fikcyjnym backendem). `npm run check:all` wykonuje komplet: regresje, typy, izolowany build i testy przeglądarkowe. Nie pomijaj testów przeglądarkowych przy zmianie UI, uprawnień, list i zapisywania danych. Uruchom `npm run typecheck`. Przy zmianie kodu aplikacji, zależności, routingu lub konfiguracji uruchom również `npm run build`.
4. Dla SQL testuj końcowy stan po wszystkich istotnych migracjach, nie tylko starą migrację. Sprawdź powtórne wykonanie, historię, uprawnienia i granice okresów. Nie edytuj zastosowanych migracji.
5. Przy zmianach interfejsu wykonaj odpowiednie kroki przeglądarkowe z matrycy. Wynik testów logiki nie zastępuje testu kliknięć, zapisu, odświeżenia i powrotu do widoku.
6. W odpowiedzi podaj wynik i liczbę testów, wynik typów/builda oraz ograniczenia. Brak narzędzi, zależności lub środowiska nie oznacza zaliczenia: napisz dokładnie, czego nie sprawdzono.

## Zasady ochrony regresji

- Nie usuwaj, nie pomijaj i nie osłabiaj testu, żeby uzyskać zielony wynik. Zmiana oczekiwania wymaga uzasadnienia zmianą wymagań lub potwierdzonym zachowaniem funkcji. Błędne atrapy zależności poprawiaj, zachowując sens scenariusza.
- Przy nowej stronie dopisz ją do `tests/coverage-plan.json` z właściwymi testami i kontrolami przeglądarkowymi.
- Testy automatyczne mają używać fikcyjnych danych, atrap usług i izolowanego PGlite. Nie używaj produkcyjnego Supabase, wFirmy, poczty, webhooków ani danych klientów. Pliki `.sql` przeznaczone dla pełnego Supabase uruchamiaj wyłącznie w lokalnym/testowym projekcie.
- Nie zmieniaj wystawionych faktur, zamkniętych okresów i dokumentów historycznych jako efektu ubocznego testu.
- Publikacja na `main` nie jest wdrożeniem na serwer. Nie deklaruj wdrożenia bez jego wykonania i sprawdzenia.

GitHub Actions uruchamia testy dla PR i zmian na `main`. Dla twardej blokady scalania właściciel repozytorium powinien ustawić wymagane kontrole `regression`, `build` i `browser` w regule ochrony `main` (patrz `docs/TESTING.md`).
