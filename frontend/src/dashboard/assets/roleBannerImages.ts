import type { Role } from '../../auth/contracts';
import donor from './hero-donor.webp';
import orphanage from './hero-orphanage.webp';
import volunteer from './hero-volunteer.webp';
import admin from './hero-admin.webp';

export const roleBannerImages: Record<Role, { src: string; alt: string }> = {
  DONOR: { src: donor, alt: 'A donor sharing sealed food containers at an Indian community kitchen' },
  ORPHANAGE: { src: orphanage, alt: 'Children enjoying nourishing meals with a caregiver in a welcoming dining room' },
  VOLUNTEER: { src: volunteer, alt: 'A local volunteer carrying an insulated food bag beside a bicycle' },
  ADMIN: { src: admin, alt: 'Food distribution coordinators reviewing a dashboard and neighborhood delivery map' },
};
