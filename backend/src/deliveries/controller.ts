import type { Request, Response, RequestHandler } from 'express';
import { z } from 'zod';
import { empty, keySchema, paging } from '../allocation/schemas.js';
import { cancelSchema } from '../donations/schemas.js';
import * as devices from './devices.js';
import { run } from './lifecycle.js';
import { demoHandover, issueCode } from './receipts.js';
import * as s from './schemas.js';
import * as service from './service.js';

const id = (req: Request) => z.uuid().parse(req.params.id).toLowerCase();
const user = (res: Response) => res.locals.principal!;
const trace = (res: Response) => res.locals.requestId!;
const key = (req: Request) => keySchema.parse(req.get('Idempotency-Key'));
export const summary: RequestHandler = async (req, res) => {
  empty.parse(req.query);
  res.json({ data: await service.dashboardSummary(user(res)) });
};
export const availability: RequestHandler = async (req, res) => {
  res.json({
    data: await service.availability(user(res), s.availability.parse(req.body)),
  });
};
export const list: RequestHandler = async (req, res) => {
  res.json(await service.listJobs(user(res), s.list.parse(req.query)));
};
export const detail: RequestHandler = async (req, res) => {
  res.json({ data: await service.detail(user(res), id(req), trace(res)) });
};
export function command(
  action: Parameters<typeof run>[2]['action'],
): RequestHandler {
  return async (req, res) => {
    const args = [user(res), id(req)] as const;
    const execute = (c: Parameters<typeof run>[2], k?: string) =>
      run(...args, c, trace(res), k);
    let data;
    switch (action) {
      case 'claim':
      case 'heading':
      case 'transit':
        data = await execute({ action, body: empty.parse(req.body) }, key(req));
        break;
      case 'pickup':
        data = await execute(
          { action, body: s.pickup.parse(req.body) },
          key(req),
        );
        break;
      case 'receipt':
        data = await execute(
          { action, body: s.receipt.parse(req.body) },
          key(req),
        );
        break;
      case 'demo-receipt':
        data = await execute({ action, body: s.demoReceipt.parse(req.body) }, key(req));
        break;
      case 'reject':
        data = await execute(
          { action, body: s.rejection.parse(req.body) },
          key(req),
        );
        break;
      case 'hold':
      case 'release':
        data = await execute({ action, body: cancelSchema.parse(req.body) });
        break;
      case 'manual-resume':
        data = await execute({ action, body: s.manualResume.parse(req.body) }, key(req));
        break;
      case 'resume':
        data = await execute({ action, body: s.review.parse(req.body) });
        break;
    }
    res.json({ data });
  };
}
export const issue: RequestHandler = async (req, res) => {
  const confirmation = demoHandover() ? s.demoChallenge.parse(req.body) : undefined;
  if (!demoHandover()) empty.parse(req.body);
  const result = await issueCode(user(res), id(req), trace(res), undefined, confirmation);
  res.status(202).json({ data: { requested: true, ...result } });
};
export const resolve: RequestHandler = async (req, res) => {
  res.json({
    data: await service.resolve(
      user(res),
      id(req),
      s.review.parse(req.body),
      trace(res),
    ),
  });
};
export const alerts: RequestHandler = async (req, res) => {
  res.json(await service.alerts(user(res), id(req), paging.parse(req.query)));
};
export const deviceList: RequestHandler = async (req, res) => {
  res.json(await devices.devices(user(res), s.deviceList.parse(req.query)));
};
export const device: RequestHandler = async (req, res) => {
  res.json({ data: await devices.device(user(res), id(req)) });
};
export const register: RequestHandler = async (req, res) => {
  res.status(201).json({
    data: await devices.register(
      user(res),
      s.device.parse(req.body),
      trace(res),
    ),
  });
};
export const toggle: RequestHandler = async (req, res) => {
  res.json({
    data: await devices.toggle(
      user(res),
      id(req),
      s.toggle.parse(req.body),
      trace(res),
    ),
  });
};
export const assignments: RequestHandler = async (req, res) => {
  res.json(
    await devices.assignments(user(res), id(req), paging.parse(req.query)),
  );
};
export const pair: RequestHandler = async (req, res) => {
  res.status(201).json({
    data: await devices.pair(
      user(res),
      id(req),
      s.pairing.parse(req.body).code,
      trace(res),
    ),
  });
};
export const unpair: RequestHandler = async (req, res) => {
  empty.parse(req.body ?? {});
  await devices.pair(
    user(res),
    id(req),
    null,
    trace(res),
    s.unpairQuery.parse(req.query).assignmentId,
  );
  res.sendStatus(204);
};
export const postLocation: RequestHandler = async (req, res) => {
  res.status(201).json({
    data: await service.postLocation(
      user(res),
      id(req),
      s.location.parse(req.body),
      trace(res),
    ),
  });
};
export function locations(latest: boolean): RequestHandler {
  return async (req, res) => {
    res.json(
      await service.locations(
        user(res),
        id(req),
        latest
          ? { ...empty.parse(req.query), limit: 1 }
          : paging.parse(req.query),
        latest,
      ),
    );
  };
}
