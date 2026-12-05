import * as schema from '@db/schema.ts';
import { alias } from 'drizzle-orm/sqlite-core';
export const processingEnquiriesE = alias(schema.processingEnquiries, 'e');
export const plansP = alias(schema.plans, 'p');
export const usersU = alias(schema.users, 'u');
export const documentReviewsR = alias(schema.documentReviews, 'r');
