import type { Request, Response } from 'express';
import { z } from 'zod';
import { cancelSchema } from '../donations/schemas.js';
import {
  discoverySchema,
  requestsSchema,
  keySchema,
  empty,
} from './schemas.js';
import * as service from './service.js';
const id = (req: Request) => z.uuid().parse(req.params.id).toLowerCase();
export async function discovery(req: Request, res: Response) {
  res.json(
    await service.nearby(
      res.locals.principal!,
      discoverySchema.parse(req.query),
    ),
  );
}
export async function detail(req: Request, res: Response) {
  res.json({ data: await service.detail(res.locals.principal!, id(req)) });
}
export async function reserve(req: Request, res: Response) {
  const data = await service.reserve(
    res.locals.principal!,
    id(req),
    keySchema.parse(req.get('Idempotency-Key')),
    req.body,
    res.locals.requestId!,
  );
  res.status(201).json({ data });
}
export async function list(req: Request, res: Response) {
  res.json(
    await service.requests(
      res.locals.principal!,
      requestsSchema.parse(req.query),
      req.params.id ? id(req) : undefined,
    ),
  );
}
export async function request(req: Request, res: Response) {
  res.json({
    data: await service.requestDetail(res.locals.principal!, id(req)),
  });
}
export async function accept(req: Request, res: Response) {
  empty.parse(req.body);
  res.json({
    data: await service.requestDetail(res.locals.principal!, id(req), true),
  });
}
export async function cancel(req: Request, res: Response) {
  res.json({
    data: await service.cancel(
      res.locals.principal!,
      id(req),
      cancelSchema.parse(req.body).reason,
      res.locals.requestId!,
    ),
  });
}
