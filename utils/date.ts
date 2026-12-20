import { clinicDate } from './appointments';
export const getLocalISODate = () => clinicDate();

export const getWeekdayNumber = (dateString: string) => {
    // Use T00:00:00 to ensure local date interpretation
    const date = new Date(dateString + "T00:00:00");
    return date.getDay();
};

export function scheduleDay(value: string | number): number {
    const input=String(value).trim().toLowerCase();
    if (/^[0-6]$/.test(input)) return Number(input);
    return ['sun','mon','tue','wed','thu','fri','sat'].indexOf(input.slice(0,3));
}

export function hourLabel(time: string): string {
    const match=time.match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
    if (!match) return 'Time unavailable';
    let hour=Number(match[1]);
    if(match[3]) hour=hour%12+(match[3].toUpperCase()==='PM'?12:0);
    return `${hour%12 || 12} ${hour>=12?'PM':'AM'}`;
}

/** Human-readable dates independent of the browser's US date-input preference. */
export const displayDate=(date:string)=> /^\d{4}-\d{2}-\d{2}$/.test(date)
 ? new Intl.DateTimeFormat('en-GB',{day:'2-digit',month:'short',year:'numeric',timeZone:'Asia/Dhaka'}).format(new Date(date+'T12:00:00+06:00')) : date;
export const dateSearchText=(date:string)=>`${date} ${displayDate(date)} ${date.slice(8,10)}/${date.slice(5,7)}/${date.slice(0,4)}`.toLowerCase();
