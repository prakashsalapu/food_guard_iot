import { useState, type ReactNode, type HTMLAttributes, type ButtonHTMLAttributes } from 'react';
import { AlertCircle, Inbox, type LucideIcon } from 'lucide-react';
import { cn } from '../../lib/utils';
export function Button({
  className,
  variant = 'primary',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
}) {
  return (
    <button
      className={cn('fg-button', `fg-button--${variant}`, className)}
      {...props}
    />
  );
}
export function Card({ className, ...props }: HTMLAttributes<HTMLElement>) {
  return <section className={cn('fg-card', className)} {...props} />;
}
export function Badge({ children }: { children: ReactNode }) {
  return <span className="fg-badge">{children}</span>;
}
export function PageHeader({
  eyebrow,
  title,
  description,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
}) {
  return (
    <div className="fg-page-header">
      {eyebrow && <p className="fg-eyebrow">{eyebrow}</p>}
      <h1>{title}</h1>
      {description && <p>{description}</p>}
    </div>
  );
}
export function EmptyState({
  title,
  description,
  icon: Icon = Inbox,
}: {
  title: string;
  description?: string;
  icon?: LucideIcon;
}) {
  return (
    <div className="fg-empty">
      <span className="fg-empty-icon">
        <Icon size={20} aria-hidden="true" />
      </span>
      <h3>{title}</h3>
      {description && <p>{description}</p>}
    </div>
  );
}
export function ErrorState({
  message,
  retry,
}: {
  message: string;
  retry?: () => unknown;
}) {
  const [retrying, setRetrying] = useState(false);
  return (
    <div role="alert" className="fg-error">
      <AlertCircle size={18} aria-hidden="true" />
      <span>{message}</span>
      {retry && (
        <Button type="button" variant="secondary" disabled={retrying} onClick={async () => {
          setRetrying(true);
          try { await retry(); } catch { /* The original error remains visible. */ } finally { setRetrying(false); }
        }}>
          {retrying ? 'Retrying...' : 'Retry'}
        </Button>
      )}
    </div>
  );
}
export function Skeleton({ label = 'Loading' }: { label?: string }) {
  return <div className="fg-skeleton" role="status" aria-label={label} />;
}
export function MetricCard({
  label,
  detail,
  icon: Icon,
  value = '—',
}: {
  label: string;
  detail: string;
  icon: LucideIcon;
  value?: string;
}) {
  return (
    <Card className="fg-metric">
      <div className="fg-metric-top">
        <span>{label}</span>
        <Icon size={18} aria-hidden="true" />
      </div>
      <strong>{value}</strong>
      <p>{detail}</p>
    </Card>
  );
}
export function SensorCard({
  label,
  icon: Icon,
}: {
  label: string;
  icon: LucideIcon;
}) {
  return (
    <Card className="fg-sensor">
      <div>
        <Icon size={18} aria-hidden="true" />
        <h3>{label}</h3>
      </div>
      <strong>—</strong>
      <p>Reading unavailable</p>
    </Card>
  );
}
export function ChartContainer({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <Card>
      <div className="fg-card-heading">
        <div>
          <h2>{title}</h2>
          <p>{description}</p>
        </div>
        <Badge>Unavailable</Badge>
      </div>
      <EmptyState
        title="No data available"
        description="This view will appear when the service is available."
      />
    </Card>
  );
}
export function DataTable({
  headers,
  children,
}: {
  headers: string[];
  children: ReactNode;
}) {
  return (
    <div className="fg-table-wrap">
      <table className="fg-table">
        <thead>
          <tr>
            {headers.map((header) => (
              <th scope="col" key={header}>
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}
export function Pagination({ children }: { children: ReactNode }) {
  return (
    <nav aria-label="Pagination" className="fg-pagination">
      {children}
    </nav>
  );
}
