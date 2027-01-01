export type WorkspaceRole = 'DONOR' | 'ORPHANAGE' | 'VOLUNTEER' | 'ADMIN';
export type WorkspaceTab = { label: string; icon: 'home' | 'clipboard' | 'plus-circle' | 'truck' | 'settings' | 'search' | 'radio' | 'users' | 'box'; href: string };
export const workspaceTabs: Record<WorkspaceRole, readonly WorkspaceTab[]> = {
  DONOR: [{ label: 'Home', icon: 'home', href: '/donor' }, { label: 'Requests', icon: 'clipboard', href: '/donor/activity?view=requests' }, { label: 'Donate', icon: 'plus-circle', href: '/donor/create' }, { label: 'Track', icon: 'truck', href: '/donor/activity?view=tracking' }, { label: 'Profile', icon: 'settings', href: '/donor/profile' }],
  ORPHANAGE: [{ label: 'Home', icon: 'home', href: '/orphanage' }, { label: 'Request food', icon: 'clipboard', href: '/orphanage/requests' }, { label: 'Discover Food', icon: 'search', href: '/orphanage/nearby' }, { label: 'Deliveries', icon: 'truck', href: '/orphanage/deliveries' }, { label: 'Profile', icon: 'settings', href: '/orphanage/profile' }],
  VOLUNTEER: [{ label: 'Home', icon: 'home', href: '/volunteer' }, { label: 'Tasks', icon: 'clipboard', href: '/volunteer/tasks' }, { label: 'Delivery', icon: 'truck', href: '/volunteer/delivery' }, { label: 'Devices', icon: 'radio', href: '/volunteer/monitoring' }, { label: 'Profile', icon: 'settings', href: '/volunteer/profile' }],
  ADMIN: [{ label: 'Home', icon: 'home', href: '/admin' }, { label: 'Users', icon: 'users', href: '/admin/users' }, { label: 'Donations', icon: 'box', href: '/admin/records?kind=donations' }, { label: 'Deliveries', icon: 'truck', href: '/admin/records?kind=deliveries' }, { label: 'Profile', icon: 'settings', href: '/admin/settings' }],
};
export function workspaceTabActive(tab: WorkspaceTab, path: string, params: { view?: string; kind?: string }) {
  const [pathname, query] = tab.href.split('?');
  if (pathname !== path) return false;
  if (!query) return true;
  const values = new URLSearchParams(query);
  return (!values.has('view') || values.get('view') === params.view) && (!values.has('kind') || values.get('kind') === params.kind);
}
export function unreadBadge(value: unknown) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) return undefined;
  return value > 99 ? '99+' : String(value);
}
export function workspaceGreeting(role: WorkspaceRole, hour: number) {
  return hour >= 5 && hour < 12 ? 'Good Morning' : hour >= 12 && hour < 17 ? 'Good Afternoon' : 'Good Evening';
}
export function showDonorDiscovery(view: string | undefined, showAllocations: boolean) {
  return view !== 'tracking' && !showAllocations;
}

export function workspaceHome(role: WorkspaceRole, path: string) {
  return path.replace(/\/$/, '') === `/${role.toLowerCase()}`;
}

export function workspacePageTitle(path: string, params: { view?: string; kind?: string; taskId?: string; id?: string; volunteer?: string }) {
 const part = path.split('/').filter(Boolean).at(-1) ?? '';
 const common: Record<string,string> = { notifications:'Notifications', profile:'Profile', requests:'Request food', nearby:'Discover food', deliveries:'Incoming deliveries', allocated:'Allocated donations', history:'Donation history', request:'Request details', food:'Food details', detail:'Food details', monitoring:'Device monitoring', tasks:params.taskId?'Food details':'Available tasks', users:params.volunteer?'Volunteers':'User management', settings:'Account settings', safety:'Safety review', device:'Device details', devices:'IoT devices', account:'Account details', record:'Food details', create:params.id?'Edit donation':'Create donation', activity:params.view==='tracking'?'Delivery tracking':'Incoming food requests', records:params.kind==='deliveries'?'Deliveries':params.kind==='requests'?'Food requests':'Food donations' };
 if (part === 'history' && path.startsWith('/donor/') && params.view === 'donations') return 'My donations';
 if (part === 'history' && path.startsWith('/volunteer/')) return 'Delivery history';
 return common[part] ?? 'FoodGuard';
}
