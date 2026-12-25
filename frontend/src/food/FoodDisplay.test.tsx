import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { FoodCard, FoodDetails } from './FoodDisplay';
import { accountClient } from '../auth/api';
import { useAuth } from '../auth/store';
import { clearProtectedImages, invalidateProtectedImages } from '../lib/protected-image';
import { ProfileAvatar } from '../auth/ProfileAvatar';
import { PrivatePhoto } from './shared';
import { StrictMode } from 'react';
const published = { description: 'Biryani', category: 'COOKED', quantity: '10', unit: 'KG', foodTags: ['Cooked Food'], allergens: ['MILK', 'UNKNOWN'], preparedAt: '2026-12-17T12:43:00Z', useBy: '2026-12-18T14:43:00Z', status: 'IN_TRANSIT', distanceM: 1600 };
const legacy = { ...published, storageHistory: 'Chilled in sealed containers' };
beforeEach(() => { useAuth.setState({ user: { id: 'account', role: 'DONOR', approval: 'APPROVED', verified: true }, accessToken: 'test' }); });
afterEach(() => { cleanup(); clearProtectedImages(); useAuth.setState({ user: null, accessToken: null }); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
it.each([
  ['Puchalapalli Sundaraiah Park, Pontinamallayyapalem - 530041, India', 'Pontinamallayyapalem'],
  ['AY Sweets & Bakery, Service Road, Sanghivalasa, Tagarapuvalasa', 'Sanghivalasa'],
  ['ANITS ACADEMIC BLOCK, Tallavalasa - 531162, AP, India', 'Tallavalasa'],
  ['Pedderu Right Main Canal, Ravipalem - 531025, AP, India', 'Ravipalem'],
  ['42 Main Street, Near the market', '42 Main Street, Near the market'],
  ['Shop 12, Andhra Pradesh, India', 'Shop 12, Andhra Pradesh, India'],
  ['Shop 12, 531162, India', 'Shop 12, 531162, India'],
])('shows a safe compact pickup for %s', (address, expected) => {
  const view = render(<MemoryRouter><FoodCard food={{ ...published, pickupAddress: address }} /></MemoryRouter>);
  expect(screen.getByText(expected)).toBeTruthy();
  view.rerender(<MemoryRouter><FoodDetails food={{ ...published, pickupAddress: address }} /></MemoryRouter>);
  expect(screen.getByText(address)).toBeTruthy();
});
it('uses an explicitly labelled locality and preserves the full address in details', () => {
  const address = 'Shop 12, Main Street, City: Visakhapatnam, Andhra Pradesh';
  const view = render(<MemoryRouter><FoodCard food={{ ...published, pickupAddress: address }} /></MemoryRouter>);
  expect(screen.getByText('Visakhapatnam')).toBeTruthy();
  view.rerender(<MemoryRouter><FoodDetails food={{ ...published, pickupAddress: address }} /></MemoryRouter>);
  expect(screen.getByText(address)).toBeTruthy();
  view.rerender(<MemoryRouter><FoodCard food={{ ...published, pickupAddress: 'Shop 12, Main Street' }} /></MemoryRouter>);
  expect(screen.getByText('Shop 12, Main Street')).toBeTruthy();
});
it('shows the missing-photo placeholder only when no photo is provided', () => {
  vi.spyOn(accountClient, 'get').mockImplementation(() => new Promise(() => {}));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(<QueryClientProvider client={client}><MemoryRouter><FoodCard food={published} /></MemoryRouter></QueryClientProvider>);
  expect(screen.getByText('Food photo not provided')).toBeTruthy();
  view.rerender(<QueryClientProvider client={client}><MemoryRouter><FoodCard food={{ ...published, photoId: 'photo' }} /></MemoryRouter></QueryClientProvider>);
  expect(screen.queryByText('Food photo not provided')).toBeNull();
  client.clear();
});
it('requests a protected card photo only when the card approaches the viewport', async () => {
  let notify: IntersectionObserverCallback = () => {};
  vi.stubGlobal('IntersectionObserver', class {
    constructor(callback: IntersectionObserverCallback) { notify = callback; }
    observe() {}
    disconnect() {}
  });
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = vi.fn(() => 'blob:food');
    static revokeObjectURL = vi.fn();
  });
  const photo = vi.spyOn(accountClient, 'get').mockResolvedValue({ data: new Blob(['image']), status: 200, headers: { etag: 'W/"v1"' } });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><MemoryRouter><FoodCard food={{ ...published, photoId: 'photo' }} /></MemoryRouter></QueryClientProvider>);
  expect(photo).not.toHaveBeenCalled();
  act(() => notify([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver));
  await waitFor(() => expect(photo).toHaveBeenCalledTimes(1));
  expect(await screen.findByAltText('Donor-provided food photo')).toBeTruthy();
});
it('shares concurrent thumbnail requests and hides an image after access is denied', async () => {
  vi.stubGlobal('IntersectionObserver', undefined);
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = vi.fn(() => 'blob:food');
    static revokeObjectURL = vi.fn();
  });
  const denied = Object.assign(new Error('Forbidden'), { isAxiosError: true, response: { status: 403 } });
  const photo = vi.spyOn(accountClient, 'get').mockResolvedValueOnce({ data: new Blob(['image']), status: 200, headers: { etag: 'W/"v1"' } }).mockRejectedValueOnce(denied);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const food = { ...published, photoId: 'photo' };
  render(<QueryClientProvider client={client}><MemoryRouter><FoodCard food={food} /><FoodCard food={food} /></MemoryRouter></QueryClientProvider>);
  await waitFor(() => expect(screen.getAllByAltText('Donor-provided food photo')).toHaveLength(2));
  expect(photo).toHaveBeenCalledTimes(1);
  await act(() => client.invalidateQueries({ queryKey: ['private', 'food', 'photo', 'photo'] }));
  await waitFor(() => expect(screen.queryAllByAltText('Donor-provided food photo')).toHaveLength(0));
  expect(photo).toHaveBeenCalledTimes(2);
});
it('immediately reuses a still-authorized image without a request when navigating back', async () => {
  vi.stubGlobal('IntersectionObserver', undefined);
  const create = vi.fn(() => 'blob:shared'); const revoke = vi.fn();
  vi.stubGlobal('URL', class extends URL { static createObjectURL = create; static revokeObjectURL = revoke; });
  const photo = vi.spyOn(accountClient, 'get').mockResolvedValueOnce({ data: new Blob(['protected']), status: 200, headers: { etag: 'W/"v1"' } });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const content = <QueryClientProvider client={client}><MemoryRouter><FoodCard food={{ ...published, photoId: 'photo' }} /></MemoryRouter></QueryClientProvider>;
  const first = render(content);
  expect((await screen.findByAltText('Donor-provided food photo')).getAttribute('src')).toBe('blob:shared');
  first.unmount();
  expect(revoke).not.toHaveBeenCalled();
  render(content);
  expect(screen.getByAltText('Donor-provided food photo').getAttribute('src')).toBe('blob:shared');
  expect(photo).toHaveBeenCalledTimes(1);
  expect(create).toHaveBeenCalledTimes(1);
  act(() => useAuth.setState({ user: null, accessToken: null }));
  expect(revoke).toHaveBeenCalledWith('blob:shared');
  expect(screen.queryByAltText('Donor-provided food photo')).toBeNull();
});
it('shows a cached image immediately when a lazy card becomes visible', async () => {
  vi.stubGlobal('URL', class extends URL { static createObjectURL = vi.fn(() => 'blob:cached'); static revokeObjectURL = vi.fn(); });
  const photo = vi.spyOn(accountClient, 'get').mockResolvedValue({ data: new Blob(['image']), status: 200, headers: { etag: 'W/"v1"' } });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const content = (enabled: boolean) => <QueryClientProvider client={client}><PrivatePhoto id="photo" width={640} enabled={enabled} /></QueryClientProvider>;
  const first = render(content(true));
  await screen.findByAltText('Donor-provided food photo'); first.unmount();
  await waitFor(() => expect(client.getQueryCache().getAll()).toHaveLength(0));
  const second = render(content(false));
  expect(screen.queryByAltText('Donor-provided food photo')).toBeNull();
  second.rerender(content(true));
  expect(screen.getByAltText('Donor-provided food photo').getAttribute('src')).toBe('blob:cached');
  expect(photo).toHaveBeenCalledTimes(1);
});
it('keeps a visible card image immediate across remount and responsive width selection', async () => {
  vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('devicePixelRatio', 2);
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ x: 0, y: 0, top: 0, left: 0, right: 300, bottom: 170, width: 300, height: 170, toJSON: () => ({}) });
  vi.stubGlobal('URL', class extends URL { static createObjectURL = vi.fn(() => 'blob:card'); static revokeObjectURL = vi.fn(); });
  const photo = vi.spyOn(accountClient, 'get').mockResolvedValue({ data: new Blob(['image']), status: 200, headers: { etag: 'W/"v1"' } });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const content = <QueryClientProvider client={client}><MemoryRouter><FoodCard food={{ ...published, photoId: 'photo' }} /></MemoryRouter></QueryClientProvider>;
  const first = render(content); await screen.findByAltText('Donor-provided food photo'); first.unmount();
  render(content);
  expect(screen.getByAltText('Donor-provided food photo').getAttribute('src')).toBe('blob:card');
  expect(photo).toHaveBeenCalledTimes(1);
});
it('requires a new authorization check once a cached grant expires', async () => {
  vi.stubGlobal('IntersectionObserver', undefined);
  vi.stubGlobal('URL', class extends URL { static createObjectURL = vi.fn(() => 'blob:shared'); static revokeObjectURL = vi.fn(); });
  let resolveCheck!: (response: { status: number; data: Blob; headers: object }) => void;
  const photo = vi.spyOn(accountClient, 'get').mockResolvedValueOnce({ data: new Blob(['protected']), status: 200, headers: { etag: 'W/"v1"' } })
    .mockImplementationOnce(() => new Promise(resolve => { resolveCheck = resolve; }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const content = <QueryClientProvider client={client}><MemoryRouter><FoodCard food={{ ...published, photoId: 'photo' }} /></MemoryRouter></QueryClientProvider>;
  const first = render(content); await screen.findByAltText('Donor-provided food photo'); first.unmount();
  const later = Date.now() + 16000; vi.spyOn(Date, 'now').mockReturnValue(later);
  render(content);
  await waitFor(() => expect(photo).toHaveBeenCalledTimes(2));
  expect(screen.queryByAltText('Donor-provided food photo')).toBeNull();
  expect(photo.mock.calls[1][1]?.headers).toMatchObject({ 'If-None-Match': 'W/"v1"' });
  await act(async () => resolveCheck({ status: 304, data: new Blob(), headers: {} }));
  expect((await screen.findByAltText('Donor-provided food photo')).getAttribute('src')).toBe('blob:shared');
});
it('does not show a cached image when revalidation denies access', async () => {
  vi.stubGlobal('IntersectionObserver', undefined);
  const revoke = vi.fn();
  vi.stubGlobal('URL', class extends URL { static createObjectURL = vi.fn(() => 'blob:private'); static revokeObjectURL = revoke; });
  const denied = Object.assign(new Error('Forbidden'), { isAxiosError: true, response: { status: 403 } });
  const photo = vi.spyOn(accountClient, 'get').mockResolvedValueOnce({ data: new Blob(['private']), status: 200, headers: { etag: 'W/"v1"' } }).mockRejectedValueOnce(denied);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const content = <QueryClientProvider client={client}><MemoryRouter><FoodCard food={{ ...published, photoId: 'photo' }} /></MemoryRouter></QueryClientProvider>;
  const first = render(content); await screen.findByAltText('Donor-provided food photo'); first.unmount();
  const later = Date.now() + 16000; vi.spyOn(Date, 'now').mockReturnValue(later);
  render(content);
  await waitFor(() => expect(photo).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(screen.queryByAltText('Donor-provided food photo')).toBeNull());
  expect(revoke).toHaveBeenCalledWith('blob:private');
});
it('keeps an authorized image visible while a background revalidation is pending', async () => {
  vi.stubGlobal('IntersectionObserver', undefined);
  vi.stubGlobal('URL', class extends URL { static createObjectURL = vi.fn(() => 'blob:private'); static revokeObjectURL = vi.fn(); });
  let resolveCheck!: (response: { status: number; data: Blob; headers: object }) => void;
  const photo = vi.spyOn(accountClient, 'get').mockResolvedValueOnce({ data: new Blob(['private']), status: 200, headers: { etag: 'W/"v1"' } })
    .mockImplementationOnce(() => new Promise(resolve => { resolveCheck = resolve; }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><MemoryRouter><FoodCard food={{ ...published, photoId: 'photo' }} /></MemoryRouter></QueryClientProvider>);
  await screen.findByAltText('Donor-provided food photo');
  let refresh!: Promise<void>;
  act(() => { refresh = client.invalidateQueries({ queryKey: ['private', 'food', 'photo', 'photo'] }); });
  await waitFor(() => expect(photo).toHaveBeenCalledTimes(2));
  expect(screen.getByAltText('Donor-provided food photo').getAttribute('src')).toBe('blob:private');
  await act(async () => { resolveCheck({ status: 304, data: new Blob(), headers: {} }); await refresh; });
  expect(screen.getByAltText('Donor-provided food photo').getAttribute('src')).toBe('blob:private');
});
it('retains a still-authorized image through a temporary revalidation failure', async () => {
  vi.stubGlobal('URL', class extends URL { static createObjectURL = vi.fn(() => 'blob:private'); static revokeObjectURL = vi.fn(); });
  const unavailable = Object.assign(new Error('Unavailable'), { isAxiosError: true, response: { status: 503 } });
  const photo = vi.spyOn(accountClient, 'get').mockResolvedValueOnce({ data: new Blob(['private']), status: 200, headers: { etag: 'W/"v1"' } }).mockRejectedValueOnce(unavailable);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><PrivatePhoto id="photo" width={640} /></QueryClientProvider>);
  await screen.findByAltText('Donor-provided food photo');
  await act(() => client.invalidateQueries({ queryKey: ['private', 'food', 'photo', 'photo'] }));
  expect(photo).toHaveBeenCalledTimes(2);
  await waitFor(() => expect(client.getQueryCache().getAll().some(query => query.state.status === 'error')).toBe(true));
  expect(screen.getByAltText('Donor-provided food photo').getAttribute('src')).toBe('blob:private');
});
it('renews the grant early enough to keep an image visible during a slow check', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('URL', class extends URL { static createObjectURL = vi.fn(() => 'blob:private'); static revokeObjectURL = vi.fn(); });
  const photo = vi.spyOn(accountClient, 'get').mockResolvedValueOnce({ data: new Blob(['private']), status: 200, headers: { etag: 'W/"v1"' } })
    .mockImplementationOnce(() => new Promise(resolve => setTimeout(() => resolve({ status: 304, data: new Blob(), headers: {} }), 4000)));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><PrivatePhoto id="photo" width={640} /></QueryClientProvider>);
  await act(async () => { await vi.advanceTimersByTimeAsync(10); });
  expect(screen.getByAltText('Donor-provided food photo').getAttribute('src')).toBe('blob:private');
  await act(async () => { await vi.advanceTimersByTimeAsync(8000); });
  expect(photo).toHaveBeenCalledTimes(2);
  expect(screen.getByAltText('Donor-provided food photo').getAttribute('src')).toBe('blob:private');
  await act(async () => { await vi.advanceTimersByTimeAsync(7000); });
  expect(screen.getByAltText('Donor-provided food photo').getAttribute('src')).toBe('blob:private');
});
it('hides an image if its grant expires before access can be rechecked', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('URL', class extends URL { static createObjectURL = vi.fn(() => 'blob:private'); static revokeObjectURL = vi.fn(); });
  vi.spyOn(accountClient, 'get').mockResolvedValueOnce({ data: new Blob(['private']), status: 200, headers: { etag: 'W/"v1"' } })
    .mockImplementationOnce(() => new Promise(() => {}));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><PrivatePhoto id="photo" width={640} /></QueryClientProvider>);
  await act(async () => { await vi.advanceTimersByTimeAsync(10); });
  expect(screen.getByAltText('Donor-provided food photo')).toBeTruthy();
  await act(async () => { await vi.advanceTimersByTimeAsync(15001); });
  expect(screen.queryByAltText('Donor-provided food photo')).toBeNull();
});
it('reuses an authorized rendition while a different image size loads', async () => {
  const create = vi.fn().mockReturnValueOnce('blob:small').mockReturnValueOnce('blob:large');
  vi.stubGlobal('URL', class extends URL { static createObjectURL = create; static revokeObjectURL = vi.fn(); });
  let resolveImage!: (response: { status: number; data: Blob; headers: object }) => void;
  const photo = vi.spyOn(accountClient, 'get').mockResolvedValueOnce({ data: new Blob(['small']), status: 200, headers: { etag: 'W/"small"' } })
    .mockImplementationOnce(() => new Promise(resolve => { resolveImage = resolve; }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const content = (width: 640 | 960) => <QueryClientProvider client={client}><PrivatePhoto id="photo" width={width} /></QueryClientProvider>;
  const view = render(content(640));
  expect((await screen.findByAltText('Donor-provided food photo')).getAttribute('src')).toBe('blob:small');
  view.rerender(content(960));
  expect(screen.getByAltText('Donor-provided food photo').getAttribute('src')).toBe('blob:small');
  await waitFor(() => expect(photo).toHaveBeenCalledTimes(2));
  await act(async () => resolveImage({ status: 200, data: new Blob(['large']), headers: { etag: 'W/"large"' } }));
  await waitFor(() => expect(screen.getByAltText('Donor-provided food photo').getAttribute('src')).toBe('blob:large'));
});
it('immediately reuses the authorized profile avatar after remounting', async () => {
  vi.stubGlobal('URL', class extends URL { static createObjectURL = vi.fn(() => 'blob:profile'); static revokeObjectURL = vi.fn(); });
  const image = vi.spyOn(accountClient, 'get').mockResolvedValue({ data: new Blob(['profile']), status: 200, headers: { etag: 'W/"profile"' } });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const content = <QueryClientProvider client={client}><ProfileAvatar name="Example User" imageUrl="available" className="avatar" /></QueryClientProvider>;
  const first = render(content);
  await waitFor(() => expect(first.container.querySelector('img')?.getAttribute('src')).toBe('blob:profile'));
  first.unmount();
  const second = render(content);
  expect(second.container.querySelector('img')?.getAttribute('src')).toBe('blob:profile');
  expect(image).toHaveBeenCalledTimes(1);
});
it('retains a grant when optional account fields are omitted and clears it on suspension', async () => {
  const revoke = vi.fn();
  vi.stubGlobal('URL', class extends URL { static createObjectURL = vi.fn(() => 'blob:profile'); static revokeObjectURL = revoke; });
  const image = vi.spyOn(accountClient, 'get').mockResolvedValue({ data: new Blob(['profile']), status: 200, headers: { etag: 'W/"profile"' } });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const user = { id: 'account', role: 'DONOR' as const, approval: 'APPROVED' as const, verified: true, operational: true, policyAccepted: true };
  act(() => useAuth.setState({ user }));
  const view = render(<QueryClientProvider client={client}><ProfileAvatar name="Example User" imageUrl="available" className="avatar" /></QueryClientProvider>);
  await waitFor(() => expect(view.container.querySelector('img')?.getAttribute('src')).toBe('blob:profile'));
  act(() => useAuth.setState({ user: { id: user.id, role: user.role, approval: user.approval, verified: true, operational: true } }));
  expect(view.container.querySelector('img')?.getAttribute('src')).toBe('blob:profile');
  expect(revoke).not.toHaveBeenCalled(); expect(image).toHaveBeenCalledTimes(1);
  act(() => useAuth.setState({ user: { ...user, approval: 'SUSPENDED' } }));
  expect(revoke).toHaveBeenCalledWith('blob:profile');
  expect(view.container.querySelector('img')).toBeNull();
});
it('loads an original-size image when no cached rendition exists', async () => {
  vi.stubGlobal('URL', class extends URL { static createObjectURL = vi.fn(() => 'blob:original'); static revokeObjectURL = vi.fn(); });
  vi.spyOn(accountClient, 'get').mockResolvedValue({ data: new Blob(['original']), status: 200, headers: { etag: 'W/"original"' } });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><PrivatePhoto id="photo" /></QueryClientProvider>);
  expect((await screen.findByAltText('Donor-provided food photo')).getAttribute('src')).toBe('blob:original');
});
it('clears image bytes on account switching before the new account is authorized', async () => {
  vi.stubGlobal('IntersectionObserver', undefined);
  const create = vi.fn().mockReturnValueOnce('blob:first').mockReturnValueOnce('blob:second'); const revoke = vi.fn();
  vi.stubGlobal('URL', class extends URL { static createObjectURL = create; static revokeObjectURL = revoke; });
  let resolveCheck!: (response: { status: number; data: Blob; headers: object }) => void;
  const photo = vi.spyOn(accountClient, 'get').mockResolvedValueOnce({ data: new Blob(['first']), status: 200, headers: { etag: 'W/"v1"' } })
    .mockImplementationOnce(() => new Promise(resolve => { resolveCheck = resolve; }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><MemoryRouter><FoodCard food={{ ...published, photoId: 'photo' }} /></MemoryRouter></QueryClientProvider>);
  expect((await screen.findByAltText('Donor-provided food photo')).getAttribute('src')).toBe('blob:first');
  act(() => useAuth.setState({ user: { id: 'other', role: 'DONOR', approval: 'APPROVED', verified: true }, accessToken: 'other-token' }));
  await waitFor(() => expect(photo).toHaveBeenCalledTimes(2));
  expect(revoke).toHaveBeenCalledWith('blob:first');
  expect(screen.queryByAltText('Donor-provided food photo')).toBeNull();
  expect(photo.mock.calls[1][1]?.headers).toBeUndefined();
  await act(async () => resolveCheck({ status: 200, data: new Blob(['second']), headers: { etag: 'W/"v2"' } }));
  expect((await screen.findByAltText('Donor-provided food photo')).getAttribute('src')).toBe('blob:second');
});
it('drops a profile image immediately when it is replaced', async () => {
  const create = vi.fn().mockReturnValueOnce('blob:old-profile').mockReturnValueOnce('blob:new-profile'); const revoke = vi.fn();
  vi.stubGlobal('URL', class extends URL { static createObjectURL = create; static revokeObjectURL = revoke; });
  const image = vi.spyOn(accountClient, 'get').mockResolvedValueOnce({ data: new Blob(['old']), status: 200, headers: { etag: 'W/"old"' } })
    .mockResolvedValueOnce({ data: new Blob(['new']), status: 200, headers: { etag: 'W/"new"' } });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(<QueryClientProvider client={client}><ProfileAvatar name="Example User" imageUrl="available" className="avatar" /></QueryClientProvider>);
  await waitFor(() => expect(view.container.querySelector('img')?.getAttribute('src')).toBe('blob:old-profile'));
  await act(async () => { invalidateProtectedImages('profile'); await client.invalidateQueries({ queryKey: ['private', 'profile-image'] }); });
  expect(revoke).toHaveBeenCalledWith('blob:old-profile');
  await waitFor(() => expect(view.container.querySelector('img')?.getAttribute('src')).toBe('blob:new-profile'));
  expect(image.mock.calls[1][1]?.headers).toBeUndefined();
});
it('keeps profile image hooks stable when the image becomes available or is removed', async () => {
  vi.stubGlobal('URL', class extends URL { static createObjectURL = vi.fn(() => 'blob:profile'); static revokeObjectURL = vi.fn(); });
  vi.spyOn(accountClient, 'get').mockResolvedValue({ data: new Blob(['profile']), status: 200, headers: { etag: 'W/"profile"' } });
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const avatar = (imageUrl: string | null) => <StrictMode><QueryClientProvider client={client}><ProfileAvatar name="Example User" imageUrl={imageUrl} className="avatar" /></QueryClientProvider></StrictMode>;
  const view = render(avatar(null));
  expect(view.container.querySelector('img')).toBeNull();
  view.rerender(avatar('available'));
  await waitFor(() => expect(view.container.querySelector('img')?.getAttribute('src')).toBe('blob:profile'));
  view.rerender(avatar(null));
  expect(view.container.querySelector('img')).toBeNull();
  expect(errors).not.toHaveBeenCalled();
});
it('bounds the cache without revoking an image that is still mounted', async () => {
  let serial = 0; const revoke = vi.fn();
  vi.stubGlobal('URL', class extends URL { static createObjectURL = vi.fn(() => `blob:${++serial}`); static revokeObjectURL = revoke; });
  vi.spyOn(accountClient, 'get').mockImplementation(async () => ({ data: new Blob(['image']), status: 200, headers: { etag: 'W/"v1"' } }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(<QueryClientProvider client={client}>{Array.from({ length: 65 }, (_, i) => <PrivatePhoto key={i} id={`photo-${i}`} width={160} />)}</QueryClientProvider>);
  await waitFor(() => expect(screen.getAllByAltText('Donor-provided food photo')).toHaveLength(65));
  expect(revoke).not.toHaveBeenCalled();
  view.unmount();
  await waitFor(() => expect(revoke).toHaveBeenCalledTimes(1), { timeout: 2500 });
  clearProtectedImages();
  expect(revoke).toHaveBeenCalledTimes(65);
});
it('grays out cards as their use-by time passes and honors expired status', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-18T14:42:59Z'));
  const view = render(<MemoryRouter><FoodCard food={published} /></MemoryRouter>);
  expect(view.container.querySelector('.food-display--expired')).toBeNull();
  expect(view.container.querySelector('.food-card-expired-notice')).toBeNull();
  act(() => vi.advanceTimersByTime(1000));
  expect(view.container.querySelector('.food-display--expired')).toBeTruthy();
  expect(screen.getByText('Use-by passed')).toBeTruthy();
  view.rerender(<MemoryRouter><FoodDetails food={{ ...published, status: 'EXPIRED', useBy: '2099-01-01T00:00:00Z' }} /></MemoryRouter>);
  expect(view.container.querySelector('.food-display--expired')).toBeTruthy();
});
it.each(['DELIVERED', 'DISTRIBUTED'])('keeps expired %s food photos in color', status => {
  const food = { ...published, status, useBy: '2000-01-01T00:00:00Z' };
  const view = render(<MemoryRouter><FoodCard food={food} /><FoodDetails food={food} /></MemoryRouter>);
  expect(view.container.querySelectorAll('.food-display--expired.food-display--completed')).toHaveLength(2);
});
it('keeps historical allergen and storage declarations out of the details UI', () => {
  render(<MemoryRouter><FoodDetails food={legacy} /></MemoryRouter>);
  expect(screen.queryByText('Donor-declared allergens')).toBeNull();
  expect(screen.queryByText('Storage history')).toBeNull();
  expect(screen.queryByText('Chilled in sealed containers')).toBeNull();
});
it.each(['donor', 'orphanage', 'volunteer', 'admin'])('preserves donor information and exact destination for %s', role => {
  render(<MemoryRouter><FoodCard food={legacy} href={`/${role}/deliveries/exact-delivery`} /></MemoryRouter>);
  for (const text of ['Biryani', 'Cooked', '10 kg', 'Cooked Food', 'In transit', '1.6 km away']) expect(screen.getByText(text)).toBeTruthy();
  expect(screen.getByRole('link', { name: 'View details' }).getAttribute('href')).toBe(`/${role}/deliveries/exact-delivery`);
  expect(screen.queryByText('Contains: Milk')).toBeNull();
  expect(screen.queryByText('Allergens')).toBeNull();
  expect(screen.queryByText('Storage history')).toBeNull();
  expect(screen.queryByText('Chilled in sealed containers')).toBeNull();
});
it('preserves actual status alongside expiry and safety warning', () => {
  render(<MemoryRouter><FoodDetails food={{ ...published, useBy: '2000-01-01T00:00:00Z', status: 'HOLD' }} /></MemoryRouter>);
  expect(screen.getByText('On Hold')).toBeTruthy();
  expect(screen.getByText('Declared use-by time passed')).toBeTruthy();
  expect(screen.getByText('Food safety verification required before distribution.')).toBeTruthy();
});
it('only shows authorized pickup data and supplied actions', () => {
  const view = render(<MemoryRouter><FoodDetails food={published}><button>Verify pickup</button></FoodDetails></MemoryRouter>);
  expect(screen.queryByText('Pickup')).toBeNull();
  expect(screen.getByRole('button', { name: 'Verify pickup' })).toBeTruthy();
  view.rerender(<MemoryRouter><FoodDetails food={{ ...published, pickupAddress: 'Authorized pickup address' }} /></MemoryRouter>);
  expect(screen.getByText('Authorized pickup address')).toBeTruthy();
  expect(screen.queryByRole('button')).toBeNull();
});
