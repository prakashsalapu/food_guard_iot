import { StatusBadge } from '../components/ui/StatusBadge';
import { useEffect, useState, type ReactNode } from 'react';
import { Dialog } from '../components/ui/feedback';
import { Link } from 'react-router-dom';
import { Badge, Card } from '../components/ui/foundation';
import { amount, label, shortDateTime } from './api';
import { PrivatePhoto } from './shared';
import { ExpiryCountdown } from './ExpiryCountdown';
import { Apple, ArrowRight, CalendarCheck, CalendarDays, Coffee, Cookie, MapPin, Milk, Package, Soup, Tag, TriangleAlert, Wheat } from 'lucide-react';
import './food-display.css';

export type FoodDisplayData = {
  description?: string; category?: string; quantity: string; unit: string;
  foodTags?: readonly string[]; allergens?: readonly string[]; photoId?: string | null;
  preparedAt?: string; useBy: string; status: string; pickupAddress?: string;
  distanceM?: number | null;
  storageHistory?: string;
  availability?: string;
};
function useExpired(food: FoodDisplayData) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    let timer: number;
    const update = () => {
      const current = Date.now();
      setNow(current);
      const remaining = Date.parse(food.useBy) - current;
      if (Number.isFinite(remaining) && remaining > 0) timer = window.setTimeout(update, Math.min(remaining, 2147483647));
    };
    update();
    return () => window.clearTimeout(timer);
  }, [food.useBy]);
  return food.status === 'EXPIRED' || food.availability === 'EXPIRED' || Date.parse(food.useBy) <= now;
}
function FoodContent({ food, expired, details = false, href, children }: { food: FoodDisplayData; expired: boolean; details?: boolean; href?: string; children?: ReactNode }) {
  const [preview, setPreview] = useState(false);
  const warnings = food.allergens?.filter(value => !['NONE', 'UNKNOWN'].includes(value)) ?? [];
  const title = food.description || 'Food donation';
  return <>
    {details && food.photoId ? <button type="button" className="food-display-image food-display-preview-trigger" aria-label="Preview full food image" onClick={() => setPreview(true)}><PrivatePhoto id={food.photoId} allowRetry={false} /><span className="food-display-preview-hint">View full image</span></button> : <div className="food-display-image">{food.photoId ? <PrivatePhoto id={food.photoId} /> : <span>No photo provided</span>}</div>}
    {details && preview && food.photoId && <Dialog open title="Food image" onClose={() => setPreview(false)}><div className={`food-display-full-image ${expired ? 'food-display--expired' : ''}`}><PrivatePhoto id={food.photoId} /></div></Dialog>}
    <div className="food-display-body">
      <div className="food-display-category"><span>{food.category ? label(food.category) : 'Food donation'}</span>{food.availability ? <Badge>{label(food.availability)}</Badge> : <StatusBadge status={food.status} />}</div>
      <h2>{href ? <Link to={href}>{title}</Link> : title}</h2>
      <div className="food-display-summary"><strong>{amount(food.quantity, food.unit)}</strong>{food.distanceM != null && <span>{food.distanceM >= 1000 ? `${(food.distanceM / 1000).toFixed(1)} km` : `${Math.round(food.distanceM)} m`} away</span>}</div>
      {!!food.foodTags?.length && <div className="food-tags">{food.foodTags.map(tag => <Badge key={tag}>{tag}</Badge>)}</div>}
      <dl className="food-display-facts">
        {food.preparedAt && <><dt>Prepared on</dt><dd>{shortDateTime(food.preparedAt)}</dd></>}
        <dt>Donor-declared use-by</dt><dd>{shortDateTime(food.useBy)}</dd>
        {food.pickupAddress && <><dt>Pickup</dt><dd>{food.pickupAddress}</dd></>}
      </dl>
      <div className="food-display-expiry"><ExpiryCountdown useBy={food.useBy} compact={!details} /></div>
      {!!warnings.length && <p className="food-display-warning">Contains: {warnings.map(label).join(', ')}</p>}
      {details && <p className="food-display-safety">Food safety verification required before distribution.</p>}
      {details && children && <div className="food-display-actions">{children}</div>}
    </div>
  </>;
}
export function FoodCard({ food, href, children }: { food: FoodDisplayData; href?: string; children?: ReactNode }) {
  const expired = useExpired(food);
  const useByPassed = Date.parse(food.useBy) <= Date.now();
  const CategoryIcon = ({ PRODUCE: Apple, FRUITS: Apple, VEGETABLES: Apple, COOKED: Soup, PREPARED_MEALS: Soup, BAKERY: Cookie, BAKED_GOODS: Cookie, SNACKS: Cookie, GRAINS: Wheat, DAIRY: Milk, BEVERAGES: Coffee } as Record<string, typeof Apple>)[food.category ?? ''] ?? Package;
  const warnings = food.allergens?.filter(value => !['NONE', 'UNKNOWN'].includes(value)) ?? [];
  const title = food.description || 'Food donation';
  return <Card className={`food-display food-donation-card ${expired ? 'food-display--expired' : ''}`}>
    <div className="food-display-image">{food.photoId ? <PrivatePhoto id={food.photoId} /> : <span>No photo provided</span>}</div>
    <div className="food-display-body">
      <div className="food-card-header">
        <span className="food-card-category"><Tag size={14} aria-hidden="true" />{food.category ? label(food.category) : 'Food donation'}</span>
        <span className="food-card-status">{food.availability ? <Badge>{label(food.availability)}</Badge> : <StatusBadge status={food.status} />}</span>
        <div className="food-card-heading"><span className="food-card-category-icon"><CategoryIcon size={23} aria-hidden="true" /></span><div><h2>{href ? <Link to={href}>{title}</Link> : title}</h2>{food.distanceM != null && <span className="food-card-distance">{food.distanceM >= 1000 ? `${(food.distanceM / 1000).toFixed(1)} km` : `${Math.round(food.distanceM)} m`} away</span>}</div></div>
        <div className="food-display-summary"><strong>{amount(food.quantity, food.unit)}</strong></div>
      </div>
      {!!food.foodTags?.length && <div className="food-tags">{food.foodTags.map(tag => <Badge key={tag}>{tag}</Badge>)}</div>}
      <dl className="food-card-facts">
        {food.preparedAt && <div><CalendarDays aria-hidden="true" /><span><dt>Prepared on</dt><dd>{shortDateTime(food.preparedAt)}</dd></span></div>}
        <div><CalendarCheck aria-hidden="true" /><span><dt>Donor-declared use-by</dt><dd>{shortDateTime(food.useBy)}</dd></span></div>
        {food.pickupAddress && <div><MapPin aria-hidden="true" /><span><dt>Pickup</dt><dd className="food-card-pickup">{food.pickupAddress}</dd></span></div>}
      </dl>
      <div className={`food-display-expiry ${useByPassed ? 'food-card-expired-notice' : ''}`}>{useByPassed && <TriangleAlert size={16} aria-hidden="true" />}<ExpiryCountdown useBy={food.useBy} compact /></div>
      {!!warnings.length && <p className="food-display-warning">Contains: {warnings.map(label).join(', ')}</p>}
    </div>
    <div className="food-display-actions">{children ?? (href && <Link className="fg-button fg-button--primary food-card-details-link" to={href}>View details <ArrowRight size={17} aria-hidden="true" /></Link>)}</div>
  </Card>;
}
export function FoodDetails({ food, children, unavailable = false }: { food: FoodDisplayData; children?: ReactNode; unavailable?: boolean }) {
  const expired = useExpired(food);
  return <Card className={`food-display food-display--details ${unavailable ? 'food-display--unavailable' : ''} ${expired ? 'food-display--expired' : ''}`}><FoodContent food={food} expired={expired} details>{children}</FoodContent></Card>;
}
