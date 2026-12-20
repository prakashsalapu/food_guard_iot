import { StatusBadge } from '../components/ui/StatusBadge';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Dialog } from '../components/ui/feedback';
import { Link } from 'react-router-dom';
import { Badge, Card } from '../components/ui/foundation';
import { amount, label, shortDateTime } from './api';
import { NoFoodPhoto, PrivatePhoto } from './shared';
import { ExpiryCountdown } from './ExpiryCountdown';
import { Apple, ArrowRight, CalendarCheck, CalendarDays, Coffee, Cookie, MapPin, Milk, Package, Soup, Tag, TriangleAlert, Wheat } from 'lucide-react';
import './food-display.css';


export type FoodDisplayData = {
  description?: string; category?: string; quantity: string; unit: string;
  foodTags?: readonly string[]; photoId?: string | null;
  preparedAt?: string; useBy: string; status: string; pickupAddress?: string;
  distanceM?: number | null;
  availability?: string;
};
export function compactPickup(address: string) {
  const excluded = /\b(?:park|bakery|sweets|shop|store|restaurant|hotel|school|college|hospital|block|temple|office|building|canal|road|rd|street|st|lane|ln|highway|hwy|avenue|ave|near|market)\b/i;
  const administrative = /^(?:india|bharat|united states|united kingdom|ap|andhra pradesh|arunachal pradesh|assam|bihar|chhattisgarh|goa|gujarat|haryana|himachal pradesh|jharkhand|karnataka|kerala|madhya pradesh|maharashtra|manipur|meghalaya|mizoram|nagaland|odisha|punjab|rajasthan|sikkim|tamil nadu|telangana|tripura|uttar pradesh|uttarakhand|west bengal|delhi)$/i;
  const clean = (value: string) => {
    const candidate = value.replace(/\s*[-–]\s*\d{5,6}\b.*$/, '').trim();
    return candidate && !excluded.test(candidate) && !administrative.test(candidate) && /^[\p{L}\p{M} .'-]+$/u.test(candidate) ? candidate : undefined;
  };
  const labelled = address.match(/(?:^|,)\s*(?:village|locality|town|city)\s*:\s*([^,]+)/i);
  if (labelled) return clean(labelled[1]) ?? 'Pickup location';
  const parts = address.split(',').map(part => part.trim()).filter(Boolean);
  if (parts.length < 2 || !excluded.test(parts[0])) return 'Pickup location';
  const index = excluded.test(parts[1]) ? 2 : 1;
  return parts[index] ? clean(parts[index]) ?? 'Pickup location' : 'Pickup location';
}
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
  const title = food.description || 'Food donation';
  return <>
    {details && food.photoId ? <button type="button" className="food-display-image food-display-preview-trigger" aria-label="Preview full food image" onClick={() => setPreview(true)}><PrivatePhoto id={food.photoId} width={960} allowRetry={false} /><span className="food-display-preview-hint">View full image</span></button> : <div className="food-display-image">{food.photoId ? <PrivatePhoto id={food.photoId} width={960} /> : <NoFoodPhoto />}</div>}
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
      {details && <p className="food-display-safety">Food safety verification required before distribution.</p>}
      {details && children && <div className="food-display-actions">{children}</div>}
    </div>
  </>;
}
export function FoodCard({ food, href, children }: { food: FoodDisplayData; href?: string; children?: ReactNode }) {
  const expired = useExpired(food);
  const imageContainer = useRef<HTMLDivElement>(null);
  const [imageVisible, setImageVisible] = useState(() => typeof IntersectionObserver === 'undefined');
  const [imageWidth, setImageWidth] = useState<640 | 960>(() => typeof window !== 'undefined' && window.devicePixelRatio > 1.5 ? 960 : 640);
  useLayoutEffect(() => {
    const target = imageContainer.current;
    if (!food.photoId || imageVisible || !target) return;
    const rect = target.getBoundingClientRect();
    if (rect.bottom > 0 && rect.right > 0 && rect.top < window.innerHeight && rect.left < window.innerWidth) {
      setImageWidth(rect.width * (window.devicePixelRatio || 1) > 640 ? 960 : 640);
      setImageVisible(true);
    }
  }, [food.photoId, imageVisible]);
  useEffect(() => {
    const target = imageContainer.current;
    if (!food.photoId || imageVisible || !target) return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        setImageWidth(target.getBoundingClientRect().width * (window.devicePixelRatio || 1) > 640 ? 960 : 640);
        setImageVisible(true); observer.disconnect();
      }
    }, { rootMargin: '300px' });
    observer.observe(target);
    return () => observer.disconnect();
  }, [food.photoId, imageVisible]);
  const useByPassed = Date.parse(food.useBy) <= Date.now();
  const CategoryIcon = ({ PRODUCE: Apple, FRUITS: Apple, VEGETABLES: Apple, COOKED: Soup, PREPARED_MEALS: Soup, BAKERY: Cookie, BAKED_GOODS: Cookie, SNACKS: Cookie, GRAINS: Wheat, DAIRY: Milk, BEVERAGES: Coffee } as Record<string, typeof Apple>)[food.category ?? ''] ?? Package;
  const title = food.description || 'Food donation';
  return <Card className={`food-display food-donation-card ${expired ? 'food-display--expired' : ''}`}>
    <div className="food-display-image" ref={imageContainer}>{food.photoId ? <PrivatePhoto id={food.photoId} width={imageWidth} enabled={imageVisible} /> : <NoFoodPhoto />}</div>
    <div className="food-display-body">
      <div className="food-card-header">
        <span className="food-card-category"><Tag size={12} aria-hidden="true" />{food.category ? label(food.category) : 'Food donation'}</span>
        <span className="food-card-status">{food.availability ? <Badge>{label(food.availability)}</Badge> : <StatusBadge status={food.status} />}</span>
        <div className="food-card-heading"><span className="food-card-category-icon"><CategoryIcon size={23} aria-hidden="true" /></span><div><h2>{href ? <Link to={href}>{title}</Link> : title}</h2>{food.distanceM != null && <span className="food-card-distance">{food.distanceM >= 1000 ? `${(food.distanceM / 1000).toFixed(1)} km` : `${Math.round(food.distanceM)} m`} away</span>}</div></div>
        <div className="food-display-summary"><strong>{amount(food.quantity, food.unit)}</strong></div>
      </div>
      {!!food.foodTags?.length && <div className="food-tags">{food.foodTags.map(tag => <Badge key={tag}>{tag}</Badge>)}</div>}
      <dl className="food-card-facts">
        {food.preparedAt && <div><CalendarDays aria-hidden="true" /><span><dt>Prepared on</dt><dd>{shortDateTime(food.preparedAt)}</dd></span></div>}
        <div><CalendarCheck aria-hidden="true" /><span><dt>Donor-declared use-by</dt><dd>{shortDateTime(food.useBy)}</dd></span></div>
        {food.pickupAddress && <div><MapPin aria-hidden="true" /><span><dt>Pickup</dt><dd className="food-card-pickup">{compactPickup(food.pickupAddress)}</dd></span></div>}
      </dl>
      <div className={`food-display-expiry ${useByPassed ? 'food-card-expired-notice' : ''}`}>{useByPassed && <TriangleAlert size={16} aria-hidden="true" />}<ExpiryCountdown useBy={food.useBy} compact /></div>
    </div>
    <div className="food-display-actions">{children ?? (href && <Link className="fg-button fg-button--primary food-card-details-link" to={href}>View details <ArrowRight size={17} aria-hidden="true" /></Link>)}</div>
  </Card>;
}
export function FoodDetails({ food, children, unavailable = false }: { food: FoodDisplayData; children?: ReactNode; unavailable?: boolean }) {
  const expired = useExpired(food);
  return <Card className={`food-display food-display--details ${unavailable ? 'food-display--unavailable' : ''} ${expired ? 'food-display--expired' : ''}`}><FoodContent food={food} expired={expired} details>{children}</FoodContent></Card>;
}
