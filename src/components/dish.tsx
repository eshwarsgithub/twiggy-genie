/** Which drawing in public/dishes suits a dish. The first match wins. */
const DRAWINGS: [RegExp, string][] = [
  [/dosa/i, "dosa"], [/idli|upma/i, "idli"], [/vada pav|pav bhaji/i, "pavbhaji"], [/dabeli/i, "pavbhaji"], [/vada/i, "vada"],
  [/pani puri/i, "panipuri"], [/noodle/i, "noodles"], [/roll|paratha/i, "roll"], [/salad|sprout|bhel/i, "salad"],
  [/fish/i, "fish"], [/dal|khichdi/i, "dal"], [/rice|biryani/i, "rice"], [/chole|thali/i, "chole"],
  [/jamun/i, "jamun"], [/brownie|chikki/i, "brownie"], [/custard|rasmalai/i, "custard"],
  [/paneer/i, "paneer"], [/chicken/i, "chicken"],
];
const drawingFor = (name: string) => DRAWINGS.find(([pattern]) => pattern.test(name))?.[1] ?? "curry";

export const CUISINES: Record<string, { drawing: string; colour: string }> = {
  "South Indian": { drawing: "idli", colour: "var(--red)" },
  "North Indian": { drawing: "paneer", colour: "var(--green)" },
  "Street Food": { drawing: "pavbhaji", colour: "var(--blue)" },
  Chinese: { drawing: "noodles", colour: "var(--purple)" },
  Biryani: { drawing: "rice", colour: "var(--ink)" },
  Desserts: { drawing: "jamun", colour: "var(--orange)" },
  Healthy: { drawing: "salad", colour: "var(--green)" },
  Seafood: { drawing: "fish", colour: "var(--blue)" },
};

/** Decorative: the dish or cuisine name is always written beside it. */
export function DishArt({ dish, cuisine, className }: { dish?: string; cuisine?: string; className?: string }) {
  const drawing = dish ? drawingFor(dish) : CUISINES[cuisine ?? ""]?.drawing ?? "curry";
  // eslint-disable-next-line @next/next/no-img-element -- small static SVGs gain nothing from the image optimiser
  return <img src={`/dishes/${drawing}.svg`} alt="" width={200} height={200} className={`art ${className ?? ""}`} />;
}

const ICONS = {
  pin: "M12 21c5-5 7-8 7-11a7 7 0 0 0-14 0c0 3 2 6 7 11zM12 8v4",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM16 16l5 5",
  send: "M12 19V5M6 11l6-6 6 6",
  arrow: "M5 12h14M13 6l6 6-6 6",
  sound: "M4 9v6h4l5 4V5L8 9zM16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11",
  mic: "M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zM5 11a7 7 0 0 0 14 0M12 18v3",
  tick: "M5 12l5 5L19 7",
  chat: "M4 5h16v11H11l-5 4v-4H4z",
  food: "M7 3v7a2 2 0 0 0 2 2v9M11 3v7a2 2 0 0 1-2 2M17 21V3c-2 1-3 4-3 8h3",
  cart: "M3 4h3l2.5 11h9.5l2.5-8H7M10 20h.01M17 20h.01",
  receipt: "M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6",
  play: "M7 4l13 8-13 8z",
  pause: "M8 5v14M16 5v14",
  person: "M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4 3-7 8-7s8 3 8 7",
};
export function Icon({ name, size = 20 }: { name: keyof typeof ICONS; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className="icon">
      <path d={ICONS[name]} fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Minus, quantity, plus. Going below one takes the dish out. */
export function Stepper({ name, quantity, onSet }: { name: string; quantity: number; onSet: (quantity: number) => void }) {
  return (
    <span className="stepper">
      <button title={quantity === 1 ? "Remove" : "One less"} aria-label={`One less ${name}`} onClick={() => onSet(quantity - 1)}>−</button>
      {quantity}
      <button title="One more" aria-label={`One more ${name}`} onClick={() => onSet(quantity + 1)}>+</button>
    </span>
  );
}
