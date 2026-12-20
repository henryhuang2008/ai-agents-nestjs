import { localCalendarDate } from '../common/domain/domain-values';

export enum TripStatus {
  UPCOMING = 'UPCOMING',
  ACTIVE = 'ACTIVE',
  COMPLETED = 'COMPLETED',
}

export function tripStatus(
  trip: { startDate: Date; endDate: Date; timezone: string },
  now: Date,
): TripStatus {
  const today = localCalendarDate(now, trip.timezone);
  if (trip.startDate > today) return TripStatus.UPCOMING;
  if (trip.endDate < today) return TripStatus.COMPLETED;
  return TripStatus.ACTIVE;
}
