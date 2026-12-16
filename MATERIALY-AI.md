# Instrukcja dla AI przygotowującego materiały

Skopiuj poniższe polecenie do rozmowy z AI i dołącz zakres podany przez nauczyciela. Format pliku możesz sprawdzić w [lekcjach demonstracyjnych](docs/przyklady.json).

> Przygotuj materiał do aplikacji Powtórka dla dziecka w klasie 4. Opieraj się na przekazanym zakresie i używaj prostego języka polskiego. Podziel zakres na krótkie lekcje z przykładami. Dodaj do każdej lekcji 2–5 fiszek i pełny zestaw quizowy z 6 pytaniami wyboru oraz 2 pytaniami z wpisywaniem odpowiedzi. Do każdego pytania dodaj wyjaśnienie. W matematyce dodaj zadania do samodzielnego obliczenia oraz, jeśli pasuje, opis generatora. Unikaj pytań o niejednoznacznej odpowiedzi. Jeśli w zakresie brakuje informacji potrzebnej do przygotowania lekcji, wskaż brak i poproś o uzupełnienie przed tworzeniem pliku.
>
> Zwróć sam poprawny JSON z `"version": 2` oraz tablicą `"lessons"`. Używaj tylko pól opisanych poniżej. Bez bloków Markdown, HTML, linków i tekstu zastępczego. Nie wpisuj imienia ucznia, szkoły ani wyników. Sprawdź każde wyjaśnienie i klucz odpowiedzi. Nie wymyślaj źródeł. Przy aktualizacji zachowaj identyfikator lekcji i niezmienionych fiszek oraz zwiększ `updatedAt`.

## Pola lekcji

| Pole | Format |
| --- | --- |
| `id` | Unikalna mała nazwa ASCII, np. `matematyka-obwod`. Maks. 81 znaków. |
| `updatedAt` | Znacznik czasu w milisekundach, zwiększany przy aktualizacji. Dla nowej lekcji można pominąć. |
| `subject`, `unit`, `title`, `summary` | Przedmiot, dział, tytuł i krótki opis. Maks. odpowiednio 45, 65, 90 i 180 znaków. |
| `body`, `task` | Notatka z akapitami rozdzielonymi pustym wierszem (do 9000 znaków) i opcjonalne zadanie do samodzielnego wyjaśnienia (do 600 znaków). |
| `diagram` | Opcjonalny schemat z polem `root` (do 80 znaków) i 2–6 elementami `branches`. Każda gałąź zawiera `title` (do 60 znaków), `description` (do 200 znaków) i 1–4 przykłady w `examples` (do 60 znaków każdy). |
| `tags` | Lista do 12 krótkich tematów (do 35 znaków każdy), np. `["obwód", "prostokąty"]`. Użyj tych samych nazw w lekcjach o tym samym temacie. |
| `cards` | Do 20 obiektów `{"id":"obwod","front":"Co mierzy obwód?","back":"Łączną długość boków figury."}`. Przód do 250, tył do 450 znaków. |
| `questions` | Od 1 do 20 unikalnych pytań. `prompt` do 300, `explanation` do 500 znaków. |
| `generators` | Opcjonalnie do 5 przepisów na osobne zestawy matematyczne. |

### Pytania

```json
[
  {
    "type": "choice",
    "prompt": "Ile boków ma prostokąt?",
    "options": ["3", "4", "5"],
    "answer": 1,
    "explanation": "Prostokąt ma cztery boki i cztery kąty proste."
  },
  {
    "type": "text",
    "prompt": "Jak nazywa się suma długości boków wielokąta?",
    "answers": ["obwód", "obwód wielokąta", "obwód figury"],
    "explanation": "Obwód otrzymasz, dodając długości wszystkich boków."
  },
  {
    "type": "number",
    "prompt": "Oblicz obwód prostokąta o bokach 3 cm i 5 cm. Wpisz wynik bez jednostki.",
    "answers": ["16"],
    "explanation": "Dodaj długości czterech boków. 3 + 5 + 3 + 5 = 16 cm."
  }
]
```

W pytaniu `choice` podaj 2–4 różne odpowiedzi. Indeks `answer` liczy się od zera. W `text` podaj 1–8 krótkich wariantów po maks. 180 znaków. Wielkość liter, dodatkowe spacje i końcowa kropka nie wpływają na wynik. Polskie znaki i znaczenie odpowiedzi mają znaczenie, więc dopisz poprawne warianty. W `number` podaj dokładnie jedną liczbę jako tekst, np. `"0,25"` lub `"1/4"`. Aplikacja uznaje równoważne zapisy liczby.

### Generatory matematyczne

Generator jest opisem w JSON. Aplikacja losuje liczby całkowite z zakresów włącznie i samodzielnie oblicza wynik oraz tworzy wyjaśnienie.

```json
{
  "title": "Obliczanie ułamka liczby",
  "operation": "fraction-of",
  "a": [3, 10],
  "b": [2, 15],
  "numerator": 2
}
```

| `operation` | Algorytm |
| --- | --- |
| `addition` | Losuj dwa składniki z zakresów `a` i `b`, a potem je dodaj. |
| `subtraction` | Losuj dwie liczby i odejmij mniejszą od większej. |
| `multiplication` | Losuj dwa czynniki i je pomnóż. |
| `division` | Losuj dzielnik z `a` i iloraz z `b`. Ich iloczyn daje dzielną. |
| `fraction-of` | Losuj mianownik z `a` i wartość jednej części z `b`. Ich iloczyn daje liczbę wyjściową. Wynik to wartość jednej części pomnożona przez `numerator`. |

Każdy zakres `[min, max]` mieści się między 1 a 1000. Dla `fraction-of` mianownik ma maks. 100, a `numerator` jest dodatni i mniejszy od każdego losowanego mianownika. Dla pozostałych działań pomiń `numerator`. Używaj zakresów dających co najmniej kilka różnych działań. Aplikacja pokazuje do pięciu zadań w zestawie.

## Sprawdzenie i import

1. Zapisz odpowiedź jako plik JSON. Uruchom `npm run lint:materials -- ścieżka/do/pliku.json`.
2. Przeczytaj notatkę i samodzielnie sprawdź klucz odpowiedzi. Walidator sprawdza format i spójność danych. Poprawność merytoryczna wymaga przeglądu.
3. W aplikacji wybierz **Materiały → Importuj pakiet**. W edytorze możesz dołączyć prywatne zdjęcia. Gotowy pakiet pobierz w panelu **Dla rodzica** i przekaż osobno lub zapisz w prywatnym repozytorium.

Jeśli prywatne repozytorium korzysta z indeksu biblioteki, zapisz pojedynczy obiekt lekcji w polu `lesson` własnego pliku JSON. Dodaj ścieżkę pliku do `lessons` w indeksie. Wpisy ze zdjęciami w `photos` wskazują zwykłe pliki JPG, PNG lub WebP. Sprawdź całą bibliotekę, podając ścieżkę indeksu do `npm run lint:materials`. [Przykład indeksu i eksport pakietu](README.md#organizacja-biblioteki)
