import { z } from "zod";
import { DEMO_PROFILES, type DemoProfile } from "@/services/accounts";

const profile = {
  diet: z.string().max(20),
  allergens: z.array(z.string().max(40)).max(20).optional(),
  city: z.string().max(40),
  address: z.string().max(200).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  budget: z.number().int().positive().max(100_000).nullable().optional(),
};

export const profileChange = z.object(profile).partial();
export const evalProfile = z.object(profile);
export const signUpBody = z.object({
  ...profile, email: z.email().max(200), password: z.string().min(8).max(200), name: z.string().trim().min(1).max(80),
});
export const demoBody = z.object({ profile: z.enum(Object.keys(DEMO_PROFILES) as [DemoProfile, ...DemoProfile[]]) });
export const chatBody = z.object({ id: z.uuid(), text: z.string().trim().min(1).max(1000) });
export const logInBody = z.object({ email: z.string().max(200), password: z.string().max(200) });
export const replayFilters = z.object({
  diet: z.string().max(20).optional(),
  allergens: z.string().max(200).transform((v) => v.split(",").filter(Boolean)).optional(),
  budget: z.coerce.number().int().positive().max(100_000).optional(),
});
export const speechBody = z.object({ text: z.string().trim().min(1).max(400) });
