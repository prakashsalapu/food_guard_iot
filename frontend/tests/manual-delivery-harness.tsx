import React from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from '../src/lib/query-client';
import { accountClient } from '../src/auth/api';
import { acceptSession } from '../src/auth/store';
import type { Role } from '../src/auth/contracts';
import { ActivePage } from '../src/volunteer/Delivery';
import { ParticipantDetail } from '../src/deliveries/Participant';
import { Notifications } from '../src/dashboard/Notifications';
import { SessionMonitor } from '../src/auth/SessionMonitor';
import '../src/index.css';
import '../src/food/food.css';
import '../src/volunteer/volunteer.css';
import '../src/dashboard/dashboard.css';

// Browser integration fixture: real views, API client, tokens and socket handler.
// Credentials come from the rollback-only backend fixture, never application accounts.
export function mountDelivery(input: { id: string; role: Role; token: string; base: string; delivery: string }) {
  accountClient.defaults.baseURL = input.base + '/api/v1';
  // All browser reads share one remote rollback connection in this fixture.
  accountClient.defaults.timeout = 180000;
  acceptSession({ user: { id: input.id, role: input.role, approval: 'APPROVED', verified: true, policyAccepted: true }, accessToken: input.token, csrfToken: 'rollback-test' });
  createRoot(document.getElementById('root')!).render(
    <QueryClientProvider client={queryClient}><MemoryRouter initialEntries={['/delivery/' + input.delivery + '?id=' + encodeURIComponent(input.delivery)]}>
      <SessionMonitor><Notifications />
      <Routes><Route path="/delivery/:id" element={input.role === 'VOLUNTEER' ? <ActivePage /> : <ParticipantDetail role={input.role === 'DONOR' ? 'donor' : input.role === 'ORPHANAGE' ? 'orphanage' : 'admin'} />} /></Routes></SessionMonitor>
    </MemoryRouter></QueryClientProvider>,
  );
}
