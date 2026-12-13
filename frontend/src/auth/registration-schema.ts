import { z } from 'zod';
import { registrationSchema } from './contracts';

// Confirmation is a browser-only field. The original API schema stays strict.
export const registrationFormSchema = registrationSchema
  .extend({
    confirmPassword: z.string().min(1, 'Confirm your password.'),
  })
  .refine((value) => value.password === value.confirmPassword, {
    message: 'Passwords do not match.',
    path: ['confirmPassword'],
  });
export type RegistrationFormInput = z.infer<typeof registrationFormSchema>;
