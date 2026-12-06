/**
 * Seasonal holiday theme.
 *
 * The theme switches itself on and off by date, in the visitor's browser,
 * so nothing has to be redeployed when the season ends. Everything festive
 * is styled under `html[data-season='holiday']`; outside the window that
 * attribute is never set and the site looks exactly as normal.
 *
 * Overrides:
 * - NEXT_PUBLIC_HOLIDAY_THEME=on | off   forces it for every visitor
 *   (anything else, or unset, means "follow the calendar").
 * - ?season=holiday | ?season=default   previews either look in one tab.
 */

/** First day of the season: 1 December (month is 1-based). */
export const HOLIDAY_SEASON_START = { month: 12, day: 1 } as const;
/** Last day of the season, inclusive: 6 January. */
export const HOLIDAY_SEASON_END = { month: 1, day: 6 } as const;

type MonthDay = { month: number; day: number };

/**
 * True when `date` falls in a window that wraps the new year
 * (start in one year, end in the next). Kept free of outside references
 * because its source is also inlined into the page head.
 */
export function isHolidaySeason(
  date: Date,
  start: MonthDay,
  end: MonthDay,
): boolean {
  const value = (date.getMonth() + 1) * 100 + date.getDate();
  const from = start.month * 100 + start.day;
  const to = end.month * 100 + end.day;

  return from <= to
    ? value >= from && value <= to
    : value >= from || value <= to;
}

function forcedSetting(): 'on' | 'off' | null {
  const value = process.env.NEXT_PUBLIC_HOLIDAY_THEME?.trim().toLowerCase();
  return value === 'on' || value === 'off' ? value : null;
}

/**
 * A tiny script for <head> that sets `data-season` on <html> before the
 * first paint, so the hat and snow never flash in or out.
 */
export function holidaySeasonScript(): string {
  const forced = JSON.stringify(forcedSetting());
  const start = JSON.stringify(HOLIDAY_SEASON_START);
  const end = JSON.stringify(HOLIDAY_SEASON_END);

  return `(function(){try{
var isHolidaySeason=${isHolidaySeason.toString()};
var forced=${forced};
var preview=new URLSearchParams(location.search).get('season');
var on=preview==='holiday'?true:preview==='default'?false:
  forced==='on'?true:forced==='off'?false:
  isHolidaySeason(new Date(),${start},${end});
if(on)document.documentElement.setAttribute('data-season','holiday');
}catch(e){}})();`;
}
