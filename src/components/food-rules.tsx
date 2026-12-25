import { ALLERGENS } from "@/core/policy";
import { DIET_NAMES, plain, type User } from "./api";
import { DishArt } from "./dish";

const DIET_DISHES: Record<string, string> = { veg: "Idli", jain: "Gulab Jamun", eggetarian: "Egg Fried Rice", nonveg: "Chicken" };
export const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];

/** Diet and allergy fields, shared by sign-up and the profile page. Read them back with readRules. */
export function FoodRules({ user }: { user?: User }) {
  const tracked = ALLERGENS as readonly string[];
  return <>
    <fieldset>
      <legend>What do you eat?</legend>
      <div className="diets">
        {Object.entries(DIET_NAMES).map(([diet, label]) => (
          <label key={diet}>
            <input type="radio" name="diet" value={diet} defaultChecked={user?.diet === diet} required />
            <span><DishArt dish={DIET_DISHES[diet]} />{label}</span>
          </label>
        ))}
      </div>
    </fieldset>
    <fieldset>
      <legend>Never order anything with</legend>
      <div className="chips">
        {tracked.map((a) => (
          <label key={a}>
            <input type="checkbox" name="allergens" value={a} defaultChecked={user?.allergens.includes(a)} />
            <span>{plain(a)}</span>
          </label>
        ))}
      </div>
      <label className="field">Anything else, separated by commas
        <input name="other" maxLength={200} placeholder="mushroom, fish"
          defaultValue={user?.allergens.filter((a) => !tracked.includes(a)).map(plain).join(", ")} />
      </label>
    </fieldset>
  </>;
}

export function readRules(form: FormData) {
  const other = String(form.get("other") ?? "").split(",").map((a) => a.trim()).filter(Boolean);
  return {
    diet: String(form.get("diet")),
    allergens: [...form.getAll("allergens").map(String), ...other],
    city: String(form.get("city")),
    budget: Number(form.get("budget")) || null,
  };
}
