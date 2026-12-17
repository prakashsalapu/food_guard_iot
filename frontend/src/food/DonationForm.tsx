import { Check, CheckCircle2, ChevronDown, CloudUpload, MapPin, Navigation, Package, Image, X } from 'lucide-react';
import { notifySuccess } from '../components/ui/feedback';
import { useEffect, useId, useRef, useState } from 'react';
import { FormProvider, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import axios from 'axios';
import { Field, FormError, showFormError } from '../auth/form';
import { LocationSelector } from '../auth/LocationSelector';
import { AddressDetails } from '../auth/AddressDetails';
import { useAuth } from '../auth/store';
import {
  Button,
  Card,
  PageHeader,
  Skeleton,
} from '../components/ui/foundation';
import {
  selectableCategories,
  foodTags,
  foodApi,
  foodKeys,
  label,
  refreshFood,
  units,
  type Food,
  type Point,
} from './api';
import {
  donationFormSchema,
  toLocalInput,
  toPayload,
  type FormValues,
} from './schema';
import {
  ConnectionNotice,
  Failure,
  PrivatePhoto,
  useBlobUrl,
  useConnection,
} from './shared';

export function DonationEditor() {
  const { id } = useParams();
  const q = useQuery({
    queryKey: foodKeys.detail('donor', id ?? ''),
    queryFn: () => foodApi.detail(id!),
    enabled: !!id,
  });
  if (id && q.isError) return <Failure error={q.error} retry={q.refetch} />;
  if (id && !q.data) return <Skeleton label="Loading donation" />;
  if (id && q.data?.status !== 'AVAILABLE')
    return (
      <Card>
        <h1>Editing unavailable</h1>
        <p>Only available lots can be edited.</p>
        <Link to={'/donor/donations/' + id}>View donation</Link>
      </Card>
    );
  return <Editor key={id ?? 'create'} initial={id ? q.data : undefined} />;
}
function Editor({ initial }: { initial?: Food }) {
  const navigate = useNavigate();
  const connected = useConnection();
  const [base, setBase] = useState(initial);
  const [file, setFile] = useState<File>();
  const [removed, setRemoved] = useState(false);
  const [imageError, setImageError] = useState('');
  const [progress, setProgress] = useState<number>();
  const [gps, setGps] = useState('');
  const [locating, setLocating] = useState(false);
  const [locationDetected, setLocationDetected] = useState(false);
  const [addressNotice, setAddressNotice] = useState('');
  const [conflict, setConflict] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [uploadState, setUploadState] = useState<'idle' | 'uploading' | 'success' | 'error'>('idle');
  const fileInput = useRef<HTMLInputElement>(null);
  const addressEditVersion = useRef(0);
  const [addressQuery, setAddressQuery] = useState('');
  const [suggestions, setSuggestions] = useState<Array<{ address: string; point: Point }>>([]);
  const [searchNotice, setSearchNotice] = useState('');
  useEffect(() => {
    let active = true;
    setSuggestions([]);
    if (addressQuery.trim().length < 3) return;
    const timer = setTimeout(() => {
      setSearchNotice('Searching addresses…');
      foodApi.addressSearch(addressQuery.trim()).then(results => {
        if (active) { setSuggestions(results); setSearchNotice(results.length ? '' : 'No matching addresses.'); }
      }).catch(() => { if (active) setSearchNotice('Address search is temporarily unavailable.'); });
    }, 500);
    return () => { active = false; clearTimeout(timer); };
  }, [addressQuery]);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const defaults = (lot?: Food) => ({
    description: lot?.description ?? '',
    category: lot?.category ?? 'VEGETABLES',
    foodTags: lot?.foodTags ?? [],
    quantity: lot?.quantity ?? '',
    unit: lot?.unit ?? 'SERVING',
    preparedAt: lot ? toLocalInput(lot.preparedAt) : '',
    useBy: lot ? toLocalInput(lot.useBy) : '',
    allergens: lot?.allergens.join(', ') || 'UNKNOWN',
    storageHistory: lot?.storageHistory || 'UNKNOWN',
    pickupAddress: lot?.pickupAddress ?? '',
    pickupPoint: lot?.pickupPoint,
  });
  const form = useForm<FormValues>({
    resolver: zodResolver(donationFormSchema),
    defaultValues: defaults(initial),
  });
  const preview = useBlobUrl(file);
  const pick = (point: Point) => {
    form.setValue('pickupPoint.lat', point.lat, {
      shouldValidate: true,
      shouldDirty: true,
    });
    form.setValue('pickupPoint.lng', point.lng, {
      shouldValidate: true,
      shouldDirty: true,
    });
  };
  function geolocate() {
    if (!window.isSecureContext) {
      setGps('Location requires HTTPS or localhost.');
      return;
    }
    if (!navigator.geolocation) {
      setGps('This browser does not support location access.');
      return;
    }
    const addressBeforeLookup = form.getValues('pickupAddress');
    const editVersion = addressEditVersion.current;
    setLocating(true);
    setLocationDetected(false);
    setAddressNotice('');
    setGps('Finding your location...');
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        if (!mounted.current) return;
        const point = { lat: position.coords.latitude, lng: position.coords.longitude };
        if (!Number.isFinite(point.lat) || !Number.isFinite(point.lng) || Math.abs(point.lat) > 90 || Math.abs(point.lng) > 180) {
          setLocating(false);
          setGps('The browser returned an invalid location. Please try again.');
          return;
        }
        const accuracy = position.coords.accuracy;
        if (!Number.isFinite(accuracy) || accuracy < 0) { setLocating(false); setGps('GPS accuracy is unavailable. Try again or select the pin on the map.'); return; }
        pick(point);
        setLocationDetected(true);
        setGps(`Location detected successfully. GPS accuracy approximately ${Math.round(accuracy)} metres. Check and correct the pin if needed.`);
        setAddressNotice('Looking up the address...');
        try {
          const address = await foodApi.reverseGeocode(point);
          if (!mounted.current) return;
          const selected = form.getValues('pickupPoint');
          if (!addressBeforeLookup.trim() && addressEditVersion.current === editVersion && form.getValues('pickupAddress') === addressBeforeLookup && selected?.lat === point.lat && selected?.lng === point.lng) {
            form.setValue('pickupAddress', address.trim(), { shouldDirty: true, shouldValidate: true });
            setAddressNotice('Check the suggested address and edit it if needed.');
          } else {
            setAddressNotice('Your existing address and selected pickup point were kept.');
          }
        } catch {
          if (mounted.current) setAddressNotice('Automatic address lookup is unavailable. Enter the pickup address manually; your location is retained for this donation.');
        } finally {
          if (mounted.current) setLocating(false);
        }
      },
      (error) => {
        if (mounted.current) {
          setLocating(false);
          setGps(error.code === 1 ? 'Location permission denied. Allow location access in your browser and try again.' : error.code === 3 ? 'Location request timed out. Please try again.' : 'Location unavailable. Please try again.');
        }
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 },
    );
  }
  function remove() {
    setFile(undefined);
    setRemoved(true);
    setImageError('');
    setUploadState('idle');
    if (fileInput.current) fileInput.current.value = '';
  }
  function selectFile(selected?: File) {
    if (!selected) return;
    if (!['image/png', 'image/jpeg'].includes(selected.type) || !selected.size || selected.size > 5 * 1024 * 1024) {
      if (fileInput.current) fileInput.current.value = '';
      setImageError('Select one JPEG or PNG up to 5 MiB.');
      return;
    }
    setFile(selected);
    setImageError('');
    setRemoved(false);
    setProgress(undefined);
    setUploadState('idle');
  }
  const save = useMutation({
    mutationFn: async (v: FormValues) => {
      const actor = useAuth.getState().user?.id;
      let uploaded: string | undefined;
      try {
        if (file) {
          setProgress(0);
          setUploadState('uploading');
          try {
            uploaded = await foodApi.upload(file, setProgress);
            setProgress(100);
            setUploadState('success');
          } catch (error) {
            setUploadState('error');
            throw error;
          }
        }
        if (!mounted.current || useAuth.getState().user?.id !== actor)
          throw new Error('Form closed.');
        return await foodApi.save(
          {
            ...toPayload(v),
            photoId: uploaded ?? (removed ? null : base?.photoId),
          },
          base,
        );
      } catch (error) {
        if (uploaded && useAuth.getState().user?.id === actor) {
          await foodApi.removePhoto(uploaded).catch(() => undefined);
          setUploadState('idle');
          setProgress(undefined);
        }
        throw error;
      }
    },
    onSuccess: async (lot) => {
      notifySuccess(
        `donation:${lot.id}:${lot.version}`,
        base
          ? 'Donation updated successfully'
          : 'Donation created successfully',
      );
      if (base?.photoId && lot.photoId !== base.photoId)
        await foodApi.removePhoto(base.photoId).catch(() => undefined);
      await refreshFood();
      if (mounted.current) navigate('/donor/donations/' + lot.id);
    },
    onError: async (error) => {
      showFormError(form, error, Object.keys(form.getValues()));
      if (axios.isAxiosError(error) && error.response?.status === 409) {
        setConflict(true);
        await refreshFood();
      }
    },
  });
  const busy = save.isPending || form.formState.isSubmitting;
  return (
    <>
      <PageHeader
        eyebrow="Donor workspace"
        title={base ? 'Edit donation' : 'Create donation'}
        description="Publish one food lot for a nearby organization to request in full."
      />
      <FormProvider {...form}>
        <form
          className="food-form"
          noValidate
          onSubmit={form.handleSubmit((v) => {
            if (!busy && connected && !imageError && !conflict) save.mutate(v);
          })}
        >
          <fieldset className="food-fields" disabled={busy}>
            <Card className="food-editor-details">
              <h2 className="food-section-title"><span className="food-section-number">01</span><Package size={18} aria-hidden="true" />Food details</h2>
              <div className="form-grid food-detail-grid">
                <Field name="description" label="Food description" placeholder="e.g. Fresh vegetable rice" required maxLength={5000} />
                <InlineSelect label="Food type" value={form.watch('category')} options={selectableCategories.map((value) => ({ value, label: label(value).replace(/\b\w/g, (letter) => letter.toUpperCase()) }))} onChange={(value) => form.setValue('category', value as FormValues['category'], { shouldDirty: true, shouldValidate: true })} />
                <InlineSelect label="Quantity unit" value={form.watch('unit')} options={units.map((value) => ({ value, label: value === 'KG' ? 'Kilograms' : 'Servings' }))} onChange={(value) => form.setValue('unit', value as FormValues['unit'], { shouldDirty: true, shouldValidate: true })} />
                <Field name="quantity" label={form.watch('unit') === 'SERVING' ? 'Quantity (servings)' : 'Quantity (kg)'} inputMode="decimal" required />
                <Field
                  name="preparedAt"
                  label="Preparation time"
                  type="datetime-local"
                  step="any"
                  required
                />
                <Field
                  name="useBy"
                  label="Declared use-by"
                  type="datetime-local"
                  step="any"
                  required
                />
              </div>
              <fieldset className="food-chip-field">
                <legend>Food tags</legend>
                <div className="food-tags">
                  {foodTags.map((tag) => {
                    const selected = form.watch('foodTags').includes(tag);
                    return <button type="button" key={tag} className="food-tag-chip" aria-pressed={selected} onClick={() => form.setValue('foodTags', selected ? form.getValues('foodTags').filter((item) => item !== tag) : [...form.getValues('foodTags'), tag], { shouldDirty: true, shouldValidate: true })}>{selected && <Check size={12} aria-hidden="true" />}{tag}</button>;
                  })}
                </div>
                <p className="field-hint">Donor-declared tags. Allergen safety not verified.</p>
              </fieldset>
            </Card>
            <Card className="food-editor-location">
              <h2 className="food-section-title"><span className="food-section-number">02</span><MapPin size={18} aria-hidden="true" />Pickup location</h2>
              <div onInputCapture={(event) => { addressEditVersion.current += 1; setAddressQuery((event.target as HTMLInputElement).value); }}>
                <Field
                  name="pickupAddress"
                  label="Pickup address"
                  placeholder="Building, street, area and city"
                  required
                  maxLength={1000}
                />
              </div>
              {suggestions.length > 0 && <ul className="food-address-results" aria-label="Suggested pickup addresses">{suggestions.map(result => <li key={result.address}><button type="button" onClick={() => { addressEditVersion.current += 1; form.setValue('pickupAddress', result.address, { shouldDirty: true, shouldValidate: true }); setAddressQuery(''); setSuggestions([]); setSearchNotice('Address selected. Confirm the pickup pin separately.'); }}>{result.address}</button></li>)}</ul>}
              {searchNotice && <p className="food-address-notice" role="status">{searchNotice}</p>}
              <AddressDetails onApply={address => { addressEditVersion.current += 1; form.setValue('pickupAddress', address, { shouldDirty: true, shouldValidate: true }); setSuggestions([]); setAddressQuery(''); }} />
              <p className="food-address-notice">Address searches and location lookups use <a href="https://www.geoapify.com/" target="_blank" rel="noreferrer">Geoapify</a> and OpenStreetMap data.</p>
              <div className="food-actions">
                <Button type="button" variant="secondary" className="food-locate-button" onClick={geolocate} disabled={locating}>
                  <Navigation size={16} aria-hidden="true" />{locating ? 'Finding your location...' : 'Use my current location'}
                </Button>
              </div>
              {gps && <p role="status" className={locationDetected ? "food-location-status is-success" : "food-location-status"}>{locationDetected && <CheckCircle2 size={15} aria-hidden="true" />}{gps}</p>}
              {addressNotice && <p className="food-address-notice" role="status">{addressNotice}</p>}
              <p className="food-address-notice">Automatic address lookup sends your location to the configured address service.</p>
              <LocationSelector role="DONOR" value={form.watch('pickupPoint')} onChange={point => { pick(point); setGps('Pickup pin confirmed on the map.'); }} />
              {form.formState.errors.pickupPoint && <FormError message="Select a pickup location." />}
            </Card>
            <Card className="food-editor-photo">
              <h2 className="food-section-title"><span className="food-section-number">03</span><Image size={18} aria-hidden="true" />Food photo <small>Optional</small></h2>
              <div className="food-upload-zone" onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; }} onDrop={(event) => { event.preventDefault(); selectFile(event.dataTransfer.files[0]); }}>
                <CloudUpload size={30} aria-hidden="true" />
                <span>Drag &amp; drop your image here</span><span>or</span>
                <Button type="button" variant="secondary" onClick={() => fileInput.current?.click()}>Browse Files</Button>
                <small>JPEG or PNG &middot; up to 5 MiB</small>
                <input type="file" accept="image/jpeg,image/png" ref={fileInput} className="food-upload-input" onChange={(event) => selectFile(event.target.files?.[0])} />
              </div>
              {(file || (base?.photoId && !removed)) && <div className="food-upload-file">
                {preview ? <img src={preview} alt="Selected food photo preview" /> : base?.photoId ? <PrivatePhoto id={base.photoId} /> : null}
                <div className="food-upload-info"><strong>{file?.name ?? 'Current photo'}</strong>{file && <small>{(file.size / 1024).toFixed(1)} KB</small>}
                  {progress !== undefined && uploadState !== 'idle' && <><progress value={progress} max={100} aria-label="Photo upload progress" /><small>{progress}% {uploadState === 'success' ? 'Uploaded' : uploadState === 'error' ? 'Upload failed' : progress === 100 ? 'Processing' : 'Uploading'}</small></>}
                  {uploadState === 'error' && <button type="submit" className="food-upload-retry">Retry upload</button>}
                </div>
                <button type="button" className="food-upload-remove" aria-label="Remove photo" onClick={remove}><X size={18} /></button>
              </div>}
              <FormError message={imageError} />
            </Card>
          </fieldset>
          <FormError message={form.formState.errors.root?.message} />
          <ConnectionNotice ready={connected} />
          {conflict && base && (
            <Button
              type="button"
              variant="secondary"
              disabled={reloading}
              onClick={async () => {
                setReloading(true);
                try {
                  const current = await foodApi.detail(base.id);
                  if (current.status !== 'AVAILABLE') {
                    navigate('/donor/donations/' + base.id);
                    return;
                  }
                  form.reset(defaults(current));
                  setBase(current);
                  remove();
                  setRemoved(false);
                  setConflict(false);
                } catch (e) {
                  showFormError(form, e, []);
                } finally {
                  setReloading(false);
                }
              }}
            >
              Reload current donation
            </Button>
          )}
          {conflict && !base && (
            <Button
              type="button"
              variant="secondary"
              onClick={() => setConflict(false)}
            >
              Revise donation
            </Button>
          )}
          <div className="food-actions food-publish">
            <Button
              type="submit"
              disabled={busy || !connected || !!imageError || conflict}
            >
              {busy ? 'Saving…' : base ? 'Save changes' : 'Publish donation'}
            </Button>
          </div>
        </form>
      </FormProvider>
    </>
  );
}

function InlineSelect({ label: title, value, options, onChange }: { label: string; value: string; options: readonly { value: string; label: string }[]; onChange: (value: string) => void }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const dismiss = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [open]);
  useEffect(() => { if (open) document.getElementById(`${id}-${active}`)?.scrollIntoView({ block: 'nearest' }); }, [open, active, id]);
  const choose = (index: number) => { onChange(options[index].value); setOpen(false); trigger.current?.focus(); };
  return <div className="food-selection-field" ref={root} onKeyDown={(event) => {
    if (event.key === 'Escape' && open) { event.preventDefault(); setOpen(false); trigger.current?.focus(); }
    else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); if (!open) { setActive(Math.max(0, options.findIndex((option) => option.value === value))); setOpen(true); } else setActive((index) => (index + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length); }
    else if (open && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); choose(active); }
    else if (open && event.key === 'Tab') setOpen(false);
  }}>
    <span>{title} <span className="food-required" aria-hidden="true">*</span></span>
    <button ref={trigger} type="button" className="food-select-trigger" role="combobox" aria-label={title} aria-haspopup="listbox" aria-expanded={open} aria-controls={id} aria-activedescendant={open ? `${id}-${active}` : undefined} onClick={() => { setActive(Math.max(0, options.findIndex((option) => option.value === value))); setOpen(!open); }}>
      {options.find((option) => option.value === value)?.label ?? label(value)}<ChevronDown size={16} className={open ? 'is-open' : ''} aria-hidden="true" />
    </button>
    <div className={'food-select-menu' + (open ? ' is-open' : '')} id={id} role="listbox" aria-label={title} aria-hidden={!open}>
      {options.map((option, index) => <button type="button" role="option" id={`${id}-${index}`} aria-selected={value === option.value} tabIndex={-1} key={option.value} className={active === index ? 'is-active' : ''} onMouseEnter={() => setActive(index)} onClick={() => choose(index)}>{option.label}{value === option.value && <Check size={15} aria-hidden="true" />}</button>)}
    </div>
  </div>;
}
