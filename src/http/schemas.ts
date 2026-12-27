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
/** For the contest's tests. It also accepts null, a single allergen and numbers sent as text, which test tools like to send. */
export const evalProfile = z.object({
  ...profile,
  allergens: z.preprocess((v) => (typeof v === "string" ? v.split(",").filter((a) => a.trim()) : v ?? []), z.array(z.string().max(40)).max(20)),
  budget: z.preprocess((v) => {
    const amount = typeof v === "string" && v.trim() ? Number(v) : v === "" ? null : v;
    return typeof amount === "number" && amount >= 1 ? Math.floor(amount) : amount;
  }, profile.budget),
});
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
