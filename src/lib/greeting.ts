export function greeting(hour: number): string {
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

/** "Dr A.H. Smith" -> "Dr Smith"; "Thandi Mokoena" -> "Thandi". */
export function greetingName(displayName: string): string {
  const parts = displayName.trim().split(/\s+/).filter(Boolean);
  const [first] = parts;
  if (!first) return '';
  if (/^(dr|prof|sr|sister|mr|mrs|ms|miss)\.?$/i.test(first) && parts.length > 1) return `${first} ${parts[parts.length - 1]}`;
  return first;
}
