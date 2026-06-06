export function looksLikeRendezvousCode(value: string): boolean {
  return /^[a-z]+-[a-z]+-\d{2,4}$/.test(value);
}
