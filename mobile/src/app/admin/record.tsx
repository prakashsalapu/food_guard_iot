import { FoodDetailSummary } from '@/components/foodguard/FoodDetailSummary';
import { foodDate } from '@/lib/food-display';
import { Text } from '@/components/foodguard/ThemedNative';
import { useCallback } from 'react';

import { useLocalSearchParams } from 'expo-router';
import { useAuth } from '@/lib/auth';
import { PageBody, Panel, Pending, human, s, useResource } from '@/components/foodguard/DonorUI';
type Entry = { id: string; from_state: string | null; to_state: string | null; reason: string; timestamp: string };
type Donation = { description: string; category: string; quantity: string; unit: string; status: string; photoId: string | null; pickupAddress: string; useBy: string; donorName: string | null; donorEmail: string; requests: { id: string; orphanageName: string | null; orphanageEmail: string; status: string; createdAt: string; delivery: { status: string } | null }[]; history: Entry[] };
export default function RecordDetail() { const { id='' }=useLocalSearchParams<{id:string}>(); const {request}=useAuth(); const path='/v1/admin/donations/'+encodeURIComponent(id); const item=useResource(useCallback(()=>request<{data:Donation}>(path),[request,path])); const d=item.value?.data; return <PageBody>{!d ? <Pending {...item} /> : <><FoodDetailSummary food={d} showSafety /><Panel compact><Text style={s.copy}>Donor ? {d.donorName || d.donorEmail}</Text></Panel><Panel compact title="Reservations">{d.requests.length ? d.requests.map(r=><Text key={r.id} style={s.copy}>{r.orphanageName || r.orphanageEmail} · {human(r.status)} · {r.delivery ? human(r.delivery.status) : 'No delivery'} · {foodDate(r.createdAt)}</Text>) : <Text style={s.copy}>No reservations</Text>}</Panel><Panel compact title="History">{d.history.map(h=><Text key={h.id} style={s.copy}>{foodDate(h.timestamp)} · {h.from_state || 'Created'} → {h.to_state || 'Updated'} · {h.reason}</Text>)}</Panel></>}</PageBody> }
