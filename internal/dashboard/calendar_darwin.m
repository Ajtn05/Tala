#import <Cocoa/Cocoa.h>
#import <EventKit/EventKit.h>
#import <stdlib.h>
#import <string.h>
#import "calendar_darwin.h"

static EKEventStore *sharedEventStore(void) {
    static EKEventStore *store = nil;
    static dispatch_once_t onceToken;
    dispatch_once(&onceToken, ^{
        store = [[EKEventStore alloc] init];
    });
    return store;
}

static NSString *authorizationStatusString(EKAuthorizationStatus status) {
    if (@available(macOS 14.0, *)) {
        switch (status) {
            case EKAuthorizationStatusFullAccess:
                return @"authorized";
            case EKAuthorizationStatusWriteOnly:
            case EKAuthorizationStatusDenied:
                return @"denied";
            case EKAuthorizationStatusRestricted:
                return @"restricted";
            case EKAuthorizationStatusNotDetermined:
            default:
                return @"notDetermined";
        }
    }
    switch (status) {
        case EKAuthorizationStatusNotDetermined:
            return @"notDetermined";
        case EKAuthorizationStatusRestricted:
            return @"restricted";
        case EKAuthorizationStatusDenied:
            return @"denied";
        default:
            #pragma clang diagnostic push
            #pragma clang diagnostic ignored "-Wdeprecated-declarations"
            return status == EKAuthorizationStatusAuthorized ? @"authorized" : @"notDetermined";
            #pragma clang diagnostic pop
    }
}

static BOOL isCalendarAuthorized(void) {
    EKAuthorizationStatus status = [EKEventStore authorizationStatusForEntityType:EKEntityTypeEvent];
    return [authorizationStatusString(status) isEqualToString:@"authorized"];
}

static char *dupJSONObject(id obj, const char *fallback) {
    if (!obj) return strdup(fallback);
    NSError *error = nil;
    NSData *data = [NSJSONSerialization dataWithJSONObject:obj options:0 error:&error];
    if (!data || error) return strdup(fallback);
    NSString *str = [[[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding] autorelease];
    if (!str) return strdup(fallback);
    return strdup(str.UTF8String);
}

static NSString *colorHexString(NSColor *color) {
    if (!color) return @"#64748b";
    NSColor *rgb = [color colorUsingColorSpace:NSColorSpace.sRGBColorSpace];
    if (!rgb) return @"#64748b";
    int r = (int)lround(MIN(MAX(rgb.redComponent, 0.0), 1.0) * 255.0);
    int g = (int)lround(MIN(MAX(rgb.greenComponent, 0.0), 1.0) * 255.0);
    int b = (int)lround(MIN(MAX(rgb.blueComponent, 0.0), 1.0) * 255.0);
    return [NSString stringWithFormat:@"#%02x%02x%02x", r, g, b];
}

static NSString *participantLabel(EKParticipant *participant) {
    NSString *name = [participant.name stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
    if (name.length > 0) return name;
    NSURL *url = participant.URL;
    if (!url) return @"";
    NSString *email = url.resourceSpecifier ?: url.absoluteString;
    if (!email) return @"";
    if ([email.lowercaseString hasPrefix:@"mailto:"]) {
        email = [email substringFromIndex:7];
    }
    return [email stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
}

static BOOL currentUserDeclinedEvent(EKEvent *event) {
    for (EKParticipant *participant in event.attendees) {
        if (participant.isCurrentUser && participant.participantStatus == EKParticipantStatusDeclined) {
            return YES;
        }
    }
    return NO;
}

static NSArray *upcomingEventsArray(void) {
    if (!isCalendarAuthorized()) return @[];
    EKEventStore *store = sharedEventStore();
    NSDate *now = [NSDate date];
    NSDate *startDate = [now dateByAddingTimeInterval:-15.0 * 60.0];
    NSCalendar *calendar = [NSCalendar currentCalendar];
    NSDate *startOfToday = [calendar startOfDayForDate:now];
    NSDate *endOfToday = [calendar dateByAddingUnit:NSCalendarUnitDay value:1 toDate:startOfToday options:0];
    if (!endOfToday) {
        endOfToday = [now dateByAddingTimeInterval:24.0 * 3600.0];
    }
    if ([endOfToday compare:startDate] != NSOrderedDescending) {
        return @[];
    }

    NSPredicate *predicate = [store predicateForEventsWithStartDate:startDate endDate:endOfToday calendars:nil];
    NSArray<EKEvent *> *rawEvents = [store eventsMatchingPredicate:predicate];
    NSMutableArray<EKEvent *> *filtered = [NSMutableArray array];
    for (EKEvent *event in rawEvents) {
        if (event.isAllDay) continue;
        if (event.status == EKEventStatusCanceled) continue;
        if (currentUserDeclinedEvent(event)) continue;
        if (event.endDate && [event.endDate compare:startDate] == NSOrderedAscending) continue;
        [filtered addObject:event];
    }

    [filtered sortUsingComparator:^NSComparisonResult(EKEvent *a, EKEvent *b) {
        NSComparisonResult cmp = [a.startDate compare:b.startDate];
        if (cmp != NSOrderedSame) return cmp;
        return [(a.title ?: @"") localizedCaseInsensitiveCompare:(b.title ?: @"")];
    }];

    NSISO8601DateFormatter *iso = [[[NSISO8601DateFormatter alloc] init] autorelease];
    iso.formatOptions = NSISO8601DateFormatWithInternetDateTime;

    NSUInteger limit = MIN(filtered.count, (NSUInteger)8);
    NSMutableArray *result = [NSMutableArray arrayWithCapacity:limit];
    for (NSUInteger i = 0; i < limit; i++) {
        EKEvent *event = filtered[i];
        NSMutableArray<NSString *> *attendees = [NSMutableArray array];
        for (EKParticipant *participant in event.attendees) {
            if (participant.isCurrentUser) continue;
            if (participant.participantStatus == EKParticipantStatusDeclined) continue;
            NSString *label = participantLabel(participant);
            if (label.length > 0 && ![attendees containsObject:label]) {
                [attendees addObject:label];
            }
        }
        [result addObject:@{
            @"id": event.eventIdentifier ?: @"",
            @"title": event.title ?: @"",
            @"start": event.startDate ? ([iso stringFromDate:event.startDate] ?: @"") : @"",
            @"end": event.endDate ? ([iso stringFromDate:event.endDate] ?: @"") : @"",
            @"attendees": attendees,
            @"calendarColor": colorHexString(event.calendar.color),
        }];
    }
    return result;
}

char *calendarStatusJSON(void) {
    @autoreleasepool {
        EKAuthorizationStatus status = [EKEventStore authorizationStatusForEntityType:EKEntityTypeEvent];
        return dupJSONObject(@{@"status": authorizationStatusString(status)}, "{\"status\":\"notDetermined\"}");
    }
}

char *calendarRequestAccessJSON(void) {
    @autoreleasepool {
        EKEventStore *store = sharedEventStore();
        EKAuthorizationStatus current = [EKEventStore authorizationStatusForEntityType:EKEntityTypeEvent];
        if (current == EKAuthorizationStatusNotDetermined && ![NSThread isMainThread]) {
            dispatch_semaphore_t sem = dispatch_semaphore_create(0);
            if (@available(macOS 14.0, *)) {
                [store requestFullAccessToEventsWithCompletion:^(BOOL granted, NSError *error) {
                    (void)granted;
                    (void)error;
                    dispatch_semaphore_signal(sem);
                }];
            } else {
                #pragma clang diagnostic push
                #pragma clang diagnostic ignored "-Wdeprecated-declarations"
                [store requestAccessToEntityType:EKEntityTypeEvent completion:^(BOOL granted, NSError *error) {
                    (void)granted;
                    (void)error;
                    dispatch_semaphore_signal(sem);
                }];
                #pragma clang diagnostic pop
            }
            dispatch_semaphore_wait(sem, dispatch_time(DISPATCH_TIME_NOW, 60LL * NSEC_PER_SEC));
        }
        EKAuthorizationStatus updated = [EKEventStore authorizationStatusForEntityType:EKEntityTypeEvent];
        NSDictionary *payload = @{
            @"status": authorizationStatusString(updated),
            @"events": upcomingEventsArray(),
        };
        return dupJSONObject(payload, "{\"status\":\"notDetermined\",\"events\":[]}");
    }
}

char *calendarUpcomingJSON(void) {
    @autoreleasepool {
        return dupJSONObject(upcomingEventsArray(), "[]");
    }
}
