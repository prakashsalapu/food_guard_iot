import { Requirements } from '@/components/foodguard/Requirements';
import { ReservationList } from '@/components/foodguard/ReservationList';
export default function Requests() {
  return process.env.EXPO_PUBLIC_FOOD_REQUIREMENTS_ENABLED === 'true' ? <Requirements /> : <ReservationList view="requests" />;
}
