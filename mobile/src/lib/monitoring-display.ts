export function canManageDevice(delivery: { status: string; permittedActions: readonly string[] } | undefined) {
  return !!delivery && delivery.status === 'ASSIGNED' && delivery.permittedActions.includes('pickup');
}

export function validDeviceCode(value: string) {
  return /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(value.trim());
}
