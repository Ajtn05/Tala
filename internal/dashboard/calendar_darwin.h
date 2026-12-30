#ifndef TALA_CALENDAR_DARWIN_H
#define TALA_CALENDAR_DARWIN_H

char *calendarStatusJSON(void);
char *calendarRequestAccessJSON(int lookaheadDays);
char *calendarUpcomingJSON(int lookaheadDays);

#endif
