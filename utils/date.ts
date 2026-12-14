import { clinicDate } from './appointments';
export const getLocalISODate = () => clinicDate();

export const getWeekdayNumber = (dateString: string) => {
    // Use T00:00:00 to ensure local date interpretation
    const date = new Date(dateString + "T00:00:00");
    return date.getDay();
};
