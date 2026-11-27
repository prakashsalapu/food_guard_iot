import 'dotenv/config';
import { z } from 'zod';
const config = z.object({ SIMULATOR_NAME: z.string().trim().min(1).default('FoodGuard simulator') }).parse(process.env);
console.log(`${config.SIMULATOR_NAME} initialized (simulation only; no broker connection).`);
