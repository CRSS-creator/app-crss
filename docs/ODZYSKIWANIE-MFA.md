# CRSS — awaryjne odzyskanie dostępu do MFA

## Przygotowanie właściciela

- Utrzymuj dostęp administracyjny do projektu Supabase niezależnie od telefonu używanego do logowania do CRSS. Sprawdź sposób odzyskania konta administratora projektu przed wymianą telefonu.
- Zapisz poza aplikacją kontakt do upoważnionej osoby technicznej, która może pomóc w odzyskaniu dostępu do projektu. Nie przekazuj jej swojego hasła, kodu jednorazowego ani kodu QR.
- W przypadku planowanej wymiany telefonu użyj [instrukcji przenoszenia kodów Google Authenticator](https://support.google.com/accounts/answer/1066447?hl=pl). Przed wyczyszczeniem poprzedniego telefonu sprawdź logowanie na nowym urządzeniu w oknie prywatnym. Przeniesienie kodów nie unieważnia starego klucza.

## Utrata lub kradzież telefonu właściciela

1. Zablokuj telefon w systemie zarządzania urządzeniami firmowymi i zabezpiecz skrzynkę służbową oraz konto Google. Zapisz czas utraty i ostatnie znane logowanie.
2. Jeżeli nie masz dostępu do projektu, skorzystaj z procedury odzyskania konta administratora Supabase. Nie wyłączaj MFA dla całej firmy. Zwykła zmiana hasła do CRSS nie usuwa drugiego składnika.
3. Po niezależnym potwierdzeniu tożsamości właściciela administrator projektu sprawdza projekt i identyfikator konta w Supabase Auth. Porównuje identyfikator, adres służbowy oraz rolę z ewidencją firmy. W razie rozbieżności przerywa operację.
4. Administrator kończy sesje zagrożonego konta, unieważnia jego zaufane urządzenia oraz niewykorzystane linki do zmiany hasła. Przy podejrzeniu ujawnienia hasła najpierw zabezpiecza dostęp do poczty i uzgadnia bezpieczną zmianę hasła. Odnotowuje wykonane czynności poza aplikacją.
5. Gdy właściciel jest gotowy do ponownego logowania, administrator za pomocą [narzędzi administracyjnych Supabase Auth](https://supabase.com/docs/reference/javascript/auth-admin-deletefactor) usuwa wyłącznie powiązanie TOTP utraconego urządzenia ze sprawdzonego konta. Nie usuwa użytkownika, nie zmienia ról i nie udostępnia klucza serwerowego. Ta operacja odbywa się poza panelem CRSS.
6. Właściciel niezwłocznie loguje się na zaufanym komputerze, skanuje nowy kod QR telefonem służbowym i wpisuje kod z Google Authenticator. W osobnym oknie prywatnym sprawdza ponowne logowanie z nowym kodem. Administrator weryfikuje aktywne sesje i zapisuje wynik w rejestrze incydentów. Nie zapisuje kodów ani kluczy.

## Utrata telefonu pracownika

1. Potwierdź tożsamość osobiście lub niezależnym, wcześniej ustalonym kanałem. Przy podejrzeniu przejęcia konta zabezpiecz je przed rozpoczęciem resetu. Poczekaj, aż pracownik będzie gotowy do natychmiastowej konfiguracji nowego telefonu.
2. Jako właściciel otwórz **Ustawienia → Użytkownicy**. Porównaj imię, nazwisko i adres służbowy. W wierszu właściwego konta wybierz **Zresetuj MFA**.
3. Potwierdź reset własnym świeżym kodem Google Authenticator. Jeśli użyto go przed chwilą do logowania, poczekaj na następny. W razie przerwania połączenia odśwież listę i sprawdź historię przed ponowieniem.
4. Reset kończy sesje, usuwa wszystkie powiązania TOTP pracownika i dzienne potwierdzenia urządzeń oraz unieważnia dotychczasowe linki do zmiany hasła. Hasło pozostaje bez zmian. Pracownik loguje się i konfiguruje nowy telefon.
5. Odśwież listę i potwierdź status **Aktywne**. Data „Dodano” dotyczy rejestracji powiązania. Panel prezentuje 20 ostatnich udanych resetów. Pełny rejestr w bazie przechowuje identyfikatory kont i operacji oraz czas, bez kodów TOTP.
