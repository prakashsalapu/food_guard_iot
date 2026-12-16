import { ChevronDown, Circle, CircleCheck } from 'lucide-react';
import { Dialog, notifySuccess } from '../components/ui/feedback';
import { useEffect, useRef, useState } from 'react';
import { FormProvider, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import axios from 'axios';
import { Field, FormError, showFormError } from '../auth/form';
import { authApi } from '../auth/api';
import { useAuth } from '../auth/store';
import {
  Button,
  Card,
  PageHeader,
  Skeleton,
} from '../components/ui/foundation';
import {
  categories,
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
import { FoodMap } from './Map';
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
  const [conflict, setConflict] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [selection, setSelection] = useState<'category' | 'unit'>();
  const fileInput = useRef<HTMLInputElement>(null);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const profile = useQuery({
    queryKey: ['private', 'profile'],
    queryFn: authApi.profile,
  });
  const defaults = (lot?: Food) => ({
    description: lot?.description ?? '',
    category: lot?.category ?? 'COOKED',
    quantity: lot?.quantity ?? '',
    unit: lot?.unit ?? 'SERVING',
    preparedAt: lot ? toLocalInput(lot.preparedAt) : '',
    useBy: lot ? toLocalInput(lot.useBy) : '',
    allergens: lot?.allergens.join(', ') ?? '',
    storageHistory: lot?.storageHistory ?? '',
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
    if (!navigator.geolocation) {
      setGps('Location unavailable. Enter coordinates manually.');
      return;
    }
    setGps('Locating…');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (mounted.current) {
          pick({ lat: pos.coords.latitude, lng: pos.coords.longitude });
          setGps('Current coordinates selected.');
        }
      },
      () => {
        if (mounted.current)
          setGps(
            'Location unavailable. Enter coordinates or choose a point on the map.',
          );
      },
      { timeout: 10000 },
    );
  }
  function remove() {
    setFile(undefined);
    setRemoved(true);
    setImageError('');
    if (fileInput.current) fileInput.current.value = '';
  }
  const save = useMutation({
    mutationFn: async (v: FormValues) => {
      const actor = useAuth.getState().user?.id;
      let uploaded: string | undefined;
      try {
        if (file) {
          setProgress(0);
          uploaded = await foodApi.upload(file, setProgress);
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
        if (uploaded && useAuth.getState().user?.id === actor)
          await foodApi.removePhoto(uploaded).catch(() => undefined);
        throw error;
      } finally {
        setProgress(undefined);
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
  const point = form.watch('pickupPoint');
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
            <Card>
              <h2>Food details</h2>
              <Field
                name="description"
                label="Food description"
                required
                maxLength={5000}
              />
              <div className="form-grid">
                <div className="food-selection-field">
                  <span id="food-category-label">Food category</span>
                  <Button
                    type="button"
                    variant="secondary"
                    aria-labelledby="food-category-label food-category-value"
                    aria-haspopup="dialog"
                    onClick={() => setSelection('category')}
                  >
                    <span id="food-category-value">
                      {label(form.watch('category'))}
                    </span>
                    <ChevronDown size={18} aria-hidden="true" />
                  </Button>
                </div>
                <div className="food-selection-field">
                  <span id="food-unit-label">Quantity unit</span>
                  <Button
                    type="button"
                    variant="secondary"
                    aria-labelledby="food-unit-label food-unit-value"
                    aria-haspopup="dialog"
                    onClick={() => setSelection('unit')}
                  >
                    <span id="food-unit-value">
                      {form.watch('unit') === 'KG' ? 'Kilograms' : 'Servings'}
                    </span>
                    <ChevronDown size={18} aria-hidden="true" />
                  </Button>
                </div>
              </div>
              <Field
                name="quantity"
                label="Lot quantity"
                inputMode="decimal"
                required
              />
              <div className="form-grid">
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
              <Field
                name="allergens"
                label="Allergens"
                hint="Separate allergens with commas. Enter UNKNOWN if unknown."
                required
              />
              <fieldset className="food-chip-field">
                <legend>Allergen tags</legend>
                <p className="field-hint">
                  Select known allergens or enter them above. Use UNKNOWN when
                  uncertain.
                </p>
                <div className="food-tags">
                  {[
                    'Milk',
                    'Eggs',
                    'Wheat',
                    'Soy',
                    'Peanuts',
                    'Tree nuts',
                    'Sesame',
                    'Fish',
                    'Shellfish',
                  ].map((tag) => {
                    const values = form
                      .watch('allergens')
                      .split(',')
                      .map((value) => value.trim())
                      .filter(Boolean);
                    const selected = values.some(
                      (value) => value.toLowerCase() === tag.toLowerCase(),
                    );
                    return (
                      <button
                        key={tag}
                        type="button"
                        className="food-tag-chip"
                        aria-pressed={selected}
                        onClick={() => {
                          const next = selected
                            ? values.filter(
                                (value) =>
                                  value.toLowerCase() !== tag.toLowerCase(),
                              )
                            : [...values, tag];
                          form.setValue('allergens', next.join(', '), {
                            shouldDirty: true,
                            shouldValidate: true,
                          });
                        }}
                      >
                        {tag}
                      </button>
                    );
                  })}
                </div>
              </fieldset>
              <Field
                name="storageHistory"
                label="Storage history"
                required
                maxLength={5000}
              />
            </Card>
            <Card>
              <h2>Pickup location</h2>
              <Field
                name="pickupAddress"
                label="Pickup address"
                required
                maxLength={1000}
              />
              <div className="form-grid">
                <Field
                  name="pickupPoint.lat"
                  label="Latitude"
                  type="number"
                  step="any"
                  min="-90"
                  max="90"
                  required
                />
                <Field
                  name="pickupPoint.lng"
                  label="Longitude"
                  type="number"
                  step="any"
                  min="-180"
                  max="180"
                  required
                />
              </div>
              <div className="food-actions">
                {profile.data && (
                  <Button
                    variant="secondary"
                    type="button"
                    onClick={() => pick(profile.data.servicePoint)}
                  >
                    Use registered location
                  </Button>
                )}
                <Button type="button" variant="secondary" onClick={geolocate}>
                  Use my current location
                </Button>
              </div>
              <p role="status">{gps}</p>
              <FoodMap point={point} onPick={pick} />
            </Card>
            <Card>
              <h2>Food photo</h2>
              <label>
                Optional JPEG or PNG · up to 5 MiB
                <input
                  type="file"
                  accept="image/jpeg,image/png"
                  ref={fileInput}
                  onChange={(e) => {
                    const selected = e.target.files?.[0];
                    if (!selected) return;
                    if (
                      !['image/png', 'image/jpeg'].includes(selected.type) ||
                      !selected.size ||
                      selected.size > 5 * 1024 * 1024
                    ) {
                      e.target.value = '';
                      setImageError('Select one JPEG or PNG up to 5 MiB.');
                      return;
                    }
                    setFile(selected);
                    setImageError('');
                    setRemoved(false);
                  }}
                />
              </label>
              {preview ? (
                <img
                  className="food-photo"
                  src={preview}
                  alt="Selected food photo preview"
                />
              ) : base?.photoId && !removed ? (
                <PrivatePhoto id={base.photoId} />
              ) : null}
              {(file || imageError || (base?.photoId && !removed)) && (
                <Button type="button" variant="secondary" onClick={remove}>
                  Remove photo
                </Button>
              )}
              <FormError message={imageError} />
              {progress !== undefined && (
                <p role="status">
                  <progress value={progress} max={100} />{' '}
                  {progress === 100
                    ? 'Processing photo…'
                    : 'Uploading photo ' + progress + '%'}
                </p>
              )}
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
          <div className="food-actions">
            <Button
              type="submit"
              disabled={busy || !connected || !!imageError || conflict}
            >
              {busy ? 'Saving…' : base ? 'Save changes' : 'Publish donation'}
            </Button>
            <Link to="/donor/donations">My donations</Link>
          </div>
        </form>
      </FormProvider>
      <Dialog
        open={!!selection}
        title={
          selection === 'unit' ? 'Select quantity unit' : 'Select food category'
        }
        onClose={() => setSelection(undefined)}
      >
        <div className="food-selection-options">
          {selection === 'category'
            ? categories.map((value) => (
                <Button
                  type="button"
                  variant="secondary"
                  key={value}
                  aria-pressed={form.watch('category') === value}
                  onClick={() => {
                    form.setValue('category', value, {
                      shouldDirty: true,
                      shouldValidate: true,
                    });
                    setSelection(undefined);
                  }}
                >
                  {label(value)}
                  {form.watch('category') === value ? (
                    <CircleCheck size={20} aria-hidden="true" />
                  ) : (
                    <Circle size={20} aria-hidden="true" />
                  )}
                </Button>
              ))
            : units.map((value) => (
                <Button
                  type="button"
                  variant="secondary"
                  key={value}
                  aria-pressed={form.watch('unit') === value}
                  onClick={() => {
                    form.setValue('unit', value, {
                      shouldDirty: true,
                      shouldValidate: true,
                    });
                    setSelection(undefined);
                  }}
                >
                  {value === 'KG' ? 'Kilograms' : 'Servings'}
                  {form.watch('unit') === value ? (
                    <CircleCheck size={20} aria-hidden="true" />
                  ) : (
                    <Circle size={20} aria-hidden="true" />
                  )}
                </Button>
              ))}
        </div>
      </Dialog>
    </>
  );
}
