export type ReservationView = 'requests' | 'allocated' | 'history';
export function reservationPath(view: ReservationView, status: string) {
  return '/v1/requests?limit=12' + (view === 'allocated' ? '&allocated=true' : status ? '&status=' + encodeURIComponent(status) : '');
}
