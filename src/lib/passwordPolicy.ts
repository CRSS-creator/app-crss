export function passwordError(value: unknown): string | null {
  if (typeof value !== "string" || Array.from(value).length < 12) return "Użyj co najmniej 12 znaków.";
  if (/\s/u.test(value)) return "Hasło nie może zawierać spacji ani innych białych znaków.";
  if (new TextEncoder().encode(value).length > 72) return "Hasło jest za długie. Użyj maksymalnie 72 bajtów.";
  return null;
}
