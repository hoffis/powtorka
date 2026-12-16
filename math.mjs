export const operations = {
  addition: "Dodawanie",
  subtraction: "Odejmowanie",
  multiplication: "Mnożenie",
  division: "Dzielenie bez reszty",
  "fraction-of": "Ułamek liczby"
};

function range(value, name) {
  if (!Array.isArray(value) || value.length !== 2 ||
      value.some(number => !Number.isInteger(number) || number < 1 || number > 1000) ||
      value[0] > value[1]) {
    throw new Error(`${name} musi być zakresem [minimum, maksimum] od 1 do 1000.`);
  }
  return value;
}

export function normalizeGenerator(value) {
  if (!value || !Object.hasOwn(operations, value.operation) ||
      Object.keys(value).some(key => !["operation", "title", "a", "b", "numerator"].includes(key))) {
    throw new Error("Wybierz obsługiwany typ generatora i używaj wyłącznie opisanych pól.");
  }
  const { operation } = value;
  const title = typeof value.title === "string" ? value.title.trim() : "";
  if (!title || title.length > 65) throw new Error("Podaj tytuł generatora o długości do 65 znaków.");
  const a = range(value.a, "a");
  const b = range(value.b, "b");
  if (operation === "fraction-of") {
    if (!Number.isInteger(value.numerator) || value.numerator < 1 || value.numerator >= a[0] || a[1] > 100) {
      throw new Error("W ułamku licznik musi być dodatni i mniejszy od każdego mianownika (maks. 100).");
    }
    return { title, operation, a, b, numerator: value.numerator };
  }
  if (Object.hasOwn(value, "numerator")) throw new Error("Pole numerator pasuje wyłącznie do fraction-of.");
  return { title, operation, a, b };
}

function pick([min, max], random) {
  return min + Math.floor(random() * (max - min + 1));
}

function makeProblem({ operation, a, b, numerator }, random) {
  const x = pick(a, random);
  const y = pick(b, random);
  const high = Math.max(x, y);
  const low = Math.min(x, y);
  switch (operation) {
    case "addition":
      return { prompt: `Oblicz ${x} + ${y}.`, answer: x + y, steps: `Do ${x} dodaj ${y}. Wynik to ${x + y}.` };
    case "subtraction":
      return { prompt: `Oblicz ${high} − ${low}.`, answer: high - low, steps: `Od ${high} odejmij ${low}. Sprawdź, czy ${high - low} + ${low} = ${high}.` };
    case "multiplication":
      return { prompt: `Oblicz ${x} × ${y}.`, answer: x * y, steps: `Pomnóż ${x} przez ${y}. Możesz rozłożyć ${y} na dziesiątki i jedności, pomnożyć przez obie części i dodać wyniki.` };
    case "division":
      return { prompt: `Oblicz ${x * y} : ${x}.`, answer: y, steps: `Szukamy liczby, która pomnożona przez ${x} daje ${x * y}. To ${y}, bo ${y} × ${x} = ${x * y}.` };
    case "fraction-of":
      return { prompt: `Oblicz ${numerator}/${x} z liczby ${x * y}.`, answer: numerator * y, steps: `Najpierw ${x * y} : ${x} = ${y}. Następnie ${y} × ${numerator} = ${numerator * y}.` };
    default:
      throw new Error("Nieznany typ generatora.");
  }
}

export function generateWorksheet(recipe, count = 5, random = Math.random) {
  const problems = new Map();
  for (let attempt = 0; attempt < count * 30 && problems.size < count; attempt++) {
    const problem = makeProblem(recipe, random);
    problems.set(problem.prompt, problem);
  }
  return [...problems.values()];
}

export function readNumber(value) {
  const text = String(value).trim().replaceAll("−", "-");
  if (text.length > 60) return null;
  const fraction = /^([+-]?\d+)\s*\/\s*(\d+)$/.exec(text);
  if (fraction) {
    const denominator = BigInt(fraction[2]);
    return denominator === 0n ? null : [BigInt(fraction[1]), denominator];
  }
  const decimal = /^([+-]?)(\d+(?:[ \u00a0\u202f]\d{3})*)(?:[,.](\d+))?$/.exec(text);
  if (!decimal) return null;
  const [, sign, whole, part = ""] = decimal;
  if (/\s/.test(whole) && !/^\d{1,3}(?:[ \u00a0\u202f]\d{3})+$/.test(whole)) return null;
  return [BigInt(sign + whole.replace(/\s/g, "") + part), 10n ** BigInt(part.length)];
}

export function equalNumbers(left, right) {
  const a = readNumber(left);
  const b = readNumber(right);
  return Boolean(a && b && a[0] * b[1] === b[0] * a[1]);
}
