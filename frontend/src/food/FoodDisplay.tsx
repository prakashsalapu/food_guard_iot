import { StatusBadge } from '../components/ui/StatusBadge';
import { useState, type ReactNode } from 'react';
import { Dialog } from '../components/ui/feedback';
import { Link } from 'react-router-dom';
import { Badge, Card } from '../components/ui/foundation';
import { amount, label, shortDateTime } from './api';
import { PrivatePhoto } from './shared';
import { ExpiryCountdown } from './ExpiryCountdown';
import './food-display.css';

export type FoodDisplayData = {
  description?: string; category?: string; quantity: string; unit: string;
  foodTags?: readonly string[]; allergens?: readonly string[]; photoId?: string | null;
  preparedAt?: string; useBy: string; status: string; pickupAddress?: string;
  distanceM?: number | null;
  storageHistory?: string;
};
function FoodContent({ food, details = false, href, children }: { food: FoodDisplayData; details?: boolean; href?: string; children?: ReactNode }) {
  const [preview, setPreview] = useState(false);
  const warnings = food.allergens?.filter(value => !['NONE', 'UNKNOWN'].includes(value)) ?? [];
  const title = food.description || 'Food donation';
  return <>
    {details && food.photoId ? <button type="button" className="food-display-image food-display-preview-trigger" aria-label="Preview full food image" onClick={() => setPreview(true)}><PrivatePhoto id={food.photoId} allowRetry={false} /><span className="food-display-preview-hint">View full image</span></button> : <div className="food-display-image">{food.photoId ? <PrivatePhoto id={food.photoId} /> : <span>No photo provided</span>}</div>}
    {details && preview && food.photoId && <Dialog open title="Food image" onClose={() => setPreview(false)}><div className="food-display-full-image"><PrivatePhoto id={food.photoId} /></div></Dialog>}
    <div className="food-display-body">
      <div className="food-display-category"><span>{food.category ? label(food.category) : 'Food donation'}</span><StatusBadge status={food.status} /></div>
      <h2>{href ? <Link to={href}>{title}</Link> : title}</h2>
      <div className="food-display-summary"><strong>{amount(food.quantity, food.unit)}</strong>{food.distanceM != null && <span>{food.distanceM >= 1000 ? `${(food.distanceM / 1000).toFixed(1)} km` : `${Math.round(food.distanceM)} m`} away</span>}</div>
      {!!food.foodTags?.length && <div className="food-tags">{food.foodTags.map(tag => <Badge key={tag}>{tag}</Badge>)}</div>}
      <dl className="food-display-facts">
        {food.preparedAt && <><dt>Prepared on</dt><dd>{shortDateTime(food.preparedAt)}</dd></>}
        <dt>Donor-declared use-by</dt><dd>{shortDateTime(food.useBy)}</dd>
        {food.pickupAddress && <><dt>Pickup</dt><dd>{food.pickupAddress}</dd></>}
        {details && <><dt>Donor-declared allergens</dt><dd>{!food.allergens?.length || food.allergens.includes('UNKNOWN') ? 'Unknown — allergen information unavailable' : food.allergens.every(value => value === 'NONE') ? 'None declared by donor' : warnings.map(label).join(', ')}</dd><dt>Storage history</dt><dd>{food.storageHistory && food.storageHistory !== 'UNKNOWN' ? food.storageHistory : 'Unknown — storage history unavailable'}</dd></>}
      </dl>
      <div className="food-display-expiry"><ExpiryCountdown useBy={food.useBy} compact={!details} /></div>
      {!!warnings.length && <p className="food-display-warning">Contains: {warnings.map(label).join(', ')}</p>}
      {details && <p className="food-display-safety">Food safety verification required before distribution.</p>}
      {details && children && <div className="food-display-actions">{children}</div>}
    </div>
  </>;
}
export function FoodCard({ food, href, children }: { food: FoodDisplayData; href?: string; children?: ReactNode }) {
  return <Card className="food-display food-donation-card"><FoodContent food={food} href={href} /><div className="food-display-actions">{children ?? (href && <Link className="fg-button fg-button--primary" to={href}>View details</Link>)}</div></Card>;
}
export function FoodDetails({ food, children }: { food: FoodDisplayData; children?: ReactNode }) {
  return <Card className="food-display food-display--details"><FoodContent food={food} details>{children}</FoodContent></Card>;
}
