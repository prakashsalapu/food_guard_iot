import { Check, ChevronDown, CloudUpload, MapPin, Package, Image, X } from 'lucide-react';
import { notifySuccess } from '../components/ui/feedback';
import { useEffect, useId, useRef, useState } from 'react';
import { FormProvider, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import axios from 'axios';
import { Field, FormError, showFormError } from '../auth/form';
import { LocationSelector } from '../auth/LocationSelector';
import { authApi, accountClient } from '../auth/api';
import { listRequirements, requirementKey, type Requirement } from './Requirements';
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
  dietaryConflict,
  foodApi,
  foodKeys,
  label,
  refreshFood,
  units,
  type Food,
  type FoodInput,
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
  const [search] = useSearchParams();
  const requirementId = !id && import.meta.env.VITE_FOOD_REQUIREMENTS_ENABLED === 'true' ? search.get('requirement') : null;
  const requirements = useQuery({ queryKey: [...requirementKey, 'donor'], queryFn: listRequirements, enabled: !!requirementId });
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
        <p>Only available donations can be edited.</p>
        <Link to={'/donor/donations/' + id}>View donation</Link>
      </Card>
    );
  if (requirementId && requirements.isPending) return <Skeleton label="Loading request" />;
  if (requirementId && (requirements.isError || !requirements.data?.some(row => row.id === requirementId && row.status === 'PENDING' && Date.parse(row.requiredBy) > Date.now()))) return <Card><p role="alert">This food request is unavailable, expired, or already accepted.</p><Link to="/donor/requests">View food requests</Link></Card>;
  return <Editor key={id ?? requirementId ?? 'create'} initial={id ? q.data : undefined} requirement={requirements.data?.find(row => row.id === requirementId)} />;
}
function Editor({ initial, requirement }: { initial?: Food; requirement?: Requirement }) {
  const navigate = useNavigate();
  const connected = useConnection();
  const [base, setBase] = useState(initial);
  const [file, setFile] = useState<File>();
  const [removed, setRemoved] = useState(false);
  const [imageError, setImageError] = useState('');
  const [progress, setProgress] = useState<number>();
  const [conflict, setConflict] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [uploadState, setUploadState] = useState<'idle' | 'uploading' | 'success' | 'error'>('idle');
  const fileInput = useRef<HTMLInputElement>(null);
  const mounted = useRef(false);
  const submitting = useRef(false);
  const publication = useRef<{ key: string; input?: FoodInput; photoId?: string }>({ key: crypto.randomUUID() });
  const uploadKey = useRef(crypto.randomUUID());
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const defaults = (lot?: Food) => ({
    description: lot?.description ?? requirement?.description ?? '',
    category: lot?.category ?? requirement?.category ?? 'COOKED',
    foodTags: lot?.foodTags ?? [],
    quantity: lot?.quantity ?? requirement?.quantity ?? '',
    unit: lot?.unit ?? requirement?.unit ?? 'SERVING',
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
  const savedProfile = useQuery({ queryKey: ['private', 'profile'], queryFn: authApi.profile, enabled: !initial });
  const reused = useRef(false);
  useEffect(() => {
    if (reused.current || !savedProfile.data || initial) return;
    reused.current = true;
    if (!form.getValues('pickupAddress') && !form.getValues('pickupPoint') && savedProfile.data.address) {
      form.setValue('pickupAddress', savedProfile.data.address);
      form.setValue('pickupPoint', savedProfile.data.servicePoint);
    }
  }, [savedProfile.data, initial, form]);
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
  function remove() {
    if (publication.current.input) return;
    publication.current.photoId = undefined;
    uploadKey.current = crypto.randomUUID();
    setFile(undefined);
    setRemoved(true);
    setImageError('');
    setUploadState('idle');
    if (fileInput.current) fileInput.current.value = '';
  }
  function selectFile(selected?: File) {
    if (publication.current.input) return;
    if (!selected) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(selected.type) || !selected.size || selected.size > 5 * 1024 * 1024) {
      if (fileInput.current) fileInput.current.value = '';
      setImageError('Select one JPEG, PNG or WebP up to 5 MiB.');
      return;
    }
    setFile(selected);
    publication.current.photoId = undefined;
    uploadKey.current = crypto.randomUUID();
    setImageError('');
    setRemoved(false);
    setProgress(undefined);
    setUploadState('idle');
  }
  const save = useMutation({
    mutationFn: async (v: FormValues) => {
      const actor = useAuth.getState().user?.id;
      let fulfilmentCommitted = false;
      try {
        if (file && !publication.current.photoId && !publication.current.input) {
          setProgress(0);
          setUploadState('uploading');
          try {
            publication.current.photoId = await foodApi.upload(file, setProgress, uploadKey.current);
            setProgress(100);
            setUploadState('success');
          } catch (error) {
            setUploadState('error');
            throw error;
          }
        }
        if (!mounted.current || useAuth.getState().user?.id !== actor)
          throw new Error('Form closed.');
        // An uncertain HTTP result must retry exactly the same publication,
        // including its uploaded image, even if the form has since changed.
        const input = publication.current.input ?? {
            ...toPayload(v),
            photoId: publication.current.photoId ?? (removed ? null : base?.photoId),
          };
        if (!base && !publication.current.input) publication.current.input = structuredClone(input);
        if (requirement) {
          const result = await accountClient.post(`/food-requirements/${requirement.id}/fulfil`, publication.current.input ?? input, { headers: { 'Idempotency-Key': publication.current.key } });
          fulfilmentCommitted = true;
          return await foodApi.detail(result.data.data.donationId);
        }
        return await foodApi.save(
          publication.current.input ?? input,
          base,
          publication.current.key,
        );
      } catch (error) {
        if (!fulfilmentCommitted && axios.isAxiosError(error) && error.response && error.response.status < 500 && ![408, 429].includes(error.response.status)) {
          // A definitive rejection permits revising the next logical attempt.
          publication.current.input = undefined;
          publication.current.key = crypto.randomUUID();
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
        description="Publish a food donation for a nearby organization to request."
      />
      <FormProvider {...form}>
        <form
          className="food-form"
          noValidate
          onSubmit={form.handleSubmit((v) => {
            if (!submitting.current && !busy && connected && !imageError && !conflict) {
              submitting.current = true;
              save.mutate(v, { onSettled: () => { submitting.current = false; } });
            }
          })}
        >
          <fieldset className="food-fields" disabled={busy || (!base && !!publication.current.input)}>
            <Card className="food-editor-details">
              <h2 className="food-section-title"><span className="food-section-number">01</span><Package size={18} aria-hidden="true" />Food details</h2>
              <div className="form-grid food-detail-grid">
                <Field name="description" label="Food description" placeholder="e.g. Fresh vegetable rice" required maxLength={5000} />
                <InlineSelect label="Food type" value={form.watch('category')} options={selectableCategories.map((value) => ({ value, label: label(value) }))} onChange={(value) => form.setValue('category', value as FormValues['category'], { shouldDirty: true, shouldValidate: true })} />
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
              {['COOKED', 'PREPARED_MEALS'].includes(form.watch('category')) && <p className="field-hint food-safety-hint">Cooked food: use-by must be within 24 hours of preparation.</p>}
              <fieldset className="food-chip-field">
                <legend>Food tags</legend>
                <div className="food-tags">
                  {foodTags.map((tag) => {
                    const selected = form.watch('foodTags').includes(tag);
                    return <button type="button" key={tag} className="food-tag-chip" aria-pressed={selected} onClick={() => form.setValue('foodTags', selected ? form.getValues('foodTags').filter((item) => item !== tag) : [...form.getValues('foodTags').filter(item => !dietaryConflict([item, tag])), tag], { shouldDirty: true, shouldValidate: true })}>{tag}</button>;
                  })}
                </div>
                <p className="field-hint">Donor-declared tags. Allergen safety not verified.</p>
              </fieldset>
              <div className="form-grid">
                <Field name="allergens" label="Allergens" hint="Comma-separated allergens. Use UNKNOWN when information is incomplete; use NONE only when confirmed." required maxLength={5050} />
                <Field name="storageHistory" label="Storage history" hint="Describe storage and temperature handling. Use UNKNOWN if it cannot be verified." required maxLength={5000} />
              </div>
            </Card>
            <Card className="food-editor-location">
              <h2 className="food-section-title"><span className="food-section-number">02</span><MapPin size={18} aria-hidden="true" />Pickup location</h2>
              <LocationSelector role="DONOR" addressLabel="Pickup address" address={form.watch('pickupAddress')} value={form.watch('pickupPoint')}
                onAddressChange={address => form.setValue('pickupAddress', address, { shouldDirty: true, shouldValidate: true })}
                onInvalidate={() => form.setValue('pickupPoint', undefined as unknown as Point, { shouldDirty: true })}
                onChange={location => { form.setValue('pickupAddress', location.address, { shouldDirty: true, shouldValidate: true }); pick(location.point); }} />
              {form.formState.errors.pickupPoint && <FormError message="Select a pickup location." />}
            </Card>
            <Card className="food-editor-photo">
              <h2 className="food-section-title"><span className="food-section-number">03</span><Image size={18} aria-hidden="true" />Food photo <small>Optional</small></h2>
              <div className="food-upload-zone" onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; }} onDrop={(event) => { event.preventDefault(); selectFile(event.dataTransfer.files[0]); }}>
                <CloudUpload size={30} aria-hidden="true" />
                <span>Drag &amp; drop your image here</span><span>or</span>
                <Button type="button" variant="secondary" onClick={() => fileInput.current?.click()}>Browse Files</Button>
                <small>JPEG, PNG or WebP &middot; up to 5 MiB</small>
                <input type="file" aria-label="Food photo" accept="image/jpeg,image/png,image/webp" ref={fileInput} className="food-upload-input" onChange={(event) => selectFile(event.target.files?.[0])} />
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
          {!base && publication.current.input && !save.isPending && <p role="status">The publication result is uncertain. Retry to recover the same donation before editing or publishing another.</p>}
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
              {busy ? 'Saving...' : base ? 'Save changes' : 'Publish donation'}
            </Button>
          </div>
        </form>
      </FormProvider>
    </>
  );
}

export function InlineSelect({ label: title, value, options, onChange, required = true }: { label: string; value: string; options: readonly { value: string; label: string }[]; onChange: (value: string) => void; required?: boolean }) {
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
    <span>{title} {required && <span className="food-required" aria-hidden="true">*</span>}</span>
    <button ref={trigger} type="button" className="food-select-trigger" role="combobox" aria-label={title} aria-haspopup="listbox" aria-expanded={open} aria-controls={id} aria-activedescendant={open ? `${id}-${active}` : undefined} onClick={() => { setActive(Math.max(0, options.findIndex((option) => option.value === value))); setOpen(!open); }}>
      {options.find((option) => option.value === value)?.label ?? label(value)}<ChevronDown size={16} className={open ? 'is-open' : ''} aria-hidden="true" />
    </button>
    <div className={'food-select-menu' + (open ? ' is-open' : '')} id={id} role="listbox" aria-label={title} aria-hidden={!open}>
      {options.map((option, index) => <button type="button" role="option" id={`${id}-${index}`} aria-selected={value === option.value} tabIndex={-1} key={option.value} className={active === index ? 'is-active' : ''} onMouseEnter={() => setActive(index)} onClick={() => choose(index)}>{option.label}{value === option.value && <Check size={15} aria-hidden="true" />}</button>)}
    </div>
  </div>;
}
