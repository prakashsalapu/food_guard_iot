import { foodDate } from '@/lib/food-display';
import { Pressable, Text, TextInput, View } from '@/components/foodguard/ThemedNative';
import { useCallback, useEffect, useRef, useState } from "react";
import { Image } from 'react-native';
import { Alert } from '@/components/foodguard/ThemedAlert';
import { router, useLocalSearchParams } from "expo-router";
import { randomUUID } from "expo-crypto";
import { File } from 'expo-file-system';
import {
  launchImageLibraryAsync,
  type ImagePickerAsset,
} from "expo-image-picker";
import { DateTimePickerAndroid } from "@react-native-community/datetimepicker";
import { NativeApiError, useAuth } from "@/lib/auth";
import { photoUploadError } from '@/lib/photo-upload-error';
import { photoPart } from '@/lib/photo-part';
import { useFoodguardAppearance } from '@/lib/appearance';
import { darkTheme, foodTagColors, fonts, lightTheme } from '@/constants/native-theme';
import { Feather } from '@/components/foodguard/ThemedFeather';
import { donationWriteTarget } from '@/lib/donation-editor';
import { rememberPublishedDonation } from '@/lib/donation-publication-notice';
import {
  categories,
  dietaryConflict,
  foodTags,
  validateDonation,
  type DonationValues,
} from "@/lib/donation-validation";
import {
  LocationPicker,
  type ConfirmedLocation,
} from "@/components/foodguard/LocationPicker";
import {
  Action,
  Heading,
  Panel as BasePanel,
  PageBody,
  human,
  s,
  Pending,
  FoodPhoto,
  useResource,
  type Lot,
} from "@/components/foodguard/DonorUI";
type EditableLot = Lot & { version: number; unit: 'KG' | 'SERVING'; pickupPoint?: { lat: number; lng: number } };
type Requirement = { id: string; category: string; description: string; quantity: string; unit: 'KG' | 'SERVING'; status: string; requiredBy: string };
const initial: DonationValues = {
  description: "",
  category: "COOKED",
  quantity: "",
  unit: "SERVING",
  foodTags: [],
  preparedAt: "",
  useBy: "",
  pickupAddress: "",
  pickupPoint: null,
};
function dateTime(value: string, apply: (iso: string) => void) {
  const date = value ? new Date(value) : new Date();
  DateTimePickerAndroid.open({
    value: date,
    mode: "date",
    onValueChange: (_, day) => {
      DateTimePickerAndroid.open({
        value: date,
        mode: "time",
        onValueChange: (_, time) => {
          day.setHours(time.getHours(), time.getMinutes(), 0, 0);
          apply(day.toISOString());
        },
      });
    },
  });
}
function Select({
  label,
  value,
  options,
  change,
}: {
  label: string;
  value: string;
  options: readonly string[];
  change: (s: string) => void;
}) {
  const { dark } = useFoodguardAppearance();
  const [open, setOpen] = useState(false);
  const display = (v: string) => v === 'KG' ? 'Kilograms' : v === 'SERVING' ? 'Servings' : human(v);
  return <View style={{gap:6}}><Text style={[s.copy,dark&&{color:'#ABABAE'}]}>{label}</Text><Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{expanded:open}} onPress={()=>setOpen(!open)} style={[s.input,{minHeight:46,flexDirection:'row',alignItems:'center',justifyContent:'space-between'},dark&&{backgroundColor:'#252527',borderColor:open?'#427A57':'#303032'}]}><Text style={dark&&{color:'#F5F5F5'}}>{display(value)}</Text><Feather name={open?'chevron-up':'chevron-down'} size={18} color={dark?'#82B394':'#52665a'}/></Pressable>{open&&options.map(v=><Pressable key={v} accessibilityRole="radio" accessibilityState={{checked:v===value}} onPress={()=>{change(v);setOpen(false);}} style={{minHeight:44,paddingHorizontal:12,flexDirection:'row',alignItems:'center',justifyContent:'space-between'}}><Text style={dark&&{color:'#F5F5F5'}}>{display(v)}</Text>{v===value&&<Feather name="check" size={16} color={dark?'#82B394':'#427A57'}/>}</Pressable>)}</View>;
}
function Panel({title,children}:{title?:string;children?:React.ReactNode}) {
 const {dark}=useFoodguardAppearance();
 if(!dark)return <BasePanel title={title}>{children}</BasePanel>;
 return <View style={{backgroundColor:'#1C1C1E',borderColor:'#303032',borderWidth:1,borderRadius:12,padding:16,gap:12}}>{title&&<View style={{backgroundColor:'#193528',borderRadius:8,paddingHorizontal:12,paddingVertical:10}}><Text style={{fontFamily:fonts.semibold,fontSize:14,color:'#F5F5F5'}}>{title}</Text></View>}{children}</View>;
}

export default function Create() {
  const { id, requirement } = useLocalSearchParams<{ id?: string; requirement?: string }>();
  const { request } = useAuth();
  const lot = useResource(useCallback(() => id ? request<{ data: EditableLot }>('/v1/donations/' + encodeURIComponent(id)) : Promise.resolve(undefined), [request, id]));
  const selected = useResource(useCallback(() => requirement && process.env.EXPO_PUBLIC_FOOD_REQUIREMENTS_ENABLED === 'true' ? request<{ data: Requirement[] }>('/v1/food-requirements?id=' + encodeURIComponent(requirement)) : Promise.resolve(undefined), [request, requirement]));
  const row = selected.value?.data[0];
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const deadline = row && Date.parse(row.requiredBy); if (!deadline || deadline <= now) return; const timer = setTimeout(() => setNow(Date.now()), Math.max(0, Math.min(deadline - Date.now(), 2147483647))); return () => clearTimeout(timer); }, [row, now]);
  if (requirement && process.env.EXPO_PUBLIC_FOOD_REQUIREMENTS_ENABLED !== 'true') return <PageBody><Panel title="Food requests unavailable" /></PageBody>;
  if (id && !lot.value) return <PageBody><Pending {...lot} /></PageBody>;
  if (id && (lot.value?.data.status !== 'AVAILABLE' || !lot.value.data.pickupPoint || !lot.value.data.pickupAddress)) return <PageBody><Panel title="Editing unavailable"><Text style={s.copy}>Only available donations with a confirmed pickup location can be edited.</Text><Action title="View donation" onPress={() => router.replace({ pathname: '/donor/detail', params: { id } })} /></Panel></PageBody>;
  if (requirement && (!selected.value || selected.error)) return <PageBody><Pending {...selected} /></PageBody>;
  if (requirement && (!row || row.id !== requirement || row.status !== 'PENDING' || !Number.isFinite(Date.parse(row.requiredBy)) || Date.parse(row.requiredBy) <= now)) return <PageBody><Panel title="Food request unavailable"><Text style={s.copy}>This food request is unavailable, expired, or already accepted.</Text><Action title="View food requests" onPress={() => router.replace({ pathname: '/donor/activity', params: { view: 'requests' } })} /></Panel></PageBody>;
  return <Editor key={id ?? requirement ?? 'create'} lot={lot.value?.data} requirement={row} />;
}
function Editor({ lot, requirement }: { lot?: EditableLot; requirement?: Requirement }) {
  const { request, user, getSessionGeneration, isCurrentSession } = useAuth();
  const { dark } = useFoodguardAppearance();
  const [focusedField, setFocusedField] = useState<string>();
  const inputStyle = (key: string) => [s.input, {minHeight:46}, dark && {backgroundColor:'#252527',color:'#F5F5F5',borderColor:focusedField===key?'#427A57':'#303032',borderRadius:10}];
  const [form, setForm] = useState<DonationValues>(() => lot ? { description: lot.description, category: lot.category, quantity: lot.quantity, unit: lot.unit, foodTags: lot.foodTags, preparedAt: lot.preparedAt, useBy: lot.useBy, pickupAddress: lot.pickupAddress ?? '', pickupPoint: lot.pickupPoint ?? null } : requirement ? { ...initial, description: requirement.description, category: requirement.category, quantity: requirement.quantity, unit: requirement.unit } : initial),
    [location, setLocation] = useState<ConfirmedLocation | null>(() => lot?.pickupAddress && lot.pickupPoint ? { address: lot.pickupAddress, point: lot.pickupPoint } : null),
    [profileReady, setReady] = useState(!!lot);
  const [errors, setErrors] = useState<ReturnType<typeof validateDonation>>({}),
    [error, setError] = useState(""),
    [phase, setPhase] = useState(""),
    [locked, lock] = useState(false);
  const [photo, setPhoto] = useState<ImagePickerAsset | null>(null);
  const [removed, setRemoved] = useState(false);
  const [conflict, setConflict] = useState(false);
  const attempt = useRef<{ body: string; key: string } | null>(null),
    upload = useRef<{ key: string; id?: string } | null>(null);
  const submitting = useRef(false),
    active = useRef(true);
  useEffect(() => {
    active.current = true;
    if (lot) return () => { active.current = false; };
    request<{
      data: { address?: string; servicePoint?: ConfirmedLocation["point"] };
    }>("/v1/me/profile")
      .then(({ data }) => {
        if (active.current && data.address && data.servicePoint)
          setLocation({ address: data.address, point: data.servicePoint });
      })
      .catch(() => {})
      .finally(() => {
        if (active.current) setReady(true);
      });
    return () => {
      active.current = false;
    };
  }, [request, lot]);
  function update<K extends keyof DonationValues>(
    key: K,
    value: DonationValues[K],
  ) {
    setForm((old) => ({ ...old, [key]: value }));
    setErrors((old) => ({ ...old, [key]: undefined }));
  }
  async function pick() {
    try {
      const result = await launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsMultipleSelection: false,
      });
      if (result.canceled) return;
      const file = result.assets[0];
      if (
        !file.mimeType ||
        !["image/jpeg", "image/png", "image/webp"].includes(file.mimeType) ||
        !file.fileSize ||
        file.fileSize > 5 * 1024 * 1024
      )
        throw new Error("Select one JPEG, PNG or WebP up to 5 MiB.");
      upload.current = { key: randomUUID() };
      setPhoto(file);
      setRemoved(false);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not open photo.");
    }
  }
  async function submit() {
    if (submitting.current || conflict) return;
    const owner = user?.id, generation = getSessionGeneration();
    if (!owner || !isCurrentSession(owner, generation)) return;
    const values = {
      ...form,
      description: form.description.trim(),
      pickupPoint: location?.point ?? null,
      pickupAddress: location?.address ?? "",
    };
    if (!attempt.current) {
      const issues = validateDonation(values);
      setErrors(issues);
      if (Object.keys(issues).length) return;
    }
    submitting.current = true;
    setPhase("Saving…");
    setError("");
    let uploadingPhoto = false, photoTimedOut = false;
    try {
      if (photo && upload.current && !upload.current.id) {
        uploadingPhoto = true;
        setPhase("Uploading photo…");
        const body = new FormData();
        body.append("image", photoPart(photo.uri, photo.fileName ?? 'food-photo', photo.mimeType!, uri => new File(uri)));
        const controller = new AbortController();
        const timeout = setTimeout(() => { photoTimedOut = true; controller.abort(); }, 60000);
        let result: { data: { id: string } };
        try {
          result = await request<{ data: { id: string } }>("/v1/photos", {
            method: "POST",
            headers: { "Idempotency-Key": upload.current.key },
            body,
            signal: controller.signal,
          });
        } finally { clearTimeout(timeout); }
        if (!result.data?.id)
          throw new Error("FoodGuard could not confirm the photo upload.");
        upload.current.id = result.data.id;
        uploadingPhoto = false;
      }
      if (!active.current || !isCurrentSession(owner, generation)) return;
      const target = donationWriteTarget(lot, requirement?.id);
      attempt.current ??= {
        key: randomUUID(),
        body: JSON.stringify({ ...values, photoId: upload.current?.id ?? (removed ? null : lot?.photoId), ...('expectedVersion' in target ? { expectedVersion: target.expectedVersion } : {}) }),
      };
      lock(true);
      setPhase(lot ? "Saving…" : "Publishing…");
      const { data } = await request<{ data: { id?: string; donationId?: string } }>(target.path, {
        method: target.method,
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": attempt.current.key,
        },
        body: attempt.current.body,
      });
      const savedId = data?.id ?? data?.donationId;
      if (!savedId)
        throw new Error(
          "Could not confirm publication. Retry to recover the same donation.",
        );
      if (active.current && isCurrentSession(owner, generation)) {
        if (!lot) rememberPublishedDonation(savedId);
        router.replace({ pathname: "/donor/detail", params: { id: savedId } });
        if (lot) Alert.alert("Donation updated successfully");
      }
    } catch (e) {
      if (__DEV__ && uploadingPhoto) console.warn('Donation photo upload failed', {
        status: e instanceof NativeApiError ? e.status : undefined,
        timedOut: photoTimedOut,
        uriScheme: photo?.uri.split(':', 1)[0],
        mimeType: photo?.mimeType,
        bytes: photo?.fileSize,
      });
      if (
        e instanceof NativeApiError &&
        e.status < 500 &&
        ![408, 429].includes(e.status)
      ) {
        attempt.current = null;
        lock(false);
        if (lot && e.status === 409) setConflict(true);
      }
      if (active.current)
        setError(
          uploadingPhoto ? photoUploadError(e instanceof NativeApiError ? e.status : undefined, e instanceof Error ? e.message : undefined, photoTimedOut) : e instanceof Error
            ? e.message
            : "Unable to publish. Check your connection.",
        );
    } finally {
      submitting.current = false;
      if (active.current) setPhase("");
    }
  }
  const hint = (key: keyof DonationValues) =>
    errors[key] ? (
      <Text accessibilityRole="alert" style={s.error}>
        {errors[key]}
      </Text>
    ) : null;
  return (
    <PageBody>
      <Heading
        title={lot ? "Edit donation" : "Create donation"}
        subtitle="Publish a food donation for a nearby organization to request."
      />
      <View
        pointerEvents={phase || locked ? "none" : "auto"}
        style={{ gap: 16 }}
      >
        <Panel title="01   Food details">
          <Text style={[s.copy,dark&&{color:'#ABABAE'}]}>Food description</Text>
          <TextInput
            accessibilityLabel="Food description"
            maxLength={5000}
            value={form.description}
            placeholder="e.g. Fresh vegetable rice"
            style={inputStyle("description")}
            onFocus={()=>setFocusedField("description")} onBlur={()=>setFocusedField(undefined)}
            onChangeText={(v) => update("description", v)}
          />
          {hint("description")}
          <Select
            label="Food type"
            value={form.category}
            options={categories}
            change={(v) => update("category", v)}
          />
          <View style={{flexDirection:'row',gap:12}}><View style={{flex:1,gap:6}}><Text style={[s.copy,dark&&{color:'#ABABAE'}]}>Quantity ({form.unit==='KG'?'kg':'servings'})</Text><TextInput accessibilityLabel="Quantity" keyboardType="decimal-pad" style={inputStyle('quantity')} onFocus={()=>setFocusedField('quantity')} onBlur={()=>setFocusedField(undefined)} value={form.quantity} onChangeText={v=>update('quantity',v)}/></View><View style={{flex:1}}><Select label="Quantity unit" value={form.unit} options={['SERVING','KG']} change={v=>update('unit',v as DonationValues['unit'])}/></View></View>
          {hint("quantity")}
          {(["preparedAt", "useBy"] as const).map((key) => (
            <View key={key} style={{gap:6}}>
              <Text style={[s.copy,dark&&{color:'#ABABAE'}]}>
                {key === "preparedAt" ? "Preparation time" : "Declared use-by"}
              </Text>
              <Pressable
                accessibilityRole="button"
                style={[inputStyle(key), { flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8 }]}
                onFocus={()=>setFocusedField(key)} onBlur={()=>setFocusedField(undefined)}
                onPress={() => dateTime(form[key], (v) => update(key, v))}
              >
                <Text style={[{flex:1},dark&&{color:'#F5F5F5'}]}>
                  {form[key]
                    ? foodDate(form[key])
                    : "Select date and time"}
                </Text>
                <Feather name="calendar" size={18} color={dark?'#82B394':'#52665a'}/>
              </Pressable>
              {hint(key)}
            </View>
          ))}
          {["COOKED", "PREPARED_MEALS"].includes(form.category) && (
            <Text style={[s.copy,dark&&{color:'#ABABAE'}]}>
              Cooked food: use-by must be within 24 hours of preparation.
            </Text>
          )}
          <Text style={[s.heading,dark&&{color:'#F5F5F5'}]}>Food tags</Text>
          <View style={s.row}>
            {foodTags.map((tag) => {
              const selected = form.foodTags.includes(tag);
              const colors = dark ? {background:selected?'#244632':'#252527',border:selected?'#427A57':'#303032',text:selected?'#F5F5F5':'#ABABAE'} : foodTagColors.light[selected?'selected':'unselected'];
              return (
                <Pressable
                  key={tag}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: selected }}
                  style={{
                    paddingHorizontal: 10,
                    paddingVertical: 6,
                    borderRadius: 10,
                    borderWidth: 1,
                    borderColor: colors.border,
                    backgroundColor: colors.background,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 4,
                  }}
                  onPress={() =>
                    update(
                      "foodTags",
                      selected
                        ? form.foodTags.filter((t) => t !== tag)
                        : [
                            ...form.foodTags.filter(
                              (t) => !dietaryConflict([t, tag]),
                            ),
                            tag,
                          ],
                    )
                  }
                >
                  {selected && <Feather name="check" size={13} color={colors.text} />}
                  <Text style={{ color: colors.text, fontFamily: fonts.medium, fontSize: 12 }}>{tag}</Text>
                </Pressable>
              );
            })}
          </View>
          <Text style={[s.copy,dark&&{color:'#ABABAE'}]}>
            Donor-declared tags. Allergen safety not verified.
          </Text>
        </Panel>
        <Panel title="02   Pickup location">
          {profileReady ? (
            <LocationPicker
              label="Pickup address"
              compact
              donationStyle
              value={location}
              onChange={setLocation}
              error={errors.pickupPoint ?? errors.pickupAddress}
            />
          ) : (
            <Text>Loading pickup address…</Text>
          )}
        </Panel>
        <Panel title="03   Food photo">
          <Text style={[s.copy,dark&&{color:'#ABABAE'}]}>Optional · JPEG, PNG or WebP · up to 5 MiB</Text>
          {photo && (
            <>
              <Image source={{ uri: photo.uri }} style={s.photo} />
              <Pressable accessibilityRole="button" accessibilityLabel="Remove photo" style={{ alignSelf:'flex-start', minHeight:44, flexDirection:'row', alignItems:'center', gap:6 }}
                onPress={() => {
                  setPhoto(null);
                  upload.current = null;
                }}
              ><Feather name="trash-2" size={16} color={dark ? darkTheme.error : '#B42318'} /><Text style={{ color:dark ? darkTheme.error : '#B42318', fontFamily:fonts.semibold, fontSize:13 }}>Remove photo</Text></Pressable>
            </>
          )}
          {!photo && !removed && !!lot?.photoId && <><FoodPhoto id={lot.photoId} /><Pressable accessibilityRole="button" accessibilityLabel="Remove photo" onPress={() => setRemoved(true)} style={{alignSelf:'flex-start',minHeight:44,flexDirection:'row',alignItems:'center',gap:6}}><Feather name="trash-2" size={16} color={dark ? darkTheme.error : '#B42318'}/><Text style={{color:dark ? darkTheme.error : '#B42318',fontFamily:fonts.semibold,fontSize:13}}>Remove photo</Text></Pressable></>}
          <Pressable accessibilityRole="button" onPress={pick} style={{minHeight:44,borderWidth:1,backgroundColor:dark?'#252527':lightTheme.card,borderColor:dark?'#303032':lightTheme.border,borderRadius:12,alignItems:'center',justifyContent:'center'}}><Text style={{color:dark?'#F5F5F5':lightTheme.primary,fontFamily:fonts.semibold,fontSize:14}}>Browse Files</Text></Pressable>
        </Panel>
      </View>
      {!!error && (
        <Text accessibilityRole="alert" style={s.error}>
          {error}
        </Text>
      )}
      {conflict && <Panel title="Donation changed"><Text style={[s.copy,dark&&{color:'#ABABAE'}]}>Reload the donation before making further changes.</Text><Action title="View donation" onPress={() => router.replace({ pathname: '/donor/detail', params: { id: lot!.id } })} /></Panel>}
      {locked && !phase && (
        <Text>
          Retry to recover the same donation before editing or publishing
          another.
        </Text>
      )}
      <Action
        primary={!lot}
        title={phase || (lot ? "Save changes" : "Publish donation")}
        disabled={!!phase || !profileReady || conflict}
        onPress={submit}
      />
    </PageBody>
  );
}
