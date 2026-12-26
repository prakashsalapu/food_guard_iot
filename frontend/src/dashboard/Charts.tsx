import {
  ResponsiveContainer,
  BarChart,
  Bar,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  PieChart,
  Pie,
  Cell,
  Legend,
  LabelList,
} from 'recharts';
import { EmptyState } from '../components/ui/foundation';

const colors = ['#15803d', '#84cc16', '#f97316', '#eab308'];
export type ChartDatum = { name: string; count: number };

export function CountBarChart({
  data,
  color = colors[0],
  showLabels = false,
}: {
  data: ChartDatum[];
  color?: string;
  showLabels?: boolean;
}) {
  if (!data.some((row) => row.count > 0))
    return (
      <EmptyState
        title="No chart activity yet"
        description="Activity appears here after records are available."
      />
    );
  return (
    <div
      className="fg-chart"
      role="img"
      aria-label={data.map((row) => `${row.name}: ${row.count}`).join(', ')}
    >
      <ResponsiveContainer width="100%" height={230}>
        <BarChart
          data={data}
          margin={{ top: showLabels ? 22 : 12, right: 8, left: -20, bottom: 12 }}
        >
          <CartesianGrid vertical={false} stroke="var(--theme-chart-grid, #e5e7db)" strokeDasharray="3 3" />
          <XAxis
            dataKey="name"
            tick={{ fill: 'var(--theme-chart-label, #52655a)', fontSize: 11 }}
            interval="preserveStartEnd"
            minTickGap={16}
            axisLine={{ stroke: '#d7dfd3' }}
            tickLine={false}
          />
          <YAxis
            allowDecimals={false}
            tick={{ fill: 'var(--theme-chart-secondary, #64748b)', fontSize: 11 }}
            axisLine={false}
            tickLine={false}
          />
          <Tooltip formatter={(value) => [value, 'Donations']} />
          <Bar
            dataKey="count"
            fill={color}
            radius={[8, 8, 0, 0]}
            maxBarSize={48}
            isAnimationActive={false}
          >
            {showLabels && (
              <LabelList
                dataKey="count"
                position="top"
                fill="var(--theme-chart-value, #18251b)"
                fontSize={12}
                fontWeight={700}
              />
            )}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function CategoryDonutChart({
  data,
  unit = 'Donations',
}: {
  data: ChartDatum[];
  unit?: string;
}) {
  const available = data.filter((row) => row.count > 0);
  if (!available.length)
    return (
      <EmptyState
        title="No category insights yet"
        description="Received food categories will appear here."
      />
    );
  return (
    <div
      className="fg-chart fg-chart--donut"
      role="img"
      aria-label={available
        .map((row) => `${row.name}: ${row.count}`)
        .join(', ')}
    >
      <ResponsiveContainer width="100%" height={260}>
        <PieChart>
          <Pie
            data={available}
            dataKey="count"
            nameKey="name"
            innerRadius={58}
            outerRadius={82}
            paddingAngle={3}
            isAnimationActive={false}
          >
            {available.map((row, i) => (
              <Cell key={row.name} fill={colors[i % colors.length]} />
            ))}
          </Pie>
          <Tooltip formatter={(value) => [value, unit]} />
          <Legend wrapperStyle={{ fontSize: 12 }} />
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}

export function DeliveryActivityChart({
  data,
}: {
  data: { name: string; pickups: number; deliveries: number }[];
}) {
  if (!data.some((row) => row.pickups || row.deliveries))
    return (
      <EmptyState
        title="No delivery activity yet"
        description="Completed pickup and delivery activity will appear here."
      />
    );
  return (
    <div
      className="fg-chart"
      role="img"
      aria-label={data
        .map(
          (row) =>
            `${row.name}: ${row.pickups} pickups, ${row.deliveries} deliveries`,
        )
        .join(', ')}
    >
      <ResponsiveContainer width="100%" height={240}>
        <BarChart
          data={data}
          margin={{ top: 12, right: 8, left: -20, bottom: 12 }}
        >
          <CartesianGrid vertical={false} stroke="var(--theme-chart-grid, #e5e7db)" strokeDasharray="3 3" />
          <XAxis dataKey="name" tick={{ fill: 'var(--theme-chart-secondary, #64748b)', fontSize: 11 }} />
          <YAxis allowDecimals={false} tick={{ fill: 'var(--theme-chart-secondary, #64748b)', fontSize: 11 }} />
          <Tooltip />
          <Legend />
          <Bar
            dataKey="pickups"
            fill="#15803d"
            radius={[6, 6, 0, 0]}
            isAnimationActive={false}
          />
          <Bar
            dataKey="deliveries"
            fill="#f97316"
            radius={[6, 6, 0, 0]}
            isAnimationActive={false}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
