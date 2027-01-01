import { Pressable, SafeAreaView, ScrollView, Text, View, KeyboardAvoidingView } from '@/components/foodguard/ThemedNative';
import { AccessibilityInfo, Animated, AppState, Image, Modal } from 'react-native';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type PropsWithChildren } from 'react';
import { router, useFocusEffect, useLocalSearchParams, usePathname, type Href } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Feather } from '@/components/foodguard/ThemedFeather';
import { WebIcon } from '@/components/foodguard/AuthAppearance';
import { useResource } from '@/components/foodguard/DonorUI';
import { apiRoot } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useFoodguardAppearance } from '@/lib/appearance';
import { useRealtime } from '@/lib/realtime';
import { unreadBadge, workspaceGreeting, workspaceHome, workspacePageTitle, workspaceTabActive, workspaceTabs, type WorkspaceRole, type WorkspaceTab } from '@/lib/workspace-navigation';
import { WorkspaceUpdatesContext } from '@/lib/workspace-updates';
import { ProfileSheet } from './ProfileSheet';
import { clearProfileReturn, rememberProfileOrigin, takeProfileReturn } from '@/lib/profile-return';

const NavigationFullscreenContext = createContext<(value: boolean) => void>(() => {});
export const useNavigationFullscreen = () => useContext(NavigationFullscreenContext);

type Profile = { displayName: string; imageUrl?: string | null };
const inboxRoutes: Record<WorkspaceRole, Href> = { DONOR: '/donor/notifications', ORPHANAGE: '/orphanage/notifications', VOLUNTEER: '/volunteer/notifications', ADMIN: '/admin/notifications' };
const adminLinks = [
  { label: 'Dashboard', icon: 'home', href: '/admin' },
  { label: 'User management', icon: 'users', href: '/admin/users' },
  { label: 'Food donations', icon: 'box', href: '/admin/records?kind=donations' },
  { label: 'Food requests', icon: 'clipboard', href: '/admin/records?kind=requests' },
  { label: 'Volunteers', icon: 'users', href: '/admin/users?volunteer=true' },
  { label: 'Deliveries', icon: 'truck', href: '/admin/records?kind=deliveries' },
  { label: 'Notifications', icon: 'bell', href: '/admin/notifications' },
  { label: 'IoT devices', icon: 'radio', href: '/admin/devices' },
  { label: 'Settings', icon: 'settings', href: '/admin/settings' },
] as const;
function adminPhotoBlocked(role: WorkspaceRole) {
  if (role !== 'ADMIN') return false;
  try { return /\.trycloudflare\.com$/i.test(new URL(apiRoot()).hostname); }
  catch { return true; }
}
export function WorkspaceShell({ role, children }: PropsWithChildren<{ role: WorkspaceRole }>) {
  const { request, user } = useAuth();
  const { dark } = useFoodguardAppearance();
  const workspaceDark = dark;
  const socket = useRealtime();
  const path = usePathname();
  const params = useLocalSearchParams<{ view?: string; kind?: string; taskId?: string; id?: string; volunteer?: string }>();
  const home = workspaceHome(role, path);
  const [navigationFullscreen, setNavigationFullscreen] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [greeting, setGreeting] = useState(() => {
    const hour = new Date().getHours();
    return workspaceGreeting(role, hour) + ',';
  });
  useEffect(() => {
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      if (timeout) clearTimeout(timeout);
      const now = new Date();
      const hour = now.getHours();
      setGreeting(workspaceGreeting(role, hour) + ',');
      const next = new Date(now);
      if (hour >= 17) next.setDate(next.getDate() + 1);
      next.setHours(hour < 5 || hour >= 17 ? 5 : hour < 12 ? 12 : 17, 0, 0, 0);
      timeout = setTimeout(refresh, Math.max(1, next.getTime() - now.getTime()));
    };
    refresh();
    const listener = AppState.addEventListener('change', state => { if (state === 'active') refresh(); });
    return () => { if (timeout) clearTimeout(timeout); listener.remove(); };
  }, [role]);
  const [profileOpen, setProfileOpen] = useState(false);
  useFocusEffect(useCallback(() => { if (takeProfileReturn(path)) setProfileOpen(true); }, [path]));
  const [avatarHidden, setAvatarHidden] = useState(false);
  const profile = useResource(useCallback(() => request<{ data: Profile }>('/v1/me/profile'), [request]), true, '/v1/me/profile');
  const hasImage = !!profile.value?.data.imageUrl;
  const blockedPhoto = adminPhotoBlocked(role);
  const photo = useResource(useCallback(() => hasImage && !blockedPhoto ? request<string>('/v1/me/profile/image?width=256') : Promise.resolve(undefined), [request, hasImage, blockedPhoto]), true, hasImage && !blockedPhoto ? '/v1/me/profile/image?width=256' : undefined);
  const inbox = useResource(useCallback(() => request<{ data: { unread: number } }>('/v1/notifications?limit=1'), [request]), true, '/v1/notifications?limit=1');
  const inboxRetry = useRef(inbox.retry), profileRetry = useRef(profile.retry), photoRetry = useRef(photo.retry);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => { inboxRetry.current = inbox.retry; profileRetry.current = profile.retry; photoRetry.current = photo.retry; }, [inbox.retry, profile.retry, photo.retry]);
  const refreshInbox = useCallback(() => { if (timer.current) clearTimeout(timer.current); timer.current = setTimeout(() => { timer.current = undefined; inboxRetry.current(); }, 250); }, []);
  const refreshProfile = useCallback((imageChange?: 'updated' | 'removed') => { profileRetry.current(); if (imageChange === 'removed') setAvatarHidden(true); else if (imageChange === 'updated') { setAvatarHidden(false); photoRetry.current(); } }, []);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  useEffect(() => {
    if (!socket || !user?.id) return;
    const notification = (event: { ownerId?: string }) => { if (event.ownerId === user.id) refreshInbox(); };
    socket.on('notification-created', notification); socket.on('connect', refreshInbox);
    return () => { socket.off('notification-created', notification); socket.off('connect', refreshInbox); };
  }, [socket, user?.id, refreshInbox]);
  const name = profile.value?.data.displayName?.trim() || 'Account';
  const image = hasImage && !blockedPhoto && !avatarHidden ? photo.value : undefined;
  const updates = useMemo(() => ({ refreshInbox, refreshProfile, sharedAvatar: true, avatar: image, avatarError: photo.error || profile.error, profileName: profile.value?.data.displayName }), [refreshInbox, refreshProfile, image, photo.error, profile.error, profile.value?.data.displayName]);
  const content = role === 'DONOR' ? <KeyboardAvoidingView behavior="height" style={{ flex: 1, backgroundColor: dark ? '#0C0D0E' : '#f7f9f5' }}>{children}</KeyboardAvoidingView> : <View style={{ flex: 1, backgroundColor: dark ? '#0C0D0E' : '#f7f9f5' }}>{children}</View>;
  return <NavigationFullscreenContext.Provider value={setNavigationFullscreen}><WorkspaceUpdatesContext.Provider value={updates}><SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: workspaceDark ? '#0C0D0E' : '#f7f9f5' }}><StatusBar style={dark ? 'light' : 'dark'} />
    {navigationFullscreen && path === '/volunteer/delivery' ? null : <WorkspaceHeader home={home} dark={dark} role={role} canGoBack={['/donor/detail','/orphanage/food','/admin/record'].includes(path) || (path === '/volunteer/tasks' && !!params.taskId)} onBack={() => router.canGoBack() ? router.back() : router.navigate(('/' + role.toLowerCase()) as Href)} title={workspacePageTitle(path, params)} greeting={greeting} name={name} image={image} unread={inbox.value?.data.unread} onMenu={() => setDrawer(true)} onNotifications={() => router.push(inboxRoutes[role])} onProfile={() => setProfileOpen(true)} />}

    {content}
    {!(navigationFullscreen && path === '/volunteer/delivery') && <SafeAreaView edges={['bottom']} style={{ backgroundColor: workspaceDark ? '#0C0D0E' : '#fffef9' }}><View accessibilityRole="tablist" style={{ flexDirection: 'row', backgroundColor: workspaceDark ? '#0C0D0E' : '#fffef9', borderTopWidth: 1, borderColor: dark ? '#26352F' : '#e4e0cf', paddingHorizontal: 4, paddingVertical: 6 }}>
      {workspaceTabs[role].map(tab => <NavigationTab key={tab.label} tab={tab} dark={dark} selected={workspaceTabActive(tab, role === 'DONOR' && path === '/account/security' ? '/donor/profile' : path, params)} onPress={() => tab.label === 'Profile' ? setProfileOpen(true) : router.navigate(tab.href as Href)} />)}
    </View></SafeAreaView>}
    <ProfileSheet visible={profileOpen} onClose={() => { clearProfileReturn(); setProfileOpen(false); }} onNavigate={() => { rememberProfileOrigin(path); setProfileOpen(false); }} role={role} name={name} image={image} />
    {role === 'ADMIN' && <Modal visible={drawer} transparent animationType="slide" onRequestClose={() => setDrawer(false)}><View style={{ flex: 1, flexDirection: 'row', backgroundColor: 'rgba(0, 0, 0, 0.65)' }}><View style={{ width: '82%', maxWidth: 320, backgroundColor: dark ? '#1C1C1E' : '#145b36', padding: 16 }}><View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52 }}><WebIcon name="heart-handshake" color="#fff" size={26} /><Text style={{ flex: 1, color: '#fff', fontFamily: 'Jakarta-Bold', fontSize: 17 }}>FoodGuard</Text><Pressable accessibilityRole="button" accessibilityLabel="Close navigation" onPress={() => setDrawer(false)} style={{ padding: 10 }}><Feather name="x" size={20} color="#fff" /></Pressable></View><Text style={{ color: '#b9dfb7', fontFamily: 'Inter-SemiBold', fontSize: 10, letterSpacing: 1, paddingVertical: 12 }}>WORKSPACE</Text><ScrollView>{adminLinks.map(item => <Pressable key={item.label} accessibilityRole="button" onPress={() => { setDrawer(false); router.navigate(item.href as Href); }} style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 10 }}><Feather name={item.icon} size={18} color="#fff" /><Text style={{ color: '#f2fff1', fontFamily: 'Inter-SemiBold', fontSize: 13 }}>{item.label}</Text></Pressable>)}</ScrollView></View><Pressable accessibilityRole="button" accessibilityLabel="Close navigation" onPress={() => setDrawer(false)} style={{ flex: 1 }} /></View></Modal>}
  </SafeAreaView></WorkspaceUpdatesContext.Provider></NavigationFullscreenContext.Provider>;
}

function NavigationTab({ tab, selected, dark, onPress }: { tab: WorkspaceTab; selected: boolean; dark: boolean; onPress: () => void }) {
  const [progress] = useState(() => new Animated.Value(selected ? 1 : 0));
  useEffect(() => {
    let active = true;
    let animation: Animated.CompositeAnimation | undefined;
    void AccessibilityInfo.isReduceMotionEnabled().then(reduced => {
      if (!active) return;
      if (reduced) { progress.setValue(selected ? 1 : 0); return; }
      animation = Animated.timing(progress, { toValue: selected ? 1 : 0, duration: 160, useNativeDriver: true });
      animation.start();
    }).catch(() => { if (active) progress.setValue(selected ? 1 : 0); });
    return () => { active = false; animation?.stop(); };
  }, [selected, progress]);
  return <Pressable accessibilityRole="tab" accessibilityState={{ selected }} onPress={onPress} style={{ flex: 1, minHeight: 56, paddingHorizontal: 2, alignItems: 'center', justifyContent: 'center', gap: 2 }}>
    <View style={{ width: 56, height: 30, alignItems: 'center', justifyContent: 'center' }}><Animated.View pointerEvents="none" style={{ position: 'absolute', width: 56, height: 30, borderRadius: 15, backgroundColor: dark ? '#123D30' : '#D8EDDF', opacity: progress, transform: [{ scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] }) }] }} /><Feather name={tab.icon} size={20} color={selected ? (dark ? '#C5F5D5' : '#245A39') : (dark ? '#FFFFFF' : '#53625A')} /></View>
    <Text numberOfLines={1} adjustsFontSizeToFit style={{ fontFamily: selected ? 'Inter-SemiBold' : 'Inter-Regular', fontSize: 10, color: dark ? '#FFFFFF' : '#24342B' }}>{tab.label}</Text>
  </Pressable>;
}

function WorkspaceHeader({ home, dark, role, canGoBack, onBack, title, greeting, name, image, unread, onMenu, onNotifications, onProfile }: { home: boolean; dark: boolean; role: WorkspaceRole; canGoBack: boolean; onBack: () => void; title: string; greeting: string; name: string; image?: string; unread?: number; onMenu: () => void; onNotifications: () => void; onProfile: () => void }) {
  const count = unreadBadge(unread);
  return <View style={{ paddingHorizontal: 20, paddingVertical: 8, minHeight: 64, flexDirection: 'row', alignItems: 'center', backgroundColor: dark ? '#0C0D0E' : '#f7f9f5' }}>
    {home ? <Pressable accessibilityRole={role === 'ADMIN' ? 'button' : undefined} accessibilityLabel={role === 'ADMIN' ? 'Open navigation' : undefined} onPress={role === 'ADMIN' ? onMenu : undefined} style={{ flex: 1, gap: 2 }}><Text style={{ fontFamily: 'Jakarta-Regular', fontSize: 12, lineHeight: 16, includeFontPadding: false, color: dark ? '#A6AFAB' : '#858A80' }}>{greeting}</Text><Text numberOfLines={1} style={{ fontFamily: 'Jakarta-Bold', fontSize: 24, lineHeight: 28, includeFontPadding: false, color: dark ? '#F5F7F6' : '#172019' }}>{name.split(/\s+/)[0]}</Text></Pressable> : <>{canGoBack && <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onBack} style={{width:40,height:44,justifyContent:'center'}}><Feather name="arrow-left" size={22} color={dark?'#F5F7F6':'#152019'}/></Pressable>}<Text accessibilityRole="header" numberOfLines={1} style={{ flex: 1, fontFamily: 'Jakarta-SemiBold', fontSize: 20, color: dark ? '#F5F7F6' : '#172019' }}>{title}</Text></>}

    <Pressable accessibilityRole="button" accessibilityLabel={unread !== undefined ? 'Notifications, ' + unread + ' unread' : 'Notifications'} onPress={onNotifications} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginRight: 20 }}><Feather name="bell" size={24} color={dark ? '#D5D5D7' : '#414840'} />{count && <View style={{ position: 'absolute', top: 2, right: 1, minWidth: 17, height: 17, borderRadius: 9, backgroundColor: '#c7382b', alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#fff', fontSize: 9 }}>{count}</Text></View>}</Pressable>
    <Pressable accessibilityRole="button" accessibilityLabel={'Account settings for ' + name} onPress={onProfile} style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: dark ? '#111B17' : '#DCE8D2', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>{image ? <Image source={{ uri: image }} accessibilityLabel="Profile photo" style={{ width: 44, height: 44, borderRadius: 22 }} /> : <Text style={{ color: dark ? '#46EAA0' : '#23442B', fontFamily: 'Jakarta-Bold', fontSize: 16 }}>{name.charAt(0).toUpperCase()}</Text>}</Pressable>
  </View>;
}
