export type NotificationContext = { state?: string | null; actorName?: string | null; donorName?: string | null; organizationName?: string | null; category?: string | null; quantity?: string | null; unit?: string | null; deadline?: string | null; distanceM?: number | null };

// Only facts supplied by an owner-scoped, authorized resource lookup are used.
export function notificationContent(kind: string, role: string, context: NotificationContext = {}) {
  const food = context.category?.replace(/_/g, ' ').toLowerCase();
  const numeric = context.quantity == null ? undefined : Number(context.quantity);
  const amount = numeric != null && Number.isFinite(numeric) && context.unit ? `${numeric} ${context.unit === 'SERVING' ? numeric === 1 ? 'serving' : 'servings' : context.unit.toLowerCase()}` : undefined;
  const foodAmount = amount && food ? `${amount} of ${food}` : undefined;
  if ((kind === 'FOOD_REQUIREMENT_AVAILABLE' || kind === 'FOOD_REQUIREMENT_URGENT') && role === 'DONOR' && foodAmount) {
    const deadline = context.deadline && Number.isFinite(Date.parse(context.deadline)) ? new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(context.deadline)) : undefined;
    return { title: `${foodAmount} requested${kind.endsWith('URGENT') ? ' urgently' : ''}`, description: [context.organizationName ? `Orphanage ${context.organizationName} needs food` : 'An organization needs food', deadline ? `by ${deadline}` : undefined, context.distanceM != null ? `${(context.distanceM / 1000).toFixed(1)} km away` : undefined].filter(Boolean).join(' · ') };
  }
  if (kind === 'FOOD_REQUIREMENT_ACCEPTED' && role === 'ORPHANAGE' && context.actorName) return { title: `Donor ${context.actorName} has accepted your food request`, description: foodAmount ? `Your request for ${foodAmount} is being fulfilled.` : 'A donor has agreed to fulfil your request.' };
  if (kind === 'DONATION_AVAILABLE' && role === 'ORPHANAGE') return { title: foodAmount ? `${foodAmount} available nearby` : 'Food is available nearby', description: 'Open the donation to review its details.' };
  if (kind === 'DONATION_RESERVED') return { title: role === 'DONOR' ? 'Your donation has been reserved' : 'Your reservation is confirmed', description: foodAmount ? `${foodAmount} has been reserved for delivery.` : 'The donation has been reserved for delivery.' };
  if (kind === 'FOOD_REQUIREMENT_ACCEPTED_BY_YOU' && role === 'DONOR') return { title: 'You have successfully accepted the food request.', description: foodAmount ? `Your donation of ${foodAmount} is linked to the request.` : 'Your donation is linked to the request.' };
  if (kind === 'FOOD_REQUIREMENT_UNAVAILABLE' && role === 'DONOR') return { title: 'This food request is no longer available.', description: 'Another donor has accepted this request.' };
  if (kind === 'FOOD_REQUIREMENT_UPDATED') return { title: 'A food request has been updated', description: foodAmount ? `The request for ${foodAmount} has changed. Open it for details.` : 'Open the request for its current details.' };
  if (kind === 'FOOD_REQUIREMENT_PENDING') return { title: 'A food request has reopened', description: foodAmount ? `The request for ${foodAmount} is open again.` : 'The previous delivery ended and the request is open again.' };
  if (kind === 'FOOD_REQUIREMENT_CANCELLED') return { title: 'A food request was cancelled', description: foodAmount ? `The request for ${foodAmount} is no longer active.` : 'This request is no longer active.' };
  if (kind === 'FOOD_REQUIREMENT_EXPIRED') return { title: 'A food request has expired', description: foodAmount ? `The requested time for ${foodAmount} has passed.` : 'The requested time has passed.' };
  if (kind === 'DELIVERY_AVAILABLE' && role === 'VOLUNTEER') return { title: 'A nearby delivery needs your help', description: foodAmount ? `${foodAmount} is ready for an eligible volunteer.` : 'A delivery is available to view.' };
  if (kind === 'RESERVATION_CANCELLED') return { title: 'A reservation was cancelled', description: foodAmount ? `The reservation for ${foodAmount} has been cancelled.` : 'The reservation has been cancelled.' };
  if (kind === 'DONATION_CANCELLED' || kind === 'DONATION_EXPIRED') return { title: kind === 'DONATION_EXPIRED' ? 'A donation has expired' : 'A donation was cancelled', description: foodAmount ? `${foodAmount} is no longer available for this delivery.` : 'This donation is no longer available for delivery.' };
  if (kind === 'delivery-updated' && context.state === 'ASSIGNED') return { title: context.actorName ? `Volunteer ${context.actorName} accepted the delivery` : 'A volunteer accepted the delivery', description: foodAmount ? `A volunteer is assigned to deliver ${foodAmount}.` : 'A volunteer is assigned to the delivery.' };
  if (kind === 'delivery-updated' && context.state === 'HEADING_TO_PICKUP') {
    if (role === 'VOLUNTEER') return { title: foodAmount && context.donorName ? `Collect ${foodAmount} from Donor ${context.donorName}` : 'Head to the pickup location', description: 'Open the delivery for pickup details.' };
    if (role === 'ORPHANAGE') return { title: context.actorName && context.donorName ? `Volunteer ${context.actorName} is collecting your food from Donor ${context.donorName}` : context.actorName ? `Volunteer ${context.actorName} is collecting your food` : 'Your food is being collected', description: 'The volunteer is on the way to collect the food.' };
    if (role === 'DONOR') return { title: context.actorName ? `Volunteer ${context.actorName} is heading to your pickup location` : 'Your volunteer is heading to pickup', description: 'The volunteer is on the way to collect the food.' };
  }
  if (kind === 'delivery-updated' && context.state === 'IN_TRANSIT') return { title: 'Your food is on its way!', description: context.organizationName ? `The delivery is on its way to Orphanage ${context.organizationName}.` : 'The food is on its way to the orphanage.' };
  if (kind === 'delivery-updated' && context.state === 'PICKED_UP') return { title: 'The food has been picked up', description: context.actorName ? `Volunteer ${context.actorName} has collected${foodAmount ? ` ${foodAmount}` : ' the food'}.` : `The volunteer has collected${foodAmount ? ` ${foodAmount}` : ' the food'}.` };
  if (kind === 'delivery-updated' && context.state === 'AWAITING_CLAIM') return { title: 'The delivery needs a volunteer', description: 'The delivery is available for a new volunteer.' };
  if (kind === 'delivery-updated' && context.state === 'HOLD') return { title: 'Delivery paused for a safety review', description: 'Open the delivery to review the current status.' };
  if (kind === 'delivery-updated' && context.state === 'RESUMED') return { title: 'The delivery has resumed', description: 'The safety hold has been cleared.' };
  if (kind === 'delivery-updated' && (context.state === 'CANCELLED' || context.state === 'REJECTED')) return { title: context.state === 'REJECTED' ? 'The delivery was rejected' : 'The delivery was cancelled', description: 'Open the delivery to review the details.' };
  if (kind === 'DELIVERY_RECEIPT_CONFIRMED') return { title: 'Delivery Completed', description: role === 'ORPHANAGE' ? 'Your food delivery has been received.' : role === 'VOLUNTEER' ? 'Your delivery is complete. Receipt confirmed.' : context.organizationName ? `${context.organizationName} confirmed receipt of the food.` : 'The recipient confirmed receipt of the food.' };
  return undefined;
}
