import { StatusBadge } from '../components/ui/StatusBadge';
import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  PageHeader,
  Skeleton,
} from '../components/ui/foundation';
import { Dialog } from '../components/ui/feedback';
import { localTime } from '../food/api';
import { InlineSelect } from '../food/DonationForm';
import { Failure, More, useConnection, usePages } from '../food/shared';
import { deliveryApi, keys } from '../volunteer/api';
import {
  devices,
  modes,
  registry,
  refreshRegistry,
  type Device,
  type DeviceFilters,
} from './deviceApi';

function DeviceSummary({ device: d }: { device: Device }) {
  return (
    <>
      <div className="volunteer-actions">
        <Badge>{d.enabled ? 'Enabled' : 'Disabled'}</Badge>
        <StatusBadge status={d.activeAssignment ? 'ASSIGNED' : 'UNASSIGNED'} />
        {d.mode === 'SIMULATED' && <Badge>Simulated device</Badge>}
      </div>
      <dl className="volunteer-facts">
        <dt>Device UUID</dt>
        <dd>
          <code>{d.id}</code>
        </dd>
        <dt>Mode</dt>
        <dd>{d.mode === 'PHYSICAL' ? 'Physical' : 'Simulated'}</dd>
        <dt>Connectivity</dt>
        <dd>Unavailable</dd>
      </dl>
    </>
  );
}
export function Registry() {
  const connected = useConnection();
  const [filters, setFilters] = useState<DeviceFilters>({});
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState('');
  const [modeDraft, setModeDraft] = useState('');
  const [enabledDraft, setEnabledDraft] = useState('');
  const [registrationMode, setRegistrationMode] = useState('PHYSICAL');
  const q = usePages([...registry, 'list', filters], (cursor) =>
    devices.list(filters, cursor),
  );
  const mutation = useMutation({
    mutationFn: devices.register,
    onSuccess: async () => {
      setOpen(false);
      setFilters({});
      setModeDraft('');
      setEnabledDraft('');
      setNotice('Device registered.');
      await refreshRegistry();
    },
  });
  const rows = q.data?.pages.flatMap((p) => p.data);
  return (
    <>
      <PageHeader
        title="Device registry"
        description="Manage device records and review delivery assignments."
      />
      <Card>
        <form
          key={JSON.stringify(filters)}
          className="volunteer-actions"
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            const mode = modes.find((m) => m === data.get('mode'));
            const enabled = data.get('enabled');
            setFilters({
              search: String(data.get('search') ?? '').trim() || undefined,
              mode,
              enabled:
                enabled === 'true' || enabled === 'false' ? enabled : undefined,
            });
          }}
        >
          <label>
            Search code or device UUID
            <input
              name="search"
              defaultValue={filters.search}
              maxLength={80}
              pattern="[A-Za-z0-9_\\-]+"
            />
          </label>
          <div><input type="hidden" name="mode" value={modeDraft} /><InlineSelect required={false} label="Mode" value={modeDraft} options={[{ value: '', label: 'All modes' }, ...modes.map(value => ({ value, label: value === 'PHYSICAL' ? 'Physical' : 'Simulated' }))]} onChange={setModeDraft} /></div>
          <div><input type="hidden" name="enabled" value={enabledDraft} /><InlineSelect required={false} label="Availability" value={enabledDraft} options={[{ value: '', label: 'All devices' }, { value: 'true', label: 'Enabled' }, { value: 'false', label: 'Disabled' }]} onChange={setEnabledDraft} /></div>
          <Button type="submit">Apply filters</Button>
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              mutation.reset();
              setOpen(true);
            }}
          >
            Register device
          </Button>
        </form>
      </Card>
      {notice && <p role="status">{notice}</p>}
      {q.isPending && <Skeleton label="Loading devices" />}
      {q.isError && <Failure error={q.error} retry={q.refetch} />}
      {!q.isError && rows?.length === 0 && (
        <EmptyState title="No devices match these filters" />
      )}
      <div className="volunteer-grid">
        {rows?.map((d) => (
          <Card className="volunteer-job" key={d.id}>
            <h2>{d.code}</h2>
            <DeviceSummary device={d} />
            <Link to={'/admin/devices/' + d.id}>View device</Link>
          </Card>
        ))}
      </div>
      <More
        more={q.hasNextPage}
        busy={q.isFetchingNextPage}
        next={() => void q.fetchNextPage()}
      />
      <Dialog
        title="Register device"
        open={open}
        onClose={() => {
          if (!mutation.isPending) setOpen(false);
        }}
      >
        {open && (
          <form
            className="volunteer-stack"
            onSubmit={(e) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              const mode = modes.find((m) => m === data.get('mode'));
              if (mode)
                mutation.mutate({
                  mode,
                  code: String(data.get('code')).trim(),
                  credentialRef: String(data.get('reference')).trim(),
                  adcMax: Number(data.get('adc')),
                });
            }}
          >
            <label>
              Device code
              <input
                required
                name="code"
                maxLength={80}
                pattern="[A-Za-z0-9][A-Za-z0-9_\\-]{0,79}"
              />
            </label>
            <div><input type="hidden" name="mode" value={registrationMode} /><InlineSelect label="Device mode" value={registrationMode} options={[{ value: 'PHYSICAL', label: 'Physical' }, { value: 'SIMULATED', label: 'Simulated' }]} onChange={setRegistrationMode} /></div>
            <label>
              Secret-manager reference
              <input
                required
                name="reference"
                maxLength={160}
                autoComplete="off"
                aria-describedby="device-reference-help"
              />
            </label>
            <p id="device-reference-help">
              Enter the opaque reference created during broker provisioning.
            </p>
            <label>
              ADC maximum
              <input
                type="number"
                name="adc"
                required
                min="1"
                max="2147483647"
                step="1"
              />
            </label>
            {mutation.isError && <Failure error={mutation.error} />}
            <Button type="submit" disabled={mutation.isPending || !connected}>
              Register
            </Button>
          </form>
        )}
      </Dialog>
    </>
  );
}
export function DeviceDetail() {
  const id = useParams().id!;
  const connected = useConnection();
  const [action, setAction] = useState<'toggle' | 'release'>();
  const [releaseTarget, setReleaseTarget] =
    useState<Device['activeAssignment']>(null);
  const [notice, setNotice] = useState('');
  const q = useQuery({
    queryKey: [...registry, 'detail', id],
    queryFn: () => devices.detail(id),
    refetchInterval: 15000,
  });
  const history = usePages([...registry, 'history', id], (cursor) =>
    devices.history(id, cursor),
  );
  const active = q.data?.activeAssignment;
  const job = useQuery({
    queryKey: keys.detail(active?.deliveryId ?? ''),
    queryFn: () => deliveryApi.detail(active!.deliveryId),
    enabled: !!active,
    refetchInterval: 10000,
  });
  const toggle = useMutation({
    mutationFn: ({ enabled, reason }: { enabled: boolean; reason: string }) =>
      devices.toggle(id, enabled, reason),
    onSuccess: () => {
      setNotice('Device availability updated.');
      setAction(undefined);
    },
    onSettled: refreshRegistry,
  });
  const release = useMutation({
    mutationFn: (assignment: NonNullable<Device['activeAssignment']>) =>
      devices.release(assignment.deliveryId, assignment.id),
    onSuccess: () => {
      setNotice('Device assignment released.');
      setAction(undefined);
    },
    onSettled: refreshRegistry,
  });
  const d = q.data;
  const rows = history.data?.pages.flatMap((p) => p.data);
  const releaseAllowed = job.data?.status === 'ASSIGNED' && !job.isError;
  return (
    <div className="volunteer-stack">
      <PageHeader title={d?.code ?? 'Device details'} />
      <Link to="/admin/devices">Back to device registry</Link>
      {q.isPending ? (
        <Skeleton label="Loading device" />
      ) : q.isError ? (
        <Failure error={q.error} retry={q.refetch} />
      ) : (
        d && (
          <>
            <Card className="volunteer-panel">
              <h2>Registry details</h2>
              <DeviceSummary device={d} />
              <p>ADC maximum {d.adcMax.toLocaleString()}</p>
              <p>
                Last seen{' '}
                {d.lastSeenAt ? localTime(d.lastSeenAt) : 'Unavailable'}
              </p>
              <Button
                variant="secondary"
                disabled={toggle.isPending || !connected}
                onClick={() => {
                  toggle.reset();
                  setAction('toggle');
                }}
              >
                {d.enabled ? 'Disable device' : 'Activate device'}
              </Button>
            </Card>
            <Card className="volunteer-panel">
              <h2>Current assignment</h2>
              {active ? (
                <>
                  <p className="volunteer-id">
                    Delivery <code>{active.deliveryId}</code>
                  </p>
                  <p>Assigned {localTime(active.startAt)}</p>
                  {job.isError && (
                    <Failure error={job.error} retry={job.refetch} />
                  )}
                  {releaseAllowed && (
                    <Button
                      variant="secondary"
                      disabled={release.isPending || !connected}
                      onClick={() => {
                        release.reset();
                        setReleaseTarget(active);
                        setAction('release');
                      }}
                    >
                      Release device
                    </Button>
                  )}
                  {job.data && job.data.status !== 'ASSIGNED' && (
                    <p>
                      The pairing ends when this delivery reaches a terminal
                      outcome.
                    </p>
                  )}
                </>
              ) : (
                <p>
                  Unassigned. The assigned volunteer pairs this device by code
                  before pickup.
                </p>
              )}
            </Card>
            {notice && <p role="status">{notice}</p>}
            <Card className="volunteer-panel">
              <h2>Assignment history</h2>
              {history.isPending && (
                <Skeleton label="Loading assignment history" />
              )}
              {history.isError && (
                <Failure error={history.error} retry={history.refetch} />
              )}
              {rows?.length === 0 && <p>No assignments recorded.</p>}
              {rows?.map((a) => (
                <div key={a.id} className="volunteer-id">
                  <strong>{a.deliveryId}</strong>
                  <p>
                    {localTime(a.startAt)} ·{' '}
                    {a.endAt ? localTime(a.endAt) : 'Open'}
                  </p>
                </div>
              ))}
              <More
                more={history.hasNextPage}
                busy={history.isFetchingNextPage}
                next={() => void history.fetchNextPage()}
              />
            </Card>
            <Dialog
              title={
                action === 'release'
                  ? 'Release device assignment'
                  : d.enabled
                    ? 'Disable device'
                    : 'Activate device'
              }
              open={!!action}
              onClose={() => {
                if (!toggle.isPending && !release.isPending)
                  setAction(undefined);
              }}
            >
              {action === 'toggle' && (
                <form
                  className="volunteer-stack"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const reason = String(
                      new FormData(e.currentTarget).get('reason'),
                    ).trim();
                    if (reason) toggle.mutate({ enabled: !d.enabled, reason });
                  }}
                >
                  {d.enabled && active && (
                    <p>
                      Disabling a device in transit places its delivery on hold.
                    </p>
                  )}
                  <label>
                    Reason
                    <textarea name="reason" maxLength={500} required />
                  </label>
                  {toggle.isError && <Failure error={toggle.error} />}
                  <Button
                    type="submit"
                    disabled={!connected || toggle.isPending}
                  >
                    Confirm change
                  </Button>
                </form>
              )}
              {action === 'release' && (
                <div className="volunteer-stack">
                  <p>
                    End the current pairing before pickup so the device can be
                    paired again.
                  </p>
                  {release.isError && <Failure error={release.error} />}
                  <Button
                    disabled={
                      !connected ||
                      !releaseTarget ||
                      active?.id !== releaseTarget.id ||
                      !releaseAllowed ||
                      release.isPending
                    }
                    onClick={() => {
                      if (releaseTarget) release.mutate(releaseTarget);
                    }}
                  >
                    Confirm release
                  </Button>
                </div>
              )}
            </Dialog>
          </>
        )
      )}
    </div>
  );
}
