import { Text, View } from '@/components/foodguard/ThemedNative';

import Svg, { Circle, Line, Rect, Text as SvgText } from 'react-native-svg';
import { s } from './DonorUI';
import { useFoodguardAppearance } from '@/lib/appearance';
import { darkTheme, fonts } from '@/constants/native-theme';
type Datum = { name: string; count: number };
const colors = ['#15803d', '#84cc16', '#f97316', '#eab308'];
export function AdminBars({ data, color = colors[0] }: { data: Datum[]; color?: string }) {
  const { dark } = useFoodguardAppearance();
  if (!data.some(item => item.count > 0)) return <View><Text style={s.heading}>No chart activity yet</Text><Text style={s.copy}>Activity appears here after records are available.</Text></View>;
  const max = Math.max(...data.map(item => item.count), 1); const width = 320, left = 32, top = 15, height = 170, slot = (width - left - 8) / Math.max(1, data.length);
  return <Svg width="100%" height={230} viewBox="0 0 320 230" accessibilityLabel={data.map(item => `${item.name}: ${item.count}`).join(', ')}>{[0, 1, 2, 3, 4].map(i => <Line key={i} x1={left} y1={top + i * height / 4} x2="312" y2={top + i * height / 4} stroke={dark ? darkTheme.border : '#e5e7db'} strokeDasharray="3 3" />)}{data.map((item, i) => { const bar = item.count / max * height; const barWidth = Math.min(48, slot * .65); const x = left + i * slot + (slot - barWidth) / 2; return <Rect key={item.name} x={x} y={top + height - bar} width={barWidth} height={bar} rx={4} fill={dark && color === colors[0] ? darkTheme.accent : color} />; })}{data.map((item, i) => <SvgText key={item.name} x={left + i * slot + slot / 2} y="205" textAnchor="middle" fontSize="9" fontFamily={fonts.regular} fill={dark ? darkTheme.text : '#52655a'}>{item.name.slice(5) || item.name}</SvgText>)}</Svg>;
}
export function AdminDonut({ data }: { data: Datum[] }) {
  const { dark } = useFoodguardAppearance();
  const chartColors = dark ? [darkTheme.accent, ...colors.slice(1)] : colors;
  const available = data.filter(item => item.count > 0), total = available.reduce((sum, item) => sum + item.count, 0);
  if (!total) return <View><Text style={s.heading}>No category insights yet</Text><Text style={s.copy}>Received food categories will appear here.</Text></View>;
  const circumference = 2 * Math.PI * 70;
  return <View><Svg width="100%" height={190} viewBox="0 0 320 190" accessibilityLabel={available.map(item => `${item.name}: ${item.count}`).join(', ')}>{available.map((item, index) => { const length = item.count / total * circumference; const start = available.slice(0, index).reduce((sum, previous) => sum + previous.count / total * circumference, 0); return <Circle key={item.name} cx="160" cy="92" r="70" fill="none" stroke={chartColors[index % chartColors.length]} strokeWidth="24" strokeDasharray={`${length} ${circumference - length}`} strokeDashoffset={-start} rotation={-90} origin="160,92" />; })}</Svg><View style={s.row}>{available.map((item, index) => <Text key={item.name} style={s.copy}><Text style={{ color: chartColors[index % chartColors.length] }}>● </Text>{item.name} · {item.count}</Text>)}</View></View>;
}
