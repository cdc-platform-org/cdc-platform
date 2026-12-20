// "20 დეკ, 16:34": when a used-up AI limit comes back, in the user's own time zone (the browser's), as
// day + short month and a 24-hour clock. Used by the effort-tier picker of the Aia chat
// (components/aiaDemo/EffortTierPicker.tsx). Intl writes some short months with a trailing dot
// ("დეკ.", "Dez."); it is dropped so the date reads the same way in every language.

export function formatResetAt(iso: string, locale?: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const format = (options: Intl.DateTimeFormatOptions) => {
    try {
      return new Intl.DateTimeFormat(locale, options).format(date);
    } catch {
      // An unknown locale tag: the browser's own locale still gives a readable time.
      return new Intl.DateTimeFormat(undefined, options).format(date);
    }
  };
  const day = format({ day: 'numeric', month: 'short' }).replace(/\.$/, '');
  const time = format({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  return `${day}, ${time}`;
}
